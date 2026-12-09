using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Reservations;
using Kineline.Api.Features.Seances;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class SeanceCancellationTests(ApiFactory factory)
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

    // A client with a 10-session pass for the activity, booked on the session.
    private async Task<(HttpClient Http, string Email)> NewBookedClientAsync(Seance seance)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var today = Brussels.Today(factory.Clock);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>();
            await users.CreateAsync(new Utilisateur
            {
                UserName = email,
                Email = email,
                EmailConfirmed = true,
                Prenom = "Lucas",
                Nom = "Peeters",
                CreeLe = factory.Clock.GetUtcNow(),
                Client = new Client { DateNaissance = new DateOnly(1994, 3, 12), Adresse = "Rue de la Station 12, 1480 Tubize", DateInscription = today },
            });
            var id = (await users.FindByEmailAsync(email))!.Id;
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Abonnements.Add(new Abonnement
            {
                ClientId = id,
                Formule = new Formule { ActiviteId = seance.ActiviteId, Nom = "10 séances", NbSeances = 10, ValiditeSemaines = 5, Prix = 105, ValableDes = today },
                AcheteLe = factory.Clock.GetUtcNow(),
                DateDebut = today.AddDays(-7),
                DateFin = today.AddDays(30),
                NbSeances = 10,
                PrixPaye = 105,
                Statut = StatutAbonnement.Actif,
            });
            await db.SaveChangesAsync();
        }
        var http = await SignInAsync(email);
        Assert.Equal(HttpStatusCode.Created, (await http.PostAsJsonAsync("/reservations", new { seanceId = seance.Id })).StatusCode);
        return (http, email);
    }

    private async Task<Seance> NewSeanceAsync(double inDays = 2)
    {
        // Whole seconds: PostgreSQL keeps microseconds, .NET ticks would not compare equal.
        var debut = DateTimeOffset.FromUnixTimeSeconds(factory.Clock.GetUtcNow().AddDays(inDays).ToUnixTimeSeconds());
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
        return seance;
    }

    private static Task<HttpResponseMessage> Cancel(HttpClient http, long seanceId, string motif = "chlore", string? precision = null) =>
        http.PostAsJsonAsync($"/seances/{seanceId}/annulation", new { motif, precision });

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task Admin_cancels_a_session_gives_credits_back_and_emails_the_booked_clients()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var seance = await NewSeanceAsync();
        var (first, firstEmail) = await NewBookedClientAsync(seance);
        var (_, secondEmail) = await NewBookedClientAsync(seance);
        Assert.Equal(9, (await first.GetFromJsonAsync<AbonnementResponse[]>("/abonnements"))!.Single().SeancesRestantes);
        Assert.Contains("confirmée", (await factory.Emails.NextAsync(firstEmail)).Subject);
        Assert.Contains("confirmée", (await factory.Emails.NextAsync(secondEmail)).Subject);

        var response = await Cancel(admin, seance.Id, "autre", "Panne de chauffage");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(2, (await response.Content.ReadFromJsonAsync<AnnulationResponse>())!.InscritsPrevenus);

        var email = await factory.Emails.NextAsync(firstEmail);
        Assert.Contains("annulée", email.Subject);
        Assert.Contains("Panne de chauffage", email.TextBody);
        await factory.Emails.NextAsync(secondEmail);

        var card = (await first.GetFromJsonAsync<AbonnementResponse[]>("/abonnements"))!.Single();
        Assert.Equal(10, card.SeancesRestantes);
        Assert.Equal(await OpenDays.AfterAsync(factory, Brussels.Today(factory.Clock).AddDays(30), 7), card.DateFin);
        Assert.True(Assert.Single((await first.GetFromJsonAsync<MyReservation[]>("/reservations"))!).SeanceAnnulee);
        Assert.True((await first.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!.Annulee);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal("Panne de chauffage", await db.Seances.Where(s => s.Id == seance.Id).Select(s => s.MotifAnnulation).SingleAsync());
    }

    [Fact]
    public async Task Cancelled_or_started_session_cannot_be_cancelled()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var seance = await NewSeanceAsync();
        Assert.Equal(HttpStatusCode.OK, (await Cancel(admin, seance.Id)).StatusCode);

        var again = await Cancel(admin, seance.Id);
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
        Assert.Equal(ErrorCodes.SessionClosed, await Code(again));

        var started = await Cancel(admin, (await NewSeanceAsync(inDays: -0.01)).Id);
        Assert.Equal(HttpStatusCode.Conflict, started.StatusCode);
        Assert.Equal(ErrorCodes.SessionClosed, await Code(started));

        Assert.Equal(HttpStatusCode.NotFound, (await Cancel(admin, long.MaxValue)).StatusCode);
    }

    [Theory]
    [InlineData("autre", null)]
    [InlineData("autre", "   ")]
    [InlineData("meteo", null)]
    public async Task Reason_is_required(string motif, string? precision)
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var seance = await NewSeanceAsync();

        var response = await Cancel(admin, seance.Id, motif, precision);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
    }

    [Fact]
    public async Task Only_admins_cancel_a_session()
    {
        var seance = await NewSeanceAsync();
        var (client, _) = await NewBookedClientAsync(seance);

        Assert.Equal(HttpStatusCode.Forbidden, (await Cancel(await NewEmployeeAsync(RoleEmploye.Accueil), seance.Id)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Cancel(client, seance.Id)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Cancel(factory.CreateClient(), seance.Id)).StatusCode);
    }
}
