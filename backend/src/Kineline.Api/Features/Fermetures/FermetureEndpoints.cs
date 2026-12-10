using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Planning;
using Kineline.Api.Features.Seances;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Fermetures;

// `ActiviteIds`: null closes the whole centre, else only these activities, with one closure each.
// An unknown field is refused: a page still sending the former `activiteId` would close the whole centre.
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public record FermetureRequest(DateOnly DateDebut, DateOnly DateFin, [Required, MaxLength(120)] string Motif, long[]? ActiviteIds = null);

// `Activite`: null for the whole centre.
public record FermetureResponse(long Id, DateOnly DateDebut, DateOnly DateFin, string? Motif, long? ActiviteId, string? Activite);

public record ActiviteFermable(long Id, string Nom);

public record NouvelleFermetureResponse(long[] Ids, int SeancesAnnulees, int InscritsPrevenus);

public record SuppressionFermetureResponse(int SeancesRetablies);

public static class FermetureEndpoints
{
    public static void MapFermetureEndpoints(this IEndpointRouteBuilder app)
    {
        var fermetures = app.MapGroup("/fermetures").RequireAuthorization(Policies.Secretariat);
        fermetures.MapGet("/", GetComing);
        fermetures.MapGet("/activites", GetActivites);
        fermetures.MapPost("/", Create);
        fermetures.MapDelete("/{id:long}", Delete);
    }

    private static string CancellationMotif(string? motif) => $"Fermeture du centre : {motif}";

    private static async Task<IResult> GetComing(AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var today = Brussels.Today(time);
        var fermetures = await db.Fermetures
            .Where(f => f.DateFin >= today)
            .OrderBy(f => f.DateDebut)
            .Select(f => new FermetureResponse(f.Id, f.DateDebut, f.DateFin, f.Motif, f.ActiviteId, f.Activite == null ? null : f.Activite.Nom))
            .ToListAsync(ct);
        return TypedResults.Ok(fermetures);
    }

    // The secretary closes activities too, but the full list of `/activites` is for the admin.
    private static async Task<IResult> GetActivites(AppDbContext db, CancellationToken ct) =>
        TypedResults.Ok(await db.Activites
            .Where(a => a.Actif)
            .OrderBy(a => a.Nom)
            .Select(a => new ActiviteFermable(a.Id, a.Nom))
            .ToListAsync(ct));

    // UC23: no session is generated during a closure (see SeanceGenerator); the ones already generated
    // are cancelled and their booked clients get an email.
    private static async Task<IResult> Create(FermetureRequest request, AppDbContext db, EmailQueue emails, TimeProvider time, CancellationToken ct)
    {
        var today = Brussels.Today(time);
        if (request.DateDebut < today)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                "Une fermeture commence aujourd'hui ou plus tard.");
        }
        if (request.DateFin < request.DateDebut)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                "La date de fin doit suivre la date de début.");
        }

        var activiteIds = request.ActiviteIds?.Distinct().ToArray();
        if (activiteIds is { Length: 0 })
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Choisissez au moins une activité.");
        }
        if (activiteIds is not null && await db.Activites.CountAsync(a => activiteIds.Contains(a.Id), ct) != activiteIds.Length)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Activité introuvable.");
        }

        var motif = request.Motif.Trim();
        var from = Brussels.StartOf(request.DateDebut);
        var to = Brussels.StartOf(request.DateFin.AddDays(1));
        var now = time.GetUtcNow();

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same lock as a booking: no one books these sessions while they are being cancelled.
        var seances = await (activiteIds is not null
                ? db.Seances.FromSql($"""
                    SELECT * FROM seance
                    WHERE debut >= {from} AND debut < {to} AND debut > {now} AND statut = 'planifiee' AND activite_id = ANY({activiteIds})
                    ORDER BY id
                    FOR UPDATE
                    """)
                : db.Seances.FromSql($"""
                    SELECT * FROM seance
                    WHERE debut >= {from} AND debut < {to} AND debut > {now} AND statut = 'planifiee'
                    ORDER BY id
                    FOR UPDATE
                    """))
            .Include(s => s.Activite)
            .ToListAsync(ct);

        long?[] closed = activiteIds is null ? [null] : [.. activiteIds];
        var fermetures = closed
            .Select(id => new Fermeture { DateDebut = request.DateDebut, DateFin = request.DateFin, Motif = motif, ActiviteId = id })
            .ToList();
        db.Fermetures.AddRange(fermetures);
        var cancelled = await SeanceCancellation.CancelAsync(db, seances, CancellationMotif(motif), extendCards: false, today, ct);
        foreach (var fermeture in fermetures)
        {
            await ExtendCardsAsync(db, fermeture, today, ct);
        }
        await transaction.CommitAsync(ct);

        foreach (var email in cancelled.Emails)
        {
            emails.Enqueue(email);
        }
        return TypedResults.Ok(new NouvelleFermetureResponse([.. fermetures.Select(f => f.Id)], seances.Count, cancelled.Inscrits));
    }

    // The cards running during the closure get back the days of it that fell in their period, unless another closure
    // had already closed them (client meeting of 7/12). A card not started yet counts the closures when it starts.
    private static async Task ExtendCardsAsync(AppDbContext db, Fermeture fermeture, DateOnly today, CancellationToken ct)
    {
        var running = db.Abonnements.Where(a => a.Statut == StatutAbonnement.Actif
            && a.DateDebut <= fermeture.DateFin && a.DateFin >= fermeture.DateDebut
            && (fermeture.ActiviteId == null || a.Formule.ActiviteId == fermeture.ActiviteId));
        var ids = await running.Select(a => a.Id).OrderBy(id => id).ToArrayAsync(ct);
        // Same lock as an accepted suspension: the card's end date changes only once at a time.
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM abonnement WHERE id = ANY({ids}) ORDER BY id FOR UPDATE", ct);
        foreach (var card in await running.Include(a => a.Formule).Where(a => ids.Contains(a.Id)).ToListAsync(ct))
        {
            var closures = await AbonnementExtension.ClosuresAsync(db, card.Formule.ActiviteId, today, ct);
            var others = closures.Where(f => f.Id != fermeture.Id).ToList();
            var first = card.DateDebut!.Value > fermeture.DateDebut ? card.DateDebut.Value : fermeture.DateDebut;
            var last = card.DateFin!.Value < fermeture.DateFin ? card.DateFin.Value : fermeture.DateFin;
            var days = Enumerable.Range(0, last.DayNumber - first.DayNumber + 1)
                .Count(offset => !AbonnementExtension.IsClosed(others, first.AddDays(offset)));
            AbonnementExtension.Extend(card, days, today, closures);
        }
        await db.SaveChangesAsync(ct);
    }

    // A closure entered by mistake. The sessions it cancelled open again, unless another closure, a stopped slot or
    // activity would have kept them out of the planning. Their clients were told the session was cancelled and got
    // their credit back: their bookings end there, and they book again if they want to come.
    private static async Task<IResult> Delete(long id, AppDbContext db, SeanceGenerator generator, TimeProvider time, CancellationToken ct)
    {
        var fermeture = await db.Fermetures.FindAsync([id], ct);
        if (fermeture is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Fermeture introuvable.");
        }
        if (fermeture.DateDebut <= Brussels.Today(time))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.ClosureStarted,
                "Cette fermeture a déjà commencé : elle ne se supprime plus.");
        }

        var from = Brussels.StartOf(fermeture.DateDebut);
        var to = Brussels.StartOf(fermeture.DateFin.AddDays(1));
        var motif = CancellationMotif(fermeture.Motif);
        var others = await db.Fermetures
            .Where(f => f.Id != id && f.DateDebut <= fermeture.DateFin && f.DateFin >= fermeture.DateDebut)
            .ToListAsync(ct);
        var seances = (await db.Seances
                .Where(s => s.Statut == StatutSeance.Annulee && s.MotifAnnulation == motif && s.Debut >= from && s.Debut < to)
                .Where(s => fermeture.ActiviteId == null || s.ActiviteId == fermeture.ActiviteId)
                .Where(s => s.Activite.Actif && (s.CreneauId == null || db.Creneaux.Any(c => c.Id == s.CreneauId && c.Actif)))
                .ToListAsync(ct))
            .Where(s => !others.Any(f => Brussels.DateOf(s.Debut) >= f.DateDebut && Brussels.DateOf(s.Debut) <= f.DateFin
                && (f.ActiviteId == null || f.ActiviteId == s.ActiviteId)))
            .ToList();
        foreach (var seance in seances)
        {
            seance.Statut = StatutSeance.Planifiee;
            seance.MotifAnnulation = null;
        }
        var ids = seances.Select(s => s.Id).ToList();
        var bookings = await db.Reservations
            .Where(r => ids.Contains(r.SeanceId) && r.Statut == StatutReservation.Confirmee)
            .ToListAsync(ct);
        var now = time.GetUtcNow();
        foreach (var reservation in bookings)
        {
            reservation.Statut = StatutReservation.Annulee;
            reservation.AnnuleeLe = now;
        }
        db.Fermetures.Remove(fermeture);
        await db.SaveChangesAsync(ct);
        // Days the generator skipped because of the closure.
        await generator.GenerateAsync(ct);
        return TypedResults.Ok(new SuppressionFermetureResponse(seances.Count));
    }
}
