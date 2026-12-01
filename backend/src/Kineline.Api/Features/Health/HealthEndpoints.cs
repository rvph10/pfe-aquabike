using Kineline.Api.Common;
using Kineline.Api.Data;

namespace Kineline.Api.Features.Health;

public static class HealthEndpoints
{
    public static void MapHealthEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/health", async (AppDbContext db, CancellationToken ct) =>
            await db.Database.CanConnectAsync(ct)
                ? Results.Ok(new { status = "ok" })
                : ApiProblem.Create(StatusCodes.Status503ServiceUnavailable, ErrorCodes.DatabaseUnavailable, "Base de données injoignable."));
    }
}
