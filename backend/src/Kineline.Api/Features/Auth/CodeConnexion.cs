namespace Kineline.Api.Features.Auth;

public class CodeConnexion
{
    public long Id { get; set; }
    public string Email { get; set; } = "";
    public byte[] CodeHash { get; set; } = [];
    public DateTimeOffset CreeLe { get; set; }
    public DateTimeOffset ExpireLe { get; set; }
    public int Essais { get; set; }
    public DateTimeOffset? UtiliseLe { get; set; }
}
