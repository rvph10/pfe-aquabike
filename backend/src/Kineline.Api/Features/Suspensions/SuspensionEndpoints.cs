using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Infrastructure;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Suspensions;

public record CardResponse(long Id, string Activite, string Formule, short? SeancesRestantes, DateOnly? DateFin);

public record SuspensionRequest(long AbonnementId, DateOnly DateDebut, DateOnly DateFin, bool Consentement, IFormFile? Certificat);

public record SuspensionCreated(long Id);

public static class SuspensionEndpoints
{
    private const long MaxFileBytes = 10 * 1024 * 1024;
    private static readonly TimeZoneInfo Brussels = TimeZoneInfo.FindSystemTimeZoneById("Europe/Brussels");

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
            .Where(a => a.ClientId == id && a.Statut == StatutAbonnement.Actif)
            .OrderBy(a => a.DateFin)
            .Select(a => new CardResponse(a.Id, a.Formule.Activite.Nom, a.Formule.Nom, a.NbSeances, a.DateFin))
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
        CancellationToken ct)
    {
        if (request.DateFin < request.DateDebut)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "La date de fin doit suivre la date de début.");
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

        var userId = Guid.Parse(users.GetUserId(principal)!);
        var card = await db.Abonnements.FirstOrDefaultAsync(
            a => a.Id == request.AbonnementId && a.ClientId == userId && a.Statut == StatutAbonnement.Actif, ct);
        if (card is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Carte introuvable.");
        }
        if (await db.Suspensions.AnyAsync(s => s.AbonnementId == card.Id && s.Statut == StatutSuspension.Demandee, ct))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SuspensionPending, "Une demande est déjà en cours pour cette carte.");
        }

        var relativePath = Path.Combine("justificatifs", Guid.NewGuid().ToString("N") + format.Value.Extension);
        var fullPath = Path.Combine(environment.ContentRootPath, configuration["Storage:Path"]!, relativePath);
        Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
        await using (var stream = File.Create(fullPath))
        {
            await file.CopyToAsync(stream, ct);
        }

        var now = time.GetUtcNow();
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, Brussels).DateTime);
        var suspension = new Suspension
        {
            AbonnementId = card.Id,
            DateDebut = request.DateDebut,
            DateFin = request.DateFin,
            Justificatif = new JustificatifMedical
            {
                CheminFichier = relativePath.Replace('\\', '/'),
                TypeMime = format.Value.Mime,
                DeposeLe = now,
                ConsentementRgpdLe = now,
                // Staff delete the file when they decide; this date covers a request nobody handles.
                SupprimerApres = today.AddMonths(3),
            },
        };
        db.Suspensions.Add(suspension);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch
        {
            File.Delete(fullPath);
            throw;
        }
        return TypedResults.Created((string?)null, new SuspensionCreated(suspension.Id));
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
