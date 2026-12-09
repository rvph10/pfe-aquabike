using System.Globalization;
using System.Net;
using Kineline.Api.Common;
using Kineline.Api.Infrastructure.Email;

namespace Kineline.Api.Features.Achats;

public record LigneRecu(string Activite, string Formule, decimal Prix);

// Sent once Stripe has confirmed the payment, or once the front desk has recorded a sale: the client's proof of purchase.
// `moyen` completes "Payée le …", such as "en ligne via Stripe".
public static class PaymentConfirmationEmail
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-BE");

    public static EmailMessage Create(string to, string nom, string adresse, long numero, DateTimeOffset payeLe, string moyen, IReadOnlyList<LigneRecu> lignes)
    {
        var date = TimeZoneInfo.ConvertTime(payeLe, Brussels.Zone).ToString("d MMMM yyyy 'à' HH'h'mm", French);
        var total = lignes.Sum(l => l.Prix);

        var textLines = string.Join("\n", lignes.Select(l => $"- {l.Activite} · {l.Formule} : {Euros(l.Prix)}"));
        var text = $"""
            Merci pour votre achat. Votre paiement est confirmé.

            Commande n° {numero}
            Payée le {date}, {moyen}
            Au nom de {nom}, {adresse}

            {textLines}
            Total payé : {Euros(total)}

            Vos cartes sont actives. Leur validité commence à votre première réservation.
            Kineline, Tubize
            """;

        var htmlLines = string.Concat(lignes.Select(l => $"""
            <tr>
              <td style="padding:8px 0;border-bottom:1px solid #C5D3D4"><strong style="color:#005057">{Html(l.Activite)}</strong><br>{Html(l.Formule)}</td>
              <td style="padding:8px 0;border-bottom:1px solid #C5D3D4;text-align:right;white-space:nowrap">{Euros(l.Prix)}</td>
            </tr>
            """));
        var html = $"""
            <div style="font-family:Arial,sans-serif;color:#1F3437;max-width:520px">
              <p style="font-size:22px;font-weight:700;color:#005057;margin:0 0 8px">Paiement confirmé</p>
              <p style="font-size:16px">Merci pour votre achat.</p>
              <p style="font-size:14px;color:#5C6A6C;line-height:1.55">
                Commande n° {numero}<br>
                Payée le {date}, {Html(moyen)}<br>
                Au nom de {Html(nom)}, {Html(adresse)}
              </p>
              <table style="width:100%;border-collapse:collapse;font-size:15px">
                {htmlLines}
                <tr>
                  <td style="padding:12px 0;font-weight:700">Total payé</td>
                  <td style="padding:12px 0;text-align:right;font-weight:700;color:#005057">{Euros(total)}</td>
                </tr>
              </table>
              <p style="font-size:14px;color:#5C6A6C">Vos cartes sont actives. Leur validité commence à votre première réservation.</p>
              <p style="font-size:14px;color:#5C6A6C">Kineline, Tubize</p>
            </div>
            """;
        return new EmailMessage(to, $"Kineline : paiement confirmé (commande n° {numero})", text, html);
    }

    private static string Euros(decimal amount) => amount.ToString("0.00", French) + " €";

    private static string Html(string value) => WebUtility.HtmlEncode(value);
}
