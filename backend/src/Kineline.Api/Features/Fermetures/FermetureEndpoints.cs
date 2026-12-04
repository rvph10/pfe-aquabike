using System.ComponentModel.DataAnnotations;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Seances;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Fermetures;

public record FermetureRequest(DateOnly DateDebut, DateOnly DateFin, [Required, MaxLength(200)] string Motif);

public record FermetureResponse(long Id, DateOnly DateDebut, DateOnly DateFin, string? Motif);

public record NouvelleFermetureResponse(long Id, int SeancesAnnulees, int InscritsPrevenus);

public static class FermetureEndpoints
{
    public static void MapFermetureEndpoints(this IEndpointRouteBuilder app)
    {
        var fermetures = app.MapGroup("/fermetures").RequireAuthorization(Policies.Admin);
        fermetures.MapGet("/", GetComing);
        fermetures.MapPost("/", Create);
    }

    private static async Task<IResult> GetComing(AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var today = Brussels.Today(time);
        var fermetures = await db.Fermetures
            .Where(f => f.DateFin >= today)
            .OrderBy(f => f.DateDebut)
            .Select(f => new FermetureResponse(f.Id, f.DateDebut, f.DateFin, f.Motif))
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

        var motif = request.Motif.Trim();
        var from = Brussels.StartOf(request.DateDebut);
        var to = Brussels.StartOf(request.DateFin.AddDays(1));
        var now = time.GetUtcNow();

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same lock as a booking: no one books these sessions while they are being cancelled.
        var seances = await db.Seances
            .FromSql($"""
                SELECT * FROM seance
                WHERE debut >= {from} AND debut < {to} AND debut > {now} AND statut = 'planifiee'
                ORDER BY id
                FOR UPDATE
                """)
            .Include(s => s.Activite)
            .ToListAsync(ct);

        var fermeture = new Fermeture { DateDebut = request.DateDebut, DateFin = request.DateFin, Motif = motif };
        db.Fermetures.Add(fermeture);
        var cancelled = await SeanceCancellation.CancelAsync(db, seances, $"Fermeture du centre : {motif}", ct);
        await transaction.CommitAsync(ct);

        foreach (var email in cancelled.Emails)
        {
            emails.Enqueue(email);
        }
        return TypedResults.Ok(new NouvelleFermetureResponse(fermeture.Id, seances.Count, cancelled.Inscrits));
    }
}
