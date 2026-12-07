using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Seances;

// A session with too few clients is cancelled as an admin would do it: an evening class 4 hours before it starts,
// any other class at 20:00 the day before. Clients on the waiting list do not count.
public class SeanceAutoCancellation(
    IServiceScopeFactory scopes,
    EmailQueue emails,
    TimeProvider time,
    ILogger<SeanceAutoCancellation> logger) : BackgroundService
{
    public const int MaxInscrits = 6;
    public const string Motif = "Trop peu d'inscrits";

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(5), time);
        do
        {
            try
            {
                await CancelAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // The next run catches up: it looks at every session past its deadline and not started.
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

    public async Task<int> CancelAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = time.GetUtcNow();
        // No deadline comes more than a day before its session.
        var horizon = now.AddDays(1);
        var candidates = (await db.Seances
                .Where(s => s.Statut == StatutSeance.Planifiee && s.Debut > now && s.Debut <= horizon)
                .Where(s => db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee) <= MaxInscrits)
                .Select(s => new { s.Id, s.Debut })
                .ToListAsync(ct))
            .Where(s => DeadlineOf(s.Debut) <= now)
            .Select(s => s.Id)
            .ToList();

        var count = 0;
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

            var cancelled = await SeanceCancellation.CancelAsync(db, [seance], Motif, ct);
            await transaction.CommitAsync(ct);
            foreach (var email in cancelled.Emails)
            {
                emails.Enqueue(email);
            }
            logger.LogInformation("Session {SeanceId} cancelled with {Inscrits} clients booked", id, cancelled.Inscrits);
            count++;
        }
        return count;
    }
}
