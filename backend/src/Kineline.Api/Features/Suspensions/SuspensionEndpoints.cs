using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Employes;
using Kineline.Api.Features.ListeAttente;
using Kineline.Api.Infrastructure;
using Kineline.Api.Infrastructure.Email;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.Suspensions;

public record CardResponse(long Id, string Activite, string Formule, int? SeancesRestantes, DateOnly? DateFin);

public record SuspensionRequest(long[] AbonnementIds, DateOnly DateDebut, DateOnly DateFin, bool Consentement, IFormFile? Certificat);

// `Semaines`: the weeks added. `DateFin`: the card's new end.
public record DeclaredCard(long SuspensionId, long AbonnementId, string Activite, int Semaines, DateOnly? DateFin);

public record SuspensionCreated(DeclaredCard[] Cartes);

// UC14: the card is extended as soon as the client sends the certificate. The secretariat sees it and can still refuse
// it, which takes the weeks back (client's request of 10/12: no fraud so far).
public static class SuspensionEndpoints
{
    private const long MaxFileBytes = 10 * 1024 * 1024;

    // Content type, file signature and extension of the accepted certificates.
    private static readonly (string Mime, byte[] Signature, string Extension)[] Formats =
    [
        ("image/jpeg", [0xFF, 0xD8, 0xFF], ".jpg"),
        ("image/png", [0x89, 0x50, 0x4E, 0x47], ".png"),
        ("application/pdf", [0x25, 0x50, 0x44, 0x46], ".pdf"),
    ];

    public static void MapSuspensionEndpoints(this IEndpointRouteBuilder app)
    {
        var suspensions = app.MapGroup("/suspensions").RequireAuthorization();
        suspensions.MapGet("/cards", GetCards);
        suspensions.MapPost("/", Create)
            .RequireRateLimiting(RateLimitPolicies.Uploads)
            // The API authenticates with a bearer token, not a cookie: there is no request to forge.
            .DisableAntiforgery();
    }

    private static async Task<IResult> GetCards(ClaimsPrincipal principal, UserManager<Utilisateur> users, AppDbContext db, CancellationToken ct)
    {
        var id = Guid.Parse(users.GetUserId(principal)!);
        var cards = await db.Abonnements
            // A card not started yet loses no time: there is nothing to extend.
            .Where(a => a.ClientId == id && a.Statut == StatutAbonnement.Actif && a.DateDebut != null)
            .OrderBy(a => a.DateFin)
            .Select(a => new CardResponse(
                a.Id,
                a.Formule.Activite.Nom,
                a.Formule.Nom,
                a.NbSeances - db.Reservations.Count(r => r.AbonnementId == a.Id && r.Statut == StatutReservation.Confirmee
                    && r.Seance.Statut != StatutSeance.Annulee),
                a.DateFin))
            .ToListAsync(ct);
        return TypedResults.Ok(cards);
    }

    private static async Task<IResult> Create(
        [FromForm] SuspensionRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        TimeProvider time,
        IConfiguration configuration,
        IWebHostEnvironment environment,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        CancellationToken ct)
    {
        if (request.DateFin < request.DateDebut)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "La date de fin doit suivre la date de début.");
        }
        // Weeks of absence, rounded up.
        var weeks = (request.DateFin.DayNumber - request.DateDebut.DayNumber + 7) / 7;
        if (weeks > AbonnementExtension.MaxWeeks)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                $"Une suspension couvre au plus {AbonnementExtension.MaxWeeks} semaines.");
        }
        if (!request.Consentement)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Acceptez la conservation du certificat pour envoyer la demande.");
        }
        if (request.Certificat is not { Length: > 0 and <= MaxFileBytes } file)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Ajoutez un certificat de 10 Mo maximum.");
        }
        var format = await DetectFormatAsync(file, ct);
        if (format is null)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Le certificat doit être un fichier JPG, PNG ou PDF.");
        }

        var ids = request.AbonnementIds.Distinct().ToArray();
        if (ids.Length == 0)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Choisissez au moins une carte.");
        }
        var userId = Guid.Parse(users.GetUserId(principal)!);
        // Locks the cards so that two declarations sent together cannot cover the same days.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM abonnement WHERE id = ANY({ids}) FOR UPDATE", ct);
        var cards = await db.Abonnements
            .Include(a => a.Formule.Activite)
            .Where(a => ids.Contains(a.Id) && a.ClientId == userId && a.Statut == StatutAbonnement.Actif && a.DateDebut != null)
            .ToListAsync(ct);
        if (cards.Count != ids.Length)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Carte introuvable.");
        }
        // Only sick days the card was valid for can extend it.
        var outside = cards.FirstOrDefault(c => request.DateDebut > c.DateFin || request.DateFin < c.DateDebut);
        if (outside is not null)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                $"Votre carte {outside.Formule.Activite.Nom} n'était pas valable pendant ces jours.");
        }
        // The same sick days must not extend a card twice.
        var overlap = await db.Suspensions
            .Where(s => ids.Contains(s.AbonnementId) && s.Statut != StatutSuspension.Refusee
                && s.DateDebut <= request.DateFin && request.DateDebut <= s.DateFin)
            .Select(s => s.Abonnement.Formule.Activite.Nom)
            .FirstOrDefaultAsync(ct);
        if (overlap is not null)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SuspensionOverlap,
                $"Votre carte {overlap} est déjà prolongée pour une partie de ces jours.");
        }

        // One file per card: each certificate row owns its file and can be deleted on its own.
        var now = time.GetUtcNow();
        var today = Brussels.Today(time);
        var fullPaths = new List<string>();
        var suspensions = new List<Suspension>();
        var cancelled = new List<Reservation>();
        List<EmailMessage> offers;
        try
        {
            foreach (var card in cards)
            {
                var relativePath = Path.Combine("justificatifs", Guid.NewGuid().ToString("N") + format.Value.Extension);
                var fullPath = Path.Combine(environment.ContentRootPath, configuration["Storage:Path"]!, relativePath);
                Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
                fullPaths.Add(fullPath);
                await using (var stream = File.Create(fullPath))
                {
                    await file.CopyToAsync(stream, ct);
                }
                AbonnementExtension.Extend(card, 7 * weeks, today, await AbonnementExtension.ClosuresAsync(db, card.Formule.ActiviteId, today, ct));
                // The client cannot come to these sessions: each one is given back to the card.
                cancelled.AddRange(await CancelBookingsAsync(
                    db, card.Id, Brussels.StartOf(request.DateDebut), Brussels.StartOf(request.DateFin.AddDays(1)), now, ct));
                suspensions.Add(new Suspension
                {
                    Abonnement = card,
                    DateDebut = request.DateDebut,
                    DateFin = request.DateFin,
                    Semaines = weeks,
                    Statut = StatutSuspension.Acceptee,
                    DecideeLe = now,
                    Justificatif = new JustificatifMedical
                    {
                        CheminFichier = relativePath.Replace('\\', '/'),
                        TypeMime = format.Value.Mime,
                        DeposeLe = now,
                        ConsentementRgpdLe = now,
                        SupprimerApres = today.AddMonths(3),
                    },
                });
            }
            db.Suspensions.AddRange(suspensions);
            await db.SaveChangesAsync(ct);
            offers = await WaitingList.OfferAsync(db, options.Value.AppUrl, cancelled.Select(r => r.SeanceId), now, ct);
            await transaction.CommitAsync(ct);
        }
        catch
        {
            fullPaths.ForEach(File.Delete);
            throw;
        }

        foreach (var offer in offers)
        {
            emails.Enqueue(offer);
        }
        var user = await db.Users.Where(u => u.Id == userId).Select(u => new { u.Email, u.Prenom, u.Nom }).SingleAsync(ct);
        if (!string.IsNullOrEmpty(user.Email))
        {
            foreach (var card in cards)
            {
                emails.Enqueue(IllnessAcceptedEmail.Create(
                    user.Email, user.Prenom, card.Formule.Activite.Nom, weeks, card.DateFin!.Value, cancelled.Count(r => r.AbonnementId == card.Id)));
            }
        }
        var client = $"{user.Prenom} {user.Nom}";
        var cartes = cards.Select(c => $"{c.Formule.Activite.Nom} ({c.Formule.Nom})").ToList();
        var link = $"{options.Value.AppUrl.TrimEnd('/')}/admin/suspensions";
        foreach (var manager in await Managers.ListAsync(db, ct))
        {
            emails.Enqueue(IllnessDeclaredEmail.Create(manager.Email, manager.Prenom, client, cartes, request.DateDebut, request.DateFin, weeks, link));
        }
        return TypedResults.Created((string?)null, new SuspensionCreated(suspensions
            .Select(s => new DeclaredCard(s.Id, s.AbonnementId, s.Abonnement.Formule.Activite.Nom, weeks, s.Abonnement.DateFin))
            .ToArray()));
    }

    // Cancels the card's coming bookings from `from`, up to `to` when given. The caller saves, then offers the places.
    public static async Task<List<Reservation>> CancelBookingsAsync(
        AppDbContext db, long cardId, DateTimeOffset from, DateTimeOffset? to, DateTimeOffset now, CancellationToken ct)
    {
        var bookings = await db.Reservations
            .Where(r => r.AbonnementId == cardId && r.Statut == StatutReservation.Confirmee
                && r.Seance.Debut >= from && (to == null || r.Seance.Debut < to) && r.Seance.Debut > now)
            .ToListAsync(ct);
        foreach (var reservation in bookings)
        {
            reservation.Statut = StatutReservation.Annulee;
            reservation.AnnuleeLe = now;
            reservation.AnnuleeParClient = false;
        }
        return bookings;
    }

    // The declared content type is not trusted: the first bytes must match it.
    private static async Task<(string Mime, byte[] Signature, string Extension)?> DetectFormatAsync(IFormFile file, CancellationToken ct)
    {
        var header = new byte[4];
        await using var stream = file.OpenReadStream();
        var read = await stream.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false, ct);
        foreach (var format in Formats)
        {
            if (format.Mime == file.ContentType && header.AsSpan(0, read).StartsWith(format.Signature))
            {
                return format;
            }
        }
        return null;
    }
}
