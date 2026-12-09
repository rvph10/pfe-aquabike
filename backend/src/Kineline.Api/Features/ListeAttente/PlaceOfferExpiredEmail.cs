using System.Globalization;
using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.ListeAttente;

public static class PlaceOfferExpiredEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");
    private const string Suite = "Vous n'êtes plus sur la liste d'attente de cette séance. Vous pouvez réserver une autre séance dans le planning.";

    public static EmailMessage Create(string to, string? prenom, string activite, DateTimeOffset debut)
    {
        var quand = TimeZoneInfo.ConvertTime(debut, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var text = $"""
            {bonjour}

            La place proposée pour la séance {activite} du {quand} n'a pas été confirmée à temps : elle passe à la personne suivante.
            {Suite}

            Kineline, Tubize
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Place non confirmée</p>
              <p style="font-size:16px">La place proposée pour la séance <strong>{Html(activite)}</strong> du {Html(quand)} n'a pas été confirmée à temps : elle passe à la personne suivante.</p>
              <p style="font-size:14px;color:#5C6A6C">{Html(Suite)}</p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : place non confirmée, séance {activite} du {quand}", text, html);
    }

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
