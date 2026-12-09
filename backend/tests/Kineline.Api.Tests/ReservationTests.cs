using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Planning;
using Kineline.Api.Features.Reservations;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class ReservationTests(ApiFactory factory)
{
    private async Task<(HttpClient Http, Guid Id)> NewClientAsync()
    {
        var http = factory.CreateClient();
        var email = $"{Guid.NewGuid():N}@example.com";
        await http.PostAsJsonAsync("/auth/code", new { email });
        var code = await factory.Emails.NextCodeAsync(email);
        var session = (await (await http.PostAsJsonAsync("/auth/verify", new { email, code }))
            .Content.ReadFromJsonAsync<SessionResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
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

        await using var scope = factory.Services.CreateAsyncScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>();
        return (http, (await users.FindByEmailAsync(email))!.Id);
    }

    // A new activity, unless `activiteId` is given.
    private async Task<Seance> NewSeanceAsync(short capacite = 16, double inDays = 2, long? activiteId = null)
    {
        // Whole seconds: PostgreSQL keeps microseconds, .NET ticks would not compare equal.
        var debut = DateTimeOffset.FromUnixTimeSeconds(factory.Clock.GetUtcNow().AddDays(inDays).ToUnixTimeSeconds());
        var seance = new Seance
        {
            Activite = activiteId is null ? new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = capacite } : null!,
            ActiviteId = activiteId ?? 0,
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

    // `started: false` is a pass bought but never used: it has no dates yet.
    private async Task<long> AddPassAsync(Guid clientId, long activiteId, short? seances = 10, int endsInDays = 30, bool started = true)
    {
        var today = Brussels.Today(factory.Clock);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var abonnement = new Abonnement
        {
            ClientId = clientId,
            Formule = new Formule { ActiviteId = activiteId, Nom = "10 séances – 5 semaines", NbSeances = seances, ValiditeSemaines = 5, Prix = 105, ValableDes = today },
            AcheteLe = factory.Clock.GetUtcNow(),
            DateDebut = started ? today.AddDays(-7) : null,
            DateFin = started ? today.AddDays(endsInDays) : null,
            NbSeances = seances,
            PrixPaye = 105,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        return abonnement.Id;
    }

    private static Task<HttpResponseMessage> Book(HttpClient http, long seanceId) =>
        http.PostAsJsonAsync("/reservations", new { seanceId });

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task Booking_uses_a_credit_and_shows_in_the_planning()
    {
        var (http, id) = await NewClientAsync();
        var seance = await NewSeanceAsync();
        await AddPassAsync(id, seance.ActiviteId);

        var before = (await http.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!;
        Assert.Equal(10, before.Credit!.SeancesRestantes);
        Assert.False(before.Reservee);

        var response = await Book(http, seance.Id);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var reservation = (await response.Content.ReadFromJsonAsync<ReservationResponse>())!;
        Assert.Equal(9, reservation.Credit.SeancesRestantes);
        Assert.Equal(seance.LimiteAnnulation, reservation.LimiteAnnulation);

        var mine = (await http.GetFromJsonAsync<PlanningResponse>("/planning"))!.Seances.Single(s => s.Id == seance.Id);
        Assert.True(mine.Reservee);
        Assert.Equal(15, mine.PlacesLibres);

        var visitor = (await factory.CreateClient().GetFromJsonAsync<PlanningResponse>("/planning"))!.Seances.Single(s => s.Id == seance.Id);
        Assert.False(visitor.Reservee);
        Assert.Equal(15, visitor.PlacesLibres);
    }

    [Fact]
    public async Task Booking_emails_a_confirmation_with_the_deadline_and_a_link()
    {
        var (http, id) = await NewClientAsync();
        var seance = await NewSeanceAsync();
        await AddPassAsync(id, seance.ActiviteId);

        Assert.Equal(HttpStatusCode.Created, (await Book(http, seance.Id)).StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>();
        var email = await factory.Emails.NextAsync((await users.FindByIdAsync(id.ToString()))!.Email!);
        Assert.Contains("réservation confirmée", email.Subject);
        Assert.Contains(seance.Activite.Nom, email.Subject);
        Assert.Contains("Bonjour Lucas,", email.TextBody);
        Assert.Contains("Vous pouvez annuler jusqu'au", email.TextBody);
        Assert.Contains($"/seance/{seance.Id}", email.TextBody);
    }

    [Fact]
    public async Task Same_session_cannot_be_booked_twice()
    {
        var (http, id) = await NewClientAsync();
        var seance = await NewSeanceAsync();
        await AddPassAsync(id, seance.ActiviteId);
        await Book(http, seance.Id);

        var response = await Book(http, seance.Id);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(ErrorCodes.AlreadyBooked, await Code(response));
    }

    [Fact]
    public async Task Full_session_cannot_be_booked()
    {
        var seance = await NewSeanceAsync(capacite: 1);
        var (first, firstId) = await NewClientAsync();
        var (second, secondId) = await NewClientAsync();
        await AddPassAsync(firstId, seance.ActiviteId);
        await AddPassAsync(secondId, seance.ActiviteId);
        Assert.Equal(HttpStatusCode.Created, (await Book(first, seance.Id)).StatusCode);

        var response = await Book(second, seance.Id);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(ErrorCodes.SessionFull, await Code(response));
    }

    [Fact]
    public async Task Pass_for_another_activity_gives_no_credit()
    {
        var (http, id) = await NewClientAsync();
        var seance = await NewSeanceAsync();
        var other = await NewSeanceAsync();
        await AddPassAsync(id, other.ActiviteId);

        var response = await Book(http, seance.Id);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(ErrorCodes.NoCredit, await Code(response));
    }

    [Fact]
    public async Task Pass_ending_before_the_session_gives_no_credit()
    {
        var (http, id) = await NewClientAsync();
        var seance = await NewSeanceAsync(inDays: 10);
        await AddPassAsync(id, seance.ActiviteId, endsInDays: 5);

        var response = await Book(http, seance.Id);

        Assert.Equal(ErrorCodes.NoCredit, await Code(response));
    }

    [Fact]
    public async Task First_booking_starts_an_unused_pass()
    {
        var (http, id) = await NewClientAsync();
        var seance = await NewSeanceAsync(inDays: 3);
        var abonnementId = await AddPassAsync(id, seance.ActiviteId, started: false);
        var today = Brussels.Today(factory.Clock);

        Assert.False((await http.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!.Credit!.Demarree);

        var response = await Book(http, seance.Id);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var end = await OpenDays.AfterAsync(factory, today, 35, seance.ActiviteId);
        Assert.Equal(end, (await response.Content.ReadFromJsonAsync<ReservationResponse>())!.Credit.DateFin);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var pass = await db.Abonnements.SingleAsync(a => a.Id == abonnementId);
        Assert.Equal(today, pass.DateDebut);
        Assert.Equal(end, pass.DateFin);
    }

    [Fact]
    public async Task Unused_pass_gives_no_credit_beyond_its_validity()
    {
        var (http, id) = await NewClientAsync();
        var seance = await NewSeanceAsync(inDays: 60);
        await AddPassAsync(id, seance.ActiviteId, started: false);

        var response = await Book(http, seance.Id);

        Assert.Equal(ErrorCodes.NoCredit, await Code(response));
    }

    [Fact]
    public async Task Used_up_pass_gives_no_credit()
    {
        var (http, id) = await NewClientAsync();
        var first = await NewSeanceAsync();
        await AddPassAsync(id, first.ActiviteId, seances: 1);
        Assert.Equal(HttpStatusCode.Created, (await Book(http, first.Id)).StatusCode);
        var second = await NewSeanceAsync(inDays: 3, activiteId: first.ActiviteId);

        var response = await Book(http, second.Id);

        Assert.Equal(ErrorCodes.NoCredit, await Code(response));
    }

    [Fact]
    public async Task Started_session_cannot_be_booked()
    {
        var (http, id) = await NewClientAsync();
        var seance = await NewSeanceAsync(inDays: -0.01);
        await AddPassAsync(id, seance.ActiviteId);

        var response = await Book(http, seance.Id);

        Assert.Equal(ErrorCodes.SessionClosed, await Code(response));
    }

    [Fact]
    public async Task Visitor_cannot_book()
    {
        var seance = await NewSeanceAsync();

        var response = await Book(factory.CreateClient(), seance.Id);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Cancelling_before_the_deadline_gives_the_session_back()
    {
        var (http, id) = await NewClientAsync();
        var seance = await NewSeanceAsync();
        await AddPassAsync(id, seance.ActiviteId);
        var booked = (await (await Book(http, seance.Id)).Content.ReadFromJsonAsync<ReservationResponse>())!;

        var mine = (await http.GetFromJsonAsync<MyReservation[]>("/reservations"))!;
        Assert.Equal(seance.Id, Assert.Single(mine).SeanceId);
        Assert.Equal(9, Assert.Single((await http.GetFromJsonAsync<AbonnementResponse[]>("/abonnements"))!).SeancesRestantes);

        Assert.Equal(HttpStatusCode.NoContent, (await http.DeleteAsync($"/reservations/{booked.Id}")).StatusCode);

        Assert.Empty((await http.GetFromJsonAsync<MyReservation[]>("/reservations"))!);
        Assert.Equal(10, Assert.Single((await http.GetFromJsonAsync<AbonnementResponse[]>("/abonnements"))!).SeancesRestantes);
        Assert.Equal(16, (await http.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!.PlacesLibres);
    }

    [Fact]
    public async Task Session_cancelled_by_the_centre_gives_the_credit_back()
    {
        var (http, id) = await NewClientAsync();
        var seance = await NewSeanceAsync();
        await AddPassAsync(id, seance.ActiviteId);
        await Book(http, seance.Id);

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Seances.Where(s => s.Id == seance.Id)
                .ExecuteUpdateAsync(set => set.SetProperty(s => s.Statut, StatutSeance.Annulee));
        }

        Assert.Equal(10, Assert.Single((await http.GetFromJsonAsync<AbonnementResponse[]>("/abonnements"))!).SeancesRestantes);
        Assert.True(Assert.Single((await http.GetFromJsonAsync<MyReservation[]>("/reservations"))!).SeanceAnnulee);
    }

    [Fact]
    public async Task Cancelling_after_the_deadline_is_refused()
    {
        var (http, id) = await NewClientAsync();
        // Starts in 2 hours: the deadline, 6 hours before, has passed.
        var seance = await NewSeanceAsync(inDays: 2.0 / 24);
        await AddPassAsync(id, seance.ActiviteId);
        var booked = (await (await Book(http, seance.Id)).Content.ReadFromJsonAsync<ReservationResponse>())!;

        var response = await http.DeleteAsync($"/reservations/{booked.Id}");

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(ErrorCodes.CancellationClosed, await Code(response));
    }

    [Fact]
    public async Task Another_client_cannot_cancel_a_booking()
    {
        var (http, id) = await NewClientAsync();
        var seance = await NewSeanceAsync();
        await AddPassAsync(id, seance.ActiviteId);
        var booked = (await (await Book(http, seance.Id)).Content.ReadFromJsonAsync<ReservationResponse>())!;
        var (other, _) = await NewClientAsync();

        Assert.Equal(HttpStatusCode.NotFound, (await other.DeleteAsync($"/reservations/{booked.Id}")).StatusCode);
    }
}
