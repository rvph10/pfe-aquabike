using System.Globalization;
using System.Net;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Suspensions;

public static class CertificateRefusedEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string to, string? prenom, string activite, DateOnly finCarte, int cancelledBookings)
    {
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var message = $"Votre certificat médical n'a pas été accepté. La prolongation de votre carte {activite} est annulée : "
            + $"sa date de fin est le {finCarte.ToString("d MMMM yyyy", French)}."
            + cancelledBookings switch
            {
                0 => "",
                1 => " La séance que vous aviez réservée après cette date est annulée et vous est rendue.",
                _ => $" Les {cancelledBookings} séances que vous aviez réservées après cette date sont annulées et vous sont rendues.",
            };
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
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Certificat refusé</p>
              <p style="font-size:16px">{Html(message)}</p>
              <p style="font-size:14px;color:#5C6A6C">{Html(contact)}</p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : certificat refusé pour votre carte {activite}", text, html);
    }

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
