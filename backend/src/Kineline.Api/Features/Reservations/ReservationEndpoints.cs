using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.ListeAttente;
using Kineline.Api.Features.Seances;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.Reservations;

// The pass a booking takes a session from. `SeancesRestantes` is null for unlimited passes.
// `Demarree` is false for a pass never used: this booking starts it, and `DateFin` counts from today.
public record CreditResponse(long AbonnementId, string Formule, int? SeancesRestantes, DateOnly DateFin, bool Demarree);

public record SeanceResponse(
    long Id,
    string Activite,
    DateTimeOffset Debut,
    DateTimeOffset Fin,
    int Capacite,
    int PlacesLibres,
    bool Annulee,
    DateTimeOffset LimiteAnnulation,
    bool Reservee,
    CreditResponse? Credit,
    int? PositionAttente,
    int? Manquants);

public record ReservationRequest(long SeanceId);

public record ReservationResponse(long Id, DateTimeOffset LimiteAnnulation, CreditResponse Credit);

public record MyReservation(
    long Id,
    long SeanceId,
    string Activite,
    DateTimeOffset Debut,
    DateTimeOffset Fin,
    DateTimeOffset LimiteAnnulation,
    bool SeanceAnnulee);

public static class ReservationEndpoints
{
    public static void MapReservationEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/seances/{id:long}", GetSeance);
        var reservations = app.MapGroup("/reservations").RequireAuthorization(Policies.Client);
        reservations.MapGet("/", GetMine);
        reservations.MapPost("/", Book);
        reservations.MapDelete("/{id:long}", Cancel);

        // The front desk books for a client, with or without an account. Only the secretary and the admin unbook one:
        // the student at the desk does not (client meeting of 7/12).
        var frontDesk = app.MapGroup("/clients/{clientId:guid}/reservations");
        frontDesk.MapPost("/", BookFor).RequireAuthorization(Policies.Staff);
        frontDesk.MapDelete("/{id:long}", CancelFor).RequireAuthorization(Policies.Secretariat);
    }

    // What the client sees before confirming: places left and the pass that would be used (UC06).
    private static async Task<IResult> GetSeance(long id, ClaimsPrincipal principal, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var seance = await db.Seances.Include(s => s.Activite).FirstOrDefaultAsync(s => s.Id == id, ct);
        if (seance is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Séance introuvable.");
        }

        var booked = await BookedClientsAsync(db, seance.Id, ct);
        var clientId = Roles.ClientIdOf(principal);
        var held = await HeldPlacesAsync(db, seance.Id, clientId, ct);
        var credit = clientId is { } client ? await FindCreditAsync(db, client, seance, Brussels.Today(time), ct) : null;
        int? position = null;
        var waiting = await db.InscriptionsAttente
            .FirstOrDefaultAsync(i => i.SeanceId == seance.Id && i.ClientId == clientId && i.Statut == StatutAttente.EnAttente, ct);
        if (waiting is not null)
        {
            position = await db.InscriptionsAttente.CountAsync(i => i.SeanceId == seance.Id && i.Statut == StatutAttente.EnAttente
                && (i.InscritLe < waiting.InscritLe || (i.InscritLe == waiting.InscritLe && i.Id <= waiting.Id)), ct);
        }
        return TypedResults.Ok(new SeanceResponse(
            seance.Id,
            seance.Activite.Nom,
            seance.Debut,
            seance.Fin,
            seance.Capacite,
            seance.Capacite - booked.Count - held,
            seance.Statut == StatutSeance.Annulee,
            seance.LimiteAnnulation,
            clientId is { } c && booked.Contains(c),
            credit,
            position,
            SeanceRescue.MissingOf(seance.Debut, seance.Statut == StatutSeance.Annulee, booked.Count,
                seance.Capacite - booked.Count - held, time.GetUtcNow())));
    }

    private static Task<IResult> Book(
        ReservationRequest request,
        ClaimsPrincipal principal,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct) =>
        BookAsync(db, emails, options.Value, Roles.ClientIdOf(principal)!.Value, request.SeanceId, byFrontDesk: false, time, ct);

    private static async Task<IResult> BookFor(
        Guid clientId,
        ReservationRequest request,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct)
    {
        if (!await db.Clients.AnyAsync(c => c.UtilisateurId == clientId, ct))
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Client introuvable.");
        }
        return await BookAsync(db, emails, options.Value, clientId, request.SeanceId, byFrontDesk: true, time, ct);
    }

    // `walkInBy`: the employee adding a client who came without booking (UC18). The session may have started,
    // and the client is marked present.
    // `offerId`: the client answers a waiting list offer, which must still be open.
    // The client gets a confirmation email, except a walk-in who is already at the pool.
    internal static async Task<IResult> BookAsync(
        AppDbContext db,
        EmailQueue emails,
        EmailOptions options,
        Guid clientId,
        long seanceId,
        bool byFrontDesk,
        TimeProvider time,
        CancellationToken ct,
        Guid? walkInBy = null,
        long? offerId = null)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);

        // Locks taken in the same order by every booking: the client's row guards their credits,
        // the session's row guards its places.
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM client WHERE utilisateur_id = {clientId} FOR UPDATE", ct);
        if (!await db.Clients.AnyAsync(c => c.UtilisateurId == clientId && c.Actif, ct))
        {
            return ApiProblem.Create(StatusCodes.Status403Forbidden, ErrorCodes.AccountDisabled, byFrontDesk
                ? "Ce client est désactivé."
                : "Votre compte est désactivé. Contactez l'accueil.");
        }
        var seance = (await db.Seances
                .FromSql($"SELECT * FROM seance WHERE id = {seanceId} FOR UPDATE")
                .ToListAsync(ct))
            .SingleOrDefault();
        if (seance is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Séance introuvable.");
        }
        if (seance.Statut == StatutSeance.Annulee)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionClosed, "Cette séance est annulée.");
        }
        if (walkInBy is null && seance.Debut <= time.GetUtcNow())
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionClosed, "Cette séance a déjà commencé.");
        }
        if (walkInBy is not null && seance.Fin <= time.GetUtcNow())
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionClosed, "Cette séance est terminée.");
        }
        if (offerId is not null && !await db.InscriptionsAttente.AnyAsync(i => i.Id == offerId
                && i.Statut == StatutAttente.Notifiee && i.ExpireLe > time.GetUtcNow(), ct))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.OfferClosed, "Cette offre n'est plus valable.");
        }

        var booked = await BookedClientsAsync(db, seance.Id, ct);
        if (booked.Contains(clientId))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.AlreadyBooked,
                byFrontDesk ? "Ce client a déjà réservé cette séance." : "Vous avez déjà réservé cette séance.");
        }
        if (booked.Count + await HeldPlacesAsync(db, seance.Id, clientId, ct) >= seance.Capacite)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionFull, "Cette séance est complète.");
        }

        var today = Brussels.Today(time);
        var credit = await FindCreditAsync(db, clientId, seance, today, ct);
        if (credit is null)
        {
            var activite = await db.Activites.Where(a => a.Id == seance.ActiviteId).Select(a => a.Nom).FirstAsync(ct);
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.NoCredit, byFrontDesk
                ? $"Ce client n'a pas de séance disponible en {activite.ToLowerInvariant()} à cette date. Vendez-lui d'abord une formule."
                : $"Vous n'avez pas de séance disponible en {activite.ToLowerInvariant()} à cette date. Achetez une formule pour réserver.");
        }

        var reservation = new Reservation
        {
            ClientId = clientId,
            SeanceId = seance.Id,
            AbonnementId = credit.AbonnementId,
            Statut = StatutReservation.Confirmee,
            ReserveeLe = time.GetUtcNow(),
            Presence = walkInBy is null ? Presence.NonPointe : Presence.Present,
            PointeeLe = walkInBy is null ? null : time.GetUtcNow(),
            PointeePar = walkInBy,
        };
        db.Reservations.Add(reservation);
        await db.SaveChangesAsync(ct);
        // Booked: the client leaves the waiting list, and a place held for them is the one just taken.
        await db.InscriptionsAttente
            .Where(i => i.SeanceId == seance.Id && i.ClientId == clientId
                && (i.Statut == StatutAttente.EnAttente || i.Statut == StatutAttente.Notifiee))
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.Statut, StatutAttente.Confirmee), ct);
        await db.Abonnements
            .Where(a => a.Id == credit.AbonnementId && a.DateDebut == null)
            .ExecuteUpdateAsync(s => s
                .SetProperty(a => a.DateDebut, today)
                .SetProperty(a => a.DateFin, credit.DateFin), ct);
        await transaction.CommitAsync(ct);

        if (walkInBy is null)
        {
            var client = await db.Users.Where(u => u.Id == clientId).Select(u => new { u.Email, u.Prenom }).FirstAsync(ct);
            if (!string.IsNullOrEmpty(client.Email))
            {
                var activite = await db.Activites.Where(a => a.Id == seance.ActiviteId).Select(a => a.Nom).FirstAsync(ct);
                emails.Enqueue(ReservationConfirmedEmail.Create(client.Email, client.Prenom, activite, seance.Debut,
                    seance.LimiteAnnulation, $"{options.AppUrl.TrimEnd('/')}/seance/{seance.Id}"));
            }
        }

        return TypedResults.Created(
            (string?)null,
            new ReservationResponse(reservation.Id, seance.LimiteAnnulation, credit with { SeancesRestantes = credit.SeancesRestantes - 1, Demarree = true }));
    }

    // UC08: the client's booked sessions, past and coming.
    private static async Task<IResult> GetMine(ClaimsPrincipal principal, AppDbContext db, CancellationToken ct)
    {
        var clientId = Roles.ClientIdOf(principal)!.Value;
        var reservations = await db.Reservations
            .Where(r => r.ClientId == clientId && r.Statut == StatutReservation.Confirmee)
            .OrderBy(r => r.Seance.Debut)
            .Select(r => new MyReservation(
                r.Id,
                r.SeanceId,
                r.Seance.Activite.Nom,
                r.Seance.Debut,
                r.Seance.Fin,
                r.Seance.LimiteAnnulation,
                r.Seance.Statut == StatutSeance.Annulee))
            .ToListAsync(ct);
        return TypedResults.Ok(reservations);
    }

    // UC07: until the deadline the booking is cancelled and its session goes back to the pass,
    // since credits are counted from confirmed bookings. After it, only the secretary or an admin can help.
    private static Task<IResult> Cancel(
        long id,
        ClaimsPrincipal principal,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct) =>
        CancelAsync(db, emails, options.Value, Roles.ClientIdOf(principal)!.Value, id, byFrontDesk: false, time, ct);

    // The front desk student keeps the client's deadline. The secretary and the admin may cancel after it,
    // until the session starts.
    private static Task<IResult> CancelFor(
        Guid clientId,
        long id,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct) =>
        CancelAsync(db, emails, options.Value, clientId, id, byFrontDesk: true, time, ct);

    // The freed place goes to the first client of the waiting list. A client unbooked by the secretariat is told.
    private static async Task<IResult> CancelAsync(
        AppDbContext db,
        EmailQueue emails,
        EmailOptions options,
        Guid clientId,
        long id,
        bool byFrontDesk,
        TimeProvider time,
        CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var reservation = await db.Reservations
            .Include(r => r.Seance)
            .FirstOrDefaultAsync(r => r.Id == id && r.ClientId == clientId && r.Statut == StatutReservation.Confirmee, ct);
        if (reservation is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Réservation introuvable.");
        }
        if (byFrontDesk && reservation.Seance.Debut <= time.GetUtcNow())
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionClosed, "Cette séance a déjà commencé.");
        }
        // The secretary and the admin unbook a client until the session starts.
        if (!byFrontDesk && reservation.Seance.LimiteAnnulation <= time.GetUtcNow())
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.CancellationClosed,
                "Le délai d'annulation est dépassé. Contactez l'accueil au 02 355 33 24.");
        }

        // Attendance can be taken in the morning for an evening session that is still open to cancellation.
        reservation.Statut = StatutReservation.Annulee;
        reservation.AnnuleeLe = time.GetUtcNow();
        reservation.AnnuleeParClient = !byFrontDesk;
        reservation.Presence = Presence.NonPointe;
        reservation.PointeeLe = null;
        reservation.PointeePar = null;
        await db.SaveChangesAsync(ct);
        var offers = await WaitingList.OfferAsync(db, options.AppUrl, [reservation.SeanceId], time.GetUtcNow(), ct);
        await transaction.CommitAsync(ct);

        foreach (var email in offers)
        {
            emails.Enqueue(email);
        }
        if (byFrontDesk)
        {
            var client = await db.Users.Where(u => u.Id == clientId).Select(u => new { u.Email, u.Prenom, u.PhoneNumber }).FirstAsync(ct);
            var activite = await db.Activites.Where(a => a.Id == reservation.Seance.ActiviteId).Select(a => a.Nom).FirstAsync(ct);
            if (!string.IsNullOrEmpty(client.Email))
            {
                emails.Enqueue(ReservationCancelledEmail.Create(client.Email, client.Prenom, activite, reservation.Seance.Debut));
            }
            if (!string.IsNullOrEmpty(client.PhoneNumber))
            {
                emails.Enqueue(ReservationCancelledSms.Create(client.PhoneNumber, activite, reservation.Seance.Debut));
            }
        }
        return TypedResults.NoContent();
    }

    private static Task<List<Guid>> BookedClientsAsync(AppDbContext db, long seanceId, CancellationToken ct) =>
        db.Reservations
            .Where(r => r.SeanceId == seanceId && r.Statut == StatutReservation.Confirmee)
            .Select(r => r.ClientId)
            .ToListAsync(ct);

    // Places held for waiting clients until they answer, except the one held for `clientId`.
    private static Task<int> HeldPlacesAsync(AppDbContext db, long seanceId, Guid? clientId, CancellationToken ct) =>
        db.InscriptionsAttente.CountAsync(i => i.SeanceId == seanceId && i.Statut == StatutAttente.Notifiee
            && (clientId == null || i.ClientId != clientId), ct);

    // An active pass for the session's activity, valid on its day, with a session left.
    // A pass without dates was never used: its first booking starts it today, and its period skips the closures.
    // A session the centre cancels does not use a credit.
    // When several fit, the one that ends first is used, then the oldest one not started yet (UC29).
    internal static async Task<CreditResponse?> FindCreditAsync(AppDbContext db, Guid clientId, Seance seance, DateOnly today, CancellationToken ct)
    {
        var day = Brussels.DateOf(seance.Debut);
        var closures = await AbonnementExtension.ClosuresAsync(db, seance.ActiviteId, today, ct);
        var openDaysAhead = Enumerable.Range(1, Math.Max(0, day.DayNumber - today.DayNumber))
            .Count(offset => !AbonnementExtension.IsClosed(closures, today.AddDays(offset)));
        var credit = await db.Abonnements
            .Where(a => a.ClientId == clientId
                && a.Statut == StatutAbonnement.Actif
                && a.Formule.ActiviteId == seance.ActiviteId
                && ((a.DateDebut <= day && a.DateFin >= day)
                    || (a.DateDebut == null && 7 * a.Formule.ValiditeSemaines >= openDaysAhead)))
            .Select(a => new
            {
                a.Id,
                a.Formule.Nom,
                a.NbSeances,
                a.DateFin,
                a.Formule.ValiditeSemaines,
                a.AcheteLe,
                Utilisees = db.Reservations.Count(r => r.AbonnementId == a.Id && r.Statut == StatutReservation.Confirmee
                    && r.Seance.Statut != StatutSeance.Annulee),
            })
            .Where(a => a.NbSeances == null || a.Utilisees < a.NbSeances)
            .OrderBy(a => a.DateFin == null)
            .ThenBy(a => a.DateFin)
            .ThenBy(a => a.AcheteLe)
            .ThenBy(a => a.Id)
            .FirstOrDefaultAsync(ct);
        return credit is null
            ? null
            : new CreditResponse(credit.Id, credit.Nom, credit.NbSeances - credit.Utilisees,
                credit.DateFin ?? AbonnementExtension.AddOpenDays(today, 7 * credit.ValiditeSemaines, closures), credit.DateFin is not null);
    }
}
