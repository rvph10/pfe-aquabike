// "120 €" for a round amount, "12,50 €" otherwise. Rounded to the cent first: sums of prices can carry float noise.
export function formatPrice(euros: number): string {
  const cents = Math.round(euros * 100);
  return `${(cents / 100).toLocaleString('fr-BE', { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })} €`;
}
