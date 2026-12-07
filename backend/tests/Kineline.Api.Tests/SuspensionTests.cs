using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Reservations;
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

    private async Task<string> NewEmployeeEmailAsync(RoleEmploye role, bool actif = true)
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

    private async Task<(Guid Id, HttpClient Http)> NewEmployeeAsync(RoleEmploye role)
    {
        var email = await NewEmployeeEmailAsync(role);
        var http = factory.CreateClient();
        await http.PostAsJsonAsync("/auth/code", new { email });
        var code = await factory.Emails.NextCodeAsync(email);
        var session = (await (await http.PostAsJsonAsync("/auth/verify", new { email, code }))
            .Content.ReadFromJsonAsync<SessionResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        await using var lookup = factory.Services.CreateAsyncScope();
        var id = (await lookup.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().FindByEmailAsync(email))!.Id;
        return (id, http);
    }

    // A client declares 2 weeks of absence on a card ending on 8 January. It still ends then until an admin decides.
    private async Task<(string Email, long SuspensionId)> DeclareAsync()
    {
        var (userId, token) = await SignInAsClient();
        var created = await Send(token, [await AddCard(userId)], dateDebut: "2026-12-02", dateFin: "2026-12-15");
        var suspension = Assert.Single((await created.Content.ReadFromJsonAsync<SuspensionCreated>())!.Cartes).SuspensionId;
        await using var scope = factory.Services.CreateAsyncScope();
        var email = (await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().FindByIdAsync(userId.ToString()))!.Email!;
        return (email, suspension);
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
    public async Task Declaration_waits_for_an_admin_and_leaves_the_card_unchanged()
    {
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);

        // 14 days of absence: 2 weeks.
        var response = await Send(token, [cardId], dateDebut: "2026-12-02", dateFin: "2026-12-15");

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var declared = Assert.Single((await response.Content.ReadFromJsonAsync<SuspensionCreated>())!.Cartes);
        Assert.Equal(2, declared.Semaines);
        Assert.Equal(new DateOnly(2027, 1, 8), declared.DateFin);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var suspension = await db.Suspensions.Include(s => s.Justificatif).Include(s => s.Abonnement)
            .SingleAsync(s => s.Id == declared.SuspensionId);
        Assert.Equal(StatutSuspension.Demandee, suspension.Statut);
        Assert.Null(suspension.DecideeLe);
        Assert.Equal(new DateOnly(2027, 1, 8), suspension.Abonnement.DateFin);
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
            Assert.Equal(StatutSuspension.Demandee, suspension.Statut);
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
    public async Task Later_illness_can_be_declared_while_the_first_waits()
    {
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);
        await Send(token, [cardId], dateDebut: "2026-12-02", dateFin: "2026-12-08");

        var response = await Send(token, [cardId], dateDebut: "2026-12-09", dateFin: "2026-12-15");

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    [Fact]
    public async Task Days_already_accepted_cannot_be_declared_again()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);
        var first = Assert.Single((await (await Send(token, [cardId], dateDebut: "2026-12-02", dateFin: "2026-12-15"))
            .Content.ReadFromJsonAsync<SuspensionCreated>())!.Cartes).SuspensionId;
        await admin.PostAsJsonAsync($"/suspensions/{first}/decision", new { accepter = true, semaines = 2 });

        var response = await Send(token, [cardId], dateDebut: "2026-12-10", dateFin: "2026-12-20");

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(ErrorCodes.SuspensionOverlap, await Code(response));
        Assert.Equal(new DateOnly(2027, 1, 22), (await CardOfAsync(first)).DateFin);
    }

    [Fact]
    public async Task Sessions_in_the_asked_weeks_can_be_booked_only_once_accepted()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (userId, token) = await SignInAsClient();
        var suspensionId = Assert.Single((await (await Send(token, [await AddCard(userId)], dateDebut: "2026-12-02", dateFin: "2026-12-15"))
            .Content.ReadFromJsonAsync<SuspensionCreated>())!.Cartes).SuspensionId;
        long seanceId;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var activiteId = await db.Suspensions.Where(s => s.Id == suspensionId).Select(s => s.Abonnement.Formule.ActiviteId).SingleAsync();
            // 15 January: after the card's end, within the 2 weeks asked for.
            var debut = new DateTimeOffset(2027, 1, 15, 9, 0, 0, TimeSpan.Zero);
            var seance = new Seance
            {
                ActiviteId = activiteId,
                Debut = debut,
                Fin = debut.AddMinutes(45),
                Capacite = 16,
                LimiteAnnulation = debut.AddHours(-6),
                Statut = StatutSeance.Planifiee,
            };
            db.Seances.Add(seance);
            await db.SaveChangesAsync();
            seanceId = seance.Id;
        }
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var whileWaiting = (await client.GetFromJsonAsync<SeanceResponse>($"/seances/{seanceId}"))!.Credit;
        await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 2 });
        var onceAccepted = (await client.GetFromJsonAsync<SeanceResponse>($"/seances/{seanceId}"))!.Credit;

        Assert.Null(whileWaiting);
        Assert.NotNull(onceAccepted);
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

    [Fact]
    public async Task Declaration_is_emailed_to_the_admins_and_secretaries()
    {
        var admin = await NewEmployeeEmailAsync(RoleEmploye.Admin);
        var secretary = await NewEmployeeEmailAsync(RoleEmploye.Secretaire);
        var desk = await NewEmployeeEmailAsync(RoleEmploye.Accueil);
        var former = await NewEmployeeEmailAsync(RoleEmploye.Admin, actif: false);

        await DeclareAsync();

        foreach (var manager in new[] { admin, secretary })
        {
            var email = await factory.Emails.NextAsync(manager);
            Assert.Equal("Kineline : déclaration de maladie de Marie Dubois", email.Subject);
            Assert.Contains("du 2 décembre 2026 au 15 décembre 2026 (2 semaines)", email.TextBody);
            Assert.Contains("(10 séances)", email.TextBody);
            Assert.Contains("/admin/suspensions", email.TextBody);
        }
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(desk, TimeSpan.FromMilliseconds(300)));
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(former, TimeSpan.FromMilliseconds(300)));
    }

    [Fact]
    public async Task Admin_sees_unchecked_declarations_with_their_certificate()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, suspensionId) = await DeclareAsync();

        var demandes = (await admin.GetFromJsonAsync<SuspensionDemande[]>("/suspensions/demandes"))!;
        var certificat = await admin.GetAsync($"/suspensions/{suspensionId}/certificat");

        var demande = Assert.Single(demandes, d => d.Id == suspensionId);
        Assert.Equal("a_traiter", demande.Statut);
        Assert.Equal("Marie Dubois", demande.Client);
        Assert.Equal(2, demande.Semaines);
        Assert.Equal(new DateOnly(2027, 1, 8), demande.FinCarte);
        Assert.Equal("application/pdf", demande.Certificat);
        Assert.Equal("application/pdf", certificat.Content.Headers.ContentType!.MediaType);
        Assert.Equal(Pdf, await certificat.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task Admin_changes_the_weeks_and_the_decision_is_recorded()
    {
        var (adminId, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (email, suspensionId) = await DeclareAsync();

        var response = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 3 });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(new DateOnly(2027, 1, 29), (await response.Content.ReadFromJsonAsync<DecisionResponse>())!.FinCarte);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var suspension = await db.Suspensions.Include(s => s.Justificatif).Include(s => s.Abonnement).SingleAsync(s => s.Id == suspensionId);
            Assert.Equal(StatutSuspension.Acceptee, suspension.Statut);
            Assert.Equal(3, suspension.Semaines);
            Assert.Equal(adminId, suspension.DecideePar);
            Assert.Equal(factory.Clock.GetUtcNow(), suspension.DecideeLe!.Value, TimeSpan.FromMilliseconds(1));
            Assert.Equal(new DateOnly(2027, 1, 29), suspension.Abonnement.DateFin);
            // The certificate is deleted once checked.
            Assert.Null(suspension.Justificatif);
        }
        Assert.Contains("prolongée de 3 semaines, jusqu'au 29 janvier 2027", (await factory.Emails.NextAsync(email)).TextBody);

        var traitees = (await admin.GetFromJsonAsync<SuspensionDemande[]>("/suspensions/demandes?traitees=true"))!;
        var demande = Assert.Single(traitees, d => d.Id == suspensionId);
        Assert.Equal("acceptee", demande.Statut);
        Assert.Equal("Valérie Martin", demande.DecideePar);
        Assert.Null(demande.Certificat);
        Assert.DoesNotContain((await admin.GetFromJsonAsync<SuspensionDemande[]>("/suspensions/demandes"))!, d => d.Id == suspensionId);

        var again = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = false });
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
        Assert.Equal(ErrorCodes.SuspensionDecided, await Code(again));
    }

    [Fact]
    public async Task Refusal_leaves_the_card_unchanged()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (email, suspensionId) = await DeclareAsync();

        var response = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = false });

        Assert.Equal(new DateOnly(2027, 1, 8), (await response.Content.ReadFromJsonAsync<DecisionResponse>())!.FinCarte);
        await using var scope = factory.Services.CreateAsyncScope();
        var suspension = await scope.ServiceProvider.GetRequiredService<AppDbContext>().Suspensions
            .Include(s => s.Abonnement).SingleAsync(s => s.Id == suspensionId);
        Assert.Equal(StatutSuspension.Refusee, suspension.Statut);
        Assert.Equal(0, suspension.Semaines);
        Assert.Equal(new DateOnly(2027, 1, 8), suspension.Abonnement.DateFin);
        var sent = await factory.Emails.NextAsync(email);
        Assert.Contains("refusée", sent.Subject);
        Assert.Contains("reste valable jusqu'au 8 janvier 2027", sent.TextBody);
    }

    [Fact]
    public async Task Accepting_needs_a_duration()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, suspensionId) = await DeclareAsync();

        var response = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 0 });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Only_admins_check_declarations()
    {
        var (_, frontDesk) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var (_, suspensionId) = await DeclareAsync();

        Assert.Equal(HttpStatusCode.Forbidden, (await frontDesk.GetAsync("/suspensions/demandes")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await frontDesk.GetAsync($"/suspensions/{suspensionId}/certificat")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await frontDesk.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = false })).StatusCode);
    }

    [Fact]
    public async Task Decision_without_accept_or_refuse_changes_nothing()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, suspensionId) = await DeclareAsync();

        var noChoice = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { semaines = 3 });
        var noWeeks = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true });
        var tooMany = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 53 });

        Assert.Equal(HttpStatusCode.BadRequest, noChoice.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, noWeeks.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, tooMany.StatusCode);
        var demande = Assert.Single((await admin.GetFromJsonAsync<SuspensionDemande[]>("/suspensions/demandes"))!, d => d.Id == suspensionId);
        Assert.Equal("a_traiter", demande.Statut);
        Assert.Equal(new DateOnly(2027, 1, 8), demande.FinCarte);
    }

    [Fact]
    public async Task Accepting_the_asked_weeks_extends_the_card_from_its_end()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (email, suspensionId) = await DeclareAsync();

        var response = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 2 });

        Assert.Equal(new DateOnly(2027, 1, 22), (await response.Content.ReadFromJsonAsync<DecisionResponse>())!.FinCarte);
        Assert.Contains("validée", (await factory.Emails.NextAsync(email)).Subject);
    }

    [Fact]
    public async Task Accepting_cancels_the_sessions_booked_during_the_illness_and_gives_them_back()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);
        var today = Brussels.Today(factory.Clock);
        long during, after;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var activiteId = await db.Abonnements.Where(a => a.Id == cardId).Select(a => a.Formule.ActiviteId).SingleAsync();
            var seances = new[] { today.AddDays(2), today.AddDays(10) }.Select(day =>
            {
                var debut = Brussels.StartOf(day).AddHours(10);
                return new Seance
                {
                    ActiviteId = activiteId,
                    Debut = debut,
                    Fin = debut.AddMinutes(45),
                    Capacite = 16,
                    LimiteAnnulation = debut.AddHours(-6),
                    Statut = StatutSeance.Planifiee,
                };
            }).ToList();
            db.Seances.AddRange(seances);
            await db.SaveChangesAsync();
            db.Reservations.AddRange(seances.Select(seance => new Reservation
            {
                ClientId = userId,
                SeanceId = seance.Id,
                AbonnementId = cardId,
                Statut = StatutReservation.Confirmee,
                ReserveeLe = factory.Clock.GetUtcNow(),
            }));
            await db.SaveChangesAsync();
            (during, after) = (seances[0].Id, seances[1].Id);
        }
        var created = await Send(token, [cardId], dateDebut: $"{today.AddDays(1):yyyy-MM-dd}", dateFin: $"{today.AddDays(5):yyyy-MM-dd}");
        var suspensionId = Assert.Single((await created.Content.ReadFromJsonAsync<SuspensionCreated>())!.Cartes).SuspensionId;

        var response = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 1 });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(StatutReservation.Annulee, await db.Reservations.Where(r => r.SeanceId == during).Select(r => r.Statut).SingleAsync());
            Assert.Equal(StatutReservation.Confirmee, await db.Reservations.Where(r => r.SeanceId == after).Select(r => r.Statut).SingleAsync());
            var email = (await db.Users.SingleAsync(u => u.Id == userId)).Email!;
            Assert.Contains("La séance que vous aviez réservée pendant cette période est annulée", (await factory.Emails.NextAsync(email)).TextBody);
        }
    }

    [Fact]
    public async Task Accepted_weeks_skip_the_days_the_centre_is_closed()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, suspensionId) = await DeclareAsync();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var activiteId = await db.Suspensions.Where(s => s.Id == suspensionId).Select(s => s.Abonnement.Formule.ActiviteId).SingleAsync();
            // The card ends on 8 January: the activity is closed the week after.
            db.Fermetures.Add(new Fermeture { DateDebut = new DateOnly(2027, 1, 9), DateFin = new DateOnly(2027, 1, 15), Motif = "Test", ActiviteId = activiteId });
            await db.SaveChangesAsync();
        }

        var response = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 1 });

        Assert.Equal(new DateOnly(2027, 1, 22), (await response.Content.ReadFromJsonAsync<DecisionResponse>())!.FinCarte);
    }

    [Fact]
    public async Task Unknown_request_is_not_found()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);

        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync("/suspensions/999999999/certificat")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await admin.PostAsJsonAsync("/suspensions/999999999/decision", new { accepter = false })).StatusCode);
    }

    [Fact]
    public async Task Clients_and_visitors_cannot_check_declarations()
    {
        var (_, token) = await SignInAsClient();
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/suspensions/demandes")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/suspensions/demandes")).StatusCode);
    }

    [Fact]
    public async Task Two_admins_deciding_together_decide_once()
    {
        var (_, first) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, second) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, suspensionId) = await DeclareAsync();

        var responses = await Task.WhenAll(
            first.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 2 }),
            second.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 2 }));

        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.Conflict], responses.Select(r => r.StatusCode).Order());
        // Extended once, not twice.
        Assert.Equal(new DateOnly(2027, 1, 22), (await CardOfAsync(suspensionId)).DateFin);
    }

    [Fact]
    public async Task Card_ended_during_the_check_is_extended_from_the_acceptance_day()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, suspensionId) = await DeclareAsync();
        var today = Brussels.Today(factory.Clock);
        await SetCardAsync(suspensionId, today.AddDays(-3), StatutAbonnement.Expire);

        await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 2 });

        var card = await CardOfAsync(suspensionId);
        // 2 weeks from today, today included: the 3 days of waiting are not lost.
        Assert.Equal(today.AddDays(13), card.DateFin);
        Assert.Equal(StatutAbonnement.Actif, card.Statut);
    }

    [Fact]
    public async Task Card_ending_today_is_extended_from_its_end()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, suspensionId) = await DeclareAsync();
        var today = Brussels.Today(factory.Clock);
        await SetCardAsync(suspensionId, today, StatutAbonnement.Actif);

        await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 1 });

        Assert.Equal(today.AddDays(7), (await CardOfAsync(suspensionId)).DateFin);
    }

    [Fact]
    public async Task Suspension_accepted_on_receipt_before_checks_existed_stays_in_the_history()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (userId, _) = await SignInAsClient();
        var cardId = await AddCard(userId);
        long suspensionId;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            // Declarations used to extend the card at once, without an admin.
            var old = new Suspension
            {
                AbonnementId = cardId,
                DateDebut = new DateOnly(2026, 11, 9),
                DateFin = new DateOnly(2026, 11, 15),
                Semaines = 1,
                Statut = StatutSuspension.Acceptee,
                DecideeLe = factory.Clock.GetUtcNow().AddDays(-20),
            };
            db.Suspensions.Add(old);
            await db.SaveChangesAsync();
            suspensionId = old.Id;
        }

        var traitees = (await admin.GetFromJsonAsync<SuspensionDemande[]>("/suspensions/demandes?traitees=true"))!;
        var aTraiter = (await admin.GetFromJsonAsync<SuspensionDemande[]>("/suspensions/demandes"))!;
        var again = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = false });

        var demande = Assert.Single(traitees, d => d.Id == suspensionId);
        Assert.Equal("acceptee", demande.Statut);
        Assert.Equal(1, demande.Semaines);
        Assert.Null(demande.DecideePar);
        Assert.DoesNotContain(aTraiter, d => d.Id == suspensionId);
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
        Assert.Equal(new DateOnly(2027, 1, 8), (await CardOfAsync(suspensionId)).DateFin);
    }

    [Fact]
    public async Task Request_whose_certificate_was_purged_can_still_be_decided()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, suspensionId) = await DeclareAsync();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.JustificatifsMedicaux.Where(j => j.SuspensionId == suspensionId).ExecuteDeleteAsync();
        }

        var demande = Assert.Single((await admin.GetFromJsonAsync<SuspensionDemande[]>("/suspensions/demandes"))!, d => d.Id == suspensionId);
        var certificat = await admin.GetAsync($"/suspensions/{suspensionId}/certificat");
        var decision = await admin.PostAsJsonAsync($"/suspensions/{suspensionId}/decision", new { accepter = true, semaines = 2 });

        Assert.Null(demande.Certificat);
        Assert.Equal(HttpStatusCode.NotFound, certificat.StatusCode);
        Assert.Equal(HttpStatusCode.OK, decision.StatusCode);
    }

    [Fact]
    public async Task Sick_days_outside_the_card_validity_are_rejected()
    {
        var (userId, token) = await SignInAsClient();
        var cardId = await AddCard(userId);

        // The card runs from 2 November 2026 to 8 January 2027.
        var before = await Send(token, [cardId], dateDebut: "2026-10-01", dateFin: "2026-10-20");
        var after = await Send(token, [cardId], dateDebut: "2027-02-01", dateFin: "2027-02-10");

        Assert.Equal(HttpStatusCode.BadRequest, before.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, after.StatusCode);
    }

    [Fact]
    public async Task Absence_over_52_weeks_is_rejected()
    {
        var (userId, token) = await SignInAsClient();

        var response = await Send(token, [await AddCard(userId)], dateDebut: "2026-12-02", dateFin: "2027-12-15");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    private async Task SetCardAsync(long suspensionId, DateOnly dateFin, StatutAbonnement statut)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var cardId = await db.Suspensions.Where(s => s.Id == suspensionId).Select(s => s.AbonnementId).SingleAsync();
        await db.Abonnements.Where(a => a.Id == cardId)
            .ExecuteUpdateAsync(a => a.SetProperty(x => x.DateFin, dateFin).SetProperty(x => x.Statut, statut));
    }

    private async Task<Abonnement> CardOfAsync(long suspensionId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Suspensions
            .Where(s => s.Id == suspensionId).Select(s => s.Abonnement).SingleAsync();
    }
}
