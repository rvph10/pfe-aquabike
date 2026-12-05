using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Employes;

// `Role`: "admin" or "accueil" ("coach" exists in the database but cannot be given yet; a coach can keep it).
// `Moi`: the signed-in admin, who cannot deactivate themself or change their own role.
public record EmployeSummary(Guid Id, string Prenom, string Nom, string Email, string Role, bool Actif, bool Moi);

public record EmployeRequest(
    [Required, MaxLength(80)] string Prenom,
    [Required, MaxLength(80)] string Nom,
    [Required, EmailAddress, MaxLength(256)] string Email,
    [Required] string Role);

public record EmployeActif(bool Actif);

// UC25 (B9): the admin adds front desk students and admins, and deactivates those who leave. Employees sign in
// with a code sent to their email, so there is no password to hand over.
public static class EmployeEndpoints
{
    public static void MapEmployeEndpoints(this IEndpointRouteBuilder app)
    {
        var employes = app.MapGroup("/employes").RequireAuthorization(Policies.Admin);
        employes.MapGet("/", List);
        employes.MapPost("/", Create);
        employes.MapPut("/{id:guid}", Update);
        employes.MapPut("/{id:guid}/actif", SetActif);
    }

    private static async Task<IResult> List(ClaimsPrincipal principal, UserManager<Utilisateur> users, AppDbContext db, CancellationToken ct)
    {
        var me = users.GetUserId(principal);
        var employes = await db.Users
            .Where(u => u.Employe != null)
            .OrderByDescending(u => u.Employe!.Actif)
            .ThenBy(u => u.Employe!.Role != RoleEmploye.Admin)
            .ThenBy(u => u.Prenom)
            .ThenBy(u => u.Nom)
            .Select(u => new { u.Id, u.Prenom, u.Nom, u.Email, u.Employe!.Role, u.Employe.Actif })
            .ToListAsync(ct);
        return TypedResults.Ok(employes.Select(e => new EmployeSummary(
            e.Id, e.Prenom ?? "", e.Nom ?? "", e.Email!, RoleName(e.Role), e.Actif, e.Id.ToString() == me)));
    }

    private static async Task<IResult> Create(EmployeRequest request, UserManager<Utilisateur> users, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        if (ParseRole(request.Role) is not { } role)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Choisissez le rôle.");
        }

        var email = LoginCodeService.Normalize(request.Email);
        var normalizedEmail = users.NormalizeEmail(email);
        // Someone who signed in once but never filled in a profile already has an account: it is reused.
        var user = await db.Users.Include(u => u.Client).Include(u => u.Employe)
            .FirstOrDefaultAsync(u => u.NormalizedEmail == normalizedEmail, ct);
        if (user is { Employe: not null })
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.EmailTaken,
                "Cette personne est déjà dans la liste des employés.");
        }
        // Deactivating the employee would also lock them out as a client (see Roles.IsDisabledAsync).
        if (user is { Client: not null })
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.EmailTaken,
                "Cette adresse email est celle d'un client. Utilisez une autre adresse.");
        }

        var created = user is null;
        user ??= new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            CreeLe = time.GetUtcNow(),
        };
        user.Prenom = request.Prenom.Trim();
        user.Nom = request.Nom.Trim();
        user.Employe = new Employe { Role = role };

        if (created)
        {
            var result = await users.CreateAsync(user);
            // Another request created an account with this email in the meantime.
            if (result.Errors.Any(e => e.Code is "DuplicateEmail" or "DuplicateUserName"))
            {
                return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.EmailTaken, "Cette adresse email est déjà utilisée.");
            }
            if (!result.Succeeded)
            {
                // Codes only: Identity's descriptions contain the email.
                throw new InvalidOperationException($"Employee could not be created: {string.Join(", ", result.Errors.Select(e => e.Code))}.");
            }
        }
        else
        {
            await db.SaveChangesAsync(ct);
        }

        return TypedResults.Created($"/employes/{user.Id}",
            new EmployeSummary(user.Id, user.Prenom, user.Nom, email, RoleName(role), true, false));
    }

    private static async Task<IResult> Update(
        Guid id,
        EmployeRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        CancellationToken ct)
    {
        var user = await db.Users.Include(u => u.Employe).FirstOrDefaultAsync(u => u.Id == id && u.Employe != null, ct);
        if (user is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Employé introuvable.");
        }
        // A coach keeps their role when only the name or email changes.
        var current = user.Employe!.Role;
        if ((request.Role == RoleName(current) ? current : ParseRole(request.Role)) is not { } role)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Choisissez le rôle.");
        }
        // Otherwise the last admin could lock everyone out of this screen.
        if (IsSelf(users, principal, id) && role != current)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                "Vous ne pouvez pas changer votre propre rôle.");
        }

        var email = LoginCodeService.Normalize(request.Email);
        var normalizedEmail = users.NormalizeEmail(email);
        // Unlike Create, an account without a profile is not taken over here: it would have to be deleted first,
        // with its sessions. The admin can add that person as a new employee instead.
        if (await db.Users.AnyAsync(u => u.Id != id && u.NormalizedEmail == normalizedEmail, ct))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.EmailTaken, "Cette adresse email est déjà utilisée.");
        }

        user.Prenom = request.Prenom.Trim();
        user.Nom = request.Nom.Trim();
        user.Employe!.Role = role;
        if (email != user.Email)
        {
            user.Email = email;
            user.UserName = email;
            user.EmailConfirmed = true;
        }
        var result = await users.UpdateAsync(user);
        if (result.Errors.Any(e => e.Code is "DuplicateEmail" or "DuplicateUserName"))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.EmailTaken, "Cette adresse email est déjà utilisée.");
        }
        if (!result.Succeeded)
        {
            // Codes only: Identity's descriptions contain the email.
            throw new InvalidOperationException($"Employee could not be updated: {string.Join(", ", result.Errors.Select(e => e.Code))}.");
        }
        return TypedResults.NoContent();
    }

    // A deactivated employee can no longer sign in, and their session ends at the next refresh (15 minutes at most).
    private static async Task<IResult> SetActif(
        Guid id,
        EmployeActif request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        CancellationToken ct)
    {
        var employe = await db.Employes.FirstOrDefaultAsync(e => e.UtilisateurId == id, ct);
        if (employe is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Employé introuvable.");
        }
        // Keeps the signed-in admin able to come back to this screen. Two admins deactivating each other at the
        // same moment could still leave none; with one or two admins at the centre, a lock is not worth it.
        if (!request.Actif && IsSelf(users, principal, id))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                "Vous ne pouvez pas désactiver votre propre compte.");
        }
        employe.Actif = request.Actif;
        await db.SaveChangesAsync(ct);
        return TypedResults.NoContent();
    }

    private static bool IsSelf(UserManager<Utilisateur> users, ClaimsPrincipal principal, Guid id) =>
        users.GetUserId(principal) == id.ToString();

    private static RoleEmploye? ParseRole(string role) => role switch
    {
        Roles.Admin => RoleEmploye.Admin,
        Roles.Accueil => RoleEmploye.Accueil,
        _ => null,
    };

    private static string RoleName(RoleEmploye role) => role switch
    {
        RoleEmploye.Admin => Roles.Admin,
        RoleEmploye.Accueil => Roles.Accueil,
        RoleEmploye.Coach => Roles.Coach,
        _ => throw new InvalidOperationException($"Unknown role {role}"),
    };
}
