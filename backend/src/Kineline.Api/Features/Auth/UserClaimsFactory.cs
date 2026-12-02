using System.Security.Claims;
using Kineline.Api.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.Auth;

public class UserClaimsFactory(UserManager<Utilisateur> users, IOptions<IdentityOptions> options, AppDbContext db)
    : UserClaimsPrincipalFactory<Utilisateur>(users, options)
{
    protected override async Task<ClaimsIdentity> GenerateClaimsAsync(Utilisateur user)
    {
        var identity = await base.GenerateClaimsAsync(user);
        foreach (var role in await Roles.ForUserAsync(db, user.Id))
        {
            identity.AddClaim(new Claim(Options.ClaimsIdentity.RoleClaimType, role));
        }
        return identity;
    }
}
