using System.Security.Claims;
using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Auth;

public static class Roles
{
    public const string Client = "client";
    public const string Admin = "admin";
    public const string Accueil = "accueil";
    public const string Secretaire = "secretaire";

    // The signed-in user's id when they are a client, else null (visitor or employee only).
    public static Guid? ClientIdOf(ClaimsPrincipal user) =>
        user.IsInRole(Client) && Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    // Read from the database at sign-in and at each refresh: a change applies within one access token lifetime.
    public static async Task<string[]> ForUserAsync(AppDbContext db, Guid userId, CancellationToken ct = default)
    {
        var roles = new List<string>();
        if (await db.Clients.AnyAsync(c => c.UtilisateurId == userId, ct))
        {
            roles.Add(Client);
        }

        var employe = await db.Employes
            .Where(e => e.UtilisateurId == userId && e.Actif)
            .Select(e => (RoleEmploye?)e.Role)
            .FirstOrDefaultAsync(ct);
        if (employe is { } role)
        {
            roles.Add(role switch
            {
                RoleEmploye.Admin => Admin,
                RoleEmploye.Accueil => Accueil,
                RoleEmploye.Secretaire => Secretaire,
                _ => throw new InvalidOperationException($"Unknown role {role}"),
            });
        }
        return [.. roles];
    }

    // A deactivated employee or client cannot sign in, unless they still have another active role.
    public static async Task<bool> IsDisabledAsync(AppDbContext db, Guid userId, CancellationToken ct = default) =>
        !await db.Employes.AnyAsync(e => e.UtilisateurId == userId && e.Actif, ct)
        && (await db.Employes.AnyAsync(e => e.UtilisateurId == userId && !e.Actif, ct)
            || await db.Clients.AnyAsync(c => c.UtilisateurId == userId && !c.Actif, ct));
}

public static class Policies
{
    public const string Client = "client";
    public const string Staff = "staff";
    // The secretary and the admin: day-to-day decisions the front desk student does not take.
    public const string Secretariat = "secretariat";
    public const string Admin = "admin";
}
