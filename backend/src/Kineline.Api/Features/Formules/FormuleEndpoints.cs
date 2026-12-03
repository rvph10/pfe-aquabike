using Kineline.Api.Common;
using Kineline.Api.Data;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Formules;

// `NbSeances` is null for unlimited passes. The validity starts at the first booking.
public record FormuleResponse(long Id, string Nom, short? NbSeances, short ValiditeSemaines, decimal Prix, bool EstEssai);

public record ActiviteFormules(long Id, string Nom, string? Description, FormuleResponse[] Formules);

public static class FormuleEndpoints
{
    public static void MapFormuleEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/formules", GetOnSale);
    }

    // Open to visitors: the price list of the home page.
    private static async Task<Ok<ActiviteFormules[]>> GetOnSale(AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var today = Brussels.Today(time);
        var activites = await db.Activites
            .Where(a => a.Actif)
            .OrderBy(a => a.Nom)
            .Select(a => new ActiviteFormules(
                a.Id,
                a.Nom,
                a.Description,
                db.Formules
                    .Where(f => f.ActiviteId == a.Id && f.Actif && f.ValableDes <= today)
                    .OrderBy(f => f.Prix)
                    .ThenBy(f => f.Id)
                    .Select(f => new FormuleResponse(f.Id, f.Nom, f.NbSeances, f.ValiditeSemaines, f.Prix, f.EstEssai))
                    .ToArray()))
            .ToArrayAsync(ct);
        return TypedResults.Ok(activites.Where(a => a.Formules.Length > 0).ToArray());
    }
}
