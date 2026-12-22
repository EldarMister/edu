import React from 'react';
import { AppState, Keyboard } from 'react-native';
import { useTerminalLock } from '@/store/terminalLock';
import { lockTerminal } from '../lockTerminal';

/**
 * The till locks itself after the chosen time without a touch (PWA WaiterApp). Silent: with nobody to let back in it
 * stays open. Spread the answer on the view around the whole till.
 */
export function useAutoLock(enabled: boolean) {
  const minutes = useTerminalLock((state) => state.autoLockMinutes);
  const arm = React.useRef<() => void>(() => undefined);
  React.useEffect(() => {
    if (!enabled || !minutes) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let deadline = 0;
    const lock = () => { lockTerminal(false).catch(() => undefined); };
    arm.current = () => {
      if (timer) clearTimeout(timer);
      deadline = Date.now() + minutes * 60_000;
      timer = setTimeout(lock, minutes * 60_000);
    };
    arm.current();
    // Timers stand still while the tablet sleeps: the time that went by counts on the way back.
    const state = AppState.addEventListener('change', (next) => { if (next === 'active' && Date.now() >= deadline) lock(); });
    const keyboard = (['keyboardDidShow', 'keyboardDidHide'] as const).map((name) => Keyboard.addListener(name, () => arm.current()));
    return () => {
      if (timer) clearTimeout(timer);
      arm.current = () => undefined;
      state.remove();
      keyboard.forEach((listener) => listener.remove());
    };
  }, [enabled, minutes]);
  return React.useMemo(() => enabled ? { onStartShouldSetResponderCapture: () => { arm.current(); return false; } } : {}, [enabled]);
}
