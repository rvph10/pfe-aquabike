using System.ComponentModel.DataAnnotations;

namespace Kineline.Api.Features.Auth;

public class AuthOptions
{
    // Keys the hash of login codes: a database leak alone does not reveal them.
    [Required, MinLength(32)]
    public string CodeKey { get; set; } = "";
}
