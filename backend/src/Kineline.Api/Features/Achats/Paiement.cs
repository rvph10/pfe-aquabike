using Kineline.Api.Data;

namespace Kineline.Api.Features.Achats;

public enum MoyenPaiement
{
    EnLigne,
    Virement,
    QrCode,
    Especes,
}

public enum StatutPaiement
{
    EnAttente,
    Valide,
    Annule,
}

// One payment per card. The cards of one order share the same Reference.
public class Paiement
{
    public long Id { get; set; }
    public long AbonnementId { get; set; }
    public Abonnement Abonnement { get; set; } = null!;
    public decimal Montant { get; set; }
    public MoyenPaiement Moyen { get; set; }
    public StatutPaiement Statut { get; set; } = StatutPaiement.EnAttente;
    public string? Reference { get; set; }
    public Guid? EncaissePar { get; set; }
    public DateTimeOffset? PayeLe { get; set; }
}
