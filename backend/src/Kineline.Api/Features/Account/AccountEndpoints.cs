using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Account;

public record MeResponse(
    Guid Id,
    string? Email,
    string? Nom,
    string? Prenom,
    string? Telephone,
    DateOnly? DateNaissance,
    string? Adresse,
    bool? RecevoirRelances,
    string[] Roles);

public record ProfileRequest(
    [Required, MaxLength(80)] string Nom,
    [Required, MaxLength(80)] string Prenom,
    [MaxLength(20)] string? Telephone,
    [Required] DateOnly DateNaissance,
    [Required, MaxLength(200)] string Adresse);

public record PhoneRequest([MaxLength(20)] string? Telephone);

public record RelancesRequest(bool Recevoir);

public static class AccountEndpoints
{
    public static void MapAccountEndpoints(this IEndpointRouteBuilder app)
    {
        var me = app.MapGroup("/me").RequireAuthorization();
        me.MapGet("/", GetMe);
        me.MapPut("/profile", CompleteProfile);
        me.MapPut("/phone", UpdatePhone);
        me.MapPut("/relances", UpdateRelances).RequireAuthorization(Policies.Client);
    }

    private static async Task<IResult> GetMe(ClaimsPrincipal principal, UserManager<Utilisateur> users, AppDbContext db, CancellationToken ct)
    {
        var id = Guid.Parse(users.GetUserId(principal)!);
        var user = await db.Users.Include(u => u.Client).FirstAsync(u => u.Id == id, ct);
        return TypedResults.Ok(new MeResponse(
            user.Id,
            user.Email,
            user.Nom,
            user.Prenom,
            user.PhoneNumber,
            user.Client?.DateNaissance,
            user.Client?.Adresse,
            user.Client?.RecevoirRelances,
            await Roles.ForUserAsync(db, user.Id, ct)));
    }

    // Creates the client record on first login. The new role shows up after the next /auth/refresh.
    // Afterwards only the front desk changes identity details, so a pass cannot be handed to someone else.
    private static async Task<IResult> CompleteProfile(
        ProfileRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        TimeProvider time,
        CancellationToken ct)
    {
        var today = Brussels.Today(time);
        if (request.DateNaissance >= today || request.DateNaissance < today.AddYears(-120))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Date de naissance invalide.");
        }
        if (request.DateNaissance > today.AddYears(-Client.AgeMinimum))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Il faut avoir au moins 18 ans pour vous inscrire.");
        }

        var id = Guid.Parse(users.GetUserId(principal)!);
        var user = await db.Users.Include(u => u.Client).FirstAsync(u => u.Id == id, ct);
        if (user.Client is not null)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.ProfileLocked,
                "Ces informations se modifient à l'accueil.");
        }

        if (!PhoneNumbers.TryNormalize(request.Telephone, out var telephone))
        {
            return PhoneNumbers.Invalid();
        }
        user.Nom = request.Nom.Trim();
        user.Prenom = request.Prenom.Trim();
        user.PhoneNumber = telephone;
        user.Client = new Client
        {
            DateInscription = today,
            DateNaissance = request.DateNaissance,
            Adresse = request.Adresse.Trim(),
        };
        await db.SaveChangesAsync(ct);
        return TypedResults.NoContent();
    }

    private static async Task<IResult> UpdatePhone(
        PhoneRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        CancellationToken ct)
    {
        var id = Guid.Parse(users.GetUserId(principal)!);
        if (!PhoneNumbers.TryNormalize(request.Telephone, out var telephone))
        {
            return PhoneNumbers.Invalid();
        }
        var user = await db.Users.FirstAsync(u => u.Id == id, ct);
        user.PhoneNumber = telephone;
        await db.SaveChangesAsync(ct);
        return TypedResults.NoContent();
    }

    // The emails asking to fill a small session, see SeanceRescue.
    private static async Task<IResult> UpdateRelances(
        RelancesRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        CancellationToken ct)
    {
        var id = Guid.Parse(users.GetUserId(principal)!);
        var client = await db.Clients.FirstAsync(c => c.UtilisateurId == id, ct);
        client.RecevoirRelances = request.Recevoir;
        await db.SaveChangesAsync(ct);
        return TypedResults.NoContent();
    }
}
