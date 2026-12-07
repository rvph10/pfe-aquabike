using Kineline.Api.Features.Achats;
using Kineline.Api.Features.Auth;
using Kineline.Api.Features.Notifications;
using Kineline.Api.Features.Prolongations;
using Kineline.Api.Features.Suspensions;
using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options)
    : IdentityUserContext<Utilisateur, Guid>(options), IDataProtectionKeyContext
{
    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();
    public DbSet<Client> Clients => Set<Client>();
    public DbSet<Employe> Employes => Set<Employe>();
    public DbSet<CodeConnexion> CodesConnexion => Set<CodeConnexion>();
    public DbSet<Activite> Activites => Set<Activite>();
    public DbSet<Creneau> Creneaux => Set<Creneau>();
    public DbSet<Seance> Seances => Set<Seance>();
    public DbSet<Fermeture> Fermetures => Set<Fermeture>();
    public DbSet<Formule> Formules => Set<Formule>();
    public DbSet<Abonnement> Abonnements => Set<Abonnement>();
    public DbSet<Paiement> Paiements => Set<Paiement>();
    public DbSet<Reservation> Reservations => Set<Reservation>();
    public DbSet<InscriptionAttente> InscriptionsAttente => Set<InscriptionAttente>();
    public DbSet<Suspension> Suspensions => Set<Suspension>();
    public DbSet<JustificatifMedical> JustificatifsMedicaux => Set<JustificatifMedical>();
    public DbSet<Prolongation> Prolongations => Set<Prolongation>();
    public DbSet<AppareilPush> AppareilsPush => Set<AppareilPush>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);
        builder.HasPostgresExtension("unaccent");

        builder.Entity<Utilisateur>(user =>
        {
            user.ToTable("utilisateur");
            user.Property(u => u.PhoneNumber).HasColumnName("telephone").HasMaxLength(20);
            user.Property(u => u.Nom).HasMaxLength(80);
            user.Property(u => u.Prenom).HasMaxLength(80);
            // Identity's index is not unique; several NULL emails stay allowed.
            user.HasIndex(u => u.NormalizedEmail).IsUnique();
            user.HasOne(u => u.Client).WithOne().HasForeignKey<Client>(c => c.UtilisateurId).OnDelete(DeleteBehavior.Cascade);
            user.HasOne(u => u.Employe).WithOne().HasForeignKey<Employe>(e => e.UtilisateurId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<IdentityUserClaim<Guid>>().ToTable("utilisateur_claim");
        builder.Entity<IdentityUserLogin<Guid>>().ToTable("utilisateur_login");
        builder.Entity<IdentityUserToken<Guid>>().ToTable("utilisateur_jeton");

        builder.Entity<Client>(client =>
        {
            client.ToTable("client", t =>
                t.HasCheckConstraint("ck_client_notification", "notification_email OR notification_push"));
            client.HasKey(c => c.UtilisateurId);
            client.Property(c => c.Adresse).HasMaxLength(200);
            client.Property(c => c.Actif).HasDefaultValue(true);
            client.Property(c => c.NotificationEmail).HasDefaultValue(true);
            client.Property(c => c.RecevoirRelances).HasDefaultValue(true);
        });

        builder.Entity<AppareilPush>(appareil =>
        {
            appareil.ToTable("appareil_push");
            appareil.Property(a => a.Jeton).HasMaxLength(NotificationEndpoints.JetonMaxLength);
            // A phone passed to someone else belongs to the last account that signed in on it.
            appareil.HasIndex(a => a.Jeton).IsUnique();
            appareil.HasOne<Utilisateur>().WithMany().HasForeignKey(a => a.UtilisateurId).OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<Employe>(employe =>
        {
            employe.ToTable("employe");
            employe.HasKey(e => e.UtilisateurId);
            employe.Property(e => e.Actif).HasDefaultValue(true);
        });

        builder.Entity<CodeConnexion>(code =>
        {
            code.ToTable("code_connexion");
            code.Property(c => c.Email).HasMaxLength(256);
            code.HasIndex(c => new { c.Email, c.CreeLe });
        });

        builder.Entity<Activite>(activite =>
        {
            activite.ToTable("activite", t => t.HasCheckConstraint("ck_activite_capacite", "capacite > 0"));
            activite.Property(a => a.Nom).HasMaxLength(60);
            activite.HasIndex(a => a.Nom).IsUnique();
            activite.Property(a => a.DureeMinutes).HasDefaultValue((short)45);
            activite.Property(a => a.Actif).HasDefaultValue(true);
        });

        builder.Entity<Creneau>(creneau =>
        {
            creneau.ToTable("creneau", t => t.HasCheckConstraint("ck_creneau_jour_semaine", "jour_semaine BETWEEN 1 AND 7"));
            creneau.HasOne(c => c.Activite).WithMany().OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<Seance>(seance =>
        {
            seance.ToTable("seance", t =>
            {
                t.HasCheckConstraint("ck_seance_capacite", "capacite > 0");
                t.HasCheckConstraint("ck_seance_fin", "fin > debut");
            });
            seance.HasOne(s => s.Activite).WithMany().OnDelete(DeleteBehavior.Restrict);
            seance.HasOne<Creneau>().WithMany().HasForeignKey(s => s.CreneauId).OnDelete(DeleteBehavior.Restrict);
            // Lets the generator run again without creating duplicates.
            seance.HasIndex(s => new { s.ActiviteId, s.Debut }).IsUnique();
        });

        builder.Entity<Fermeture>(fermeture =>
        {
            fermeture.ToTable("fermeture", t => t.HasCheckConstraint("ck_fermeture_dates", "date_fin >= date_debut"));
            fermeture.Property(f => f.Motif).HasMaxLength(120);
        });

        builder.Entity<Formule>(formule =>
        {
            formule.ToTable("formule", t =>
            {
                t.HasCheckConstraint("ck_formule_nb_seances", "nb_seances > 0");
                t.HasCheckConstraint("ck_formule_validite_semaines", "validite_semaines > 0");
                t.HasCheckConstraint("ck_formule_prix", "prix >= 0");
            });
            formule.Property(f => f.Nom).HasMaxLength(80);
            formule.Property(f => f.Prix).HasPrecision(7, 2);
            formule.Property(f => f.Actif).HasDefaultValue(true);
            formule.HasOne(f => f.Activite).WithMany().OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<Abonnement>(abonnement =>
        {
            abonnement.ToTable("abonnement", t =>
            {
                t.HasCheckConstraint("ck_abonnement_prix_paye", "prix_paye >= 0");
                t.HasCheckConstraint("ck_abonnement_dates", "date_fin >= date_debut");
            });
            abonnement.Property(a => a.PrixPaye).HasPrecision(7, 2);
            abonnement.HasOne(a => a.Formule).WithMany().OnDelete(DeleteBehavior.Restrict);
            abonnement.HasOne<Client>().WithMany().HasForeignKey(a => a.ClientId).OnDelete(DeleteBehavior.Restrict);
            abonnement.HasIndex(a => new { a.ClientId, a.Statut });
        });

        builder.Entity<Paiement>(paiement =>
        {
            paiement.ToTable("paiement", t => t.HasCheckConstraint("ck_paiement_montant", "montant <> 0"));
            paiement.Property(p => p.Montant).HasPrecision(7, 2);
            paiement.Property(p => p.Reference).HasMaxLength(100);
            paiement.HasOne(p => p.Abonnement).WithMany().OnDelete(DeleteBehavior.Restrict);
            paiement.HasOne<Employe>().WithMany().HasForeignKey(p => p.EncaissePar).OnDelete(DeleteBehavior.Restrict);
            paiement.HasIndex(p => p.Reference);
        });

        builder.Entity<Suspension>(suspension =>
        {
            suspension.ToTable("suspension", t => t.HasCheckConstraint("ck_suspension_dates", "date_fin >= date_debut"));
            suspension.HasOne(s => s.Abonnement).WithMany().OnDelete(DeleteBehavior.Cascade);
            suspension.HasOne<Employe>().WithMany().HasForeignKey(s => s.DecideePar).OnDelete(DeleteBehavior.Restrict);
            suspension.HasOne(s => s.Justificatif).WithOne()
                .HasForeignKey<JustificatifMedical>(j => j.SuspensionId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<JustificatifMedical>(justificatif =>
        {
            justificatif.ToTable("justificatif_medical");
            justificatif.Property(j => j.TypeMime).HasMaxLength(100);
        });

        builder.Entity<Prolongation>(prolongation =>
        {
            prolongation.ToTable("prolongation", t => t.HasCheckConstraint("ck_prolongation_semaines", "semaines BETWEEN 1 AND 52"));
            prolongation.Property(p => p.Motif).HasMaxLength(ProlongationEndpoints.MotifMaxLength);
            prolongation.HasOne(p => p.Abonnement).WithMany().OnDelete(DeleteBehavior.Cascade);
            prolongation.HasOne<Employe>().WithMany().HasForeignKey(p => p.AccordeePar).OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<Reservation>(reservation =>
        {
            reservation.ToTable("reservation", t =>
                t.HasCheckConstraint("ck_reservation_presence", "statut = 'confirmee' OR presence = 'non_pointe'"));
            reservation.HasOne<Employe>().WithMany().HasForeignKey(r => r.PointeePar).OnDelete(DeleteBehavior.Restrict);
            reservation.HasOne<Client>().WithMany().HasForeignKey(r => r.ClientId).OnDelete(DeleteBehavior.Restrict);
            reservation.HasOne(r => r.Seance).WithMany().OnDelete(DeleteBehavior.Restrict);
            reservation.HasOne<Abonnement>().WithMany().HasForeignKey(r => r.AbonnementId).OnDelete(DeleteBehavior.Restrict);
            reservation.HasIndex(r => new { r.ClientId, r.SeanceId }).IsUnique().HasFilter("statut = 'confirmee'");
            reservation.HasIndex(r => new { r.SeanceId, r.Statut });
        });

        builder.Entity<InscriptionAttente>(inscription =>
        {
            inscription.ToTable("inscription_attente");
            inscription.HasOne<Client>().WithMany().HasForeignKey(i => i.ClientId).OnDelete(DeleteBehavior.Restrict);
            inscription.HasOne(i => i.Seance).WithMany().OnDelete(DeleteBehavior.Cascade);
            inscription.Property(i => i.JetonHash).HasMaxLength(64);
            inscription.HasIndex(i => new { i.ClientId, i.SeanceId }).IsUnique().HasFilter("statut IN ('en_attente', 'notifiee')");
            inscription.HasIndex(i => new { i.SeanceId, i.InscritLe });
            inscription.HasIndex(i => i.JetonHash).IsUnique();
        });
    }
}
