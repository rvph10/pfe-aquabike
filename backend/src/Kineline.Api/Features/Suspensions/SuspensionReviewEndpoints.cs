using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Infrastructure.Email;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Suspensions;

// `Statut`: "a_traiter" until an admin has checked the certificate, then "acceptee" or "refusee".
// `Certificat` is the file's content type, null once the file is deleted. `RecueLe` stays known while the
// request waits: it was accepted, without an admin, when it arrived.
public record SuspensionDemande(
    long Id,
    string Client,
    string Activite,
    string Formule,
    DateOnly DateDebut,
    DateOnly DateFin,
    int Semaines,
    DateOnly? FinCarte,
    string Statut,
    DateTimeOffset? RecueLe,
    DateTimeOffset? ConsentementLe,
    string? Certificat,
    DateTimeOffset? DecideeLe,
    string? DecideePar);

// `Accepter` is required, so that a body missing it is not taken for a refusal. `Semaines` is required to accept.
public record DecisionRequest(bool? Accepter, int? Semaines);

public record DecisionResponse(DateOnly? FinCarte);

// UC24: declarations are accepted on receipt (see SuspensionEndpoints). An admin then checks each certificate,
// keeps or changes the weeks added to the card, or refuses and takes them back.
public static class SuspensionReviewEndpoints
{
    public const int MaxWeeks = 52;
    private const int TreatedShown = 50;

    public static void MapSuspensionReviewEndpoints(this IEndpointRouteBuilder app)
    {
        var review = app.MapGroup("/suspensions").RequireAuthorization(Policies.Admin);
        review.MapGet("/demandes", GetDemandes);
        review.MapGet("/{id:long}/certificat", GetCertificat);
        review.MapPost("/{id:long}/decision", Decide);
    }

    private static async Task<IResult> GetDemandes(bool? traitees, AppDbContext db, CancellationToken ct)
    {
        var query = traitees == true
            ? db.Suspensions.Where(s => s.DecideePar != null).OrderByDescending(s => s.DecideeLe).Take(TreatedShown)
            : db.Suspensions.Where(s => s.DecideePar == null && s.Statut == StatutSuspension.Acceptee).OrderByDescending(s => s.DecideeLe);
        var demandes = await query
            .Select(s => new SuspensionDemande(
                s.Id,
                db.Users.Where(u => u.Id == s.Abonnement.ClientId).Select(u => u.Prenom + " " + u.Nom).First(),
                s.Abonnement.Formule.Activite.Nom,
                s.Abonnement.Formule.Nom,
                s.DateDebut,
                s.DateFin,
                s.Semaines,
                s.Abonnement.DateFin,
                s.DecideePar == null ? "a_traiter" : s.Statut == StatutSuspension.Refusee ? "refusee" : "acceptee",
                s.Justificatif != null ? s.Justificatif.DeposeLe : s.DecideePar == null ? s.DecideeLe : null,
                s.Justificatif != null ? s.Justificatif.ConsentementRgpdLe : null,
                s.Justificatif != null ? s.Justificatif.TypeMime : null,
                s.DecideePar == null ? null : s.DecideeLe,
                db.Users.Where(u => u.Id == s.DecideePar).Select(u => u.Prenom + " " + u.Nom).FirstOrDefault()))
            .ToListAsync(ct);
        return TypedResults.Ok(demandes);
    }

    private static async Task<IResult> GetCertificat(
        long id,
        AppDbContext db,
        IConfiguration configuration,
        IWebHostEnvironment environment,
        CancellationToken ct)
    {
        var justificatif = await db.JustificatifsMedicaux.FirstOrDefaultAsync(j => j.SuspensionId == id, ct);
        if (justificatif is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Ce certificat a été supprimé.");
        }
        return TypedResults.PhysicalFile(StoragePath(configuration, environment, justificatif), justificatif.TypeMime);
    }

    private static async Task<IResult> Decide(
        long id,
        DecisionRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        EmailQueue emails,
        TimeProvider time,
        IConfiguration configuration,
        IWebHostEnvironment environment,
        CancellationToken ct)
    {
        if (request.Accepter is not { } accepter)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Acceptez ou refusez la demande.");
        }
        if (accepter && request.Semaines is not (>= 1 and <= MaxWeeks))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                $"Indiquez une durée de 1 à {MaxWeeks} semaines.");
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same lock as a declaration: the card's end date changes only once at a time.
        await db.Database.ExecuteSqlAsync(
            $"SELECT 1 FROM abonnement WHERE id = (SELECT abonnement_id FROM suspension WHERE id = {id}) FOR UPDATE", ct);
        var suspension = await db.Suspensions
            .Include(s => s.Abonnement.Formule.Activite)
            .Include(s => s.Justificatif)
            .FirstOrDefaultAsync(s => s.Id == id, ct);
        if (suspension is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Demande introuvable.");
        }
        if (suspension.DecideePar is not null || suspension.Statut != StatutSuspension.Acceptee)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SuspensionDecided, "Cette demande est déjà traitée.");
        }

        var weeks = accepter ? request.Semaines!.Value : 0;
        var card = suspension.Abonnement;
        card.DateFin = card.DateFin?.AddDays(7 * (weeks - suspension.Semaines));
        // AbonnementExpiration only ends passes: a pass it ended that gets its weeks back becomes usable again.
        var today = Brussels.Today(time);
        if (card.Statut == StatutAbonnement.Expire && card.DateFin >= today)
        {
            card.Statut = StatutAbonnement.Actif;
        }
        else if (card.Statut == StatutAbonnement.Actif && card.DateFin < today)
        {
            card.Statut = StatutAbonnement.Expire;
        }
        suspension.Semaines = weeks;
        suspension.Statut = accepter ? StatutSuspension.Acceptee : StatutSuspension.Refusee;
        suspension.DecideePar = Guid.Parse(users.GetUserId(principal)!);
        suspension.DecideeLe = time.GetUtcNow();
        // Once checked, the certificate is no longer needed. File first, as in JustificatifPurge.
        if (suspension.Justificatif is { } justificatif)
        {
            File.Delete(StoragePath(configuration, environment, justificatif));
            db.JustificatifsMedicaux.Remove(justificatif);
        }
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);

        var client = await db.Users.Where(u => u.Id == card.ClientId).Select(u => new { u.Email, u.Prenom }).FirstAsync(ct);
        if (!string.IsNullOrEmpty(client.Email))
        {
            emails.Enqueue(SuspensionDecidedEmail.Create(
                client.Email, client.Prenom, card.Formule.Activite.Nom, accepter, weeks, card.DateFin));
        }
        return TypedResults.Ok(new DecisionResponse(card.DateFin));
    }

    private static string StoragePath(IConfiguration configuration, IWebHostEnvironment environment, JustificatifMedical justificatif) =>
        Path.Combine(environment.ContentRootPath, configuration["Storage:Path"]!, justificatif.CheminFichier);
}
