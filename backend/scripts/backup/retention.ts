/** So many newest copies stay whatever their age: after a long outage the old ones are all there is. */
export const KEEP_AT_LEAST = 7;

export type StoredCopy = { id: string; name: string; createdAt: string };

/** The copies whose time is over. */
export function expiredCopies(copies: StoredCopy[], retentionDays: number, now = new Date()): StoredCopy[] {
  const cutoff = now.getTime() - retentionDays * 24 * 60 * 60 * 1000;
  return [...copies]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(KEEP_AT_LEAST)
    .filter((copy) => Date.parse(copy.createdAt) < cutoff);
}
