using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.ListeAttente;
using Kineline.Api.Features.Seances;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class SeanceCapacityTests(ApiFactory factory)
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
        return await SignInAsync(email);
    }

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

    // A coming session of an activity with 16 places, opened with `capacite` places.
    private async Task<Seance> NewSeanceAsync(short capacite)
    {
        var debut = factory.Clock.GetUtcNow().AddDays(340);
        var seance = new Seance
        {
            Activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16 },
            Debut = debut,
            Fin = debut.AddMinutes(45),
            Capacite = capacite,
            LimiteAnnulation = debut.AddHours(-6),
            Statut = StatutSeance.Planifiee,
        };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Seances.Add(seance);
        await db.SaveChangesAsync();
        return seance;
    }

    private async Task<(Guid Id, string Email)> NewClientAsync(string prenom)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Prenom = prenom,
            Nom = "Martin",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1950, 1, 1), Adresse = "Tubize", DateInscription = Today },
        };
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        return (user.Id, email);
    }

    // Books a new client on the session, `minutesAgo` minutes ago.
    private async Task<(long ReservationId, string Email)> BookAsync(Seance seance, string prenom, int minutesAgo)
    {
        var (clientId, email) = await NewClientAsync(prenom);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var abonnement = new Abonnement
        {
            ClientId = clientId,
            Formule = new Formule { ActiviteId = seance.ActiviteId, Nom = "Test", NbSeances = 10, ValiditeSemaines = 52, Prix = 100, ValableDes = Today },
            AcheteLe = factory.Clock.GetUtcNow(),
            NbSeances = 10,
            PrixPaye = 100,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        var reservation = new Reservation
        {
            ClientId = clientId,
            SeanceId = seance.Id,
            AbonnementId = abonnement.Id,
            Statut = StatutReservation.Confirmee,
            ReserveeLe = factory.Clock.GetUtcNow().AddMinutes(-minutesAgo),
        };
        db.Reservations.Add(reservation);
        await db.SaveChangesAsync();
        return (reservation.Id, email);
    }

    private async Task<long> QueueAsync(Seance seance, StatutAttente statut)
    {
        var (clientId, _) = await NewClientAsync("Paul");
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var inscription = new InscriptionAttente
        {
            ClientId = clientId,
            SeanceId = seance.Id,
            InscritLe = factory.Clock.GetUtcNow(),
            Statut = statut,
            NotifieeLe = statut == StatutAttente.Notifiee ? factory.Clock.GetUtcNow() : null,
            ExpireLe = statut == StatutAttente.Notifiee ? factory.Clock.GetUtcNow().AddHours(2) : null,
        };
        db.InscriptionsAttente.Add(inscription);
        await db.SaveChangesAsync();
        return inscription.Id;
    }

    private async Task<T> ReadAsync<T>(Func<AppDbContext, Task<T>> read)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await read(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    private static Task<HttpResponseMessage> SetAsync(HttpClient http, Seance seance, int capacite) =>
        http.PutAsJsonAsync($"/seances/{seance.Id}/capacite", new { capacite });

    [Fact]
    public async Task A_free_place_is_simply_removed()
    {
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync(capacite: 3);
        var (booked, _) = await BookAsync(seance, "Anne", minutesAgo: 10);

        var response = (await (await SetAsync(desk, seance, 2)).Content.ReadFromJsonAsync<CapaciteResponse>())!;

        Assert.Equal(2, response.Capacite);
        Assert.Empty(response.Desinscrits);
        Assert.Equal(StatutReservation.Confirmee, await ReadAsync(db => db.Reservations.Where(r => r.Id == booked).Select(r => r.Statut).SingleAsync()));
    }

    [Fact]
    public async Task A_full_session_loses_the_client_booked_last_who_is_told()
    {
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync(capacite: 2);
        var (first, _) = await BookAsync(seance, "Anne", minutesAgo: 30);
        var (last, lastEmail) = await BookAsync(seance, "Claire", minutesAgo: 5);

        var response = (await (await SetAsync(desk, seance, 1)).Content.ReadFromJsonAsync<CapaciteResponse>())!;

        Assert.Equal(["Claire Martin"], response.Desinscrits);
        Assert.Equal(StatutReservation.Confirmee, await ReadAsync(db => db.Reservations.Where(r => r.Id == first).Select(r => r.Statut).SingleAsync()));
        Assert.Equal(StatutReservation.Annulee, await ReadAsync(db => db.Reservations.Where(r => r.Id == last).Select(r => r.Statut).SingleAsync()));
        Assert.Contains("hors service", (await factory.Emails.NextAsync(lastEmail)).TextBody);
    }

    [Fact]
    public async Task A_held_place_goes_first_and_its_client_waits_again()
    {
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync(capacite: 2);
        var (booked, _) = await BookAsync(seance, "Anne", minutesAgo: 30);
        var offer = await QueueAsync(seance, StatutAttente.Notifiee);
        var jeton = Guid.NewGuid().ToString("N");
        await ReadAsync(db => db.InscriptionsAttente.Where(i => i.Id == offer)
            .ExecuteUpdateAsync(s => s.SetProperty(i => i.JetonHash, WaitingList.Hash(jeton))));

        await SetAsync(desk, seance, 1);

        Assert.Equal(StatutAttente.EnAttente, await ReadAsync(db => db.InscriptionsAttente.Where(i => i.Id == offer).Select(i => i.Statut).SingleAsync()));
        Assert.Equal(StatutReservation.Confirmee, await ReadAsync(db => db.Reservations.Where(r => r.Id == booked).Select(r => r.Statut).SingleAsync()));
        var email = await ReadAsync(db => db.InscriptionsAttente.Where(i => i.Id == offer)
            .Select(i => db.Users.Where(u => u.Id == i.ClientId).Select(u => u.Email!).First()).SingleAsync());
        var link = await SignInAsync(email);
        Assert.Equal("en_attente", (await link.GetFromJsonAsync<OffreResponse>($"/liste-attente/offres/{jeton}"))!.Statut);
        Assert.Equal(HttpStatusCode.Conflict, (await link.PostAsync($"/liste-attente/offres/{jeton}/confirmer", null)).StatusCode);
    }

    [Fact]
    public async Task A_place_given_back_goes_to_the_waiting_list()
    {
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync(capacite: 1);
        await BookAsync(seance, "Anne", minutesAgo: 30);
        var waiting = await QueueAsync(seance, StatutAttente.EnAttente);

        await SetAsync(desk, seance, 2);

        Assert.Equal(StatutAttente.Notifiee, await ReadAsync(db => db.InscriptionsAttente.Where(i => i.Id == waiting).Select(i => i.Statut).SingleAsync()));
    }

    [Fact]
    public async Task Editing_the_activity_keeps_a_session_short_of_a_machine()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var seance = await NewSeanceAsync(capacite: 16);
        await SetAsync(admin, seance, 15);
        var nom = await ReadAsync(db => db.Activites.Where(a => a.Id == seance.ActiviteId).Select(a => a.Nom).SingleAsync());

        await admin.PutAsJsonAsync($"/activites/{seance.ActiviteId}", new { nom, capacite = 18, dureeMinutes = 45, actif = true });
        Assert.Equal(15, await ReadAsync(db => db.Seances.Where(s => s.Id == seance.Id).Select(s => s.Capacite).SingleAsync()));

        await admin.PutAsJsonAsync($"/activites/{seance.ActiviteId}", new { nom, capacite = 12, dureeMinutes = 45, actif = true });
        Assert.Equal(12, await ReadAsync(db => db.Seances.Where(s => s.Id == seance.Id).Select(s => s.Capacite).SingleAsync()));
    }

    [Fact]
    public async Task A_session_held_up_by_its_bookings_follows_a_raise()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var seance = await NewSeanceAsync(capacite: 16);
        await BookAsync(seance, "Anne", minutesAgo: 30);
        await BookAsync(seance, "Claire", minutesAgo: 5);
        var nom = await ReadAsync(db => db.Activites.Where(a => a.Id == seance.ActiviteId).Select(a => a.Nom).SingleAsync());

        await admin.PutAsJsonAsync($"/activites/{seance.ActiviteId}", new { nom, capacite = 1, dureeMinutes = 45, actif = true });
        Assert.Equal(2, await ReadAsync(db => db.Seances.Where(s => s.Id == seance.Id).Select(s => s.Capacite).SingleAsync()));

        await admin.PutAsJsonAsync($"/activites/{seance.ActiviteId}", new { nom, capacite = 18, dureeMinutes = 45, actif = true });
        Assert.Equal(18, await ReadAsync(db => db.Seances.Where(s => s.Id == seance.Id).Select(s => s.Capacite).SingleAsync()));
    }

    [Fact]
    public async Task Places_stay_between_one_and_the_activity_capacity()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var seance = await NewSeanceAsync(capacite: 16);

        Assert.Equal(HttpStatusCode.BadRequest, (await SetAsync(admin, seance, 17)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await SetAsync(admin, seance, 0)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await SetAsync(factory.CreateClient(), seance, 15)).StatusCode);
    }
}
