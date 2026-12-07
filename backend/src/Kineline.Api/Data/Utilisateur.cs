using Microsoft.AspNetCore.Identity;

namespace Kineline.Api.Data;

// Identity account. Email is empty for seniors registered at the front desk.
public class Utilisateur : IdentityUser<Guid>
{
    public string? Nom { get; set; }
    public string? Prenom { get; set; }
    public DateTimeOffset CreeLe { get; set; }

    public Client? Client { get; set; }
    public Employe? Employe { get; set; }
}

public class Client
{
    public Guid UtilisateurId { get; set; }
    public DateOnly DateNaissance { get; set; }
    public string Adresse { get; set; } = "";
    public DateOnly DateInscription { get; set; }
    public bool Actif { get; set; } = true;
    public bool NotificationEmail { get; set; } = true;
    public bool NotificationPush { get; set; }
    public bool RecevoirRelances { get; set; } = true;
    // Brussels day of the last email asking to fill a session: at most one a day.
    public DateOnly? DerniereRelance { get; set; }
}

public enum RoleEmploye
{
    Admin,
    Accueil,
    Secretaire,
}

public class Employe
{
    public Guid UtilisateurId { get; set; }
    public RoleEmploye Role { get; set; }
    public bool Actif { get; set; } = true;
}
