using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Employes;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Seances;

// A session with too few clients is cancelled as an admin would do it: an evening class 4 hours before it starts,
// any other class at 20:00 the day before. Clients on the waiting list do not count. The admins and the secretaries are told.
public class SeanceAutoCancellation(
    IServiceScopeFactory scopes,
    EmailQueue emails,
    TimeProvider time,
    ILogger<SeanceAutoCancellation> logger) : BackgroundService
{
    public const int MaxInscrits = 6;
    public const string Motif = "Trop peu d'inscrits";
    private static readonly TimeSpan Grace = TimeSpan.FromHours(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(5), time);
        // Each deadline is checked once: a class with enough clients at its deadline stays planned if one leaves later,
        // and a session created after its deadline is left alone. After a stop longer than the grace, the deadlines
        // missed meanwhile are not checked.
        var since = time.GetUtcNow() - Grace;
        do
        {
            var now = time.GetUtcNow();
            try
            {
                await CancelAsync(since, now, stoppingToken);
                since = now;
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // The next run catches up: it checks again every deadline since the last run that worked.
                logger.LogError(ex, "Sessions with too few clients could not be cancelled");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public static DateTimeOffset DeadlineOf(DateTimeOffset debut)
    {
        if (TimeZoneInfo.ConvertTime(debut, Brussels.Zone).Hour >= 17)
        {
            return debut.AddHours(-4);
        }
        // The clocks never change between 20:00 and midnight: 4 hours before midnight is always 20:00 the day before.
        return Brussels.StartOf(Brussels.DateOf(debut)).AddHours(-4);
    }

    // Cancels the sessions not started at `now` whose deadline falls after `since`, up to `now`.
    public async Task<int> CancelAsync(DateTimeOffset since, DateTimeOffset now, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        // No deadline comes more than a day before its session.
        var horizon = now.AddDays(1);
        var candidates = (await db.Seances
                .Where(s => s.Statut == StatutSeance.Planifiee && s.Debut > now && s.Debut <= horizon)
                .Where(s => db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee) <= MaxInscrits)
                .Select(s => new { s.Id, s.Debut })
                .ToListAsync(ct))
            .Where(s => DeadlineOf(s.Debut) > since && DeadlineOf(s.Debut) <= now)
            .Select(s => s.Id)
            .ToList();

        var done = new List<AutoCancelledSeance>();
        foreach (var id in candidates)
        {
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            // Same lock as a booking: a client booking meanwhile is counted, or waits and finds the session cancelled.
            var seance = (await db.Seances
                    .FromSql($"SELECT * FROM seance WHERE id = {id} FOR UPDATE")
                    .Include(s => s.Activite)
                    .ToListAsync(ct))
                .Single();
            var inscrits = await db.Reservations.CountAsync(r => r.SeanceId == id && r.Statut == StatutReservation.Confirmee, ct);
            if (seance.Statut == StatutSeance.Annulee || seance.Debut <= now || inscrits > MaxInscrits)
            {
                continue;
            }

            var cancelled = await SeanceCancellation.CancelAsync(db, [seance], Motif, extendCards: true, Brussels.Today(time), ct);
            await transaction.CommitAsync(ct);
            foreach (var email in cancelled.Emails)
            {
                emails.Enqueue(email);
            }
            logger.LogInformation("Session {SeanceId} cancelled with {Inscrits} clients booked", id, cancelled.Inscrits);
            done.Add(new AutoCancelledSeance(seance.Activite.Nom, seance.Debut, cancelled.Inscrits));
        }

        if (done.Count > 0)
        {
            foreach (var manager in await Managers.ListAsync(db, ct))
            {
                emails.Enqueue(AutoCancellationEmail.Create(manager.Email, manager.Prenom, done));
            }
        }
        return done.Count;
    }
}
