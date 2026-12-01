namespace Kineline.Api.Infrastructure.Email;

public record EmailMessage(string To, string Subject, string TextBody, string? HtmlBody = null);
