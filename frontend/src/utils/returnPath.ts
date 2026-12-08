// `retour` of the sign-in: the page that asked for it, such as the link of a waiting list email.
// Only a page of this site: `//host` would lead to another one.
export function returnPath(retour: string | undefined): string | undefined {
  return retour?.startsWith('/') && !retour.startsWith('//') ? retour : undefined;
}
