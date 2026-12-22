// Port of PWA features/qr/qr.css and theme.ts. The palette does not depend on the app's theme: the guest picks a light
// or a dark menu himself, and the cafe sets the accent of the main buttons.
import React from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { accentInk, normalizeAccent } from '@/services/api/qrMenu';
import { createTranslator, asQrLanguage, type QrTranslator } from './i18n';

export type QrTheme = 'light' | 'dark';

const LIGHT = {
  bg: '#f5f4f2', surface: '#ffffff', soft: '#f1f1ef', pill: '#f5f4f2', ink: '#111318', inkSoft: '#3f4652', muted: '#8a9099', dim: '#999999',
  line: '#e7e7e3', rule: '#d4d6da', sale: '#258b5f', offer: '#169b62', offerSoft: '#e9f7f0', knob: '#ffffff', shadow: 0.16,
};
const DARK: typeof LIGHT = {
  bg: '#050505', surface: '#111111', soft: '#1d1d1d', pill: '#1d1d1d', ink: '#ffffff', inkSoft: '#d6d6d6', muted: '#b0b0b0', dim: '#b0b0b0',
  line: '#353535', rule: '#353535', sale: '#69c89b', offer: '#69c89b', offerSoft: '#14261d', knob: '#1d1d1d', shadow: 0.5,
};
export type QrPalette = typeof LIGHT & { accent: string; accentInk: string };

export function qrPalette(theme: QrTheme, accent?: string | null): QrPalette {
  const color = normalizeAccent(accent);
  return { ...(theme === 'dark' ? DARK : LIGHT), accent: color, accentInk: accentInk(color) };
}

/** Заголовки экранов — Oswald Bold, как в PWA (лицензия OFL, assets/fonts/Oswald-LICENSE.txt). */
export const DISPLAY = { fontFamily: 'QR Display', fontWeight: 'normal' } as const;

/** PWA --qr-float-shadow. */
export const floatShadow = (palette: QrPalette) => ({
  shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: palette.shadow, shadowRadius: 10, elevation: 6,
});
/** PWA --qr-knob-shadow. */
export const knobShadow = { shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.14, shadowRadius: 4, elevation: 3 } as const;

export interface QrLook extends QrTranslator { theme: QrTheme; c: QrPalette }

const QrLookContext = React.createContext<QrLook>({ ...createTranslator('ru'), theme: 'light', c: qrPalette('light') });

/** Colours and language of the guest's page. */
export function QrLookProvider({ theme, accent, language, children }: {
  theme: QrTheme; accent?: string | null; language?: string | null; children: React.ReactNode;
}) {
  const value = React.useMemo(() => ({ ...createTranslator(asQrLanguage(language)), theme, c: qrPalette(theme, accent) }), [accent, language, theme]);
  return <QrLookContext.Provider value={value}>{children}</QrLookContext.Provider>;
}

export function useQr(): QrLook {
  return React.useContext(QrLookContext);
}

const THEME_KEY = 'edu_menu_theme';

/** Тема гостевой страницы: выбор гостя, по умолчанию — как в системе. */
export function useQrTheme() {
  const system = useColorScheme();
  const [chosen, setChosen] = React.useState<QrTheme | null>(null);
  React.useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(THEME_KEY).then((saved) => {
      if (active && (saved === 'dark' || saved === 'light')) setChosen((current) => current ?? saved);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const theme: QrTheme = chosen ?? (system === 'dark' ? 'dark' : 'light');
  const toggle = React.useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setChosen(next);
    void AsyncStorage.setItem(THEME_KEY, next).catch(() => undefined);
  }, [theme]);
  return { theme, toggle };
}
