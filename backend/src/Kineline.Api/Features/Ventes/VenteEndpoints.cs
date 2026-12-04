using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Achats;
using Kineline.Api.Features.Auth;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Ventes;

// `Moyen`: "especes" or "qr_code", the two ways to pay at the front desk.
public record VenteRequest(Guid ClientId, long FormuleId, [Required] string Moyen);

// `Statut`: "actif", or "en_file" when the pass waits behind another one of the same activity (see AbonnementQueue).
public record VenteResponse(long AbonnementId, string Statut);

public static class VenteEndpoints
{
    public static void MapVenteEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost("/ventes", Sell).RequireAuthorization(Policies.Staff);
    }

    // The employee records the sale once the money is received. As online, the pass starts at its first booking.
    private static async Task<IResult> Sell(
        VenteRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        TimeProvider time,
        CancellationToken ct)
    {
        MoyenPaiement? moyen = request.Moyen switch
        {
            "especes" => MoyenPaiement.Especes,
            "qr_code" => MoyenPaiement.QrCode,
            _ => null,
        };
        if (moyen is null)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Choisissez espèces ou QR code.");
        }
        var actif = await db.Clients.Where(c => c.UtilisateurId == request.ClientId).Select(c => (bool?)c.Actif).FirstOrDefaultAsync(ct);
        if (actif is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Client introuvable.");
        }
        if (actif == false)
        {
            return ApiProblem.Create(StatusCodes.Status403Forbidden, ErrorCodes.AccountDisabled, "Ce client est désactivé.");
        }

        var today = Brussels.Today(time);
        var formule = await db.Formules
            .Include(f => f.Activite)
            .FirstOrDefaultAsync(f => f.Id == request.FormuleId && f.Actif && f.Activite.Actif && f.ValableDes <= today, ct);
        if (formule is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Formule introuvable.");
        }
        // Same rule as online: a trial whose online payment was cancelled was never used.
        if (formule.EstEssai && await db.Abonnements.AnyAsync(a => a.ClientId == request.ClientId && a.FormuleId == formule.Id
                && !db.Paiements.Any(p => p.AbonnementId == a.Id && p.Statut == StatutPaiement.Annule), ct))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.TrialAlreadyUsed,
                $"Ce client a déjà eu la formule d'essai {formule.Activite.Nom.ToLowerInvariant()}.");
        }

        var now = time.GetUtcNow();
        var abonnement = new Abonnement
        {
            ClientId = request.ClientId,
            Formule = formule,
            AcheteLe = now,
            NbSeances = formule.NbSeances,
            PrixPaye = formule.Prix,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        // A free trial has nothing to cash in.
        if (formule.Prix > 0)
        {
            db.Paiements.Add(new Paiement
            {
                Abonnement = abonnement,
                Montant = formule.Prix,
                Moyen = moyen.Value,
                Statut = StatutPaiement.Valide,
                EncaissePar = Guid.Parse(users.GetUserId(principal)!),
                PayeLe = now,
            });
        }
        await db.SaveChangesAsync(ct);

        var queued = await AbonnementQueue.QueuedIds(db, request.ClientId, today).ContainsAsync(abonnement.Id, ct);
        return TypedResults.Ok(new VenteResponse(abonnement.Id, queued ? "en_file" : "actif"));
    }
}
