using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Achats;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Formules;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class AchatTests(ApiFactory factory)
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

    // A new activity with the given passes, so tests sharing the database do not see each other's.
    private async Task<(Activite Activite, Formule[] Formules)> NewActiviteAsync(params Formule[] formules)
    {
        var activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16 };
        foreach (var formule in formules)
        {
            formule.Activite = activite;
        }
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Formules.AddRange(formules);
        await db.SaveChangesAsync();
        return (activite, formules);
    }

    private Formule Pass(decimal prix, bool actif = true, int valableDansJours = 0, bool essai = false) => new()
    {
        Nom = $"{prix} €",
        NbSeances = 10,
        ValiditeSemaines = 12,
        Prix = prix,
        Actif = actif,
        EstEssai = essai,
        ValableDes = Brussels.Today(factory.Clock).AddDays(valableDansJours),
    };

    private static Task<HttpResponseMessage> Buy(HttpClient http, params long[] formuleIds) =>
        http.PostAsJsonAsync("/achats", new { formuleIds });

    private static async Task<AchatResponse> BoughtOnPhoneAsync(HttpClient http, params long[] formuleIds) =>
        (await (await http.PostAsJsonAsync("/achats", new { formuleIds, mobile = true })).Content.ReadFromJsonAsync<AchatResponse>())!;

    private async Task<AchatResponse> BoughtAsync(HttpClient http, params long[] formuleIds) =>
        (await (await Buy(http, formuleIds)).Content.ReadFromJsonAsync<AchatResponse>())!;

    // Sends a Checkout session event signed like Stripe does: HMAC-SHA256 of "timestamp.payload".
    private Task<HttpResponseMessage> SendWebhook(string type, string sessionId, string paymentStatus = "paid", string secret = ApiFactory.StripeWebhookSecret) =>
        SendEvent(type, new { id = sessionId, @object = "checkout.session", payment_status = paymentStatus }, secret);

    private Task<HttpResponseMessage> SendPaymentIntentWebhook(string type, string intentId) =>
        SendEvent(type, new { id = intentId, @object = "payment_intent" }, ApiFactory.StripeWebhookSecret);

    private Task<HttpResponseMessage> SendEvent(string type, object data, string secret)
    {
        var payload = JsonSerializer.Serialize(new
        {
            id = $"evt_{Guid.NewGuid():N}",
            @object = "event",
            api_version = "2024-06-20",
            created = 1,
            livemode = false,
            type,
            data = new { @object = data },
        });
        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var signature = Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes($"{timestamp}.{payload}")));
        var request = new HttpRequestMessage(HttpMethod.Post, "/stripe/webhook") { Content = new StringContent(payload, Encoding.UTF8, "application/json") };
        request.Headers.Add("Stripe-Signature", $"t={timestamp},v1={signature}");
        return factory.CreateClient().SendAsync(request);
    }

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task Price_list_shows_only_passes_on_sale_cheapest_first()
    {
        var (activite, formules) = await NewActiviteAsync(Pass(135), Pass(105), Pass(90, actif: false), Pass(80, valableDansJours: 3));

        var list = (await factory.CreateClient().GetFromJsonAsync<ActiviteFormules[]>("/formules"))!;

        var mine = list.Single(a => a.Id == activite.Id);
        Assert.Equal([formules[1].Id, formules[0].Id], mine.Formules.Select(f => f.Id));
        Assert.Equal(105, mine.Formules[0].Prix);
    }

    [Fact]
    public async Task Buying_a_cart_opens_a_stripe_session_with_pending_cards()
    {
        var (http, id) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(105), Pass(250));

        var response = await Buy(http, formules[0].Id, formules[0].Id, formules[1].Id);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var achat = (await response.Content.ReadFromJsonAsync<AchatResponse>())!;
        Assert.Equal(460, achat.Total);
        Assert.Equal($"{achat.Reference}_secret_test", achat.ClientSecret);

        var sent = factory.Stripe.Requests[achat.Reference];
        Assert.Contains("ui_mode=form", sent);
        Assert.DoesNotContain("payment_method_types", sent);
        Assert.Contains("line_items[0][quantity]=2", sent);
        Assert.Contains("line_items[0][price_data][unit_amount]=10500", sent);
        Assert.Contains("return_url=http://localhost:8081/paiement-reussi?ref={CHECKOUT_SESSION_ID}", sent);
        Assert.DoesNotContain("success_url", sent);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var paiements = await db.Paiements.Include(p => p.Abonnement).Where(p => p.Reference == achat.Reference).ToListAsync();
        Assert.Equal(3, paiements.Count);
        Assert.All(paiements, p =>
        {
            Assert.Equal(StatutPaiement.EnAttente, p.Statut);
            Assert.Equal(id, p.Abonnement.ClientId);
            Assert.Equal(StatutAbonnement.EnAttentePaiement, p.Abonnement.Statut);
            Assert.Null(p.Abonnement.DateDebut);
        });
        Assert.Equal("en_attente", (await http.GetFromJsonAsync<AchatStatut>($"/achats/{achat.Reference}"))!.Statut);
    }

    [Fact]
    public async Task Paid_session_activates_the_cards()
    {
        var (http, _) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(105));
        var achat = await BoughtAsync(http, formules[0].Id);

        Assert.Equal(HttpStatusCode.OK, (await SendWebhook("checkout.session.completed", achat.Reference)).StatusCode);
        // Stripe may deliver the same event twice.
        Assert.Equal(HttpStatusCode.OK, (await SendWebhook("checkout.session.completed", achat.Reference)).StatusCode);

        var statut = (await http.GetFromJsonAsync<AchatStatut>($"/achats/{achat.Reference}"))!;
        Assert.Equal("valide", statut.Statut);
        var carte = (await http.GetFromJsonAsync<AbonnementResponse[]>("/abonnements"))!.Single(a => a.Id == statut.Cartes[0].AbonnementId);
        Assert.Equal("actif", carte.Statut);
        Assert.Null(carte.DateDebut);
    }

    [Fact]
    public async Task Buying_from_the_phone_creates_a_payment_intent_for_the_total()
    {
        var (http, _) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(105), Pass(250));

        var achat = await BoughtOnPhoneAsync(http, formules[0].Id, formules[0].Id, formules[1].Id);

        Assert.StartsWith("pi_test_", achat.Reference);
        Assert.Equal($"{achat.Reference}_secret_test", achat.ClientSecret);
        var sent = factory.Stripe.Requests[achat.Reference];
        Assert.Contains("amount=46000", sent);
        Assert.Contains("currency=eur", sent);
        Assert.Contains("automatic_payment_methods[enabled]=true", sent);
        Assert.DoesNotContain("allow_redirects", sent);
        Assert.Equal("en_attente", (await http.GetFromJsonAsync<AchatStatut>($"/achats/{achat.Reference}"))!.Statut);
    }

    [Fact]
    public async Task Paid_payment_intent_activates_the_cards_once()
    {
        var (http, _) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(105));
        var achat = await BoughtOnPhoneAsync(http, formules[0].Id);

        Assert.Equal(HttpStatusCode.OK, (await SendPaymentIntentWebhook("payment_intent.succeeded", achat.Reference)).StatusCode);
        await SendPaymentIntentWebhook("payment_intent.succeeded", achat.Reference);

        var statut = (await http.GetFromJsonAsync<AchatStatut>($"/achats/{achat.Reference}"))!;
        Assert.Equal("valide", statut.Statut);
        var carte = (await http.GetFromJsonAsync<AbonnementResponse[]>("/abonnements"))!.Single(a => a.Id == statut.Cartes[0].AbonnementId);
        Assert.Equal("actif", carte.Statut);
    }

    [Fact]
    public async Task Cancelled_payment_intent_cancels_the_order()
    {
        var (http, _) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(105));
        var achat = await BoughtOnPhoneAsync(http, formules[0].Id);

        await SendPaymentIntentWebhook("payment_intent.payment_failed", achat.Reference);
        Assert.Equal("en_attente", (await http.GetFromJsonAsync<AchatStatut>($"/achats/{achat.Reference}"))!.Statut);

        await SendPaymentIntentWebhook("payment_intent.canceled", achat.Reference);
        Assert.Equal("annule", (await http.GetFromJsonAsync<AchatStatut>($"/achats/{achat.Reference}"))!.Statut);
    }

    [Fact]
    public async Task Phone_payment_left_unpaid_for_30_minutes_is_cancelled_at_stripe()
    {
        var (http, _) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(105));
        var abandoned = await BoughtOnPhoneAsync(http, formules[0].Id);
        var paid = await BoughtOnPhoneAsync(http, formules[0].Id);
        await SendPaymentIntentWebhook("payment_intent.succeeded", paid.Reference);
        var website = await BoughtAsync(http, formules[0].Id);
        factory.Clock.Advance(TimeSpan.FromMinutes(31));
        var recent = await BoughtOnPhoneAsync(http, formules[0].Id);

        await factory.Services.GetRequiredService<PaymentIntentExpiration>().CancelAsync(CancellationToken.None);

        Assert.Contains(abandoned.Reference, factory.Stripe.Cancelled);
        Assert.DoesNotContain(paid.Reference, factory.Stripe.Cancelled);
        Assert.DoesNotContain(website.Reference, factory.Stripe.Cancelled);
        Assert.DoesNotContain(recent.Reference, factory.Stripe.Cancelled);
    }

    [Fact]
    public async Task Paid_order_sends_one_receipt_email()
    {
        var (http, id) = await NewClientAsync();
        var (activite, formules) = await NewActiviteAsync(Pass(105), Pass(250));
        var achat = await BoughtAsync(http, formules[0].Id, formules[1].Id);

        await SendWebhook("checkout.session.completed", achat.Reference);
        await SendWebhook("checkout.session.completed", achat.Reference);

        string email;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            email = (await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().FindByIdAsync(id.ToString()))!.Email!;
        }
        var recu = await factory.Emails.NextAsync(email);
        Assert.Contains("paiement confirmé", recu.Subject);
        Assert.Contains($"{activite.Nom} · {formules[0].Nom} : 105,00 €", recu.TextBody);
        Assert.Contains("Total payé : 355,00 €", recu.TextBody);
        Assert.Contains("Lucas Peeters, Rue de la Station 12, 1480 Tubize", recu.TextBody);
        // The second delivery of the same event changes nothing, so no second email.
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(email, TimeSpan.FromSeconds(1)));
    }

    [Fact]
    public async Task Expired_session_cancels_the_order_and_hides_its_cards()
    {
        var (http, _) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(10, essai: true));
        var achat = await BoughtAsync(http, formules[0].Id);

        await SendWebhook("checkout.session.expired", achat.Reference, paymentStatus: "unpaid");

        Assert.Equal("annule", (await http.GetFromJsonAsync<AchatStatut>($"/achats/{achat.Reference}"))!.Statut);
        Assert.DoesNotContain(await http.GetFromJsonAsync<AbonnementResponse[]>("/abonnements") ?? [], a => a.Formule == formules[0].Nom);
        // The trial was never paid: it can be bought again.
        Assert.Equal(HttpStatusCode.Created, (await Buy(http, formules[0].Id)).StatusCode);
    }

    [Fact]
    public async Task History_lists_bought_cards_with_their_payment()
    {
        var (http, _) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(105), Pass(250));
        var paid = await BoughtAsync(http, formules[0].Id);
        var cancelled = await BoughtAsync(http, formules[1].Id);

        await SendWebhook("checkout.session.completed", paid.Reference);
        await SendWebhook("checkout.session.expired", cancelled.Reference, paymentStatus: "unpaid");

        var card = Assert.Single((await http.GetFromJsonAsync<HistoriqueResponse[]>("/abonnements/historique"))!);
        Assert.Equal(formules[0].Nom, card.Formule);
        Assert.Equal("actif", card.Statut);
        Assert.Equal("en_ligne", card.Moyen);
        Assert.Equal(105, card.Montant);
    }

    [Fact]
    public async Task Webhook_with_a_wrong_signature_is_rejected()
    {
        var (http, _) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(105));
        var achat = await BoughtAsync(http, formules[0].Id);

        var response = await SendWebhook("checkout.session.completed", achat.Reference, secret: "whsec_wrong");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("en_attente", (await http.GetFromJsonAsync<AchatStatut>($"/achats/{achat.Reference}"))!.Statut);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("garbage")]
    [InlineData("t=abc,v1")]
    public async Task Webhook_without_a_valid_signature_header_is_rejected(string? signature)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/stripe/webhook")
        {
            Content = new StringContent("""{"id":"evt_1","object":"event"}""", Encoding.UTF8, "application/json"),
        };
        if (signature is not null)
        {
            request.Headers.TryAddWithoutValidation("Stripe-Signature", signature);
        }

        var response = await factory.CreateClient().SendAsync(request);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
    }

    [Fact]
    public async Task Order_of_another_client_is_not_found()
    {
        var (owner, _) = await NewClientAsync();
        var (other, _) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(105));
        var achat = await BoughtAsync(owner, formules[0].Id);

        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/achats/{achat.Reference}")).StatusCode);
    }

    [Fact]
    public async Task Pass_no_longer_on_sale_cannot_be_bought()
    {
        var (http, _) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(105), Pass(90, actif: false));

        var response = await Buy(http, formules[0].Id, formules[1].Id);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(ErrorCodes.FormulaUnavailable, await Code(response));
    }

    [Fact]
    public async Task Trial_pass_can_be_bought_only_once()
    {
        var (http, _) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(10, essai: true));

        var twice = await Buy(http, formules[0].Id, formules[0].Id);
        Assert.Equal(ErrorCodes.TrialAlreadyUsed, await Code(twice));

        Assert.Equal(HttpStatusCode.Created, (await Buy(http, formules[0].Id)).StatusCode);
        var again = await Buy(http, formules[0].Id);
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
        Assert.Equal(ErrorCodes.TrialAlreadyUsed, await Code(again));
    }

    [Fact]
    public async Task Empty_cart_is_rejected()
    {
        var (http, _) = await NewClientAsync();

        var response = await Buy(http);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Visitor_cannot_buy()
    {
        var (_, formules) = await NewActiviteAsync(Pass(105));

        var response = await Buy(factory.CreateClient(), formules[0].Id);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
