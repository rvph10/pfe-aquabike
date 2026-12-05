using System.Globalization;
using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Seances;

public static class SeanceCancelledEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string to, string? prenom, string activite, DateTimeOffset debut, string motif, bool onWaitingList = false)
    {
        var suite = onWaitingList
            ? "Vous étiez sur la liste d'attente de cette séance : votre inscription est retirée. Vous pouvez réserver une autre séance dans le planning."
            : "La séance vous est rendue sur votre carte. Vous pouvez réserver une autre séance dans le planning.";
        var quand = TimeZoneInfo.ConvertTime(debut, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var text = $"""
            {bonjour}

            La séance {activite} du {quand} est annulée.
            Motif : {motif}

            {suite}
            Kineline, Tubize
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Séance annulée</p>
              <p style="font-size:16px">La séance <strong>{Html(activite)}</strong> du {Html(quand)} est annulée.</p>
              <p style="font-size:14px;color:#5C6A6C">Motif : {Html(motif)}</p>
              <p style="font-size:14px;color:#5C6A6C">{Html(suite)}</p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : séance {activite} du {quand} annulée", text, html);
    }

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
