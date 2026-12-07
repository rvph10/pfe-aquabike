using System.Globalization;
using System.Net;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Prolongations;

public static class ProlongationEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string to, string? prenom, string activite, int weeks, DateOnly finCarte)
    {
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var semaines = weeks == 1 ? "1 semaine" : $"{weeks} semaines";
        var message = $"Votre carte {activite} est prolongée de {semaines}. Vous pouvez réserver vos séances jusqu'au "
            + $"{finCarte.ToString("d MMMM yyyy", French)}.";
        const string contact = "Pour toute question, contactez l'accueil au 02 355 33 24.";
        var text = $"""
            {bonjour}

            {message}
            {contact}

            Kineline, Tubize
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Carte prolongée</p>
              <p style="font-size:16px">{Html(message)}</p>
              <p style="font-size:14px;color:#5C6A6C">{Html(contact)}</p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : votre carte {activite} est prolongée", text, html);
    }

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
