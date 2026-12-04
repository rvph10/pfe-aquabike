using System;
using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddListeAttente : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:Enum:moyen_paiement", "en_ligne,especes,qr_code,virement")
                .Annotation("Npgsql:Enum:presence", "absent,non_pointe,present")
                .Annotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .Annotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .Annotation("Npgsql:Enum:statut_attente", "confirmee,en_attente,expiree,notifiee,retiree")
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

            migrationBuilder.CreateTable(
                name: "inscription_attente",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    client_id = table.Column<Guid>(type: "uuid", nullable: false),
                    seance_id = table.Column<long>(type: "bigint", nullable: false),
                    inscrit_le = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    statut = table.Column<StatutAttente>(type: "statut_attente", nullable: false),
                    notifiee_le = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    expire_le = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    jeton_hash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_inscription_attente", x => x.id);
                    table.ForeignKey(
                        name: "fk_inscription_attente_client_client_id",
                        column: x => x.client_id,
                        principalTable: "client",
                        principalColumn: "utilisateur_id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_inscription_attente_seance_seance_id",
                        column: x => x.seance_id,
                        principalTable: "seance",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_inscription_attente_client_id_seance_id",
                table: "inscription_attente",
                columns: new[] { "client_id", "seance_id" },
                unique: true,
                filter: "statut IN ('en_attente', 'notifiee')");

            migrationBuilder.CreateIndex(
                name: "ix_inscription_attente_jeton_hash",
                table: "inscription_attente",
                column: "jeton_hash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_inscription_attente_seance_id_inscrit_le",
                table: "inscription_attente",
                columns: new[] { "seance_id", "inscrit_le" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "inscription_attente");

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
                .OldAnnotation("Npgsql:Enum:presence", "absent,non_pointe,present")
                .OldAnnotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .OldAnnotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .OldAnnotation("Npgsql:Enum:statut_attente", "confirmee,en_attente,expiree,notifiee,retiree")
                .OldAnnotation("Npgsql:Enum:statut_paiement", "annule,en_attente,valide")
                .OldAnnotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .OldAnnotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .OldAnnotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .OldAnnotation("Npgsql:PostgresExtension:unaccent", ",,");
        }
    }
}
