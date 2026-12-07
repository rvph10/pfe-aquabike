namespace Kineline.Api.Data;

// A weekly slot. Sessions are generated from it, see SeanceGenerator.
public class Creneau
{
    public long Id { get; set; }
    public long ActiviteId { get; set; }
    public Activite Activite { get; set; } = null!;

    // ISO day: 1 = Monday, 7 = Sunday.
    public short JourSemaine { get; set; }
    public TimeOnly HeureDebut { get; set; }

    // Cancellation deadline: `HeureLimite` on the day of the session, minus `JoursAvantLimite` days.
    public short JoursAvantLimite { get; set; }
    public TimeOnly HeureLimite { get; set; }
    public bool Actif { get; set; } = true;
}

public enum StatutSeance
{
    Planifiee,
    Annulee,
}

public class Seance
{
    public long Id { get; set; }
    public long ActiviteId { get; set; }
    public Activite Activite { get; set; } = null!;
    public long? CreneauId { get; set; }
    public DateTimeOffset Debut { get; set; }
    public DateTimeOffset Fin { get; set; }
    public short Capacite { get; set; }
    public DateTimeOffset LimiteAnnulation { get; set; }
    public StatutSeance Statut { get; set; }
    public string? MotifAnnulation { get; set; }
    // When the clients who could come were asked to book it, see SeanceRescue.
    public DateTimeOffset? RelanceLe { get; set; }
}

// `ActiviteId`: null when the whole centre closes, else only that activity (client meeting of 7/12: at Christmas the
// aquabike still runs two days while the other activities stop).
public class Fermeture
{
    public long Id { get; set; }
    public long? ActiviteId { get; set; }
    public Activite? Activite { get; set; }
    public DateOnly DateDebut { get; set; }
    public DateOnly DateFin { get; set; }
    public string? Motif { get; set; }
}

public enum StatutReservation
{
    Confirmee,
    Annulee,
}

public enum Presence
{
    NonPointe,
    Present,
    Absent,
}

public class Reservation
{
    public long Id { get; set; }
    public Guid ClientId { get; set; }
    public long SeanceId { get; set; }
    public Seance Seance { get; set; } = null!;
    public long AbonnementId { get; set; }
    public StatutReservation Statut { get; set; }
    public DateTimeOffset ReserveeLe { get; set; }
    public DateTimeOffset? AnnuleeLe { get; set; }
    // Cancelled by the client, not by the centre: the managers learn it from the daily summary.
    public bool AnnuleeParClient { get; set; }
    // Already listed in a daily summary.
    public bool Signalee { get; set; }
    public Presence Presence { get; set; }
    public DateTimeOffset? PointeeLe { get; set; }
    public Guid? PointeePar { get; set; }
}

public enum StatutAttente
{
    EnAttente,
    Notifiee,
    Confirmee,
    Expiree,
    Retiree,
}

// A client waiting for a place in a full session. `Notifiee`: a place is held for them until `ExpireLe`,
// and the email link carries the token whose SHA-256 is `JetonHash`.
public class InscriptionAttente
{
    public long Id { get; set; }
    public Guid ClientId { get; set; }
    public long SeanceId { get; set; }
    public Seance Seance { get; set; } = null!;
    public DateTimeOffset InscritLe { get; set; }
    public StatutAttente Statut { get; set; }
    public DateTimeOffset? NotifieeLe { get; set; }
    public DateTimeOffset? ExpireLe { get; set; }
    public string? JetonHash { get; set; }
}
