using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class RemoveCoachRole : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // PostgreSQL cannot drop an enum label, and Npgsql refuses to try: the type is rebuilt by hand.
            // A coach still in the table makes the cast fail, so no employee is removed without someone deciding it.
            migrationBuilder.Sql("""
                ALTER TYPE role_employe RENAME TO role_employe_old;
                CREATE TYPE role_employe AS ENUM ('accueil', 'admin');
                ALTER TABLE employe ALTER COLUMN role TYPE role_employe USING role::text::role_employe;
                DROP TYPE role_employe_old;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("ALTER TYPE role_employe ADD VALUE 'coach';");
        }
    }
}
