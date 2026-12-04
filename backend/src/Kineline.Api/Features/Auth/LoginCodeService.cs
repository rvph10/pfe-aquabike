using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Kineline.Api.Data;
using Kineline.Api.Infrastructure.Email;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kineline.Api.Features.Auth;

public enum CodeCheck
{
    Valid,
    Invalid,
    Expired,
}

public class LoginCodeService(AppDbContext db, TimeProvider time, EmailQueue emails, IOptions<AuthOptions> options)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(10);
    public const int MaxAttempts = 5;
    public const int MaxCodesPerWindow = 3;
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(10);

    public static string Normalize(string email) => email.Trim().ToLowerInvariant();

    /// <returns>false when too many codes were requested for this email.</returns>
    public async Task<bool> SendAsync(string email, CancellationToken ct)
    {
        var now = time.GetUtcNow();
        var since = now - Window;
        if (await db.CodesConnexion.CountAsync(c => c.Email == email && c.CreeLe > since, ct) >= MaxCodesPerWindow)
        {
            return false;
        }

        // Only the latest code can be used.
        await db.CodesConnexion
            .Where(c => c.Email == email && c.UtiliseLe == null && c.ExpireLe > now)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.ExpireLe, now), ct);

        var code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6", CultureInfo.InvariantCulture);
        db.CodesConnexion.Add(new CodeConnexion
        {
            Email = email,
            CodeHash = Hash(email, code),
            CreeLe = now,
            ExpireLe = now + Lifetime,
        });
        await db.SaveChangesAsync(ct);

        emails.Enqueue(LoginCodeEmail.Create(email, code));
        return true;
    }

    public async Task<CodeCheck> CheckAsync(string email, string code, CancellationToken ct)
    {
        var now = time.GetUtcNow();
        var current = await db.CodesConnexion
            .Where(c => c.Email == email && c.UtiliseLe == null)
            .OrderByDescending(c => c.CreeLe)
            .ThenByDescending(c => c.Id)
            .Select(c => new { c.Id, c.CodeHash })
            .FirstOrDefaultAsync(ct);
        if (current is null)
        {
            return CodeCheck.Expired;
        }

        // Each attempt is counted before comparing, so parallel guesses cannot exceed MaxAttempts.
        var attempt = await db.CodesConnexion
            .Where(c => c.Id == current.Id && c.UtiliseLe == null && c.ExpireLe > now && c.Essais < MaxAttempts)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.Essais, c => c.Essais + 1), ct);
        if (attempt == 0)
        {
            return CodeCheck.Expired;
        }

        if (!CryptographicOperations.FixedTimeEquals(current.CodeHash, Hash(email, code)))
        {
            return CodeCheck.Invalid;
        }

        var used = await db.CodesConnexion
            .Where(c => c.Id == current.Id && c.UtiliseLe == null)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.UtiliseLe, now), ct);
        return used == 1 ? CodeCheck.Valid : CodeCheck.Expired;
    }

    private byte[] Hash(string email, string code) =>
        HMACSHA256.HashData(Encoding.UTF8.GetBytes(options.Value.CodeKey), Encoding.UTF8.GetBytes($"{email}:{code}"));
}
