using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using Kineline.Api.Data;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.ListeAttente;

public static class WaitingList
{
    public static readonly TimeSpan ResponseTime = TimeSpan.FromHours(2);

    // Closer to the start, the client could not get to the pool in time: nobody is offered a place any more.
    public static readonly TimeSpan LastOffer = TimeSpan.FromMinutes(15);

    // Gives each free place of these sessions to the next waiting client, who has until `ExpireLe` to answer.
    // Locks the sessions like a booking. The caller is in a transaction and sends the emails once it has committed.
    public static async Task<List<EmailMessage>> OfferAsync(
        AppDbContext db,
        string appUrl,
        IEnumerable<long> seanceIds,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var ids = seanceIds.Distinct().Order().ToArray();
        var seances = await db.Seances
            .FromSql($"SELECT * FROM seance WHERE id = ANY({ids}) ORDER BY id FOR UPDATE")
            .Include(s => s.Activite)
            .ToListAsync(ct);

        var emails = new List<EmailMessage>();
        foreach (var seance in seances.Where(s => s.Statut == StatutSeance.Planifiee && s.Debut - LastOffer > now))
        {
            var taken = await db.Reservations.CountAsync(r => r.SeanceId == seance.Id && r.Statut == StatutReservation.Confirmee, ct)
                + await db.InscriptionsAttente.CountAsync(i => i.SeanceId == seance.Id && i.Statut == StatutAttente.Notifiee, ct);
            if (taken >= seance.Capacite)
            {
                continue;
            }

            var next = await db.InscriptionsAttente
                .Where(i => i.SeanceId == seance.Id && i.Statut == StatutAttente.EnAttente)
                .OrderBy(i => i.InscritLe)
                .ThenBy(i => i.Id)
                .Take(seance.Capacite - taken)
                .Join(db.Users, i => i.ClientId, u => u.Id, (i, u) => new { Inscription = i, u.Email, u.Prenom, u.PhoneNumber })
                .ToListAsync(ct);
            var expireLe = now + ResponseTime < seance.Debut ? now + ResponseTime : seance.Debut;
            foreach (var waiting in next)
            {
                var jeton = Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));
                waiting.Inscription.Statut = StatutAttente.Notifiee;
                waiting.Inscription.NotifieeLe = now;
                waiting.Inscription.ExpireLe = expireLe;
                waiting.Inscription.JetonHash = Hash(jeton);
                var link = $"{appUrl.TrimEnd('/')}/place/{jeton}";
                // Only signed-in clients join a list, so they all have an email.
                emails.Add(PlaceOfferEmail.Create(waiting.Email!, waiting.Prenom, seance.Activite.Nom, seance.Debut, expireLe, link));
                if (!string.IsNullOrEmpty(waiting.PhoneNumber))
                {
                    emails.Add(PlaceOfferSms.Create(waiting.PhoneNumber, seance.Activite.Nom, seance.Debut, expireLe, link));
                }
            }
        }
        await db.SaveChangesAsync(ct);
        return emails;
    }

    // Only the hash is stored: someone reading the database cannot answer an offer.
    public static string Hash(string jeton) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(jeton)));
}
