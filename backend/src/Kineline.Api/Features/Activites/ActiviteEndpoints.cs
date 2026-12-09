using System.ComponentModel.DataAnnotations;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.ListeAttente;
using Kineline.Api.Features.Planning;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.Activites;

public record ActiviteRequest(
    [Required, MaxLength(60)] string Nom,
    [MaxLength(500)] string? Description,
    [Range(1, 100)] short Capacite,
    [Range(15, 240)] short DureeMinutes,
    bool Actif = true);

// `JourSemaine`: ISO day, 1 = Monday. The deadline is `HeureLimite`, `JoursAvantLimite` days before the session.
public record CreneauRequest(
    [Range(1, 7)] short JourSemaine,
    TimeOnly HeureDebut,
    [Range(0, 7)] short JoursAvantLimite,
    TimeOnly HeureLimite);

// Day and start time of a slot do not change: booked clients chose them. Deactivate it and create another one.
public record CreneauUpdate([Range(0, 7)] short JoursAvantLimite, TimeOnly HeureLimite, bool Actif);

public record CreneauResponse(long Id, short JourSemaine, TimeOnly HeureDebut, short JoursAvantLimite, TimeOnly HeureLimite, bool Actif);

// `FormulesEnVente`: active formulas of the activity. Without one, and without an active slot, nobody can book it.
public record ActiviteResponse(
    long Id,
    string Nom,
    string? Description,
    short Capacite,
    short DureeMinutes,
    bool Actif,
    int FormulesEnVente,
    CreneauResponse[] Creneaux);

public record Created(long Id);

public record BookedSeance(long Id, DateTimeOffset Debut, int Inscrits);

// `ActiviteHorsLigne`: the slot is the last one of an online activity, which goes offline with it.
public record StopPreview(int SeancesRetirees, BookedSeance[] SeancesGardees, bool ActiviteHorsLigne);

// UC20: the admin manages activities and their weekly slots. Sessions already generated for the coming weeks
// follow the changes, see ComingSeances.
public static class ActiviteEndpoints
{
    public static void MapActiviteEndpoints(this IEndpointRouteBuilder app)
    {
        var activites = app.MapGroup("/activites").RequireAuthorization(Policies.Admin);
        activites.MapGet("/", GetAll);
        activites.MapPost("/", Create);
        activites.MapPut("/{id:long}", Update);
        activites.MapPost("/{id:long}/creneaux", AddCreneau);
        activites.MapGet("/{id:long}/arret", PreviewStop);
        app.MapPut("/creneaux/{id:long}", UpdateCreneau).RequireAuthorization(Policies.Admin);
        app.MapGet("/creneaux/{id:long}/arret", PreviewCreneauStop).RequireAuthorization(Policies.Admin);
    }

    private static async Task<IResult> GetAll(AppDbContext db, CancellationToken ct)
    {
        var activites = await db.Activites.OrderBy(a => a.Nom).ToListAsync(ct);
        var creneaux = await db.Creneaux
            .OrderBy(c => c.JourSemaine)
            .ThenBy(c => c.HeureDebut)
            .ToListAsync(ct);
        var formules = await db.Formules
            .Where(f => f.Actif)
            .GroupBy(f => f.ActiviteId)
            .Select(g => new { ActiviteId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.ActiviteId, x => x.Count, ct);
        return TypedResults.Ok(activites.Select(a => new ActiviteResponse(
            a.Id,
            a.Nom,
            a.Description,
            a.Capacite,
            a.DureeMinutes,
            a.Actif,
            formules.GetValueOrDefault(a.Id),
            [.. creneaux.Where(c => c.ActiviteId == a.Id).Select(ToResponse)])));
    }

    private static async Task<IResult> Create(ActiviteRequest request, AppDbContext db, CancellationToken ct)
    {
        var nom = request.Nom.Trim();
        if (await db.Activites.AnyAsync(a => a.Nom == nom, ct))
        {
            return NameTaken(nom);
        }
        var activite = new Activite
        {
            Nom = nom,
            Description = Clean(request.Description),
            Capacite = request.Capacite,
            DureeMinutes = request.DureeMinutes,
            // Offline until it has a formula on sale and a slot: see Update.
            Actif = false,
        };
        db.Activites.Add(activite);
        await db.SaveChangesAsync(ct);
        return TypedResults.Created((string?)null, new Created(activite.Id));
    }

    private static async Task<IResult> Update(
        long id,
        ActiviteRequest request,
        AppDbContext db,
        SeanceGenerator generator,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct)
    {
        var activite = await db.Activites.FirstOrDefaultAsync(a => a.Id == id, ct);
        if (activite is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Activité introuvable.");
        }
        var nom = request.Nom.Trim();
        if (await db.Activites.AnyAsync(a => a.Id != id && a.Nom == nom, ct))
        {
            return NameTaken(nom);
        }
        // Online, clients would see an activity they cannot book.
        if (request.Actif && !activite.Actif
            && !(await db.Formules.AnyAsync(f => f.ActiviteId == id && f.Actif, ct) && await db.Creneaux.AnyAsync(c => c.ActiviteId == id && c.Actif, ct)))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.ActivityIncomplete,
                "Ajoutez au moins une formule en vente et un créneau avant de mettre l'activité en ligne.");
        }

        var now = time.GetUtcNow();
        var morePlaces = request.Actif && request.Capacite > activite.Capacite;
        var ancienneCapacite = activite.Capacite;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        activite.Nom = nom;
        activite.Description = Clean(request.Description);
        activite.Capacite = request.Capacite;
        activite.DureeMinutes = request.DureeMinutes;
        activite.Actif = request.Actif;
        await db.SaveChangesAsync(ct);
        await ComingSeances.FollowActiviteAsync(db, activite, ancienneCapacite, now, ct);
        // The new places go to the waiting clients first.
        var offers = morePlaces
            ? await WaitingList.OfferAsync(db, options.Value.AppUrl,
                await db.Seances.Where(s => s.ActiviteId == id && s.Debut > now && s.Statut == StatutSeance.Planifiee)
                    .Select(s => s.Id).ToListAsync(ct),
                now, ct)
            : [];
        await transaction.CommitAsync(ct);
        foreach (var email in offers)
        {
            emails.Enqueue(email);
        }

        // A reactivated activity gets its sessions back at once.
        await generator.GenerateAsync(ct);
        return TypedResults.NoContent();
    }

    private static async Task<IResult> PreviewStop(long id, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        if (!await db.Activites.AnyAsync(a => a.Id == id, ct))
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Activité introuvable.");
        }
        return TypedResults.Ok(await ComingSeances.PreviewStopAsync(db.Seances.Where(s => s.ActiviteId == id), db, time.GetUtcNow(), ct));
    }

    // Same rule as UpdateCreneau: stopping the last slot takes the whole activity offline.
    private static async Task<IResult> PreviewCreneauStop(long id, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var creneau = await db.Creneaux.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (creneau is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Créneau introuvable.");
        }
        var lastOfOnline = await db.Activites.AnyAsync(a => a.Id == creneau.ActiviteId && a.Actif, ct)
            && !await db.Creneaux.AnyAsync(c => c.Id != id && c.ActiviteId == creneau.ActiviteId && c.Actif, ct);
        var seances = lastOfOnline
            ? db.Seances.Where(s => s.ActiviteId == creneau.ActiviteId)
            : db.Seances.Where(s => s.CreneauId == id);
        var preview = await ComingSeances.PreviewStopAsync(seances, db, time.GetUtcNow(), ct);
        return TypedResults.Ok(preview with { ActiviteHorsLigne = lastOfOnline });
    }

    private static async Task<IResult> AddCreneau(
        long id,
        CreneauRequest request,
        AppDbContext db,
        SeanceGenerator generator,
        CancellationToken ct)
    {
        if (!await db.Activites.AnyAsync(a => a.Id == id, ct))
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Activité introuvable.");
        }
        if (DeadlineAfterStart(request.JoursAvantLimite, request.HeureLimite, request.HeureDebut))
        {
            return DeadlineInvalid();
        }
        var heure = new TimeOnly(request.HeureDebut.Hour, request.HeureDebut.Minute);
        if (await db.Creneaux.AnyAsync(c => c.ActiviteId == id && c.JourSemaine == request.JourSemaine && c.HeureDebut == heure && c.Actif, ct))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SlotTaken, "Ce créneau existe déjà pour cette activité.");
        }

        var creneau = new Creneau
        {
            ActiviteId = id,
            JourSemaine = request.JourSemaine,
            HeureDebut = heure,
            JoursAvantLimite = request.JoursAvantLimite,
            HeureLimite = new TimeOnly(request.HeureLimite.Hour, request.HeureLimite.Minute),
        };
        db.Creneaux.Add(creneau);
        await db.SaveChangesAsync(ct);
        // The new slot shows in the planning at once, not at the generator's next run.
        await generator.GenerateAsync(ct);
        return TypedResults.Created((string?)null, new Created(creneau.Id));
    }

    private static async Task<IResult> UpdateCreneau(
        long id,
        CreneauUpdate request,
        AppDbContext db,
        SeanceGenerator generator,
        TimeProvider time,
        CancellationToken ct)
    {
        var creneau = await db.Creneaux.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (creneau is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Créneau introuvable.");
        }
        if (DeadlineAfterStart(request.JoursAvantLimite, request.HeureLimite, creneau.HeureDebut))
        {
            return DeadlineInvalid();
        }
        if (request.Actif && !creneau.Actif && await db.Creneaux.AnyAsync(c => c.Id != id && c.ActiviteId == creneau.ActiviteId
                && c.JourSemaine == creneau.JourSemaine && c.HeureDebut == creneau.HeureDebut && c.Actif, ct))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.SlotTaken, "Ce créneau existe déjà pour cette activité.");
        }

        var now = time.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        creneau.JoursAvantLimite = request.JoursAvantLimite;
        creneau.HeureLimite = new TimeOnly(request.HeureLimite.Hour, request.HeureLimite.Minute);
        creneau.Actif = request.Actif;
        await db.SaveChangesAsync(ct);
        await ComingSeances.FollowCreneauAsync(db, creneau, now, ct);
        // Online without a slot, clients would see an activity they cannot book. Resuming a slot leaves the activity
        // offline: the admin puts it back online.
        if (!creneau.Actif && !await db.Creneaux.AnyAsync(c => c.ActiviteId == creneau.ActiviteId && c.Actif, ct))
        {
            var activite = await db.Activites.SingleAsync(a => a.Id == creneau.ActiviteId, ct);
            if (activite.Actif)
            {
                activite.Actif = false;
                await db.SaveChangesAsync(ct);
                await ComingSeances.FollowActiviteAsync(db, activite, activite.Capacite, now, ct);
            }
        }
        await transaction.CommitAsync(ct);

        await generator.GenerateAsync(ct);
        return TypedResults.NoContent();
    }

    private static CreneauResponse ToResponse(Creneau c) =>
        new(c.Id, c.JourSemaine, c.HeureDebut, c.JoursAvantLimite, c.HeureLimite, c.Actif);

    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();

    // On the day of the session, the deadline must come before the start.
    private static bool DeadlineAfterStart(short joursAvant, TimeOnly heureLimite, TimeOnly heureDebut) =>
        joursAvant == 0 && heureLimite > heureDebut;

    private static IResult DeadlineInvalid() =>
        ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
            "La limite d'annulation doit précéder le début de la séance.");

    private static IResult NameTaken(string nom) =>
        ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.NameTaken, $"Une activité s'appelle déjà « {nom} ».");
}
