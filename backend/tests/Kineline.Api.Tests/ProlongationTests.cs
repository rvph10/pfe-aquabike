using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Clients;
using Kineline.Api.Features.Prolongations;
using Kineline.Api.Infrastructure.Sms;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class ProlongationTests(ApiFactory factory)
{
    private DateOnly Today => Brussels.Today(factory.Clock);

    private async Task<(Guid Id, HttpClient Http)> NewEmployeeAsync(RoleEmploye role)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(new Utilisateur
            {
                UserName = email,
                Email = email,
                EmailConfirmed = true,
                Nom = "Martin",
                Prenom = "Valérie",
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
        await using var lookup = factory.Services.CreateAsyncScope();
        var id = (await lookup.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().FindByEmailAsync(email))!.Id;
        return (id, http);
    }

    private async Task<(Guid Id, string Email)> NewClientAsync()
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Nom = "Lambert",
            Prenom = "Jeanine",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1951, 5, 2), Adresse = "Rue Haute 1, 1480 Tubize", DateInscription = Today },
        };
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        return (user.Id, email);
    }

    // A card of 10 sessions started 5 weeks before `dateFin`, or never used when `dateFin` is null.
    private async Task<Abonnement> AddCardAsync(Guid clientId, DateOnly? dateFin, StatutAbonnement statut = StatutAbonnement.Actif)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var card = new Abonnement
        {
            ClientId = clientId,
            Formule = new Formule
            {
                Activite = new Activite { Nom = $"Aquabike {Guid.NewGuid():N}", Capacite = 16 },
                Nom = "10 séances",
                NbSeances = 10,
                ValiditeSemaines = 5,
                Prix = 135,
                ValableDes = new DateOnly(2026, 1, 1),
            },
            AcheteLe = factory.Clock.GetUtcNow().AddDays(-40),
            DateDebut = dateFin?.AddDays(-35),
            DateFin = dateFin,
            NbSeances = 10,
            PrixPaye = 135,
            Statut = statut,
        };
        db.Abonnements.Add(card);
        await db.SaveChangesAsync();
        return card;
    }

    private async Task<Abonnement> CardAsync(long id)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Abonnements.SingleAsync(a => a.Id == id);
    }

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task Admin_extends_a_running_card_and_the_client_is_told()
    {
        var (adminId, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (clientId, email) = await NewClientAsync();
        var card = await AddCardAsync(clientId, Today.AddDays(10));

        var response = await admin.PostAsJsonAsync($"/abonnements/{card.Id}/prolongations",
            new { semaines = 3, motif = "  Bassin fermé pour panne  " });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var newEnd = await OpenDays.AfterAsync(factory, Today.AddDays(10), 21);
        Assert.Equal(newEnd, (await response.Content.ReadFromJsonAsync<ProlongationResponse>())!.DateFin);
        Assert.Equal(newEnd, (await CardAsync(card.Id)).DateFin);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var prolongation = await scope.ServiceProvider.GetRequiredService<AppDbContext>().Prolongations
                .SingleAsync(p => p.AbonnementId == card.Id);
            Assert.Equal(3, prolongation.Semaines);
            Assert.Equal("Bassin fermé pour panne", prolongation.Motif);
            Assert.Equal(adminId, prolongation.AccordeePar);
            Assert.Equal(factory.Clock.GetUtcNow(), prolongation.AccordeeLe, TimeSpan.FromMilliseconds(1));
        }

        var message = await factory.Emails.NextAsync(email);
        Assert.Contains("prolongée de 3 semaines", message.TextBody);
        Assert.Contains(newEnd.ToString("d MMMM yyyy", System.Globalization.CultureInfo.GetCultureInfo("fr-BE")), message.TextBody);

        var detail = (await admin.GetFromJsonAsync<ClientDetail>($"/clients/{clientId}"))!;
        var history = Assert.Single(Assert.Single(detail.Abonnements, a => a.Id == card.Id).Prolongations);
        Assert.Equal(3, history.Semaines);
        Assert.Equal("Bassin fermé pour panne", history.Motif);
        Assert.Equal("Valérie Martin", history.Par);
    }

    [Fact]
    public async Task Client_with_a_phone_number_gets_a_text_message()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (clientId, _) = await NewClientAsync();
        var telephone = $"04{Random.Shared.Next(10_000_000, 99_999_999)}";
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Users
                .Where(u => u.Id == clientId)
                .ExecuteUpdateAsync(u => u.SetProperty(x => x.PhoneNumber, telephone));
        }
        var card = await AddCardAsync(clientId, Today.AddDays(10));

        await admin.PostAsJsonAsync($"/abonnements/{card.Id}/prolongations", new { semaines = 1, motif = "Geste commercial" });

        var sms = await factory.Emails.NextAsync($"{telephone}@{Sms.Domain}");
        Assert.Contains("est prolongée de 1 semaine, jusqu'au", sms.TextBody);
    }

    [Fact]
    public async Task Expired_card_is_extended_from_today_and_can_be_booked_again()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (clientId, _) = await NewClientAsync();
        var card = await AddCardAsync(clientId, Today.AddDays(-5), StatutAbonnement.Expire);
        long seanceId;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var debut = Brussels.StartOf(Today.AddDays(10)).AddHours(10);
            var seance = new Seance
            {
                ActiviteId = (await db.Formules.SingleAsync(f => f.Id == card.FormuleId)).ActiviteId,
                Debut = debut,
                Fin = debut.AddMinutes(45),
                Capacite = 16,
                LimiteAnnulation = debut.AddHours(-6),
                Statut = StatutSeance.Planifiee,
            };
            db.Seances.Add(seance);
            await db.SaveChangesAsync();
            seanceId = seance.Id;
        }

        var before = await admin.PostAsJsonAsync($"/clients/{clientId}/reservations", new { seanceId });
        var response = await admin.PostAsJsonAsync($"/abonnements/{card.Id}/prolongations", new { semaines = 2, motif = "Geste commercial" });
        var after = await admin.PostAsJsonAsync($"/clients/{clientId}/reservations", new { seanceId });

        Assert.Equal(HttpStatusCode.Conflict, before.StatusCode);
        Assert.Equal(ErrorCodes.NoCredit, await Code(before));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var extended = await CardAsync(card.Id);
        // 2 weeks from today, today included: the days since the card ended are not lost.
        Assert.Equal(await OpenDays.AfterAsync(factory, Today.AddDays(-1), 14), extended.DateFin);
        Assert.Equal(StatutAbonnement.Actif, extended.Statut);
        Assert.Equal(HttpStatusCode.Created, after.StatusCode);
    }

    [Fact]
    public async Task Two_extensions_at_once_both_count()
    {
        var (_, first) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, second) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (clientId, _) = await NewClientAsync();
        var card = await AddCardAsync(clientId, Today.AddDays(10));

        var responses = await Task.WhenAll(
            first.PostAsJsonAsync($"/abonnements/{card.Id}/prolongations", new { semaines = 2, motif = "Erreur de saisie" }),
            second.PostAsJsonAsync($"/abonnements/{card.Id}/prolongations", new { semaines = 2, motif = "Geste commercial" }));

        Assert.All(responses, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        Assert.Equal(await OpenDays.AfterAsync(factory, Today.AddDays(10), 28), (await CardAsync(card.Id)).DateFin);
    }

    [Fact]
    public async Task Secretary_extends_a_card()
    {
        var (_, secretary) = await NewEmployeeAsync(RoleEmploye.Secretaire);
        var (clientId, _) = await NewClientAsync();
        var card = await AddCardAsync(clientId, Today.AddDays(10));

        var response = await secretary.PostAsJsonAsync($"/abonnements/{card.Id}/prolongations",
            new { semaines = 2, motif = "Geste commercial" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(await OpenDays.AfterAsync(factory, Today.AddDays(10), 14), (await CardAsync(card.Id)).DateFin);
    }

    [Fact]
    public async Task The_front_desk_cannot_extend_a_card()
    {
        var (_, frontDesk) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var (clientId, _) = await NewClientAsync();
        var card = await AddCardAsync(clientId, Today.AddDays(10));
        var body = new { semaines = 2, motif = "Geste commercial" };

        var byFrontDesk = await frontDesk.PostAsJsonAsync($"/abonnements/{card.Id}/prolongations", body);
        var anonymous = await factory.CreateClient().PostAsJsonAsync($"/abonnements/{card.Id}/prolongations", body);

        Assert.Equal(HttpStatusCode.Forbidden, byFrontDesk.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        Assert.Equal(Today.AddDays(10), (await CardAsync(card.Id)).DateFin);
    }

    [Fact]
    public async Task Card_not_started_is_not_extended()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (clientId, _) = await NewClientAsync();
        var card = await AddCardAsync(clientId, dateFin: null);

        var response = await admin.PostAsJsonAsync($"/abonnements/{card.Id}/prolongations", new { semaines = 2, motif = "Geste commercial" });

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(ErrorCodes.CardNotStarted, await Code(response));
        Assert.Null((await CardAsync(card.Id)).DateFin);
    }

    [Fact]
    public async Task Refunded_card_is_not_extended()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (clientId, _) = await NewClientAsync();
        var card = await AddCardAsync(clientId, Today.AddDays(10), StatutAbonnement.Rembourse);

        var response = await admin.PostAsJsonAsync($"/abonnements/{card.Id}/prolongations", new { semaines = 2, motif = "Geste commercial" });

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(Today.AddDays(10), (await CardAsync(card.Id)).DateFin);
    }

    [Fact]
    public async Task Weeks_and_reason_are_checked()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (clientId, _) = await NewClientAsync();
        var card = await AddCardAsync(clientId, Today.AddDays(10));
        var url = $"/abonnements/{card.Id}/prolongations";

        var responses = await Task.WhenAll(
            admin.PostAsJsonAsync(url, new { semaines = 0, motif = "Geste commercial" }),
            admin.PostAsJsonAsync(url, new { semaines = 53, motif = "Geste commercial" }),
            admin.PostAsJsonAsync(url, new { motif = "Geste commercial" }),
            admin.PostAsJsonAsync(url, new { semaines = 2, motif = "   " }),
            admin.PostAsJsonAsync(url, new { semaines = 2 }),
            admin.PostAsJsonAsync(url, new { semaines = 2, motif = new string('a', 201) }));

        Assert.All(responses, r => Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode));
        Assert.Equal(Today.AddDays(10), (await CardAsync(card.Id)).DateFin);
    }

    [Fact]
    public async Task Unknown_card_is_not_found()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);

        var response = await admin.PostAsJsonAsync("/abonnements/999999999/prolongations", new { semaines = 2, motif = "Geste commercial" });

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }
}
