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
    string[] Roles);

public record ProfileRequest(
    [Required, MaxLength(80)] string Nom,
    [Required, MaxLength(80)] string Prenom,
    [MaxLength(20)] string? Telephone,
    [Required] DateOnly DateNaissance,
    [Required, MaxLength(200)] string Adresse);

public static class AccountEndpoints
{
    private static readonly TimeZoneInfo Brussels = TimeZoneInfo.FindSystemTimeZoneById("Europe/Brussels");

    public static void MapAccountEndpoints(this IEndpointRouteBuilder app)
    {
        var me = app.MapGroup("/me").RequireAuthorization();
        me.MapGet("/", GetMe);
        me.MapPut("/profile", UpdateProfile);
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
            await Roles.ForUserAsync(db, user.Id, ct)));
    }

    // Creates the client record on first login. The new role shows up after the next /auth/refresh.
    private static async Task<IResult> UpdateProfile(
        ProfileRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        TimeProvider time,
        CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(time.GetUtcNow(), Brussels).DateTime);
        if (request.DateNaissance >= today || request.DateNaissance < today.AddYears(-120))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Date de naissance invalide.");
        }

        var id = Guid.Parse(users.GetUserId(principal)!);
        var user = await db.Users.Include(u => u.Client).FirstAsync(u => u.Id == id, ct);
        user.Nom = request.Nom.Trim();
        user.Prenom = request.Prenom.Trim();
        user.PhoneNumber = string.IsNullOrWhiteSpace(request.Telephone) ? null : request.Telephone.Trim();
        user.Client ??= new Client { DateInscription = today };
        user.Client.DateNaissance = request.DateNaissance;
        user.Client.Adresse = request.Adresse.Trim();
        await db.SaveChangesAsync(ct);
        return TypedResults.NoContent();
    }
}
