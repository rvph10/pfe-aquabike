using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Ventes;

public record FormuleResponse(long Id, string Activite, string Nom, short? NbSeances, short ValiditeSemaines, decimal Prix);

// `Moyen`: "especes" or "qr_code", the two ways to pay at the front desk.
public record VenteRequest(Guid ClientId, long FormuleId, [Required] string Moyen);

public record VenteResponse(long AbonnementId, DateOnly DateDebut, DateOnly DateFin);

public static class VenteEndpoints
{
    public static void MapVenteEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/formules", GetFormules).RequireAuthorization(Policies.Staff);
        app.MapPost("/ventes", Sell).RequireAuthorization(Policies.Staff);
    }

    private static async Task<IResult> GetFormules(AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var today = Brussels.Today(time);
        var formules = await db.Formules
            .Where(f => f.Actif && f.Activite.Actif && f.ValableDes <= today)
            .OrderBy(f => f.Activite.Nom).ThenBy(f => f.Prix)
            .Select(f => new FormuleResponse(f.Id, f.Activite.Nom, f.Nom, f.NbSeances, f.ValiditeSemaines, f.Prix))
            .ToListAsync(ct);
        return TypedResults.Ok(formules);
    }

    // The employee records the sale once the money is received: the pass is active from today.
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
            .FirstOrDefaultAsync(f => f.Id == request.FormuleId && f.Actif && f.Activite.Actif && f.ValableDes <= today, ct);
        if (formule is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Formule introuvable.");
        }

        var now = time.GetUtcNow();
        var abonnement = new Abonnement
        {
            ClientId = request.ClientId,
            Formule = formule,
            AcheteLe = now,
            DateDebut = today,
            DateFin = today.AddDays(7 * formule.ValiditeSemaines),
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

        return TypedResults.Ok(new VenteResponse(abonnement.Id, abonnement.DateDebut.Value, abonnement.DateFin.Value));
    }
}
