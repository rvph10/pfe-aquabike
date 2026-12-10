using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Reservations;
using Kineline.Api.Features.Seances;
using Kineline.Api.Infrastructure.Email;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.Presences;

// `EnAttente`: clients on the waiting list, those offered a freed place included.
public record SeanceDuJour(long Id, string Activite, DateTimeOffset Debut, DateTimeOffset Fin, int Capacite, int Inscrits, int Pointes, int EnAttente, bool Annulee);

public record JourResponse(DateOnly Jour, SeanceDuJour[] Seances);

// `Presence`: "non_pointe", "present" or "absent". `SeancesRestantes` is null for unlimited passes.
// `FinProche`: the pass ends within a week or has at most one session left, so the front desk can mention it.
// `SansCompte`: no email, so the front desk calls the client when something changes.
public record Inscrit(
    long ReservationId,
    Guid ClientId,
    string Nom,
    string Prenom,
    string Presence,
    int? SeancesRestantes,
    DateOnly? DateFin,
    bool FinProche,
    DateTimeOffset ReserveeLe,
    bool SansCompte);

// The waiting list, in the order places are offered. `Statut`: "prevenu" when a freed place is held for them until
// `ExpireLe`, else "en_attente". Only the staff see it, never the clients (client meeting of 7/12).
public record ClientEnAttente(Guid ClientId, string Nom, string Prenom, string Statut, DateTimeOffset InscritLe, DateTimeOffset? ExpireLe);

// `PlacesLibres` leaves out the places held for waiting clients until they answer. `CapaciteActivite` is the most
// places the session can get back after a machine is repaired.
public record SeancePresences(
    long Id,
    string Activite,
    DateTimeOffset Debut,
    DateTimeOffset Fin,
    int Capacite,
    int CapaciteActivite,
    int PlacesLibres,
    bool Annulee,
    Inscrit[] Inscrits,
    ClientEnAttente[] Attente);

// A session that will be cancelled at `Echeance` unless `Requis` clients are booked; `Relancee` once the clients who
// could come were asked by email (see SeanceRescue).
public record SeanceMenacee(long Id, string Activite, DateTimeOffset Debut, int Inscrits, int Requis, DateTimeOffset Echeance, bool Relancee);

// A freed place held for a waiting client until `ExpireLe`.
public record PlaceProposee(long SeanceId, string Activite, DateTimeOffset Debut, string Nom, string Prenom, DateTimeOffset ExpireLe);

// What the desk should follow up now, whatever day the screen shows.
public record ATraiterResponse(SeanceMenacee[] Menacees, PlaceProposee[] PlacesProposees);

// `Requis`: the clients needed for a coming session that would be cancelled for too few clients, else null.
public record SeanceSemaine(
    long Id,
    string Activite,
    DateTimeOffset Debut,
    int Capacite,
    int Inscrits,
    int EnAttente,
    bool Annulee,
    string? Motif,
    int? Requis);

// From Monday `Du` to Sunday `Au`.
public record SemaineResponse(DateOnly Du, DateOnly Au, string[] Activites, SeanceSemaine[] Seances);

public record PresenceRequest(string Presence);

public record WalkInRequest(Guid ClientId);

public record TousPresentsResponse(int Pointes);

// UC18: the front desk takes the attendance, in place of the paper sheet. Absences feed the statistics (UC26).
public static class PresenceEndpoints
{
    public static void MapPresenceEndpoints(this IEndpointRouteBuilder app)
    {
        var presences = app.MapGroup("/presences").RequireAuthorization(Policies.Staff);
        presences.MapGet("/", GetDay);
        presences.MapGet("/a-traiter", GetToDo);
        presences.MapGet("/semaine", GetWeek);
        presences.MapGet("/seances/{id:long}", GetSeance);
        presences.MapPut("/reservations/{id:long}", Mark);
        presences.MapPost("/seances/{id:long}/tous-presents", MarkAllPresent);
        presences.MapPost("/seances/{id:long}/sans-reservation", AddWalkIn);
    }

    private static async Task<IResult> GetDay(DateOnly? jour, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var day = jour ?? Brussels.Today(time);
        var from = Brussels.StartOf(day);
        var to = Brussels.StartOf(day.AddDays(1));
        var seances = await db.Seances
            .Where(s => s.Debut >= from && s.Debut < to)
            .OrderBy(s => s.Debut)
            .ThenBy(s => s.Activite.Nom)
            .Select(s => new SeanceDuJour(
                s.Id,
                s.Activite.Nom,
                s.Debut,
                s.Fin,
                s.Capacite,
                db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee),
                db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee && r.Presence != Presence.NonPointe),
                db.InscriptionsAttente.Count(i => i.SeanceId == s.Id && (i.Statut == StatutAttente.EnAttente || i.Statut == StatutAttente.Notifiee)),
                s.Statut == StatutSeance.Annulee))
            .ToArrayAsync(ct);
        return TypedResults.Ok(new JourResponse(day, seances));
    }

    // The week holding `jour` (today by default), past days included, for the staff planning.
    private static async Task<IResult> GetWeek(DateOnly? jour, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var day = jour ?? Brussels.Today(time);
        var monday = day.AddDays(-(((int)day.DayOfWeek + 6) % 7));
        var from = Brussels.StartOf(monday);
        var to = Brussels.StartOf(monday.AddDays(7));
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
                    s.Capacite,
                    Inscrits = db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee),
                    EnAttente = db.InscriptionsAttente.Count(i => i.SeanceId == s.Id
                        && (i.Statut == StatutAttente.EnAttente || i.Statut == StatutAttente.Notifiee)),
                    Annulee = s.Statut == StatutSeance.Annulee,
                    s.MotifAnnulation,
                })
                .ToListAsync(ct))
            .Select(s => new SeanceSemaine(s.Id, s.Activite, s.Debut, s.Capacite, s.Inscrits, s.EnAttente, s.Annulee,
                s.Annulee ? s.MotifAnnulation : null,
                !s.Annulee && s.Inscrits <= SeanceAutoCancellation.MaxInscrits && SeanceAutoCancellation.DeadlineOf(s.Debut) > now
                    ? SeanceAutoCancellation.MaxInscrits + 1
                    : null))
            .ToArray();
        var activites = await db.Activites.Where(a => a.Actif).OrderBy(a => a.Nom).Select(a => a.Nom).ToArrayAsync(ct);
        return TypedResults.Ok(new SemaineResponse(monday, monday.AddDays(6), activites, seances));
    }

    private static async Task<IResult> GetToDo(AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var now = time.GetUtcNow();
        // Shown from the day before the deadline, when the clients who could come are asked to book (SeanceRescue).
        var menacees = (await db.Seances
                .Where(s => s.Statut == StatutSeance.Planifiee && s.Debut > now && s.Debut <= now.AddDays(2))
                .Select(s => new
                {
                    s.Id,
                    Activite = s.Activite.Nom,
                    s.Debut,
                    Inscrits = db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee),
                    Relancee = s.RelanceLe != null,
                })
                .ToListAsync(ct))
            .Where(s => s.Inscrits <= SeanceAutoCancellation.MaxInscrits)
            .Select(s => new SeanceMenacee(s.Id, s.Activite, s.Debut, s.Inscrits, SeanceAutoCancellation.MaxInscrits + 1,
                SeanceAutoCancellation.DeadlineOf(s.Debut), s.Relancee))
            .Where(s => s.Echeance > now && s.Echeance - now <= TimeSpan.FromDays(1))
            .OrderBy(s => s.Debut)
            .ToArray();
        var places = await db.InscriptionsAttente
            .Where(i => i.Statut == StatutAttente.Notifiee && i.ExpireLe > now)
            .OrderBy(i => i.ExpireLe)
            .Join(db.Users, i => i.ClientId, u => u.Id, (i, u) => new PlaceProposee(
                i.SeanceId, i.Seance.Activite.Nom, i.Seance.Debut, u.Nom ?? "", u.Prenom ?? "", i.ExpireLe!.Value))
            .ToArrayAsync(ct);
        return TypedResults.Ok(new ATraiterResponse(menacees, places));
    }

    private static async Task<IResult> GetSeance(long id, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var seance = await db.Seances.Include(s => s.Activite).FirstOrDefaultAsync(s => s.Id == id, ct);
        if (seance is null)
        {
            return SeanceNotFound();
        }

        var today = Brussels.Today(time);
        var inscrits = await db.Reservations
            .Where(r => r.SeanceId == id && r.Statut == StatutReservation.Confirmee)
            .Join(db.Users, r => r.ClientId, u => u.Id, (r, u) => new { r, u })
            .Join(db.Abonnements, x => x.r.AbonnementId, a => a.Id, (x, a) => new
            {
                x.r.Id,
                x.r.ClientId,
                x.u.Nom,
                x.u.Prenom,
                x.r.Presence,
                a.NbSeances,
                Utilisees = db.Reservations.Count(o => o.AbonnementId == a.Id && o.Statut == StatutReservation.Confirmee
                    && o.Seance.Statut != StatutSeance.Annulee),
                a.DateFin,
                x.r.ReserveeLe,
                SansCompte = x.u.Email == null,
            })
            .OrderBy(x => x.Nom)
            .ThenBy(x => x.Prenom)
            .ToListAsync(ct);
        var attente = await db.InscriptionsAttente
            .Where(i => i.SeanceId == id && (i.Statut == StatutAttente.Notifiee || i.Statut == StatutAttente.EnAttente))
            .Join(db.Users, i => i.ClientId, u => u.Id, (i, u) => new { i, u.Nom, u.Prenom })
            .OrderBy(x => x.i.Statut != StatutAttente.Notifiee)
            .ThenBy(x => x.i.InscritLe)
            .ToListAsync(ct);
        var held = attente.Count(x => x.i.Statut == StatutAttente.Notifiee);

        return TypedResults.Ok(new SeancePresences(
            seance.Id,
            seance.Activite.Nom,
            seance.Debut,
            seance.Fin,
            seance.Capacite,
            seance.Activite.Capacite,
            Math.Max(0, seance.Capacite - inscrits.Count - held),
            seance.Statut == StatutSeance.Annulee,
            [.. inscrits.Select(x =>
            {
                int? restantes = x.NbSeances is { } nb ? nb - x.Utilisees : null;
                var finProche = restantes <= 1 || x.DateFin is { } fin && fin <= today.AddDays(7);
                return new Inscrit(x.Id, x.ClientId, x.Nom ?? "", x.Prenom ?? "", ToText(x.Presence), restantes, x.DateFin, finProche, x.ReserveeLe, x.SansCompte);
            })],
            [.. attente.Select(x => new ClientEnAttente(x.i.ClientId, x.Nom ?? "", x.Prenom ?? "",
                x.i.Statut == StatutAttente.Notifiee ? "prevenu" : "en_attente", x.i.InscritLe, x.i.ExpireLe))]));
    }

    private static async Task<IResult> Mark(
        long id,
        PresenceRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        TimeProvider time,
        CancellationToken ct)
    {
        Presence? presence = request.Presence switch
        {
            "present" => Presence.Present,
            "absent" => Presence.Absent,
            "non_pointe" => Presence.NonPointe,
            _ => null,
        };
        if (presence is null)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Présence inconnue.");
        }
        var reservation = await db.Reservations
            .Include(r => r.Seance)
            .FirstOrDefaultAsync(r => r.Id == id && r.Statut == StatutReservation.Confirmee, ct);
        if (reservation is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Réservation introuvable.");
        }
        if (NotOpenForAttendance(reservation.Seance, time) is { } problem)
        {
            return problem;
        }

        reservation.Presence = presence.Value;
        reservation.PointeeLe = presence == Presence.NonPointe ? null : time.GetUtcNow();
        reservation.PointeePar = presence == Presence.NonPointe ? null : Guid.Parse(users.GetUserId(principal)!);
        await db.SaveChangesAsync(ct);
        return TypedResults.NoContent();
    }

    private static async Task<IResult> MarkAllPresent(
        long id,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        TimeProvider time,
        CancellationToken ct)
    {
        var seance = await db.Seances.FirstOrDefaultAsync(s => s.Id == id, ct);
        if (seance is null)
        {
            return SeanceNotFound();
        }
        if (NotOpenForAttendance(seance, time) is { } problem)
        {
            return problem;
        }

        var employe = Guid.Parse(users.GetUserId(principal)!);
        var now = time.GetUtcNow();
        var pointes = await db.Reservations
            .Where(r => r.SeanceId == id && r.Statut == StatutReservation.Confirmee && r.Presence == Presence.NonPointe)
            .ExecuteUpdateAsync(s => s
                .SetProperty(r => r.Presence, Presence.Present)
                .SetProperty(r => r.PointeeLe, now)
                .SetProperty(r => r.PointeePar, employe), ct);
        return TypedResults.Ok(new TousPresentsResponse(pointes));
    }

    private static async Task<IResult> AddWalkIn(
        long id,
        WalkInRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct)
    {
        var seance = await db.Seances.FirstOrDefaultAsync(s => s.Id == id, ct);
        if (seance is null)
        {
            return SeanceNotFound();
        }
        if (Brussels.DateOf(seance.Debut) != Brussels.Today(time))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionClosed,
                "Un client sans réservation ne s'ajoute que le jour de la séance.");
        }
        if (!await db.Clients.AnyAsync(c => c.UtilisateurId == request.ClientId, ct))
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Client introuvable.");
        }
        return await ReservationEndpoints.BookAsync(db, emails, options.Value, request.ClientId, id, byFrontDesk: true, time, ct,
            walkInBy: Guid.Parse(users.GetUserId(principal)!));
    }

    // Attendance is taken from the day of the session on, never for a cancelled one.
    private static IResult? NotOpenForAttendance(Seance seance, TimeProvider time)
    {
        if (seance.Statut == StatutSeance.Annulee)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionClosed, "Cette séance est annulée.");
        }
        if (Brussels.DateOf(seance.Debut) > Brussels.Today(time))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionClosed,
                "Les présences se prennent à partir du jour de la séance.");
        }
        return null;
    }

    private static string ToText(Presence presence) => presence switch
    {
        Presence.Present => "present",
        Presence.Absent => "absent",
        _ => "non_pointe",
    };

    private static IResult SeanceNotFound() =>
        ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Séance introuvable.");
}
