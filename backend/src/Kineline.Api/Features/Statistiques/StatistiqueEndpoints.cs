using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Seances;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Statistiques;

// Over the last `Semaines` weeks. `Inscrits` counts the bookings, `Presents` the clients marked present.
public record RemplissageCreneau(long CreneauId, string Activite, short JourSemaine, TimeOnly HeureDebut, int Seances, int Places, int Inscrits, int Presents);

// `Venues`: sessions attended over the last `Semaines` weeks. `DepuisLe`: last session attended or, for a client
// who never came, the purchase of the card. `Absent` once it is `SemainesAbsence` weeks old.
public record FrequentationClient(Guid Id, string Nom, string Prenom, int Venues, DateTimeOffset? DerniereVenue, DateTimeOffset DepuisLe, bool Absent);

// Past sessions of the last `Semaines` weeks whose clients were asked to fill them (see SeanceRescue):
// `Sauvees` took place, `Annulees` were cancelled for too few clients anyway. A session cancelled for another
// reason (teacher ill) counts in neither.
public record RelancesSeances(int Sauvees, int Annulees);

public record StatistiquesResponse(int Semaines, int SemainesAbsence, RemplissageCreneau[] Creneaux, FrequentationClient[] Clients, RelancesSeances Relances);

public static class StatistiqueEndpoints
{
    private const int Semaines = 4;
    private const int SemainesAbsence = 3;

    public static void MapStatistiqueEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/statistiques", Get).RequireAuthorization(Policies.Admin);
    }

    // UC26. Cancelled sessions are left out; a booking without attendance taken counts as a visit.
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

        var cards = await db.Abonnements
            .Where(a => a.Statut == StatutAbonnement.Actif && (a.DateFin == null || a.DateFin >= today))
            .GroupBy(a => a.ClientId)
            .Select(g => new { ClientId = g.Key, Achat = g.Min(a => a.AcheteLe) })
            .ToListAsync(ct);
        var ids = cards.Select(c => c.ClientId).ToList();
        var visits = await db.Reservations
            .Where(r => ids.Contains(r.ClientId) && r.Statut == StatutReservation.Confirmee && r.Presence != Presence.Absent
                && r.Seance.Statut == StatutSeance.Planifiee && r.Seance.Debut < now)
            .GroupBy(r => r.ClientId)
            .Select(g => new { ClientId = g.Key, Venues = g.Count(r => r.Seance.Debut >= from), Derniere = g.Max(r => r.Seance.Debut) })
            .ToDictionaryAsync(v => v.ClientId, ct);
        var names = await db.Users
            .Where(u => ids.Contains(u.Id))
            .Select(u => new { u.Id, u.Nom, u.Prenom })
            .ToDictionaryAsync(u => u.Id, ct);
        var absentBefore = now.AddDays(-7 * SemainesAbsence);
        var clients = cards
            .Where(c => names.ContainsKey(c.ClientId))
            .Select(c =>
            {
                var visit = visits.GetValueOrDefault(c.ClientId);
                var depuis = visit?.Derniere ?? c.Achat;
                var user = names[c.ClientId];
                return new FrequentationClient(c.ClientId, user.Nom ?? "", user.Prenom ?? "", visit?.Venues ?? 0, visit?.Derniere, depuis, depuis < absentBefore);
            })
            .OrderBy(c => c.DepuisLe)
            .ToArray();

        var relancees = db.Seances.Where(s => s.RelanceLe != null && s.Debut >= from && s.Debut < now);
        var relances = new RelancesSeances(
            await relancees.CountAsync(s => s.Statut == StatutSeance.Planifiee, ct),
            await relancees.CountAsync(s => s.Statut == StatutSeance.Annulee && s.MotifAnnulation == SeanceAutoCancellation.Motif, ct));

        return TypedResults.Ok(new StatistiquesResponse(Semaines, SemainesAbsence, [.. remplissage], clients, relances));
    }
}
