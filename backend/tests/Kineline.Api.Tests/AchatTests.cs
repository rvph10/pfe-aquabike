using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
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
    public async Task Buying_a_cart_creates_pending_cards_with_one_reference()
    {
        var (http, id) = await NewClientAsync();
        var (_, formules) = await NewActiviteAsync(Pass(105), Pass(250));

        var response = await Buy(http, formules[0].Id, formules[0].Id, formules[1].Id);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var achat = (await response.Content.ReadFromJsonAsync<AchatResponse>())!;
        Assert.Equal(460, achat.Total);
        Assert.Equal(3, achat.Cartes.Length);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var paiements = await db.Paiements.Include(p => p.Abonnement).Where(p => p.Reference == achat.Reference).ToListAsync();
        Assert.Equal(3, paiements.Count);
        Assert.All(paiements, p =>
        {
            Assert.Equal(StatutPaiement.EnAttente, p.Statut);
            Assert.Equal(MoyenPaiement.EnLigne, p.Moyen);
            Assert.Equal(id, p.Abonnement.ClientId);
            Assert.Equal(StatutAbonnement.EnAttentePaiement, p.Abonnement.Statut);
            Assert.Null(p.Abonnement.DateDebut);
            Assert.Equal(p.Montant, p.Abonnement.PrixPaye);
        });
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
