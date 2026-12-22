import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, Platform, StyleSheet, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SystemUI from 'expo-system-ui';
import { strings, type Lang, type Strings } from './lib/strings';
import { palettes, type Palette } from './theme';

export type ThemeChoice = 'system' | 'light' | 'dark';

interface Settings {
  theme: ThemeChoice;
  lang: Lang;
  setTheme: (theme: ThemeChoice) => void;
  setLang: (lang: Lang) => void;
  colors: Palette;
  t: Strings;
}

const KEY = 'settings';
const Context = createContext<Settings | null>(null);

const phoneLang = (): Lang => (Intl.DateTimeFormat().resolvedOptions().locale.startsWith('ky') ? 'ky' : 'ru');

/** Theme and language of the app, kept on the phone. Nothing is drawn until they are read, so the app never blinks. */
export function SettingsProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<{ theme: ThemeChoice; lang: Lang } | null>(null);
  const phoneScheme = useColorScheme();

  useEffect(() => {
    const fresh = { theme: 'system' as ThemeChoice, lang: phoneLang() };
    AsyncStorage.getItem(KEY)
      .then((text) => setSaved(text ? { ...fresh, ...(JSON.parse(text) as Partial<typeof fresh>) } : fresh))
      .catch(() => setSaved(fresh));
  }, []);

  const theme = saved?.theme ?? 'system';
  const colors = palettes[(theme === 'system' ? phoneScheme : theme) === 'dark' ? 'dark' : 'light'];

  // The keyboard and the system glass of iOS follow the app, not the phone.
  useEffect(() => { if (Platform.OS !== 'web') Appearance.setColorScheme(theme === 'system' ? 'auto' : theme); }, [theme]);
  useEffect(() => { void SystemUI.setBackgroundColorAsync(colors.page); }, [colors]);

  const value = useMemo<Settings | null>(() => {
    if (!saved) return null;
    const save = (next: typeof saved) => {
      setSaved(next);
      void AsyncStorage.setItem(KEY, JSON.stringify(next));
    };
    return {
      ...saved,
      setTheme: (next) => save({ ...saved, theme: next }),
      setLang: (next) => save({ ...saved, lang: next }),
      colors,
      t: strings[saved.lang],
    };
  }, [saved, colors]);

  return value ? <Context.Provider value={value}>{children}</Context.Provider> : null;
}

export function useSettings(): Settings {
  const settings = useContext(Context);
  if (!settings) throw new Error('SettingsProvider is missing');
  return settings;
}
export const useColors = () => useSettings().colors;
export const useStrings = () => useSettings().t;

type Sheet = Parameters<typeof StyleSheet.create>[0];

/** A style sheet that depends on the colours of the theme; each theme's sheet is made once. */
export function makeStyles<S extends Sheet>(build: (colors: Palette) => S & Sheet) {
  const sheets = new Map<Palette, Readonly<S>>();
  return (): Readonly<S> => {
    const colors = useColors();
    const ready = sheets.get(colors);
    if (ready) return ready;
    const made = StyleSheet.create<S>(build(colors));
    sheets.set(colors, made);
    return made;
  };
}
