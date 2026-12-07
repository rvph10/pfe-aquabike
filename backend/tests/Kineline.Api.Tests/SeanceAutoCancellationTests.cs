using System.Net.Http.Headers;
using System.Net.Http.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Reservations;
using Kineline.Api.Features.Seances;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class SeanceAutoCancellationTests(ApiFactory factory)
{
    private DateOnly Today => Brussels.Today(factory.Clock);

    private static DateTimeOffset At(DateOnly day, TimeOnly local)
    {
        var time = day.ToDateTime(local);
        return new DateTimeOffset(time, Brussels.Zone.GetUtcOffset(time)).ToUniversalTime();
    }

    // The clock only moves forward: it goes to the next time it reads `local` in Brussels.
    private void AdvanceTo(TimeOnly local)
    {
        var now = factory.Clock.GetUtcNow();
        var target = At(Brussels.DateOf(now), local);
        if (target <= now)
        {
            target = At(Brussels.DateOf(now).AddDays(1), local);
        }
        factory.Clock.Advance(target - now);
    }

    private Task<int> RunAsync() =>
        factory.Services.GetRequiredService<SeanceAutoCancellation>().CancelAsync(CancellationToken.None);

    private async Task<Seance> NewSeanceAsync(DateTimeOffset debut, StatutSeance statut = StatutSeance.Planifiee)
    {
        var seance = new Seance
        {
            Activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16 },
            Debut = debut,
            Fin = debut.AddMinutes(45),
            Capacite = 16,
            LimiteAnnulation = debut.AddHours(-6),
            Statut = statut,
            MotifAnnulation = statut == StatutSeance.Annulee ? "Professeur malade" : null,
        };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Seances.Add(seance);
        await db.SaveChangesAsync();
        return seance;
    }

    // A client with a 10-session pass for the activity, booked on the session or on its waiting list.
    private async Task<string> NewClientAsync(Seance seance, bool waiting = false)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        await using var scope = factory.Services.CreateAsyncScope();
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Prenom = "Anne",
            Nom = "Dubois",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1950, 1, 1), Adresse = "Tubize", DateInscription = Today },
        };
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var abonnement = new Abonnement
        {
            ClientId = user.Id,
            Formule = new Formule { ActiviteId = seance.ActiviteId, Nom = "10 séances", NbSeances = 10, ValiditeSemaines = 10, Prix = 105, ValableDes = Today },
            AcheteLe = factory.Clock.GetUtcNow(),
            DateDebut = Today.AddDays(-7),
            DateFin = Today.AddDays(30),
            NbSeances = 10,
            PrixPaye = 105,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        if (waiting)
        {
            db.InscriptionsAttente.Add(new InscriptionAttente
            {
                ClientId = user.Id,
                SeanceId = seance.Id,
                InscritLe = factory.Clock.GetUtcNow(),
                Statut = StatutAttente.EnAttente,
            });
        }
        else
        {
            db.Reservations.Add(new Reservation
            {
                ClientId = user.Id,
                SeanceId = seance.Id,
                AbonnementId = abonnement.Id,
                Statut = StatutReservation.Confirmee,
                ReserveeLe = factory.Clock.GetUtcNow(),
            });
        }
        await db.SaveChangesAsync();
        return email;
    }

    private async Task<List<string>> NewClientsAsync(Seance seance, int count)
    {
        var emails = new List<string>();
        for (var i = 0; i < count; i++)
        {
            emails.Add(await NewClientAsync(seance));
        }
        return emails;
    }

    private async Task<HttpClient> SignInAsync(string email)
    {
        var http = factory.CreateClient();
        await http.PostAsJsonAsync("/auth/code", new { email });
        var code = await factory.Emails.NextCodeAsync(email);
        var session = (await (await http.PostAsJsonAsync("/auth/verify", new { email, code }))
            .Content.ReadFromJsonAsync<SessionResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return http;
    }

    private async Task<(StatutSeance Statut, string? Motif)> StatutOfAsync(Seance seance)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var row = await db.Seances.Where(s => s.Id == seance.Id).Select(s => new { s.Statut, s.MotifAnnulation }).SingleAsync();
        return (row.Statut, row.MotifAnnulation);
    }

    [Fact]
    public async Task An_evening_class_with_six_clients_is_cancelled_four_hours_before_it_starts()
    {
        AdvanceTo(new TimeOnly(14, 29));
        var small = await NewSeanceAsync(At(Today, new TimeOnly(18, 30)));
        var booked = await NewClientsAsync(small, 6);
        var waiting = await NewClientAsync(small, waiting: true);
        var full = await NewSeanceAsync(At(Today, new TimeOnly(18, 30)));
        await NewClientsAsync(full, 7);

        await RunAsync();
        Assert.Equal(StatutSeance.Planifiee, (await StatutOfAsync(small)).Statut);

        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        await RunAsync();
        Assert.Equal((StatutSeance.Annulee, SeanceAutoCancellation.Motif), await StatutOfAsync(small));
        Assert.Equal(StatutSeance.Planifiee, (await StatutOfAsync(full)).Statut);
        foreach (var email in booked)
        {
            Assert.Contains(SeanceAutoCancellation.Motif, (await factory.Emails.NextAsync(email)).TextBody);
        }
        await factory.Emails.NextAsync(waiting);
    }

    [Fact]
    public async Task A_morning_class_with_few_clients_is_cancelled_at_8_pm_the_day_before_and_gives_the_session_back()
    {
        AdvanceTo(new TimeOnly(19, 59));
        var seance = await NewSeanceAsync(At(Today.AddDays(1), new TimeOnly(9, 0)));
        var email = await NewClientAsync(seance);

        await RunAsync();
        Assert.Equal(StatutSeance.Planifiee, (await StatutOfAsync(seance)).Statut);

        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        await RunAsync();
        Assert.Equal((StatutSeance.Annulee, SeanceAutoCancellation.Motif), await StatutOfAsync(seance));
        var sent = await factory.Emails.NextAsync(email);
        Assert.Contains("annulée", sent.Subject);

        var http = await SignInAsync(email);
        Assert.Equal(10, (await http.GetFromJsonAsync<AbonnementResponse[]>("/abonnements"))!.Single().SeancesRestantes);
        Assert.True(Assert.Single((await http.GetFromJsonAsync<MyReservation[]>("/reservations"))!).SeanceAnnulee);
    }

    [Fact]
    public async Task A_cancelled_or_started_session_is_left_alone()
    {
        var now = DateTimeOffset.FromUnixTimeSeconds(factory.Clock.GetUtcNow().ToUnixTimeSeconds());
        var started = await NewSeanceAsync(now.AddMinutes(-10));
        var cancelled = await NewSeanceAsync(now.AddHours(1), StatutSeance.Annulee);
        var email = await NewClientAsync(cancelled);

        await RunAsync();
        Assert.Equal((StatutSeance.Planifiee, null), await StatutOfAsync(started));
        Assert.Equal((StatutSeance.Annulee, "Professeur malade"), await StatutOfAsync(cancelled));
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(email, TimeSpan.FromMilliseconds(300)));
    }

    [Theory]
    // Spring forward on 28 March 2027, fall back on 25 October 2026: 20:00 the day before keeps its local time.
    [InlineData("2027-03-29T07:00:00Z", "2027-03-28T18:00:00Z")]
    [InlineData("2027-03-28T08:00:00Z", "2027-03-27T19:00:00Z")]
    [InlineData("2026-10-25T09:00:00Z", "2026-10-24T18:00:00Z")]
    [InlineData("2027-03-28T16:30:00Z", "2027-03-28T12:30:00Z")]
    public void Deadline_follows_brussels_time(string debut, string deadline)
    {
        Assert.Equal(DateTimeOffset.Parse(deadline), SeanceAutoCancellation.DeadlineOf(DateTimeOffset.Parse(debut)));
    }
}
