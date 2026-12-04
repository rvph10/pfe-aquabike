using Kineline.Api.Data;

namespace Kineline.Api.Features.Abonnements;

// UC29: a pass never used waits its turn ("en_file") while another pass of the same activity can still be used:
// one already started and not over, or one bought before it. Bookings take them in that order, and a pass
// starts at its first booking, so the next one becomes active when the current one is used up or over.
public static class AbonnementQueue
{
    public static IQueryable<long> QueuedIds(AppDbContext db, Guid clientId, DateOnly today) =>
        db.Abonnements
            .Where(a => a.ClientId == clientId && a.Statut == StatutAbonnement.Actif && a.DateDebut == null
                && db.Abonnements.Any(b => b.Id != a.Id
                    && b.ClientId == clientId
                    && b.Statut == StatutAbonnement.Actif
                    && b.Formule.ActiviteId == a.Formule.ActiviteId
                    && (b.DateDebut != null
                        ? b.DateFin >= today
                        : b.AcheteLe < a.AcheteLe || (b.AcheteLe == a.AcheteLe && b.Id < a.Id))
                    && (b.NbSeances == null
                        || db.Reservations.Count(r => r.AbonnementId == b.Id && r.Statut == StatutReservation.Confirmee
                            && r.Seance.Statut != StatutSeance.Annulee) < b.NbSeances)))
            .Select(a => a.Id);
}
