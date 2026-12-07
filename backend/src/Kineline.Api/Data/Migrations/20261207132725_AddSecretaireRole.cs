using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddSecretaireRole : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:Enum:moyen_paiement", "en_ligne,especes,qr_code,virement")
                .Annotation("Npgsql:Enum:presence", "absent,non_pointe,present")
                .Annotation("Npgsql:Enum:role_employe", "accueil,admin,secretaire")
                .Annotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .Annotation("Npgsql:Enum:statut_attente", "confirmee,en_attente,expiree,notifiee,retiree")
                .Annotation("Npgsql:Enum:statut_paiement", "annule,en_attente,valide")
                .Annotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .Annotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .Annotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .Annotation("Npgsql:PostgresExtension:unaccent", ",,")
                .OldAnnotation("Npgsql:Enum:moyen_paiement", "en_ligne,especes,qr_code,virement")
                .OldAnnotation("Npgsql:Enum:presence", "absent,non_pointe,present")
                .OldAnnotation("Npgsql:Enum:role_employe", "accueil,admin")
                .OldAnnotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .OldAnnotation("Npgsql:Enum:statut_attente", "confirmee,en_attente,expiree,notifiee,retiree")
                .OldAnnotation("Npgsql:Enum:statut_paiement", "annule,en_attente,valide")
                .OldAnnotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .OldAnnotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .OldAnnotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .OldAnnotation("Npgsql:PostgresExtension:unaccent", ",,");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // PostgreSQL cannot drop an enum label: the type is rebuilt, as in RemoveCoachRole.
            // A secretary still in the table makes the cast fail, so no employee is removed without someone deciding it.
            migrationBuilder.Sql("""
                ALTER TYPE role_employe RENAME TO role_employe_old;
                CREATE TYPE role_employe AS ENUM ('accueil', 'admin');
                ALTER TABLE employe ALTER COLUMN role TYPE role_employe USING role::text::role_employe;
                DROP TYPE role_employe_old;
                """);
        }
    }
}
