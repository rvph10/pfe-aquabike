using Kineline.Api.Infrastructure.Email;
using Kineline.Api.Infrastructure.Sms;

namespace Kineline.Api.Features.Clients;

public static class ClientDisabledSms
{
    public static EmailMessage Create(string telephone, int reservations) =>
        Sms.Create(telephone, $"Kineline : votre compte est désactivé et {(reservations == 1 ? "votre réservation à venir est annulée" : $"vos {reservations} réservations à venir sont annulées")}. Contactez l'accueil au 02 355 33 24.");
}
