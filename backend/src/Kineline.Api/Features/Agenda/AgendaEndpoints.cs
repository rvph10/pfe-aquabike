using System.Globalization;
using System.Text;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Agenda;

// A booked session added to the client's own calendar from a .ics file. Public like the planning: the file holds
// the session and the centre's address, nothing about the client, so the phone's browser opens it without signing in.
public static class AgendaEndpoints
{
    private const string Address = "Kineline, Rue du Boulet 9-15, 1480 Tubize";

    public static void MapAgendaEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/seances/{id:long}/agenda.ics", GetEvent);
    }

    private static async Task<IResult> GetEvent(long id, HttpResponse response, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        var seance = await db.Seances
            .Where(s => s.Id == id && s.Statut != StatutSeance.Annulee)
            .Select(s => new { s.Activite.Nom, s.Debut, s.Fin })
            .FirstOrDefaultAsync(ct);
        if (seance is null)
        {
            return ApiProblem.Create(StatusCodes.Status404NotFound, ErrorCodes.NotFound, "Séance introuvable.");
        }

        // Inline: the iPhone's browser offers to add it to the calendar at once; a computer saves it under this name.
        response.Headers.ContentDisposition = $"inline; filename=\"kineline-{Brussels.DateOf(seance.Debut):yyyy-MM-dd}.ics\"";
        var lines = new[]
        {
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Kineline//Reservations//FR",
            "BEGIN:VEVENT",
            // The same session added twice updates the event instead of copying it.
            $"UID:seance-{id}@kineline.be",
            $"DTSTAMP:{Utc(time.GetUtcNow())}",
            $"DTSTART:{Utc(seance.Debut)}",
            $"DTEND:{Utc(seance.Fin)}",
            $"SUMMARY:{Text(seance.Nom)}",
            $"LOCATION:{Text(Address)}",
            "END:VEVENT",
            "END:VCALENDAR",
        };
        return TypedResults.Text(string.Join("\r\n", lines) + "\r\n", "text/calendar", Encoding.UTF8);
    }

    // In UTC, every calendar shows the session at its Brussels hour on a phone set to Belgium, summer time included,
    // without a time zone block to keep in the file.
    private static string Utc(DateTimeOffset instant) =>
        instant.UtcDateTime.ToString("yyyyMMdd'T'HHmmss'Z'", CultureInfo.InvariantCulture);

    // RFC 5545 text: backslashes, commas, semicolons and line breaks are escaped.
    private static string Text(string value) =>
        value.Replace("\\", "\\\\").Replace(";", "\\;").Replace(",", "\\,").Replace("\n", "\\n");
}
