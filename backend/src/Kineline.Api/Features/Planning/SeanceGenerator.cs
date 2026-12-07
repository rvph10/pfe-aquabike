using Kineline.Api.Common;
using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Planning;

// Creates the sessions of the coming weeks from the active weekly slots, skipping closures (UC27).
public class SeanceGenerator(IServiceScopeFactory scopes, TimeProvider time, ILogger<SeanceGenerator> logger) : BackgroundService
{
    // Bookings open three months ahead.
    public const int WeeksAhead = 13;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(6), time);
        do
        {
            try
            {
                await GenerateAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // The next run catches up: generation only adds what is missing.
                logger.LogError(ex, "Sessions could not be generated");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task<int> GenerateAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var from = Brussels.Today(time);
        var to = from.AddDays(7 * WeeksAhead);

        // Local date + time converted in Brussels time, so summer and winter time are both right.
        return await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO seance (activite_id, creneau_id, debut, fin, capacite, limite_annulation, statut)
            SELECT c.activite_id, c.id,
                   (d.jour + c.heure_debut) AT TIME ZONE 'Europe/Brussels',
                   (d.jour + c.heure_debut + make_interval(mins => a.duree_minutes)) AT TIME ZONE 'Europe/Brussels',
                   a.capacite,
                   ((d.jour - c.jours_avant_limite) + c.heure_limite) AT TIME ZONE 'Europe/Brussels',
                   'planifiee'
            FROM creneau c
            JOIN activite a ON a.id = c.activite_id
            CROSS JOIN (
                SELECT g::date AS jour FROM generate_series({from}::date, {to}::date, interval '1 day') AS g
            ) d
            WHERE c.actif AND a.actif
              AND extract(isodow FROM d.jour) = c.jour_semaine
              AND NOT EXISTS (
                  SELECT 1 FROM fermeture f
                  WHERE d.jour BETWEEN f.date_debut AND f.date_fin AND (f.activite_id IS NULL OR f.activite_id = c.activite_id))
            ON CONFLICT (activite_id, debut) DO NOTHING
            """, ct);
    }
}
