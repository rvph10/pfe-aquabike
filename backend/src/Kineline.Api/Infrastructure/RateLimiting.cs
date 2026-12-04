using System.Globalization;
using System.Security.Claims;
using System.Threading.RateLimiting;
using Kineline.Api.Common;

namespace Kineline.Api.Infrastructure;

public static class RateLimitPolicies
{
    public const string AuthCode = "auth-code";
    public const string AuthVerify = "auth-verify";
    public const string Uploads = "uploads";
    public const string WaitingListOffer = "waiting-list-offer";
}

// IP limits stay high: the centre's Wi-Fi or a classroom shares one address.
// Accounts are protected by the per-email and per-code limits of the auth feature.
public class RateLimitOptions
{
    public int GlobalPerMinute { get; set; } = 300;
    public int AuthCodePerIp { get; set; } = 60;
    public int AuthVerifyPerIp { get; set; } = 150;
    public int AuthWindowMinutes { get; set; } = 15;
    public int UploadsPerHour { get; set; } = 20;
    public int WaitingListOfferPerIp { get; set; } = 60;
}

public static class RateLimiting
{
    public static IServiceCollection AddAppRateLimiting(this IServiceCollection services, IConfiguration configuration)
    {
        var limits = configuration.GetSection("RateLimiting").Get<RateLimitOptions>() ?? new RateLimitOptions();
        var authWindow = TimeSpan.FromMinutes(limits.AuthWindowMinutes);

        return services.AddRateLimiter(options =>
        {
            options.OnRejected = async (context, _) =>
            {
                if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                {
                    context.HttpContext.Response.Headers.RetryAfter =
                        ((int)retryAfter.TotalSeconds).ToString(CultureInfo.InvariantCulture);
                }

                await ApiProblem
                    .Create(StatusCodes.Status429TooManyRequests, ErrorCodes.RateLimited, "Trop de tentatives. Réessayez plus tard.")
                    .ExecuteAsync(context.HttpContext);
            };

            options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
                FixedWindow(CallerKey(context), limits.GlobalPerMinute, TimeSpan.FromMinutes(1)));

            options.AddPolicy(RateLimitPolicies.AuthCode, context =>
                FixedWindow(IpKey(context), limits.AuthCodePerIp, authWindow));
            options.AddPolicy(RateLimitPolicies.AuthVerify, context =>
                FixedWindow(IpKey(context), limits.AuthVerifyPerIp, authWindow));
            options.AddPolicy(RateLimitPolicies.Uploads, context =>
                FixedWindow(CallerKey(context), limits.UploadsPerHour, TimeSpan.FromHours(1)));
            options.AddPolicy(RateLimitPolicies.WaitingListOffer, context =>
                FixedWindow(IpKey(context), limits.WaitingListOfferPerIp, authWindow));
        });
    }

    private static RateLimitPartition<string> FixedWindow(string key, int permits, TimeSpan window) =>
        RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = permits,
            Window = window,
        });

    private static string CallerKey(HttpContext context) =>
        context.User.FindFirstValue(ClaimTypes.NameIdentifier) is { } userId ? $"user:{userId}" : IpKey(context);

    private static string IpKey(HttpContext context) =>
        $"ip:{context.Connection.RemoteIpAddress}";
}
