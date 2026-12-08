using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Infrastructure.Sms;

// No SMS provider is chosen yet. A text message goes through the email queue to an address made from the number:
// it costs nothing and can be read in Mailpit next to the emails.
public static class Sms
{
    public const string Domain = "sms.kineline.test";

    public static EmailMessage Create(string telephone, string text)
    {
        var number = new string(telephone.Where(c => char.IsAsciiDigit(c) || c == '+').ToArray());
        return new EmailMessage($"{number}@{Domain}", $"SMS au {number}", text);
    }
}
