using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Employes;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class EmployeTests(ApiFactory factory)
{
    private static string NewEmail() => $"{Guid.NewGuid():N}@example.com";

    private async Task<HttpResponseMessage> VerifyAsync(string email)
    {
        var http = factory.CreateClient();
        await http.PostAsJsonAsync("/auth/code", new { email });
        var code = await factory.Emails.NextCodeAsync(email);
        return await http.PostAsJsonAsync("/auth/verify", new { email, code });
    }

    private async Task<(SessionResponse Session, HttpClient Http)> SignInAsync(string email)
    {
        var response = await VerifyAsync(email);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var session = (await response.Content.ReadFromJsonAsync<SessionResponse>())!;
        var http = factory.CreateClient();
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return (session, http);
    }

    private async Task<(Guid Id, string Email)> SeedAsync(Action<Utilisateur> profile)
    {
        var email = NewEmail();
        var user = new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Nom = "Martin",
            Prenom = "Valérie",
            CreeLe = factory.Clock.GetUtcNow(),
        };
        profile(user);
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<UserManager<Utilisateur>>().CreateAsync(user);
        return (user.Id, email);
    }

    private async Task<(Guid Id, HttpClient Http)> NewEmployeeAsync(RoleEmploye role)
    {
        var (id, email) = await SeedAsync(u => u.Employe = new Employe { Role = role });
        return (id, (await SignInAsync(email)).Http);
    }

    private static object Request(string email, string role = "accueil", string prenom = "Inès", string nom = "Haddad") =>
        new { prenom, nom, email, role };

    private static async Task<string?> Code(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    private static async Task<EmployeSummary> FindAsync(HttpClient admin, Guid id) =>
        (await admin.GetFromJsonAsync<EmployeSummary[]>("/employes"))!.Single(e => e.Id == id);

    [Fact]
    public async Task Admin_adds_a_student_who_signs_in_at_the_front_desk()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var email = NewEmail();

        var response = await admin.PostAsJsonAsync("/employes", Request(email.ToUpperInvariant()));

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var created = (await response.Content.ReadFromJsonAsync<EmployeSummary>())!;
        Assert.Equal(new EmployeSummary(created.Id, "Inès", "Haddad", email, "accueil", true, false), await FindAsync(admin, created.Id));
        var (session, student) = await SignInAsync(email);
        Assert.Equal([Roles.Accueil], session.Roles);
        Assert.Equal(HttpStatusCode.OK, (await student.GetAsync("/clients?q=ab")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await student.GetAsync("/employes")).StatusCode);
    }

    [Fact]
    public async Task Admin_adds_a_secretary()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var email = NewEmail();

        var response = await admin.PostAsJsonAsync("/employes", Request(email, role: "secretaire"));

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var created = (await response.Content.ReadFromJsonAsync<EmployeSummary>())!;
        Assert.Equal("secretaire", (await FindAsync(admin, created.Id)).Role);
        var (session, secretary) = await SignInAsync(email);
        Assert.Equal([Roles.Secretaire], session.Roles);
        Assert.Equal(HttpStatusCode.OK, (await secretary.GetAsync("/fermetures")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await secretary.GetAsync("/employes")).StatusCode);
    }

    [Fact]
    public async Task Role_change_applies_at_the_next_refresh()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (id, email) = await SeedAsync(u => u.Employe = new Employe { Role = RoleEmploye.Accueil });
        var (session, _) = await SignInAsync(email);

        var changed = await admin.PutAsJsonAsync($"/employes/{id}", Request(email, role: "secretaire"));
        Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
        var refreshed = await factory.CreateClient().PostAsJsonAsync("/auth/refresh", new { refreshToken = session.RefreshToken });

        Assert.Equal(HttpStatusCode.OK, refreshed.StatusCode);
        Assert.Equal([Roles.Secretaire], (await refreshed.Content.ReadFromJsonAsync<SessionResponse>())!.Roles);
    }

    [Fact]
    public async Task Account_without_profile_becomes_the_employee()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var email = NewEmail();
        var (first, _) = await SignInAsync(email);
        Assert.True(first.ProfileRequired);

        var response = await admin.PostAsJsonAsync("/employes", Request(email, role: "admin"));

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var (session, _) = await SignInAsync(email);
        Assert.Equal([Roles.Admin], session.Roles);
    }

    [Fact]
    public async Task Email_of_an_employee_or_a_client_is_refused()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (_, employee) = await SeedAsync(u => u.Employe = new Employe { Role = RoleEmploye.Accueil });
        var (_, client) = await SeedAsync(u => u.Client = new Client
        {
            DateNaissance = new DateOnly(1951, 5, 2),
            Adresse = "Rue Haute 1, 1480 Tubize",
            DateInscription = new DateOnly(2026, 1, 5),
        });

        var twice = await admin.PostAsJsonAsync("/employes", Request(employee));
        var ofClient = await admin.PostAsJsonAsync("/employes", Request(client));

        Assert.Equal(HttpStatusCode.Conflict, twice.StatusCode);
        Assert.Equal(ErrorCodes.EmailTaken, await Code(twice));
        Assert.Equal(HttpStatusCode.Conflict, ofClient.StatusCode);
        Assert.Equal(ErrorCodes.EmailTaken, await Code(ofClient));
    }

    [Theory]
    [InlineData("coach")]
    [InlineData("")]
    [InlineData("client")]
    public async Task Role_must_be_admin_or_front_desk(string role)
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);

        var response = await admin.PostAsJsonAsync("/employes", Request(NewEmail(), role));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Name_and_valid_email_are_required()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);

        var noName = await admin.PostAsJsonAsync("/employes", Request(NewEmail(), prenom: ""));
        var badEmail = await admin.PostAsJsonAsync("/employes", Request("pas-un-email"));

        Assert.Equal(HttpStatusCode.BadRequest, noName.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, badEmail.StatusCode);
    }

    [Fact]
    public async Task Deactivated_employee_cannot_sign_in_and_loses_the_session()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (id, email) = await SeedAsync(u => u.Employe = new Employe { Role = RoleEmploye.Accueil });
        var (session, _) = await SignInAsync(email);

        var response = await admin.PutAsJsonAsync($"/employes/{id}/actif", new { actif = false });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.False((await FindAsync(admin, id)).Actif);
        var signIn = await VerifyAsync(email);
        Assert.Equal(HttpStatusCode.Forbidden, signIn.StatusCode);
        Assert.Equal(ErrorCodes.AccountDisabled, await Code(signIn));
        var refresh = await factory.CreateClient().PostAsJsonAsync("/auth/refresh", new { refreshToken = session.RefreshToken });
        Assert.Equal(HttpStatusCode.Unauthorized, refresh.StatusCode);

        await admin.PutAsJsonAsync($"/employes/{id}/actif", new { actif = true });
        Assert.Equal(HttpStatusCode.OK, (await VerifyAsync(email)).StatusCode);
    }

    [Fact]
    public async Task Admin_cannot_deactivate_or_demote_themself()
    {
        var (id, admin) = await NewEmployeeAsync(RoleEmploye.Admin);

        var deactivate = await admin.PutAsJsonAsync($"/employes/{id}/actif", new { actif = false });
        var demote = await admin.PutAsJsonAsync($"/employes/{id}", Request(NewEmail(), role: "accueil"));
        var rename = await admin.PutAsJsonAsync($"/employes/{id}", Request(NewEmail(), role: "admin", prenom: "Val"));

        Assert.Equal(HttpStatusCode.BadRequest, deactivate.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, demote.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, rename.StatusCode);
        var self = await FindAsync(admin, id);
        Assert.True(self.Actif);
        Assert.True(self.Moi);
        Assert.Equal(("Val", "admin"), (self.Prenom, self.Role));
    }

    [Fact]
    public async Task Admin_changes_name_email_and_role()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (id, _) = await SeedAsync(u => u.Employe = new Employe { Role = RoleEmploye.Accueil });
        var (_, taken) = await SeedAsync(u => u.Employe = new Employe { Role = RoleEmploye.Accueil });
        var email = NewEmail();

        var conflict = await admin.PutAsJsonAsync($"/employes/{id}", Request(taken));
        var response = await admin.PutAsJsonAsync($"/employes/{id}", Request(email, role: "admin", prenom: "Hugo", nom: "Simon"));

        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(new EmployeSummary(id, "Hugo", "Simon", email, "admin", true, false), await FindAsync(admin, id));
        var (session, _) = await SignInAsync(email);
        Assert.Equal([Roles.Admin], session.Roles);
    }

    [Fact]
    public async Task Only_admins_manage_employees()
    {
        var (_, desk) = await NewEmployeeAsync(RoleEmploye.Accueil);
        var (id, _) = await SeedAsync(u => u.Employe = new Employe { Role = RoleEmploye.Accueil });

        Assert.Equal(HttpStatusCode.Forbidden, (await desk.GetAsync("/employes")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await desk.PostAsJsonAsync("/employes", Request(NewEmail()))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await desk.PutAsJsonAsync($"/employes/{id}/actif", new { actif = false })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().GetAsync("/employes")).StatusCode);
    }

    [Fact]
    public async Task Someone_who_is_not_an_employee_is_not_found()
    {
        var (_, admin) = await NewEmployeeAsync(RoleEmploye.Admin);
        var (client, _) = await SeedAsync(u => u.Client = new Client
        {
            DateNaissance = new DateOnly(1951, 5, 2),
            Adresse = "Rue Haute 1, 1480 Tubize",
            DateInscription = new DateOnly(2026, 1, 5),
        });

        var update = await admin.PutAsJsonAsync($"/employes/{client}", Request(NewEmail()));
        var deactivate = await admin.PutAsJsonAsync($"/employes/{Guid.NewGuid()}/actif", new { actif = false });

        Assert.Equal(HttpStatusCode.NotFound, update.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, deactivate.StatusCode);
    }
}
