using System.Globalization;
using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Seances;

public record AutoCancelledSeance(string Activite, DateTimeOffset Debut, int Inscrits);

// Sent to the admins and the secretaries as soon as SeanceAutoCancellation runs: the teacher must not come.
public static class AutoCancellationEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string to, string? prenom, IReadOnlyList<AutoCancelledSeance> seances)
    {
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var lines = seances
            .Select(s => $"{s.Activite} du {Local(s.Debut)} : {(s.Inscrits == 1 ? "1 inscrit prévenu" : $"{s.Inscrits} inscrits prévenus")}")
            .ToList();
        var count = seances.Count == 1 ? "1 séance annulée" : $"{seances.Count} séances annulées";
        var intro = $"Trop peu d'inscrits à l'heure limite ({SeanceAutoCancellation.MaxInscrits} ou moins) : l'application a annulé ces séances et prévenu les clients.";
        var text = $"""
            {bonjour}

            {intro}
            {string.Join("\n", lines.Select(line => "- " + line))}

            Kineline, Tubize
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Séances annulées automatiquement</p>
              <p style="font-size:16px">{Html(intro)}</p>
              <ul style="font-size:16px;padding-left:22px">{string.Concat(lines.Select(line => $"<li>{Html(line)}</li>"))}</ul>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : {count} automatiquement", text, html);
    }

    private static string Local(DateTimeOffset moment) =>
        TimeZoneInfo.ConvertTime(moment, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
