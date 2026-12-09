using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Clients;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class ClientGestionTests(ApiFactory factory)
{
    private DateOnly Today => Brussels.Today(factory.Clock);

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

    private async Task<(Guid Id, string Email)> NewClientAsync(string nom = "Lambert")
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Nom = nom,
            Prenom = "Jeanine",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1951, 5, 2), Adresse = "Rue Haute 1, 1480 Tubize", DateInscription = Today },
        };
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        return (user.Id, email);
    }

    // A coming session the client is booked on, with a pass of 10 sessions.
    private Task<long> BookComingAsync(Guid clientId) => BookAsync(clientId, factory.Clock.GetUtcNow().AddDays(320));

    private async Task<long> BookAsync(
        Guid clientId,
        DateTimeOffset debut,
        Presence presence = Presence.NonPointe,
        StatutSeance statut = StatutSeance.Planifiee)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var seance = new Seance
        {
            Activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16 },
            Debut = debut,
            Fin = debut.AddMinutes(45),
            Capacite = 16,
            LimiteAnnulation = debut.AddHours(-6),
            Statut = statut,
        };
        db.Seances.Add(seance);
        await db.SaveChangesAsync();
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
            ReserveeLe = factory.Clock.GetUtcNow(),
            Presence = presence,
        };
        db.Reservations.Add(reservation);
        await db.SaveChangesAsync();
        return reservation.Id;
    }

    private static object Coordonnees(string? email, string nom = "Lambert") => new
    {
        nom,
        prenom = "Jeanine",
        dateNaissance = new DateOnly(1951, 5, 2),
        telephone = "0475 12 34 56",
        adresse = "Rue Basse 2, 1480 Tubize",
        email,
    };

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task Admin_updates_the_details_and_the_client_signs_in_with_the_new_email()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (id, _) = await NewClientAsync();
        var newEmail = $"{Guid.NewGuid():N}@example.com";

        var response = await admin.PutAsJsonAsync($"/clients/{id}", Coordonnees(newEmail, nom: "Lambert-Dupont"));
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);

        var detail = (await admin.GetFromJsonAsync<ClientDetail>($"/clients/{id}"))!;
        Assert.Equal("Lambert-Dupont", detail.Nom);
        Assert.Equal("Rue Basse 2, 1480 Tubize", detail.Adresse);
        Assert.Equal("0475 12 34 56", detail.Telephone);
        Assert.Equal(newEmail, detail.Email);
        Assert.NotNull((await SignInAsync(newEmail)).DefaultRequestHeaders.Authorization);
    }

    [Fact]
    public async Task Email_must_be_free_and_cannot_be_removed()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (id, _) = await NewClientAsync();
        var (_, otherEmail) = await NewClientAsync();

        var taken = await admin.PutAsJsonAsync($"/clients/{id}", Coordonnees(otherEmail));
        Assert.Equal(HttpStatusCode.Conflict, taken.StatusCode);
        Assert.Equal(ErrorCodes.EmailTaken, await Code(taken));

        var removed = await admin.PutAsJsonAsync($"/clients/{id}", Coordonnees(null));
        Assert.Equal(HttpStatusCode.BadRequest, removed.StatusCode);
    }

    [Fact]
    public async Task Deactivated_client_cannot_sign_in_and_loses_coming_bookings()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        // Other tests leave many "Lambert" clients: a name of its own keeps this one in the search results.
        var nom = $"Lambert{Guid.NewGuid():N}"[..20];
        var (id, email) = await NewClientAsync(nom);
        var reservationId = await BookComingAsync(id);

        var response = await admin.PutAsJsonAsync($"/clients/{id}/actif", new { actif = false });
        Assert.Equal(1, (await response.Content.ReadFromJsonAsync<ClientActifResponse>())!.ReservationsAnnulees);
        var notice = await factory.Emails.NextAsync(email);
        Assert.Equal("Kineline : compte désactivé, réservations annulées", notice.Subject);
        Assert.Contains("- Test ", notice.TextBody);

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(StatutReservation.Annulee, (await db.Reservations.SingleAsync(r => r.Id == reservationId)).Statut);
        }

        var http = factory.CreateClient();
        await http.PostAsJsonAsync("/auth/code", new { email });
        var code = await factory.Emails.NextCodeAsync(email);
        var signIn = await http.PostAsJsonAsync("/auth/verify", new { email, code });
        Assert.Equal(HttpStatusCode.Forbidden, signIn.StatusCode);
        Assert.Equal(ErrorCodes.AccountDisabled, await Code(signIn));

        var sale = await desk.PostAsJsonAsync("/ventes", new { clientId = id, formuleId = 1, moyen = "especes" });
        Assert.Equal(HttpStatusCode.Forbidden, sale.StatusCode);
        var found = (await desk.GetFromJsonAsync<ClientSummary[]>($"/clients?q={nom}"))!.Single(c => c.Id == id);
        Assert.False(found.Actif);

        await admin.PutAsJsonAsync($"/clients/{id}/actif", new { actif = true });
        Assert.True((await admin.GetFromJsonAsync<ClientDetail>($"/clients/{id}"))!.Actif);
    }

    [Fact]
    public async Task Deactivated_client_without_bookings_gets_no_email()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (id, email) = await NewClientAsync();

        await admin.PutAsJsonAsync($"/clients/{id}/actif", new { actif = false });

        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(email, TimeSpan.FromMilliseconds(500)));
    }

    [Fact]
    public async Task Deactivation_clears_the_attendance_of_cancelled_bookings()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var (id, _) = await NewClientAsync();
        var reservationId = await BookComingAsync(id);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Reservations
                .Where(r => r.Id == reservationId)
                .ExecuteUpdateAsync(set => set
                    .SetProperty(r => r.Presence, Presence.Present)
                    .SetProperty(r => r.PointeeLe, factory.Clock.GetUtcNow()));
        }

        var response = await admin.PutAsJsonAsync($"/clients/{id}/actif", new { actif = false });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var reservation = await scope.ServiceProvider.GetRequiredService<AppDbContext>().Reservations.SingleAsync(r => r.Id == reservationId);
            Assert.Equal(StatutReservation.Annulee, reservation.Statut);
            Assert.Equal(Presence.NonPointe, reservation.Presence);
            Assert.Null(reservation.PointeeLe);
        }
    }

    [Fact]
    public async Task Client_record_shows_the_visits_of_the_last_weeks()
    {
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        var (id, _) = await NewClientAsync();
        var now = DateTimeOffset.FromUnixTimeSeconds(factory.Clock.GetUtcNow().ToUnixTimeSeconds());
        await BookAsync(id, now.AddDays(-40), Presence.Present);
        await BookAsync(id, now.AddDays(-20));
        await BookAsync(id, now.AddDays(-10), Presence.Present);
        await BookAsync(id, now.AddDays(-5), Presence.Absent);
        await BookAsync(id, now.AddDays(-3), Presence.Present, StatutSeance.Annulee);
        await BookComingAsync(id);
        var (newcomer, _) = await NewClientAsync();

        var regular = (await desk.GetFromJsonAsync<ClientDetail>($"/clients/{id}"))!.Frequentation;
        var first = (await desk.GetFromJsonAsync<ClientDetail>($"/clients/{newcomer}"))!.Frequentation;

        // Not marked yet counts as a visit; absent or cancelled does not.
        Assert.Equal(new ClientFrequentation(4, 2, now.AddDays(-10)), regular);
        Assert.Equal(new ClientFrequentation(4, 0, null), first);
    }
}
