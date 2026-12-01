using System.Globalization;
using System.Security.Claims;
using System.Threading.RateLimiting;
using Kineline.Api.Common;

namespace Kineline.Api.Infrastructure;

public static class RateLimitPolicies
{
    public const string AuthCode = "auth-code";
    public const string AuthVerify = "auth-verify";
}

public static class RateLimiting
{
    public static IServiceCollection AddAppRateLimiting(this IServiceCollection services)
    {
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
                    .Create(StatusCodes.Status429TooManyRequests, "rate_limited", "Trop de tentatives. Réessayez plus tard.")
                    .ExecuteAsync(context.HttpContext);
            };

            options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
                FixedWindow(CallerKey(context), permits: 300, window: TimeSpan.FromMinutes(1)));

            // Per IP only: limits per email are enforced by the auth feature, which reads the body.
            options.AddPolicy(RateLimitPolicies.AuthCode, context =>
                FixedWindow(IpKey(context), permits: 10, window: TimeSpan.FromMinutes(15)));
            options.AddPolicy(RateLimitPolicies.AuthVerify, context =>
                FixedWindow(IpKey(context), permits: 20, window: TimeSpan.FromMinutes(15)));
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
