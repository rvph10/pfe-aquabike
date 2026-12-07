using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Employes;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Reservations;

// One email a day to the managers, in the morning: the bookings the clients cancelled themselves the days before.
public class CancellationDigest(
    IServiceScopeFactory scopes,
    EmailQueue emails,
    TimeProvider time,
    ILogger<CancellationDigest> logger) : BackgroundService
{
    // Brussels time.
    private const int SendHour = 7;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(15), time);
        do
        {
            try
            {
                await SendAsync(time.GetUtcNow(), stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // The next run catches up: a cancellation waits until a summary lists it.
                logger.LogError(ex, "The cancellation summary could not be sent");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    // Each cancellation is listed once: the runs after the first of the day, or after a restart, find nothing to send.
    public async Task<int> SendAsync(DateTimeOffset now, CancellationToken ct)
    {
        if (TimeZoneInfo.ConvertTime(now, Brussels.Zone).Hour < SendHour)
        {
            return 0;
        }
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var today = Brussels.StartOf(Brussels.DateOf(now));
        var cancelled = await db.Reservations
            .Where(r => r.AnnuleeParClient && !r.Signalee && r.AnnuleeLe < today)
            .OrderBy(r => r.AnnuleeLe)
            .Join(db.Users, r => r.ClientId, u => u.Id, (r, u) => new
            {
                r.Id,
                u.Prenom,
                u.Nom,
                Activite = r.Seance.Activite.Nom,
                r.Seance.Debut,
                AnnuleeLe = r.AnnuleeLe!.Value,
            })
            .ToListAsync(ct);
        if (cancelled.Count == 0)
        {
            return 0;
        }

        var managers = await Managers.ListAsync(db, ct);
        var ids = cancelled.Select(c => c.Id).ToList();
        await db.Reservations.Where(r => ids.Contains(r.Id)).ExecuteUpdateAsync(s => s.SetProperty(r => r.Signalee, true), ct);
        var bookings = cancelled.Select(c => new CancelledBooking($"{c.Prenom} {c.Nom}", c.Activite, c.Debut, c.AnnuleeLe)).ToList();
        foreach (var manager in managers)
        {
            emails.Enqueue(CancellationDigestEmail.Create(manager.Email, manager.Prenom, bookings));
        }
        return cancelled.Count;
    }
}
