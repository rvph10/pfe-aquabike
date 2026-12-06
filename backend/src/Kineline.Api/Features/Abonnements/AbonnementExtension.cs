using Kineline.Api.Data;

namespace Kineline.Api.Features.Abonnements;

// A started card given more weeks: an illness suspension accepted (UC24) or an admin's extension.
public static class AbonnementExtension
{
    public const int MaxWeeks = 52;

    // A card still running is extended from its end. One already over is extended from today and becomes active
    // again: the client loses none of the weeks granted.
    public static void Extend(Abonnement card, int weeks, DateOnly today)
    {
        var end = card.DateFin!.Value;
        card.DateFin = (end >= today ? end : today.AddDays(-1)).AddDays(7 * weeks);
        if (card.Statut == StatutAbonnement.Expire)
        {
            card.Statut = StatutAbonnement.Actif;
        }
    }
}
