import { api } from '@/lib/api';
import { disconnectSocket } from '@/services/socket';
import { unregisterPushDevice } from '@/services/push';
import { useAuth } from '@/store/auth';
import { useTerminalLock, type PinStaff } from '@/store/terminalLock';

/**
 * PWA lockTerminal: the employee leaves the till and the PIN screen takes its place. The lock button always locks, even
 * when nobody has a PIN yet: the PIN screen then says so and offers the phone and the password. The auto-lock
 * (always = false) leaves the till open in that case and answers false.
 */
export async function lockTerminal(always = true) {
  const { data } = await api.post<{ deviceToken: string; staff: PinStaff[] }>('/auth/terminal/lock');
  if (!always && !data.staff.length) return false;
  useTerminalLock.getState().setDevice(data.deviceToken);
  signOut();
  return true;
}

/** PWA leaveTerminal: the plain exit, the next entry is by phone and password; the till picked here stays. */
export function leaveTerminal() {
  useTerminalLock.getState().clearDevice();
  signOut();
}

function signOut() {
  void unregisterPushDevice();
  disconnectSocket();
  useAuth.getState().logout();
}
