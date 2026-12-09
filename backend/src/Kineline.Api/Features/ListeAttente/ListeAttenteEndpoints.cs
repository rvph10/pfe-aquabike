using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Reservations;
using Kineline.Api.Infrastructure;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.ListeAttente;

public record WaitingPosition(int Position);

// `Statut`: "en_attente" with the client's `Position`, or "place_proposee" with `ExpireLe`, the time to answer by.
public record MaListeAttente(
    long SeanceId,
    string Activite,
    DateTimeOffset Debut,
    DateTimeOffset Fin,
    string Statut,
    int? Position,
    DateTimeOffset? ExpireLe);

// `Statut`: "ouverte", "confirmee", "refusee", "expiree", "en_attente" (the place was taken off the session, the client
// waits again) or "annulee" (the session was cancelled).
// `Credit` is the pass a confirmation would use, only while the offer is open; null if the client has none left.
public record OffreResponse(
    string Statut,
    string Activite,
    DateTimeOffset Debut,
    DateTimeOffset Fin,
    DateTimeOffset LimiteAnnulation,
    DateTimeOffset ExpireLe,
    CreditResponse? Credit);

public static class ListeAttenteEndpoints
{
    public static void MapListeAttenteEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/liste-attente", GetMine).RequireAuthorization(Policies.Client);

        var list = app.MapGroup("/seances/{id:long}/liste-attente").RequireAuthorization(Policies.Client);
        list.MapPost("/", Join);
        list.MapDelete("/", Leave);
        list.MapPost("/confirmer", ConfirmMine);

        // The email link needs the client's own session: a forwarded email gives no one else the place.
        var offers = app.MapGroup("/liste-attente/offres/{jeton}")
            .RequireAuthorization(Policies.Client)
            .RequireRateLimiting(RateLimitPolicies.WaitingListOffer);
        offers.MapGet("/", GetOffer);
        offers.MapPost("/confirmer", Confirm);
        offers.MapPost("/refuser", Refuse);
    }

    // The coming sessions the client waits for, with their place in the order places are offered.
    private static async Task<IResult> GetMine(ClaimsPrincipal principal, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var clientId = Roles.ClientIdOf(principal)!.Value;
        var now = time.GetUtcNow();
        var mine = await db.InscriptionsAttente
            .Where(i => i.ClientId == clientId && i.Seance.Statut == StatutSeance.Planifiee && i.Seance.Debut > now
                && (i.Statut == StatutAttente.EnAttente || (i.Statut == StatutAttente.Notifiee && i.ExpireLe > now)))
            .OrderBy(i => i.Seance.Debut)
            .Select(i => new MaListeAttente(
                i.SeanceId,
                i.Seance.Activite.Nom,
                i.Seance.Debut,
                i.Seance.Fin,
                i.Statut == StatutAttente.Notifiee ? "place_proposee" : "en_attente",
                i.Statut == StatutAttente.EnAttente
                    ? db.InscriptionsAttente.Count(o => o.SeanceId == i.SeanceId && o.Statut == StatutAttente.EnAttente
                        && (o.InscritLe < i.InscritLe || (o.InscritLe == i.InscritLe && o.Id < i.Id))) + 1
                    : null,
                i.Statut == StatutAttente.Notifiee ? i.ExpireLe : null))
            .ToListAsync(ct);
        return TypedResults.Ok(mine);
    }

    // The app's answer to a place offered, as the email link does.
    private static async Task<IResult> ConfirmMine(
        long id,
        ClaimsPrincipal principal,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct)
    {
        var clientId = Roles.ClientIdOf(principal)!.Value;
        var offerId = await db.InscriptionsAttente
            .Where(i => i.SeanceId == id && i.ClientId == clientId && i.Statut == StatutAttente.Notifiee)
            .Select(i => (long?)i.Id)
            .FirstOrDefaultAsync(ct);
        if (offerId is null)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.OfferClosed, "Cette offre n'est plus valable.");
        }
        return await ReservationEndpoints.BookAsync(db, emails, options.Value, clientId, id, byFrontDesk: false, time, ct, offerId: offerId);
    }

    private static async Task<IResult> Join(long id, ClaimsPrincipal principal, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var clientId = Roles.ClientIdOf(principal)!.Value;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);

        // Same locks, in the same order, as a booking: the places counted below cannot change meanwhile.
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM client WHERE utilisateur_id = {clientId} FOR UPDATE", ct);
        if (!await db.Clients.AnyAsync(c => c.UtilisateurId == clientId && c.Actif, ct))
        {
            return ApiProblem.Create(StatusCodes.Status403Forbidden, ErrorCodes.AccountDisabled, "Votre compte est désactivé. Contactez l'accueil.");
        }
        var seance = (await db.Seances
                .FromSql($"SELECT * FROM seance WHERE id = {id} FOR UPDATE")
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
        var now = time.GetUtcNow();
        if (seance.Debut - WaitingList.LastOffer <= now)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionClosed,
                "Cette séance commence bientôt : la liste d'attente est fermée.");
        }

        var booked = await db.Reservations
            .Where(r => r.SeanceId == id && r.Statut == StatutReservation.Confirmee)
            .Select(r => r.ClientId)
            .ToListAsync(ct);
        if (booked.Contains(clientId))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.AlreadyBooked, "Vous avez déjà réservé cette séance.");
        }
        if (await db.InscriptionsAttente.AnyAsync(i => i.SeanceId == id && i.ClientId == clientId
                && (i.Statut == StatutAttente.EnAttente || i.Statut == StatutAttente.Notifiee), ct))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.AlreadyWaiting, "Vous êtes déjà sur la liste d'attente de cette séance.");
        }
        var held = await db.InscriptionsAttente.CountAsync(i => i.SeanceId == id && i.Statut == StatutAttente.Notifiee, ct);
        if (booked.Count + held < seance.Capacite)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionNotFull, "Il reste des places : réservez directement.");
        }
        // Without a pass for this session, a place offered later could not be taken.
        if (await ReservationEndpoints.FindCreditAsync(db, clientId, seance, Brussels.Today(time), ct) is null)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.NoCredit,
                "Vous n'avez pas de séance disponible pour cette activité à cette date. Achetez une formule pour vous inscrire.");
        }

        db.InscriptionsAttente.Add(new InscriptionAttente
        {
            ClientId = clientId,
            SeanceId = id,
            InscritLe = now,
            Statut = StatutAttente.EnAttente,
        });
        await db.SaveChangesAsync(ct);
        var position = await db.InscriptionsAttente.CountAsync(i => i.SeanceId == id && i.Statut == StatutAttente.EnAttente, ct);
        await transaction.CommitAsync(ct);
        return TypedResults.Created((string?)null, new WaitingPosition(position));
    }

    // Leaving while a place is held for the client is the same as refusing it.
    private static async Task<IResult> Leave(
        long id,
        ClaimsPrincipal principal,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct)
    {
        var clientId = Roles.ClientIdOf(principal)!.Value;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // A confirmation takes the same lock: the place is either confirmed or released, never both.
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM seance WHERE id = {id} FOR UPDATE", ct);
        var inscription = await db.InscriptionsAttente.FirstOrDefaultAsync(i => i.SeanceId == id && i.ClientId == clientId
            && (i.Statut == StatutAttente.EnAttente || i.Statut == StatutAttente.Notifiee), ct);
        if (inscription is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Vous n'êtes pas sur la liste d'attente de cette séance.");
        }

        var heldPlace = inscription.Statut == StatutAttente.Notifiee;
        inscription.Statut = StatutAttente.Retiree;
        await db.SaveChangesAsync(ct);
        var offers = heldPlace ? await WaitingList.OfferAsync(db, options.Value.AppUrl, [id], time.GetUtcNow(), ct) : [];
        await transaction.CommitAsync(ct);

        foreach (var email in offers)
        {
            emails.Enqueue(email);
        }
        return TypedResults.NoContent();
    }

    // Another client's offer answers as an unknown one: the link reveals nothing to whoever else opens it.
    private static async Task<IResult> GetOffer(string jeton, ClaimsPrincipal principal, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var hash = WaitingList.Hash(jeton);
        var clientId = Roles.ClientIdOf(principal)!.Value;
        var inscription = await db.InscriptionsAttente
            .Include(i => i.Seance).ThenInclude(s => s.Activite)
            .FirstOrDefaultAsync(i => i.JetonHash == hash && i.ClientId == clientId, ct);
        if (inscription is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Offre introuvable.");
        }

        var seance = inscription.Seance;
        var statut = inscription.Statut switch
        {
            StatutAttente.Confirmee => "confirmee",
            _ when seance.Statut == StatutSeance.Annulee => "annulee",
            StatutAttente.Retiree => "refusee",
            StatutAttente.Notifiee when inscription.ExpireLe > time.GetUtcNow() => "ouverte",
            StatutAttente.EnAttente => "en_attente",
            _ => "expiree",
        };
        var credit = statut == "ouverte"
            ? await ReservationEndpoints.FindCreditAsync(db, inscription.ClientId, seance, Brussels.Today(time), ct)
            : null;
        return TypedResults.Ok(new OffreResponse(statut, seance.Activite.Nom, seance.Debut, seance.Fin, seance.LimiteAnnulation,
            inscription.ExpireLe!.Value, credit));
    }

    private static async Task<IResult> Confirm(
        string jeton,
        ClaimsPrincipal principal,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct)
    {
        var hash = WaitingList.Hash(jeton);
        var clientId = Roles.ClientIdOf(principal)!.Value;
        var inscription = await db.InscriptionsAttente.AsNoTracking()
            .FirstOrDefaultAsync(i => i.JetonHash == hash && i.ClientId == clientId, ct);
        if (inscription is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Offre introuvable.");
        }
        return await ReservationEndpoints.BookAsync(db, emails, options.Value, inscription.ClientId, inscription.SeanceId, byFrontDesk: false, time, ct,
            offerId: inscription.Id);
    }

    private static async Task<IResult> Refuse(
        string jeton,
        ClaimsPrincipal principal,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct)
    {
        var hash = WaitingList.Hash(jeton);
        var clientId = Roles.ClientIdOf(principal)!.Value;
        var seanceId = await db.InscriptionsAttente.Where(i => i.JetonHash == hash && i.ClientId == clientId)
            .Select(i => (long?)i.SeanceId).FirstOrDefaultAsync(ct);
        if (seanceId is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Offre introuvable.");
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM seance WHERE id = {seanceId} FOR UPDATE", ct);
        var inscription = await db.InscriptionsAttente.SingleAsync(i => i.JetonHash == hash, ct);
        var now = time.GetUtcNow();
        if (inscription.Statut != StatutAttente.Notifiee || inscription.ExpireLe <= now)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.OfferClosed, "Cette offre n'est plus valable.");
        }

        inscription.Statut = StatutAttente.Retiree;
        await db.SaveChangesAsync(ct);
        var offers = await WaitingList.OfferAsync(db, options.Value.AppUrl, [inscription.SeanceId], now, ct);
        await transaction.CommitAsync(ct);

        foreach (var email in offers)
        {
            emails.Enqueue(email);
        }
        return TypedResults.NoContent();
    }
}
