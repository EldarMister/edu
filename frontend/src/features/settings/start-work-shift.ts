import axios from 'axios';
import { api, UserFacingError } from '@/lib/api';

/** The server's answer when the cafe checks where shifts start and the request came without the device's location. */
const LOCATION_REQUIRED = 'WORK_SHIFT_LOCATION_REQUIRED';

function deviceLocation(): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new UserFacingError('Смену можно начать только в заведении, а это устройство не определяет местоположение.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      (failure) => reject(new UserFacingError(failure.code === failure.PERMISSION_DENIED
        ? 'Смену можно начать только в заведении. Разрешите браузеру доступ к местоположению и попробуйте снова.'
        : 'Не удалось определить местоположение. Проверьте, что геолокация включена, и попробуйте снова.')),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  });
}

/**
 * Starts the employee's own work shift. The location is asked for only when the server says the cafe checks it,
 * so cafes without the check never see the browser's prompt; the server decides either way.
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
