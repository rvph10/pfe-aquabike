using System.Threading.Channels;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Tests;

public class FakeEmailSender : IEmailSender
{
    private readonly Channel<EmailMessage> _sent = Channel.CreateUnbounded<EmailMessage>();

    public Task SendAsync(EmailMessage message, CancellationToken ct) => _sent.Writer.WriteAsync(message, ct).AsTask();

    public async Task<EmailMessage> NextAsync()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        return await _sent.Reader.ReadAsync(timeout.Token);
    }
}
