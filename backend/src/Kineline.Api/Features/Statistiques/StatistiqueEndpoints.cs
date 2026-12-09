using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Seances;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Statistiques;

// Over the last `Semaines` weeks. `Inscrits` counts the bookings, `Presents` the clients marked present.
public record RemplissageCreneau(long CreneauId, string Activite, short JourSemaine, TimeOnly HeureDebut, int Seances, int Places, int Inscrits, int Presents);

// Past sessions of the last `Semaines` weeks whose clients were asked to fill them (see SeanceRescue):
// `Sauvees` took place, `Annulees` were cancelled for too few clients anyway. A session cancelled for another
// reason (teacher ill) counts in neither.
public record RelancesSeances(int Sauvees, int Annulees);

public record StatistiquesResponse(int Semaines, RemplissageCreneau[] Creneaux, RelancesSeances Relances);

public static class StatistiqueEndpoints
{
    private const int Semaines = 4;

    public static void MapStatistiqueEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/statistiques", Get).RequireAuthorization(Policies.Admin);
    }

    // UC26. Cancelled sessions are left out.
    private static async Task<IResult> Get(AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var now = time.GetUtcNow();
        var today = Brussels.Today(time);
        var from = Brussels.StartOf(today.AddDays(-7 * Semaines));

        var seances = await db.Seances
            .Where(s => s.CreneauId != null && s.Statut == StatutSeance.Planifiee && s.Debut >= from && s.Debut < now)
            .Select(s => new
            {
                CreneauId = s.CreneauId!.Value,
                s.Capacite,
                Inscrits = db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee),
                Presents = db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee && r.Presence == Presence.Present),
            })
            .ToListAsync(ct);
        var used = seances.Select(s => s.CreneauId).Distinct().ToList();
        var creneaux = await db.Creneaux
            .Where(c => used.Contains(c.Id) || (c.Actif && c.Activite.Actif))
            .OrderBy(c => c.Activite.Nom)
            .ThenBy(c => c.JourSemaine)
            .ThenBy(c => c.HeureDebut)
            .Select(c => new { c.Id, Activite = c.Activite.Nom, c.JourSemaine, c.HeureDebut })
            .ToListAsync(ct);
        var remplissage = creneaux.Select(c =>
        {
            var mine = seances.Where(s => s.CreneauId == c.Id).ToList();
            return new RemplissageCreneau(c.Id, c.Activite, c.JourSemaine, c.HeureDebut, mine.Count,
                mine.Sum(s => s.Capacite), mine.Sum(s => s.Inscrits), mine.Sum(s => s.Presents));
        });

        var relancees = db.Seances.Where(s => s.RelanceLe != null && s.Debut >= from && s.Debut < now);
        var relances = new RelancesSeances(
            await relancees.CountAsync(s => s.Statut == StatutSeance.Planifiee, ct),
            await relancees.CountAsync(s => s.Statut == StatutSeance.Annulee && s.MotifAnnulation == SeanceAutoCancellation.Motif, ct));

        return TypedResults.Ok(new StatistiquesResponse(Semaines, [.. remplissage], relances));
    }
}
