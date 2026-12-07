using Kineline.Api.Data;
using Microsoft.AspNetCore.Identity;

namespace Kineline.Api.Features.Auth;

public static class AuthSetup
{
    public static IServiceCollection AddAuth(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<AuthOptions>()
            .Bind(configuration.GetSection("Auth"))
            .ValidateDataAnnotations()
            .ValidateOnStart();

        services.AddAuthentication(IdentityConstants.BearerScheme)
            .AddBearerToken(IdentityConstants.BearerScheme, options =>
            {
                options.BearerTokenExpiration = TimeSpan.FromMinutes(15);
                options.RefreshTokenExpiration = TimeSpan.FromDays(30);
            });

        services.AddAuthorizationBuilder()
            .AddPolicy(Policies.Staff, policy => policy.RequireRole(Roles.Admin, Roles.Secretaire, Roles.Accueil))
            .AddPolicy(Policies.Secretariat, policy => policy.RequireRole(Roles.Admin, Roles.Secretaire))
            .AddPolicy(Policies.Admin, policy => policy.RequireRole(Roles.Admin))
            .AddPolicy(Policies.Client, policy => policy.RequireRole(Roles.Client));

        services.AddIdentityCore<Utilisateur>(options =>
            {
                // Email is the user name; any character valid in an email is allowed.
                options.User.AllowedUserNameCharacters = "";
            })
            .AddEntityFrameworkStores<AppDbContext>()
            .AddSignInManager()
            .AddClaimsPrincipalFactory<UserClaimsFactory>();

        services.AddScoped<LoginCodeService>();
        services.AddScoped<TokenIssuer>();
        return services;
    }
}
