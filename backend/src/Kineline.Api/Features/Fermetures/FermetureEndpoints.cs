using System.ComponentModel.DataAnnotations;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Planning;
using Kineline.Api.Features.Seances;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Fermetures;

// `ActiviteId`: null closes the whole centre, else only that activity.
public record FermetureRequest(DateOnly DateDebut, DateOnly DateFin, [Required, MaxLength(120)] string Motif, long? ActiviteId = null);

// `Activite`: null for the whole centre.
public record FermetureResponse(long Id, DateOnly DateDebut, DateOnly DateFin, string? Motif, long? ActiviteId, string? Activite);

public record NouvelleFermetureResponse(long Id, int SeancesAnnulees, int InscritsPrevenus);

public record SuppressionFermetureResponse(int SeancesRetablies);

public static class FermetureEndpoints
{
    public static void MapFermetureEndpoints(this IEndpointRouteBuilder app)
    {
        var fermetures = app.MapGroup("/fermetures").RequireAuthorization(Policies.Secretariat);
        fermetures.MapGet("/", GetComing);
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

        if (request.ActiviteId is { } activiteId && !await db.Activites.AnyAsync(a => a.Id == activiteId, ct))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Activité introuvable.");
        }

        var motif = request.Motif.Trim();
        var from = Brussels.StartOf(request.DateDebut);
        var to = Brussels.StartOf(request.DateFin.AddDays(1));
        var now = time.GetUtcNow();

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same lock as a booking: no one books these sessions while they are being cancelled.
        var seances = await (request.ActiviteId is { } only
                ? db.Seances.FromSql($"""
                    SELECT * FROM seance
                    WHERE debut >= {from} AND debut < {to} AND debut > {now} AND statut = 'planifiee' AND activite_id = {only}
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

        var fermeture = new Fermeture { DateDebut = request.DateDebut, DateFin = request.DateFin, Motif = motif, ActiviteId = request.ActiviteId };
        db.Fermetures.Add(fermeture);
        var cancelled = await SeanceCancellation.CancelAsync(db, seances, CancellationMotif(motif), ct);
        await transaction.CommitAsync(ct);

        foreach (var email in cancelled.Emails)
        {
            emails.Enqueue(email);
        }
        return TypedResults.Ok(new NouvelleFermetureResponse(fermeture.Id, seances.Count, cancelled.Inscrits));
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
