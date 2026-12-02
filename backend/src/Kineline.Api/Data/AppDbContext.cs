using Kineline.Api.Features.Auth;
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

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);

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
            client.ToTable("client");
            client.HasKey(c => c.UtilisateurId);
            client.Property(c => c.Adresse).HasMaxLength(200);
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
    }
}
