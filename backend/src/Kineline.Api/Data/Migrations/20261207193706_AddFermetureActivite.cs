using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddFermetureActivite : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "activite_id",
                table: "fermeture",
                type: "bigint",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_fermeture_activite_id",
                table: "fermeture",
                column: "activite_id");

            migrationBuilder.AddForeignKey(
                name: "fk_fermeture_activite_activite_id",
                table: "fermeture",
                column: "activite_id",
                principalTable: "activite",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_fermeture_activite_activite_id",
                table: "fermeture");

            migrationBuilder.DropIndex(
                name: "ix_fermeture_activite_id",
                table: "fermeture");

            migrationBuilder.DropColumn(
                name: "activite_id",
                table: "fermeture");
        }
    }
}
