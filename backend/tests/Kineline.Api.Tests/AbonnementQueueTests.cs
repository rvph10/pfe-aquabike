using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Clients;
using Kineline.Api.Features.Reservations;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class AbonnementQueueTests(ApiFactory factory)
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

    private async Task<(HttpClient Http, Guid Id)> NewClientAsync()
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Nom = "Peeters",
            Prenom = "Lucas",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1994, 3, 12), Adresse = "Rue de la Station 12, 1480 Tubize", DateInscription = Today },
        };
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        }
        return (await SignInAsync(email), user.Id);
    }

    private async Task<HttpClient> NewFrontDeskAsync()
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
        return await SignInAsync(email);
    }

    private async Task<Activite> NewActiviteAsync()
    {
        var activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16 };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Activites.Add(activite);
        await db.SaveChangesAsync();
        return activite;
    }

    private async Task<long> NewSeanceAsync(long activiteId, int inDays)
    {
        // Whole seconds: PostgreSQL keeps microseconds, .NET ticks would not compare equal.
        var debut = DateTimeOffset.FromUnixTimeSeconds(factory.Clock.GetUtcNow().AddDays(inDays).ToUnixTimeSeconds());
        var seance = new Seance
        {
            ActiviteId = activiteId,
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
        return seance.Id;
    }

    // `endsInDays: null` is a pass bought but never used: it has no dates yet.
    private async Task<long> AddPassAsync(Guid clientId, long activiteId, short seances, int? endsInDays, int boughtDaysAgo)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var abonnement = new Abonnement
        {
            ClientId = clientId,
            Formule = new Formule { ActiviteId = activiteId, Nom = $"{seances} séances", NbSeances = seances, ValiditeSemaines = 5, Prix = 105, ValableDes = Today },
            AcheteLe = factory.Clock.GetUtcNow().AddDays(-boughtDaysAgo),
            DateDebut = endsInDays is null ? null : Today.AddDays(-30),
            DateFin = endsInDays is null ? null : Today.AddDays(endsInDays.Value),
            NbSeances = seances,
            PrixPaye = 105,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        return abonnement.Id;
    }

    private static async Task<Dictionary<long, string>> StatutsAsync(HttpClient http) =>
        (await http.GetFromJsonAsync<AbonnementResponse[]>("/abonnements"))!.ToDictionary(a => a.Id, a => a.Statut);

    private static async Task<ReservationResponse> BookAsync(HttpClient http, long seanceId)
    {
        var response = await http.PostAsJsonAsync("/reservations", new { seanceId });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<ReservationResponse>())!;
    }

    [Fact]
    public async Task Next_pass_waits_then_takes_over_when_the_current_one_is_used_up()
    {
        var (http, id) = await NewClientAsync();
        var activite = await NewActiviteAsync();
        var current = await AddPassAsync(id, activite.Id, seances: 1, endsInDays: 20, boughtDaysAgo: 30);
        var next = await AddPassAsync(id, activite.Id, seances: 10, endsInDays: null, boughtDaysAgo: 1);

        var before = await StatutsAsync(http);
        Assert.Equal("actif", before[current]);
        Assert.Equal("en_file", before[next]);

        Assert.Equal(current, (await BookAsync(http, await NewSeanceAsync(activite.Id, 2))).Credit.AbonnementId);
        Assert.Equal("actif", (await StatutsAsync(http))[next]);

        var booking = await BookAsync(http, await NewSeanceAsync(activite.Id, 3));
        Assert.Equal(next, booking.Credit.AbonnementId);
        Assert.Equal(await OpenDays.AfterAsync(factory, Today, 7 * 5, activite.Id), booking.Credit.DateFin);
    }

    [Fact]
    public async Task Oldest_pass_not_started_is_used_first()
    {
        var (http, id) = await NewClientAsync();
        var activite = await NewActiviteAsync();
        var newer = await AddPassAsync(id, activite.Id, seances: 10, endsInDays: null, boughtDaysAgo: 1);
        var older = await AddPassAsync(id, activite.Id, seances: 10, endsInDays: null, boughtDaysAgo: 2);

        var statuts = await StatutsAsync(http);
        Assert.Equal("actif", statuts[older]);
        Assert.Equal("en_file", statuts[newer]);

        Assert.Equal(older, (await BookAsync(http, await NewSeanceAsync(activite.Id, 2))).Credit.AbonnementId);
    }

    [Fact]
    public async Task Ended_pass_expires_and_the_next_one_becomes_active()
    {
        var (http, id) = await NewClientAsync();
        var activite = await NewActiviteAsync();
        var ended = await AddPassAsync(id, activite.Id, seances: 10, endsInDays: -1, boughtDaysAgo: 60);
        var next = await AddPassAsync(id, activite.Id, seances: 10, endsInDays: null, boughtDaysAgo: 1);

        Assert.True(await factory.Services.GetRequiredService<AbonnementExpiration>().ExpireAsync(CancellationToken.None) >= 1);

        var statuts = await StatutsAsync(http);
        Assert.False(statuts.ContainsKey(ended));
        Assert.Equal("actif", statuts[next]);

        var record = (await (await NewFrontDeskAsync()).GetFromJsonAsync<ClientDetail>($"/clients/{id}"))!;
        Assert.Equal("expire", record.Abonnements.Single(a => a.Id == ended).Statut);
        Assert.Equal("actif", record.Abonnements.Single(a => a.Id == next).Statut);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(StatutAbonnement.Expire, await db.Abonnements.Where(a => a.Id == ended).Select(a => a.Statut).SingleAsync());
    }

    [Fact]
    public async Task History_shows_the_queue_and_the_sessions_left()
    {
        var (http, id) = await NewClientAsync();
        var activite = await NewActiviteAsync();
        var current = await AddPassAsync(id, activite.Id, seances: 1, endsInDays: 20, boughtDaysAgo: 30);
        var next = await AddPassAsync(id, activite.Id, seances: 10, endsInDays: null, boughtDaysAgo: 1);

        var before = (await http.GetFromJsonAsync<HistoriqueResponse[]>("/abonnements/historique"))!;
        Assert.Equal([next, current], before.Select(a => a.Id));
        Assert.Equal("en_file", before[0].Statut);

        await BookAsync(http, await NewSeanceAsync(activite.Id, 2));

        var after = (await http.GetFromJsonAsync<HistoriqueResponse[]>("/abonnements/historique"))!;
        Assert.Equal("actif", after.Single(a => a.Id == next).Statut);
        var usedUp = after.Single(a => a.Id == current);
        Assert.Equal("actif", usedUp.Statut);
        Assert.Equal(0, usedUp.SeancesRestantes);
    }
}
