using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Seances;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Statistiques;

// Over the period. `Inscrits` counts the bookings, `Presents` the clients marked present, `Annulees` the sessions
// cancelled for too few clients, `EnAttente` everyone who joined a waiting list.
public record RemplissageCreneau(
    long CreneauId, string Activite, short JourSemaine, TimeOnly HeureDebut, int Seances, int Places, int Inscrits, int Presents,
    int Annulees, int EnAttente);

// The sessions that took place over a period, then `Prevues` (every session planned, cancelled ones included),
// `AnnuleesFauteInscrits` and `ClientsActifs` (clients with a card running on the period's last day).
public record Bilan(int Seances, int Places, int Inscrits, int Presents, int Absents, int Prevues, int AnnuleesFauteInscrits, int ClientsActifs);

public record SemaineInscrits(DateOnly Debut, int Places, int Inscrits);

public record ActiviteStatistiques(long Id, string Nom);

// `Venues`: sessions attended over the period. `DepuisLe`: last session attended or, for a client who never came,
// the purchase of the card. `Absent` once it is `SemainesAbsence` weeks old.
public record FrequentationClient(Guid Id, string Nom, string Prenom, int Venues, DateTimeOffset? DerniereVenue, DateTimeOffset DepuisLe, bool Absent);

// Past sessions of the period whose clients were asked to fill them (see SeanceRescue): `Sauvees` took place,
// `Annulees` were cancelled for too few clients anyway. A session cancelled for another reason (teacher ill) counts
// in neither.
public record RelancesSeances(int Sauvees, int Annulees);

// `Periode` runs from `Du` to `Au`, `Precedente` over as many weeks just before, to compare.
public record StatistiquesResponse(
    int Semaines,
    DateOnly Du,
    DateOnly Au,
    ActiviteStatistiques[] Activites,
    Bilan Periode,
    Bilan Precedente,
    SemaineInscrits[] ParSemaine,
    RemplissageCreneau[] Creneaux,
    int SemainesAbsence,
    FrequentationClient[] Clients,
    RelancesSeances Relances);

public static class StatistiqueEndpoints
{
    // 4 weeks, 3 months, 12 months.
    private static readonly int[] Periodes = [4, 13, 52];
    private const int SemainesAbsence = 3;

    private record SeanceStat(
        long? CreneauId, DateTimeOffset Debut, int Capacite, bool Tenue, bool FauteInscrits, int Inscrits, int Presents, int Absents, int EnAttente);

    public static void MapStatistiqueEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/statistiques", Get).RequireAuthorization(Policies.Admin);
    }

    // UC26. Sessions cancelled by the centre are left out of the figures; a booking without attendance taken counts as a visit.
    private static async Task<IResult> Get(int? semaines, long? activiteId, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var weeks = semaines ?? Periodes[0];
        if (!Periodes.Contains(weeks))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Période inconnue.");
        }
        var now = time.GetUtcNow();
        var today = Brussels.Today(time);
        var du = today.AddDays(-7 * weeks + 1);
        var from = Brussels.StartOf(du);
        var before = Brussels.StartOf(du.AddDays(-7 * weeks));

        var all = await db.Seances
            .Where(s => s.Debut >= before && s.Debut < now && (activiteId == null || s.ActiviteId == activiteId))
            .Select(s => new SeanceStat(
                s.CreneauId,
                s.Debut,
                s.Capacite,
                s.Statut == StatutSeance.Planifiee,
                s.Statut == StatutSeance.Annulee && s.MotifAnnulation == SeanceAutoCancellation.Motif,
                db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee),
                db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee && r.Presence == Presence.Present),
                db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee && r.Presence == Presence.Absent),
                db.InscriptionsAttente.Count(i => i.SeanceId == s.Id)))
            .ToListAsync(ct);
        var current = all.Where(s => s.Debut >= from).ToList();

        // Clients with a card that runs on `day`, whatever became of it since.
        async Task<int> ActiveClientsAsync(DateOnly day) => await db.Abonnements
            .Where(a => a.DateDebut <= day && (a.DateFin == null || a.DateFin >= day)
                && a.Statut != StatutAbonnement.EnAttentePaiement && a.Statut != StatutAbonnement.EnFile && a.Statut != StatutAbonnement.Rembourse
                && (activiteId == null || a.Formule.ActiviteId == activiteId))
            .Select(a => a.ClientId)
            .Distinct()
            .CountAsync(ct);

        static Bilan BilanOf(List<SeanceStat> list, int clients)
        {
            var held = list.Where(s => s.Tenue).ToList();
            return new Bilan(held.Count, held.Sum(s => s.Capacite), held.Sum(s => s.Inscrits), held.Sum(s => s.Presents),
                held.Sum(s => s.Absents), list.Count, list.Count(s => s.FauteInscrits), clients);
        }

        var periode = BilanOf(current, await ActiveClientsAsync(today));
        var precedente = BilanOf([.. all.Where(s => s.Debut < from)], await ActiveClientsAsync(du.AddDays(-1)));

        var parSemaine = Enumerable.Range(0, weeks)
            .Select(week =>
            {
                var start = du.AddDays(7 * week);
                var held = current.Where(s => s.Tenue && Brussels.DateOf(s.Debut) >= start && Brussels.DateOf(s.Debut) < start.AddDays(7)).ToList();
                return new SemaineInscrits(start, held.Sum(s => s.Capacite), held.Sum(s => s.Inscrits));
            })
            .ToArray();

        var used = current.Where(s => s.CreneauId != null).Select(s => s.CreneauId!.Value).Distinct().ToList();
        var creneaux = await db.Creneaux
            .Where(c => (used.Contains(c.Id) || (c.Actif && c.Activite.Actif)) && (activiteId == null || c.ActiviteId == activiteId))
            .OrderBy(c => c.Activite.Nom)
            .ThenBy(c => c.JourSemaine)
            .ThenBy(c => c.HeureDebut)
            .Select(c => new { c.Id, Activite = c.Activite.Nom, c.JourSemaine, c.HeureDebut })
            .ToListAsync(ct);
        var remplissage = creneaux.Select(c =>
        {
            var mine = current.Where(s => s.CreneauId == c.Id).ToList();
            var held = mine.Where(s => s.Tenue).ToList();
            return new RemplissageCreneau(c.Id, c.Activite, c.JourSemaine, c.HeureDebut, held.Count, held.Sum(s => s.Capacite),
                held.Sum(s => s.Inscrits), held.Sum(s => s.Presents), mine.Count(s => s.FauteInscrits), held.Sum(s => s.EnAttente));
        });

        var activites = await db.Activites
            .Where(a => a.Actif || db.Seances.Any(s => s.ActiviteId == a.Id && s.Debut >= from))
            .OrderBy(a => a.Nom)
            .Select(a => new ActiviteStatistiques(a.Id, a.Nom))
            .ToArrayAsync(ct);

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

        var relancees = db.Seances.Where(s => s.RelanceLe != null && s.Debut >= from && s.Debut < now
            && (activiteId == null || s.ActiviteId == activiteId));
        var relances = new RelancesSeances(
            await relancees.CountAsync(s => s.Statut == StatutSeance.Planifiee, ct),
            await relancees.CountAsync(s => s.Statut == StatutSeance.Annulee && s.MotifAnnulation == SeanceAutoCancellation.Motif, ct));

        return TypedResults.Ok(new StatistiquesResponse(weeks, du, today, activites, periode, precedente, parSemaine, [.. remplissage],
            SemainesAbsence, clients, relances));
    }
}
