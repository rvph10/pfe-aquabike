using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.ListeAttente;
using Kineline.Api.Infrastructure.Email;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.Suspensions;

// `Statut`: "a_traiter" until the secretary or an admin has checked the certificate, then "acceptee" or "refusee".
// `Certificat` is the file's content type, null once the file is deleted. `DecideePar` is null unless it was refused.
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

public record RefusalResponse(DateOnly FinCarte);

// UC24: the secretary and the admins see the illness declarations and their certificates. The cards are already
// extended: they only act to refuse one, which takes the weeks back.
public static class SuspensionReviewEndpoints
{
    private const int Shown = 50;

    public static void MapSuspensionReviewEndpoints(this IEndpointRouteBuilder app)
    {
        var review = app.MapGroup("/suspensions").RequireAuthorization(Policies.Secretariat);
        review.MapGet("/demandes", GetDemandes);
        review.MapGet("/{id:long}/certificat", GetCertificat);
        review.MapPost("/{id:long}/refus", Refuse);
    }

    private static async Task<IResult> GetDemandes(AppDbContext db, CancellationToken ct)
    {
        var demandes = await db.Suspensions
            .OrderByDescending(s => s.Id)
            .Take(Shown)
            .Select(s => new SuspensionDemande(
                s.Id,
                db.Users.Where(u => u.Id == s.Abonnement.ClientId).Select(u => u.Prenom + " " + u.Nom).First(),
                s.Abonnement.Formule.Activite.Nom,
                s.Abonnement.Formule.Nom,
                s.DateDebut,
                s.DateFin,
                s.Semaines,
                s.Abonnement.DateFin,
                s.Statut == StatutSuspension.Refusee ? "refusee" : "acceptee",
                s.Justificatif != null ? s.Justificatif.DeposeLe : null,
                s.Justificatif != null ? s.Justificatif.ConsentementRgpdLe : null,
                s.Justificatif != null ? s.Justificatif.TypeMime : null,
                s.DecideeLe,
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

    private static async Task<IResult> Refuse(
        long id,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        IConfiguration configuration,
        IWebHostEnvironment environment,
        CancellationToken ct)
    {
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
        if (suspension.Statut != StatutSuspension.Acceptee)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SuspensionDecided, "Cette demande est déjà refusée.");
        }

        var card = suspension.Abonnement;
        var now = time.GetUtcNow();
        var closures = await AbonnementExtension.ClosuresAsync(db, card.Formule.ActiviteId, card.DateDebut!.Value, ct);
        var end = AbonnementExtension.RemoveOpenDays(card.DateFin!.Value, 7 * suspension.Semaines, closures);
        card.DateFin = end;
        // The sessions booked in the weeks taken back: the card no longer covers them.
        var cancelled = await SuspensionEndpoints.CancelBookingsAsync(db, card.Id, Brussels.StartOf(end.AddDays(1)), null, now, ct);
        suspension.Semaines = 0;
        suspension.Statut = StatutSuspension.Refusee;
        suspension.DecideePar = Guid.Parse(users.GetUserId(principal)!);
        suspension.DecideeLe = now;
        // Once refused, the certificate is no longer needed. File first, as in JustificatifPurge.
        if (suspension.Justificatif is { } justificatif)
        {
            File.Delete(StoragePath(configuration, environment, justificatif));
            db.JustificatifsMedicaux.Remove(justificatif);
        }
        await db.SaveChangesAsync(ct);
        var offers = await WaitingList.OfferAsync(db, options.Value.AppUrl, cancelled.Select(r => r.SeanceId), now, ct);
        await transaction.CommitAsync(ct);

        foreach (var offer in offers)
        {
            emails.Enqueue(offer);
        }
        var client = await db.Users.Where(u => u.Id == card.ClientId).Select(u => new { u.Email, u.Prenom }).FirstAsync(ct);
        if (!string.IsNullOrEmpty(client.Email))
        {
            emails.Enqueue(CertificateRefusedEmail.Create(client.Email, client.Prenom, card.Formule.Activite.Nom, end, cancelled.Count));
        }
        return TypedResults.Ok(new RefusalResponse(end));
    }

    private static string StoragePath(IConfiguration configuration, IWebHostEnvironment environment, JustificatifMedical justificatif) =>
        Path.Combine(environment.ContentRootPath, configuration["Storage:Path"]!, justificatif.CheminFichier);
}
