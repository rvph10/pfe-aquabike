using System.Text.RegularExpressions;

namespace Kineline.Api.Common;

// Every phone number is stored as "+32 470123456", the format of the phone field, so text messages can reach it.
// The country codes are those the phone field offers; a number typed without one is Belgian.
public static partial class PhoneNumbers
{
    private static readonly string[] CountryCodes = ["352", "351", "32", "33", "31", "49", "44", "41", "34", "39"];

    // True with null for an empty number; false when the text cannot be a phone number.
    public static bool TryNormalize(string? text, out string? normalized)
    {
        normalized = null;
        if (string.IsNullOrWhiteSpace(text))
        {
            return true;
        }

        var compact = Separators().Replace(text, "");
        if (compact.StartsWith("00"))
        {
            compact = "+" + compact[2..];
        }
        if (!Digits().IsMatch(compact))
        {
            return false;
        }

        string country;
        string national;
        if (compact.StartsWith('+'))
        {
            var digits = compact[1..];
            var known = CountryCodes.FirstOrDefault(digits.StartsWith);
            if (known is null)
            {
                // Another country: kept whole, without the space that needs its code's length.
                normalized = digits.Length is >= 8 and <= 15 ? compact : null;
                return normalized is not null;
            }
            country = known;
            national = digits[known.Length..];
        }
        else
        {
            country = "32";
            national = compact;
        }

        // "+32 0470…" and "0470…" both drop the 0 that is only dialled inside the country.
        if (national.StartsWith('0'))
        {
            national = national[1..];
        }
        // A Belgian number has 8 or 9 digits: a longer one is often its own code typed twice ("+32 32470…").
        var valid = country == "32" ? national.Length is 8 or 9 : national.Length is >= 6 and <= 12;
        if (!valid)
        {
            return false;
        }
        normalized = $"+{country} {national}";
        return true;
    }

    public static IResult Invalid() =>
        ApiProblem.Create(StatusCodes.Status400BadRequest, ErrorCodes.ValidationFailed,
            "Ce numéro de téléphone ne semble pas correct. Exemple : 0470 12 34 56.");

    [GeneratedRegex(@"[\s./()-]")]
    private static partial Regex Separators();

    [GeneratedRegex(@"^\+?\d+$")]
    private static partial Regex Digits();
}
