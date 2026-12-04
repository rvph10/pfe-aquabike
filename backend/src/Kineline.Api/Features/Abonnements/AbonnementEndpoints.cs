using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Achats;
using Kineline.Api.Features.Auth;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Abonnements;

// `Statut`: "actif", or "en_file" / "en_attente_paiement" for a pass that has not started (see AbonnementQueue).
// `SeancesRestantes` is null for unlimited passes.
public record AbonnementResponse(
    long Id,
    string Activite,
    string Formule,
    string Statut,
    short? NbSeances,
    int? SeancesRestantes,
    DateOnly? DateDebut,
    DateOnly? DateFin);

public static class AbonnementEndpoints
{
    public static void MapAbonnementEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/abonnements", GetMine).RequireAuthorization(Policies.Client);
    }

    // UC08: the client's current passes, then the ones waiting to start.
    private static async Task<IResult> GetMine(ClaimsPrincipal principal, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var clientId = Roles.ClientIdOf(principal)!.Value;
        var queued = await AbonnementQueue.QueuedIds(db, clientId, Brussels.Today(time)).ToListAsync(ct);
        var abonnements = await db.Abonnements
            .Where(a => a.ClientId == clientId
                && (a.Statut == StatutAbonnement.Actif
                    || a.Statut == StatutAbonnement.EnFile
                    || a.Statut == StatutAbonnement.EnAttentePaiement)
                // A card whose online payment was cancelled or expired was never bought.
                && !db.Paiements.Any(p => p.AbonnementId == a.Id && p.Statut == StatutPaiement.Annule))
            .OrderBy(a => a.Statut != StatutAbonnement.Actif)
            .ThenBy(a => a.Formule.Activite.Nom)
            .ThenBy(a => a.AcheteLe)
            .Select(a => new
            {
                a.Id,
                Activite = a.Formule.Activite.Nom,
                Formule = a.Formule.Nom,
                a.Statut,
                a.NbSeances,
                Utilisees = db.Reservations.Count(r => r.AbonnementId == a.Id && r.Statut == StatutReservation.Confirmee
                    && r.Seance.Statut != StatutSeance.Annulee),
                a.DateDebut,
                a.DateFin,
            })
            .ToListAsync(ct);

        return TypedResults.Ok(abonnements.Select(a => new AbonnementResponse(
            a.Id,
            a.Activite,
            a.Formule,
            a.Statut switch
            {
                StatutAbonnement.Actif when queued.Contains(a.Id) => "en_file",
                StatutAbonnement.Actif => "actif",
                StatutAbonnement.EnFile => "en_file",
                _ => "en_attente_paiement",
            },
            a.NbSeances,
            a.NbSeances - a.Utilisees,
            a.DateDebut,
            a.DateFin)));
    }
}
