using System.Net;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Auth;

public static class LoginCodeEmail
{
    public static EmailMessage Create(string to, string code)
    {
        var minutes = (int)LoginCodeService.Lifetime.TotalMinutes;
        var text = $"""
            Votre code de connexion Kineline : {code}

            Il est valable {minutes} minutes. Si vous n'avez rien demandé, ignorez cet email.
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:480px">
              <p style="font-size:16px">Votre code de connexion Kineline :</p>
              <p style="font-size:32px;font-weight:700;letter-spacing:6px;color:#005057;margin:16px 0">{WebUtility.HtmlEncode(code)}</p>
              <p style="font-size:14px;color:#5C6A6C">Il est valable {minutes} minutes. Si vous n'avez rien demandé, ignorez cet email.</p>
            </div>
            """;
        return new EmailMessage(to, $"Votre code Kineline : {code}", text, html);
    }
}
