import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/** Версия, которую отложили кнопкой «Позже»: про неё больше не напоминаем, про следующую — напомним. */
export const useAppUpdatePrefs = create<{ dismissedVersion: string | null; dismiss: (version: string) => void }>()(
  persist(
    (set) => ({ dismissedVersion: null, dismiss: (version) => set({ dismissedVersion: version }) }),
    { name: 'edu-pos-app-update', storage: createJSONStorage(() => AsyncStorage) },
  ),
);
