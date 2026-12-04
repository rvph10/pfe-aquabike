using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Seances;

// `Motif`: "prof_malade", "chlore", "trop_peu_inscrits" or "autre", which needs `Precision`.
public record AnnulationRequest(string Motif, string? Precision);

public record AnnulationResponse(int InscritsPrevenus);

public static class SeanceEndpoints
{
    private const int PrecisionMaxLength = 200;

    public static void MapSeanceEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost("/seances/{id:long}/annulation", Cancel).RequireAuthorization(Policies.Admin);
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

        var cancelled = await SeanceCancellation.CancelAsync(db, [seance], motif, ct);
        await transaction.CommitAsync(ct);

        foreach (var email in cancelled.Emails)
        {
            emails.Enqueue(email);
        }
        return TypedResults.Ok(new AnnulationResponse(cancelled.Inscrits));
    }
}
