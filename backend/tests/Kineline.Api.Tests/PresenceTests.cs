using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Presences;
using Kineline.Api.Features.Seances;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class PresenceTests(ApiFactory factory)
{
    private DateOnly Today => Brussels.Today(factory.Clock);

    private async Task<(HttpClient Http, Guid Id)> NewEmployeeAsync(RoleEmploye role)
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            CreeLe = factory.Clock.GetUtcNow(),
            Employe = new Employe { Role = role },
        };
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        }
        var http = factory.CreateClient();
        await http.PostAsJsonAsync("/auth/code", new { email });
        var code = await factory.Emails.NextCodeAsync(email);
        var session = (await (await http.PostAsJsonAsync("/auth/verify", new { email, code }))
            .Content.ReadFromJsonAsync<SessionResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return (http, user.Id);
    }

    // A session that started `startedMinutesAgo` minutes ago (negative: later), of a new activity.
    private async Task<Seance> NewSeanceAsync(int startedMinutesAgo = 10, short capacite = 16)
    {
        var debut = factory.Clock.GetUtcNow().AddMinutes(-startedMinutesAgo);
        var seance = new Seance
        {
            Activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = capacite },
            Debut = debut,
            Fin = debut.AddMinutes(45),
            Capacite = capacite,
            LimiteAnnulation = debut.AddHours(-6),
            Statut = StatutSeance.Planifiee,
        };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Seances.Add(seance);
        await db.SaveChangesAsync();
        return seance;
    }

    // A client with a pass for the session's activity; booked on it when `book`.
    private async Task<(Guid ClientId, long? ReservationId)> NewClientAsync(Seance seance, string nom, bool book = true, short nbSeances = 10)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var user = new Utilisateur
        {
            UserName = $"{Guid.NewGuid():N}@example.com",
            Nom = nom,
            Prenom = "Anne",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1950, 1, 1), Adresse = "Tubize", DateInscription = Today },
        };
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var abonnement = new Abonnement
        {
            ClientId = user.Id,
            Formule = new Formule { ActiviteId = seance.ActiviteId, Nom = "Test", NbSeances = nbSeances, ValiditeSemaines = 10, Prix = 100, ValableDes = Today },
            AcheteLe = factory.Clock.GetUtcNow(),
            DateDebut = Today.AddDays(-30),
            DateFin = Today.AddDays(40),
            NbSeances = nbSeances,
            PrixPaye = 100,
            Statut = StatutAbonnement.Actif,
        };
        db.Abonnements.Add(abonnement);
        await db.SaveChangesAsync();
        if (!book)
        {
            return (user.Id, null);
        }
        var reservation = new Reservation
        {
            ClientId = user.Id,
            SeanceId = seance.Id,
            AbonnementId = abonnement.Id,
            Statut = StatutReservation.Confirmee,
            ReserveeLe = factory.Clock.GetUtcNow(),
        };
        db.Reservations.Add(reservation);
        await db.SaveChangesAsync();
        return (user.Id, reservation.Id);
    }

    private async Task<Reservation> ReservationAsync(long id)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Reservations.SingleAsync(r => r.Id == id);
    }

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    [Fact]
    public async Task Front_desk_sees_the_waiting_list_in_the_order_places_are_offered()
    {
        var (desk, _) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync(startedMinutesAgo: -24 * 60, capacite: 1);
        await NewClientAsync(seance, "Dupont");
        var (first, _) = await NewClientAsync(seance, "Martin", book: false);
        var (offered, _) = await NewClientAsync(seance, "Maes", book: false);
        var (gone, _) = await NewClientAsync(seance, "Leroy", book: false);
        var now = factory.Clock.GetUtcNow();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.InscriptionsAttente.AddRange(
                new InscriptionAttente { ClientId = first, SeanceId = seance.Id, InscritLe = now.AddHours(-3), Statut = StatutAttente.EnAttente },
                new InscriptionAttente { ClientId = offered, SeanceId = seance.Id, InscritLe = now.AddHours(-2), Statut = StatutAttente.Notifiee, ExpireLe = now.AddHours(2) },
                new InscriptionAttente { ClientId = gone, SeanceId = seance.Id, InscritLe = now.AddHours(-4), Statut = StatutAttente.Retiree });
            await db.SaveChangesAsync();
        }

        var sheet = (await desk.GetFromJsonAsync<SeancePresences>($"/presences/seances/{seance.Id}"))!;

        Assert.Equal([offered, first], sheet.Attente.Select(a => a.ClientId));
        Assert.Equal(["prevenu", "en_attente"], sheet.Attente.Select(a => a.Statut));
        Assert.Equal("Maes", sheet.Attente[0].Nom);
    }

    [Fact]
    public async Task Day_lists_the_sessions_with_their_attendance()
    {
        var (desk, _) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync();
        var (_, reservationId) = await NewClientAsync(seance, "Dupont");
        await NewClientAsync(seance, "Martin");

        await desk.PutAsJsonAsync($"/presences/reservations/{reservationId}", new { presence = "present" });

        var day = (await desk.GetFromJsonAsync<JourResponse>("/presences"))!;
        Assert.Equal(Today, day.Jour);
        var listed = day.Seances.Single(s => s.Id == seance.Id);
        Assert.Equal(2, listed.Inscrits);
        Assert.Equal(1, listed.Pointes);
    }

    [Fact]
    public async Task Day_counts_the_waiting_list_of_each_session()
    {
        var (desk, _) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync(startedMinutesAgo: -60, capacite: 1);
        await NewClientAsync(seance, "Dupont");
        var (waiting, _) = await NewClientAsync(seance, "Martin", book: false);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.InscriptionsAttente.Add(new InscriptionAttente { ClientId = waiting, SeanceId = seance.Id, InscritLe = factory.Clock.GetUtcNow(), Statut = StatutAttente.EnAttente });
            await db.SaveChangesAsync();
        }

        var day = (await desk.GetFromJsonAsync<JourResponse>($"/presences?jour={Brussels.DateOf(seance.Debut):yyyy-MM-dd}"))!;

        Assert.Equal(1, day.Seances.Single(s => s.Id == seance.Id).EnAttente);
    }

    [Fact]
    public async Task To_do_lists_small_sessions_before_their_deadline_and_places_offered()
    {
        var (desk, _) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var now = factory.Clock.GetUtcNow();
        // A start whose cancellation deadline is less than a day away.
        var minutes = Enumerable.Range(1, 48).Select(h => h * 60)
            .First(m => SeanceAutoCancellation.DeadlineOf(now.AddMinutes(m)) is var deadline && deadline > now && deadline - now <= TimeSpan.FromDays(1));
        var small = await NewSeanceAsync(startedMinutesAgo: -minutes);
        await NewClientAsync(small, "Dupont");
        var full = await NewSeanceAsync(startedMinutesAgo: -minutes, capacite: 1);
        await NewClientAsync(full, "Peeters");
        var (offered, _) = await NewClientAsync(full, "Maes", book: false);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.InscriptionsAttente.Add(new InscriptionAttente { ClientId = offered, SeanceId = full.Id, InscritLe = now, Statut = StatutAttente.Notifiee, ExpireLe = now.AddHours(2) });
            await db.SaveChangesAsync();
        }

        var todo = (await desk.GetFromJsonAsync<ATraiterResponse>("/presences/a-traiter"))!;

        var menacee = todo.Menacees.Single(s => s.Id == small.Id);
        Assert.Equal(1, menacee.Inscrits);
        Assert.Equal(SeanceAutoCancellation.MaxInscrits + 1, menacee.Requis);
        Assert.Equal(SeanceAutoCancellation.DeadlineOf(small.Debut), menacee.Echeance, TimeSpan.FromMilliseconds(1));
        Assert.Equal("Maes", todo.PlacesProposees.Single(p => p.SeanceId == full.Id).Nom);
    }

    [Fact]
    public async Task Week_shows_the_sessions_to_fill_and_why_others_were_cancelled()
    {
        var (desk, _) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var small = await NewSeanceAsync(startedMinutesAgo: -3 * 24 * 60);
        await NewClientAsync(small, "Dupont");
        var cancelled = await NewSeanceAsync(startedMinutesAgo: -3 * 24 * 60);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Seances.Attach(cancelled);
            cancelled.Statut = StatutSeance.Annulee;
            cancelled.MotifAnnulation = "Chlore";
            await db.SaveChangesAsync();
        }

        var day = Brussels.DateOf(small.Debut);
        var week = (await desk.GetFromJsonAsync<SemaineResponse>($"/presences/semaine?jour={day:yyyy-MM-dd}"))!;

        Assert.Equal(DayOfWeek.Monday, week.Du.DayOfWeek);
        Assert.InRange(day, week.Du, week.Au);
        Assert.Equal((1, (int?)SeanceAutoCancellation.MaxInscrits + 1), week.Seances.Where(s => s.Id == small.Id).Select(s => (s.Inscrits, s.Requis)).Single());
        Assert.Equal((true, "Chlore", (int?)null), week.Seances.Where(s => s.Id == cancelled.Id).Select(s => (s.Annulee, s.Motif, s.Requis)).Single());
    }

    [Fact]
    public async Task Marking_records_the_employee_and_the_time()
    {
        var (desk, employeId) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync();
        var (_, reservationId) = await NewClientAsync(seance, "Dupont");

        var response = await desk.PutAsJsonAsync($"/presences/reservations/{reservationId}", new { presence = "absent" });
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);

        var reservation = await ReservationAsync(reservationId!.Value);
        Assert.Equal(Presence.Absent, reservation.Presence);
        Assert.Equal(employeId, reservation.PointeePar);
        Assert.Equal(factory.Clock.GetUtcNow(), reservation.PointeeLe!.Value, TimeSpan.FromMilliseconds(1));

        var inscrit = (await desk.GetFromJsonAsync<SeancePresences>($"/presences/seances/{seance.Id}"))!.Inscrits.Single();
        Assert.Equal("absent", inscrit.Presence);
        Assert.Equal(9, inscrit.SeancesRestantes);
    }

    [Fact]
    public async Task Cancelling_a_marked_booking_clears_its_attendance()
    {
        var (secretary, _) = await NewEmployeeAsync(RoleEmploye.Secretaire);
        var seance = await NewSeanceAsync(startedMinutesAgo: -5);
        var (clientId, reservationId) = await NewClientAsync(seance, "Dupont");
        await secretary.PutAsJsonAsync($"/presences/reservations/{reservationId}", new { presence = "present" });

        var response = await secretary.DeleteAsync($"/clients/{clientId}/reservations/{reservationId}");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var reservation = await ReservationAsync(reservationId!.Value);
        Assert.Equal(StatutReservation.Annulee, reservation.Statut);
        Assert.Equal(Presence.NonPointe, reservation.Presence);
        Assert.Null(reservation.PointeeLe);
        Assert.Null(reservation.PointeePar);
    }

    [Fact]
    public async Task All_present_marks_only_the_unmarked_clients()
    {
        var (desk, _) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync();
        var (_, absent) = await NewClientAsync(seance, "Dupont");
        await NewClientAsync(seance, "Martin");
        await NewClientAsync(seance, "Leroy");
        await desk.PutAsJsonAsync($"/presences/reservations/{absent}", new { presence = "absent" });

        var response = await desk.PostAsync($"/presences/seances/{seance.Id}/tous-presents", null);
        Assert.Equal(2, (await response.Content.ReadFromJsonAsync<TousPresentsResponse>())!.Pointes);

        var inscrits = (await desk.GetFromJsonAsync<SeancePresences>($"/presences/seances/{seance.Id}"))!.Inscrits;
        Assert.Equal(["absent", "present", "present"], inscrits.Select(i => i.Presence));
    }

    [Fact]
    public async Task Walk_in_client_is_added_present_while_there_is_room()
    {
        var (desk, employeId) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync(capacite: 2);
        await NewClientAsync(seance, "Dupont");
        var (walkIn, _) = await NewClientAsync(seance, "Martin", book: false);
        var (tooMany, _) = await NewClientAsync(seance, "Leroy", book: false);

        var added = await desk.PostAsJsonAsync($"/presences/seances/{seance.Id}/sans-reservation", new { clientId = walkIn });
        Assert.Equal(HttpStatusCode.Created, added.StatusCode);
        var inscrit = (await desk.GetFromJsonAsync<SeancePresences>($"/presences/seances/{seance.Id}"))!.Inscrits
            .Single(i => i.ClientId == walkIn);
        Assert.Equal("present", inscrit.Presence);
        Assert.Equal(employeId, (await ReservationAsync(inscrit.ReservationId)).PointeePar);

        var full = await desk.PostAsJsonAsync($"/presences/seances/{seance.Id}/sans-reservation", new { clientId = tooMany });
        Assert.Equal(HttpStatusCode.Conflict, full.StatusCode);
        Assert.Equal(ErrorCodes.SessionFull, await Code(full));
    }

    [Fact]
    public async Task Walk_in_client_gets_no_confirmation_email()
    {
        var (desk, _) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync();
        var (walkIn, _) = await NewClientAsync(seance, "Martin", book: false);
        var email = $"{Guid.NewGuid():N}@example.com";
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>();
            await users.SetEmailAsync((await users.FindByIdAsync(walkIn.ToString()))!, email);
        }

        var added = await desk.PostAsJsonAsync($"/presences/seances/{seance.Id}/sans-reservation", new { clientId = walkIn });

        Assert.Equal(HttpStatusCode.Created, added.StatusCode);
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(email, TimeSpan.FromMilliseconds(500)));
    }

    [Fact]
    public async Task Attendance_waits_for_the_day_and_skips_cancelled_sessions()
    {
        var (desk, _) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var tomorrow = await NewSeanceAsync(startedMinutesAgo: -24 * 60 - 60);
        var (_, early) = await NewClientAsync(tomorrow, "Dupont");
        var cancelled = await NewSeanceAsync();
        var (_, onCancelled) = await NewClientAsync(cancelled, "Martin");
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Seances
                .Where(s => s.Id == cancelled.Id)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.Statut, StatutSeance.Annulee));
        }

        foreach (var response in new[]
        {
            await desk.PutAsJsonAsync($"/presences/reservations/{early}", new { presence = "present" }),
            await desk.PutAsJsonAsync($"/presences/reservations/{onCancelled}", new { presence = "present" }),
            await desk.PostAsync($"/presences/seances/{cancelled.Id}/tous-presents", null),
        })
        {
            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
            Assert.Equal(ErrorCodes.SessionClosed, await Code(response));
        }
        Assert.Equal(Presence.NonPointe, (await ReservationAsync(early!.Value)).Presence);
    }

    [Fact]
    public async Task Clients_cannot_take_attendance()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/presences")).StatusCode);
    }
}
