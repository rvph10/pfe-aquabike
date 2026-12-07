using System.ComponentModel.DataAnnotations;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Formules;

// `NbSeances` is null for unlimited passes. The validity starts at the first booking.
public record FormuleResponse(long Id, string Nom, short? NbSeances, short ValiditeSemaines, decimal Prix, bool EstEssai);

public record ActiviteFormules(long Id, string Nom, string? Description, FormuleResponse[] Formules);

// `NbSeances` null = unlimited. `ValableDes` null = on sale from today.
// `Prix`: 0.50 at least, the smallest card payment Stripe accepts in euros.
public record FormuleRequest(
    long ActiviteId,
    [Required, MaxLength(80)] string Nom,
    [Range(1, 500)] short? NbSeances,
    [Range(1, 156)] short ValiditeSemaines,
    [Range(0.5, 10000)] decimal Prix,
    bool EstEssai,
    DateOnly? ValableDes);

public record FormuleArchivage(bool Actif);

public record FormuleGestion(
    long Id,
    long ActiviteId,
    string Activite,
    string Nom,
    short? NbSeances,
    short ValiditeSemaines,
    decimal Prix,
    bool EstEssai,
    DateOnly ValableDes,
    bool Actif,
    int Vendus);

public record ActiviteChoix(long Id, string Nom, bool Actif);

public record Tarifs(ActiviteChoix[] Activites, FormuleGestion[] Formules);

public record FormuleCreated(long Id);

public static class FormuleEndpoints
{
    public static void MapFormuleEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/formules", GetOnSale);

        // UC21: the admin manages the price list.
        var admin = app.MapGroup("/formules").RequireAuthorization(Policies.Admin);
        admin.MapGet("/toutes", GetAll);
        admin.MapPost("/", Create);
        admin.MapPut("/{id:long}", Update);
        admin.MapPut("/{id:long}/actif", SetActif);
        admin.MapDelete("/{id:long}", Delete);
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

    // Every formula, archived ones included, with how many passes were sold.
    private static async Task<Ok<Tarifs>> GetAll(AppDbContext db, CancellationToken ct)
    {
        var activites = await db.Activites
            .OrderBy(a => a.Nom)
            .Select(a => new ActiviteChoix(a.Id, a.Nom, a.Actif))
            .ToArrayAsync(ct);
        var formules = await db.Formules
            .OrderBy(f => f.Activite.Nom)
            .ThenByDescending(f => f.Actif)
            .ThenBy(f => f.Prix)
            .ThenBy(f => f.Id)
            .Select(f => new FormuleGestion(
                f.Id,
                f.ActiviteId,
                f.Activite.Nom,
                f.Nom,
                f.NbSeances,
                f.ValiditeSemaines,
                f.Prix,
                f.EstEssai,
                f.ValableDes,
                f.Actif,
                db.Abonnements.Count(a => a.FormuleId == f.Id)))
            .ToArrayAsync(ct);
        return TypedResults.Ok(new Tarifs(activites, formules));
    }

    private static async Task<IResult> Create(FormuleRequest request, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var today = Brussels.Today(time);
        if (await Invalid(request, db, today, ct) is { } problem)
        {
            return problem;
        }
        // On an activity already online a new formula could be bought at once: it waits off sale until the admin
        // has checked it. On an activity in preparation nobody can buy yet, so it goes on sale with the activity.
        var activiteEnLigne = await db.Activites.Where(a => a.Id == request.ActiviteId).Select(a => a.Actif).SingleAsync(ct);
        var formule = new Formule { Actif = !activiteEnLigne };
        Apply(formule, request, today);
        db.Formules.Add(formule);
        await db.SaveChangesAsync(ct);
        return TypedResults.Created((string?)null, new FormuleCreated(formule.Id));
    }

    // A sold formula stays as it was: its passes read their validity from it at the first booking.
    // To change it, the admin archives it and creates a new one.
    private static async Task<IResult> Update(long id, FormuleRequest request, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var formule = await db.Formules.FirstOrDefaultAsync(f => f.Id == id, ct);
        if (formule is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Formule introuvable.");
        }
        if (await db.Abonnements.AnyAsync(a => a.FormuleId == id, ct))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.FormulaSold,
                "Cette formule a déjà été vendue. Archivez-la et créez-en une nouvelle.");
        }
        var today = Brussels.Today(time);
        if (await Invalid(request, db, today, ct) is { } problem)
        {
            return problem;
        }
        Apply(formule, request, today);
        await db.SaveChangesAsync(ct);
        return TypedResults.NoContent();
    }

    // Archiving takes the formula off sale; the passes already sold keep it.
    private static async Task<IResult> SetActif(long id, FormuleArchivage request, AppDbContext db, CancellationToken ct)
    {
        var formule = await db.Formules.FirstOrDefaultAsync(f => f.Id == id, ct);
        if (formule is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Formule introuvable.");
        }
        formule.Actif = request.Actif;
        await db.SaveChangesAsync(ct);
        return TypedResults.NoContent();
    }

    // Only a formula waiting off sale goes: never sold, no pass points to it. One on sale could be in a cart.
    private static async Task<IResult> Delete(long id, AppDbContext db, CancellationToken ct)
    {
        var formule = await db.Formules.FirstOrDefaultAsync(f => f.Id == id, ct);
        if (formule is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Formule introuvable.");
        }
        if (formule.Actif)
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.FormulaOnSale,
                "Cette formule est en vente. Archivez-la avant de la supprimer.");
        }
        if (await db.Abonnements.AnyAsync(a => a.FormuleId == id, ct))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.FormulaSold,
                "Cette formule a déjà été vendue : elle reste archivée pour les cartes vendues.");
        }
        db.Formules.Remove(formule);
        await db.SaveChangesAsync(ct);
        return TypedResults.NoContent();
    }

    private static async Task<IResult?> Invalid(FormuleRequest request, AppDbContext db, DateOnly today, CancellationToken ct)
    {
        if (!await db.Activites.AnyAsync(a => a.Id == request.ActiviteId, ct))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Choisissez une activité.");
        }
        if (request.ValableDes < today)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                "La date de mise en vente ne peut pas être passée.");
        }
        return null;
    }

    private static void Apply(Formule formule, FormuleRequest request, DateOnly today)
    {
        formule.ActiviteId = request.ActiviteId;
        formule.Nom = request.Nom.Trim();
        formule.NbSeances = request.NbSeances;
        formule.ValiditeSemaines = request.ValiditeSemaines;
        formule.Prix = request.Prix;
        formule.EstEssai = request.EstEssai;
        formule.ValableDes = request.ValableDes ?? today;
    }
}
