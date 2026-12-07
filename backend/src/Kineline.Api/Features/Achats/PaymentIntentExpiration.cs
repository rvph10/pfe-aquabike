using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore;
using Stripe;

namespace Kineline.Api.Features.Achats;

// Stripe ends a website's Checkout session after 30 minutes, but never a phone app's PaymentIntent.
// This cancels the phone orders left unpaid as long at Stripe; the payment_intent.canceled webhook then
// cancels the order and its cards, as for an expired session.
public class PaymentIntentExpiration(
    IServiceScopeFactory scopes,
    TimeProvider time,
    ILogger<PaymentIntentExpiration> logger) : BackgroundService
{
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
                // The next run catches up: it looks at every phone order still unpaid.
                logger.LogError(ex, "Unpaid phone orders could not be cancelled");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task CancelAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var limit = time.GetUtcNow() - AchatEndpoints.SessionLifetime;
        var references = await db.Paiements
            .Where(p => p.Statut == StatutPaiement.EnAttente && p.Reference!.StartsWith("pi_") && p.Abonnement.AcheteLe <= limit)
            .Select(p => p.Reference!)
            .Distinct()
            .ToListAsync(ct);
        if (references.Count == 0) return;

        // Asked for only now: without Stripe keys the API still starts, as everything but the payment works.
        var service = new PaymentIntentService(scope.ServiceProvider.GetRequiredService<IStripeClient>());
        foreach (var reference in references)
        {
            try
            {
                await service.CancelAsync(reference, cancellationToken: ct);
            }
            catch (StripeException ex)
            {
                // Paid or cancelled meanwhile: that event's own webhook settles the order. The others still get cancelled.
                logger.LogWarning(ex, "Phone payment {Reference} could not be cancelled", reference);
            }
        }
    }
}
