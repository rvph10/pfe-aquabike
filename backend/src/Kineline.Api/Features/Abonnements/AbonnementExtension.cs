using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Abonnements;

// A started card given more time: an illness declared by the client (UC14), an admin's extension, a session the centre
// cancels or a closure. The time given counts only the days the centre is open for the card's activity
// (client meeting of 7/12: ill until 23/12, then the centre closes for a week, and the card goes on from 4/01).
public static class AbonnementExtension
{
    public const int MaxWeeks = 52;

    // Whole-centre closures and those of the activity, from `from` on.
    public static Task<List<Fermeture>> ClosuresAsync(AppDbContext db, long activiteId, DateOnly from, CancellationToken ct) =>
        db.Fermetures.Where(f => (f.ActiviteId == null || f.ActiviteId == activiteId) && f.DateFin >= from).ToListAsync(ct);

    public static bool IsClosed(IEnumerable<Fermeture> closures, DateOnly day) =>
        closures.Any(f => day >= f.DateDebut && day <= f.DateFin);

    public static DateOnly AddOpenDays(DateOnly from, int days, IReadOnlyCollection<Fermeture> closures)
    {
        var day = from;
        while (days > 0)
        {
            day = day.AddDays(1);
            if (!IsClosed(closures, day))
            {
                days--;
            }
        }
        return day;
    }

    // The reverse of AddOpenDays. Closed days just before the days removed stay: the card may have ended in the closure.
    public static DateOnly RemoveOpenDays(DateOnly from, int days, IReadOnlyCollection<Fermeture> closures)
    {
        var day = from;
        while (days > 0)
        {
            if (!IsClosed(closures, day))
            {
                days--;
            }
            day = day.AddDays(-1);
        }
        return day;
    }

    // A card still running is extended from its end. One already over is extended from today and becomes active
    // again: the client loses none of the days granted.
    public static void Extend(Abonnement card, int days, DateOnly today, IReadOnlyCollection<Fermeture> closures)
    {
        var end = card.DateFin!.Value;
        card.DateFin = AddOpenDays(end >= today ? end : today.AddDays(-1), days, closures);
        if (card.Statut == StatutAbonnement.Expire)
        {
            card.Statut = StatutAbonnement.Actif;
        }
    }
}
