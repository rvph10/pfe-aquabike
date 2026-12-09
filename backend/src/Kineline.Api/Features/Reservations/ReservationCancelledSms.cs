using System.Globalization;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;
using Kineline.Api.Infrastructure.Sms;

namespace Kineline.Api.Features.Reservations;

public static class ReservationCancelledSms
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string telephone, string activite, DateTimeOffset debut)
    {
        var quand = TimeZoneInfo.ConvertTime(debut, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);
        return Sms.Create(telephone, $"Kineline : votre réservation {activite} du {quand} est annulée par le secrétariat. La séance est rendue sur votre carte.");
    }
}
