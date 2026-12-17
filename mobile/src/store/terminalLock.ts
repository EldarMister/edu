import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';
import * as SecureStore from 'expo-secure-store';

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

/** PWA store/terminalLock without the wide cash desk's auto-lock and light theme, which the app does not have. */
interface TerminalLockState {
  /** The token of a register: with it the sign-in screen shows the PIN screen of its cafe. */
  deviceToken: string | null;
  /** Who opened the register with a PIN. */
  pinUserId: string | null;
  /** Stays through exits and sign-ins until another till is picked; none = the cafe's main till. */
  register: TerminalRegister | null;
  hydrated: boolean;
  setDevice: (deviceToken: string) => void;
  /** A full exit: the device goes back to the phone and the password. */
  clearDevice: () => void;
  setPinUser: (pinUserId: string | null) => void;
  setRegister: (register: TerminalRegister | null) => void;
}

export const useTerminalLock = create<TerminalLockState>()(
  persist(
    (set) => ({
      deviceToken: null,
      pinUserId: null,
      register: null,
      hydrated: false,
      setDevice: (deviceToken) => set({ deviceToken }),
      clearDevice: () => set({ deviceToken: null, pinUserId: null }),
      setPinUser: (pinUserId) => set({ pinUserId }),
      setRegister: (register) => set({ register }),
    }),
    {
      name: 'edu-pos-terminal-lock',
      storage: createJSONStorage(() => secureStorage),
      partialize: (state) => ({ deviceToken: state.deviceToken, pinUserId: state.pinUserId, register: state.register }),
      // Requests wait for this: a till's payments must not slip to the main till before its id is read.
      onRehydrateStorage: () => () => useTerminalLock.setState({ hydrated: true }),
    },
  ),
);
