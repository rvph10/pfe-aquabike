using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Seances;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Planning;

// `Manquants`: the clients still needed while the session is to save, see SeanceRescue.
public record PlanningSeance(
    long Id,
    string Activite,
    DateTimeOffset Debut,
    DateTimeOffset Fin,
    int Capacite,
    int PlacesLibres,
    bool Annulee,
    bool Reservee,
    int? Manquants);

// Precedent and Suivant are the first days of the previous and next periods, null at the ends.
public record PlanningResponse(
    DateOnly Debut,
    DateOnly Fin,
    DateOnly? Precedent,
    DateOnly? Suivant,
    string[] Activites,
    PlanningSeance[] Seances);

public static class PlanningEndpoints
{
    public const int Days = 7;

    public static void MapPlanningEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/planning", GetDays);
    }

    // Seven days from `du` (today by default), between today and the last generated sessions.
    // Open to visitors; a signed-in client also sees which sessions they booked.
    private static async Task<Ok<PlanningResponse>> GetDays(
        DateOnly? du,
        ClaimsPrincipal principal,
        AppDbContext db,
        TimeProvider time,
        CancellationToken ct)
    {
        var today = Brussels.Today(time);
        var last = today.AddDays(Days * (SeanceGenerator.WeeksAhead - 1));
        DateOnly Clamp(DateOnly day) => day < today ? today : day > last ? last : day;
        var start = Clamp(du ?? today);
        var from = Brussels.StartOf(start);
        var to = Brussels.StartOf(start.AddDays(Days));
        var clientId = Roles.ClientIdOf(principal);

        var now = time.GetUtcNow();
        var seances = (await db.Seances
                .Where(s => s.Debut >= from && s.Debut < to)
                .OrderBy(s => s.Debut)
                .ThenBy(s => s.Activite.Nom)
                .Select(s => new
                {
                    s.Id,
                    Activite = s.Activite.Nom,
                    s.Debut,
                    s.Fin,
                    s.Capacite,
                    Inscrits = db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee),
                    Held = db.InscriptionsAttente.Count(i => i.SeanceId == s.Id && i.Statut == StatutAttente.Notifiee
                        && (clientId == null || i.ClientId != clientId)),
                    Annulee = s.Statut == StatutSeance.Annulee,
                    Reservee = clientId != null && db.Reservations.Any(r =>
                        r.SeanceId == s.Id && r.ClientId == clientId && r.Statut == StatutReservation.Confirmee),
                })
                .ToListAsync(ct))
            .Select(s => new PlanningSeance(s.Id, s.Activite, s.Debut, s.Fin, s.Capacite, s.Capacite - s.Inscrits - s.Held,
                s.Annulee, s.Reservee, SeanceRescue.MissingOf(s.Debut, s.Annulee, s.Inscrits, s.Capacite - s.Inscrits - s.Held, now)))
            .ToArray();
        var activites = await db.Activites
            .Where(a => a.Actif)
            .OrderBy(a => a.Nom)
            .Select(a => a.Nom)
            .ToArrayAsync(ct);

        return TypedResults.Ok(new PlanningResponse(
            start,
            start.AddDays(Days - 1),
            start > today ? Clamp(start.AddDays(-Days)) : null,
            start < last ? Clamp(start.AddDays(Days)) : null,
            activites,
            seances));
    }
}
