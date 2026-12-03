using System.ComponentModel.DataAnnotations;
using Microsoft.Extensions.Options;
using Stripe;

namespace Kineline.Api.Features.Achats;

// Keys live in user-secrets (development) or environment variables, never in appsettings.
public class StripeOptions
{
    [Required] public string SecretKey { get; set; } = "";
    [Required] public string WebhookSecret { get; set; } = "";
    // The app's address: Stripe sends the client back there after paying or cancelling.
    [Required, Url] public string ReturnUrl { get; set; } = "";
}

public static class StripeSetup
{
    // Not validated on start: a teammate without Stripe keys can still run everything but the payment.
    public static IServiceCollection AddStripe(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<StripeOptions>()
            .Bind(configuration.GetSection("Stripe"))
            .ValidateDataAnnotations();
        services.AddSingleton<IStripeClient>(provider =>
            new StripeClient(provider.GetRequiredService<IOptions<StripeOptions>>().Value.SecretKey));
        return services;
    }
}
