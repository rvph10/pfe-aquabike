using Kineline.Api.Common;
using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Abonnements;

// UC29: a pass past its end date is over. Its dates already stop bookings: the status keeps the screens and
// statistics right, and lets the next pass of the queue show as active.
public class AbonnementExpiration(IServiceScopeFactory scopes, TimeProvider time, ILogger<AbonnementExpiration> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1), time);
        do
        {
            try
            {
                await ExpireAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // The next run catches up: it expires every pass already over.
                logger.LogError(ex, "Passes could not be expired");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task<int> ExpireAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var today = Brussels.Today(time);
        return await db.Abonnements
            .Where(a => a.Statut == StatutAbonnement.Actif && a.DateFin < today)
            .ExecuteUpdateAsync(s => s.SetProperty(a => a.Statut, StatutAbonnement.Expire), ct);
    }
}
