// "1re", "2e": the client's place on a waiting list.
export function ordinal(position: number): string {
  return position === 1 ? '1re' : `${position}e`;
}
