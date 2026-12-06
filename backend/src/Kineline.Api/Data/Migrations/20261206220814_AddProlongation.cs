using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddProlongation : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "prolongation",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    abonnement_id = table.Column<long>(type: "bigint", nullable: false),
                    semaines = table.Column<int>(type: "integer", nullable: false),
                    motif = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    accordee_par = table.Column<Guid>(type: "uuid", nullable: false),
                    accordee_le = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_prolongation", x => x.id);
                    table.CheckConstraint("ck_prolongation_semaines", "semaines BETWEEN 1 AND 52");
                    table.ForeignKey(
                        name: "fk_prolongation_abonnement_abonnement_id",
                        column: x => x.abonnement_id,
                        principalTable: "abonnement",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_prolongation_employe_accordee_par",
                        column: x => x.accordee_par,
                        principalTable: "employe",
                        principalColumn: "utilisateur_id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_prolongation_abonnement_id",
                table: "prolongation",
                column: "abonnement_id");

            migrationBuilder.CreateIndex(
                name: "ix_prolongation_accordee_par",
                table: "prolongation",
                column: "accordee_par");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "prolongation");
        }
    }
}
