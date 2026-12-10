using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Fermetures;
using Kineline.Api.Features.Reservations;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

// Closures are set far ahead: the generator and the other tests only use the coming weeks.
[Collection(nameof(ApiCollection))]
public class FermetureTests(ApiFactory factory)
{
    private async Task<HttpClient> SignInAsync(string email)
    {
        var http = factory.CreateClient();
        await http.PostAsJsonAsync("/auth/code", new { email });
        var code = await factory.Emails.NextCodeAsync(email);
        var session = (await (await http.PostAsJsonAsync("/auth/verify", new { email, code }))
            .Content.ReadFromJsonAsync<SessionResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return http;
    }

    private async Task<HttpClient> NewEmployeeAsync(RoleEmploye role)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>();
            await users.CreateAsync(new Utilisateur
            {
                UserName = email,
                Email = email,
                EmailConfirmed = true,
                CreeLe = factory.Clock.GetUtcNow(),
                Employe = new Employe { Role = role },
            });
        }
        return await SignInAsync(email);
    }

    // A session at 10:00 Brussels time on the day; booked by a new client with an email when `booked`.
    private async Task<(Seance Seance, string? Email)> NewSeanceAsync(DateOnly day, bool booked = false)
    {
        var debut = Brussels.StartOf(day).AddHours(10);
        var seance = new Seance
        {
            Activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16 },
            Debut = debut,
            Fin = debut.AddMinutes(45),
            Capacite = 16,
            LimiteAnnulation = debut.AddHours(-6),
            Statut = StatutSeance.Planifiee,
        };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Seances.Add(seance);
        await db.SaveChangesAsync();
        if (!booked)
        {
            return (seance, null);
        }

        var email = $"{Guid.NewGuid():N}@example.com";
        var users = scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>();
        var today = Brussels.Today(factory.Clock);
        var client = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Prenom = "Lucas",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1994, 3, 12), Adresse = "Rue de la Station 12, 1480 Tubize", DateInscription = today },
        };
        await users.CreateAsync(client);
        var abonnement = new Abonnement
        {
            ClientId = client.Id,
            Formule = new Formule { ActiviteId = seance.ActiviteId, Nom = "40 séances", NbSeances = 40, ValiditeSemaines = 52, Prix = 400, ValableDes = today },
            AcheteLe = factory.Clock.GetUtcNow(),
            DateDebut = today,
            DateFin = today.AddDays(7 * 104),
            NbSeances = 40,
            PrixPaye = 400,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        db.Reservations.Add(new Reservation
        {
            ClientId = client.Id,
            SeanceId = seance.Id,
            AbonnementId = abonnement.Id,
            Statut = StatutReservation.Confirmee,
            ReserveeLe = factory.Clock.GetUtcNow(),
        });
        await db.SaveChangesAsync();
        return (seance, email);
    }

    private async Task<StatutSeance> StatutOfAsync(long seanceId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.Seances.Where(s => s.Id == seanceId).Select(s => s.Statut).SingleAsync();
    }

    private DateOnly InDays(int days) => Brussels.Today(factory.Clock).AddDays(days);

    private static Task<HttpResponseMessage> Close(HttpClient http, DateOnly debut, DateOnly fin, string? motif = "Travaux") =>
        http.PostAsJsonAsync("/fermetures", new { dateDebut = debut, dateFin = fin, motif });

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task Closure_cancels_the_sessions_of_the_period_and_emails_the_booked_clients()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (before, _) = await NewSeanceAsync(InDays(299));
        var (first, email) = await NewSeanceAsync(InDays(300), booked: true);
        var (last, _) = await NewSeanceAsync(InDays(302));
        var (after, _) = await NewSeanceAsync(InDays(303));

        var response = await Close(admin, InDays(300), InDays(302), "Vidange du bassin");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var created = (await response.Content.ReadFromJsonAsync<NouvelleFermetureResponse>())!;
        Assert.Equal(2, created.SeancesAnnulees);
        Assert.Equal(1, created.InscritsPrevenus);

        Assert.Equal(StatutSeance.Planifiee, await StatutOfAsync(before.Id));
        Assert.Equal(StatutSeance.Annulee, await StatutOfAsync(first.Id));
        Assert.Equal(StatutSeance.Annulee, await StatutOfAsync(last.Id));
        Assert.Equal(StatutSeance.Planifiee, await StatutOfAsync(after.Id));

        var message = await factory.Emails.NextAsync(email!);
        Assert.Contains("Fermeture du centre : Vidange du bassin", message.TextBody);

        var coming = (await admin.GetFromJsonAsync<FermetureResponse[]>("/fermetures"))!;
        Assert.Contains(coming, f => f.Id == created.Ids[0] && f.DateDebut == InDays(300) && f.Motif == "Vidange du bassin");
    }

    [Fact]
    public async Task Closure_of_one_activity_leaves_the_others_planned()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (closed, email) = await NewSeanceAsync(InDays(330), booked: true);
        var (other, _) = await NewSeanceAsync(InDays(330));

        var response = await admin.PostAsJsonAsync("/fermetures",
            new { dateDebut = InDays(330), dateFin = InDays(330), motif = "Coach absent", activiteIds = new[] { closed.ActiviteId } });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var created = (await response.Content.ReadFromJsonAsync<NouvelleFermetureResponse>())!;
        Assert.Equal(1, created.SeancesAnnulees);
        Assert.Equal(StatutSeance.Annulee, await StatutOfAsync(closed.Id));
        Assert.Equal(StatutSeance.Planifiee, await StatutOfAsync(other.Id));
        await factory.Emails.NextAsync(email!);
        var coming = (await admin.GetFromJsonAsync<FermetureResponse[]>("/fermetures"))!;
        Assert.Contains(coming, f => f.Id == created.Ids[0] && f.ActiviteId == closed.ActiviteId && f.Activite == closed.Activite.Nom);

        await Close(admin, InDays(330), InDays(330), "Vidange");
        Assert.Equal(StatutSeance.Annulee, await StatutOfAsync(other.Id));
        Assert.Equal(HttpStatusCode.OK, (await admin.DeleteAsync($"/fermetures/{created.Ids[0]}")).StatusCode);
        Assert.Equal(StatutSeance.Annulee, await StatutOfAsync(closed.Id));
    }

    [Fact]
    public async Task Secretary_closes_several_activities_at_once()
    {
        var secretary = await NewEmployeeAsync(RoleEmploye.Secretaire);
        var (first, _) = await NewSeanceAsync(InDays(332));
        var (second, _) = await NewSeanceAsync(InDays(332));
        var (other, _) = await NewSeanceAsync(InDays(332));
        var (card, _) = await NewCardAsync(second.ActiviteId, InDays(400));
        var choices = (await secretary.GetFromJsonAsync<ActiviteFermable[]>("/fermetures/activites"))!;
        Assert.Contains(choices, a => a.Id == first.ActiviteId && a.Nom == first.Activite.Nom);

        var response = await secretary.PostAsJsonAsync("/fermetures", new
        {
            dateDebut = InDays(332),
            dateFin = InDays(333),
            motif = "Coach absent",
            activiteIds = new[] { first.ActiviteId, second.ActiviteId, first.ActiviteId },
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var created = (await response.Content.ReadFromJsonAsync<NouvelleFermetureResponse>())!;
        Assert.Equal(2, created.Ids.Length);
        Assert.Equal(2, created.SeancesAnnulees);
        Assert.Equal(StatutSeance.Annulee, await StatutOfAsync(first.Id));
        Assert.Equal(StatutSeance.Annulee, await StatutOfAsync(second.Id));
        Assert.Equal(StatutSeance.Planifiee, await StatutOfAsync(other.Id));
        Assert.Equal(InDays(402), await DateFinOfAsync(card));
    }

    [Fact]
    public async Task Closure_without_any_activity_is_refused()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);

        var response = await admin.PostAsJsonAsync("/fermetures",
            new { dateDebut = InDays(334), dateFin = InDays(334), motif = "Travaux", activiteIds = Array.Empty<long>() });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
    }

    [Fact]
    public async Task Former_activity_field_does_not_close_the_whole_centre()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (seance, _) = await NewSeanceAsync(InDays(335));

        var response = await admin.PostAsJsonAsync("/fermetures",
            new { dateDebut = InDays(335), dateFin = InDays(335), motif = "Travaux", activiteId = seance.ActiviteId });

        // 400 in production; the development environment of the tests throws on an unreadable body.
        Assert.False(response.IsSuccessStatusCode);
        Assert.Equal(StatutSeance.Planifiee, await StatutOfAsync(seance.Id));
    }

    [Fact]
    public async Task Closure_of_an_unknown_activity_is_refused()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);

        var response = await admin.PostAsJsonAsync("/fermetures",
            new { dateDebut = InDays(331), dateFin = InDays(331), motif = "Travaux", activiteIds = new[] { 999999999 } });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
    }

    // A new client's 5-week card for the activity, started a week ago unless `dateFin` is null.
    private async Task<(long Id, string Email)> NewCardAsync(long activiteId, DateOnly? dateFin)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var today = Brussels.Today(factory.Clock);
        var email = $"{Guid.NewGuid():N}@example.com";
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1980, 1, 1), Adresse = "Tubize", DateInscription = today },
        };
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        var card = new Abonnement
        {
            ClientId = user.Id,
            Formule = new Formule { ActiviteId = activiteId, Nom = "10 séances", NbSeances = 10, ValiditeSemaines = 5, Prix = 105, ValableDes = today },
            AcheteLe = factory.Clock.GetUtcNow(),
            DateDebut = dateFin is null ? null : today.AddDays(-7),
            DateFin = dateFin,
            NbSeances = 10,
            PrixPaye = 105,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(card);
        await db.SaveChangesAsync();
        return (card.Id, email);
    }

    private async Task<DateOnly?> DateFinOfAsync(long cardId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.Abonnements.Where(a => a.Id == cardId).Select(a => a.DateFin).SingleAsync();
    }

    private static Task<HttpResponseMessage> CloseActivity(HttpClient http, DateOnly debut, DateOnly fin, long activiteId) =>
        http.PostAsJsonAsync("/fermetures", new { dateDebut = debut, dateFin = fin, motif = "Coach absent", activiteIds = new[] { activiteId } });

    [Fact]
    public async Task Closure_gives_the_running_cards_the_days_they_lose()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (seance, _) = await NewSeanceAsync(InDays(340));
        var (other, _) = await NewSeanceAsync(InDays(340));
        var (covering, _) = await NewCardAsync(seance.ActiviteId, InDays(400));
        var (endingDuring, _) = await NewCardAsync(seance.ActiviteId, InDays(341));
        var (notStarted, _) = await NewCardAsync(seance.ActiviteId, null);
        var (otherActivity, _) = await NewCardAsync(other.ActiviteId, InDays(400));

        Assert.Equal(HttpStatusCode.OK, (await CloseActivity(admin, InDays(340), InDays(343), seance.ActiviteId)).StatusCode);

        Assert.Equal(InDays(404), await DateFinOfAsync(covering));
        // 2 of its days were closed: it gets them back after the closure.
        Assert.Equal(InDays(345), await DateFinOfAsync(endingDuring));
        Assert.Null(await DateFinOfAsync(notStarted));
        Assert.Equal(InDays(400), await DateFinOfAsync(otherActivity));

        // Days already closed are not given twice.
        Assert.Equal(HttpStatusCode.OK, (await Close(admin, InDays(342), InDays(344))).StatusCode);
        Assert.Equal(InDays(405), await DateFinOfAsync(covering));
    }

    [Fact]
    public async Task A_card_starting_counts_the_closures_of_its_period()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (seance, _) = await NewSeanceAsync(InDays(20));
        Assert.Equal(HttpStatusCode.OK, (await CloseActivity(admin, InDays(10), InDays(16), seance.ActiviteId)).StatusCode);
        var (_, email) = await NewCardAsync(seance.ActiviteId, null);
        var client = await SignInAsync(email);

        var credit = (await client.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!.Credit!;

        Assert.False(credit.Demarree);
        Assert.Equal(await OpenDays.AfterAsync(factory, InDays(0), 35, seance.ActiviteId), credit.DateFin);
        Assert.True(credit.DateFin >= InDays(35 + 7));
    }

    [Fact]
    public async Task Closure_needs_coming_dates_in_order_and_a_reason()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);

        foreach (var response in new[]
        {
            await Close(admin, InDays(-1), InDays(1)),
            await Close(admin, InDays(312), InDays(310)),
            await Close(admin, InDays(310), InDays(312), motif: null),
            await Close(admin, InDays(310), InDays(312), motif: new string('a', 121)),
        })
        {
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
        }
    }

    [Fact]
    public async Task Deleting_a_coming_closure_opens_its_sessions_again()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (free, _) = await NewSeanceAsync(InDays(310));
        var (booked, _) = await NewSeanceAsync(InDays(311), booked: true);
        var (shared, _) = await NewSeanceAsync(InDays(312));
        var closure = (await (await Close(admin, InDays(310), InDays(312))).Content.ReadFromJsonAsync<NouvelleFermetureResponse>())!;
        await Close(admin, InDays(312), InDays(313), "Vidange");

        var response = await admin.DeleteAsync($"/fermetures/{closure.Ids[0]}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(2, (await response.Content.ReadFromJsonAsync<SuppressionFermetureResponse>())!.SeancesRetablies);
        Assert.Equal(StatutSeance.Planifiee, await StatutOfAsync(free.Id));
        Assert.Equal(StatutSeance.Planifiee, await StatutOfAsync(booked.Id));
        Assert.Equal(StatutSeance.Annulee, await StatutOfAsync(shared.Id));
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(StatutReservation.Annulee, await db.Reservations.Where(r => r.SeanceId == booked.Id).Select(r => r.Statut).SingleAsync());
        Assert.DoesNotContain((await admin.GetFromJsonAsync<FermetureResponse[]>("/fermetures"))!, f => f.Id == closure.Ids[0]);
    }

    [Fact]
    public async Task A_closure_that_started_stays()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var today = (await (await Close(admin, InDays(0), InDays(0))).Content.ReadFromJsonAsync<NouvelleFermetureResponse>())!;

        var response = await admin.DeleteAsync($"/fermetures/{today.Ids[0]}");

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(ErrorCodes.ClosureStarted, await Code(response));
        Assert.Equal(HttpStatusCode.NotFound, (await admin.DeleteAsync("/fermetures/999999999")).StatusCode);
    }

    [Fact]
    public async Task Only_admins_manage_closures()
    {
        var frontDesk = await NewEmployeeAsync(RoleEmploye.Accueil);

        Assert.Equal(HttpStatusCode.Forbidden, (await Close(frontDesk, InDays(320), InDays(320))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await frontDesk.GetAsync("/fermetures")).StatusCode);
    }
}
