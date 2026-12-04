using Kineline.Api.Common;
using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Abonnements;

// Ends the cards that are expired or used up, then starts the next card waiting for the same activity.
public class CardStatusUpdater(IServiceScopeFactory scopes, TimeProvider time, ILogger<CardStatusUpdater> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1), time);
        do
        {
            try
            {
                await UpdateAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // The next run catches up: each step only looks at the current statuses.
                logger.LogError(ex, "Card statuses could not be updated");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task UpdateAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var today = Brussels.Today(time);
        var now = time.GetUtcNow();

        await db.Abonnements
            .Where(a => a.Statut == StatutAbonnement.Actif && a.DateFin < today)
            .ExecuteUpdateAsync(s => s.SetProperty(a => a.Statut, StatutAbonnement.Expire), ct);

        // Only once the last session has started: until then a cancellation would give a session back.
        await db.Abonnements
            .Where(a => a.Statut == StatutAbonnement.Actif && a.NbSeances != null)
            .Where(a => db.Reservations.Count(r => r.AbonnementId == a.Id && r.Statut == StatutReservation.Confirmee
                && r.Seance.Statut != StatutSeance.Annulee) >= a.NbSeances)
            .Where(a => !db.Reservations.Any(r => r.AbonnementId == a.Id && r.Statut == StatutReservation.Confirmee
                && r.Seance.Statut != StatutSeance.Annulee && r.Seance.Debut > now))
            .ExecuteUpdateAsync(s => s.SetProperty(a => a.Statut, StatutAbonnement.Epuise), ct);

        // Its dates stay empty: like a card bought online, it starts at its first booking.
        await db.Database.ExecuteSqlAsync($"""
            UPDATE abonnement SET statut = 'actif'
            WHERE id IN (
                SELECT DISTINCT ON (a.client_id, f.activite_id) a.id
                FROM abonnement a
                JOIN formule f ON f.id = a.formule_id
                WHERE a.statut = 'en_file'
                  AND NOT EXISTS (
                      SELECT 1 FROM abonnement b
                      JOIN formule g ON g.id = b.formule_id
                      WHERE b.client_id = a.client_id AND g.activite_id = f.activite_id AND b.statut = 'actif')
                ORDER BY a.client_id, f.activite_id, a.achete_le, a.id)
            """, ct);
    }
}
