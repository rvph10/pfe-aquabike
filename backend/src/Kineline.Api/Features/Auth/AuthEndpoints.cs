using System.ComponentModel.DataAnnotations;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Infrastructure;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;

namespace Kineline.Api.Features.Auth;

public record CodeRequest([Required, EmailAddress, MaxLength(256)] string Email);

public record VerifyRequest(
    [Required, EmailAddress, MaxLength(256)] string Email,
    [Required, RegularExpression(@"^\d{6}$")] string Code);

public record RefreshRequest(string? RefreshToken);

public record SessionResponse(string AccessToken, long ExpiresIn, string? RefreshToken, string[] Roles, bool ProfileRequired);

public static class AuthEndpoints
{
    public const string RefreshCookie = "kl_refresh";

    // The web app sends this header. A cross-site page cannot add it without passing CORS,
    // which together with SameSite=Strict protects the refresh cookie against CSRF.
    public const string ClientHeader = "X-Client";

    public static void MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var auth = app.MapGroup("/auth");
        auth.MapPost("/code", SendCode).RequireRateLimiting(RateLimitPolicies.AuthCode);
        auth.MapPost("/verify", Verify).RequireRateLimiting(RateLimitPolicies.AuthVerify);
        auth.MapPost("/refresh", Refresh);
        auth.MapPost("/logout", Logout);
    }

    private static async Task<IResult> SendCode(CodeRequest request, LoginCodeService codes, CancellationToken ct)
    {
        // Same answer whether the account exists or not.
        return await codes.SendAsync(LoginCodeService.Normalize(request.Email), ct)
            ? TypedResults.Accepted((string?)null)
            : ApiProblem.Create(StatusCodes.Status429TooManyRequests, ErrorCodes.RateLimited,
                "Trop de codes demandés pour cette adresse. Réessayez dans quelques minutes.");
    }

    private static async Task<IResult> Verify(
        VerifyRequest request,
        LoginCodeService codes,
        UserManager<Utilisateur> users,
        AppDbContext db,
        TokenIssuer tokens,
        TimeProvider time,
        HttpContext http,
        CancellationToken ct)
    {
        var email = LoginCodeService.Normalize(request.Email);
        switch (await codes.CheckAsync(email, request.Code, ct))
        {
            case CodeCheck.Invalid:
                return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.CodeInvalid, "Code incorrect.");
            case CodeCheck.Expired:
                return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.CodeExpired,
                    "Ce code n'est plus valable. Demandez-en un nouveau.");
        }

        var user = await users.FindByEmailAsync(email) ?? await CreateUserAsync(users, email, time);
        if (await Roles.IsDisabledAsync(db, user.Id, ct))
        {
            return ApiProblem.Create(StatusCodes.Status403Forbidden, ErrorCodes.AccountDisabled,
                "Ce compte est désactivé. Contactez l'accueil.");
        }
        return await StartSessionAsync(user, tokens, time, http);
    }

    private static async Task<IResult> Refresh(
        [FromBody] RefreshRequest? request,
        TokenIssuer tokens,
        AppDbContext db,
        TimeProvider time,
        HttpContext http,
        CancellationToken ct)
    {
        var token = IsWeb(http) ? http.Request.Cookies[RefreshCookie] : request?.RefreshToken;
        var user = string.IsNullOrEmpty(token) ? null : await tokens.ValidateRefreshAsync(token);
        if (user is null || await Roles.IsDisabledAsync(db, user.Id, ct))
        {
            DeleteRefreshCookie(http);
            return ApiProblem.Create(StatusCodes.Status401Unauthorized, ErrorCodes.Unauthorized,
                "Votre session a expiré. Reconnectez-vous.");
        }
        return await StartSessionAsync(user, tokens, time, http);
    }

    private static IResult Logout(HttpContext http)
    {
        DeleteRefreshCookie(http);
        return TypedResults.NoContent();
    }

    private static async Task<Utilisateur> CreateUserAsync(UserManager<Utilisateur> users, string email, TimeProvider time)
    {
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            CreeLe = time.GetUtcNow(),
        };
        if ((await users.CreateAsync(user)).Succeeded)
        {
            return user;
        }
        // Another request created the same account in the meantime.
        return await users.FindByEmailAsync(email)
            ?? throw new InvalidOperationException("User could not be created.");
    }

    private static async Task<IResult> StartSessionAsync(Utilisateur user, TokenIssuer tokens, TimeProvider time, HttpContext http)
    {
        var issued = await tokens.IssueAsync(user);
        var web = IsWeb(http);
        if (web)
        {
            http.Response.Cookies.Append(RefreshCookie, issued.RefreshToken,
                RefreshCookieOptions(time.GetUtcNow() + tokens.RefreshLifetime));
        }
        return TypedResults.Ok(new SessionResponse(
            issued.AccessToken,
            issued.ExpiresIn,
            web ? null : issued.RefreshToken,
            issued.Roles,
            ProfileRequired: issued.Roles.Length == 0));
    }

    private static bool IsWeb(HttpContext http) => http.Request.Headers[ClientHeader] == "web";

    private static void DeleteRefreshCookie(HttpContext http) =>
        http.Response.Cookies.Delete(RefreshCookie, RefreshCookieOptions(expires: null));

    private static CookieOptions RefreshCookieOptions(DateTimeOffset? expires) => new()
    {
        HttpOnly = true,
        Secure = true,
        SameSite = SameSiteMode.Strict,
        Path = "/auth",
        Expires = expires,
    };
}
