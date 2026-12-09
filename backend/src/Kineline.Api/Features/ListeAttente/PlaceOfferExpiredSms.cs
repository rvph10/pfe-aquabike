using System.Globalization;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;
using Kineline.Api.Infrastructure.Sms;

namespace Kineline.Api.Features.ListeAttente;

public static class PlaceOfferExpiredSms
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string telephone, string activite, DateTimeOffset debut)
    {
        var quand = TimeZoneInfo.ConvertTime(debut, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);
        return Sms.Create(telephone, $"Kineline : la place proposée pour la séance {activite} du {quand} n'a pas été confirmée à temps et passe à la personne suivante.");
    }
}
