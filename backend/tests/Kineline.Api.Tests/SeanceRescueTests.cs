using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Account;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Planning;
using Kineline.Api.Features.Reservations;
using Kineline.Api.Features.Seances;
using Kineline.Api.Features.Statistiques;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class SeanceRescueTests(ApiFactory factory)
{
    private static readonly TimeSpan NoEmail = TimeSpan.FromMilliseconds(300);

    private DateOnly Today => Brussels.Today(factory.Clock);

    private static DateTimeOffset At(DateOnly day, TimeOnly local)
    {
        var time = day.ToDateTime(local);
        return new DateTimeOffset(time, Brussels.Zone.GetUtcOffset(time)).ToUniversalTime();
    }

    // The service is not hosted in tests: each test runs it at the moment it needs, without moving the clock.
    // Sessions are put far ahead so that a run does not reach the sessions of other tests.
    private Task<int> RunAsync(DateTimeOffset now) =>
        ActivatorUtilities.CreateInstance<SeanceRescue>(factory.Services).RescueAsync(now, CancellationToken.None);

    private async Task<long> NewActiviteAsync()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16 };
        db.Activites.Add(activite);
        await db.SaveChangesAsync();
        return activite.Id;
    }

    private async Task<Seance> NewSeanceAsync(long activiteId, DateTimeOffset debut, string? motifAnnulation = null, short capacite = 16)
    {
        var seance = new Seance
        {
            ActiviteId = activiteId,
            Debut = debut,
            Fin = debut.AddMinutes(45),
            Capacite = capacite,
            LimiteAnnulation = debut.AddHours(-6),
            Statut = motifAnnulation is null ? StatutSeance.Planifiee : StatutSeance.Annulee,
            MotifAnnulation = motifAnnulation,
        };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Seances.Add(seance);
        await db.SaveChangesAsync();
        return seance;
    }

    // A client with a 10-session pass for `activite` valid until `cardEnd`, booked on `booked` or waiting for it.
    private async Task<(Guid Id, string Email)> NewClientAsync(
        long activiteId,
        DateOnly cardEnd,
        Seance? booked = null,
        Seance? waiting = null,
        bool actif = true,
        bool withEmail = true,
        bool recevoirRelances = true)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        await using var scope = factory.Services.CreateAsyncScope();
        var user = new Utilisateur
        {
            UserName = email,
            Email = withEmail ? email : null,
            EmailConfirmed = withEmail,
            Prenom = "Anne",
            Nom = "Dubois",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client
            {
                DateNaissance = new DateOnly(1950, 1, 1),
                Adresse = "Tubize",
                DateInscription = Today,
                Actif = actif,
                RecevoirRelances = recevoirRelances,
            },
        };
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var abonnement = new Abonnement
        {
            ClientId = user.Id,
            Formule = new Formule { ActiviteId = activiteId, Nom = "10 séances", NbSeances = 10, ValiditeSemaines = 10, Prix = 105, ValableDes = Today },
            AcheteLe = factory.Clock.GetUtcNow(),
            DateDebut = Today,
            DateFin = cardEnd,
            NbSeances = 10,
            PrixPaye = 105,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        if (booked is not null)
        {
            db.Reservations.Add(new Reservation
            {
                ClientId = user.Id,
                SeanceId = booked.Id,
                AbonnementId = abonnement.Id,
                Statut = StatutReservation.Confirmee,
                ReserveeLe = factory.Clock.GetUtcNow(),
            });
        }
        if (waiting is not null)
        {
            db.InscriptionsAttente.Add(new InscriptionAttente
            {
                ClientId = user.Id,
                SeanceId = waiting.Id,
                InscritLe = factory.Clock.GetUtcNow(),
                Statut = StatutAttente.EnAttente,
            });
        }
        await db.SaveChangesAsync();
        return (user.Id, email);
    }

    // A place held for a client of the waiting list until they answer.
    private async Task HoldPlaceAsync(Seance seance, Guid clientId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.InscriptionsAttente.Add(new InscriptionAttente
        {
            ClientId = clientId,
            SeanceId = seance.Id,
            InscritLe = factory.Clock.GetUtcNow(),
            Statut = StatutAttente.Notifiee,
            NotifieeLe = factory.Clock.GetUtcNow(),
            ExpireLe = factory.Clock.GetUtcNow().AddHours(2),
        });
        await db.SaveChangesAsync();
    }

    private async Task<DateTimeOffset?> RelanceLeOfAsync(Seance seance)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.Seances.Where(s => s.Id == seance.Id).Select(s => s.RelanceLe).SingleAsync();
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

    private async Task<HttpClient> NewAdminAsync()
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(new Utilisateur
            {
                UserName = email,
                Email = email,
                EmailConfirmed = true,
                CreeLe = factory.Clock.GetUtcNow(),
                Employe = new Employe { Role = RoleEmploye.Admin },
            });
        }
        return await SignInAsync(email);
    }

    [Fact]
    public async Task A_small_class_is_offered_once_a_day_before_its_deadline_to_the_clients_who_could_come()
    {
        var day = Today.AddDays(500);
        var debut = At(day, new TimeOnly(18, 30));
        var opens = SeanceAutoCancellation.DeadlineOf(debut).AddHours(-24);
        var activite = await NewActiviteAsync();
        var seance = await NewSeanceAsync(activite, debut);
        var cardEnd = day.AddDays(30);
        var booked = new List<string>();
        for (var i = 0; i < 5; i++)
        {
            booked.Add((await NewClientAsync(seance.ActiviteId, cardEnd, booked: seance)).Email);
        }
        var (_, invited) = await NewClientAsync(seance.ActiviteId, cardEnd);
        var excluded = new[]
        {
            (await NewClientAsync(activite, cardEnd, waiting: seance)).Email,
            (await NewClientAsync(await NewActiviteAsync(), cardEnd)).Email,
            (await NewClientAsync(activite, day.AddDays(-1))).Email,
            (await NewClientAsync(activite, cardEnd, actif: false)).Email,
            (await NewClientAsync(activite, cardEnd, recevoirRelances: false)).Email,
        };
        await NewClientAsync(seance.ActiviteId, cardEnd, withEmail: false);

        Assert.Equal(0, await RunAsync(opens.AddMinutes(-1)));
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(invited, NoEmail));

        Assert.Equal(1, await RunAsync(opens));
        var email = await factory.Emails.NextAsync(invited);
        Assert.StartsWith("Il manque 2 personnes pour la séance Test ", email.Subject);
        Assert.EndsWith(" de demain à 18h30", email.Subject);
        Assert.Contains($"/seance/{seance.Id}", email.TextBody);
        Assert.Contains("/profil", email.TextBody);
        foreach (var other in booked.Concat(excluded))
        {
            await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(other, NoEmail));
        }

        // A restart or the next run do not send it again, even to a client who could come since.
        var (_, late) = await NewClientAsync(seance.ActiviteId, cardEnd);
        Assert.Equal(0, await RunAsync(opens.AddMinutes(5)));
        Assert.Equal(0, await RunAsync(opens.AddHours(23)));
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(late, NoEmail));
    }

    [Fact]
    public async Task A_class_with_seven_clients_or_past_its_deadline_is_not_offered()
    {
        var day = Today.AddDays(505);
        var full = await NewSeanceAsync(await NewActiviteAsync(), At(day, new TimeOnly(18, 30)));
        var cardEnd = day.AddDays(30);
        for (var i = 0; i < 7; i++)
        {
            await NewClientAsync(full.ActiviteId, cardEnd, booked: full);
        }
        var (_, fullInvited) = await NewClientAsync(full.ActiviteId, cardEnd);
        var morning = await NewSeanceAsync(await NewActiviteAsync(), At(day, new TimeOnly(9, 0)));
        var (_, morningInvited) = await NewClientAsync(morning.ActiviteId, cardEnd);

        // The morning class's deadline was at 20:00 the day before.
        await RunAsync(At(day.AddDays(-1), new TimeOnly(20, 0)));
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(fullInvited, NoEmail));
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(morningInvited, NoEmail));
    }

    [Fact]
    public async Task A_client_gets_one_email_a_day_listing_every_class_to_save()
    {
        var day = Today.AddDays(510);
        var activite = await NewActiviteAsync();
        var first = await NewSeanceAsync(activite, At(day, new TimeOnly(18, 30)));
        var second = await NewSeanceAsync(activite, At(day, new TimeOnly(19, 30)));
        var third = await NewSeanceAsync(activite, At(day, new TimeOnly(20, 30)));
        var (_, invited) = await NewClientAsync(first.ActiviteId, day.AddDays(30));

        // 18:30 and 19:30 are to save from 14:30 and 15:30 the day before, 20:30 from 16:30.
        Assert.Equal(1, await RunAsync(At(day.AddDays(-1), new TimeOnly(16, 0))));
        var email = await factory.Emails.NextAsync(invited);
        Assert.Equal("Il manque des personnes pour 2 séances", email.Subject);
        Assert.Contains($"/seance/{first.Id}", email.TextBody);
        Assert.Contains($"/seance/{second.Id}", email.TextBody);
        Assert.Contains("demain à 18h30 : il manque 7 personnes", email.TextBody);

        // The client already had today's email: 20:30 waits for the next day, still before its deadline at 16:30.
        Assert.Equal(0, await RunAsync(At(day.AddDays(-1), new TimeOnly(16, 30))));
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(invited, NoEmail));
        Assert.Null(await RelanceLeOfAsync(third));

        Assert.Equal(1, await RunAsync(At(day, new TimeOnly(8, 0))));
        Assert.EndsWith("d'aujourd'hui à 20h30", (await factory.Emails.NextAsync(invited)).Subject);
        Assert.NotNull(await RelanceLeOfAsync(third));
    }

    [Fact]
    public async Task A_class_with_nobody_to_ask_is_tried_again_at_the_next_run()
    {
        var day = Today.AddDays(515);
        var seance = await NewSeanceAsync(await NewActiviteAsync(), At(day, new TimeOnly(18, 30)));
        var opens = SeanceAutoCancellation.DeadlineOf(seance.Debut).AddHours(-24);

        Assert.Equal(0, await RunAsync(opens));
        Assert.Null(await RelanceLeOfAsync(seance));

        var (_, invited) = await NewClientAsync(seance.ActiviteId, day.AddDays(30));
        Assert.Equal(1, await RunAsync(opens.AddMinutes(5)));
        await factory.Emails.NextAsync(invited);
        Assert.NotNull(await RelanceLeOfAsync(seance));
    }

    [Fact]
    public async Task A_full_class_is_not_offered_and_the_missing_count_stops_at_the_free_places()
    {
        var day = Today.AddDays(520);
        var cardEnd = day.AddDays(30);
        var full = await NewSeanceAsync(await NewActiviteAsync(), At(day, new TimeOnly(18, 30)), capacite: 6);
        for (var i = 0; i < 4; i++)
        {
            await NewClientAsync(full.ActiviteId, cardEnd, booked: full);
        }
        await HoldPlaceAsync(full, (await NewClientAsync(full.ActiviteId, cardEnd)).Id);
        await HoldPlaceAsync(full, (await NewClientAsync(full.ActiviteId, cardEnd)).Id);
        var (_, fullInvited) = await NewClientAsync(full.ActiviteId, cardEnd);
        var small = await NewSeanceAsync(await NewActiviteAsync(), At(day, new TimeOnly(18, 30)), capacite: 4);
        await NewClientAsync(small.ActiviteId, cardEnd, booked: small);
        await NewClientAsync(small.ActiviteId, cardEnd, booked: small);
        var (_, smallInvited) = await NewClientAsync(small.ActiviteId, cardEnd);

        Assert.Equal(1, await RunAsync(SeanceAutoCancellation.DeadlineOf(full.Debut).AddHours(-24)));
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(fullInvited, NoEmail));
        Assert.Null(await RelanceLeOfAsync(full));
        Assert.StartsWith("Il manque 2 personnes", (await factory.Emails.NextAsync(smallInvited)).Subject);
    }

    [Fact]
    public async Task Planning_and_session_show_the_clients_missing_while_the_class_is_to_save()
    {
        var now = factory.Clock.GetUtcNow();
        // The one evening class at 18:30 whose deadline, 4 hours before, comes within the next day.
        var debut = Enumerable.Range(0, 3)
            .Select(days => At(Today.AddDays(days), new TimeOnly(18, 30)))
            .First(d => d.AddHours(-4) > now && d.AddHours(-28) <= now);
        var activite = await NewActiviteAsync();
        var seance = await NewSeanceAsync(activite, debut);
        var later = await NewSeanceAsync(activite, debut.AddDays(3));
        var full = await NewSeanceAsync(await NewActiviteAsync(), debut, capacite: 2);
        await NewClientAsync(full.ActiviteId, Today.AddDays(30), booked: full);
        await HoldPlaceAsync(full, (await NewClientAsync(full.ActiviteId, Today.AddDays(30))).Id);
        var cardEnd = Today.AddDays(30);
        for (var i = 0; i < 5; i++)
        {
            await NewClientAsync(seance.ActiviteId, cardEnd, booked: seance);
        }
        var http = factory.CreateClient();

        async Task<PlanningSeance> InPlanning(Seance s) =>
            (await http.GetFromJsonAsync<PlanningResponse>($"/planning?du={Brussels.DateOf(s.Debut):yyyy-MM-dd}"))!.Seances.Single(p => p.Id == s.Id);

        Assert.Equal(2, (await InPlanning(seance)).Manquants);
        Assert.Equal(2, (await http.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!.Manquants);
        Assert.Null((await InPlanning(later)).Manquants);
        Assert.Null((await InPlanning(full)).Manquants);
        Assert.Null((await http.GetFromJsonAsync<SeanceResponse>($"/seances/{full.Id}"))!.Manquants);

        await NewClientAsync(seance.ActiviteId, cardEnd, booked: seance);
        await NewClientAsync(seance.ActiviteId, cardEnd, booked: seance);
        Assert.Null((await InPlanning(seance)).Manquants);
        Assert.Null((await http.GetFromJsonAsync<SeanceResponse>($"/seances/{seance.Id}"))!.Manquants);
    }

    [Fact]
    public async Task A_client_turns_the_emails_off_in_their_profile()
    {
        var (_, email) = await NewClientAsync(await NewActiviteAsync(), Today.AddDays(30));
        var http = await SignInAsync(email);
        Assert.True((await http.GetFromJsonAsync<MeResponse>("/me"))!.RecevoirRelances);

        var off = await http.PutAsJsonAsync("/me/relances", new { recevoir = false });

        Assert.Equal(HttpStatusCode.NoContent, off.StatusCode);
        Assert.False((await http.GetFromJsonAsync<MeResponse>("/me"))!.RecevoirRelances);
        var admin = await NewAdminAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await admin.PutAsJsonAsync("/me/relances", new { recevoir = false })).StatusCode);
    }

    [Fact]
    public async Task Statistics_count_the_classes_saved_and_cancelled_after_the_emails()
    {
        var admin = await NewAdminAsync();
        var before = (await admin.GetFromJsonAsync<StatistiquesResponse>("/statistiques"))!.Relances;
        var now = factory.Clock.GetUtcNow();
        var activite = await NewActiviteAsync();
        var saved = await NewSeanceAsync(activite, now.AddDays(-3));
        var cancelled = await NewSeanceAsync(activite, now.AddDays(-2), SeanceAutoCancellation.Motif);
        var teacherIll = await NewSeanceAsync(activite, now.AddDays(-2).AddHours(1), "Professeur malade");
        var coming = await NewSeanceAsync(activite, now.AddDays(1));
        await NewSeanceAsync(activite, now.AddDays(-1));
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            long[] ids = [saved.Id, cancelled.Id, teacherIll.Id, coming.Id];
            await db.Seances.Where(s => ids.Contains(s.Id)).ExecuteUpdateAsync(s => s.SetProperty(x => x.RelanceLe, now.AddDays(-4)));
        }

        var after = (await admin.GetFromJsonAsync<StatistiquesResponse>("/statistiques"))!.Relances;

        Assert.Equal((before.Sauvees + 1, before.Annulees + 1), (after.Sauvees, after.Annulees));
    }
}
