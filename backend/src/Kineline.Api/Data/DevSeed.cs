using Kineline.Api.Common;
using Kineline.Api.Features.Achats;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Data;

// Development only, on an empty database: the centre's activities, weekly slots and prices
// (docs/sql/seed.sql), a demo client with passes paid at the front desk, a front desk account and an admin account.
public static class DevSeed
{
    public const string DemoEmail = "client@kineline.test";
    public const string FrontDeskEmail = "accueil@kineline.test";
    public const string AdminEmail = "admin@kineline.test";

    public static async Task RunAsync(IServiceProvider services, CancellationToken ct = default)
    {
        var db = services.GetRequiredService<AppDbContext>();
        await AddEmployeeAsync(services, FrontDeskEmail, "Accueil", "Lucas", RoleEmploye.Accueil);
        await AddEmployeeAsync(services, AdminEmail, "Admin", "Sophie", RoleEmploye.Admin);
        if (await db.Activites.AnyAsync(ct))
        {
            return;
        }

        var aquabike = new Activite { Nom = "Aquabike", Description = "Vélo dans le bassin, cours collectif de 45 minutes", Capacite = 16 };
        var aquagym = new Activite { Nom = "Aquagym senior", Description = "Gym aquatique douce pour les 60 ans et plus", Capacite = 16 };
        var aquapower = new Activite { Nom = "Aquapower", Description = "Cours aquatique intensif", Capacite = 16 };
        db.Activites.AddRange(aquabike, aquagym, aquapower);

        // Evening classes: cancel before noon the same day. Morning and lunch classes: before 20:00 the day before.
        Creneau Slot(Activite activite, short day, string time)
        {
            var start = TimeOnly.Parse(time);
            var evening = start.Hour >= 17;
            return new Creneau
            {
                Activite = activite,
                JourSemaine = day,
                HeureDebut = start,
                JoursAvantLimite = (short)(evening ? 0 : 1),
                HeureLimite = evening ? new TimeOnly(12, 0) : new TimeOnly(20, 0),
            };
        }
        db.Creneaux.AddRange(
            Slot(aquabike, 1, "18:30"), Slot(aquabike, 1, "19:30"), Slot(aquabike, 1, "20:15"),
            Slot(aquabike, 3, "17:45"), Slot(aquabike, 3, "18:30"), Slot(aquabike, 3, "19:30"), Slot(aquabike, 3, "20:15"),
            Slot(aquabike, 5, "12:30"),
            Slot(aquabike, 6, "09:00"), Slot(aquabike, 6, "09:45"), Slot(aquabike, 6, "10:30"),
            Slot(aquagym, 1, "13:00"), Slot(aquagym, 1, "13:45"),
            Slot(aquagym, 2, "09:45"), Slot(aquagym, 2, "10:30"),
            Slot(aquagym, 4, "10:00"), Slot(aquagym, 4, "10:45"),
            Slot(aquapower, 2, "18:30"), Slot(aquapower, 2, "19:15"),
            Slot(aquapower, 4, "18:30"), Slot(aquapower, 4, "19:15"));

        var since = new DateOnly(2026, 1, 1);
        Formule Pass(Activite activite, string nom, short? seances, short semaines, decimal prix) => new()
        {
            Activite = activite,
            Nom = nom,
            NbSeances = seances,
            ValiditeSemaines = semaines,
            Prix = prix,
            ValableDes = since,
        };
        var aquabike10 = Pass(aquabike, "10 séances – 5 semaines", 10, 5, 105);
        var aquapower10 = Pass(aquapower, "10 séances – 12 semaines", 10, 12, 115);
        db.Formules.AddRange(
            Pass(aquabike, "Séance à l'unité", 1, 4, 16), aquabike10, Pass(aquabike, "10 séances – 12 semaines", 10, 12, 135),
            Pass(aquabike, "20 séances – 4 mois", 20, 17, 250), Pass(aquabike, "40 séances – 1 an", 40, 52, 400),
            Pass(aquagym, "Séance à l'unité", 1, 4, 12), Pass(aquagym, "10 séances – 12 semaines", 10, 12, 100),
            Pass(aquagym, "20 séances – 4 mois", 20, 17, 190), Pass(aquagym, "40 séances – 12 mois", 40, 52, 350),
            Pass(aquapower, "Séance à l'unité", 1, 4, 14), Pass(aquapower, "10 séances – 5 semaines", 10, 5, 100),
            aquapower10, Pass(aquapower, "20 séances – 4 mois", 20, 17, 210), Pass(aquapower, "40 séances – 1 an", 40, 52, 380));

        db.Fermetures.Add(new Fermeture { DateDebut = new DateOnly(2026, 12, 24), DateFin = new DateOnly(2027, 1, 1), Motif = "Vacances de Noël" });
        await db.SaveChangesAsync(ct);

        // Sign in with this address (code in Mailpit): passes for aquabike and aquapower, none for aquagym.
        var time = services.GetRequiredService<TimeProvider>();
        var users = services.GetRequiredService<UserManager<Utilisateur>>();
        var today = Brussels.Today(time);
        var client = new Utilisateur
        {
            UserName = DemoEmail,
            Email = DemoEmail,
            EmailConfirmed = true,
            Nom = "Dubois",
            Prenom = "Marie",
            CreeLe = time.GetUtcNow(),
            Client = new Client { DateNaissance = new DateOnly(1968, 3, 14), Adresse = "Rue de la Station 12, 1480 Tubize", DateInscription = today },
        };
        await users.CreateAsync(client);

        Abonnement Active(Formule formule) => new()
        {
            ClientId = client.Id,
            Formule = formule,
            AcheteLe = time.GetUtcNow(),
            DateDebut = today.AddDays(-7),
            DateFin = today.AddDays(-7 + 7 * formule.ValiditeSemaines),
            NbSeances = formule.NbSeances,
            PrixPaye = formule.Prix,
            Statut = StatutAbonnement.Actif,
        };
        var frontDesk = (await users.FindByEmailAsync(FrontDeskEmail))!;
        Paiement PaidAtDesk(Abonnement abonnement, MoyenPaiement moyen) => new()
        {
            Abonnement = abonnement,
            Montant = abonnement.PrixPaye,
            Moyen = moyen,
            Statut = StatutPaiement.Valide,
            EncaissePar = frontDesk.Id,
            PayeLe = abonnement.AcheteLe,
        };
        db.Paiements.AddRange(
            PaidAtDesk(Active(aquabike10), MoyenPaiement.Especes),
            PaidAtDesk(Active(aquapower10), MoyenPaiement.QrCode));
        await db.SaveChangesAsync(ct);
    }

    // Checked on its own so databases seeded before this account existed get it too.
    private static async Task AddEmployeeAsync(IServiceProvider services, string email, string nom, string prenom, RoleEmploye role)
    {
        var users = services.GetRequiredService<UserManager<Utilisateur>>();
        if (await users.FindByEmailAsync(email) is not null)
        {
            return;
        }

        var time = services.GetRequiredService<TimeProvider>();
        await users.CreateAsync(new Utilisateur
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Nom = nom,
            Prenom = prenom,
            CreeLe = time.GetUtcNow(),
            Employe = new Employe { Role = role },
        });
    }
}
