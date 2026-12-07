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
// `Certificat` is the file's content type, null once the file is deleted. `DecideePar` is null for the
// suspensions accepted on receipt, before admins checked them.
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

// UC24: the secretary or an admin checks each declaration's certificate, then accepts the weeks asked for or other
// weeks, which extend the card, or refuses, which leaves it unchanged. Accepting also cancels the sessions the card
// booked during the illness and gives them back, so the client books others (client meeting of 7/12).
public static class SuspensionReviewEndpoints
{
    private const int TreatedShown = 50;

    public static void MapSuspensionReviewEndpoints(this IEndpointRouteBuilder app)
    {
        var review = app.MapGroup("/suspensions").RequireAuthorization(Policies.Secretariat);
        review.MapGet("/demandes", GetDemandes);
        review.MapGet("/{id:long}/certificat", GetCertificat);
        review.MapPost("/{id:long}/decision", Decide);
    }

    private static async Task<IResult> GetDemandes(bool? traitees, AppDbContext db, CancellationToken ct)
    {
        var query = traitees == true
            ? db.Suspensions.Where(s => s.Statut != StatutSuspension.Demandee).OrderByDescending(s => s.DecideeLe).Take(TreatedShown)
            : db.Suspensions.Where(s => s.Statut == StatutSuspension.Demandee).OrderByDescending(s => s.Id);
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
                s.Statut == StatutSuspension.Demandee ? "a_traiter" : s.Statut == StatutSuspension.Refusee ? "refusee" : "acceptee",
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

    private static async Task<IResult> Decide(
        long id,
        DecisionRequest request,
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
        if (request.Accepter is not { } accepter)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Acceptez ou refusez la demande.");
        }
        if (accepter && request.Semaines is not (>= 1 and <= AbonnementExtension.MaxWeeks))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                $"Indiquez une durée de 1 à {AbonnementExtension.MaxWeeks} semaines.");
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
        if (suspension.Statut != StatutSuspension.Demandee)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SuspensionDecided, "Cette demande est déjà traitée.");
        }

        var weeks = accepter ? request.Semaines!.Value : 0;
        var card = suspension.Abonnement;
        var now = time.GetUtcNow();
        var cancelled = new List<Reservation>();
        if (accepter)
        {
            var today = Brussels.Today(time);
            AbonnementExtension.Extend(card, 7 * weeks, today, await AbonnementExtension.ClosuresAsync(db, card.Formule.ActiviteId, today, ct));
            var from = Brussels.StartOf(suspension.DateDebut);
            var to = Brussels.StartOf(suspension.DateFin.AddDays(1));
            cancelled = await db.Reservations
                .Where(r => r.AbonnementId == card.Id && r.Statut == StatutReservation.Confirmee
                    && r.Seance.Debut >= from && r.Seance.Debut < to && r.Seance.Debut > now)
                .ToListAsync(ct);
            foreach (var reservation in cancelled)
            {
                reservation.Statut = StatutReservation.Annulee;
                reservation.AnnuleeLe = now;
                reservation.AnnuleeParClient = false;
            }
        }
        suspension.Semaines = weeks;
        suspension.Statut = accepter ? StatutSuspension.Acceptee : StatutSuspension.Refusee;
        suspension.DecideePar = Guid.Parse(users.GetUserId(principal)!);
        suspension.DecideeLe = now;
        // Once checked, the certificate is no longer needed. File first, as in JustificatifPurge.
        if (suspension.Justificatif is { } justificatif)
        {
            File.Delete(StoragePath(configuration, environment, justificatif));
            db.JustificatifsMedicaux.Remove(justificatif);
        }
        await db.SaveChangesAsync(ct);
        var offers = await WaitingList.OfferAsync(db, options.Value.AppUrl, cancelled.Select(r => r.SeanceId).ToList(), now, ct);
        await transaction.CommitAsync(ct);

        foreach (var offer in offers)
        {
            emails.Enqueue(offer);
        }
        var client = await db.Users.Where(u => u.Id == card.ClientId).Select(u => new { u.Email, u.Prenom }).FirstAsync(ct);
        if (!string.IsNullOrEmpty(client.Email))
        {
            emails.Enqueue(SuspensionDecidedEmail.Create(
                client.Email, client.Prenom, card.Formule.Activite.Nom, accepter, weeks, card.DateFin, cancelled.Count));
        }
        return TypedResults.Ok(new DecisionResponse(card.DateFin));
    }

    private static string StoragePath(IConfiguration configuration, IWebHostEnvironment environment, JustificatifMedical justificatif) =>
        Path.Combine(environment.ContentRootPath, configuration["Storage:Path"]!, justificatif.CheminFichier);
}
