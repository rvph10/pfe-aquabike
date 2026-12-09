using Kineline.Api.Data;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.ListeAttente;

// Passes an unanswered offer to the next client and tells the one who lost it. Closes the lists of sessions cancelled or
// about to start.
// Also offers places freed without a request, such as a capacity raised by the admin.
public class WaitingListExpiration(
    IServiceScopeFactory scopes,
    EmailQueue emails,
    IOptions<EmailOptions> options,
    TimeProvider time,
    ILogger<WaitingListExpiration> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1), time);
        do
        {
            try
            {
                await RunAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // The next run catches up: it looks at every list still open.
                logger.LogError(ex, "Waiting lists could not be updated");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task RunAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = time.GetUtcNow();
        var closing = now + WaitingList.LastOffer;

        // An expired offer can no longer be confirmed, so these clients lose it for sure. A cancelled session already
        // told its waiting clients.
        var expired = await db.InscriptionsAttente
            .Where(i => i.Statut == StatutAttente.Notifiee && i.ExpireLe <= now && i.Seance.Statut == StatutSeance.Planifiee)
            .Join(db.Users, i => i.ClientId, u => u.Id, (i, u) => new { u.Email, u.Prenom, u.PhoneNumber, i.Seance.Activite.Nom, i.Seance.Debut })
            .ToListAsync(ct);

        // A confirmation running meanwhile changes the row first: PostgreSQL then skips it here.
        await db.InscriptionsAttente
            .Where(i => (i.Statut == StatutAttente.EnAttente && (i.Seance.Statut == StatutSeance.Annulee || i.Seance.Debut <= closing))
                || (i.Statut == StatutAttente.Notifiee && (i.Seance.Statut == StatutSeance.Annulee || i.ExpireLe <= now)))
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.Statut, StatutAttente.Expiree), ct);
        foreach (var offer in expired)
        {
            if (!string.IsNullOrEmpty(offer.Email))
            {
                emails.Enqueue(PlaceOfferExpiredEmail.Create(offer.Email, offer.Prenom, offer.Nom, offer.Debut));
            }
            if (!string.IsNullOrEmpty(offer.PhoneNumber))
            {
                emails.Enqueue(PlaceOfferExpiredSms.Create(offer.PhoneNumber, offer.Nom, offer.Debut));
            }
        }

        var seanceIds = await db.InscriptionsAttente
            .Where(i => i.Statut == StatutAttente.EnAttente)
            .Select(i => i.SeanceId)
            .Distinct()
            .ToListAsync(ct);
        if (seanceIds.Count == 0)
        {
            return;
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var offers = await WaitingList.OfferAsync(db, options.Value.AppUrl, seanceIds, now, ct);
        await transaction.CommitAsync(ct);
        foreach (var email in offers)
        {
            emails.Enqueue(email);
        }
    }
}
