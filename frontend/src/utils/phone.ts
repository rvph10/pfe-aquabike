// The centre's clients live in Belgium or just across a border: the list stays short.
export const COUNTRIES = [
  { code: 'BE', name: 'Belgique', dial: '+32' },
  { code: 'FR', name: 'France', dial: '+33' },
  { code: 'NL', name: 'Pays-Bas', dial: '+31' },
  { code: 'LU', name: 'Luxembourg', dial: '+352' },
  { code: 'DE', name: 'Allemagne', dial: '+49' },
  { code: 'GB', name: 'Royaume-Uni', dial: '+44' },
  { code: 'CH', name: 'Suisse', dial: '+41' },
  { code: 'ES', name: 'Espagne', dial: '+34' },
  { code: 'IT', name: 'Italie', dial: '+39' },
  { code: 'PT', name: 'Portugal', dial: '+351' },
];

export type Country = (typeof COUNTRIES)[number];

// A stored number is "+32 470123456"; an older one typed by hand ("0470 12 34 56") is read as Belgian.
export function split(value: string): { country: Country; national: string } {
  const compact = value.replace(/[\s./-]/g, '');
  const country = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find((c) => compact.startsWith(c.dial));
  if (country !== undefined) return { country, national: compact.slice(country.dial.length) };
  return { country: COUNTRIES[0], national: compact.replace(/^0/, '') };
}

// The number with its country code, "" while empty. The leading 0 of a national number is dropped, as in "+32 470…".
export function join(country: Country, national: string): string {
  const digits = national.replace(/\D/g, '').replace(/^0/, '');
  return digits === '' ? '' : `${country.dial} ${digits}`;
}

// What is typed in the number box: a number pasted with its code ("+33 6…", "0033 6…") switches the country.
export function typed(country: Country, text: string): { country: Country; national: string } {
  const international = text.trim().replace(/^00/, '+');
  return international.startsWith('+') ? split(international) : { country, national: text };
}
