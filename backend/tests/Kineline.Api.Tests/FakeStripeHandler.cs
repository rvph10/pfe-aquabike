using System.Collections.Concurrent;
using System.Net;
using System.Text;

namespace Kineline.Api.Tests;

// Answers the Stripe API calls instead of the real servers: every Checkout session it creates
// gets a new id, and the form sent by the API is kept so tests can read it.
public class FakeStripeHandler : HttpMessageHandler
{
    public ConcurrentDictionary<string, string> Requests { get; } = new();

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var id = $"cs_test_{Guid.NewGuid():N}";
        Requests[id] = Uri.UnescapeDataString(await request.Content!.ReadAsStringAsync(ct));
        var json = $$"""{"id":"{{id}}","object":"checkout.session","client_secret":"{{id}}_secret_test"}""";
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
    }
}
