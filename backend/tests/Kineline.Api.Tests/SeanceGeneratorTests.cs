using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Planning;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class SeanceGeneratorTests(ApiFactory factory)
{
    [Fact]
    public async Task Generates_coming_sessions_once_and_skips_closures()
    {
        var day = Brussels.Today(factory.Clock).AddDays(1);
        var closed = day.AddDays(7);
        var closedLast = day.AddDays(7 * (SeanceGenerator.WeeksAhead - 1));
        var activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 12 };
        DateOnly otherActivityClosed;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            // On a day the whole centre is closed, the other activity's closure would prove nothing, and the dev seed
            // closes the centre at Christmas.
            var centreClosures = await db.Fermetures.Where(f => f.ActiviteId == null).ToListAsync();
            otherActivityClosed = Enumerable.Range(2, SeanceGenerator.WeeksAhead - 3)
                .Select(week => day.AddDays(7 * week))
                .First(d => !centreClosures.Any(f => d >= f.DateDebut && d <= f.DateFin));
            db.Creneaux.Add(new Creneau
            {
                Activite = activite,
                JourSemaine = (short)(day.DayOfWeek == DayOfWeek.Sunday ? 7 : (int)day.DayOfWeek),
                HeureDebut = new TimeOnly(18, 30),
                JoursAvantLimite = 0,
                HeureLimite = new TimeOnly(12, 0),
            });
            db.Fermetures.AddRange(
                new Fermeture { DateDebut = closed, DateFin = closed, Motif = "Test" },
                new Fermeture { DateDebut = closedLast, DateFin = closedLast, Motif = "Test" },
                new Fermeture
                {
                    DateDebut = otherActivityClosed,
                    DateFin = otherActivityClosed,
                    Motif = "Test",
                    Activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 12 },
                });
            await db.SaveChangesAsync();
        }

        var generator = factory.Services.GetRequiredService<SeanceGenerator>();
        await generator.GenerateAsync(CancellationToken.None);
        Assert.Equal(0, await generator.GenerateAsync(CancellationToken.None));

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var seances = await db.Seances.Where(s => s.ActiviteId == activite.Id).OrderBy(s => s.Debut).ToListAsync();
            // Other closures (the dev seed's Christmas holidays) may also fall in the period.
            var fermetures = await db.Fermetures.ToListAsync();
            var expected = Enumerable.Range(0, SeanceGenerator.WeeksAhead)
                .Select(week => day.AddDays(7 * week))
                .Where(d => !fermetures.Any(f => (f.ActiviteId == null || f.ActiviteId == activite.Id) && d >= f.DateDebut && d <= f.DateFin));

            Assert.DoesNotContain(closed, expected);
            Assert.DoesNotContain(closedLast, expected);
            Assert.Contains(otherActivityClosed, expected);
            Assert.Equal(expected, seances.Select(s => Brussels.DateOf(s.Debut)));
            var first = seances[0];
            Assert.Equal(new TimeOnly(18, 30), TimeOnly.FromDateTime(TimeZoneInfo.ConvertTime(first.Debut, Brussels.Zone).DateTime));
            Assert.Equal(TimeSpan.FromMinutes(45), first.Fin - first.Debut);
            Assert.Equal(new TimeOnly(12, 0), TimeOnly.FromDateTime(TimeZoneInfo.ConvertTime(first.LimiteAnnulation, Brussels.Zone).DateTime));
            Assert.Equal(12, first.Capacite);
        }
    }
}
