using System;
using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddPresences : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:Enum:moyen_paiement", "en_ligne,especes,qr_code,virement")
                .Annotation("Npgsql:Enum:presence", "absent,non_pointe,present")
                .Annotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .Annotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .Annotation("Npgsql:Enum:statut_paiement", "annule,en_attente,valide")
                .Annotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .Annotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .Annotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .Annotation("Npgsql:PostgresExtension:unaccent", ",,")
                .OldAnnotation("Npgsql:Enum:moyen_paiement", "en_ligne,especes,qr_code,virement")
                .OldAnnotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .OldAnnotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .OldAnnotation("Npgsql:Enum:statut_paiement", "annule,en_attente,valide")
                .OldAnnotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .OldAnnotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .OldAnnotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .OldAnnotation("Npgsql:PostgresExtension:unaccent", ",,");

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "pointee_le",
                table: "reservation",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "pointee_par",
                table: "reservation",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Presence>(
                name: "presence",
                table: "reservation",
                type: "presence",
                nullable: false,
                defaultValue: Presence.NonPointe);

            migrationBuilder.CreateIndex(
                name: "ix_reservation_pointee_par",
                table: "reservation",
                column: "pointee_par");

            migrationBuilder.AddCheckConstraint(
                name: "ck_reservation_presence",
                table: "reservation",
                sql: "statut = 'confirmee' OR presence = 'non_pointe'");

            migrationBuilder.AddForeignKey(
                name: "fk_reservation_employe_pointee_par",
                table: "reservation",
                column: "pointee_par",
                principalTable: "employe",
                principalColumn: "utilisateur_id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_reservation_employe_pointee_par",
                table: "reservation");

            migrationBuilder.DropIndex(
                name: "ix_reservation_pointee_par",
                table: "reservation");

            migrationBuilder.DropCheckConstraint(
                name: "ck_reservation_presence",
                table: "reservation");

            migrationBuilder.DropColumn(
                name: "pointee_le",
                table: "reservation");

            migrationBuilder.DropColumn(
                name: "pointee_par",
                table: "reservation");

            migrationBuilder.DropColumn(
                name: "presence",
                table: "reservation");

            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:Enum:moyen_paiement", "en_ligne,especes,qr_code,virement")
                .Annotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .Annotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .Annotation("Npgsql:Enum:statut_paiement", "annule,en_attente,valide")
                .Annotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .Annotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .Annotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .Annotation("Npgsql:PostgresExtension:unaccent", ",,")
                .OldAnnotation("Npgsql:Enum:moyen_paiement", "en_ligne,especes,qr_code,virement")
                .OldAnnotation("Npgsql:Enum:presence", "absent,non_pointe,present")
                .OldAnnotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .OldAnnotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .OldAnnotation("Npgsql:Enum:statut_paiement", "annule,en_attente,valide")
                .OldAnnotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .OldAnnotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .OldAnnotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .OldAnnotation("Npgsql:PostgresExtension:unaccent", ",,");
        }
    }
}
