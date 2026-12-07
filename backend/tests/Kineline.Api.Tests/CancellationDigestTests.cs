using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Reservations;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class CancellationDigestTests(ApiFactory factory)
{
    private record Booking(Guid ClientId, HttpClient Http, long ReservationId, string Activite);

    private DateOnly Today => Brussels.Today(factory.Clock);

    private static DateTimeOffset At(DateOnly day, TimeOnly local)
    {
        var time = day.ToDateTime(local);
        return new DateTimeOffset(time, Brussels.Zone.GetUtcOffset(time)).ToUniversalTime();
    }

    // The service is not hosted in tests: each test runs it at the times it needs, without moving the clock.
    private Task<int> RunAsync(DateTimeOffset now) =>
        ActivatorUtilities.CreateInstance<CancellationDigest>(factory.Services).SendAsync(now, CancellationToken.None);

    private async Task<string> NewEmployeeAsync(RoleEmploye role, bool actif = true)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Nom = "Martin",
            Prenom = "Valérie",
            CreeLe = factory.Clock.GetUtcNow(),
            Employe = new Employe { Role = role, Actif = actif },
        });
        return email;
    }

    private async Task<(HttpClient Http, SessionResponse Session)> SignInAsync(string email)
    {
        var http = factory.CreateClient();
        await http.PostAsJsonAsync("/auth/code", new { email });
        var code = await factory.Emails.NextCodeAsync(email);
        var session = (await (await http.PostAsJsonAsync("/auth/verify", new { email, code }))
            .Content.ReadFromJsonAsync<SessionResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return (http, session);
    }

    // A signed-in client with a pass, booked on a session of a new activity.
    private async Task<Booking> NewBookingAsync()
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var (http, session) = await SignInAsync(email);
        await http.PutAsJsonAsync("/me/profile", new
        {
            nom = "Peeters",
            prenom = "Lucas",
            dateNaissance = "1994-03-12",
            adresse = "Rue de la Station 12, 1480 Tubize",
        });
        // The client role only appears in the tokens issued after the profile is complete.
        var client = (await (await http.PostAsJsonAsync("/auth/refresh", new { refreshToken = session.RefreshToken }))
            .Content.ReadFromJsonAsync<SessionResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", client.AccessToken);

        var activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16 };
        var debut = factory.Clock.GetUtcNow().AddDays(2);
        var seance = new Seance
        {
            Activite = activite,
            Debut = debut,
            Fin = debut.AddMinutes(45),
            Capacite = 16,
            LimiteAnnulation = debut.AddHours(-6),
            Statut = StatutSeance.Planifiee,
        };
        Guid clientId;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            clientId = (await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().FindByEmailAsync(email))!.Id;
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Seances.Add(seance);
            db.Abonnements.Add(new Abonnement
            {
                ClientId = clientId,
                Formule = new Formule { Activite = activite, Nom = "10 séances", NbSeances = 10, ValiditeSemaines = 5, Prix = 105, ValableDes = Today },
                AcheteLe = factory.Clock.GetUtcNow(),
                DateDebut = Today.AddDays(-7),
                DateFin = Today.AddDays(30),
                NbSeances = 10,
                PrixPaye = 105,
                Statut = StatutAbonnement.Actif,
            });
            await db.SaveChangesAsync();
        }

        var booked = await http.PostAsJsonAsync("/reservations", new { seanceId = seance.Id });
        Assert.Equal(HttpStatusCode.Created, booked.StatusCode);
        var reservation = (await booked.Content.ReadFromJsonAsync<ReservationResponse>())!;
        return new Booking(clientId, http, reservation.Id, activite.Nom);
    }

    private async Task<bool> SignaleeAsync(long reservationId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.Reservations.Where(r => r.Id == reservationId).Select(r => r.Signalee).SingleAsync();
    }

    [Fact]
    public async Task Summary_lists_the_cancellations_made_by_clients_to_the_admins_and_secretaries()
    {
        var byClient = await NewBookingAsync();
        var byDesk = await NewBookingAsync();
        var deskEmail = await NewEmployeeAsync(RoleEmploye.Accueil);
        var (desk, _) = await SignInAsync(deskEmail);
        Assert.Equal(HttpStatusCode.NoContent, (await byClient.Http.DeleteAsync($"/reservations/{byClient.ReservationId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,
            (await desk.DeleteAsync($"/clients/{byDesk.ClientId}/reservations/{byDesk.ReservationId}")).StatusCode);
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var secretary = await NewEmployeeAsync(RoleEmploye.Secretaire);
        var former = await NewEmployeeAsync(RoleEmploye.Secretaire, actif: false);

        await RunAsync(At(Today.AddDays(1), new TimeOnly(7, 0)));

        foreach (var manager in new[] { admin, secretary })
        {
            var email = await factory.Emails.NextAsync(manager);
            Assert.Contains($"Lucas Peeters : {byClient.Activite} du ", email.TextBody);
            Assert.DoesNotContain(byDesk.Activite, email.TextBody);
        }
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(deskEmail, TimeSpan.FromMilliseconds(300)));
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(former, TimeSpan.FromMilliseconds(300)));
    }

    [Fact]
    public async Task Summary_is_sent_once_the_morning_after()
    {
        var today = Today;
        var booking = await NewBookingAsync();
        await booking.Http.DeleteAsync($"/reservations/{booking.ReservationId}");

        await RunAsync(At(today, new TimeOnly(23, 59)));
        Assert.False(await SignaleeAsync(booking.ReservationId));

        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        Assert.Equal(0, await RunAsync(At(today.AddDays(1), new TimeOnly(6, 59))));
        Assert.False(await SignaleeAsync(booking.ReservationId));

        Assert.NotEqual(0, await RunAsync(At(today.AddDays(1), new TimeOnly(7, 0))));
        Assert.Contains(booking.Activite, (await factory.Emails.NextAsync(admin)).TextBody);
        Assert.True(await SignaleeAsync(booking.ReservationId));

        Assert.Equal(0, await RunAsync(At(today.AddDays(1), new TimeOnly(7, 15))));
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(admin, TimeSpan.FromMilliseconds(300)));
    }
}
