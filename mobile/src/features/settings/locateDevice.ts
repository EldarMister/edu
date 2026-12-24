import * as Location from 'expo-location';

/** Where this device is, as the PWA's getCurrentPosition: null — no location service here; throws without the permission or after 10 s. */
export async function locateDevice(): Promise<{ latitude: number; longitude: number } | null> {
  if (!await Location.hasServicesEnabledAsync().catch(() => false)) return null;
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error('location-permission');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const position = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('location-timeout')), 10_000); }),
  ]).finally(() => clearTimeout(timer));
  return position.coords;
}
