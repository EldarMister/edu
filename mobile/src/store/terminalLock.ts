import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';
import * as SecureStore from 'expo-secure-store';

/** Minutes without a touch after which the wide cash desk locks itself; 0 turns it off. */
export const AUTO_LOCK_MINUTES = [0, 1, 3, 5, 10, 30] as const;

/** The till («Персонал → Кассы») this device works at, picked in «Функции → Эта касса»: its payments and cash shift go there. */
export interface TerminalRegister { id: string; number: number; name: string }

/** An employee the PIN screen offers: anyone but the owner whose position opens the till and who has a PIN. */
export interface PinStaff { id: string; name: string; positionName: string | null }

// The device token opens the PIN screen of a cafe, so it is kept like the session tokens.
const secureStorage: StateStorage = {
  getItem: (name) => SecureStore.getItemAsync(name),
  setItem: (name, value) => SecureStore.setItemAsync(name, value),
  removeItem: (name) => SecureStore.deleteItemAsync(name),
};

/** PWA store/terminalLock: everything here belongs to the device, not to an employee, so it outlives a session. */
interface TerminalLockState {
  /** The token of a register: with it the sign-in screen shows the PIN screen of its cafe. */
  deviceToken: string | null;
  /** Who opened the register with a PIN. */
  pinUserId: string | null;
  /** Stays through exits and sign-ins until another till is picked; none = the cafe's main till. */
  register: TerminalRegister | null;
  autoLockMinutes: number;
  /** The wide cash desk is black unless this device was switched to the light theme. */
  lightTheme: boolean;
  hydrated: boolean;
  setDevice: (deviceToken: string) => void;
  /** A full exit: the device goes back to the phone and the password. */
  clearDevice: () => void;
  setPinUser: (pinUserId: string | null) => void;
  setRegister: (register: TerminalRegister | null) => void;
  setAutoLock: (minutes: number) => void;
  setLightTheme: (lightTheme: boolean) => void;
}

export const useTerminalLock = create<TerminalLockState>()(
  persist(
    (set) => ({
      deviceToken: null,
      pinUserId: null,
      register: null,
      autoLockMinutes: 0,
      lightTheme: false,
      hydrated: false,
      setDevice: (deviceToken) => set({ deviceToken }),
      clearDevice: () => set({ deviceToken: null, pinUserId: null }),
      setPinUser: (pinUserId) => set({ pinUserId }),
      setRegister: (register) => set({ register }),
      setAutoLock: (autoLockMinutes) => set({ autoLockMinutes }),
      setLightTheme: (lightTheme) => set({ lightTheme }),
    }),
    {
      name: 'edu-pos-terminal-lock',
      storage: createJSONStorage(() => secureStorage),
      partialize: (state) => ({ deviceToken: state.deviceToken, pinUserId: state.pinUserId, register: state.register,
        autoLockMinutes: state.autoLockMinutes, lightTheme: state.lightTheme }),
      // Requests wait for this: a till's payments must not slip to the main till before its id is read.
      onRehydrateStorage: () => () => useTerminalLock.setState({ hydrated: true }),
    },
  ),
);
