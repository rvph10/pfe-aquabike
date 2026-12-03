namespace Kineline.Api.Data;

public class Activite
{
    public long Id { get; set; }
    public string Nom { get; set; } = "";
    public string? Description { get; set; }
    public short Capacite { get; set; }
    public short DureeMinutes { get; set; } = 45;
    public bool Actif { get; set; } = true;
}

public class Formule
{
    public long Id { get; set; }
    public long ActiviteId { get; set; }
    public Activite Activite { get; set; } = null!;
    public string Nom { get; set; } = "";
    public short? NbSeances { get; set; }
    public short ValiditeSemaines { get; set; }
    public decimal Prix { get; set; }
    public bool EstEssai { get; set; }
    public DateOnly ValableDes { get; set; }
    public bool Actif { get; set; } = true;
}

public enum StatutAbonnement
{
    EnAttentePaiement,
    EnFile,
    Actif,
    Suspendu,
    Epuise,
    Expire,
    Rembourse,
}

// A card bought by a client. NbSeances is the number of sessions sold (null = unlimited): the sessions left
// are counted from its confirmed bookings, so cancelling one gives it back.
public class Abonnement
{
    public long Id { get; set; }
    public Guid ClientId { get; set; }
    public long FormuleId { get; set; }
    public Formule Formule { get; set; } = null!;
    public DateTimeOffset AcheteLe { get; set; }
    public DateOnly? DateDebut { get; set; }
    public DateOnly? DateFin { get; set; }
    public short? NbSeances { get; set; }
    public decimal PrixPaye { get; set; }
    public StatutAbonnement Statut { get; set; } = StatutAbonnement.EnAttentePaiement;
}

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

// EncaissePar is the employee who took the money at the front desk; null for online payments.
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
