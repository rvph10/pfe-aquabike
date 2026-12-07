using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Kineline.Api.Features.Activites;
using Kineline.Api.Features.Agenda;
using Kineline.Api.Features.Achats;
using Kineline.Api.Features.Account;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Clients;
using Kineline.Api.Features.Employes;
using Kineline.Api.Features.Fermetures;
using Kineline.Api.Features.Formules;
using Kineline.Api.Features.Health;
using Kineline.Api.Features.ListeAttente;
using Kineline.Api.Features.Notifications;
using Kineline.Api.Features.Planning;
using Kineline.Api.Features.Presences;
using Kineline.Api.Features.Prolongations;
using Kineline.Api.Features.Reservations;
using Kineline.Api.Features.Seances;
using Kineline.Api.Features.Statistiques;
using Kineline.Api.Features.Suspensions;
using Kineline.Api.Features.Ventes;
using Kineline.Api.Infrastructure;
using Kineline.Api.Infrastructure.Email;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);

if (!builder.Environment.IsDevelopment())
{
    builder.Logging.ClearProviders();
    builder.Logging.AddJsonConsole(options => options.IncludeScopes = true);
}

builder.Services.AddDbContext<AppDbContext>(options => options
    .UseNpgsql(builder.Configuration.GetConnectionString("Default"), npgsql => npgsql
        .MapEnum<RoleEmploye>("role_employe")
        .MapEnum<StatutSeance>("statut_seance")
        .MapEnum<StatutAbonnement>("statut_abonnement")
        .MapEnum<StatutReservation>("statut_reservation")
        .MapEnum<StatutAttente>("statut_attente")
        .MapEnum<Presence>("presence")
        .MapEnum<StatutSuspension>("statut_suspension")
        .MapEnum<MoyenPaiement>("moyen_paiement")
        .MapEnum<StatutPaiement>("statut_paiement"))
    .UseSnakeCaseNamingConvention());

// Keys sign tokens and cookies; stored in the database so a restart does not log everyone out.
builder.Services.AddDataProtection()
    .SetApplicationName("kineline")
    .PersistKeysToDbContext<AppDbContext>();

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddEmail(builder.Configuration);
builder.Services.AddAuth(builder.Configuration);
builder.Services.AddStripe(builder.Configuration);
builder.Services.AddSingleton<SeanceGenerator>();
builder.Services.AddHostedService(services => services.GetRequiredService<SeanceGenerator>());
builder.Services.AddSingleton<JustificatifPurge>();
builder.Services.AddHostedService(services => services.GetRequiredService<JustificatifPurge>());
builder.Services.AddSingleton<AbonnementExpiration>();
builder.Services.AddHostedService(services => services.GetRequiredService<AbonnementExpiration>());
builder.Services.AddSingleton<WaitingListExpiration>();
builder.Services.AddHostedService(services => services.GetRequiredService<WaitingListExpiration>());
builder.Services.AddSingleton<PaymentIntentExpiration>();
builder.Services.AddHostedService(services => services.GetRequiredService<PaymentIntentExpiration>());
builder.Services.AddHostedService<CancellationDigest>();
builder.Services.AddHostedService<SeanceAutoCancellation>();
builder.Services.AddHostedService<SeanceRescue>();

builder.Services.AddProblemDetails(options => options.CustomizeProblemDetails = ApiProblem.AddCodeIfMissing);
builder.Services.AddValidation();
builder.Services.AddOpenApi();
builder.Services.AddAppRateLimiting(builder.Configuration);

// Only proxies listed here are trusted for the client IP (loopback by default).
builder.Services.Configure<ForwardedHeadersOptions>(options =>
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto);

var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? [];
builder.Services.AddCors(options =>
    options.AddDefaultPolicy(policy => policy.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

var app = builder.Build();

app.UseForwardedHeaders();
app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseSecurityHeaders();

if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
    app.UseHttpsRedirection();
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

await using (var scope = app.Services.CreateAsyncScope())
{
    var database = scope.ServiceProvider.GetRequiredService<AppDbContext>().Database;
    await database.MigrateAsync();
    // A migration can rebuild an enum type by hand (RemoveCoachRole does): Npgsql would keep reading it with the old
    // type id, and every query on that column would fail until the next restart.
    await database.OpenConnectionAsync();
    await ((NpgsqlConnection)database.GetDbConnection()).ReloadTypesAsync();
    await database.CloseConnectionAsync();
    if (app.Environment.IsDevelopment())
    {
        await DevSeed.RunAsync(scope.ServiceProvider);
    }
}

app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapHealthEndpoints();
app.MapAuthEndpoints();
app.MapAccountEndpoints();
app.MapNotificationEndpoints();
app.MapSuspensionEndpoints();
app.MapSuspensionReviewEndpoints();
app.MapProlongationEndpoints();
app.MapPlanningEndpoints();
app.MapPresenceEndpoints();
app.MapActiviteEndpoints();
app.MapReservationEndpoints();
app.MapAgendaEndpoints();
app.MapListeAttenteEndpoints();
app.MapSeanceEndpoints();
app.MapFermetureEndpoints();
app.MapAbonnementEndpoints();
app.MapFormuleEndpoints();
app.MapAchatEndpoints();
app.MapStripeWebhookEndpoints();
app.MapClientEndpoints();
app.MapEmployeEndpoints();
app.MapVenteEndpoints();
app.MapStatistiqueEndpoints();

await app.RunAsync();

public partial class Program;
