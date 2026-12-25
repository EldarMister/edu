import { AsyncLocalStorage } from 'node:async_hooks';

/** The price of a portion on the guest's paper, and the choices in the words of the menu of that moment. */
export interface SoldDish {
  unit: number;
  final: number;
  options: { optionId: string; quantity: number; name: string; price: number }[];
  exclusionNames: string[];
}

/**
 * Something the till did while it had no internet and tells about later. The work itself is done by the usual services:
 * this only says when it happened and what the till has already done about it on paper and in money.
 */
export interface OfflineWork {
  /** When it was done at the till. */
  at: Date;
  /** Nothing is left to cook or to answer: the kitchen is not called. */
  quiet: boolean;
  /** The money of the check has been taken already: its sum stays as the till counted it. */
  paid: boolean;
  /** The number that stands on the paper the guest and the cook have. */
  number?: string;
  roundOrderTotal?: boolean;
  /** What the dishes were sold as: by the id the till gave to the line. */
  sold: ReadonlyMap<string, SoldDish>;
  /** The cook has a ticket about these dishes, printed by the till itself. */
  told: ReadonlySet<string>;
  /** Dishes sold at a price the menu no longer has. */
  repriced: { name: string; menu: number; sold: number }[];
}

const storage = new AsyncLocalStorage<OfflineWork>();

export function runOffline<T>(work: OfflineWork, action: () => Promise<T>): Promise<T> {
  return storage.run(work, action);
}

export function offlineWork(): OfflineWork | undefined {
  return storage.getStore();
}

/** Now, or the moment the till did it without the internet. */
export function workTime(): Date {
  return storage.getStore()?.at ?? new Date();
}
