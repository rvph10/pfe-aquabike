using System.Net;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class HealthTests(ApiFactory factory)
{
    [Fact]
    public async Task Health_returns_ok_when_database_is_up()
    {
        var response = await factory.CreateClient().GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Responses_carry_security_headers()
    {
        var response = await factory.CreateClient().GetAsync("/health");

        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("DENY", response.Headers.GetValues("X-Frame-Options").Single());
    }
}
