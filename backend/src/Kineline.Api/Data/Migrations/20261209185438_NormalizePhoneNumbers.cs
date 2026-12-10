using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kineline.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class NormalizePhoneNumbers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Same reading as PhoneNumbers.TryNormalize; a number it cannot read stays as it was typed.
            migrationBuilder.Sql("""
                WITH typed AS (
                    SELECT id, regexp_replace(regexp_replace(telephone, '[\s./()-]', '', 'g'), '^00', '+') AS compact
                    FROM utilisateur
                    WHERE telephone IS NOT NULL
                ), split AS (
                    SELECT id, compact,
                        CASE WHEN compact ~ '^\+(352|351|32|33|31|49|44|41|34|39)\d+$'
                            THEN substring(compact FROM '^\+(352|351|32|33|31|49|44|41|34|39)')
                            WHEN compact ~ '^\d+$' THEN '32' END AS country,
                        regexp_replace(regexp_replace(compact, '^\+(352|351|32|33|31|49|44|41|34|39)', ''), '^0', '') AS national
                    FROM typed
                )
                UPDATE utilisateur u
                SET telephone = CASE
                    WHEN s.compact = '' THEN NULL
                    WHEN s.country IS NULL THEN s.compact
                    ELSE '+' || s.country || ' ' || s.national END
                FROM split s
                WHERE u.id = s.id AND (
                    s.compact = ''
                    OR (s.country IS NULL AND s.compact ~ '^\+\d{8,15}$')
                    OR (s.country = '32' AND length(s.national) BETWEEN 8 AND 9)
                    OR (s.country <> '32' AND length(s.national) BETWEEN 6 AND 12))
                """);
        }

        // The numbers as first typed are not kept: there is nothing to go back to.
        protected override void Down(MigrationBuilder migrationBuilder)
        {
        }
    }
}
