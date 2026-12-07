using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class AgendaTests(ApiFactory factory)
{
    private async Task<Seance> NewSeanceAsync(DateOnly day, TimeSpan at, StatutSeance statut = StatutSeance.Planifiee)
    {
        var debut = Brussels.StartOf(day).Add(at);
        var seance = new Seance
        {
            Activite = new Activite { Nom = $"Aqua; test, {Guid.NewGuid():N}", Capacite = 16 },
            Debut = debut,
            Fin = debut.AddMinutes(45),
            Capacite = 16,
            LimiteAnnulation = debut.AddHours(-6),
            Statut = statut,
        };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Seances.Add(seance);
        await db.SaveChangesAsync();
        return seance;
    }

    [Fact]
    public async Task Event_holds_the_session_hours_and_the_centre_address_without_signing_in()
    {
        var seance = await NewSeanceAsync(new DateOnly(2027, 1, 12), new TimeSpan(18, 30, 0));

        var response = await factory.CreateClient().GetAsync($"/seances/{seance.Id}/agenda.ics");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/calendar", response.Content.Headers.ContentType!.MediaType);
        Assert.Equal("utf-8", response.Content.Headers.ContentType.CharSet);
        Assert.Equal("inline", response.Content.Headers.ContentDisposition!.DispositionType);
        Assert.Equal("kineline-2027-01-12.ics", response.Content.Headers.ContentDisposition.FileName);
        var body = await response.Content.ReadAsStringAsync();
        var lines = body.Split("\r\n");
        Assert.DoesNotContain(lines, line => line.Contains('\n'));
        Assert.Equal("BEGIN:VCALENDAR", lines[0]);
        Assert.Contains($"UID:seance-{seance.Id}@kineline.be", lines);
        // 18:30 in Brussels is 17:30 in UTC in winter.
        Assert.Contains("DTSTART:20270112T173000Z", lines);
        Assert.Contains("DTEND:20270112T181500Z", lines);
        Assert.Contains($"SUMMARY:{seance.Activite.Nom.Replace(";", "\\;").Replace(",", "\\,")}", lines);
        Assert.Contains("LOCATION:Kineline\\, Rue du Boulet 9-15\\, 1480 Tubize", lines);
        Assert.Equal(["END:VCALENDAR", ""], lines[^2..]);
    }

    [Fact]
    public async Task Event_follows_summer_time()
    {
        var seance = await NewSeanceAsync(new DateOnly(2027, 7, 13), new TimeSpan(9, 0, 0));

        var body = await factory.CreateClient().GetStringAsync($"/seances/{seance.Id}/agenda.ics");

        Assert.Contains("DTSTART:20270713T070000Z\r\n", body);
        Assert.Contains("DTEND:20270713T074500Z\r\n", body);
    }

    [Fact]
    public async Task Cancelled_or_unknown_session_has_no_event()
    {
        var cancelled = await NewSeanceAsync(new DateOnly(2027, 1, 13), new TimeSpan(10, 0, 0), StatutSeance.Annulee);
        var http = factory.CreateClient();

        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync($"/seances/{cancelled.Id}/agenda.ics")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync($"/seances/{long.MaxValue}/agenda.ics")).StatusCode);
    }
}
