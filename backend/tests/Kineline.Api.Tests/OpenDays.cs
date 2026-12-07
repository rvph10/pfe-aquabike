using Kineline.Api.Data;
using Kineline.Api.Features.Abonnements;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

// A card's period skips the closures, and the dev seed closes the centre at Christmas: an expected end date
// depends on the day the tests run.
public static class OpenDays
{
    public static async Task<DateOnly> AfterAsync(ApiFactory factory, DateOnly from, int days, long? activiteId = null)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var closures = await scope.ServiceProvider.GetRequiredService<AppDbContext>().Fermetures
            .Where(f => f.ActiviteId == null || f.ActiviteId == activiteId)
            .ToListAsync();
        return AbonnementExtension.AddOpenDays(from, days, closures);
    }
}
