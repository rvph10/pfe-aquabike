using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.ListeAttente;
using Kineline.Api.Features.Reservations;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public partial class WaitingListTests(ApiFactory factory)
{
    private record TestClient(HttpClient Http, string Email, Guid Id);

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

    private async Task<HttpClient> NewAdminAsync()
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
                Employe = new Employe { Role = RoleEmploye.Admin },
            });
        }
        return await SignInAsync(email);
    }

    // A client with a 10-session pass for the session's activity, unless `withPass` is false.
    private async Task<TestClient> NewClientAsync(Seance seance, bool withPass = true)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var today = Brussels.Today(factory.Clock);
        Guid id;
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
            id = (await users.FindByEmailAsync(email))!.Id;
            if (withPass)
            {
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
        }
        return new TestClient(await SignInAsync(email), email, id);
    }

    private async Task<TestClient> NewBookedClientAsync(Seance seance)
    {
        var client = await NewClientAsync(seance);
        Assert.Equal(HttpStatusCode.Created, (await client.Http.PostAsJsonAsync("/reservations", new { seanceId = seance.Id })).StatusCode);
        return client;
    }

    // `sameActivityAs`: the clients' passes for that session's activity are valid here too.
    private async Task<Seance> NewSeanceAsync(short capacite = 1, TimeSpan? inTime = null, Seance? sameActivityAs = null)
    {
        // Whole seconds: PostgreSQL keeps microseconds, .NET ticks would not compare equal.
        var debut = DateTimeOffset.FromUnixTimeSeconds(factory.Clock.GetUtcNow().Add(inTime ?? TimeSpan.FromDays(2)).ToUnixTimeSeconds());
        var seance = new Seance
        {
            ActiviteId = sameActivityAs?.ActiviteId ?? 0,
            Activite = sameActivityAs is null ? new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = capacite } : null!,
            Debut = debut,
            Fin = debut.AddMinutes(45),
            Capacite = capacite,
            LimiteAnnulation = debut.AddHours(-1),
            Statut = StatutSeance.Planifiee,
        };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Seances.Add(seance);
        await db.SaveChangesAsync();
        return seance;
    }

    private static Task<HttpResponseMessage> Join(TestClient client, Seance seance) =>
        client.Http.PostAsync($"/seances/{seance.Id}/liste-attente", null);

    private static async Task CancelBookingAsync(TestClient client)
    {
        var reservation = Assert.Single((await client.Http.GetFromJsonAsync<MyReservation[]>("/reservations"))!);
        Assert.Equal(HttpStatusCode.NoContent, (await client.Http.DeleteAsync($"/reservations/{reservation.Id}")).StatusCode);
    }

    // The token at the end of the email link.
    private async Task<string> NextOfferAsync(TestClient client)
    {
        var email = await factory.Emails.NextAsync(client.Email);
        Assert.Contains("place se libère", email.Subject);
        return OfferLink().Match(email.TextBody).Groups[1].Value;
    }

    private async Task AssertNoEmailAsync(TestClient client) =>
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(client.Email, TimeSpan.FromMilliseconds(300)));

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    private async Task<StatutAttente> StatutOf(TestClient client, Seance seance)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.InscriptionsAttente
            .Where(i => i.ClientId == client.Id && i.SeanceId == seance.Id)
            .OrderByDescending(i => i.Id)
            .Select(i => i.Statut)
            .FirstAsync();
    }

    [GeneratedRegex(@"/place/(\S+)")]
    private static partial Regex OfferLink();

    [Fact]
    public async Task Client_joins_a_full_session_sees_their_position_and_leaves()
    {
        var seance = await NewSeanceAsync();
        await NewBookedClientAsync(seance);
        var first = await NewClientAsync(seance);
        var second = await NewClientAsync(seance);

        var joined = await Join(first, seance);
        Assert.Equal(HttpStatusCode.Created, joined.StatusCode);
        Assert.Equal(1, (await joined.Content.ReadFromJsonAsync<WaitingPosition>())!.Position);
        Assert.Equal(2, (await (await Join(second, seance)).Content.ReadFromJsonAsync<WaitingPosition>())!.Position);
        Assert.Equal(ErrorCodes.AlreadyWaiting, await Code(await Join(first, seance)));

        var view = (await second.Http.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!;
        Assert.Equal(2, view.PositionAttente);
        Assert.Equal(0, view.PlacesLibres);

        Assert.Equal(HttpStatusCode.NoContent, (await first.Http.DeleteAsync($"/seances/{seance.Id}/liste-attente")).StatusCode);
        Assert.Equal(1, (await second.Http.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!.PositionAttente);
        Assert.Null((await first.Http.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!.PositionAttente);
        Assert.Equal(HttpStatusCode.NotFound, (await first.Http.DeleteAsync($"/seances/{seance.Id}/liste-attente")).StatusCode);
    }

    [Fact]
    public async Task Joining_is_refused_with_free_places_after_booking_without_credit_or_just_before_the_start()
    {
        var seance = await NewSeanceAsync(capacite: 2);
        var booked = await NewBookedClientAsync(seance);
        var other = await NewClientAsync(seance);
        Assert.Equal(ErrorCodes.SessionNotFull, await Code(await Join(other, seance)));

        await other.Http.PostAsJsonAsync("/reservations", new { seanceId = seance.Id });
        Assert.Equal(ErrorCodes.AlreadyBooked, await Code(await Join(booked, seance)));
        Assert.Equal(ErrorCodes.NoCredit, await Code(await Join(await NewClientAsync(seance, withPass: false), seance)));

        var soon = await NewSeanceAsync(inTime: TimeSpan.FromMinutes(10));
        await NewBookedClientAsync(soon);
        Assert.Equal(ErrorCodes.SessionClosed, await Code(await Join(await NewClientAsync(soon), soon)));
    }

    [Fact]
    public async Task A_cancelled_booking_is_offered_to_the_first_waiting_client_who_confirms_it()
    {
        var seance = await NewSeanceAsync();
        var booked = await NewBookedClientAsync(seance);
        var first = await NewClientAsync(seance);
        var second = await NewClientAsync(seance);
        await Join(first, seance);
        await Join(second, seance);

        await CancelBookingAsync(booked);
        var jeton = await NextOfferAsync(first);
        await AssertNoEmailAsync(second);

        // The place is held: nobody else can book it, the client it is offered to can.
        var latecomer = await NewClientAsync(seance);
        Assert.Equal(ErrorCodes.SessionFull, await Code(await latecomer.Http.PostAsJsonAsync("/reservations", new { seanceId = seance.Id })));
        Assert.Equal(0, (await latecomer.Http.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!.PlacesLibres);
        Assert.Equal(1, (await first.Http.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!.PlacesLibres);

        var link = first.Http;
        var offer = (await link.GetFromJsonAsync<OffreResponse>($"/liste-attente/offres/{jeton}"))!;
        Assert.Equal("ouverte", offer.Statut);
        Assert.Equal(10, offer.Credit!.SeancesRestantes);

        Assert.Equal(HttpStatusCode.Created, (await link.PostAsync($"/liste-attente/offres/{jeton}/confirmer", null)).StatusCode);
        Assert.Single((await first.Http.GetFromJsonAsync<MyReservation[]>("/reservations"))!);
        Assert.Equal(9, (await first.Http.GetFromJsonAsync<AbonnementResponse[]>("/abonnements"))!.Single().SeancesRestantes);
        Assert.Equal("confirmee", (await link.GetFromJsonAsync<OffreResponse>($"/liste-attente/offres/{jeton}"))!.Statut);
        Assert.Equal(ErrorCodes.OfferClosed, await Code(await link.PostAsync($"/liste-attente/offres/{jeton}/confirmer", null)));
        await AssertNoEmailAsync(second);
    }

    [Fact]
    public async Task The_email_link_works_only_for_the_client_it_was_sent_to()
    {
        var seance = await NewSeanceAsync();
        var booked = await NewBookedClientAsync(seance);
        var first = await NewClientAsync(seance);
        await Join(first, seance);
        await CancelBookingAsync(booked);
        var jeton = await NextOfferAsync(first);
        var other = await NewClientAsync(seance);
        var anonymous = factory.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync($"/liste-attente/offres/{jeton}")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.PostAsync($"/liste-attente/offres/{jeton}/confirmer", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.PostAsync($"/liste-attente/offres/{jeton}/refuser", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.Http.GetAsync($"/liste-attente/offres/{jeton}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.Http.PostAsync($"/liste-attente/offres/{jeton}/confirmer", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.Http.PostAsync($"/liste-attente/offres/{jeton}/refuser", null)).StatusCode);

        Assert.Equal(StatutAttente.Notifiee, await StatutOf(first, seance));
        Assert.Empty((await other.Http.GetFromJsonAsync<MyReservation[]>("/reservations"))!);
    }

    [Fact]
    public async Task The_app_lists_the_clients_waiting_lists_and_takes_a_place_offered()
    {
        var seance = await NewSeanceAsync();
        var booked = await NewBookedClientAsync(seance);
        var first = await NewClientAsync(seance);
        var second = await NewClientAsync(seance);
        await Join(first, seance);
        await Join(second, seance);

        var waiting = Assert.Single((await second.Http.GetFromJsonAsync<MaListeAttente[]>("/liste-attente"))!);
        Assert.Equal((seance.Id, "en_attente", (int?)2, (DateTimeOffset?)null), (waiting.SeanceId, waiting.Statut, waiting.Position, waiting.ExpireLe));
        Assert.Equal(ErrorCodes.OfferClosed, await Code(await first.Http.PostAsync($"/seances/{seance.Id}/liste-attente/confirmer", null)));

        await CancelBookingAsync(booked);
        await NextOfferAsync(first);
        var offered = Assert.Single((await first.Http.GetFromJsonAsync<MaListeAttente[]>("/liste-attente"))!);
        Assert.Equal("place_proposee", offered.Statut);
        Assert.Null(offered.Position);
        Assert.NotNull(offered.ExpireLe);
        Assert.Equal(1, Assert.Single((await second.Http.GetFromJsonAsync<MaListeAttente[]>("/liste-attente"))!).Position);

        Assert.Equal(HttpStatusCode.Created, (await first.Http.PostAsync($"/seances/{seance.Id}/liste-attente/confirmer", null)).StatusCode);
        Assert.Single((await first.Http.GetFromJsonAsync<MyReservation[]>("/reservations"))!);
        Assert.Empty((await first.Http.GetFromJsonAsync<MaListeAttente[]>("/liste-attente"))!);
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/liste-attente")).StatusCode);
    }

    [Fact]
    public async Task A_refused_offer_goes_to_the_next_client()
    {
        var seance = await NewSeanceAsync();
        var booked = await NewBookedClientAsync(seance);
        var first = await NewClientAsync(seance);
        var second = await NewClientAsync(seance);
        await Join(first, seance);
        await Join(second, seance);
        await CancelBookingAsync(booked);
        var jeton = await NextOfferAsync(first);

        var link = first.Http;
        Assert.Equal(HttpStatusCode.NoContent, (await link.PostAsync($"/liste-attente/offres/{jeton}/refuser", null)).StatusCode);
        await NextOfferAsync(second);
        Assert.Equal("refusee", (await link.GetFromJsonAsync<OffreResponse>($"/liste-attente/offres/{jeton}"))!.Statut);
        Assert.Equal(ErrorCodes.OfferClosed, await Code(await link.PostAsync($"/liste-attente/offres/{jeton}/refuser", null)));
    }

    [Fact]
    public async Task An_unanswered_offer_expires_and_goes_to_the_next_client()
    {
        var seance = await NewSeanceAsync();
        var booked = await NewBookedClientAsync(seance);
        var first = await NewClientAsync(seance);
        var second = await NewClientAsync(seance);
        await Join(first, seance);
        await Join(second, seance);
        await CancelBookingAsync(booked);
        var jeton = await NextOfferAsync(first);

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = factory.Clock.GetUtcNow();
            await db.InscriptionsAttente
                .Where(i => i.ClientId == first.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(i => i.ExpireLe, now.AddMinutes(-1)));
        }
        var link = first.Http;
        Assert.Equal("expiree", (await link.GetFromJsonAsync<OffreResponse>($"/liste-attente/offres/{jeton}"))!.Statut);
        Assert.Equal(ErrorCodes.OfferClosed, await Code(await link.PostAsync($"/liste-attente/offres/{jeton}/confirmer", null)));

        await factory.Services.GetRequiredService<WaitingListExpiration>().RunAsync(CancellationToken.None);
        Assert.Equal(StatutAttente.Expiree, await StatutOf(first, seance));
        Assert.Contains("n'a pas été confirmée à temps", (await factory.Emails.NextAsync(first.Email)).TextBody);
        await NextOfferAsync(second);
    }

    [Fact]
    public async Task An_offer_stays_open_without_credit_until_the_client_buys_a_pass()
    {
        var seance = await NewSeanceAsync();
        var booked = await NewBookedClientAsync(seance);
        var waiting = await NewClientAsync(seance);
        await Join(waiting, seance);
        await CancelBookingAsync(booked);
        var jeton = await NextOfferAsync(waiting);

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Abonnements
                .Where(a => a.ClientId == waiting.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(a => a.Statut, StatutAbonnement.Expire));
        }
        var link = waiting.Http;
        var offer = (await link.GetFromJsonAsync<OffreResponse>($"/liste-attente/offres/{jeton}"))!;
        Assert.Equal("ouverte", offer.Statut);
        Assert.Null(offer.Credit);
        Assert.Equal(ErrorCodes.NoCredit, await Code(await link.PostAsync($"/liste-attente/offres/{jeton}/confirmer", null)));
        Assert.Equal(StatutAttente.Notifiee, await StatutOf(waiting, seance));
    }

    [Fact]
    public async Task Deactivating_a_client_offers_their_places_and_removes_them_from_the_lists()
    {
        var seance = await NewSeanceAsync();
        var booked = await NewBookedClientAsync(seance);
        var waiting = await NewClientAsync(seance);
        await Join(waiting, seance);
        var other = await NewSeanceAsync(inTime: TimeSpan.FromDays(3), sameActivityAs: seance);
        await NewBookedClientAsync(other);
        Assert.Equal(HttpStatusCode.Created, (await Join(booked, other)).StatusCode);

        var admin = await NewAdminAsync();
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync($"/clients/{booked.Id}/actif", new { actif = false })).StatusCode);

        await NextOfferAsync(waiting);
        Assert.Equal(StatutAttente.Retiree, await StatutOf(booked, other));
    }

    [Fact]
    public async Task A_cancelled_session_closes_its_list()
    {
        var seance = await NewSeanceAsync(capacite: 2);
        var booked = await NewBookedClientAsync(seance);
        await NewBookedClientAsync(seance);
        var offered = await NewClientAsync(seance);
        var waiting = await NewClientAsync(seance);
        await Join(offered, seance);
        await Join(waiting, seance);
        await CancelBookingAsync(booked);
        var jeton = await NextOfferAsync(offered);

        var admin = await NewAdminAsync();
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync($"/seances/{seance.Id}/annulation", new { motif = "chlore" })).StatusCode);
        var link = offered.Http;
        Assert.Equal("annulee", (await link.GetFromJsonAsync<OffreResponse>($"/liste-attente/offres/{jeton}"))!.Statut);
        Assert.Equal(ErrorCodes.SessionClosed, await Code(await link.PostAsync($"/liste-attente/offres/{jeton}/confirmer", null)));

        await factory.Services.GetRequiredService<WaitingListExpiration>().RunAsync(CancellationToken.None);
        Assert.Equal(StatutAttente.Expiree, await StatutOf(offered, seance));
        Assert.Equal(StatutAttente.Expiree, await StatutOf(waiting, seance));
        Assert.Contains("annulée", (await factory.Emails.NextAsync(offered.Email)).Subject);
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(offered.Email, TimeSpan.FromMilliseconds(300)));
    }

    [Fact]
    public async Task An_unknown_token_is_not_found()
    {
        var link = (await NewClientAsync(await NewSeanceAsync())).Http;
        Assert.Equal(HttpStatusCode.NotFound, (await link.GetAsync("/liste-attente/offres/inconnu")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await link.PostAsync("/liste-attente/offres/inconnu/confirmer", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await link.PostAsync("/liste-attente/offres/inconnu/refuser", null)).StatusCode);
    }
}
