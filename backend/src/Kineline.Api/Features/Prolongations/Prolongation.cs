using Kineline.Api.Data;

namespace Kineline.Api.Features.Prolongations;

// Weeks an admin added to a started card outside an illness suspension: a goodwill gesture, a pool closed for a
// breakdown, a mistake to correct.
public class Prolongation
{
    public long Id { get; set; }
    public long AbonnementId { get; set; }
    public Abonnement Abonnement { get; set; } = null!;
    public int Semaines { get; set; }
    public string Motif { get; set; } = "";
    public Guid AccordeePar { get; set; }
    public DateTimeOffset AccordeeLe { get; set; }
}
