import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Minutes without a touch after which the register locks itself; 0 turns it off. */
export const AUTO_LOCK_MINUTES = [0, 1, 3, 5, 10, 30] as const;

/** The till («Персонал → Кассы») this device was set to in «Функции»: its payments and cash shift belong to it. */
export interface TerminalRegister { id: string; number: number; name: string }

interface TerminalLockState {
  /** The token of a register that was locked: with it the login page shows the PIN screen of its cafe. */
  deviceToken: string | null;
  /** Who opened the register with a PIN. Cashiers who take turns each keep a cash shift of their own. */
  pinUserId: string | null;
  /** Belongs to the device: stays through locks, exits and other employees until another till is picked. */
  register: TerminalRegister | null;
  autoLockMinutes: number;
  /** The register is black unless this device was switched to the light theme. */
  lightTheme: boolean;
  setDevice: (deviceToken: string) => void;
  /** A full exit: the device goes back to the phone and the password. */
  clearDevice: () => void;
  setPinUser: (pinUserId: string | null) => void;
  setRegister: (register: TerminalRegister | null) => void;
  setAutoLock: (minutes: number) => void;
  setLightTheme: (lightTheme: boolean) => void;
}

/** The lock of the register belongs to the device, not to an employee, so it outlives a session. */
export const useTerminalLock = create<TerminalLockState>()(
  persist(
    (set) => ({
      deviceToken: null,
      pinUserId: null,
      register: null,
      autoLockMinutes: 0,
      lightTheme: false,
      setDevice: (deviceToken) => set({ deviceToken }),
      clearDevice: () => set({ deviceToken: null, pinUserId: null }),
      setPinUser: (pinUserId) => set({ pinUserId }),
      setRegister: (register) => set({ register }),
      setAutoLock: (autoLockMinutes) => set({ autoLockMinutes }),
      setLightTheme: (lightTheme) => set({ lightTheme }),
    }),
    { name: 'edu-pos-terminal-lock' },
  ),
);
