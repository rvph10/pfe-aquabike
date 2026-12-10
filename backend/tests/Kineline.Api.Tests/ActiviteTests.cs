using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Activites;
using Kineline.Api.Features.Auth;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class ActiviteTests(ApiFactory factory)
{
    private DateOnly Today => Brussels.Today(factory.Clock);

    private async Task<HttpClient> NewEmployeeAsync(RoleEmploye role)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(new Utilisateur
            {
                UserName = email,
                Email = email,
                EmailConfirmed = true,
                CreeLe = factory.Clock.GetUtcNow(),
                Employe = new Employe { Role = role },
            });
        }
        var http = factory.CreateClient();
        await http.PostAsJsonAsync("/auth/code", new { email });
        var code = await factory.Emails.NextCodeAsync(email);
        var session = (await (await http.PostAsJsonAsync("/auth/verify", new { email, code }))
            .Content.ReadFromJsonAsync<SessionResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return http;
    }

    private static object Activite(string nom, short capacite = 16, short duree = 45, bool actif = true) =>
        new { nom, description = "Cours test", capacite, dureeMinutes = duree, actif };

    // A slot on tomorrow's weekday at 10:00, cancellable until 20:00 the day before.
    private object Creneau(string heure = "10:00:00") => new
    {
        jourSemaine = (short)Today.AddDays(1).DayOfWeek switch { 0 => 7, var d => d },
        heureDebut = heure,
        joursAvantLimite = 1,
        heureLimite = "20:00:00",
    };

    // An activity online with one formula and the slot `creneau`, as the admin screens build it.
    private async Task<(long ActiviteId, long CreneauId)> CreateOnlineAsync(HttpClient admin, string nom, short capacite = 16, string heure = "10:00:00")
    {
        var activiteId = await CreateAsync(admin, "/activites", Activite(nom, capacite));
        await CreateAsync(admin, "/formules",
            new { activiteId, nom = "10 séances", nbSeances = 10, validiteSemaines = 12, prix = 100, estEssai = false });
        var creneauId = await CreateAsync(admin, $"/activites/{activiteId}/creneaux", Creneau(heure));
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/activites/{activiteId}", Activite(nom, capacite))).StatusCode);
        return (activiteId, creneauId);
    }

    private static async Task<long> CreateAsync(HttpClient http, string uri, object body)
    {
        var response = await http.PostAsJsonAsync(uri, body);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<Created>())!.Id;
    }

    private async Task<List<Seance>> ComingSeancesAsync(long creneauId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.Seances.Where(s => s.CreneauId == creneauId).OrderBy(s => s.Debut).ToListAsync();
    }

    // Books a new client on the session, as the front desk would.
    private async Task BookAsync(Seance seance)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = new Utilisateur
        {
            UserName = $"{Guid.NewGuid():N}@example.com",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1950, 1, 1), Adresse = "Tubize", DateInscription = Today },
        };
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        var abonnement = new Abonnement
        {
            ClientId = user.Id,
            Formule = new Formule { ActiviteId = seance.ActiviteId, Nom = "Test", NbSeances = 10, ValiditeSemaines = 10, Prix = 100, ValableDes = Today },
            AcheteLe = factory.Clock.GetUtcNow(),
            NbSeances = 10,
            PrixPaye = 100,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        db.Reservations.Add(new Reservation
        {
            ClientId = user.Id,
            SeanceId = seance.Id,
            AbonnementId = abonnement.Id,
            Statut = StatutReservation.Confirmee,
            ReserveeLe = factory.Clock.GetUtcNow(),
        });
        await db.SaveChangesAsync();
    }

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task New_slot_is_listed_and_its_sessions_planned_at_once()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var nom = $"Aquazen {Guid.NewGuid():N}";
        var (activiteId, _) = await CreateOnlineAsync(admin, nom, capacite: 12, heure: "09:00:00");
        var creneauId = await CreateAsync(admin, $"/activites/{activiteId}/creneaux", Creneau());

        var activite = (await admin.GetFromJsonAsync<ActiviteResponse[]>("/activites"))!.Single(a => a.Id == activiteId);
        Assert.Equal(nom, activite.Nom);
        Assert.Equal(new TimeOnly(10, 0), activite.Creneaux.Single(c => c.Id == creneauId).HeureDebut);

        var seances = await ComingSeancesAsync(creneauId);
        Assert.NotEmpty(seances);
        Assert.All(seances, s => Assert.Equal(12, s.Capacite));
        Assert.All(seances, s => Assert.Equal(Today.AddDays(1).DayOfWeek, Brussels.DateOf(s.Debut).DayOfWeek));
    }

    [Fact]
    public async Task Same_name_slot_or_late_deadline_is_refused()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var nom = $"Aquazen {Guid.NewGuid():N}";
        var activiteId = await CreateAsync(admin, "/activites", Activite(nom));
        await CreateAsync(admin, $"/activites/{activiteId}/creneaux", Creneau());

        var sameName = await admin.PostAsJsonAsync("/activites", Activite(nom));
        Assert.Equal(HttpStatusCode.Conflict, sameName.StatusCode);
        Assert.Equal(ErrorCodes.NameTaken, await Code(sameName));

        var sameSlot = await admin.PostAsJsonAsync($"/activites/{activiteId}/creneaux", Creneau());
        Assert.Equal(HttpStatusCode.Conflict, sameSlot.StatusCode);
        Assert.Equal(ErrorCodes.SlotTaken, await Code(sameSlot));

        var late = await admin.PostAsJsonAsync($"/activites/{activiteId}/creneaux",
            new { jourSemaine = 1, heureDebut = "10:00:00", joursAvantLimite = 0, heureLimite = "12:00:00" });
        Assert.Equal(HttpStatusCode.BadRequest, late.StatusCode);
    }

    [Fact]
    public async Task Changes_reach_the_planned_sessions_but_never_below_the_booked_clients()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var nom = $"Aquazen {Guid.NewGuid():N}";
        var (activiteId, creneauId) = await CreateOnlineAsync(admin, nom);
        var booked = (await ComingSeancesAsync(creneauId))[0];
        await BookAsync(booked);
        await BookAsync(booked);

        var update = await admin.PutAsJsonAsync($"/activites/{activiteId}", Activite(nom, capacite: 1, duree: 60));
        Assert.Equal(HttpStatusCode.NoContent, update.StatusCode);
        var deadline = await admin.PutAsJsonAsync($"/creneaux/{creneauId}", new { joursAvantLimite = 0, heureLimite = "08:00:00", actif = true });
        Assert.Equal(HttpStatusCode.NoContent, deadline.StatusCode);

        var seances = await ComingSeancesAsync(creneauId);
        Assert.Equal(2, seances.Single(s => s.Id == booked.Id).Capacite);
        Assert.All(seances.Where(s => s.Id != booked.Id), s => Assert.Equal(1, s.Capacite));
        Assert.All(seances, s => Assert.Equal(TimeSpan.FromMinutes(60), s.Fin - s.Debut));
        Assert.All(seances, s =>
        {
            var limite = TimeZoneInfo.ConvertTime(s.LimiteAnnulation, Brussels.Zone);
            Assert.Equal(Brussels.DateOf(s.Debut), DateOnly.FromDateTime(limite.DateTime));
            Assert.Equal(new TimeOnly(8, 0), TimeOnly.FromDateTime(limite.DateTime));
        });
    }

    [Fact]
    public async Task New_deadline_the_day_before_reaches_the_planned_sessions()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, creneauId) = await CreateOnlineAsync(admin, $"Aquazen {Guid.NewGuid():N}");

        var update = await admin.PutAsJsonAsync($"/creneaux/{creneauId}", new { joursAvantLimite = 1, heureLimite = "18:00:00", actif = true });
        Assert.Equal(HttpStatusCode.NoContent, update.StatusCode);

        var seances = await ComingSeancesAsync(creneauId);
        Assert.NotEmpty(seances);
        Assert.All(seances, s =>
        {
            var limite = TimeZoneInfo.ConvertTime(s.LimiteAnnulation, Brussels.Zone);
            Assert.Equal(Brussels.DateOf(s.Debut).AddDays(-1), DateOnly.FromDateTime(limite.DateTime));
            Assert.Equal(new TimeOnly(18, 0), TimeOnly.FromDateTime(limite.DateTime));
        });
    }

    [Fact]
    public async Task Stopped_slot_keeps_only_its_booked_sessions_and_comes_back_when_reactivated()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (activiteId, creneauId) = await CreateOnlineAsync(admin, $"Aquazen {Guid.NewGuid():N}");
        await CreateAsync(admin, $"/activites/{activiteId}/creneaux", Creneau("11:00:00"));
        var planned = await ComingSeancesAsync(creneauId);
        await BookAsync(planned[0]);

        await admin.PutAsJsonAsync($"/creneaux/{creneauId}", new { joursAvantLimite = 1, heureLimite = "20:00:00", actif = false });
        var kept = Assert.Single(await ComingSeancesAsync(creneauId));
        Assert.Equal(planned[0].Id, kept.Id);
        Assert.Equal(StatutSeance.Planifiee, kept.Statut);

        await admin.PutAsJsonAsync($"/creneaux/{creneauId}", new { joursAvantLimite = 1, heureLimite = "20:00:00", actif = true });
        Assert.Equal(planned.Count, (await ComingSeancesAsync(creneauId)).Count);
    }

    [Fact]
    public async Task Stopping_the_last_slot_takes_the_activity_offline()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (activiteId, creneauId) = await CreateOnlineAsync(admin, $"Aquazen {Guid.NewGuid():N}");
        var planned = await ComingSeancesAsync(creneauId);
        await BookAsync(planned[0]);

        var stop = await admin.PutAsJsonAsync($"/creneaux/{creneauId}", new { joursAvantLimite = 1, heureLimite = "20:00:00", actif = false });
        Assert.Equal(HttpStatusCode.NoContent, stop.StatusCode);

        Assert.False((await admin.GetFromJsonAsync<ActiviteResponse[]>("/activites"))!.Single(a => a.Id == activiteId).Actif);
        var kept = Assert.Single(await ComingSeancesAsync(creneauId));
        Assert.Equal(planned[0].Id, kept.Id);
        Assert.Equal(StatutSeance.Planifiee, kept.Statut);

        await admin.PutAsJsonAsync($"/creneaux/{creneauId}", new { joursAvantLimite = 1, heureLimite = "20:00:00", actif = true });
        Assert.False((await admin.GetFromJsonAsync<ActiviteResponse[]>("/activites"))!.Single(a => a.Id == activiteId).Actif);
    }

    [Fact]
    public async Task Stopped_activity_leaves_the_planning()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var nom = $"Aquazen {Guid.NewGuid():N}";
        var (activiteId, creneauId) = await CreateOnlineAsync(admin, nom);
        Assert.NotEmpty(await ComingSeancesAsync(creneauId));

        await admin.PutAsJsonAsync($"/activites/{activiteId}", Activite(nom, actif: false));

        Assert.Empty(await ComingSeancesAsync(creneauId));
        Assert.False((await admin.GetFromJsonAsync<ActiviteResponse[]>("/activites"))!.Single(a => a.Id == activiteId).Actif);
    }

    [Fact]
    public async Task Stop_preview_counts_the_sessions_that_leave_and_lists_the_booked_ones()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (activiteId, creneauId) = await CreateOnlineAsync(admin, $"Aquazen {Guid.NewGuid():N}");
        var otherId = await CreateAsync(admin, $"/activites/{activiteId}/creneaux", Creneau("11:00:00"));
        var planned = await ComingSeancesAsync(creneauId);
        var other = await ComingSeancesAsync(otherId);
        await BookAsync(planned[0]);

        var slot = (await admin.GetFromJsonAsync<StopPreview>($"/creneaux/{creneauId}/arret"))!;
        Assert.Equal(planned.Count - 1, slot.SeancesRetirees);
        var booked = Assert.Single(slot.SeancesGardees);
        Assert.Equal((planned[0].Id, 1), (booked.Id, booked.Inscrits));
        Assert.False(slot.ActiviteHorsLigne);

        var activity = (await admin.GetFromJsonAsync<StopPreview>($"/activites/{activiteId}/arret"))!;
        Assert.Equal(planned.Count - 1 + other.Count, activity.SeancesRetirees);
        Assert.Equal(planned[0].Id, Assert.Single(activity.SeancesGardees).Id);

        // Only a preview: nothing left the planning.
        Assert.Equal(planned.Count, (await ComingSeancesAsync(creneauId)).Count);
    }

    [Fact]
    public async Task Stop_preview_of_the_last_slot_covers_the_whole_activity()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (activiteId, creneauId) = await CreateOnlineAsync(admin, $"Aquazen {Guid.NewGuid():N}");
        var planned = await ComingSeancesAsync(creneauId);

        var preview = (await admin.GetFromJsonAsync<StopPreview>($"/creneaux/{creneauId}/arret"))!;

        Assert.True(preview.ActiviteHorsLigne);
        Assert.Equal(planned.Count, preview.SeancesRetirees);
        Assert.Empty(preview.SeancesGardees);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync("/activites/0/arret")).StatusCode);
    }

    [Fact]
    public async Task Activity_goes_online_only_with_a_formula_and_a_slot()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var nom = $"Aquazen {Guid.NewGuid():N}";
        var activiteId = await CreateAsync(admin, "/activites", Activite(nom));
        var creneauId = await CreateAsync(admin, $"/activites/{activiteId}/creneaux", Creneau());
        Assert.Empty(await ComingSeancesAsync(creneauId));

        var early = await admin.PutAsJsonAsync($"/activites/{activiteId}", Activite(nom));
        Assert.Equal(HttpStatusCode.Conflict, early.StatusCode);
        Assert.Equal(ErrorCodes.ActivityIncomplete, await Code(early));

        await CreateAsync(admin, "/formules",
            new { activiteId, nom = "10 séances", nbSeances = 10, validiteSemaines = 12, prix = 100, estEssai = false });
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/activites/{activiteId}", Activite(nom))).StatusCode);
        var online = (await admin.GetFromJsonAsync<ActiviteResponse[]>("/activites"))!.Single(a => a.Id == activiteId);
        Assert.True(online.Actif);
        Assert.Equal(1, online.FormulesEnVente);
        Assert.NotEmpty(await ComingSeancesAsync(online.Creneaux[0].Id));
    }

    [Fact]
    public async Task Only_admins_manage_activities()
    {
        var frontDesk = await NewEmployeeAsync(RoleEmploye.Accueil);

        Assert.Equal(HttpStatusCode.Forbidden, (await frontDesk.GetAsync("/activites")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await frontDesk.PostAsJsonAsync("/activites", Activite("Interdit"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await frontDesk.PutAsJsonAsync("/creneaux/1", new { joursAvantLimite = 1, heureLimite = "20:00:00", actif = false })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await frontDesk.GetAsync("/activites/1/arret")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await frontDesk.GetAsync("/creneaux/1/arret")).StatusCode);
    }
}
