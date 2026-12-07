using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Kineline.Api.Common;
using Kineline.Api.Data;
using Kineline.Api.Features.Auth;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Features.Notifications;

public record NotificationPreferences(bool Email, bool Push);

public record PushTokenRequest(
    [Required, MaxLength(NotificationEndpoints.JetonMaxLength), RegularExpression(@"^Expo(nent)?PushToken\[[^\]]+\]$")]
    string Jeton);

// The client chooses how they are told about a cancelled session or a freed place: email, push, or both.
public static class NotificationEndpoints
{
    public const int JetonMaxLength = 200;

    public static void MapNotificationEndpoints(this IEndpointRouteBuilder app)
    {
        var me = app.MapGroup("/me");
        me.MapGet("/notifications", GetPreferences).RequireAuthorization(Policies.Client);
        me.MapPut("/notifications", UpdatePreferences).RequireAuthorization(Policies.Client);
        // Any signed-in account: a new client registers their phone before completing their profile.
        me.MapPost("/push-tokens", RegisterPushToken).RequireAuthorization();
    }

    private static async Task<IResult> GetPreferences(
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        CancellationToken ct)
    {
        var id = Guid.Parse(users.GetUserId(principal)!);
        var client = await db.Clients.FirstAsync(c => c.UtilisateurId == id, ct);
        return TypedResults.Ok(new NotificationPreferences(client.NotificationEmail, client.NotificationPush));
    }

    private static async Task<IResult> UpdatePreferences(
        NotificationPreferences request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        CancellationToken ct)
    {
        if (!request.Email && !request.Push)
        {
            return ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
                "Choisissez au moins un moyen d'être prévenu.");
        }

        var id = Guid.Parse(users.GetUserId(principal)!);
        var client = await db.Clients.FirstAsync(c => c.UtilisateurId == id, ct);
        client.NotificationEmail = request.Email;
        client.NotificationPush = request.Push;
        await db.SaveChangesAsync(ct);
        return TypedResults.NoContent();
    }

    private static async Task<IResult> RegisterPushToken(
        PushTokenRequest request,
        ClaimsPrincipal principal,
        UserManager<Utilisateur> users,
        AppDbContext db,
        TimeProvider time,
        CancellationToken ct)
    {
        var id = Guid.Parse(users.GetUserId(principal)!);
        var appareil = await db.AppareilsPush.FirstOrDefaultAsync(a => a.Jeton == request.Jeton, ct);
        if (appareil is null)
        {
            appareil = new AppareilPush { Jeton = request.Jeton };
            db.AppareilsPush.Add(appareil);
        }
        appareil.UtilisateurId = id;
        appareil.EnregistreLe = time.GetUtcNow();
        await db.SaveChangesAsync(ct);
        return TypedResults.NoContent();
    }
}
