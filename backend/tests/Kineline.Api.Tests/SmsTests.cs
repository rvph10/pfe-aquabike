using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Reservations;
using Kineline.Api.Infrastructure.Sms;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

// The client wants an email and a text message for a cancelled session or a freed place.
[Collection(nameof(ApiCollection))]
public class SmsTests(ApiFactory factory)
{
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

    private async Task<HttpClient> NewEmployeeAsync(RoleEmploye role)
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
                Employe = new Employe { Role = role },
            });
        }
        return await SignInAsync(email);
    }

    // A client with a 10-session pass for the activity. No email: registered at the front desk without one.
    private async Task<Guid> NewClientAsync(Seance seance, string? email, string? telephone)
    {
        var today = Brussels.Today(factory.Clock);
        var user = new Utilisateur
        {
            UserName = email ?? Guid.NewGuid().ToString("N"),
            Email = email,
            EmailConfirmed = email is not null,
            PhoneNumber = telephone,
            Prenom = "Josiane",
            Nom = "Wauters",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1950, 9, 3), Adresse = "Rue Haute 1, 1480 Tubize", DateInscription = today },
        };
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Abonnements.Add(new Abonnement
        {
            ClientId = user.Id,
            Formule = new Formule { ActiviteId = seance.ActiviteId, Nom = "10 séances", NbSeances = 10, ValiditeSemaines = 5, Prix = 105, ValableDes = today },
            AcheteLe = factory.Clock.GetUtcNow(),
            DateDebut = today.AddDays(-7),
            DateFin = today.AddDays(30),
            NbSeances = 10,
            PrixPaye = 105,
            Statut = StatutAbonnement.Actif,
        });
        await db.SaveChangesAsync();
        return user.Id;
    }

    private async Task<Seance> NewSeanceAsync(short capacite = 16)
    {
        var debut = DateTimeOffset.FromUnixTimeSeconds(factory.Clock.GetUtcNow().AddDays(2).ToUnixTimeSeconds());
        var seance = new Seance
        {
            Activite = new Activite { Nom = $"Aquabike {Guid.NewGuid():N}", Capacite = capacite },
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

    private static string NewEmail() => $"{Guid.NewGuid():N}@example.com";

    // Written as the front desk types it; the text message goes to the digits only.
    private static (string Telephone, string SmsTo) NewPhone()
    {
        var digits = Random.Shared.Next(10_000_000, 99_999_999).ToString();
        return ($"04{digits[..2]} {digits[2..4]} {digits[4..6]} {digits[6..]}", $"04{digits}@{Sms.Domain}");
    }

    [Fact]
    public async Task Cancelled_session_is_sent_by_email_and_by_text_message()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var seance = await NewSeanceAsync();
        var email = NewEmail();
        var (telephone, smsTo) = NewPhone();
        await NewClientAsync(seance, email, telephone);
        await (await SignInAsync(email)).PostAsJsonAsync("/reservations", new { seanceId = seance.Id });
        Assert.Contains("confirmée", (await factory.Emails.NextAsync(email)).Subject);

        var response = await admin.PostAsJsonAsync($"/seances/{seance.Id}/annulation", new { motif = "autre", precision = "Coach malade" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("annulée", (await factory.Emails.NextAsync(email)).Subject);
        var sms = await factory.Emails.NextAsync(smsTo);
        Assert.Contains(seance.Activite.Nom, sms.TextBody);
        Assert.Contains("annulée (Coach malade)", sms.TextBody);
        Assert.Contains("rendue sur votre carte", sms.TextBody);
    }

    [Fact]
    public async Task Client_without_email_gets_the_text_message_only()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync();
        var (telephone, smsTo) = NewPhone();
        var clientId = await NewClientAsync(seance, email: null, telephone);
        Assert.Equal(HttpStatusCode.Created,
            (await desk.PostAsJsonAsync($"/clients/{clientId}/reservations", new { seanceId = seance.Id })).StatusCode);

        await admin.PostAsJsonAsync($"/seances/{seance.Id}/annulation", new { motif = "autre", precision = "Coach malade" });

        Assert.Contains("Coach malade", (await factory.Emails.NextAsync(smsTo)).TextBody);
    }

    [Fact]
    public async Task Freed_place_is_sent_by_text_message_with_the_answer_link()
    {
        var seance = await NewSeanceAsync(capacite: 1);
        var bookedEmail = NewEmail();
        await NewClientAsync(seance, bookedEmail, telephone: null);
        var booked = await SignInAsync(bookedEmail);
        var booking = (await (await booked.PostAsJsonAsync("/reservations", new { seanceId = seance.Id }))
            .Content.ReadFromJsonAsync<ReservationResponse>())!;
        var waitingEmail = NewEmail();
        var (telephone, smsTo) = NewPhone();
        await NewClientAsync(seance, waitingEmail, telephone);
        var waiting = await SignInAsync(waitingEmail);
        Assert.Equal(HttpStatusCode.Created, (await waiting.PostAsync($"/seances/{seance.Id}/liste-attente", null)).StatusCode);

        await booked.DeleteAsync($"/reservations/{booking.Id}");

        var email = await factory.Emails.NextAsync(waitingEmail);
        var sms = await factory.Emails.NextAsync(smsTo);
        Assert.Contains("une place s'est libérée", sms.TextBody);
        var link = sms.TextBody[sms.TextBody.IndexOf("http", StringComparison.Ordinal)..];
        Assert.Contains("/place/", link);
        Assert.Contains(link, email.TextBody);
    }

    [Fact]
    public async Task Client_unbooked_by_the_secretary_is_told_by_email_and_by_text_message()
    {
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        var secretary = await NewEmployeeAsync(RoleEmploye.Secretaire);
        var seance = await NewSeanceAsync();
        var email = NewEmail();
        var (telephone, smsTo) = NewPhone();
        var clientId = await NewClientAsync(seance, email, telephone);
        var booking = (await (await desk.PostAsJsonAsync($"/clients/{clientId}/reservations", new { seanceId = seance.Id }))
            .Content.ReadFromJsonAsync<ReservationResponse>())!;
        Assert.Contains("confirmée", (await factory.Emails.NextAsync(email)).Subject);

        var response = await secretary.DeleteAsync($"/clients/{clientId}/reservations/{booking.Id}");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var sent = await factory.Emails.NextAsync(email);
        Assert.Contains("annulée", sent.Subject);
        Assert.Contains("Le secrétariat a annulé votre réservation", sent.TextBody);
        Assert.Contains("annulée par le secrétariat", (await factory.Emails.NextAsync(smsTo)).TextBody);
    }

    [Fact]
    public async Task Client_cancelling_their_own_booking_gets_no_message()
    {
        var seance = await NewSeanceAsync();
        var email = NewEmail();
        var (telephone, smsTo) = NewPhone();
        await NewClientAsync(seance, email, telephone);
        var http = await SignInAsync(email);
        var booking = (await (await http.PostAsJsonAsync("/reservations", new { seanceId = seance.Id }))
            .Content.ReadFromJsonAsync<ReservationResponse>())!;
        Assert.Contains("confirmée", (await factory.Emails.NextAsync(email)).Subject);

        Assert.Equal(HttpStatusCode.NoContent, (await http.DeleteAsync($"/reservations/{booking.Id}")).StatusCode);

        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(email, TimeSpan.FromMilliseconds(500)));
        await Assert.ThrowsAsync<TimeoutException>(() => factory.Emails.NextAsync(smsTo, TimeSpan.FromMilliseconds(100)));
    }

    [Fact]
    public async Task Deactivated_client_is_told_by_text_message()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        var seance = await NewSeanceAsync();
        var (telephone, smsTo) = NewPhone();
        var clientId = await NewClientAsync(seance, email: null, telephone);
        await desk.PostAsJsonAsync($"/clients/{clientId}/reservations", new { seanceId = seance.Id });

        await admin.PutAsJsonAsync($"/clients/{clientId}/actif", new { actif = false });

        Assert.Contains("votre compte est désactivé et votre réservation à venir est annulée", (await factory.Emails.NextAsync(smsTo)).TextBody);
    }
}
