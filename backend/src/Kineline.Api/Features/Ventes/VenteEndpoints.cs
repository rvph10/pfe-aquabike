using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Achats;
using Kineline.Api.Features.Auth;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Ventes;

// `Moyen`: "especes" or "qr_code", the two ways to pay at the front desk.
public record VenteRequest(Guid ClientId, long FormuleId, [Required] string Moyen);

// `Statut`: "actif", or "en_file" when the client already has a pass for this activity.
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
        if (!await db.Clients.AnyAsync(c => c.UtilisateurId == request.ClientId, ct))
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Client introuvable.");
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

        // As online, a second pass for the same activity waits until the current one is used up or expired.
        var busy = await db.Abonnements.AnyAsync(a => a.ClientId == request.ClientId && a.Formule.ActiviteId == formule.ActiviteId
            && (a.Statut == StatutAbonnement.Actif || a.Statut == StatutAbonnement.EnFile), ct);
        var now = time.GetUtcNow();
        var abonnement = new Abonnement
        {
            ClientId = request.ClientId,
            Formule = formule,
            AcheteLe = now,
            NbSeances = formule.NbSeances,
            PrixPaye = formule.Prix,
            Statut = busy ? StatutAbonnement.EnFile : StatutAbonnement.Actif,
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

        return TypedResults.Ok(new VenteResponse(abonnement.Id, busy ? "en_file" : "actif"));
    }
}
