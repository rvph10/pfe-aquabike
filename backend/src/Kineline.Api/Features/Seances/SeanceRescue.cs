using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Reservations;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.Seances;

// A day before a small class would be cancelled (see SeanceAutoCancellation), the clients who could come are asked
// to book it. Each session is offered once, and a client gets at most one of these emails a day.
public class SeanceRescue(
    IServiceScopeFactory scopes,
    EmailQueue emails,
    IOptions<EmailOptions> options,
    TimeProvider time,
    ILogger<SeanceRescue> logger) : BackgroundService
{
    private static readonly TimeSpan Ahead = TimeSpan.FromHours(24);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(5), time);
        do
        {
            try
            {
                await RescueAsync(time.GetUtcNow(), stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // The next run tries again: a session is marked only once its emails are decided.
                logger.LogError(ex, "Clients could not be asked to fill small sessions");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    // Clients still needed for the session to take place, no more than its free places, or null when it is not
    // to save at `now`. A full session cannot be saved by booking.
    public static int? MissingOf(DateTimeOffset debut, bool annulee, int inscrits, int placesLibres, DateTimeOffset now)
    {
        var deadline = SeanceAutoCancellation.DeadlineOf(debut);
        return !annulee && inscrits <= SeanceAutoCancellation.MaxInscrits && placesLibres > 0 && now >= deadline - Ahead && now < deadline
            ? Math.Min(SeanceAutoCancellation.MaxInscrits + 1 - inscrits, placesLibres)
            : null;
    }

    // Offers the sessions to save at `now` that no email listed yet. A session without any client to ask today
    // stays unmarked and is tried again at the next runs, until its deadline. Returns the number of emails sent.
    public async Task<int> RescueAsync(DateTimeOffset now, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var today = Brussels.DateOf(now);
        // A deadline comes at most a day before its session, and the rescue a day before the deadline.
        var horizon = now.AddDays(2);
        var seances = (await db.Seances
                .Where(s => s.Statut == StatutSeance.Planifiee && s.RelanceLe == null && s.Debut > now && s.Debut <= horizon)
                .Select(s => new
                {
                    Seance = s,
                    s.Activite.Nom,
                    Inscrits = db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee),
                    Held = db.InscriptionsAttente.Count(i => i.SeanceId == s.Id && i.Statut == StatutAttente.Notifiee),
                })
                .ToListAsync(ct))
            .Select(s => new
            {
                s.Seance,
                s.Nom,
                Manquants = MissingOf(s.Seance.Debut, false, s.Inscrits, s.Seance.Capacite - s.Inscrits - s.Held, now),
            })
            .Where(s => s.Manquants is not null)
            .OrderBy(s => s.Seance.Debut)
            .ToList();
        if (seances.Count == 0)
        {
            return 0;
        }

        var appUrl = options.Value.AppUrl.TrimEnd('/');
        var offers = new Dictionary<Guid, List<SessionToSave>>();
        var offered = new HashSet<long>();
        foreach (var s in seances)
        {
            var seance = s.Seance;
            var candidates = await db.Clients
                .Where(c => c.Actif && c.RecevoirRelances && c.DerniereRelance != today)
                .Where(c => db.Users.Any(u => u.Id == c.UtilisateurId && u.Email != null))
                .Where(c => !db.Reservations.Any(r => r.SeanceId == seance.Id && r.ClientId == c.UtilisateurId
                    && r.Statut == StatutReservation.Confirmee))
                .Where(c => !db.InscriptionsAttente.Any(i => i.SeanceId == seance.Id && i.ClientId == c.UtilisateurId
                    && (i.Statut == StatutAttente.EnAttente || i.Statut == StatutAttente.Notifiee)))
                .Where(c => db.Abonnements.Any(a => a.ClientId == c.UtilisateurId && a.Statut == StatutAbonnement.Actif
                    && a.Formule.ActiviteId == seance.ActiviteId))
                .Select(c => c.UtilisateurId)
                .ToListAsync(ct);
            foreach (var clientId in candidates)
            {
                if (await ReservationEndpoints.FindCreditAsync(db, clientId, seance, today, ct) is null)
                {
                    continue;
                }
                if (!offers.TryGetValue(clientId, out var list))
                {
                    offers[clientId] = list = [];
                }
                list.Add(new SessionToSave(s.Nom, seance.Debut, s.Manquants!.Value, $"{appUrl}/seance/{seance.Id}"));
                offered.Add(seance.Id);
            }
        }

        if (offers.Count == 0)
        {
            return 0;
        }
        var ids = offered.ToList();
        var clientIds = offers.Keys.ToList();
        var recipients = await db.Users
            .Where(u => clientIds.Contains(u.Id))
            .Select(u => new { u.Id, u.Email, u.Prenom })
            .ToListAsync(ct);
        await using (var transaction = await db.Database.BeginTransactionAsync(ct))
        {
            await db.Seances.Where(s => ids.Contains(s.Id)).ExecuteUpdateAsync(s => s.SetProperty(x => x.RelanceLe, now), ct);
            await db.Clients.Where(c => clientIds.Contains(c.UtilisateurId))
                .ExecuteUpdateAsync(c => c.SetProperty(x => x.DerniereRelance, today), ct);
            await transaction.CommitAsync(ct);
        }

        foreach (var recipient in recipients)
        {
            emails.Enqueue(SeanceRescueEmail.Create(recipient.Email!, recipient.Prenom, offers[recipient.Id], $"{appUrl}/profil", today));
        }
        logger.LogInformation("{Seances} small sessions offered to {Clients} clients", ids.Count, recipients.Count);
        return recipients.Count;
    }
}
