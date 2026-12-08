const KEY = 'kineline.cancelledSeen';

// The cancelled sessions the client has already looked at, so that their badge does not come back.
export async function loadSeen(): Promise<number[]> {
  return JSON.parse(localStorage.getItem(KEY) ?? '[]') as number[];
}

export async function saveSeen(ids: number[]): Promise<void> {
  localStorage.setItem(KEY, JSON.stringify(ids));
}
