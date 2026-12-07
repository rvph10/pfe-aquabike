using System.Net.Http.Headers;
using System.Net.Http.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Activites;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Presences;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

// The waiting list follows the other changes to a session: added places, cancellation, front desk view.
[Collection(nameof(ApiCollection))]
public class WaitingListFollowUpTests(ApiFactory factory)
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

    private async Task<Seance> NewSeanceAsync(DateTimeOffset debut, short capacite = 1)
    {
        var seance = new Seance
        {
            Activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = capacite },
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

    private async Task<Guid> NewClientAsync(string email)
    {
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Prenom = "Anne",
            Nom = "Martin",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1950, 1, 1), Adresse = "Tubize", DateInscription = Today },
        };
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        return user.Id;
    }

    // One booked client, so the session of capacity 1 is full, and one client waiting with `statut`.
    private async Task<(string WaitingEmail, long InscriptionId)> FillAndQueueAsync(Seance seance, StatutAttente statut = StatutAttente.EnAttente)
    {
        var booked = await NewClientAsync($"{Guid.NewGuid():N}@example.com");
        var waitingEmail = $"{Guid.NewGuid():N}@example.com";
        var waiting = await NewClientAsync(waitingEmail);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var abonnement = new Abonnement
        {
            ClientId = booked,
            Formule = new Formule { ActiviteId = seance.ActiviteId, Nom = "Test", NbSeances = 10, ValiditeSemaines = 52, Prix = 100, ValableDes = Today },
            AcheteLe = factory.Clock.GetUtcNow(),
            DateDebut = Today,
            DateFin = Today.AddDays(7 * 52),
            NbSeances = 10,
            PrixPaye = 100,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        db.Reservations.Add(new Reservation
        {
            ClientId = booked,
            SeanceId = seance.Id,
            AbonnementId = abonnement.Id,
            Statut = StatutReservation.Confirmee,
            ReserveeLe = factory.Clock.GetUtcNow(),
        });
        var inscription = new InscriptionAttente
        {
            ClientId = waiting,
            SeanceId = seance.Id,
            InscritLe = factory.Clock.GetUtcNow(),
            Statut = statut,
            ExpireLe = statut == StatutAttente.Notifiee ? factory.Clock.GetUtcNow().AddHours(2) : null,
        };
        db.InscriptionsAttente.Add(inscription);
        await db.SaveChangesAsync();
        return (waitingEmail, inscription.Id);
    }

    private async Task<StatutAttente> StatutOfAsync(long inscriptionId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().InscriptionsAttente
            .Where(i => i.Id == inscriptionId).Select(i => i.Statut).SingleAsync();
    }

    [Fact]
    public async Task Added_places_go_to_the_waiting_clients()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var seance = await NewSeanceAsync(factory.Clock.GetUtcNow().AddDays(330));
        var (email, inscriptionId) = await FillAndQueueAsync(seance);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var nom = await scope.ServiceProvider.GetRequiredService<AppDbContext>().Activites
                .Where(a => a.Id == seance.ActiviteId).Select(a => a.Nom).SingleAsync();
            await admin.PutAsJsonAsync($"/activites/{seance.ActiviteId}",
                new ActiviteRequest(nom, null, Capacite: 2, DureeMinutes: 45));
        }

        Assert.Equal(StatutAttente.Notifiee, await StatutOfAsync(inscriptionId));
        Assert.Contains("/place/", (await factory.Emails.NextAsync(email)).TextBody);
    }

    [Fact]
    public async Task Cancelled_session_closes_its_waiting_list_and_tells_the_waiting_clients()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var seance = await NewSeanceAsync(factory.Clock.GetUtcNow().AddDays(331));
        var (email, inscriptionId) = await FillAndQueueAsync(seance);

        await admin.PostAsJsonAsync($"/seances/{seance.Id}/annulation", new { motif = "chlore" });

        Assert.Equal(StatutAttente.Expiree, await StatutOfAsync(inscriptionId));
        Assert.Contains("liste d'attente", (await factory.Emails.NextAsync(email)).TextBody);
    }

    [Fact]
    public async Task Front_desk_does_not_see_a_held_place_as_free()
    {
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync(factory.Clock.GetUtcNow().AddMinutes(30), capacite: 2);
        await FillAndQueueAsync(seance, StatutAttente.Notifiee);

        var presences = (await desk.GetFromJsonAsync<SeancePresences>($"/presences/seances/{seance.Id}"))!;
        Assert.Equal(0, presences.PlacesLibres);
    }
}
