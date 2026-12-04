using System.ComponentModel.DataAnnotations;

namespace Kineline.Api.Infrastructure.Email;

public class EmailOptions
{
    [Required] public string Host { get; set; } = "";
    [Range(1, 65535)] public int Port { get; set; }
    public bool UseTls { get; set; }
    public string? Username { get; set; }
    public string? Password { get; set; }
    [Required, EmailAddress] public string From { get; set; } = "";
    [Required] public string FromName { get; set; } = "";

    // Address of the app, for links in emails.
    [Required, Url] public string AppUrl { get; set; } = "";
}
