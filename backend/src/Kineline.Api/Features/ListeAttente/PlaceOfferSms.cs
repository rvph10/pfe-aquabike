using System.Globalization;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;
using Kineline.Api.Infrastructure.Sms;

namespace Kineline.Api.Features.ListeAttente;

// Sent with PlaceOfferEmail: the place is only held for a short time, a text message is read sooner.
public static class PlaceOfferSms
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string telephone, string activite, DateTimeOffset debut, DateTimeOffset expireLe, string link) =>
        Sms.Create(telephone,
            $"Kineline : une place s'est libérée pour la séance {activite} du {Format(debut)}. "
            + $"Elle vous est réservée jusqu'au {Format(expireLe)}. Répondez ici : {link}");

    private static string Format(DateTimeOffset moment) =>
        TimeZoneInfo.ConvertTime(moment, Brussels.Zone).ToString("dddd d MMMM 'à' HH'h'mm", French);
}
