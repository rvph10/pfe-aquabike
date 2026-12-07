using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Clients;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

// The rights of each employee role (#113, #118): front desk student, secretary, admin.
[Collection(nameof(ApiCollection))]
public class StaffRightsTests(ApiFactory factory)
{
    private DateOnly Today => Brussels.Today(factory.Clock);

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

    private async Task<Guid> NewClientAsync()
    {
        var email = $"{Guid.NewGuid():N}@example.com";
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Nom = "Lambert",
            Prenom = "Jeanine",
            CreeLe = factory.Clock.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1951, 5, 2), Adresse = "Rue Haute 1, 1480 Tubize", DateInscription = Today },
        };
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        return user.Id;
    }

    // A session of its own activity, so that it never collides with another test's session, with a pass of
    // 10 sessions on sale for that activity.
    private async Task<(Seance Seance, long FormuleId)> NewSeanceAsync(bool deadlinePassed = false)
    {
        var debut = factory.Clock.GetUtcNow().AddDays(2);
        var formule = new Formule
        {
            Activite = new Activite { Nom = $"Test {Guid.NewGuid():N}", Capacite = 16 },
            Nom = "Test",
            NbSeances = 10,
            ValiditeSemaines = 52,
            Prix = 100,
            ValableDes = Today,
        };
        var seance = new Seance
        {
            Activite = formule.Activite,
            Debut = debut,
            Fin = debut.AddMinutes(45),
            Capacite = 16,
            LimiteAnnulation = deadlinePassed ? factory.Clock.GetUtcNow().AddHours(-1) : debut.AddHours(-6),
            Statut = StatutSeance.Planifiee,
        };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Formules.Add(formule);
        db.Seances.Add(seance);
        await db.SaveChangesAsync();
        return (seance, formule.Id);
    }

    // A client sold a pass and booked by the employee on a session in two days.
    private async Task<(Guid ClientId, long ReservationId)> NewBookingAsync(HttpClient desk, bool deadlinePassed)
    {
        var clientId = await NewClientAsync();
        var (seance, formuleId) = await NewSeanceAsync(deadlinePassed);
        Assert.Equal(HttpStatusCode.OK, (await desk.PostAsJsonAsync("/ventes", new { clientId, formuleId, moyen = "especes" })).StatusCode);
        var booked = await desk.PostAsJsonAsync($"/clients/{clientId}/reservations", new { seanceId = seance.Id });
        Assert.Equal(HttpStatusCode.Created, booked.StatusCode);
        return (clientId, (await booked.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt64());
    }

    private static object Coordonnees(string nom) => new
    {
        nom,
        prenom = "Jeanine",
        dateNaissance = new DateOnly(1951, 5, 2),
        telephone = "0475 12 34 56",
        adresse = "Rue Basse 2, 1480 Tubize",
        email = (string?)null,
    };

    private static async Task<JsonElement> Problem(HttpResponseMessage response) =>
        await response.Content.ReadFromJsonAsync<JsonElement>();

    [Theory]
    [InlineData(RoleEmploye.Accueil)]
    [InlineData(RoleEmploye.Secretaire)]
    [InlineData(RoleEmploye.Admin)]
    public async Task Every_employee_creates_edits_sells_and_books(RoleEmploye role)
    {
        var employee = await NewEmployeeAsync(role);

        var created = await employee.PostAsJsonAsync("/clients", new
        {
            nom = "Lambert",
            prenom = "Jeanine",
            dateNaissance = "1951-05-02",
            adresse = "Avenue de Mons 3, 1480 Tubize",
            consentement = true,
        });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var clientId = (await created.Content.ReadFromJsonAsync<ClientSummary>())!.Id;

        var edited = await employee.PutAsJsonAsync($"/clients/{clientId}", Coordonnees("Lambert-Dupont"));
        Assert.Equal(HttpStatusCode.NoContent, edited.StatusCode);
        Assert.Equal("Lambert-Dupont", (await employee.GetFromJsonAsync<ClientDetail>($"/clients/{clientId}"))!.Nom);

        await NewBookingAsync(employee, deadlinePassed: false);
    }

    [Theory]
    [InlineData(RoleEmploye.Accueil)]
    [InlineData(RoleEmploye.Secretaire)]
    [InlineData(RoleEmploye.Admin)]
    public async Task Every_employee_unbooks_a_client_before_the_deadline(RoleEmploye role)
    {
        var employee = await NewEmployeeAsync(role);
        var (clientId, reservationId) = await NewBookingAsync(employee, deadlinePassed: false);

        var response = await employee.DeleteAsync($"/clients/{clientId}/reservations/{reservationId}");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    [Fact]
    public async Task Front_desk_student_cannot_unbook_a_client_after_the_deadline()
    {
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        var (clientId, reservationId) = await NewBookingAsync(desk, deadlinePassed: true);

        var response = await desk.DeleteAsync($"/clients/{clientId}/reservations/{reservationId}");

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        var problem = await Problem(response);
        Assert.Equal(ErrorCodes.CancellationClosed, problem.GetProperty("code").GetString());
        Assert.Contains("secrétaire", problem.GetProperty("title").GetString());
        Assert.Single((await desk.GetFromJsonAsync<ClientDetail>($"/clients/{clientId}"))!.Reservations);
    }

    [Theory]
    [InlineData(RoleEmploye.Secretaire)]
    [InlineData(RoleEmploye.Admin)]
    public async Task Secretary_and_admin_unbook_a_client_after_the_deadline(RoleEmploye role)
    {
        var employee = await NewEmployeeAsync(role);
        var (clientId, reservationId) = await NewBookingAsync(employee, deadlinePassed: true);

        var response = await employee.DeleteAsync($"/clients/{clientId}/reservations/{reservationId}");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Empty((await employee.GetFromJsonAsync<ClientDetail>($"/clients/{clientId}"))!.Reservations);
    }

    [Theory]
    [InlineData(RoleEmploye.Secretaire)]
    [InlineData(RoleEmploye.Admin)]
    public async Task Secretary_and_admin_deactivate_cancel_review_and_close(RoleEmploye role)
    {
        var employee = await NewEmployeeAsync(role);
        var clientId = await NewClientAsync();
        var (seance, _) = await NewSeanceAsync();

        Assert.Equal(HttpStatusCode.OK, (await employee.PutAsJsonAsync($"/clients/{clientId}/actif", new { actif = false })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await employee.PostAsJsonAsync($"/seances/{seance.Id}/annulation", new { motif = "chlore", precision = (string?)null })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await employee.GetAsync("/suspensions/demandes")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await employee.GetAsync("/fermetures")).StatusCode);
    }

    [Fact]
    public async Task Front_desk_student_cannot_deactivate_cancel_review_or_close()
    {
        var desk = await NewEmployeeAsync(RoleEmploye.Accueil);
        var clientId = await NewClientAsync();
        var (seance, _) = await NewSeanceAsync();

        Assert.Equal(HttpStatusCode.Forbidden, (await desk.PutAsJsonAsync($"/clients/{clientId}/actif", new { actif = false })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await desk.PostAsJsonAsync($"/seances/{seance.Id}/annulation", new { motif = "chlore", precision = (string?)null })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await desk.GetAsync("/suspensions/demandes")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await desk.PostAsJsonAsync("/suspensions/1/decision", new { accepter = true })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await desk.GetAsync("/fermetures")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await desk.PostAsJsonAsync("/fermetures", new { dateDebut = Today.AddDays(400), dateFin = Today.AddDays(400), motif = "Travaux" })).StatusCode);
    }

    [Theory]
    [InlineData(RoleEmploye.Accueil)]
    [InlineData(RoleEmploye.Secretaire)]
    public async Task Only_admins_manage_the_centre_settings(RoleEmploye role)
    {
        var employee = await NewEmployeeAsync(role);

        Assert.Equal(HttpStatusCode.Forbidden, (await employee.GetAsync("/activites")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await employee.PutAsJsonAsync("/creneaux/1", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await employee.GetAsync("/formules/toutes")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await employee.PostAsJsonAsync("/formules", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await employee.GetAsync("/employes")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await employee.PostAsJsonAsync("/employes", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await employee.GetAsync("/statistiques")).StatusCode);
    }

    [Fact]
    public async Task Admin_opens_the_centre_settings()
    {
        var admin = await NewEmployeeAsync(RoleEmploye.Admin);

        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/activites")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/formules/toutes")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/employes")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/statistiques")).StatusCode);
    }
}
