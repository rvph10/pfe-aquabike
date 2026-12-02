using System.Security.Claims;
using Kineline.Api.Data;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.Auth;

public record IssuedTokens(string AccessToken, long ExpiresIn, string RefreshToken, string[] Roles);

// Same tokens as Identity's bearer handler, but we choose where the refresh token goes (body or cookie).
public class TokenIssuer(SignInManager<Utilisateur> signIn, IOptionsMonitor<BearerTokenOptions> bearer, TimeProvider time)
{
    private BearerTokenOptions Options => bearer.Get(IdentityConstants.BearerScheme);

    public TimeSpan RefreshLifetime => Options.RefreshTokenExpiration;

    public async Task<IssuedTokens> IssueAsync(Utilisateur user)
    {
        var principal = await signIn.CreateUserPrincipalAsync(user);
        var now = time.GetUtcNow();
        var access = new AuthenticationTicket(principal,
            new AuthenticationProperties { ExpiresUtc = now + Options.BearerTokenExpiration },
            $"{IdentityConstants.BearerScheme}:AccessToken");
        var refresh = new AuthenticationTicket(principal,
            new AuthenticationProperties { ExpiresUtc = now + Options.RefreshTokenExpiration },
            $"{IdentityConstants.BearerScheme}:RefreshToken");

        return new IssuedTokens(
            Options.BearerTokenProtector.Protect(access),
            (long)Options.BearerTokenExpiration.TotalSeconds,
            Options.RefreshTokenProtector.Protect(refresh),
            principal.FindAll(ClaimTypes.Role).Select(c => c.Value).ToArray());
    }

    /// <returns>null when the token is invalid, expired, or the user's security stamp changed.</returns>
    public async Task<Utilisateur?> ValidateRefreshAsync(string refreshToken)
    {
        var ticket = Options.RefreshTokenProtector.Unprotect(refreshToken);
        if (ticket?.Properties.ExpiresUtc is not { } expires || time.GetUtcNow() >= expires)
        {
            return null;
        }
        return await signIn.ValidateSecurityStampAsync(ticket.Principal);
    }
}
