using Kineline.Api.Data;

namespace Kineline.Api.Features.Suspensions;

public enum StatutSuspension
{
    Demandee,
    Acceptee,
    Refusee,
}

public class Suspension
{
    public long Id { get; set; }
    public long AbonnementId { get; set; }
    public Abonnement Abonnement { get; set; } = null!;
    public DateOnly DateDebut { get; set; }
    public DateOnly DateFin { get; set; }
    public string? Motif { get; set; }
    public StatutSuspension Statut { get; set; } = StatutSuspension.Demandee;
    // Weeks added to the card, taken back if the secretariat refuses the certificate (then 0).
    public int Semaines { get; set; }
    // Who refused; null for a declaration accepted on receipt.
    public Guid? DecideePar { get; set; }
    public DateTimeOffset? DecideeLe { get; set; }
    public JustificatifMedical? Justificatif { get; set; }
}

// The certificate file lives on disk; CheminFichier is relative to Storage:Path.
public class JustificatifMedical
{
    public long Id { get; set; }
    public long SuspensionId { get; set; }
    public string CheminFichier { get; set; } = "";
    public string TypeMime { get; set; } = "";
    public DateTimeOffset DeposeLe { get; set; }
    public DateTimeOffset ConsentementRgpdLe { get; set; }
    public DateOnly SupprimerApres { get; set; }
}
