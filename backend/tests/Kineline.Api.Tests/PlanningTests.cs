using System.Net.Http.Json;
using Kineline.Api.Common;
using Kineline.Api.Features.Planning;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class PlanningTests(ApiFactory factory)
{
    [Fact]
    public async Task Pages_through_the_generated_weeks()
    {
        var http = factory.CreateClient();
        var today = Brussels.Today(factory.Clock);
        var last = today.AddDays(7 * (SeanceGenerator.WeeksAhead - 1));

        var first = (await http.GetFromJsonAsync<PlanningResponse>("/planning"))!;
        Assert.Equal(today, first.Debut);
        Assert.Equal(today.AddDays(6), first.Fin);
        Assert.Null(first.Precedent);
        Assert.Equal(today.AddDays(7), first.Suivant);

        var second = (await http.GetFromJsonAsync<PlanningResponse>($"/planning?du={first.Suivant:yyyy-MM-dd}"))!;
        Assert.Equal(today, second.Precedent);

        var end = (await http.GetFromJsonAsync<PlanningResponse>($"/planning?du={today.AddYears(1):yyyy-MM-dd}"))!;
        Assert.Equal(last, end.Debut);
        Assert.Null(end.Suivant);

        var past = (await http.GetFromJsonAsync<PlanningResponse>($"/planning?du={today.AddDays(-30):yyyy-MM-dd}"))!;
        Assert.Equal(today, past.Debut);
    }
}
