using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddSuspensionSemaines : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "semaines",
                table: "suspension",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            // Accepted suspensions already extended their card by the weeks of absence, rounded up.
            migrationBuilder.Sql("UPDATE suspension SET semaines = (date_fin - date_debut + 7) / 7 WHERE statut = 'acceptee'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "semaines",
                table: "suspension");
        }
    }
}
