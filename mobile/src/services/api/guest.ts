import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Crypto from 'expo-crypto';

let guestKey: Promise<string> | undefined;
/** One identity across visits, restarts and shared-table sessions. */
export function getGuestKey(): Promise<string> {
  return guestKey ??= (async () => {
    const saved = await AsyncStorage.getItem('edu_qr_guest_key').catch(() => null);
    if (saved) return saved;
    const key = Crypto.randomUUID();
    await AsyncStorage.setItem('edu_qr_guest_key', key).catch(() => undefined);
    return key;
  })();
}

const POSITION_TTL_MS = 2 * 60_000;
let lastPosition: { at: number; coords: { lat: number; lng: number } } | null = null;

/**
 * Координаты гостя для гео-проверки. Отказ/недоступность → null (мягкий пропуск).
 * Свежие координаты переиспользуются, чтобы «+» на карточке не ждал GPS каждый раз.
 */
export async function getGuestPosition(): Promise<{ lat: number; lng: number } | null> {
  if (lastPosition && Date.now() - lastPosition.at < POSITION_TTL_MS) return lastPosition.coords;
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return null;
    const cached = await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 100 });
    const position = cached ?? await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 10_000)),
    ]);
    if (!position) return null;
    lastPosition = { at: Date.now(), coords: { lat: position.coords.latitude, lng: position.coords.longitude } };
    return lastPosition.coords;
  } catch {
    return null;
  }
}
