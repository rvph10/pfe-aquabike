using System.Globalization;
using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.ListeAttente;

public static class PlaceOfferEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string to, string? prenom, string activite, DateTimeOffset debut, DateTimeOffset expireLe, string link)
    {
        var quand = Format(debut);
        var avant = Format(expireLe);
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var text = $"""
            {bonjour}

            Une place s'est libérée pour la séance {activite} du {quand}.
            Elle vous est réservée jusqu'au {avant}. Ensuite, elle sera proposée à la personne suivante.

            Confirmez ou refusez votre place : {link}

            Kineline, Tubize
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Une place se libère</p>
              <p style="font-size:16px">Une place s'est libérée pour la séance <strong>{Html(activite)}</strong> du {Html(quand)}.</p>
              <p style="font-size:16px">Elle vous est réservée jusqu'au <strong>{Html(avant)}</strong>. Ensuite, elle sera proposée à la personne suivante.</p>
              <p style="margin:22px 0"><a href="{Html(link)}" style="display:inline-block;background:#E0FE08;color:#005057;font-weight:800;text-transform:uppercase;text-decoration:none;padding:16px 22px">Répondre</a></p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : une place se libère, séance {activite} du {quand}", text, html);
    }

    private static string Format(DateTimeOffset moment) =>
        TimeZoneInfo.ConvertTime(moment, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
