using System;
using Kineline.Api.Features.Achats;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddPaiements : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:Enum:moyen_paiement", "en_ligne,especes,qr_code,virement")
                .Annotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .Annotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .Annotation("Npgsql:Enum:statut_paiement", "annule,en_attente,valide")
                .Annotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .Annotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .Annotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .OldAnnotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .OldAnnotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .OldAnnotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .OldAnnotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .OldAnnotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee");

            migrationBuilder.CreateTable(
                name: "paiement",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    abonnement_id = table.Column<long>(type: "bigint", nullable: false),
                    montant = table.Column<decimal>(type: "numeric(7,2)", precision: 7, scale: 2, nullable: false),
                    moyen = table.Column<MoyenPaiement>(type: "moyen_paiement", nullable: false),
                    statut = table.Column<StatutPaiement>(type: "statut_paiement", nullable: false),
                    reference = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    encaisse_par = table.Column<Guid>(type: "uuid", nullable: true),
                    paye_le = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_paiement", x => x.id);
                    table.CheckConstraint("ck_paiement_montant", "montant <> 0");
                    table.ForeignKey(
                        name: "fk_paiement_abonnement_abonnement_id",
                        column: x => x.abonnement_id,
                        principalTable: "abonnement",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_paiement_employe_encaisse_par",
                        column: x => x.encaisse_par,
                        principalTable: "employe",
                        principalColumn: "utilisateur_id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_paiement_abonnement_id",
                table: "paiement",
                column: "abonnement_id");

            migrationBuilder.CreateIndex(
                name: "ix_paiement_encaisse_par",
                table: "paiement",
                column: "encaisse_par");

            migrationBuilder.CreateIndex(
                name: "ix_paiement_reference",
                table: "paiement",
                column: "reference");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "paiement");

            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .Annotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .Annotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .Annotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .Annotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .OldAnnotation("Npgsql:Enum:moyen_paiement", "en_ligne,especes,qr_code,virement")
                .OldAnnotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .OldAnnotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .OldAnnotation("Npgsql:Enum:statut_paiement", "annule,en_attente,valide")
                .OldAnnotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .OldAnnotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .OldAnnotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee");
        }
    }
}
