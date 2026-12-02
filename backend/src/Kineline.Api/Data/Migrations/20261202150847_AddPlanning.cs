using System;
using Kineline.Api.Data;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddPlanning : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .Annotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .Annotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .Annotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .Annotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .OldAnnotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .OldAnnotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .OldAnnotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee");

            migrationBuilder.CreateTable(
                name: "creneau",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    activite_id = table.Column<long>(type: "bigint", nullable: false),
                    jour_semaine = table.Column<short>(type: "smallint", nullable: false),
                    heure_debut = table.Column<TimeOnly>(type: "time without time zone", nullable: false),
                    jours_avant_limite = table.Column<short>(type: "smallint", nullable: false),
                    heure_limite = table.Column<TimeOnly>(type: "time without time zone", nullable: false),
                    actif = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_creneau", x => x.id);
                    table.CheckConstraint("ck_creneau_jour_semaine", "jour_semaine BETWEEN 1 AND 7");
                    table.ForeignKey(
                        name: "fk_creneau_activite_activite_id",
                        column: x => x.activite_id,
                        principalTable: "activite",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "fermeture",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    date_debut = table.Column<DateOnly>(type: "date", nullable: false),
                    date_fin = table.Column<DateOnly>(type: "date", nullable: false),
                    motif = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_fermeture", x => x.id);
                    table.CheckConstraint("ck_fermeture_dates", "date_fin >= date_debut");
                });

            migrationBuilder.CreateTable(
                name: "seance",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    activite_id = table.Column<long>(type: "bigint", nullable: false),
                    creneau_id = table.Column<long>(type: "bigint", nullable: true),
                    debut = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    fin = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    capacite = table.Column<short>(type: "smallint", nullable: false),
                    limite_annulation = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    statut = table.Column<StatutSeance>(type: "statut_seance", nullable: false),
                    motif_annulation = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_seance", x => x.id);
                    table.CheckConstraint("ck_seance_capacite", "capacite > 0");
                    table.CheckConstraint("ck_seance_fin", "fin > debut");
                    table.ForeignKey(
                        name: "fk_seance_activite_activite_id",
                        column: x => x.activite_id,
                        principalTable: "activite",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_seance_creneau_creneau_id",
                        column: x => x.creneau_id,
                        principalTable: "creneau",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "reservation",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    client_id = table.Column<Guid>(type: "uuid", nullable: false),
                    seance_id = table.Column<long>(type: "bigint", nullable: false),
                    abonnement_id = table.Column<long>(type: "bigint", nullable: false),
                    statut = table.Column<StatutReservation>(type: "statut_reservation", nullable: false),
                    reservee_le = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_reservation", x => x.id);
                    table.ForeignKey(
                        name: "fk_reservation_abonnement_abonnement_id",
                        column: x => x.abonnement_id,
                        principalTable: "abonnement",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_reservation_client_client_id",
                        column: x => x.client_id,
                        principalTable: "client",
                        principalColumn: "utilisateur_id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_reservation_seance_seance_id",
                        column: x => x.seance_id,
                        principalTable: "seance",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_creneau_activite_id",
                table: "creneau",
                column: "activite_id");

            migrationBuilder.CreateIndex(
                name: "ix_reservation_abonnement_id",
                table: "reservation",
                column: "abonnement_id");

            migrationBuilder.CreateIndex(
                name: "ix_reservation_client_id_seance_id",
                table: "reservation",
                columns: new[] { "client_id", "seance_id" },
                unique: true,
                filter: "statut = 'confirmee'");

            migrationBuilder.CreateIndex(
                name: "ix_reservation_seance_id_statut",
                table: "reservation",
                columns: new[] { "seance_id", "statut" });

            migrationBuilder.CreateIndex(
                name: "ix_seance_activite_id_debut",
                table: "seance",
                columns: new[] { "activite_id", "debut" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_seance_creneau_id",
                table: "seance",
                column: "creneau_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "fermeture");

            migrationBuilder.DropTable(
                name: "reservation");

            migrationBuilder.DropTable(
                name: "seance");

            migrationBuilder.DropTable(
                name: "creneau");

            migrationBuilder.AlterDatabase()
                .Annotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .Annotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .Annotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee")
                .OldAnnotation("Npgsql:Enum:role_employe", "accueil,admin,coach")
                .OldAnnotation("Npgsql:Enum:statut_abonnement", "actif,en_attente_paiement,en_file,epuise,expire,rembourse,suspendu")
                .OldAnnotation("Npgsql:Enum:statut_reservation", "annulee,confirmee")
                .OldAnnotation("Npgsql:Enum:statut_seance", "annulee,planifiee")
                .OldAnnotation("Npgsql:Enum:statut_suspension", "acceptee,demandee,refusee");
        }
    }
}
