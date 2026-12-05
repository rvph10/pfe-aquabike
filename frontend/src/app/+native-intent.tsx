// Stripe's payment sheet handles the link back from the bank's or Klarna's page itself (returnURL in
// StripeForm): no screen to open.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return path.includes('stripe-redirect') ? null : path;
}
