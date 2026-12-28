import { create } from 'zustand';
import { ActionCancelled, UserFacingError } from './api';
import { locationProblem, type LocationProblem } from './location-help';

export interface DeviceLocation { latitude: number; longitude: number }

interface LocationQuestion {
  /** What stands in the way; null — there is nothing to ask. */
  problem: LocationProblem | null;
  checking: boolean;
  /** The person has tried again from the window, and it still does not work. */
  triedAgain: boolean;
}

/** The window «Включите геолокацию» (components/LocationQuestion). */
export const useLocationQuestion = create<LocationQuestion>(() => ({ problem: null, checking: false, triedAgain: false }));

let waiting: { resolve: (location: DeviceLocation) => void; reject: (reason: Error) => void } | null = null;

const read = () => new Promise<DeviceLocation>((resolve, reject) => navigator.geolocation.getCurrentPosition(
  ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
  reject,
  { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
));

/** Safari before 16 cannot tell: null. */
export const locationPermission = async () => {
  try { return await navigator.permissions.query({ name: 'geolocation' }); } catch { return null; }
};

const problemOf = async (failure: unknown, before: LocationProblem | null) =>
  locationProblem((failure as GeolocationPositionError).code, (await locationPermission())?.state ?? null, before);

function finish() {
  const asked = waiting;
  waiting = null;
  useLocationQuestion.setState({ problem: null, checking: false, triedAgain: false });
  return asked;
}

/**
 * Where this device is. When the browser does not tell, the person is asked to switch the location on, and the answer
 * waits for that: it comes as soon as the location is there, or fails with `ActionCancelled` when the window is closed.
 */
export async function deviceLocation(): Promise<DeviceLocation> {
  if (!('geolocation' in navigator)) {
    throw new UserFacingError('Смену можно начать только в заведении, а это устройство не определяет местоположение.');
  }
  try {
    return await read();
  } catch (failure) {
    const problem = await problemOf(failure, null);
    closeLocationQuestion();
    return new Promise((resolve, reject) => {
      waiting = { resolve, reject };
      useLocationQuestion.setState({ problem });
    });
  }
}

export async function retryLocation() {
  const { problem, checking } = useLocationQuestion.getState();
  const asked = waiting;
  if (!asked || checking) return;
  useLocationQuestion.setState({ checking: true });
  try {
    const location = await read();
    if (waiting === asked) finish()?.resolve(location);
  } catch (failure) {
    const next = await problemOf(failure, problem);
    if (waiting === asked) useLocationQuestion.setState({ problem: next, checking: false, triedAgain: true });
  }
}

export function closeLocationQuestion() {
  finish()?.reject(new ActionCancelled());
}
