using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Auth;
using Kineline.Api.Infrastructure.Email;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Prolongations;

public record ProlongationRequest(int? Semaines, string? Motif);

public record ProlongationResponse(DateOnly DateFin);

// An admin extends a started card from the client's record, outside an illness suspension.
public static class ProlongationEndpoints
{
    public const int MotifMaxLength = 200;

    public static void MapProlongationEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost("/abonnements/{id:long}/prolongations", Extend).RequireAuthorization(Policies.Secretariat);
    }

    private static async Task<IResult> Extend(
        long id,
        ProlongationRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        EmailQueue emails,
        TimeProvider time,
        CancellationToken ct)
    {
        if (request.Semaines is not (>= 1 and <= AbonnementExtension.MaxWeeks))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                $"Indiquez une durée de 1 à {AbonnementExtension.MaxWeeks} semaines.");
        }
        var motif = request.Motif?.Trim() ?? "";
        if (motif.Length == 0 || motif.Length > MotifMaxLength)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                $"Indiquez un motif de {MotifMaxLength} caractères au plus.");
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same lock as an accepted suspension: the card's end date changes only once at a time.
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM abonnement WHERE id = {id} FOR UPDATE", ct);
        var card = await db.Abonnements.Include(a => a.Formule.Activite).FirstOrDefaultAsync(a => a.Id == id, ct);
        if (card is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Carte introuvable.");
        }
        // A card not started has no end date yet: its period starts at its first booking.
        if (card.DateFin is null || card.Statut is not (StatutAbonnement.Actif or StatutAbonnement.Expire))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.CardNotStarted,
                "Seule une carte déjà commencée peut être prolongée.");
        }

        var weeks = request.Semaines!.Value;
        var today = Brussels.Today(time);
        AbonnementExtension.Extend(card, 7 * weeks, today, await AbonnementExtension.ClosuresAsync(db, card.Formule.ActiviteId, today, ct));
        db.Prolongations.Add(new Prolongation
        {
            AbonnementId = card.Id,
            Semaines = weeks,
            Motif = motif,
            AccordeePar = Guid.Parse(users.GetUserId(principal)!),
            AccordeeLe = time.GetUtcNow(),
        });
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);

        var client = await db.Users.Where(u => u.Id == card.ClientId).Select(u => new { u.Email, u.Prenom, u.PhoneNumber }).FirstAsync(ct);
        if (!string.IsNullOrEmpty(client.Email))
        {
            emails.Enqueue(ProlongationEmail.Create(client.Email, client.Prenom, card.Formule.Activite.Nom, weeks, card.DateFin.Value));
        }
        if (!string.IsNullOrEmpty(client.PhoneNumber))
        {
            emails.Enqueue(ProlongationSms.Create(client.PhoneNumber, card.Formule.Activite.Nom, weeks, card.DateFin.Value));
        }
        return TypedResults.Ok(new ProlongationResponse(card.DateFin.Value));
    }
}
