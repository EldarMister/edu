import { api } from '@/lib/api';
import { disconnectSocket } from '@/lib/socket';
import { useAuth } from '@/store/auth';
import { useTerminalLock } from '@/store/terminalLock';

export interface PinStaff { id: string; name: string; positionName: string | null }

/**
 * Locks the register: the employee leaves it and the PIN screen takes its place. Answers false when nobody in the
 * cafe has a PIN yet, so there would be no one to let back in: the caller then offers the plain exit.
 */
export async function lockTerminal() {
  const { data } = await api.post<{ deviceToken: string; staff: PinStaff[] }>('/auth/terminal/lock');
  if (!data.staff.length) return false;
  useTerminalLock.getState().setDevice(data.deviceToken);
  disconnectSocket();
  useAuth.getState().logout();
  return true;
}

/** The plain exit: the next entry is by phone and password. */
export function leaveTerminal() {
  useTerminalLock.getState().clearDevice();
  disconnectSocket();
  useAuth.getState().logout();
}
