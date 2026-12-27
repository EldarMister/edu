import { onFix, latestFix, type GnssFix } from '../bridge';
import { runTask } from './task-manager';
export enum Accuracy { Lowest = 1, Low, Balanced, High, Highest, BestForNavigation }
export enum ActivityType { Other = 1, AutomotiveNavigation, Fitness, OtherNavigation, Airborne }
export enum PermissionStatus { GRANTED = 'granted', UNDETERMINED = 'undetermined', DENIED = 'denied' }
const permission = { status: 'granted', granted: true, canAskAgain: true, expires: 'never', android: { accuracy: 'fine' } };
const toLocation = (fix: GnssFix) => ({ timestamp: fix.timestamp, mocked: false, coords: { latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy,
  altitude: fix.altitude, altitudeAccuracy: 4, heading: fix.heading, speed: fix.speed, bearingAccuracyDegrees: fix.headingAccuracy } });
export const getForegroundPermissionsAsync = async () => permission;
export const requestForegroundPermissionsAsync = async () => permission;
export const getBackgroundPermissionsAsync = async () => permission;
export const requestBackgroundPermissionsAsync = async () => permission;
export const hasServicesEnabledAsync = async () => true;
export const enableNetworkProviderAsync = async () => undefined;
export const getLastKnownPositionAsync = async () => { const fix = latestFix(); return fix && toLocation(fix); };
export const getCurrentPositionAsync = () => new Promise(resolve => {
  const fix = latestFix();
  if (fix && Date.now() - fix.timestamp < 1500) resolve(toLocation(fix));
  else { const stop = onFix(next => { stop(); resolve(toLocation(next)); }); }
});
export async function watchPositionAsync(_options: unknown, listener: (location: ReturnType<typeof toLocation>) => void) {
  const fix = latestFix();
  if (fix) queueMicrotask(() => listener(toLocation(fix)));
  return { remove: onFix(next => listener(toLocation(next))) };
}
const updates = new Map<string, () => void>();
export async function startLocationUpdatesAsync(name: string, options: { timeInterval?: number } = {}) {
  updates.get(name)?.();
  let last = 0;
  updates.set(name, onFix(fix => {
    if (fix.timestamp - last < (options.timeInterval ?? 0) - 100) return;
    last = fix.timestamp; runTask(name, { locations: [toLocation(fix)] });
  }));
}
export async function stopLocationUpdatesAsync(name: string) { updates.get(name)?.(); updates.delete(name); }
export const hasStartedLocationUpdatesAsync = async (name: string) => updates.has(name);
