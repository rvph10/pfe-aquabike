using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Kineline.Api.Data;
using Kineline.Api.Common;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Seances;
using Kineline.Api.Features.Statistiques;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class StatistiqueTests(ApiFactory factory)
{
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

    // A client with an active card bought `boughtDaysAgo` days ago.
    private async Task<(Guid Id, long AbonnementId)> NewClientAsync(Activite activite, int boughtDaysAgo)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Prenom = "Anne",
            Nom = "Martin",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1950, 1, 1), Adresse = "Tubize", DateInscription = new DateOnly(2026, 1, 1) },
        };
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var abonnement = new Abonnement
        {
            ClientId = user.Id,
            Formule = new Formule { ActiviteId = activite.Id, Nom = "Test", NbSeances = 10, ValiditeSemaines = 52, Prix = 100, ValableDes = new DateOnly(2026, 1, 1) },
            AcheteLe = factory.Clock.GetUtcNow().AddDays(-boughtDaysAgo),
            DateDebut = Brussels.Today(factory.Clock).AddDays(-boughtDaysAgo),
            DateFin = Brussels.Today(factory.Clock).AddDays(365),
            NbSeances = 10,
            PrixPaye = 100,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        return (user.Id, abonnement.Id);
    }

    private async Task<Seance> PastSeanceAsync(Creneau creneau, int daysAgo, bool cancelledForTooFew = false)
    {
        var debut = factory.Clock.GetUtcNow().AddDays(-daysAgo);
        var seance = new Seance
        {
            ActiviteId = creneau.ActiviteId,
            CreneauId = creneau.Id,
            Debut = debut,
            Fin = debut.AddMinutes(45),
            Capacite = 10,
            LimiteAnnulation = debut.AddHours(-6),
            Statut = cancelledForTooFew ? StatutSeance.Annulee : StatutSeance.Planifiee,
            MotifAnnulation = cancelledForTooFew ? SeanceAutoCancellation.Motif : null,
        };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Seances.Add(seance);
        await db.SaveChangesAsync();
        return seance;
    }

    private async Task BookAsync(Seance seance, (Guid Id, long AbonnementId) client, Presence presence = Presence.NonPointe)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Reservations.Add(new Reservation
        {
            ClientId = client.Id,
            SeanceId = seance.Id,
            AbonnementId = client.AbonnementId,
            Statut = StatutReservation.Confirmee,
            ReserveeLe = seance.Debut.AddDays(-1),
            Presence = presence,
        });
        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task Fill_rate_per_slot()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 10, Actif = false };
        var creneau = new Creneau { Activite = activite, JourSemaine = 1, HeureDebut = new TimeOnly(10, 0), JoursAvantLimite = 1, HeureLimite = new TimeOnly(20, 0) };
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Creneaux.Add(creneau);
            await db.SaveChangesAsync();
        }
        var regular = await NewClientAsync(activite, boughtDaysAgo: 60);
        var gone = await NewClientAsync(activite, boughtDaysAgo: 60);
        var recent = await PastSeanceAsync(creneau, daysAgo: 7);
        await BookAsync(recent, regular, Presence.Present);
        await BookAsync(recent, gone, Presence.Absent);
        await BookAsync(await PastSeanceAsync(creneau, daysAgo: 14), regular);
        await BookAsync(await PastSeanceAsync(creneau, daysAgo: 40), gone, Presence.Present);

        var stats = (await admin.GetFromJsonAsync<StatistiquesResponse>("/statistiques"))!;

        var slot = stats.Creneaux.Single(c => c.CreneauId == creneau.Id);
        Assert.Equal((2, 20, 3, 1), (slot.Seances, slot.Places, slot.Inscrits, slot.Presents));
    }

    [Fact]
    public async Task Period_figures_compare_with_the_weeks_before()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 10 };
        var creneau = new Creneau { Activite = activite, JourSemaine = 2, HeureDebut = new TimeOnly(18, 30), JoursAvantLimite = 1, HeureLimite = new TimeOnly(20, 0) };
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Creneaux.Add(creneau);
            await db.SaveChangesAsync();
        }
        var regular = await NewClientAsync(activite, boughtDaysAgo: 60);
        var gone = await NewClientAsync(activite, boughtDaysAgo: 60);
        var recent = await PastSeanceAsync(creneau, daysAgo: 7);
        await BookAsync(recent, regular, Presence.Present);
        await BookAsync(recent, gone, Presence.Absent);
        await BookAsync(await PastSeanceAsync(creneau, daysAgo: 14), regular);
        await PastSeanceAsync(creneau, daysAgo: 3, cancelledForTooFew: true);
        await BookAsync(await PastSeanceAsync(creneau, daysAgo: 40), gone, Presence.Present);

        var stats = (await admin.GetFromJsonAsync<StatistiquesResponse>($"/statistiques?activiteId={activite.Id}"))!;

        Assert.Equal(new Bilan(2, 20, 3, 1, 1, 3, 1, 2), stats.Periode);
        Assert.Equal(new Bilan(1, 10, 1, 1, 0, 1, 0, 2), stats.Precedente);
        Assert.Equal(4, stats.ParSemaine.Length);
        Assert.Equal(3, stats.ParSemaine.Sum(s => s.Inscrits));
        Assert.Equal(1, stats.Creneaux.Single(c => c.CreneauId == creneau.Id).Annulees);
        Assert.All(stats.Creneaux, c => Assert.Equal(activite.Nom, c.Activite));
    }

    [Fact]
    public async Task Unknown_period_is_refused()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.GetAsync("/statistiques?semaines=5")).StatusCode);
    }

    [Fact]
    public async Task Period_figures_compare_with_the_weeks_before()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 10 };
        var creneau = new Creneau { Activite = activite, JourSemaine = 2, HeureDebut = new TimeOnly(18, 30), JoursAvantLimite = 1, HeureLimite = new TimeOnly(20, 0) };
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Creneaux.Add(creneau);
            await db.SaveChangesAsync();
        }
        var regular = await NewClientAsync(activite, boughtDaysAgo: 60);
        var gone = await NewClientAsync(activite, boughtDaysAgo: 60);
        var recent = await PastSeanceAsync(creneau, daysAgo: 7);
        await BookAsync(recent, regular, Presence.Present);
        await BookAsync(recent, gone, Presence.Absent);
        await BookAsync(await PastSeanceAsync(creneau, daysAgo: 14), regular);
        await PastSeanceAsync(creneau, daysAgo: 3, cancelledForTooFew: true);
        await BookAsync(await PastSeanceAsync(creneau, daysAgo: 40), gone, Presence.Present);

        var stats = (await admin.GetFromJsonAsync<StatistiquesResponse>($"/statistiques?activiteId={activite.Id}"))!;

        Assert.Equal(new Bilan(2, 20, 3, 1, 1, 3, 1, 2), stats.Periode);
        Assert.Equal(new Bilan(1, 10, 1, 1, 0, 1, 0, 2), stats.Precedente);
        Assert.Equal(4, stats.ParSemaine.Length);
        Assert.Equal(3, stats.ParSemaine.Sum(s => s.Inscrits));
        Assert.Equal(1, stats.Creneaux.Single(c => c.CreneauId == creneau.Id).Annulees);
        Assert.All(stats.Creneaux, c => Assert.Equal(activite.Nom, c.Activite));
    }

    [Fact]
    public async Task Unknown_period_is_refused()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.GetAsync("/statistiques?semaines=5")).StatusCode);
    }

    [Fact]
    public async Task Only_admins_see_statistics()
    {
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        Assert.Equal(HttpStatusCode.Forbidden, (await desk.GetAsync("/statistiques")).StatusCode);
    }
}
