import { Formule } from '../data/formules';

// "120 €" for a round amount, "12,50 €" otherwise. Rounded to the cent first: sums of prices can carry float noise.
export function formatPrice(euros: number): string {
  const cents = Math.round(euros * 100);
  return `${(cents / 100).toLocaleString('fr-BE', { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })} €`;
}

// The pass's name already says how many sessions and how long: this adds what it costs per session.
export function formatPassDetail(formule: Formule): string {
  if (formule.nbSeances === null) return 'Séances illimitées';
  if (formule.nbSeances === 1) return `Valable ${formule.validiteSemaines} ${formule.validiteSemaines === 1 ? 'semaine' : 'semaines'}`;
  return `Soit ${formatPrice(formule.prix / formule.nbSeances)} la séance`;
}

// Cents from an amount typed in euros ("12,50", "12.5", "1 200 €"), or null when it is not one.
export function centsOf(text: string): number | null {
  const plain = text.replace(/[\s€]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) return null;
  return Math.round(Number(plain) * 100);
}

// "12,50" or "120", as typed back in a money field.
export function formatAmount(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace('.', ',');
}
