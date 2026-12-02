// Dates are typed as JJ/MM/AAAA in forms and exchanged as AAAA-MM-JJ with the API.

// "12/03/1994" -> "1994-03-12", or null when the date does not exist.
export function toIsoDate(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (match === null) return null;
  const [, day, month, year] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.getUTCDate() === Number(day) && date.getUTCMonth() === Number(month) - 1 ? `${year}-${month}-${day}` : null;
}

// "1994-03-12" -> "12 mars 1994"
export function toLongDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('fr-BE', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
