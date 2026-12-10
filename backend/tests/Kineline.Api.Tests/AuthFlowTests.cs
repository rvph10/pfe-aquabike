using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class AuthFlowTests(ApiFactory factory)
{
    private readonly HttpClient _client = factory.CreateClient();
    private readonly string _email = $"{Guid.NewGuid():N}@example.com";

    private async Task<HttpResponseMessage> Verify(string code, bool web = false)
    {
        await _client.PostAsJsonAsync("/auth/code", new { email = _email });
        var request = new HttpRequestMessage(HttpMethod.Post, "/auth/verify")
        {
            Content = JsonContent.Create(new { email = _email, code }),
        };
        if (web) request.Headers.Add(AuthEndpoints.ClientHeader, "web");
        return await _client.SendAsync(request);
    }

    private async Task<SessionResponse> SignIn(bool web = false)
    {
        await _client.PostAsJsonAsync("/auth/code", new { email = _email });
        var code = await factory.Emails.NextCodeAsync(_email);
        var request = new HttpRequestMessage(HttpMethod.Post, "/auth/verify")
        {
            Content = JsonContent.Create(new { email = _email, code }),
        };
        if (web) request.Headers.Add(AuthEndpoints.ClientHeader, "web");
        var response = await _client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        if (web) _lastCookie = response.Headers.GetValues("Set-Cookie").Single();
        return (await response.Content.ReadFromJsonAsync<SessionResponse>())!;
    }

    private string? _lastCookie;

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    private HttpRequestMessage Authorized(HttpMethod method, string url, string accessToken, object? body = null)
    {
        var request = new HttpRequestMessage(method, url) { Content = body is null ? null : JsonContent.Create(body) };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return request;
    }

    private async Task<Guid> UserId()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>();
        return (await users.FindByEmailAsync(_email))!.Id;
    }

    [Fact]
    public async Task New_user_signs_in_completes_profile_and_becomes_client()
    {
        var session = await SignIn();
        Assert.True(session.ProfileRequired);
        Assert.Empty(session.Roles);
        Assert.NotNull(session.RefreshToken);

        var profile = await _client.SendAsync(Authorized(HttpMethod.Put, "/me/profile", session.AccessToken, new
        {
            nom = "Peeters",
            prenom = "Lucas",
            telephone = "0471 11 11 01",
            dateNaissance = "1994-03-12",
            adresse = "Rue de la Station 12, 1480 Tubize",
        }));
        Assert.Equal(HttpStatusCode.NoContent, profile.StatusCode);

        var refreshed = await _client.PostAsJsonAsync("/auth/refresh", new { refreshToken = session.RefreshToken });
        var next = (await refreshed.Content.ReadFromJsonAsync<SessionResponse>())!;
        Assert.Equal([Roles.Client], next.Roles);
        Assert.False(next.ProfileRequired);

        var me = await _client.SendAsync(Authorized(HttpMethod.Get, "/me", next.AccessToken));
        var body = await me.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Lucas", body.GetProperty("prenom").GetString());
    }

    private static readonly object Profile = new
    {
        nom = "Peeters",
        prenom = "Lucas",
        telephone = "0471 11 11 01",
        dateNaissance = "1994-03-12",
        adresse = "Rue de la Station 12, 1480 Tubize",
    };

    [Fact]
    public async Task Minor_cannot_complete_their_profile()
    {
        var session = await SignIn();
        var eighteenToday = Brussels.Today(factory.Clock).AddYears(-18);

        var minor = await _client.SendAsync(Authorized(HttpMethod.Put, "/me/profile", session.AccessToken, new
        {
            nom = "Peeters",
            prenom = "Lucas",
            dateNaissance = eighteenToday.AddDays(1),
            adresse = "Rue de la Station 12, 1480 Tubize",
        }));
        var adult = await _client.SendAsync(Authorized(HttpMethod.Put, "/me/profile", session.AccessToken, new
        {
            nom = "Peeters",
            prenom = "Lucas",
            dateNaissance = eighteenToday,
            adresse = "Rue de la Station 12, 1480 Tubize",
        }));

        Assert.Equal(HttpStatusCode.BadRequest, minor.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(minor));
        Assert.Equal(HttpStatusCode.NoContent, adult.StatusCode);
    }

    [Fact]
    public async Task Profile_cannot_be_changed_once_completed()
    {
        var session = await SignIn();
        await _client.SendAsync(Authorized(HttpMethod.Put, "/me/profile", session.AccessToken, Profile));

        var second = await _client.SendAsync(Authorized(HttpMethod.Put, "/me/profile", session.AccessToken, new
        {
            nom = "Dubois",
            prenom = "Marie",
            dateNaissance = "1968-03-14",
            adresse = "Rue du Boulet 9, 1480 Tubize",
        }));
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        Assert.Equal(ErrorCodes.ProfileLocked, await Code(second));

        var me = await _client.SendAsync(Authorized(HttpMethod.Get, "/me", session.AccessToken));
        var body = await me.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Peeters", body.GetProperty("nom").GetString());
    }

    [Fact]
    public async Task Client_can_change_and_remove_their_phone()
    {
        var session = await SignIn();
        await _client.SendAsync(Authorized(HttpMethod.Put, "/me/profile", session.AccessToken, Profile));

        var changed = await _client.SendAsync(Authorized(HttpMethod.Put, "/me/phone", session.AccessToken, new { telephone = " 0470 12 34 56 " }));
        Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
        var me = await _client.SendAsync(Authorized(HttpMethod.Get, "/me", session.AccessToken));
        Assert.Equal("+32 470123456", (await me.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("telephone").GetString());

        await _client.SendAsync(Authorized(HttpMethod.Put, "/me/phone", session.AccessToken, new { telephone = "0033 6 12 34 56 78" }));
        me = await _client.SendAsync(Authorized(HttpMethod.Get, "/me", session.AccessToken));
        Assert.Equal("+33 612345678", (await me.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("telephone").GetString());

        var invalid = await _client.SendAsync(Authorized(HttpMethod.Put, "/me/phone", session.AccessToken, new { telephone = "pas de numéro" }));
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(invalid));

        var doubledCode = await _client.SendAsync(Authorized(HttpMethod.Put, "/me/phone", session.AccessToken, new { telephone = "+32 32 470 12 34 56" }));
        Assert.Equal(HttpStatusCode.BadRequest, doubledCode.StatusCode);

        await _client.SendAsync(Authorized(HttpMethod.Put, "/me/phone", session.AccessToken, new { telephone = (string?)null }));
        me = await _client.SendAsync(Authorized(HttpMethod.Get, "/me", session.AccessToken));
        Assert.Equal(JsonValueKind.Null, (await me.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("telephone").ValueKind);
    }

    [Fact]
    public async Task Web_keeps_refresh_token_in_a_strict_http_only_cookie()
    {
        var session = await SignIn(web: true);

        Assert.Null(session.RefreshToken);
        Assert.Contains("httponly", _lastCookie!, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("secure", _lastCookie!, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", _lastCookie!, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("path=/auth", _lastCookie!, StringComparison.OrdinalIgnoreCase);

        var cookie = _lastCookie!.Split(';')[0];
        var withHeader = new HttpRequestMessage(HttpMethod.Post, "/auth/refresh");
        withHeader.Headers.Add("Cookie", cookie);
        withHeader.Headers.Add(AuthEndpoints.ClientHeader, "web");
        Assert.Equal(HttpStatusCode.OK, (await _client.SendAsync(withHeader)).StatusCode);

        // Without the header (e.g. a forged cross-site request), the cookie is ignored.
        var withoutHeader = new HttpRequestMessage(HttpMethod.Post, "/auth/refresh");
        withoutHeader.Headers.Add("Cookie", cookie);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _client.SendAsync(withoutHeader)).StatusCode);
    }

    [Fact]
    public async Task Wrong_code_is_rejected()
    {
        var response = await Verify("000000");
        var code = await factory.Emails.NextCodeAsync(_email);
        if (code == "000000") return;

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(ErrorCodes.CodeInvalid, await Code(response));
    }

    [Fact]
    public async Task Invalid_email_returns_validation_error()
    {
        var response = await _client.PostAsJsonAsync("/auth/code", new { email = "pas-un-email" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(ErrorCodes.ValidationFailed, await Code(response));
    }

    [Fact]
    public async Task Me_requires_a_token()
    {
        var response = await _client.GetAsync("/me");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Disabled_employee_cannot_sign_in()
    {
        await SignIn();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Employes.Add(new Employe { UtilisateurId = await UserId(), Role = RoleEmploye.Accueil, Actif = false });
            await db.SaveChangesAsync();
        }

        await _client.PostAsJsonAsync("/auth/code", new { email = _email });
        var code = await factory.Emails.NextCodeAsync(_email);
        var response = await _client.PostAsJsonAsync("/auth/verify", new { email = _email, code });

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal(ErrorCodes.AccountDisabled, await Code(response));
    }

    [Fact]
    public async Task Employee_role_comes_from_the_database()
    {
        var first = await SignIn();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Employes.Add(new Employe { UtilisateurId = await UserId(), Role = RoleEmploye.Admin });
            await db.SaveChangesAsync();
        }

        var refreshed = await _client.PostAsJsonAsync("/auth/refresh", new { refreshToken = first.RefreshToken });
        var session = (await refreshed.Content.ReadFromJsonAsync<SessionResponse>())!;

        Assert.Equal([Roles.Admin], session.Roles);
    }

    [Fact]
    public async Task Too_many_codes_for_one_email_returns_429()
    {
        for (var i = 0; i < LoginCodeService.MaxCodesPerWindow; i++)
        {
            Assert.Equal(HttpStatusCode.Accepted, (await _client.PostAsJsonAsync("/auth/code", new { email = _email })).StatusCode);
        }

        var response = await _client.PostAsJsonAsync("/auth/code", new { email = _email });

        Assert.Equal(HttpStatusCode.TooManyRequests, response.StatusCode);
        Assert.Equal(ErrorCodes.RateLimited, await Code(response));
    }
}
