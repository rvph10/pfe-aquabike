using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.ListeAttente;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.Seances;

// `Motif`: "prof_malade", "chlore", "trop_peu_inscrits" or "autre", which needs `Precision`.
public record AnnulationRequest(string Motif, string? Precision);

public record AnnulationResponse(int InscritsPrevenus);

public record CapaciteRequest(int Capacite);

// `Desinscrits`: the clients booked last, taken off the session because it lost places.
public record CapaciteResponse(int Capacite, string[] Desinscrits);

public static class SeanceEndpoints
{
    private const int PrecisionMaxLength = 200;

    public static void MapSeanceEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost("/seances/{id:long}/annulation", Cancel).RequireAuthorization(Policies.Secretariat);
        app.MapPut("/seances/{id:long}/capacite", SetCapacity).RequireAuthorization(Policies.Staff);
    }

    // UC22: the booked clients get their session back and an email.
    private static async Task<IResult> Cancel(long id, AnnulationRequest request, AppDbContext db, EmailQueue emails, TimeProvider time, CancellationToken ct)
    {
        var precision = request.Precision?.Trim();
        var motif = request.Motif switch
        {
            "prof_malade" => "Professeur malade",
            "chlore" => "Problème de chlore dans le bassin",
            "trop_peu_inscrits" => "Trop peu d'inscrits",
            "autre" when !string.IsNullOrEmpty(precision) && precision.Length <= PrecisionMaxLength => precision,
            _ => null,
        };
        if (motif is null)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                request.Motif == "autre" ? $"Précisez le motif ({PrecisionMaxLength} caractères maximum)." : "Choisissez un motif.");
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same lock as a booking: no one books the session while it is being cancelled.
        var seance = (await db.Seances
                .FromSql($"SELECT * FROM seance WHERE id = {id} FOR UPDATE")
                .Include(s => s.Activite)
                .ToListAsync(ct))
            .SingleOrDefault();
        if (seance is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Séance introuvable.");
        }
        if (seance.Statut == StatutSeance.Annulee)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionClosed, "Cette séance est déjà annulée.");
        }
        if (seance.Debut <= time.GetUtcNow())
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionClosed, "Cette séance a déjà commencé.");
        }

        var cancelled = await SeanceCancellation.CancelAsync(db, [seance], motif, extendCards: true, Brussels.Today(time), ct);
        await transaction.CommitAsync(ct);

        foreach (var email in cancelled.Emails)
        {
            emails.Enqueue(email);
        }
        return TypedResults.Ok(new AnnulationResponse(cancelled.Inscrits));
    }

    // A machine out of order takes a place off one session; the place is given back once it is repaired, never above
    // the activity's capacity. Places held for the waiting list go first: those clients did not let their offer lapse,
    // so they go back in line at their rank. Then the clients booked last lose their place, get their session back and
    // an email.
    private static async Task<IResult> SetCapacity(
        long id,
        CapaciteRequest request,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var seance = (await db.Seances
                .FromSql($"SELECT * FROM seance WHERE id = {id} FOR UPDATE")
                .Include(s => s.Activite)
                .ToListAsync(ct))
            .SingleOrDefault();
        if (seance is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Séance introuvable.");
        }
        var now = time.GetUtcNow();
        if (seance.Statut == StatutSeance.Annulee || seance.Debut <= now)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SessionClosed,
                seance.Statut == StatutSeance.Annulee ? "Cette séance est annulée." : "Cette séance a déjà commencé.");
        }
        if (request.Capacite < 1 || request.Capacite > seance.Activite.Capacite)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                $"Entre 1 et {seance.Activite.Capacite} places pour cette activité.");
        }

        var more = request.Capacite > seance.Capacite;
        seance.Capacite = (short)request.Capacite;

        var held = await db.InscriptionsAttente
            .Where(i => i.SeanceId == id && i.Statut == StatutAttente.Notifiee)
            .OrderByDescending(i => i.NotifieeLe)
            .ThenByDescending(i => i.Id)
            .ToListAsync(ct);
        var booked = await db.Reservations
            .Where(r => r.SeanceId == id && r.Statut == StatutReservation.Confirmee)
            .OrderByDescending(r => r.ReserveeLe)
            .ThenByDescending(r => r.Id)
            .ToListAsync(ct);
        var excess = booked.Count + held.Count - seance.Capacite;
        foreach (var offer in held.Take(Math.Max(0, excess)))
        {
            // The token is kept: the link of the offer email then says the place is gone and the client still waits.
            offer.Statut = StatutAttente.EnAttente;
        }
        var removed = booked.Take(Math.Max(0, excess - held.Count)).ToList();
        foreach (var reservation in removed)
        {
            // Attendance may have been taken in the morning; a cancelled booking is never marked.
            reservation.Statut = StatutReservation.Annulee;
            reservation.AnnuleeLe = now;
            reservation.Presence = Presence.NonPointe;
            reservation.PointeeLe = null;
            reservation.PointeePar = null;
        }
        await db.SaveChangesAsync(ct);

        var removedIds = removed.Select(r => r.ClientId).ToList();
        var clients = await db.Users
            .Where(u => removedIds.Contains(u.Id))
            .Select(u => new { u.Id, u.Email, u.Prenom, u.Nom })
            .ToListAsync(ct);
        var offers = more ? await WaitingList.OfferAsync(db, options.Value.AppUrl, [id], now, ct) : [];
        await transaction.CommitAsync(ct);

        // Clients registered at the front desk have no email: the front desk calls them.
        foreach (var client in clients.Where(c => !string.IsNullOrEmpty(c.Email)))
        {
            emails.Enqueue(PlaceRemovedEmail.Create(client.Email!, client.Prenom, seance.Activite.Nom, seance.Debut));
        }
        foreach (var email in offers)
        {
            emails.Enqueue(email);
        }
        return TypedResults.Ok(new CapaciteResponse(seance.Capacite, [.. clients.Select(c => $"{c.Prenom} {c.Nom}".Trim())]));
    }
}
