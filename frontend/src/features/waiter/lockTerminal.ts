import { api } from '@/lib/api';
import { disconnectSocket } from '@/lib/socket';
import { useAuth } from '@/store/auth';
import { useTerminalLock } from '@/store/terminalLock';

export interface PinStaff { id: string; name: string; positionName: string | null }

/**
 * Locks the register: the employee leaves it and the PIN screen takes its place. The lock button always locks, even
 * when no cashier has a PIN yet: the PIN screen then says so and offers the phone and the password. The auto-lock
 * (always = false) leaves the register open in that case and answers false.
 */
export async function lockTerminal(always = false) {
  const { data } = await api.post<{ deviceToken: string; staff: PinStaff[] }>('/auth/terminal/lock');
  if (!always && !data.staff.length) return false;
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
