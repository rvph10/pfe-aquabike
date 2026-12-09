using System.Globalization;
using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Reservations;

public static class ReservationConfirmedEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string to, string? prenom, string activite, DateTimeOffset debut, DateTimeOffset limiteAnnulation, string link)
    {
        var quand = Format(debut);
        var limite = Format(limiteAnnulation);
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var text = $"""
            {bonjour}

            Votre place est réservée pour la séance {activite} du {quand}.
            Vous pouvez annuler jusqu'au {limite} : la séance revient alors sur votre carte.

            Voir la séance : {link}

            Kineline, Tubize
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Réservation confirmée</p>
              <p style="font-size:16px">Votre place est réservée pour la séance <strong>{Html(activite)}</strong> du {Html(quand)}.</p>
              <p style="font-size:14px;color:#5C6A6C">Vous pouvez annuler jusqu'au {Html(limite)} : la séance revient alors sur votre carte.</p>
              <p style="margin:22px 0"><a href="{Html(link)}" style="display:inline-block;background:#E0FE08;color:#005057;font-weight:800;text-transform:uppercase;text-decoration:none;padding:16px 22px">Voir la séance</a></p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : réservation confirmée, {activite} du {quand}", text, html);
    }

    private static string Format(DateTimeOffset moment) =>
        TimeZoneInfo.ConvertTime(moment, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
