using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Achats;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Clients;
using Kineline.Api.Features.Formules;
using Kineline.Api.Features.Reservations;
using Kineline.Api.Features.Ventes;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class FrontDeskTests(ApiFactory factory)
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

    private async Task<HttpClient> NewFrontDeskAsync(RoleEmploye role = RoleEmploye.Accueil)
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

    private static object NewClient(string nom, string? email = null, bool consentement = true) => new
    {
        nom,
        prenom = "Jeanine",
        dateNaissance = "1951-05-02",
        telephone = "02 355 00 00",
        adresse = "Avenue de Mons 3, 1480 Tubize",
        email,
        consentement,
    };

    private static async Task<ClientSummary> CreateAsync(HttpClient http, object client) =>
        (await (await http.PostAsJsonAsync("/clients", client)).Content.ReadFromJsonAsync<ClientSummary>())!;

    private static async Task<FormuleResponse[]> FormulesAsync(HttpClient http) =>
        [.. (await http.GetFromJsonAsync<ActiviteFormules[]>("/formules"))!.SelectMany(a => a.Formules)];

    private async Task<Seance> NewSeanceAsync(long activiteId, double inDays)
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
        return seance;
    }

    private async Task<long> ActiviteOfAsync(long formuleId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.Formules.Where(f => f.Id == formuleId).Select(f => f.ActiviteId).SingleAsync();
    }

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task Front_desk_creates_a_client_without_email_and_finds_them()
    {
        var http = await NewFrontDeskAsync();
        var nom = $"Lambert{Guid.NewGuid():N}"[..20];

        var response = await http.PostAsJsonAsync("/clients", NewClient(nom));

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var created = (await response.Content.ReadFromJsonAsync<ClientSummary>())!;
        Assert.True(created.SansCompte);

        var byName = (await http.GetFromJsonAsync<ClientSummary[]>($"/clients?q=jeanine {nom.ToLowerInvariant()}"))!;
        Assert.Equal(created.Id, Assert.Single(byName).Id);
        var byBirth = (await http.GetFromJsonAsync<ClientSummary[]>("/clients?q=02/05/1951"))!;
        Assert.Contains(byBirth, c => c.Id == created.Id);

        var detail = (await http.GetFromJsonAsync<ClientDetail>($"/clients/{created.Id}"))!;
        Assert.Null(detail.Email);
        Assert.Equal("02 355 00 00", detail.Telephone);
        Assert.Equal("Avenue de Mons 3, 1480 Tubize", detail.Adresse);
        Assert.Empty(detail.Abonnements);
    }

    [Fact]
    public async Task Search_ignores_accents()
    {
        var http = await NewFrontDeskAsync();
        var suffix = Guid.NewGuid().ToString("N")[..10];
        var created = await CreateAsync(http, NewClient($"Lemaître{suffix}"));

        var plain = (await http.GetFromJsonAsync<ClientSummary[]>($"/clients?q=lemaitre{suffix}"))!;
        var accented = (await http.GetFromJsonAsync<ClientSummary[]>($"/clients?q=LÉMAÎTRE{suffix} jéanine"))!;

        Assert.Equal(created.Id, Assert.Single(plain).Id);
        Assert.Equal(created.Id, Assert.Single(accented).Id);
    }

    [Fact]
    public async Task Client_created_with_an_email_signs_in_with_the_client_role()
    {
        var http = await NewFrontDeskAsync();
        var email = $"{Guid.NewGuid():N}@example.com";

        await CreateAsync(http, NewClient("Peeters", email.ToUpperInvariant()));

        var client = await SignInAsync(email);
        var me = await client.GetFromJsonAsync<JsonElement>("/me");
        Assert.Contains("client", me.GetProperty("roles").EnumerateArray().Select(r => r.GetString()));
    }

    [Fact]
    public async Task Email_of_an_existing_client_is_refused()
    {
        var http = await NewFrontDeskAsync();
        var email = $"{Guid.NewGuid():N}@example.com";
        await CreateAsync(http, NewClient("Peeters", email));

        var response = await http.PostAsJsonAsync("/clients", NewClient("Janssens", email));

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(ErrorCodes.EmailTaken, await Code(response));
    }

    [Fact]
    public async Task Client_without_consent_is_refused()
    {
        var http = await NewFrontDeskAsync();

        var response = await http.PostAsJsonAsync("/clients", NewClient("Peeters", consentement: false));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Front_desk_cannot_register_a_minor()
    {
        var http = await NewFrontDeskAsync();
        var minor = new
        {
            nom = "Peeters",
            prenom = "Jeanine",
            dateNaissance = Brussels.Today(factory.Clock).AddYears(-18).AddDays(1),
            adresse = "Avenue de Mons 3, 1480 Tubize",
            consentement = true,
        };

        var response = await http.PostAsJsonAsync("/clients", minor);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Clients_cannot_use_the_front_desk_routes()
    {
        var client = await SignInAsync($"{Guid.NewGuid():N}@example.com");
        await client.PutAsJsonAsync("/me/profile", new
        {
            nom = "Peeters",
            prenom = "Lucas",
            dateNaissance = "1994-03-12",
            adresse = "Rue de la Station 12, 1480 Tubize",
        });

        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/clients?q=lambert")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/ventes", new { clientId = Guid.NewGuid(), formuleId = 1, moyen = "especes" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await client.PostAsJsonAsync($"/clients/{Guid.NewGuid()}/reservations", new { seanceId = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/clients?q=lambert")).StatusCode);
    }

    [Fact]
    public async Task Sale_activates_the_pass_and_records_the_payment()
    {
        var http = await NewFrontDeskAsync();
        var client = await CreateAsync(http, NewClient("Lambert"));
        var formule = (await FormulesAsync(http)).First(f => f.NbSeances == 10);

        var response = await http.PostAsJsonAsync("/ventes", new { clientId = client.Id, formuleId = formule.Id, moyen = "especes" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var sale = (await response.Content.ReadFromJsonAsync<VenteResponse>())!;
        Assert.Equal("actif", sale.Statut);

        var card = Assert.Single((await http.GetFromJsonAsync<ClientDetail>($"/clients/{client.Id}"))!.Abonnements);
        Assert.Equal("actif", card.Statut);
        Assert.Equal(10, card.SeancesRestantes);
        Assert.Null(card.DateDebut);
        Assert.Equal(formule.Prix, card.Paiement!.Montant);
        Assert.Equal("especes", card.Paiement.Moyen);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var paiement = await db.Paiements.SingleAsync(p => p.AbonnementId == sale.AbonnementId);
        Assert.Equal(StatutPaiement.Valide, paiement.Statut);
        Assert.NotNull(paiement.EncaissePar);
    }

    [Fact]
    public async Task Second_pass_sold_for_an_activity_waits_its_turn()
    {
        var http = await NewFrontDeskAsync();
        var client = await CreateAsync(http, NewClient("Lambert"));
        var formule = (await FormulesAsync(http)).First(f => f.NbSeances == 10);
        var sale = new { clientId = client.Id, formuleId = formule.Id, moyen = "especes" };
        Assert.Equal(HttpStatusCode.OK, (await http.PostAsJsonAsync("/ventes", sale)).StatusCode);

        var second = await http.PostAsJsonAsync("/ventes", sale);

        Assert.Equal("en_file", (await second.Content.ReadFromJsonAsync<VenteResponse>())!.Statut);
        var cards = (await http.GetFromJsonAsync<ClientDetail>($"/clients/{client.Id}"))!.Abonnements;
        Assert.Equal(["actif", "en_file"], cards.Select(c => c.Statut));
    }

    [Fact]
    public async Task Client_record_lists_coming_sessions_only()
    {
        var http = await NewFrontDeskAsync();
        var client = await CreateAsync(http, NewClient("Lambert"));
        var formule = (await FormulesAsync(http)).First(f => f.NbSeances == 10);
        var sale = (await (await http.PostAsJsonAsync("/ventes", new { clientId = client.Id, formuleId = formule.Id, moyen = "qr_code" }))
            .Content.ReadFromJsonAsync<VenteResponse>())!;

        Seance NewSeance(double inDays)
        {
            var debut = DateTimeOffset.FromUnixTimeSeconds(factory.Clock.GetUtcNow().AddDays(inDays).ToUnixTimeSeconds());
            return new Seance
            {
                Activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16 },
                Debut = debut,
                Fin = debut.AddMinutes(45),
                Capacite = 16,
                LimiteAnnulation = debut.AddHours(-6),
                Statut = StatutSeance.Planifiee,
            };
        }
        var past = NewSeance(-2);
        var coming = NewSeance(2);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            foreach (var seance in new[] { past, coming })
            {
                db.Reservations.Add(new Reservation
                {
                    ClientId = client.Id,
                    Seance = seance,
                    AbonnementId = sale.AbonnementId,
                    Statut = StatutReservation.Confirmee,
                    ReserveeLe = factory.Clock.GetUtcNow(),
                });
            }
            await db.SaveChangesAsync();
        }

        var detail = (await http.GetFromJsonAsync<ClientDetail>($"/clients/{client.Id}"))!;

        var booking = Assert.Single(detail.Reservations);
        Assert.Equal(coming.Debut, booking.Debut);
        Assert.Equal("qr_code", Assert.Single(detail.Abonnements).Paiement!.Moyen);
    }

    [Fact]
    public async Task Sale_emails_the_receipt_to_a_client_with_an_email()
    {
        var http = await NewFrontDeskAsync();
        var email = $"{Guid.NewGuid():N}@example.com";
        var client = await CreateAsync(http, NewClient("Lambert", email));
        var formule = (await FormulesAsync(http)).First(f => f.NbSeances == 10);

        await http.PostAsJsonAsync("/ventes", new { clientId = client.Id, formuleId = formule.Id, moyen = "qr_code" });

        var receipt = await factory.Emails.NextAsync(email);
        Assert.StartsWith("Kineline : paiement confirmé", receipt.Subject);
        Assert.Contains("à l'accueil, par QR code", receipt.TextBody);
        Assert.Contains(formule.Nom, receipt.TextBody);
        Assert.Contains("Au nom de Jeanine Lambert", receipt.TextBody);
    }

    [Fact]
    public async Task Sale_with_an_unknown_payment_method_is_refused()
    {
        var http = await NewFrontDeskAsync();
        var client = await CreateAsync(http, NewClient("Lambert"));
        var formule = (await FormulesAsync(http)).First();

        var response = await http.PostAsJsonAsync("/ventes", new { clientId = client.Id, formuleId = formule.Id, moyen = "carte" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Front_desk_books_for_a_client_without_email_and_the_secretary_cancels()
    {
        var http = await NewFrontDeskAsync();
        var client = await CreateAsync(http, NewClient("Lambert"));
        var formule = (await FormulesAsync(http)).First(f => f.NbSeances == 10);
        await http.PostAsJsonAsync("/ventes", new { clientId = client.Id, formuleId = formule.Id, moyen = "especes" });
        var seance = await NewSeanceAsync(await ActiviteOfAsync(formule.Id), inDays: 2);

        var booked = await http.PostAsJsonAsync($"/clients/{client.Id}/reservations", new { seanceId = seance.Id });

        Assert.Equal(HttpStatusCode.Created, booked.StatusCode);
        var reservation = (await booked.Content.ReadFromJsonAsync<ReservationResponse>())!;
        var detail = (await http.GetFromJsonAsync<ClientDetail>($"/clients/{client.Id}"))!;
        Assert.Equal(seance.Id, Assert.Single(detail.Reservations).SeanceId);
        Assert.Equal(9, Assert.Single(detail.Abonnements).SeancesRestantes);

        var secretary = await NewFrontDeskAsync(RoleEmploye.Secretaire);
        var cancelled = await secretary.DeleteAsync($"/clients/{client.Id}/reservations/{reservation.Id}");

        Assert.Equal(HttpStatusCode.NoContent, cancelled.StatusCode);
        detail = (await http.GetFromJsonAsync<ClientDetail>($"/clients/{client.Id}"))!;
        Assert.Empty(detail.Reservations);
        Assert.Equal(10, Assert.Single(detail.Abonnements).SeancesRestantes);
    }

    [Fact]
    public async Task Front_desk_cannot_book_for_a_client_without_a_pass()
    {
        var http = await NewFrontDeskAsync();
        var client = await CreateAsync(http, NewClient("Lambert"));
        var formule = (await FormulesAsync(http)).First();
        var seance = await NewSeanceAsync(await ActiviteOfAsync(formule.Id), inDays: 3.5);

        var response = await http.PostAsJsonAsync($"/clients/{client.Id}/reservations", new { seanceId = seance.Id });

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(ErrorCodes.NoCredit, await Code(response));
    }

    [Fact]
    public async Task Trial_is_sold_once_per_client()
    {
        var http = await NewFrontDeskAsync();
        var client = await CreateAsync(http, NewClient("Lambert"));
        var essai = new Formule
        {
            Activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16 },
            Nom = "Essai",
            NbSeances = 1,
            ValiditeSemaines = 2,
            Prix = 10,
            EstEssai = true,
            ValableDes = Brussels.Today(factory.Clock),
        };
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Formules.Add(essai);
            await db.SaveChangesAsync();
        }
        var sale = new { clientId = client.Id, formuleId = essai.Id, moyen = "especes" };
        Assert.Equal(HttpStatusCode.OK, (await http.PostAsJsonAsync("/ventes", sale)).StatusCode);

        var again = await http.PostAsJsonAsync("/ventes", sale);

        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
        Assert.Equal(ErrorCodes.TrialAlreadyUsed, await Code(again));
    }
}
