using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Kineline.Api.Common;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class ErrorHandlingTests(ApiFactory factory)
{
    [Fact]
    public async Task Unknown_route_returns_problem_with_code()
    {
        var response = await factory.CreateClient().GetAsync("/does-not-exist");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("not_found", problem.GetProperty("code").GetString());
    }
}

public class ApiProblemTests
{
    [Fact]
    public void Existing_code_is_kept()
    {
        var context = new ProblemDetailsContext
        {
            HttpContext = new DefaultHttpContext(),
            ProblemDetails = new ProblemDetails
            {
                Status = 429,
                Extensions = { ["code"] = "custom_code" },
            },
        };

        ApiProblem.AddCodeIfMissing(context);

        Assert.Equal("custom_code", context.ProblemDetails.Extensions["code"]);
    }
}
