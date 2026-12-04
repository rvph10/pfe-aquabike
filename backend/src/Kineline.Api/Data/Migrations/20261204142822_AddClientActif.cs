using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddClientActif : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "actif",
                table: "client",
                type: "boolean",
                nullable: false,
                defaultValue: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "actif",
                table: "client");
        }
    }
}
