using System.Globalization;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;
using Kineline.Api.Infrastructure.Sms;

namespace Kineline.Api.Features.Seances;

// Sent with SeanceCancelledEmail: the client wants both, a cancelled session must not go unnoticed.
public static class SeanceCancelledSms
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string telephone, string activite, DateTimeOffset debut, string motif, bool onWaitingList = false)
    {
        var quand = TimeZoneInfo.ConvertTime(debut, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);
        var suite = onWaitingList
            ? "Votre inscription sur la liste d'attente est retirée."
            : "La séance est rendue sur votre carte.";
        return Sms.Create(telephone, $"Kineline : la séance {activite} du {quand} est annulée ({motif}). {suite}");
    }
}
