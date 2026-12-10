using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Clients;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class ClientListTests(ApiFactory factory)
{
    private async Task<HttpClient> NewDeskAsync()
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
                Employe = new Employe { Role = RoleEmploye.Accueil },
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

    private async Task<Guid> NewClientAsync(string nom, string prenom, bool withEmail = true, bool actif = true)
    {
        var email = withEmail ? $"{Guid.NewGuid():N}@example.com" : null;
        var user = new Utilisateur
        {
            UserName = email ?? Guid.NewGuid().ToString("N"),
            Email = email,
            EmailConfirmed = withEmail,
            Nom = nom,
            Prenom = prenom,
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1951, 5, 2), Adresse = "Tubize", DateInscription = new DateOnly(2026, 1, 1), Actif = actif },
        };
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        return user.Id;
    }

    // A paid card of `sessions` sessions, bought `boughtDaysAgo` days ago, started that day unless `started` is false.
    private async Task<long> NewCardAsync(Guid clientId, Activite activite, short sessions, int boughtDaysAgo, bool started = true)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var today = Brussels.Today(factory.Clock);
        var abonnement = new Abonnement
        {
            ClientId = clientId,
            Formule = new Formule { ActiviteId = activite.Id, Nom = "Test", NbSeances = sessions, ValiditeSemaines = 52, Prix = 100, ValableDes = new DateOnly(2026, 1, 1) },
            AcheteLe = factory.Clock.GetUtcNow().AddDays(-boughtDaysAgo),
            DateDebut = started ? today.AddDays(-boughtDaysAgo) : null,
            DateFin = started ? today.AddDays(300) : null,
            NbSeances = sessions,
            PrixPaye = 100,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        return abonnement.Id;
    }

    private async Task<DateTimeOffset> BookAsync(Guid clientId, long abonnementId, Activite activite, int daysFromNow)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var debut = factory.Clock.GetUtcNow().AddDays(daysFromNow);
        db.Reservations.Add(new Reservation
        {
            ClientId = clientId,
            AbonnementId = abonnementId,
            Seance = new Seance
            {
                ActiviteId = activite.Id,
                Debut = debut,
                Fin = debut.AddMinutes(45),
                Capacite = 10,
                LimiteAnnulation = debut.AddHours(-6),
                Statut = StatutSeance.Planifiee,
            },
            Statut = StatutReservation.Confirmee,
            ReserveeLe = debut.AddDays(-1),
            Presence = daysFromNow < 0 ? Presence.Present : Presence.NonPointe,
        });
        await db.SaveChangesAsync();
        return debut;
    }

    [Fact]
    public async Task Filters_pick_out_the_clients_to_follow_up()
    {
        var desk = await NewDeskAsync();
        var nom = $"Liste{Guid.NewGuid():N}"[..20];
        var activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 10, Actif = false };
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Activites.Add(activite);
            await db.SaveChangesAsync();
        }

        var regular = await NewClientAsync(nom, "Anne");
        var card = await NewCardAsync(regular, activite, 10, boughtDaysAgo: 60);
        var lastVisit = await BookAsync(regular, card, activite, daysFromNow: -7);
        var next = await BookAsync(regular, card, activite, daysFromNow: 3);
        var ending = await NewClientAsync(nom, "Berthe");
        await NewCardAsync(ending, activite, 2, boughtDaysAgo: 2);
        var renewed = await NewClientAsync(nom, "Claire");
        await NewCardAsync(renewed, activite, 2, boughtDaysAgo: 2);
        await NewCardAsync(renewed, activite, 10, boughtDaysAgo: 1, started: false);
        var gone = await NewClientAsync(nom, "Denise");
        var goneCard = await NewCardAsync(gone, activite, 10, boughtDaysAgo: 60);
        await BookAsync(gone, goneCard, activite, daysFromNow: -30);
        await NewClientAsync(nom, "Emile", withEmail: false);
        var deactivated = await NewClientAsync(nom, "Fanny", actif: false);
        await NewCardAsync(deactivated, activite, 2, boughtDaysAgo: 60);

        var all = (await desk.GetFromJsonAsync<ClientList>($"/clients/liste?q={nom}"))!;

        Assert.Equal(new ClientCounts(6, 5, 1, 1, 1), all.Compteurs);
        Assert.Equal(["Anne", "Berthe", "Claire", "Denise", "Emile", "Fanny"], all.Clients.Select(c => c.Prenom));
        var first = all.Clients[0];
        Assert.Equal(new ClientCurrentCard(activite.Nom, 8, Brussels.Today(factory.Clock).AddDays(300)), Assert.Single(first.Cartes));
        Assert.Equal(lastVisit, first.DerniereVenue!.Value, TimeSpan.FromMilliseconds(1));
        Assert.Equal(next, first.Prochaine!.Value, TimeSpan.FromMilliseconds(1));
        Assert.Equal(2, Assert.Single(all.Clients[2].Cartes).SeancesRestantes);

        var endingSoon = (await desk.GetFromJsonAsync<ClientList>($"/clients/liste?q={nom}&filtre=fin_proche"))!;
        Assert.Equal(ending, Assert.Single(endingSoon.Clients).Id);
        var absents = (await desk.GetFromJsonAsync<ClientList>($"/clients/liste?q={nom}&filtre=absents"))!;
        Assert.Equal(gone, Assert.Single(absents.Clients).Id);
        Assert.Equal(HttpStatusCode.BadRequest, (await desk.GetAsync("/clients/liste?filtre=inconnu")).StatusCode);
    }
}
