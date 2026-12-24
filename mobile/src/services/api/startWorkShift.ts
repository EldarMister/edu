import axios from 'axios';
import * as Location from 'expo-location';
import { api, UserFacingError } from '@/lib/api';

/** The server's answer when the cafe checks where shifts start and the request came without the device's location. */
const LOCATION_REQUIRED = 'WORK_SHIFT_LOCATION_REQUIRED';
const LOCATION_TIMEOUT_MS = 15_000;
const LOCATION_MAX_AGE_MS = 30_000;

const UNAVAILABLE = 'Смену можно начать только в заведении, а это устройство не определяет местоположение.';
const DENIED = 'Смену можно начать только в заведении. Разрешите приложению доступ к местоположению и попробуйте снова.';
const FAILED = 'Не удалось определить местоположение. Проверьте, что геолокация включена, и попробуйте снова.';

async function deviceLocation(): Promise<{ latitude: number; longitude: number }> {
  let permission: Awaited<ReturnType<typeof Location.requestForegroundPermissionsAsync>>;
  try {
    permission = await Location.requestForegroundPermissionsAsync();
  } catch {
    throw new UserFacingError(UNAVAILABLE);
  }
  if (!permission.granted) throw new UserFacingError(DENIED);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const recent = await Location.getLastKnownPositionAsync({ maxAge: LOCATION_MAX_AGE_MS, requiredAccuracy: 100 }).catch(() => null);
    const { coords } = recent ?? await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('location-timeout')), LOCATION_TIMEOUT_MS); }),
    ]);
    return { latitude: coords.latitude, longitude: coords.longitude };
  } catch {
    throw new UserFacingError(FAILED);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Starts the employee's own work shift (PWA start-work-shift). The location is asked for only when the server says the
 * cafe checks it, so cafes without the check never see the permission prompt; the server decides either way.
 */
export async function startWorkShift<T>(url: string): Promise<T | null> {
  try {
    return (await api.post<T | null>(url)).data || null;
  } catch (failure) {
    const code = axios.isAxiosError(failure) ? (failure.response?.data as { code?: unknown } | undefined)?.code : undefined;
    if (code !== LOCATION_REQUIRED) throw failure;
  }
  return (await api.post<T | null>(url, await deviceLocation())).data || null;
}
