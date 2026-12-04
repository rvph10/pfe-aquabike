using Kineline.Api.Common;
using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Suspensions;

// UC31 (GDPR): a medical certificate is kept until its `SupprimerApres` date, then its file and its row are deleted.
// The suspension stays, with its dates and the card it extended.
public class JustificatifPurge(
    IServiceScopeFactory scopes,
    IWebHostEnvironment environment,
    IConfiguration configuration,
    TimeProvider time,
    ILogger<JustificatifPurge> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(6), time);
        do
        {
            try
            {
                await PurgeAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // The next run catches up: it deletes every certificate past its date.
                logger.LogError(ex, "Medical certificates could not be deleted");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task<int> PurgeAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var today = Brussels.Today(time);
        var expired = await db.JustificatifsMedicaux.Where(j => j.SupprimerApres < today).ToListAsync(ct);

        var storage = Path.Combine(environment.ContentRootPath, configuration["Storage:Path"]!);
        foreach (var justificatif in expired)
        {
            // File first: if the row deletion fails, the next run finds the row again and the file is already gone.
            File.Delete(Path.Combine(storage, justificatif.CheminFichier));
            db.JustificatifsMedicaux.Remove(justificatif);
            await db.SaveChangesAsync(ct);
        }
        if (expired.Count > 0)
        {
            logger.LogInformation("{Count} medical certificates deleted", expired.Count);
        }
        return expired.Count;
    }
}
