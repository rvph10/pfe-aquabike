using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Formules;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class FormuleTests(ApiFactory factory)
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

    private async Task<long> NewActiviteAsync(bool actif = true)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16, Actif = actif };
        db.Activites.Add(activite);
        await db.SaveChangesAsync();
        return activite.Id;
    }

    private static object Formule(long activiteId, string nom = "10 séances", short? nbSeances = 10, decimal prix = 120) =>
        new { activiteId, nom, nbSeances, validiteSemaines = 16, prix, estEssai = false, valableDes = (DateOnly?)null };

    private static async Task<long> CreateAsync(HttpClient http, object body)
    {
        var response = await http.PostAsJsonAsync("/formules", body);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<FormuleCreated>())!.Id;
    }

    private static async Task<long> CreateOnSaleAsync(HttpClient http, object body)
    {
        var id = await CreateAsync(http, body);
        Assert.Equal(HttpStatusCode.NoContent, (await http.PutAsJsonAsync($"/formules/{id}/actif", new { actif = true })).StatusCode);
        return id;
    }

    private async Task<long> SellAsync(long formuleId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var user = new Utilisateur
        {
            UserName = $"{Guid.NewGuid():N}@example.com",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1950, 1, 1), Adresse = "Tubize", DateInscription = Today },
        };
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var abonnement = new Abonnement
        {
            ClientId = user.Id,
            FormuleId = formuleId,
            AcheteLe = factory.Clock.GetUtcNow(),
            NbSeances = 10,
            PrixPaye = 120,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        return abonnement.Id;
    }

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task New_formula_of_an_online_activity_waits_until_the_admin_puts_it_on_sale()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var activiteId = await NewActiviteAsync();
        var limited = await CreateAsync(admin, Formule(activiteId));
        var unlimited = await CreateAsync(admin, Formule(activiteId, "Illimité", nbSeances: null, prix: 300));

        var waiting = await factory.CreateClient().GetFromJsonAsync<ActiviteFormules[]>("/formules");
        Assert.DoesNotContain(waiting!, a => a.Id == activiteId);
        var listed = (await admin.GetFromJsonAsync<Tarifs>("/formules/toutes"))!.Formules.Where(f => f.ActiviteId == activiteId);
        Assert.All(listed, f => Assert.False(f.Actif));

        foreach (var id in new[] { limited, unlimited })
        {
            await admin.PutAsJsonAsync($"/formules/{id}/actif", new { actif = true });
        }
        var onSale = (await factory.CreateClient().GetFromJsonAsync<ActiviteFormules[]>("/formules"))!
            .Single(a => a.Id == activiteId).Formules;
        Assert.Equal([limited, unlimited], onSale.Select(f => f.Id));
        Assert.Null(onSale.Single(f => f.Id == unlimited).NbSeances);
    }

    [Fact]
    public async Task New_formula_of_an_activity_in_preparation_goes_on_sale_with_it()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var activiteId = await NewActiviteAsync(actif: false);
        var formuleId = await CreateAsync(admin, Formule(activiteId));

        var listed = (await admin.GetFromJsonAsync<Tarifs>("/formules/toutes"))!.Formules.Single(f => f.Id == formuleId);
        Assert.True(listed.Actif);
    }

    [Fact]
    public async Task Archived_formula_leaves_the_sale_but_stays_on_sold_passes()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var activiteId = await NewActiviteAsync();
        var formuleId = await CreateOnSaleAsync(admin, Formule(activiteId));
        await CreateOnSaleAsync(admin, Formule(activiteId, "5 séances", nbSeances: 5, prix: 65));
        var abonnementId = await SellAsync(formuleId);

        var archive = await admin.PutAsJsonAsync($"/formules/{formuleId}/actif", new { actif = false });
        Assert.Equal(HttpStatusCode.NoContent, archive.StatusCode);

        var onSale = (await factory.CreateClient().GetFromJsonAsync<ActiviteFormules[]>("/formules"))!
            .Single(a => a.Id == activiteId).Formules;
        Assert.DoesNotContain(onSale, f => f.Id == formuleId);
        var listed = (await admin.GetFromJsonAsync<Tarifs>("/formules/toutes"))!.Formules.Single(f => f.Id == formuleId);
        Assert.False(listed.Actif);
        Assert.Equal(1, listed.Vendus);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(formuleId, (await db.Abonnements.SingleAsync(a => a.Id == abonnementId)).FormuleId);
    }

    [Fact]
    public async Task Sold_formula_cannot_be_changed()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var activiteId = await NewActiviteAsync();
        var unsold = await CreateAsync(admin, Formule(activiteId));
        var sold = await CreateAsync(admin, Formule(activiteId, "20 séances", nbSeances: 20, prix: 220));
        await SellAsync(sold);

        Assert.Equal(HttpStatusCode.NoContent,
            (await admin.PutAsJsonAsync($"/formules/{unsold}", Formule(activiteId, prix: 110))).StatusCode);
        var refused = await admin.PutAsJsonAsync($"/formules/{sold}", Formule(activiteId, "20 séances", nbSeances: 20, prix: 200));
        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Equal(ErrorCodes.FormulaSold, await Code(refused));

        var all = (await admin.GetFromJsonAsync<Tarifs>("/formules/toutes"))!.Formules;
        Assert.Equal(110, all.Single(f => f.Id == unsold).Prix);
        Assert.Equal(220, all.Single(f => f.Id == sold).Prix);
    }

    [Fact]
    public async Task Only_a_waiting_formula_can_be_deleted()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var activiteId = await NewActiviteAsync();
        var waiting = await CreateAsync(admin, Formule(activiteId));
        var onSale = await CreateOnSaleAsync(admin, Formule(activiteId, "5 séances", nbSeances: 5, prix: 65));
        var sold = await CreateAsync(admin, Formule(activiteId, "20 séances", nbSeances: 20, prix: 220));
        await SellAsync(sold);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/formules/{waiting}")).StatusCode);
        var stillOnSale = await admin.DeleteAsync($"/formules/{onSale}");
        Assert.Equal(HttpStatusCode.Conflict, stillOnSale.StatusCode);
        Assert.Equal(ErrorCodes.FormulaOnSale, await Code(stillOnSale));
        var archivedSold = await admin.DeleteAsync($"/formules/{sold}");
        Assert.Equal(HttpStatusCode.Conflict, archivedSold.StatusCode);
        Assert.Equal(ErrorCodes.FormulaSold, await Code(archivedSold));

        var left = (await admin.GetFromJsonAsync<Tarifs>("/formules/toutes"))!.Formules.Where(f => f.ActiviteId == activiteId);
        Assert.Equal([onSale, sold], left.Select(f => f.Id).Order());
    }

    [Fact]
    public async Task Formula_needs_an_activity_a_price_and_a_coming_sale_date()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var activiteId = await NewActiviteAsync();

        var noActivity = await admin.PostAsJsonAsync("/formules", Formule(-1));
        var past = await admin.PostAsJsonAsync("/formules",
            new { activiteId, nom = "Passé", nbSeances = 10, validiteSemaines = 16, prix = 120, estEssai = false, valableDes = Today.AddDays(-1) });
        var zero = await admin.PostAsJsonAsync("/formules", Formule(activiteId, nbSeances: 0));
        var free = await admin.PostAsJsonAsync("/formules", Formule(activiteId, prix: 0.49m));

        foreach (var response in new[] { noActivity, past, zero, free })
        {
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
        }
    }

    [Fact]
    public async Task Only_admins_manage_formulas()
    {
        var frontDesk = await NewEmployeeAsync(RoleEmploye.Accueil);

        Assert.Equal(HttpStatusCode.Forbidden, (await frontDesk.GetAsync("/formules/toutes")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await frontDesk.PostAsJsonAsync("/formules", Formule(1))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await frontDesk.PutAsJsonAsync("/formules/1/actif", new { actif = false })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await frontDesk.DeleteAsync("/formules/1")).StatusCode);
    }
}
