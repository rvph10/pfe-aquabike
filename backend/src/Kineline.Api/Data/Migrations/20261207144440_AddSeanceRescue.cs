using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddSeanceRescue : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "relance_le",
                table: "seance",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "derniere_relance",
                table: "client",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "recevoir_relances",
                table: "client",
                type: "boolean",
                nullable: false,
                defaultValue: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "relance_le",
                table: "seance");

            migrationBuilder.DropColumn(
                name: "derniere_relance",
                table: "client");

            migrationBuilder.DropColumn(
                name: "recevoir_relances",
                table: "client");
        }
    }
}
