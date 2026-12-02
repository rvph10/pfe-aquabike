using System;
using Kineline.Api.Data;
using Kineline.Api.Features.Suspensions;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddSuspensions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .Annotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .Annotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .OldAnnotation("Npgsql:Enum:role_employe", "accueil,admin,coach");

            migrationBuilder.CreateTable(
                name: "activite",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    nom = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    description = table.Column<string>(type: "text", nullable: true),
                    capacite = table.Column<short>(type: "smallint", nullable: false),
                    duree_minutes = table.Column<short>(type: "smallint", nullable: false, defaultValue: (short)45),
                    actif = table.Column<bool>(type: "boolean", nullable: false, defaultValue: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_activite", x => x.id);
                    table.CheckConstraint("ck_activite_capacite", "capacite > 0");
                });

            migrationBuilder.CreateTable(
                name: "formule",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    activite_id = table.Column<long>(type: "bigint", nullable: false),
                    nom = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    nb_seances = table.Column<short>(type: "smallint", nullable: true),
                    validite_semaines = table.Column<short>(type: "smallint", nullable: false),
                    prix = table.Column<decimal>(type: "numeric(7,2)", precision: 7, scale: 2, nullable: false),
                    est_essai = table.Column<bool>(type: "boolean", nullable: false),
                    valable_des = table.Column<DateOnly>(type: "date", nullable: false),
                    actif = table.Column<bool>(type: "boolean", nullable: false, defaultValue: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_formule", x => x.id);
                    table.CheckConstraint("ck_formule_nb_seances", "nb_seances > 0");
                    table.CheckConstraint("ck_formule_prix", "prix >= 0");
                    table.CheckConstraint("ck_formule_validite_semaines", "validite_semaines > 0");
                    table.ForeignKey(
                        name: "fk_formule_activite_activite_id",
                        column: x => x.activite_id,
                        principalTable: "activite",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "abonnement",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    client_id = table.Column<Guid>(type: "uuid", nullable: false),
                    formule_id = table.Column<long>(type: "bigint", nullable: false),
                    achete_le = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    date_debut = table.Column<DateOnly>(type: "date", nullable: true),
                    date_fin = table.Column<DateOnly>(type: "date", nullable: true),
                    nb_seances = table.Column<short>(type: "smallint", nullable: true),
                    prix_paye = table.Column<decimal>(type: "numeric(7,2)", precision: 7, scale: 2, nullable: false),
                    statut = table.Column<StatutAbonnement>(type: "statut_abonnement", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_abonnement", x => x.id);
                    table.CheckConstraint("ck_abonnement_dates", "date_fin >= date_debut");
                    table.CheckConstraint("ck_abonnement_prix_paye", "prix_paye >= 0");
                    table.ForeignKey(
                        name: "fk_abonnement_client_client_id",
                        column: x => x.client_id,
                        principalTable: "client",
                        principalColumn: "utilisateur_id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_abonnement_formule_formule_id",
                        column: x => x.formule_id,
                        principalTable: "formule",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "suspension",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    abonnement_id = table.Column<long>(type: "bigint", nullable: false),
                    date_debut = table.Column<DateOnly>(type: "date", nullable: false),
                    date_fin = table.Column<DateOnly>(type: "date", nullable: false),
                    motif = table.Column<string>(type: "text", nullable: true),
                    statut = table.Column<StatutSuspension>(type: "statut_suspension", nullable: false),
                    decidee_par = table.Column<Guid>(type: "uuid", nullable: true),
                    decidee_le = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_suspension", x => x.id);
                    table.CheckConstraint("ck_suspension_dates", "date_fin >= date_debut");
                    table.ForeignKey(
                        name: "fk_suspension_abonnement_abonnement_id",
                        column: x => x.abonnement_id,
                        principalTable: "abonnement",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_suspension_employe_decidee_par",
                        column: x => x.decidee_par,
                        principalTable: "employe",
                        principalColumn: "utilisateur_id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "justificatif_medical",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    suspension_id = table.Column<long>(type: "bigint", nullable: false),
                    chemin_fichier = table.Column<string>(type: "text", nullable: false),
                    type_mime = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    depose_le = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    consentement_rgpd_le = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    supprimer_apres = table.Column<DateOnly>(type: "date", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_justificatif_medical", x => x.id);
                    table.ForeignKey(
                        name: "fk_justificatif_medical_suspension_suspension_id",
                        column: x => x.suspension_id,
                        principalTable: "suspension",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_abonnement_client_id_statut",
                table: "abonnement",
                columns: new[] { "client_id", "statut" });

            migrationBuilder.CreateIndex(
                name: "ix_abonnement_formule_id",
                table: "abonnement",
                column: "formule_id");

            migrationBuilder.CreateIndex(
                name: "ix_activite_nom",
                table: "activite",
                column: "nom",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_formule_activite_id",
                table: "formule",
                column: "activite_id");

            migrationBuilder.CreateIndex(
                name: "ix_justificatif_medical_suspension_id",
                table: "justificatif_medical",
                column: "suspension_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_suspension_abonnement_id",
                table: "suspension",
                column: "abonnement_id");

            migrationBuilder.CreateIndex(
                name: "ix_suspension_decidee_par",
                table: "suspension",
                column: "decidee_par");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "justificatif_medical");

            migrationBuilder.DropTable(
                name: "suspension");

            migrationBuilder.DropTable(
                name: "abonnement");

            migrationBuilder.DropTable(
                name: "formule");

            migrationBuilder.DropTable(
                name: "activite");

            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .OldAnnotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .OldAnnotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .OldAnnotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee");
        }
    }
}
