using System.Net.Http.Json;
using System.Text.Json;
using DotNet.Testcontainers.Builders;
using Kineline.Api.Infrastructure.Email;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class EmailTests(ApiFactory factory)
{
    [Fact]
    public async Task Queued_email_is_sent_in_the_background()
    {
        factory.Services.GetRequiredService<EmailQueue>()
            .Enqueue(new EmailMessage("client@example.com", "Votre code", "123456"));

        var sent = await factory.Emails.NextAsync("client@example.com");

        Assert.Equal("client@example.com", sent.To);
    }

    [Fact]
    public async Task Smtp_sender_delivers_to_mailpit()
    {
        await using var mailpit = new ContainerBuilder("axllent/mailpit")
            .WithPortBinding(1025, true)
            .WithPortBinding(8025, true)
            .WithWaitStrategy(Wait.ForUnixContainer().UntilHttpRequestIsSucceeded(r => r.ForPort(8025).ForPath("/livez")))
            .Build();
        await mailpit.StartAsync();

        var sender = new SmtpEmailSender(Options.Create(new EmailOptions
        {
            Host = mailpit.Hostname,
            Port = mailpit.GetMappedPublicPort(1025),
            From = "no-reply@kineline.test",
            FromName = "Kineline",
        }));
        await sender.SendAsync(new EmailMessage("client@example.com", "Votre code", "123456"), CancellationToken.None);

        using var http = new HttpClient { BaseAddress = new Uri($"http://{mailpit.Hostname}:{mailpit.GetMappedPublicPort(8025)}") };
        var messages = await http.GetFromJsonAsync<JsonElement>("/api/v1/messages");
        Assert.Equal("Votre code", messages.GetProperty("messages")[0].GetProperty("Subject").GetString());
    }
}
