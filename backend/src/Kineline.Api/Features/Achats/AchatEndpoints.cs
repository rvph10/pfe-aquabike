using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Achats;

// The same id may appear several times to buy the same pass twice.
public record AchatRequest([Required, MinLength(1), MaxLength(20)] long[] FormuleIds);

public record CarteAchetee(long AbonnementId, string Activite, string Formule, decimal Prix);

public record AchatResponse(string Reference, decimal Total, CarteAchetee[] Cartes);

public static class AchatEndpoints
{
    public static void MapAchatEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost("/achats", Buy).RequireAuthorization(Policies.Client);
    }

    // The cart becomes one card and one pending payment per pass, all with the same reference.
    // Prices come from the database, never from the app. Dates stay empty until the first booking.
    private static async Task<IResult> Buy(
        AchatRequest request,
        ClaimsPrincipal principal,
        AppDbContext db,
        TimeProvider time,
        CancellationToken ct)
    {
        var clientId = Roles.ClientIdOf(principal)!.Value;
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
            if (request.FormuleIds.Count(id => id == essai.Id) > 1
                || await db.Abonnements.AnyAsync(a => a.ClientId == clientId && a.FormuleId == essai.Id, ct))
            {
                return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.TrialAlreadyUsed,
                    $"La formule d'essai {essai.Activite.Nom.ToLowerInvariant()} ne peut être achetée qu'une fois.");
            }
        }

        var reference = Guid.NewGuid().ToString("N");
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
            Reference = reference,
        }).ToList();
        db.Paiements.AddRange(paiements);
        await db.SaveChangesAsync(ct);

        var cartes = paiements
            .Select(p => new CarteAchetee(p.AbonnementId, p.Abonnement.Formule.Activite.Nom, p.Abonnement.Formule.Nom, p.Montant))
            .ToArray();
        return TypedResults.Created((string?)null, new AchatResponse(reference, cartes.Sum(c => c.Prix), cartes));
    }
}
