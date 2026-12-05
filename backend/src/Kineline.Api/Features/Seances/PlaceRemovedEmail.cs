using System.Globalization;
using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Seances;

public static class PlaceRemovedEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string to, string? prenom, string activite, DateTimeOffset debut)
    {
        var quand = TimeZoneInfo.ConvertTime(debut, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        const string raison = "Un équipement est hors service : la séance compte une place de moins, et votre réservation, la dernière enregistrée, est annulée.";
        const string suite = "La séance vous est rendue sur votre carte. Vous pouvez réserver une autre séance dans le planning.";
        var text = $"""
            {bonjour}

            Votre réservation pour la séance {activite} du {quand} est annulée.
            {raison}

            {suite}
            Kineline, Tubize
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Réservation annulée</p>
              <p style="font-size:16px">Votre réservation pour la séance <strong>{Html(activite)}</strong> du {Html(quand)} est annulée.</p>
              <p style="font-size:14px;color:#5C6A6C">{Html(raison)}</p>
              <p style="font-size:14px;color:#5C6A6C">{Html(suite)}</p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : réservation {activite} du {quand} annulée", text, html);
    }

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
