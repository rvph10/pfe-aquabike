using System.Globalization;
using System.Net;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Suspensions;

public static class SuspensionDecidedEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string to, string? prenom, string activite, bool accepted, int weeks, DateOnly? finCarte)
    {
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var fin = finCarte?.ToString("d MMMM yyyy", French);
        var semaines = weeks == 1 ? "1 semaine" : $"{weeks} semaines";
        var title = accepted ? "Suspension validée" : "Suspension refusée";
        var message = accepted
            ? $"Votre certificat médical a été vérifié. Votre carte {activite} est prolongée de {semaines}"
                + (fin is null ? "." : $", jusqu'au {fin}.")
            : $"Votre demande de suspension pour la carte {activite} est refusée. La prolongation est retirée"
                + (fin is null ? "." : $" : votre carte est valable jusqu'au {fin}.");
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
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">{title}</p>
              <p style="font-size:16px">{Html(message)}</p>
              <p style="font-size:14px;color:#5C6A6C">{Html(contact)}</p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : suspension de votre carte {activite} {(accepted ? "validée" : "refusée")}", text, html);
    }

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
