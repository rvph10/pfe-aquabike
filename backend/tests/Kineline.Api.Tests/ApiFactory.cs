using Kineline.Api.Features.Reservations;
using Kineline.Api.Features.Seances;
using Kineline.Api.Infrastructure.Email;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using Microsoft.AspNetCore.Mvc.Testing;
using Stripe;
using Testcontainers.PostgreSql;

namespace Kineline.Api.Tests;

public class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public FakeEmailSender Emails { get; } = new();
    public FakeTimeProvider Clock { get; } = new(DateTimeOffset.UtcNow);
    public FakeStripeHandler Stripe { get; } = new();
    public const string StripeWebhookSecret = "whsec_test_secret";
    public string StoragePath { get; } = Path.Combine(Path.GetTempPath(), "kineline-tests", Guid.NewGuid().ToString("N"));

    private readonly PostgreSqlContainer _db = new PostgreSqlBuilder("postgres:16-alpine").Build();

    public async Task InitializeAsync() => await _db.StartAsync();

    public new async Task DisposeAsync()
    {
        await base.DisposeAsync();
        await _db.DisposeAsync();
        if (Directory.Exists(StoragePath)) Directory.Delete(StoragePath, recursive: true);
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("ConnectionStrings:Default", _db.GetConnectionString());
        builder.UseSetting("Storage:Path", StoragePath);
        builder.UseSetting("Stripe:SecretKey", "sk_test_fake");
        builder.UseSetting("Stripe:WebhookSecret", StripeWebhookSecret);
        builder.UseSetting("Stripe:ReturnUrl", "http://localhost:8081");
        // Every test signs in from the same address: the per-IP limits would stop the suite.
        builder.UseSetting("RateLimiting:AuthCodePerIp", "10000");
        builder.UseSetting("RateLimiting:AuthVerifyPerIp", "10000");
        builder.UseSetting("RateLimiting:GlobalPerMinute", "10000");
        builder.ConfigureTestServices(services =>
        {
            // It would list the cancellations of other tests whenever one of them moves the clock past the morning.
            services.Remove(services.Single(d => d.ImplementationType == typeof(CancellationDigest)));
            // It would cancel the small sessions of other tests whenever one of them moves the clock.
            services.Remove(services.Single(d => d.ImplementationType == typeof(SeanceAutoCancellation)));
            // It would email the clients of other tests whenever one of them leaves a small session.
            services.Remove(services.Single(d => d.ImplementationType == typeof(SeanceRescue)));
            services.AddSingleton<IEmailSender>(Emails);
            services.AddSingleton<TimeProvider>(Clock);
            services.AddSingleton<IStripeClient>(new StripeClient("sk_test_fake",
                httpClient: new SystemNetHttpClient(new HttpClient(Stripe))));
        });
    }
}

[CollectionDefinition(nameof(ApiCollection))]
public class ApiCollection : ICollectionFixture<ApiFactory>;
