using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Achats;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.ListeAttente;
using Kineline.Api.Infrastructure.Email;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.Clients;

// `SansCompte`: no email, so the client cannot sign in and the front desk books for them.
public record ClientSummary(Guid Id, string Nom, string Prenom, DateOnly DateNaissance, bool SansCompte, bool Actif);

public record ClientPayment(decimal Montant, string Moyen, DateTimeOffset? PayeLe);

// An admin's extension of the pass: `Par` is the admin's name.
public record ClientExtension(int Semaines, string Motif, string Par, DateTimeOffset Le);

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
    ClientPayment? Paiement,
    ClientExtension[] Prolongations);

public record ClientBooking(
    long Id,
    long SeanceId,
    string Activite,
    DateTimeOffset Debut,
    DateTimeOffset LimiteAnnulation,
    bool SeanceAnnulee);

// `Venues`: sessions attended over the last `Semaines` weeks, cancelled sessions left out. A booking without
// attendance taken counts as a visit. `DerniereVenue`: the last one, however old.
public record ClientFrequentation(int Semaines, int Venues, DateTimeOffset? DerniereVenue);

public record ClientDetail(
    Guid Id,
    string Nom,
    string Prenom,
    string? Email,
    string? Telephone,
    DateOnly DateNaissance,
    string Adresse,
    DateOnly DateInscription,
    bool Actif,
    ClientCard[] Abonnements,
    ClientBooking[] Reservations,
    ClientFrequentation Frequentation);

public record NewClientRequest(
    [Required, MaxLength(80)] string Nom,
    [Required, MaxLength(80)] string Prenom,
    [Required] DateOnly DateNaissance,
    [MaxLength(20)] string? Telephone,
    [Required, MaxLength(200)] string Adresse,
    [EmailAddress, MaxLength(256)] string? Email,
    bool Consentement);

// The email is the sign-in address: it can be added or corrected, not removed.
public record ClientUpdate(
    [Required, MaxLength(80)] string Nom,
    [Required, MaxLength(80)] string Prenom,
    [Required] DateOnly DateNaissance,
    [MaxLength(20)] string? Telephone,
    [Required, MaxLength(200)] string Adresse,
    [EmailAddress, MaxLength(256)] string? Email);

public record ClientActif(bool Actif);

public record ClientActifResponse(int ReservationsAnnulees);

public static class ClientEndpoints
{
    private const int SearchLimit = 20;
    private const int SemainesFrequentation = 4;

    public static void MapClientEndpoints(this IEndpointRouteBuilder app)
    {
        var clients = app.MapGroup("/clients").RequireAuthorization(Policies.Staff);
        clients.MapGet("/", Search);
        clients.MapGet("/{id:guid}", GetDetail);
        clients.MapPost("/", Create);
        clients.MapPut("/{id:guid}", Update);
        // UC19: the front desk student changes a record but does not deactivate it.
        clients.MapPut("/{id:guid}/actif", SetActif).RequireAuthorization(Policies.Secretariat);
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
            .Select(u => new ClientSummary(u.Id, u.Nom!, u.Prenom!, u.Client!.DateNaissance, u.Email == null, u.Client.Actif))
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
            // Same tie-break as AbonnementQueue: two passes sold in the same instant keep their selling order.
            .ThenBy(a => a.Id)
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
                Prolongations = db.Prolongations
                    .Where(p => p.AbonnementId == a.Id)
                    .OrderBy(p => p.AccordeeLe)
                    .Select(p => new ClientExtension(
                        p.Semaines,
                        p.Motif,
                        db.Users.Where(u => u.Id == p.AccordeePar).Select(u => u.Prenom + " " + u.Nom).First(),
                        p.AccordeeLe))
                    .ToList(),
            })
            .ToListAsync(ct);

        var bookings = await db.Reservations
            .Where(r => r.ClientId == id && r.Statut == StatutReservation.Confirmee && r.Seance.Fin > time.GetUtcNow())
            .OrderBy(r => r.Seance.Debut)
            .Select(r => new ClientBooking(
                r.Id, r.SeanceId, r.Seance.Activite.Nom, r.Seance.Debut, r.Seance.LimiteAnnulation, r.Seance.Statut == StatutSeance.Annulee))
            .ToListAsync(ct);

        var now = time.GetUtcNow();
        var from = Brussels.StartOf(Brussels.Today(time).AddDays(-7 * SemainesFrequentation));
        var attended = db.Reservations.Where(r => r.ClientId == id && r.Statut == StatutReservation.Confirmee
            && r.Presence != Presence.Absent && r.Seance.Statut == StatutSeance.Planifiee && r.Seance.Debut < now);
        var frequentation = new ClientFrequentation(
            SemainesFrequentation,
            await attended.CountAsync(r => r.Seance.Debut >= from, ct),
            await attended.MaxAsync(r => (DateTimeOffset?)r.Seance.Debut, ct));

        return TypedResults.Ok(new ClientDetail(
            user.Id,
            user.Nom!,
            user.Prenom!,
            user.Email,
            user.PhoneNumber,
            user.Client!.DateNaissance,
            user.Client.Adresse,
            user.Client.DateInscription,
            user.Client.Actif,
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
                a.Paiement is null ? null : new ClientPayment(a.Paiement.Montant, MoyenName(a.Paiement.Moyen), a.Paiement.PayeLe),
                [.. a.Prolongations]))],
            [.. bookings],
            frequentation));
    }

    private static async Task<IResult> Update(
        Guid id,
        ClientUpdate request,
        ClaimsPrincipal principal,
        IAuthorizationService authorization,
        UserManager<Utilisateur> users,
        AppDbContext db,
        TimeProvider time,
        CancellationToken ct)
    {
        var user = await db.Users.Include(u => u.Client).Include(u => u.Employe)
            .FirstOrDefaultAsync(u => u.Id == id && u.Client != null, ct);
        if (user is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Client introuvable.");
        }
        var today = Brussels.Today(time);
        if (request.DateNaissance >= today || request.DateNaissance < today.AddYears(-120))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Date de naissance invalide.");
        }
        if (request.DateNaissance > today.AddYears(-Client.AgeMinimum))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Le client doit avoir au moins 18 ans.");
        }
        var email = string.IsNullOrWhiteSpace(request.Email) ? null : LoginCodeService.Normalize(request.Email);
        if (email is null && user.Email is not null)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                "L'email sert à se connecter : il peut être corrigé, pas retiré.");
        }
        // The email is the sign-in identity: whoever changes it can sign in as that person.
        if (email != user.Email)
        {
            if (!(await authorization.AuthorizeAsync(principal, Policies.Secretariat)).Succeeded)
            {
                return ApiProblem.Create(StatusCodes.Status403Forbidden, ErrorCodes.Forbidden,
                    "Seuls la secrétaire et l'administrateur peuvent changer l'adresse email.");
            }
            if (user.Employe is not null && !principal.IsInRole(Roles.Admin))
            {
                return ApiProblem.Create(StatusCodes.Status403Forbidden, ErrorCodes.Forbidden,
                    "Ce client est aussi un employé : seul un administrateur peut changer son adresse email.");
            }
        }
        var normalizedEmail = users.NormalizeEmail(email);
        if (email is not null && await db.Users.AnyAsync(u => u.Id != id && u.NormalizedEmail == normalizedEmail, ct))
        {
            return ApiProblem.Create(StatusCodes.Status409Conflict, ErrorCodes.EmailTaken, "Cette adresse email est déjà utilisée.");
        }

        user.Nom = request.Nom.Trim();
        user.Prenom = request.Prenom.Trim();
        user.PhoneNumber = string.IsNullOrWhiteSpace(request.Telephone) ? null : request.Telephone.Trim();
        user.Client!.DateNaissance = request.DateNaissance;
        user.Client.Adresse = request.Adresse.Trim();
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
            throw new InvalidOperationException($"Client could not be updated: {string.Join(", ", result.Errors.Select(e => e.Code))}.");
        }
        return TypedResults.NoContent();
    }

    // A deactivated client can no longer sign in, book or buy. Their coming bookings are cancelled and they leave
    // the waiting lists: the freed places go to the waiting clients. Their passes and history stay. A client whose
    // bookings are cancelled is told, since they can no longer sign in to see it.
    private static async Task<IResult> SetActif(
        Guid id,
        ClientActif request,
        AppDbContext db,
        EmailQueue emails,
        IOptions<EmailOptions> options,
        TimeProvider time,
        CancellationToken ct)
    {
        var client = await db.Clients.FirstOrDefaultAsync(c => c.UtilisateurId == id, ct);
        if (client is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Client introuvable.");
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        // Same lock as a booking, so none slips in between.
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM client WHERE utilisateur_id = {id} FOR UPDATE", ct);
        client.Actif = request.Actif;
        await db.SaveChangesAsync(ct);
        if (request.Actif)
        {
            await transaction.CommitAsync(ct);
            return TypedResults.Ok(new ClientActifResponse(0));
        }

        var now = time.GetUtcNow();
        var coming = db.Reservations.Where(r => r.ClientId == id && r.Statut == StatutReservation.Confirmee && r.Seance.Debut > now);
        var booked = await coming
            .OrderBy(r => r.Seance.Debut)
            .Select(r => new { r.SeanceId, r.Seance.Activite.Nom, r.Seance.Debut })
            .ToListAsync(ct);
        var freed = booked.Select(r => r.SeanceId).ToList();
        var annulees = await coming.ExecuteUpdateAsync(s => s
            .SetProperty(r => r.Statut, StatutReservation.Annulee)
            .SetProperty(r => r.AnnuleeLe, now)
            .SetProperty(r => r.Presence, Presence.NonPointe)
            .SetProperty(r => r.PointeeLe, (DateTimeOffset?)null)
            .SetProperty(r => r.PointeePar, (Guid?)null), ct);
        var waiting = db.InscriptionsAttente.Where(i => i.ClientId == id
            && (i.Statut == StatutAttente.EnAttente || i.Statut == StatutAttente.Notifiee));
        freed.AddRange(await waiting.Where(i => i.Statut == StatutAttente.Notifiee).Select(i => i.SeanceId).ToListAsync(ct));
        await waiting.ExecuteUpdateAsync(s => s.SetProperty(i => i.Statut, StatutAttente.Retiree), ct);
        var offers = await WaitingList.OfferAsync(db, options.Value.AppUrl, freed, now, ct);
        await transaction.CommitAsync(ct);

        foreach (var email in offers)
        {
            emails.Enqueue(email);
        }
        if (booked.Count > 0)
        {
            var user = await db.Users.Where(u => u.Id == id).Select(u => new { u.Email, u.Prenom, u.PhoneNumber }).FirstAsync(ct);
            if (!string.IsNullOrEmpty(user.Email))
            {
                emails.Enqueue(ClientDisabledEmail.Create(user.Email, user.Prenom,
                    booked.Select(r => new CancelledSeance(r.Nom, r.Debut)).ToList()));
            }
            if (!string.IsNullOrEmpty(user.PhoneNumber))
            {
                emails.Enqueue(ClientDisabledSms.Create(user.PhoneNumber, booked.Count));
            }
        }
        return TypedResults.Ok(new ClientActifResponse(annulees));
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
        if (request.DateNaissance > today.AddYears(-Client.AgeMinimum))
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed, "Le client doit avoir au moins 18 ans.");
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
            new ClientSummary(user.Id, user.Nom, user.Prenom, request.DateNaissance, email is null, true));
    }

    internal static string MoyenName(MoyenPaiement moyen) => moyen switch
    {
        MoyenPaiement.EnLigne => "en_ligne",
        MoyenPaiement.Virement => "virement",
        MoyenPaiement.QrCode => "qr_code",
        MoyenPaiement.Especes => "especes",
        _ => throw new InvalidOperationException($"Unknown payment method {moyen}"),
    };
}
