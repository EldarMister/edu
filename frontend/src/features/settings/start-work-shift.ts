import axios from 'axios';
import { api } from '@/lib/api';
import { deviceLocation } from '@/lib/device-location';

/** The server's answer when the cafe checks where shifts start and the request came without the device's location. */
const LOCATION_REQUIRED = 'WORK_SHIFT_LOCATION_REQUIRED';

/**
 * Starts the employee's own work shift. The location is asked for only when the server says the cafe checks it,
 * so cafes without the check never see the browser's prompt; the server decides either way.
 * Fails with `ActionCancelled` when the person would not switch the location on.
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
