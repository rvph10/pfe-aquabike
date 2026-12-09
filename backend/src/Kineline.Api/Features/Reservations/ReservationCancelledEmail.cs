using System.Globalization;
using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Reservations;

// The secretary or the admin unbooked the client, often after the deadline: the client must know the place is gone.
public static class ReservationCancelledEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");
    private const string Suite = "La séance est rendue sur votre carte. Pour toute question, contactez l'accueil au 02 355 33 24.";

    public static EmailMessage Create(string to, string? prenom, string activite, DateTimeOffset debut)
    {
        var quand = Format(debut);
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var text = $"""
            {bonjour}

            Le secrétariat a annulé votre réservation pour la séance {activite} du {quand}.
            {Suite}

            Kineline, Tubize
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Réservation annulée</p>
              <p style="font-size:16px">Le secrétariat a annulé votre réservation pour la séance <strong>{Html(activite)}</strong> du {Html(quand)}.</p>
              <p style="font-size:14px;color:#5C6A6C">{Html(Suite)}</p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : réservation {activite} du {quand} annulée", text, html);
    }

    private static string Format(DateTimeOffset moment) =>
        TimeZoneInfo.ConvertTime(moment, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
