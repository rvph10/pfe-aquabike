using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Stripe;
using Stripe.Checkout;

namespace Kineline.Api.Features.Achats;

// The same id may appear several times to buy the same pass twice.
public record AchatRequest([Required, MinLength(1), MaxLength(20)] long[] FormuleIds);

// `ClientSecret` lets the app show Stripe's payment form for this order.
public record AchatResponse(string Reference, decimal Total, string ClientSecret);

public record CarteAchetee(long AbonnementId, string Activite, string Formule, decimal Prix);

// `Statut`: "en_attente" until Stripe confirms, then "valide" or "annule".
public record AchatStatut(string Statut, decimal Total, CarteAchetee[] Cartes);

public static class AchatEndpoints
{
    // Stripe's shortest allowed lifetime for a Checkout session.
    private static readonly TimeSpan SessionLifetime = TimeSpan.FromMinutes(30);

    public static void MapAchatEndpoints(this IEndpointRouteBuilder app)
    {
        var achats = app.MapGroup("/achats").RequireAuthorization(Policies.Client);
        achats.MapPost("/", Buy);
        achats.MapGet("/{reference}", GetStatus);
    }

    // The cart becomes one card and one pending payment per pass, then a Stripe Checkout session.
    // Prices come from the database, never from the app. The Stripe webhook activates the cards once paid.
    private static async Task<IResult> Buy(
        AchatRequest request,
        ClaimsPrincipal principal,
        AppDbContext db,
        IStripeClient stripe,
        IOptions<StripeOptions> options,
        TimeProvider time,
        CancellationToken ct)
    {
        var clientId = Roles.ClientIdOf(principal)!.Value;
        if (!await db.Clients.AnyAsync(c => c.UtilisateurId == clientId && c.Actif, ct))
        {
            return ApiProblem.Create(StatusCodes.Status403Forbidden, ErrorCodes.AccountDisabled,
                "Votre compte est désactivé. Contactez l'accueil.");
        }
        var today = Brussels.Today(time);
        var ids = request.FormuleIds.Distinct().ToArray();
        var formules = await db.Formules
            .Include(f => f.Activite)
            .Where(f => ids.Contains(f.Id) && f.Actif && f.ValableDes <= today && f.Activite.Actif)
            .ToDictionaryAsync(f => f.Id, ct);
        if (formules.Count != ids.Length)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.FormulaUnavailable,
                "Une formule de votre panier n'est plus en vente. Retirez-la et réessayez.");
        }

        foreach (var essai in formules.Values.Where(f => f.EstEssai))
        {
            // A trial bought in a cancelled payment was never used: it can be bought again.
            if (request.FormuleIds.Count(id => id == essai.Id) > 1
                || await db.Abonnements.AnyAsync(a => a.ClientId == clientId && a.FormuleId == essai.Id
                    && !db.Paiements.Any(p => p.AbonnementId == a.Id && p.Statut == StatutPaiement.Annule), ct))
            {
                return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.TrialAlreadyUsed,
                    $"La formule d'essai {essai.Activite.Nom.ToLowerInvariant()} ne peut être achetée qu'une fois.");
            }
        }

        var email = await db.Users.Where(u => u.Id == clientId).Select(u => u.Email).FirstAsync(ct);
        var returnUrl = options.Value.ReturnUrl.TrimEnd('/');
        var sessionOptions = new SessionCreateOptions
        {
            // The payment form is shown inside the summary screen, not on a Stripe page.
            UiMode = "form",
            Mode = "payment",
            LineItems = request.FormuleIds
                .GroupBy(id => id)
                .Select(group => new SessionLineItemOptions
                {
                    Quantity = group.Count(),
                    PriceData = new SessionLineItemPriceDataOptions
                    {
                        Currency = "eur",
                        // Stripe counts in cents.
                        UnitAmount = (long)(formules[group.Key].Prix * 100),
                        ProductData = new SessionLineItemPriceDataProductDataOptions
                        {
                            Name = $"{formules[group.Key].Activite.Nom} · {formules[group.Key].Nom}",
                        },
                    },
                })
                .ToList(),
            CustomerEmail = email,
            ClientReferenceId = clientId.ToString(),
            ExpiresAt = time.GetUtcNow().Add(SessionLifetime).UtcDateTime,
            // Bancontact leaves for the bank's page, then comes back here.
            ReturnUrl = $"{returnUrl}/paiement-reussi?ref={{CHECKOUT_SESSION_ID}}",
            BillingAddressCollection = "auto",
            PhoneNumberCollection = new SessionPhoneNumberCollectionOptions { Enabled = false },
            AutomaticTax = new SessionAutomaticTaxOptions { Enabled = false },
            SubmitType = "auto",
        };
        // The payment methods are the ones turned on in the Stripe dashboard. This library version has no typed property for this one.
        sessionOptions.AddExtraParam("integration_identifier", "custom_embedded_web_0001");
        var session = await new SessionService(stripe).CreateAsync(sessionOptions, cancellationToken: ct);

        var now = time.GetUtcNow();
        var paiements = request.FormuleIds.Select(id => formules[id]).Select(formule => new Paiement
        {
            Abonnement = new Abonnement
            {
                ClientId = clientId,
                FormuleId = formule.Id,
                Formule = formule,
                AcheteLe = now,
                NbSeances = formule.NbSeances,
                PrixPaye = formule.Prix,
                Statut = StatutAbonnement.EnAttentePaiement,
            },
            Montant = formule.Prix,
            Moyen = MoyenPaiement.EnLigne,
            Reference = session.Id,
        }).ToList();
        db.Paiements.AddRange(paiements);
        await db.SaveChangesAsync(ct);

        return TypedResults.Created((string?)null, new AchatResponse(session.Id, paiements.Sum(p => p.Montant), session.ClientSecret));
    }

    // Read by the "payment done" screen until the webhook has confirmed the payment.
    private static async Task<IResult> GetStatus(string reference, ClaimsPrincipal principal, AppDbContext db, CancellationToken ct)
    {
        var clientId = Roles.ClientIdOf(principal)!.Value;
        var paiements = await db.Paiements
            .Where(p => p.Reference == reference && p.Abonnement.ClientId == clientId)
            .OrderBy(p => p.Id)
            .Select(p => new
            {
                p.Statut,
                Carte = new CarteAchetee(p.AbonnementId, p.Abonnement.Formule.Activite.Nom, p.Abonnement.Formule.Nom, p.Montant),
            })
            .ToListAsync(ct);
        if (paiements.Count == 0)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Commande introuvable.");
        }

        var statut = paiements.All(p => p.Statut == StatutPaiement.Valide) ? "valide"
            : paiements.Any(p => p.Statut == StatutPaiement.Annule) ? "annule"
            : "en_attente";
        return TypedResults.Ok(new AchatStatut(statut, paiements.Sum(p => p.Carte.Prix), paiements.Select(p => p.Carte).ToArray()));
    }
}
