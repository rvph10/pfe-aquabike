using Kineline.Api.Data;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Seances;

// `Emails` are sent once the caller has committed. `Inscrits` also counts clients without an email,
// not the clients on the waiting list.
public record CancelledSeances(int Inscrits, IReadOnlyList<EmailMessage> Emails);

public static class SeanceCancellation
{
    // The caller locks the sessions first. Bookings stay confirmed on a cancelled session, so clients still see it
    // in their list, and a cancelled session does not count against a pass: every credit is given back.
    public static async Task<CancelledSeances> CancelAsync(AppDbContext db, IReadOnlyList<Seance> seances, string motif, CancellationToken ct)
    {
        foreach (var seance in seances)
        {
            seance.Statut = StatutSeance.Annulee;
            seance.MotifAnnulation = motif;
        }
        await db.SaveChangesAsync(ct);

        var ids = seances.Select(s => s.Id).ToList();
        var inscrits = await db.Reservations
            .Where(r => ids.Contains(r.SeanceId) && r.Statut == StatutReservation.Confirmee)
            .Join(db.Users, r => r.ClientId, u => u.Id, (r, u) => new { r.SeanceId, u.Email, u.Prenom })
            .ToListAsync(ct);

        // The waiting list closes at once, as WaitingListExpiration would do, and the waiting clients are told.
        var waiting = await db.InscriptionsAttente
            .Where(i => ids.Contains(i.SeanceId) && (i.Statut == StatutAttente.EnAttente || i.Statut == StatutAttente.Notifiee))
            .Join(db.Users, i => i.ClientId, u => u.Id, (i, u) => new { Inscription = i, u.Email, u.Prenom })
            .ToListAsync(ct);
        foreach (var w in waiting)
        {
            w.Inscription.Statut = StatutAttente.Expiree;
        }
        await db.SaveChangesAsync(ct);

        // Clients registered at the front desk have no email: the front desk calls them.
        var byId = seances.ToDictionary(s => s.Id);
        var emails = inscrits
            .Where(i => !string.IsNullOrEmpty(i.Email))
            .Select(i => SeanceCancelledEmail.Create(i.Email!, i.Prenom, byId[i.SeanceId].Activite.Nom, byId[i.SeanceId].Debut, motif))
            .Concat(waiting
                .Where(w => !string.IsNullOrEmpty(w.Email))
                .Select(w => SeanceCancelledEmail.Create(w.Email!, w.Prenom, byId[w.Inscription.SeanceId].Activite.Nom,
                    byId[w.Inscription.SeanceId].Debut, motif, onWaitingList: true)))
            .ToList();
        return new CancelledSeances(inscrits.Count, emails);
    }
}
