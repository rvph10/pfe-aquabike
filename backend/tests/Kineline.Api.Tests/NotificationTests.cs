using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Notifications;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class NotificationTests(ApiFactory factory)
{
    private async Task<(Guid Id, HttpClient Http)> SignInAsync(Client? client = null, Employe? employe = null)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Nom = "Peeters",
            Prenom = "Marc",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = client,
            Employe = employe,
        };
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        }
        var http = factory.CreateClient();
        await http.PostAsJsonAsync("/auth/code", new { email });
        var code = await factory.Emails.NextCodeAsync(email);
        var session = (await (await http.PostAsJsonAsync("/auth/verify", new { email, code }))
            .Content.ReadFromJsonAsync<SessionResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return (user.Id, http);
    }

    private Task<(Guid Id, HttpClient Http)> SignInClientAsync() => SignInAsync(new Client
    {
        DateNaissance = new DateOnly(1951, 5, 2),
        Adresse = "Rue Haute 1, 1480 Tubize",
        DateInscription = Brussels.Today(factory.Clock),
    });

    private async Task<List<AppareilPush>> DevicesAsync(string jeton)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().AppareilsPush
            .Where(a => a.Jeton == jeton)
            .ToListAsync();
    }

    private static string NewToken() => $"ExponentPushToken[{Guid.NewGuid():N}]";

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task New_client_is_told_by_email_only()
    {
        var (_, http) = await SignInClientAsync();

        var preferences = await http.GetFromJsonAsync<NotificationPreferences>("/me/notifications");

        Assert.Equal(new NotificationPreferences(Email: true, Push: false), preferences);
    }

    [Theory]
    [InlineData(false, true)]
    [InlineData(true, true)]
    [InlineData(true, false)]
    public async Task Client_chooses_email_push_or_both(bool email, bool push)
    {
        var (_, http) = await SignInClientAsync();

        var response = await http.PutAsJsonAsync("/me/notifications", new { email, push });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(new NotificationPreferences(email, push), await http.GetFromJsonAsync<NotificationPreferences>("/me/notifications"));
    }

    [Fact]
    public async Task Client_keeps_at_least_one_way_to_be_told()
    {
        var (_, http) = await SignInClientAsync();

        var response = await http.PutAsJsonAsync("/me/notifications", new { email = false, push = false });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
        Assert.Equal(new NotificationPreferences(Email: true, Push: false), await http.GetFromJsonAsync<NotificationPreferences>("/me/notifications"));
    }

    [Fact]
    public async Task Employee_who_is_not_a_client_has_no_preferences()
    {
        var (_, http) = await SignInAsync(employe: new Employe { Role = RoleEmploye.Accueil });

        var response = await http.GetAsync("/me/notifications");

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task Phone_token_is_saved_for_the_signed_in_account()
    {
        var (id, http) = await SignInClientAsync();
        var jeton = NewToken();

        var first = await http.PostAsJsonAsync("/me/push-tokens", new { jeton });
        var again = await http.PostAsJsonAsync("/me/push-tokens", new { jeton });

        Assert.Equal(HttpStatusCode.NoContent, first.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, again.StatusCode);
        var device = Assert.Single(await DevicesAsync(jeton));
        Assert.Equal(id, device.UtilisateurId);
    }

    [Fact]
    public async Task New_account_registers_its_phone_before_completing_its_profile()
    {
        var (id, http) = await SignInAsync();
        var jeton = NewToken();

        var response = await http.PostAsJsonAsync("/me/push-tokens", new { jeton });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(id, Assert.Single(await DevicesAsync(jeton)).UtilisateurId);
    }

    [Fact]
    public async Task Shared_phone_belongs_to_the_last_account_signed_in()
    {
        var (_, first) = await SignInClientAsync();
        var (secondId, second) = await SignInClientAsync();
        var jeton = NewToken();

        await first.PostAsJsonAsync("/me/push-tokens", new { jeton });
        await second.PostAsJsonAsync("/me/push-tokens", new { jeton });

        Assert.Equal(secondId, Assert.Single(await DevicesAsync(jeton)).UtilisateurId);
    }

    [Fact]
    public async Task Token_that_is_not_from_expo_is_refused()
    {
        var (_, http) = await SignInClientAsync();

        var response = await http.PostAsJsonAsync("/me/push-tokens", new { jeton = "pas-un-jeton" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
    }

    [Fact]
    public async Task Visitor_cannot_register_a_token()
    {
        var response = await factory.CreateClient().PostAsJsonAsync("/me/push-tokens", new { jeton = NewToken() });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
