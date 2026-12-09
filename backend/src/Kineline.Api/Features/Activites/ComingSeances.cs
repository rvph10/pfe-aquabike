using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Activites;

// The generator creates sessions weeks ahead: when the admin changes an activity or a slot, the planned sessions
// that have not started follow. A session with booked clients is never removed: the admin cancels it (UC22) so
// they are told.
public static class ComingSeances
{
    private const string MotifArret = "Créneau arrêté";

    // `ancienneCapacite`: the activity's capacity before the change. A session with fewer places lost them to a
    // machine out of order: it keeps that number, unless the activity now has even fewer. One with more places is
    // held up by its bookings after a lower capacity: it follows the activity like the others.
    public static async Task FollowActiviteAsync(AppDbContext db, Activite activite, short ancienneCapacite, DateTimeOffset now, CancellationToken ct)
    {
        // The capacity never goes below the clients already booked.
        await db.Database.ExecuteSqlAsync($"""
            UPDATE seance s
            SET capacite = GREATEST(
                    CASE WHEN s.capacite >= {ancienneCapacite} THEN {activite.Capacite} ELSE LEAST(s.capacite, {activite.Capacite}) END,
                    (SELECT count(*) FROM reservation r WHERE r.seance_id = s.id AND r.statut = 'confirmee')),
                fin = s.debut + make_interval(mins => {(int)activite.DureeMinutes})
            WHERE s.activite_id = {activite.Id} AND s.debut > {now} AND s.statut = 'planifiee'
            """, ct);
        if (!activite.Actif)
        {
            await RemoveUnbookedAsync(db, activiteId: activite.Id, creneauId: null, now, ct);
        }
    }

    public static async Task FollowCreneauAsync(AppDbContext db, Creneau creneau, DateTimeOffset now, CancellationToken ct)
    {
        // Same local-time computation as the generator, so summer and winter time are both right.
        await db.Database.ExecuteSqlAsync($"""
            UPDATE seance
            SET limite_annulation = (((debut AT TIME ZONE 'Europe/Brussels')::date - {(int)creneau.JoursAvantLimite})
                    + {creneau.HeureLimite}) AT TIME ZONE 'Europe/Brussels'
            WHERE creneau_id = {creneau.Id} AND debut > {now} AND statut = 'planifiee'
            """, ct);
        if (!creneau.Actif)
        {
            await RemoveUnbookedAsync(db, activiteId: null, creneauId: creneau.Id, now, ct);
        }
    }

    // What stopping does, told to the admin before confirming: the planned sessions without a booked client leave
    // the planning, the others stay until the admin cancels them.
    public static async Task<StopPreview> PreviewStopAsync(IQueryable<Seance> seances, AppDbContext db, DateTimeOffset now, CancellationToken ct)
    {
        var planned = await seances
            .Where(s => s.Debut > now && s.Statut == StatutSeance.Planifiee)
            .OrderBy(s => s.Debut)
            .Select(s => new BookedSeance(
                s.Id,
                s.Debut,
                db.Reservations.Count(r => r.SeanceId == s.Id && r.Statut == StatutReservation.Confirmee)))
            .ToListAsync(ct);
        return new StopPreview(planned.Count(s => s.Inscrits == 0), [.. planned.Where(s => s.Inscrits > 0)], false);
    }

    // A session nobody ever booked is deleted. One with only cancelled bookings keeps its rows and is cancelled.
    private static async Task RemoveUnbookedAsync(AppDbContext db, long? activiteId, long? creneauId, DateTimeOffset now, CancellationToken ct)
    {
        await db.Database.ExecuteSqlAsync($"""
            DELETE FROM seance s
            WHERE (s.activite_id = {activiteId} OR s.creneau_id = {creneauId})
              AND s.debut > {now} AND s.statut = 'planifiee'
              AND NOT EXISTS (SELECT 1 FROM reservation r WHERE r.seance_id = s.id)
            """, ct);
        await db.Database.ExecuteSqlAsync($"""
            UPDATE seance s
            SET statut = 'annulee', motif_annulation = {MotifArret}
            WHERE (s.activite_id = {activiteId} OR s.creneau_id = {creneauId})
              AND s.debut > {now} AND s.statut = 'planifiee'
              AND NOT EXISTS (SELECT 1 FROM reservation r WHERE r.seance_id = s.id AND r.statut = 'confirmee')
            """, ct);
    }
}
