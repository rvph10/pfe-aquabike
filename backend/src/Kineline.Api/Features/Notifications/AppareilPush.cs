namespace Kineline.Api.Features.Notifications;

// A phone that accepted notifications, known by its Expo push token. One account can have several phones.
public class AppareilPush
{
    public long Id { get; set; }
    public Guid UtilisateurId { get; set; }
    public string Jeton { get; set; } = "";
    public DateTimeOffset EnregistreLe { get; set; }
}
