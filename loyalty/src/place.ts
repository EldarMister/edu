import { useSyncExternalStore } from 'react';

let chosen: string | null = null;
const watching = new Set<() => void>();

/** Which restaurant the sums and the history are of; null — of all. Shared by the screens, forgotten when the app is closed. */
export function choosePlace(id: string | null) {
  chosen = id;
  watching.forEach((changed) => changed());
}

const watch = (changed: () => void) => {
  watching.add(changed);
  return () => { watching.delete(changed); };
};
const read = () => chosen;

export const usePlaceId = () => useSyncExternalStore(watch, read, read);
