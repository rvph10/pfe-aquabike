using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Stripe;
using Stripe.Checkout;

namespace Kineline.Api.Features.Achats;

public static class StripeWebhookEndpoints
{
    public static void MapStripeWebhookEndpoints(this IEndpointRouteBuilder app)
    {
        // Called by Stripe, not by the app: no user, the signature proves where the request comes from.
        app.MapPost("/stripe/webhook", Receive).AllowAnonymous();
    }

    // Stripe may send the same event more than once: only pending payments change.
    private static async Task<IResult> Receive(
        HttpRequest request,
        AppDbContext db,
        IOptions<StripeOptions> options,
        EmailQueue emails,
        TimeProvider time,
        CancellationToken ct)
    {
        var json = await new StreamReader(request.Body).ReadToEndAsync(ct);
        Event stripeEvent;
        try
        {
            // The API version of the events follows the Stripe account, not this library.
            stripeEvent = EventUtility.ConstructEvent(json, request.Headers["Stripe-Signature"], options.Value.WebhookSecret,
                throwOnApiVersionMismatch: false);
        }
        catch (StripeException)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Signature Stripe invalide.");
        }

        if (stripeEvent.Data.Object is not Session session)
        {
            return TypedResults.Ok();
        }

        var paid = stripeEvent.Type is EventTypes.CheckoutSessionCompleted or EventTypes.CheckoutSessionAsyncPaymentSucceeded
            && session.PaymentStatus == "paid";
        var failed = stripeEvent.Type is EventTypes.CheckoutSessionExpired or EventTypes.CheckoutSessionAsyncPaymentFailed;
        if (!paid && !failed)
        {
            return TypedResults.Ok();
        }

        var paiements = await db.Paiements
            .Include(p => p.Abonnement).ThenInclude(a => a.Formule).ThenInclude(f => f.Activite)
            .Where(p => p.Reference == session.Id && p.Statut == StatutPaiement.EnAttente)
            .ToListAsync(ct);
        foreach (var paiement in paiements)
        {
            if (paid)
            {
                paiement.Statut = StatutPaiement.Valide;
                paiement.PayeLe = time.GetUtcNow();
                // Dates stay empty: the card starts at the first booking.
                paiement.Abonnement.Statut = StatutAbonnement.Actif;
            }
            else
            {
                paiement.Statut = StatutPaiement.Annule;
            }
        }
        await db.SaveChangesAsync(ct);

        // Only when this event changed the order: a repeated event finds nothing pending and sends nothing.
        if (paid && paiements.Count > 0)
        {
            var clientId = paiements[0].Abonnement.ClientId;
            var client = await db.Users.Where(u => u.Id == clientId)
                .Select(u => new { u.Email, u.Prenom, u.Nom, Adresse = u.Client!.Adresse })
                .FirstAsync(ct);
            if (client.Email is not null)
            {
                emails.Enqueue(PaymentConfirmationEmail.Create(
                    client.Email,
                    $"{client.Prenom} {client.Nom}",
                    client.Adresse,
                    paiements.Min(p => p.Id),
                    paiements[0].PayeLe!.Value,
                    paiements.OrderBy(p => p.Id)
                        .Select(p => new LigneRecu(p.Abonnement.Formule.Activite.Nom, p.Abonnement.Formule.Nom, p.Montant))
                        .ToList()));
            }
        }
        return TypedResults.Ok();
    }
}
