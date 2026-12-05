using System.Collections.Concurrent;
using System.Net;
using System.Text;

namespace Kineline.Api.Tests;

// Answers the Stripe API calls instead of the real servers: every Checkout session or PaymentIntent
// it creates gets a new id, and the form sent by the API is kept so tests can read it.
public class FakeStripeHandler : HttpMessageHandler
{
    public ConcurrentDictionary<string, string> Requests { get; } = new();
    public ConcurrentBag<string> Cancelled { get; } = [];

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var path = request.RequestUri!.AbsolutePath;
        if (path.EndsWith("/cancel"))
        {
            var cancelled = path.Split('/')[^2];
            Cancelled.Add(cancelled);
            return Json($$"""{"id":"{{cancelled}}","object":"payment_intent","status":"canceled"}""");
        }

        var (prefix, type) = path.EndsWith("/payment_intents") ? ("pi", "payment_intent") : ("cs", "checkout.session");
        var id = $"{prefix}_test_{Guid.NewGuid():N}";
        Requests[id] = Uri.UnescapeDataString(await request.Content!.ReadAsStringAsync(ct));
        return Json($$"""{"id":"{{id}}","object":"{{type}}","client_secret":"{{id}}_secret_test"}""");
    }

    private static HttpResponseMessage Json(string json) =>
        new(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
}
