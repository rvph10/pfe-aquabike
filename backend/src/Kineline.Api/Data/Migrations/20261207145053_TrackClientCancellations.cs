using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class TrackClientCancellations : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "annulee_le",
                table: "reservation",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "annulee_par_client",
                table: "reservation",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "signalee",
                table: "reservation",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "annulee_le",
                table: "reservation");

            migrationBuilder.DropColumn(
                name: "annulee_par_client",
                table: "reservation");

            migrationBuilder.DropColumn(
                name: "signalee",
                table: "reservation");
        }
    }
}
