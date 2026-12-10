// Calendar days are exchanged as AAAA-MM-JJ with the API.
// Instants come from the API in UTC and are shown in the centre's time, Belgian style: "lun. 7 déc., 18h30".

// "1994-03-12" -> "12 mars 1994"
export function toLongDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('fr-BE', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const zone = 'Europe/Brussels';

const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
const time = new Intl.DateTimeFormat('fr-BE', { timeZone: zone, hour: '2-digit', minute: '2-digit' });

// A calendar day as "YYYY-MM-DD", the format of the API's DateOnly values.
export type Day = string;

export function dayOf(instant: string | Date): Day {
  return isoDay.format(new Date(instant));
}

export function today(): Day {
  return dayOf(new Date());
}

export function addDays(day: Day, days: number): Day {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// The centre only takes adults: the latest birth date accepted.
export function adultBirthLimit(): Day {
  const now = today();
  return `${Number(now.slice(0, 4)) - 18}${now.slice(4)}`;
}

export const MAX_EXTENSION_WEEKS = 52;

// The end of a card given more weeks, same rule as the server: a card already over is extended from today.
export function extendedEnd(dateFin: Day, weeks: number): Day {
  const from = dateFin >= today() ? dateFin : addDays(today(), -1);
  return addDays(from, 7 * weeks);
}

// "18h30", "9h45".
export function formatTime(instant: string): string {
  return time.format(new Date(instant)).replace(':', 'h').replace(/^0/, '');
}

function formatDayWith(day: Day, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('fr-BE', { timeZone: 'UTC', ...options }).format(new Date(`${day}T00:00:00Z`));
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// "Lun".
export function formatWeekday(day: Day): string {
  return capitalize(formatDayWith(day, { weekday: 'short' }).replace('.', ''));
}

export function formatDayNumber(day: Day): string {
  return formatDayWith(day, { day: 'numeric' });
}

// "Janv.", where a strip of days enters a new month.
export function formatMonth(day: Day): string {
  return capitalize(formatDayWith(day, { month: 'short' }));
}

// "Mercredi 9 décembre".
export function formatLongDay(day: Day): string {
  return capitalize(formatDayWith(day, { weekday: 'long', day: 'numeric', month: 'long' }));
}

// "27 nov. 2026".
export function formatShortDate(day: Day): string {
  return formatDayWith(day, { day: 'numeric', month: 'short', year: 'numeric' });
}

// "27 nov.", on the axis of a chart.
export function formatDayMonth(day: Day): string {
  return formatDayWith(day, { day: 'numeric', month: 'short' });
}

// "mer. 9 déc. à 12h00".
export function formatDeadline(instant: string): string {
  return `${formatDayWith(dayOf(instant), { weekday: 'short', day: 'numeric', month: 'short' })} à ${formatTime(instant)}`;
}

// "Du 2 au 8 décembre", or "Du 28 décembre au 3 janvier" across two months.
export function formatRange(from: Day, to: Day): string {
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const start = formatDayWith(from, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'long' });
  return `Du ${start} au ${formatDayWith(to, { day: 'numeric', month: 'long' })}`;
}

export function isNow(period: { debut: string; fin: string }): boolean {
  const now = Date.now();
  return new Date(period.debut).getTime() <= now && now < new Date(period.fin).getTime();
}

// "Sam. 12 déc."
export function formatShortDay(day: Day): string {
  return capitalize(formatDayWith(day, { weekday: 'short', day: 'numeric', month: 'short' }));
}

// Whole days from `from` to `to`.
export function daysBetween(from: Day, to: Day): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function ageOn(birth: Day, day: Day): number {
  const years = Number(day.slice(0, 4)) - Number(birth.slice(0, 4));
  return day.slice(5) < birth.slice(5) ? years - 1 : years;
}
