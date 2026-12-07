using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Employes;

public record Manager(string Email, string? Prenom);

// The admins and secretaries still employed: they are told by email of what clients change.
public static class Managers
{
    public static Task<List<Manager>> ListAsync(AppDbContext db, CancellationToken ct) =>
        db.Users
            .Where(u => u.Email != null && u.Employe != null && u.Employe.Actif
                && (u.Employe.Role == RoleEmploye.Admin || u.Employe.Role == RoleEmploye.Secretaire))
            .Select(u => new Manager(u.Email!, u.Prenom))
            .ToListAsync(ct);
}
