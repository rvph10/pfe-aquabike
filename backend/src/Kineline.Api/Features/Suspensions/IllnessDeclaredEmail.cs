using System.Globalization;
using System.Net;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Suspensions;

// No certificate and no medical detail: only the client, the cards and the dates.
public static class IllnessDeclaredEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(
        string to,
        string? prenom,
        string client,
        IReadOnlyList<string> cartes,
        DateOnly debut,
        DateOnly fin,
        int weeks,
        string link)
    {
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var semaines = weeks == 1 ? "1 semaine" : $"{weeks} semaines";
        var periode = $"du {debut.ToString("d MMMM yyyy", French)} au {fin.ToString("d MMMM yyyy", French)}";
        var message = $"{client} a déclaré une maladie {periode} ({semaines}).";
        var concernees = (cartes.Count == 1 ? "Carte concernée : " : "Cartes concernées : ") + string.Join(", ", cartes);
        var prolongee = cartes.Count == 1 ? "La carte est déjà prolongée." : "Les cartes sont déjà prolongées.";
        var text = $"""
            {bonjour}

            {message}
            {concernees}

            {prolongee} Consultez le certificat dans Demandes : {link}

            Kineline, Tubize
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Déclaration de maladie</p>
              <p style="font-size:16px">{Html(message)}</p>
              <p style="font-size:16px">{Html(concernees)}</p>
              <p style="font-size:16px">{Html(prolongee)}</p>
              <p style="margin:22px 0"><a href="{Html(link)}" style="display:inline-block;background:#E0FE08;color:#005057;font-weight:800;text-transform:uppercase;text-decoration:none;padding:16px 22px">Voir le certificat</a></p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : déclaration de maladie de {client}", text, html);
    }

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
