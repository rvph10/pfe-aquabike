using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Suspensions;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class SuspensionTests(ApiFactory factory)
{
    private static readonly byte[] Pdf = "%PDF-1.4 certificat"u8.ToArray();

    private readonly HttpClient _client = factory.CreateClient();

    // Signs in a new user, completes the profile and returns an access token with the client role.
    private async Task<(Guid UserId, string Token)> SignInAsClient()
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        await _client.PostAsJsonAsync("/auth/code", new { email });
        var code = await factory.Emails.NextCodeAsync(email);
        var verify = await _client.PostAsJsonAsync("/auth/verify", new { email, code });
        var session = (await verify.Content.ReadFromJsonAsync<SessionResponse>())!;

        var profile = new HttpRequestMessage(HttpMethod.Put, "/me/profile")
        {
            Content = JsonContent.Create(new
            {
                nom = "Dubois",
                prenom = "Marie",
                dateNaissance = "1958-04-02",
                adresse = "Rue du Boulet 9, 1480 Tubize",
            }),
        };
        profile.Headers.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        Assert.Equal(HttpStatusCode.NoContent, (await _client.SendAsync(profile)).StatusCode);

        var refreshed = await _client.PostAsJsonAsync("/auth/refresh", new { refreshToken = session.RefreshToken });
        var next = (await refreshed.Content.ReadFromJsonAsync<SessionResponse>())!;

        await using var scope = factory.Services.CreateAsyncScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>();
        return ((await users.FindByEmailAsync(email))!.Id, next.AccessToken);
    }

    private async Task<long> AddCard(Guid clientId, StatutAbonnement statut = StatutAbonnement.Actif, bool started = true)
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
                ValiditeSemaines = 10,
                Prix = 135,
                ValableDes = new DateOnly(2026, 1, 1),
            },
            AcheteLe = factory.Clock.GetUtcNow(),
            DateDebut = started ? new DateOnly(2026, 11, 2) : null,
            DateFin = started ? new DateOnly(2027, 1, 8) : null,
            NbSeances = 7,
            PrixPaye = 135,
            Statut = statut,
        };
        db.Abonnements.Add(card);
        await db.SaveChangesAsync();
        return card.Id;
    }

    private Task<HttpResponseMessage> Send(
        string token,
        long[] cardIds,
        string dateDebut = "2026-12-02",
        string dateFin = "2026-12-15",
        bool consentement = true,
        byte[]? file = null,
        string contentType = "application/pdf")
    {
        var form = new MultipartFormDataContent
        {
            { new StringContent(dateDebut), "dateDebut" },
            { new StringContent(dateFin), "dateFin" },
            { new StringContent(consentement ? "true" : "false"), "consentement" },
        };
        foreach (var cardId in cardIds)
        {
            form.Add(new StringContent(cardId.ToString()), "abonnementIds");
        }
        var content = new ByteArrayContent(file ?? Pdf);
        content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        form.Add(content, "certificat", "certificat.pdf");

        var request = new HttpRequestMessage(HttpMethod.Post, "/suspensions") { Content = form };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return _client.SendAsync(request);
    }

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task Cards_lists_only_the_callers_active_cards()
    {
        var (userId, token) = await SignInAsClient();
        var (otherId, _) = await SignInAsClient();
        var active = await AddCard(userId);
        await AddCard(userId, StatutAbonnement.Expire);
        await AddCard(userId, started: false);
        await AddCard(otherId);

        var request = new HttpRequestMessage(HttpMethod.Get, "/suspensions/cards");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var cards = await (await _client.SendAsync(request)).Content.ReadFromJsonAsync<CardResponse[]>();

        var card = Assert.Single(cards!);
        Assert.Equal(active, card.Id);
        Assert.Equal("10 séances", card.Formule);
        Assert.Equal(new DateOnly(2027, 1, 8), card.DateFin);
    }

    [Fact]
    public async Task Certificate_is_accepted_and_the_card_extended_at_once()
    {
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);

        // 14 days of absence: 2 weeks.
        var response = await Send(token, [cardId], dateDebut: "2026-12-02", dateFin: "2026-12-15");

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var extended = Assert.Single((await response.Content.ReadFromJsonAsync<SuspensionCreated>())!.Cartes);
        Assert.Equal(2, extended.Semaines);
        Assert.Equal(new DateOnly(2027, 1, 22), extended.DateFin);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var suspension = await db.Suspensions.Include(s => s.Justificatif).Include(s => s.Abonnement)
            .SingleAsync(s => s.Id == extended.SuspensionId);
        Assert.Equal(StatutSuspension.Acceptee, suspension.Statut);
        Assert.Equal(new DateOnly(2027, 1, 22), suspension.Abonnement.DateFin);
        Assert.Equal(new DateOnly(2026, 12, 2), suspension.DateDebut);
        Assert.Equal("application/pdf", suspension.Justificatif!.TypeMime);
        Assert.Equal(Pdf, await File.ReadAllBytesAsync(Path.Combine(factory.StoragePath, suspension.Justificatif.CheminFichier)));
    }

    [Fact]
    public async Task Certificate_past_its_date_is_deleted_and_the_suspension_kept()
    {
        var (userId, token) = await SignInAsClient();
        var expired = Assert.Single((await (await Send(token, [await AddCard(userId)])).Content.ReadFromJsonAsync<SuspensionCreated>())!.Cartes);
        var kept = Assert.Single((await (await Send(token, [await AddCard(userId)])).Content.ReadFromJsonAsync<SuspensionCreated>())!.Cartes);
        string expiredFile, keptFile;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var yesterday = Brussels.Today(factory.Clock).AddDays(-1);
            await db.JustificatifsMedicaux.Where(j => j.SuspensionId == expired.SuspensionId)
                .ExecuteUpdateAsync(set => set.SetProperty(j => j.SupprimerApres, yesterday));
            expiredFile = await db.JustificatifsMedicaux.Where(j => j.SuspensionId == expired.SuspensionId).Select(j => j.CheminFichier).SingleAsync();
            keptFile = await db.JustificatifsMedicaux.Where(j => j.SuspensionId == kept.SuspensionId).Select(j => j.CheminFichier).SingleAsync();
        }

        Assert.True(await factory.Services.GetRequiredService<JustificatifPurge>().PurgeAsync(CancellationToken.None) >= 1);

        Assert.False(File.Exists(Path.Combine(factory.StoragePath, expiredFile)));
        Assert.True(File.Exists(Path.Combine(factory.StoragePath, keptFile)));
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var suspension = await db.Suspensions.Include(s => s.Justificatif).SingleAsync(s => s.Id == expired.SuspensionId);
            Assert.Null(suspension.Justificatif);
            Assert.Equal(StatutSuspension.Acceptee, suspension.Statut);
            Assert.True(await db.JustificatifsMedicaux.AnyAsync(j => j.SuspensionId == kept.SuspensionId));
        }
    }

    [Fact]
    public async Task Part_of_a_week_counts_as_a_whole_week()
    {
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);

        var response = await Send(token, [cardId], dateDebut: "2026-12-02", dateFin: "2026-12-10");

        Assert.Equal(2, Assert.Single((await response.Content.ReadFromJsonAsync<SuspensionCreated>())!.Cartes).Semaines);
    }

    [Fact]
    public async Task Card_of_another_client_is_not_found()
    {
        var (_, token) = await SignInAsClient();
        var (otherId, _) = await SignInAsClient();
        var cardId = await AddCard(otherId);

        var response = await Send(token, [cardId]);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal(ErrorCodes.NotFound, await Code(response));
    }

    [Fact]
    public async Task End_date_before_start_date_is_rejected()
    {
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);

        var response = await Send(token, [cardId], dateDebut: "2026-12-15", dateFin: "2026-12-02");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
    }

    [Fact]
    public async Task Request_without_consent_is_rejected()
    {
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);

        var response = await Send(token, [cardId], consentement: false);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
    }

    [Theory]
    [InlineData("text/plain")]
    [InlineData("image/png")]
    public async Task File_that_is_not_a_jpg_png_or_pdf_is_rejected(string contentType)
    {
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);

        var response = await Send(token, [cardId], file: "pas un certificat"u8.ToArray(), contentType: contentType);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
    }

    [Fact]
    public async Task Same_days_cannot_extend_a_card_twice()
    {
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);
        Assert.Equal(HttpStatusCode.Created, (await Send(token, [cardId], dateDebut: "2026-12-02", dateFin: "2026-12-15")).StatusCode);

        var response = await Send(token, [cardId], dateDebut: "2026-12-15", dateFin: "2026-12-20");

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(ErrorCodes.SuspensionOverlap, await Code(response));
    }

    [Fact]
    public async Task Later_illness_extends_the_card_again()
    {
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);
        await Send(token, [cardId], dateDebut: "2026-12-02", dateFin: "2026-12-08");

        var response = await Send(token, [cardId], dateDebut: "2026-12-09", dateFin: "2026-12-15");

        Assert.Equal(new DateOnly(2027, 1, 22), Assert.Single((await response.Content.ReadFromJsonAsync<SuspensionCreated>())!.Cartes).DateFin);
    }

    [Fact]
    public async Task One_request_covers_several_cards()
    {
        var (userId, token) = await SignInAsClient();
        var first = await AddCard(userId);
        var second = await AddCard(userId);

        var response = await Send(token, [first, second]);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var ids = (await response.Content.ReadFromJsonAsync<SuspensionCreated>())!.Cartes.Select(c => c.SuspensionId).ToArray();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var suspensions = await db.Suspensions.Include(s => s.Justificatif).Where(s => ids.Contains(s.Id)).ToListAsync();
        Assert.Equal([first, second], suspensions.Select(s => s.AbonnementId).Order());
        Assert.NotEqual(suspensions[0].Justificatif!.CheminFichier, suspensions[1].Justificatif!.CheminFichier);
    }
}
