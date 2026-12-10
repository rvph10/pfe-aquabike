using System.Globalization;
using Kineline.Api.Infrastructure.Email;
using Kineline.Api.Infrastructure.Sms;

namespace Kineline.Api.Features.Prolongations;

public static class ProlongationSms
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string telephone, string activite, int weeks, DateOnly finCarte) =>
        Sms.Create(telephone, $"Kineline : votre carte {activite} est prolongée de {(weeks == 1 ? "1 semaine" : $"{weeks} semaines")}, jusqu'au {finCarte.ToString("d MMMM yyyy", French)}.");
}
