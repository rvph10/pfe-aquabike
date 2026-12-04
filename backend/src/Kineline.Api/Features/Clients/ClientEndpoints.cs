using System.ComponentModel.DataAnnotations;
using System.Globalization;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Achats;
using Kineline.Api.Features.Auth;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Clients;

// `SansCompte`: no email, so the client cannot sign in and the front desk books for them.
public record ClientSummary(Guid Id, string Nom, string Prenom, DateOnly DateNaissance, bool SansCompte);

public record ClientPayment(decimal Montant, string Moyen, DateTimeOffset? PayeLe);

// Same statuses as /abonnements, plus "expire" for a pass that is over. `SeancesRestantes` is null for unlimited passes.
public record ClientCard(
    long Id,
    string Activite,
    string Formule,
    string Statut,
    short? NbSeances,
    int? SeancesRestantes,
    DateOnly? DateDebut,
    DateOnly? DateFin,
    ClientPayment? Paiement);

public record ClientBooking(long Id, long SeanceId, string Activite, DateTimeOffset Debut, bool SeanceAnnulee);

public record ClientDetail(
    Guid Id,
    string Nom,
    string Prenom,
    string? Email,
    string? Telephone,
    DateOnly DateNaissance,
    string Adresse,
    DateOnly DateInscription,
    ClientCard[] Abonnements,
    ClientBooking[] Reservations);

public record NewClientRequest(
    [Required, MaxLength(80)] string Nom,
    [Required, MaxLength(80)] string Prenom,
    [Required] DateOnly DateNaissance,
    [MaxLength(20)] string? Telephone,
    [Required, MaxLength(200)] string Adresse,
    [EmailAddress, MaxLength(256)] string? Email,
    bool Consentement);

public static class ClientEndpoints
{
    private const int SearchLimit = 20;

    public static void MapClientEndpoints(this IEndpointRouteBuilder app)
    {
        var clients = app.MapGroup("/clients").RequireAuthorization(Policies.Staff);
        clients.MapGet("/", Search);
        clients.MapGet("/{id:guid}", GetDetail);
        clients.MapPost("/", Create);
    }

    // By name ("lamb", "jeanine lambert", "helene" for "Hélène") or by birth date ("02/05/1951").
    private static async Task<IResult> Search(string? q, AppDbContext db, CancellationToken ct)
    {
        var query = q?.Trim() ?? "";
        if (query.Length < 2)
        {
            return TypedResults.Ok(Array.Empty<ClientSummary>());
        }

        var users = db.Users.Where(u => u.Client != null);
        if (DateOnly.TryParseExact(query, ["d/M/yyyy", "yyyy-MM-dd"], CultureInfo.InvariantCulture, DateTimeStyles.None, out var birth))
        {
            users = users.Where(u => u.Client!.DateNaissance == birth);
        }
        else
        {
            foreach (var term in query.Split(' ', StringSplitOptions.RemoveEmptyEntries))
            {
                var pattern = "%" + term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
                users = users.Where(u => EF.Functions.ILike(EF.Functions.Unaccent(u.Nom!), EF.Functions.Unaccent(pattern))
                    || EF.Functions.ILike(EF.Functions.Unaccent(u.Prenom!), EF.Functions.Unaccent(pattern)));
            }
        }

        var found = await users
            .OrderBy(u => u.Nom).ThenBy(u => u.Prenom)
            .Take(SearchLimit)
            .Select(u => new ClientSummary(u.Id, u.Nom!, u.Prenom!, u.Client!.DateNaissance, u.Email == null))
            .ToListAsync(ct);
        return TypedResults.Ok(found);
    }

    private static async Task<IResult> GetDetail(Guid id, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var user = await db.Users.Include(u => u.Client).FirstOrDefaultAsync(u => u.Id == id && u.Client != null, ct);
        if (user is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Client introuvable.");
        }

        var queued = await AbonnementQueue.QueuedIds(db, id, Brussels.Today(time)).ToListAsync(ct);
        var cards = await db.Abonnements
            .Where(a => a.ClientId == id
                && (a.Statut == StatutAbonnement.Actif
                    || a.Statut == StatutAbonnement.EnFile
                    || a.Statut == StatutAbonnement.EnAttentePaiement
                    || a.Statut == StatutAbonnement.Expire)
                && !db.Paiements.Any(p => p.AbonnementId == a.Id && p.Statut == StatutPaiement.Annule))
            .OrderBy(a => a.Statut == StatutAbonnement.Expire)
            .ThenBy(a => a.Statut != StatutAbonnement.Actif)
            .ThenBy(a => a.Formule.Activite.Nom)
            .ThenBy(a => a.AcheteLe)
            .Select(a => new
            {
                a.Id,
                Activite = a.Formule.Activite.Nom,
                Formule = a.Formule.Nom,
                a.Statut,
                a.NbSeances,
                Utilisees = db.Reservations.Count(r => r.AbonnementId == a.Id && r.Statut == StatutReservation.Confirmee
                    && r.Seance.Statut != StatutSeance.Annulee),
                a.DateDebut,
                a.DateFin,
                Paiement = db.Paiements
                    .Where(p => p.AbonnementId == a.Id && p.Statut == StatutPaiement.Valide)
                    .OrderByDescending(p => p.PayeLe)
                    .Select(p => new { p.Montant, p.Moyen, p.PayeLe })
                    .FirstOrDefault(),
            })
            .ToListAsync(ct);

        var bookings = await db.Reservations
            .Where(r => r.ClientId == id && r.Statut == StatutReservation.Confirmee && r.Seance.Fin > time.GetUtcNow())
            .OrderBy(r => r.Seance.Debut)
            .Select(r => new ClientBooking(r.Id, r.SeanceId, r.Seance.Activite.Nom, r.Seance.Debut, r.Seance.Statut == StatutSeance.Annulee))
            .ToListAsync(ct);

        return TypedResults.Ok(new ClientDetail(
            user.Id,
            user.Nom!,
            user.Prenom!,
            user.Email,
            user.PhoneNumber,
            user.Client!.DateNaissance,
            user.Client.Adresse,
            user.Client.DateInscription,
            [.. cards.Select(a => new ClientCard(
                a.Id,
                a.Activite,
                a.Formule,
                a.Statut switch
                {
                    StatutAbonnement.Actif when queued.Contains(a.Id) => "en_file",
                    StatutAbonnement.Actif => "actif",
                    StatutAbonnement.EnFile => "en_file",
                    StatutAbonnement.Expire => "expire",
                    _ => "en_attente_paiement",
                },
                a.NbSeances,
                a.NbSeances - a.Utilisees,
                a.DateDebut,
                a.DateFin,
                a.Paiement is null ? null : new ClientPayment(a.Paiement.Montant, MoyenName(a.Paiement.Moyen), a.Paiement.PayeLe)))],
            [.. bookings]));
    }

    // With an email, the client can later sign in with a code and finds this record.
    private static async Task<IResult> Create(
        NewClientRequest request,
        UserManager<Utilisateur> users,
        AppDbContext db,
        TimeProvider time,
        CancellationToken ct)
    {
        if (!request.Consentement)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                "Le client doit accepter la conservation de ses informations.");
        }
        var today = Brussels.Today(time);
        if (request.DateNaissance >= today || request.DateNaissance < today.AddYears(-120))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Date de naissance invalide.");
        }

        var email = string.IsNullOrWhiteSpace(request.Email) ? null : LoginCodeService.Normalize(request.Email);
        var normalizedEmail = users.NormalizeEmail(email);
        // Someone who signed in once but never filled in their profile already has an account: it is reused.
        var user = email is null ? null : await db.Users.Include(u => u.Client).Include(u => u.Employe)
            .FirstOrDefaultAsync(u => u.NormalizedEmail == normalizedEmail, ct);
        if (user is { Client: not null } or { Employe: not null })
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.EmailTaken,
                "Cette adresse email est déjà utilisée. Retrouvez le client avec la recherche.");
        }

        var created = user is null;
        user ??= new Utilisateur
        {
            // Identity needs a unique user name; clients without email never sign in with it.
            UserName = email ?? Guid.NewGuid().ToString("N"),
            Email = email,
            EmailConfirmed = email is not null,
            CreeLe = time.GetUtcNow(),
        };
        user.Nom = request.Nom.Trim();
        user.Prenom = request.Prenom.Trim();
        user.PhoneNumber = string.IsNullOrWhiteSpace(request.Telephone) ? null : request.Telephone.Trim();
        user.Client = new Client
        {
            DateInscription = today,
            DateNaissance = request.DateNaissance,
            Adresse = request.Adresse.Trim(),
        };

        if (created)
        {
            var result = await users.CreateAsync(user);
            // Another request created an account with this email in the meantime.
            if (result.Errors.Any(e => e.Code is "DuplicateEmail" or "DuplicateUserName"))
            {
                return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.EmailTaken,
                    "Cette adresse email est déjà utilisée. Retrouvez le client avec la recherche.");
            }
            if (!result.Succeeded)
            {
                // Codes only: Identity's descriptions contain the email.
                throw new InvalidOperationException($"Client could not be created: {string.Join(", ", result.Errors.Select(e => e.Code))}.");
            }
        }
        else
        {
            await db.SaveChangesAsync(ct);
        }

        return TypedResults.Created($"/clients/{user.Id}",
            new ClientSummary(user.Id, user.Nom, user.Prenom, request.DateNaissance, email is null));
    }

    private static string MoyenName(MoyenPaiement moyen) => moyen switch
    {
        MoyenPaiement.EnLigne => "en_ligne",
        MoyenPaiement.Virement => "virement",
        MoyenPaiement.QrCode => "qr_code",
        MoyenPaiement.Especes => "especes",
        _ => throw new InvalidOperationException($"Unknown payment method {moyen}"),
    };
}
