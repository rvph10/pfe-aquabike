using System.Globalization;
using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Clients;

public record CancelledSeance(string Activite, DateTimeOffset Debut);

// The client can no longer sign in to see that their bookings are gone.
public static class ClientDisabledEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");
    private const string Contact = "Pour toute question, contactez l'accueil au 02 355 33 24.";

    public static EmailMessage Create(string to, string? prenom, IReadOnlyList<CancelledSeance> seances)
    {
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var lines = seances.Select(s => $"{s.Activite} du {Local(s.Debut)}").ToList();
        const string intro = "Le centre a désactivé votre compte Kineline. Vos réservations à venir sont annulées :";
        var text = $"""
            {bonjour}

            {intro}
            {string.Join("\n", lines.Select(line => "- " + line))}

            {Contact}
            Kineline, Tubize
            """;
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Compte désactivé</p>
              <p style="font-size:16px">{Html(intro)}</p>
              <ul style="font-size:16px;padding-left:22px">{string.Concat(lines.Select(line => $"<li>{Html(line)}</li>"))}</ul>
              <p style="font-size:14px;color:#5C6A6C">{Html(Contact)}</p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, "Kineline : compte désactivé, réservations annulées", text, html);
    }

    private static string Local(DateTimeOffset moment) =>
        TimeZoneInfo.ConvertTime(moment, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
