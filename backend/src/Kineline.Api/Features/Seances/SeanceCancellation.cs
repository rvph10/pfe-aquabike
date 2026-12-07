using Kineline.Api.Data;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Seances;

// `Emails` are sent once the caller has committed, with a text message for each client who gave a phone number.
// `Inscrits` also counts clients without an email, not the clients on the waiting list.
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
            .Join(db.Users, r => r.ClientId, u => u.Id, (r, u) => new { r.SeanceId, u.Email, u.Prenom, u.PhoneNumber })
            .ToListAsync(ct);

        // The waiting list closes at once, as WaitingListExpiration would do, and the waiting clients are told.
        var waiting = await db.InscriptionsAttente
            .Where(i => ids.Contains(i.SeanceId) && (i.Statut == StatutAttente.EnAttente || i.Statut == StatutAttente.Notifiee))
            .Join(db.Users, i => i.ClientId, u => u.Id, (i, u) => new { Inscription = i, u.Email, u.Prenom, u.PhoneNumber })
            .ToListAsync(ct);
        foreach (var w in waiting)
        {
            w.Inscription.Statut = StatutAttente.Expiree;
        }
        await db.SaveChangesAsync(ct);

        // Clients registered at the front desk may have no email: they get the text message, or a call from the desk.
        var byId = seances.ToDictionary(s => s.Id);
        var emails = new List<EmailMessage>();
        foreach (var (seanceId, email, prenom, telephone, onWaitingList) in inscrits
            .Select(i => (i.SeanceId, i.Email, i.Prenom, i.PhoneNumber, false))
            .Concat(waiting.Select(w => (w.Inscription.SeanceId, w.Email, w.Prenom, w.PhoneNumber, true))))
        {
            var seance = byId[seanceId];
            if (!string.IsNullOrEmpty(email))
            {
                emails.Add(SeanceCancelledEmail.Create(email, prenom, seance.Activite.Nom, seance.Debut, motif, onWaitingList));
            }
            if (!string.IsNullOrEmpty(telephone))
            {
                emails.Add(SeanceCancelledSms.Create(telephone, seance.Activite.Nom, seance.Debut, motif, onWaitingList));
            }
        }
        return new CancelledSeances(inscrits.Count, emails);
    }
}
