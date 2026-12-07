using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddNotifications : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "notification_email",
                table: "client",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<bool>(
                name: "notification_push",
                table: "client",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateTable(
                name: "appareil_push",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    utilisateur_id = table.Column<Guid>(type: "uuid", nullable: false),
                    jeton = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    enregistre_le = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_appareil_push", x => x.id);
                    table.ForeignKey(
                        name: "fk_appareil_push_utilisateur_utilisateur_id",
                        column: x => x.utilisateur_id,
                        principalTable: "utilisateur",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.AddCheckConstraint(
                name: "ck_client_notification",
                table: "client",
                sql: "notification_email OR notification_push");

            migrationBuilder.CreateIndex(
                name: "ix_appareil_push_jeton",
                table: "appareil_push",
                column: "jeton",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_appareil_push_utilisateur_id",
                table: "appareil_push",
                column: "utilisateur_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "appareil_push");

            migrationBuilder.DropCheckConstraint(
                name: "ck_client_notification",
                table: "client");

            migrationBuilder.DropColumn(
                name: "notification_email",
                table: "client");

            migrationBuilder.DropColumn(
                name: "notification_push",
                table: "client");
        }
    }
}
