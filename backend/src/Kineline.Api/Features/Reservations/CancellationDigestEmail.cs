using System.Globalization;
using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Reservations;

public record CancelledBooking(string Client, string Activite, DateTimeOffset Debut, DateTimeOffset AnnuleeLe);

public static class CancellationDigestEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string to, string? prenom, IReadOnlyList<CancelledBooking> bookings)
    {
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var lines = bookings
            .Select(b => $"{b.Client} : {b.Activite} du {Local(b.Debut, "dddd d MMMM 'à' HH'h'mm")}, annulée le {Local(b.AnnuleeLe, "d MMMM 'à' HH'h'mm")}")
            .ToList();
        var count = bookings.Count == 1 ? "1 annulation" : $"{bookings.Count} annulations";
        const string intro = "Séances annulées par les clients depuis le dernier récapitulatif :";
        var text = $"""
            {bonjour}

            {intro}
            {string.Join("\n", lines.Select(line => "- " + line))}

            Kineline, Tubize
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Annulations des clients</p>
              <p style="font-size:16px">{Html(intro)}</p>
              <ul style="font-size:16px;padding-left:22px">{string.Concat(lines.Select(line => $"<li>{Html(line)}</li>"))}</ul>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : {count} par les clients", text, html);
    }

    private static string Local(DateTimeOffset moment, string format) =>
        TimeZoneInfo.ConvertTime(moment, Brussels.Zone).ToString(format, French);

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
