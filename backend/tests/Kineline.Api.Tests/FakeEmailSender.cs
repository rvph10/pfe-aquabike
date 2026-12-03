using System.Text.RegularExpressions;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Tests;

public partial class FakeEmailSender : IEmailSender
{
    private readonly List<EmailMessage> _sent = [];

    public Task SendAsync(EmailMessage message, CancellationToken ct)
    {
        lock (_sent) _sent.Add(message);
        return Task.CompletedTask;
    }

    // Tests share one sender, so they always look for their own recipient.
    public async Task<EmailMessage> NextAsync(string to, TimeSpan? wait = null)
    {
        var deadline = DateTime.UtcNow.Add(wait ?? TimeSpan.FromSeconds(5));
        while (DateTime.UtcNow < deadline)
        {
            lock (_sent)
            {
                var message = _sent.FirstOrDefault(m => m.To == to);
                if (message is not null)
                {
                    _sent.Remove(message);
                    return message;
                }
            }
            await Task.Delay(20);
        }
        throw new TimeoutException($"No email sent to {to}.");
    }

    public async Task<string> NextCodeAsync(string to) => CodePattern().Match((await NextAsync(to)).TextBody).Value;

    [GeneratedRegex(@"\b\d{6}\b")]
    private static partial Regex CodePattern();
}
