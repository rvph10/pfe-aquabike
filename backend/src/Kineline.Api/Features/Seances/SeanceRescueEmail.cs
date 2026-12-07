using System.Globalization;
using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Seances;

public record SessionToSave(string Activite, DateTimeOffset Debut, int Manquants, string Link);

public static class SeanceRescueEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string to, string? prenom, IReadOnlyList<SessionToSave> seances, string profileLink, DateOnly today)
    {
        var bonjour = string.IsNullOrEmpty(prenom) ? "Bonjour," : $"Bonjour {prenom},";
        var first = seances[0];
        var subject = seances.Count == 1
            ? $"{Missing(first.Manquants)} pour la séance {first.Activite} {Of(DayOf(first.Debut, today))} à {TimeOf(first.Debut)}"
            : $"Il manque des personnes pour {seances.Count} séances";
        const int needed = SeanceAutoCancellation.MaxInscrits + 1;
        var intro = seances.Count == 1
            ? $"Cette séance a lieu à partir de {needed} inscrits. Sinon, elle est annulée."
            : $"Ces séances ont lieu à partir de {needed} inscrits. Sinon, elles sont annulées.";
        const string usable = "Votre carte vous permet de réserver une place.";
        const string optOut = "Vous ne souhaitez plus recevoir ces messages ? Désactivez-les dans votre profil";

        var lines = seances.Select(s => $"""
            {s.Activite}, {DayOf(s.Debut, today)} à {TimeOf(s.Debut)} : {Missing(s.Manquants).ToLowerInvariant()}
            Réserver : {s.Link}
            """);
        var text = $"""
            {bonjour}

            {intro}

            {string.Join("\n\n", lines)}

            {usable}

            {optOut} : {profileLink}
            Kineline, Tubize
            """;
        var blocks = seances.Select(s => $"""
              <p style="font-size:16px;margin:22px 0 8px"><strong>{Html(s.Activite)}</strong>, {Html($"{DayOf(s.Debut, today)} à {TimeOf(s.Debut)}")}<br>{Html(Missing(s.Manquants))}</p>
              <p style="margin:0 0 22px"><a href="{Html(s.Link)}" style="display:inline-block;background:#E0FE08;color:#005057;font-weight:800;text-transform:uppercase;text-decoration:none;padding:16px 22px">Réserver</a></p>
            """);
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:16px">{Html(bonjour)}</p>
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">{Html(seances.Count == 1 ? "Une séance a besoin de vous" : "Des séances ont besoin de vous")}</p>
              <p style="font-size:16px">{Html(intro)}</p>
            {string.Join("", blocks)}
              <p style="font-size:14px;color:#5C6A6C">{Html(usable)}</p>
              <p style="font-size:14px;color:#5C6A6C">{Html(optOut)} : <a href="{Html(profileLink)}" style="color:#005057;font-weight:600">mon profil</a>.</p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, subject, text, html);
    }

    private static string Missing(int manquants) =>
        manquants == 1 ? "Il manque 1 personne" : $"Il manque {manquants} personnes";

    private static string DayOf(DateTimeOffset debut, DateOnly today)
    {
        var day = Brussels.DateOf(debut);
        if (day == today) return "aujourd'hui";
        if (day == today.AddDays(1)) return "demain";
        return day.ToString("dddd d MMMM", French);
    }

    private static string Of(string day) => day switch
    {
        "aujourd'hui" => "d'aujourd'hui",
        "demain" => "de demain",
        _ => $"du {day}",
    };

    private static string TimeOf(DateTimeOffset debut) =>
        TimeZoneInfo.ConvertTime(debut, Brussels.Zone).ToString("HH'h'mm", French);

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
