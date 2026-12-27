import React from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import { useTheme } from '@/store/theme';
import { darkPalette, themeColor, themeStyle, tillPalette, type DarkPalette, type ThemeMode, type ThemeVariant } from './palette';

const ThemeContext = React.createContext<ThemeVariant | undefined>(undefined);

export function ThemeScope({ mode, children }: { mode?: ThemeVariant; children: React.ReactNode }) {
  return <ThemeContext.Provider value={mode}>{children}</ThemeContext.Provider>;
}

/** Light or dark, plus the palette of the cash desk: what the colours of a scope are taken from. */
export function useThemeVariant(): ThemeVariant {
  const scoped = React.useContext(ThemeContext);
  const selected = useTheme((state) => state.theme);
  return scoped ?? selected;
}

export function useThemeMode(): ThemeMode {
  return useThemeVariant() === 'light' ? 'light' : 'dark';
}

/** What the shared components take from the cash desk (pos.css --pos-*); PosTheme sets it, elsewhere there is none. */
export type TillSurface = { dark: string; tile: string; accent: string; red: string; soft: string; ink: string; onColor: string };
export const TillSurfaceContext = React.createContext<TillSurface | null>(null);
/** PWA Modal onTill(): at the cash desk itself, unlike in its back office, every dialog is a flat block. */
export const TillDialogsContext = React.createContext(false);
const TillBlockContext = React.createContext<false | 'body' | 'footer'>(false);

/** pos.css .receipt-modal, .packaging-modal and .pos-profile: inside, the shared buttons, cards and fields are the till's flat blocks. */
export function TillBlock({ active = true, footer, children }: { active?: boolean; footer?: boolean; children: React.ReactNode }) {
  return <TillBlockContext.Provider value={active && (footer ? 'footer' : 'body')}>{children}</TillBlockContext.Provider>;
}
/** The buttons at the bottom of a .receipt-modal share its width. */
export const useTillFooter = () => React.useContext(TillBlockContext) === 'footer';
/** The till's surface inside a TillBlock; null on a phone and outside the cash desk. */
export function useTillBlock() {
  const surface = React.useContext(TillSurfaceContext);
  return React.useContext(TillBlockContext) ? surface : null;
}

export function useThemeColor() {
  const mode = useThemeVariant();
  return React.useCallback((value: any, property = 'color') => themeColor(value, property, mode), [mode]);
}

export function useThemedStyle<T>(style: T): T {
  const mode = useThemeVariant();
  return React.useMemo(() => mode === 'light' ? style : themeStyle(resolveStyle(style), mode) as T, [style, mode]);
}

function resolveStyle(style: unknown): unknown {
  if (typeof style === 'number') return StyleSheet.flatten(style as unknown as ViewStyle);
  return Array.isArray(style) ? style.map(resolveStyle) : style;
}

export function useThemeColors(): DarkPalette {
  const mode = useThemeVariant();
  return mode === 'light' ? lightRuntimePalette : mode === 'till' ? tillPalette : darkPalette;
}

const lightRuntimePalette: DarkPalette = {
  background: '#F8FAFC', card: '#FFFFFF', raised: '#F1F5F9', inset: '#EDF1F5', selected: '#EDF4FF', border: '#E2E8F0',
  textPrimary: '#0F172A', textSecondary: '#475569', textMuted: '#64748B', textLight: '#94A3B8',
  primary: '#005BFF', primaryHover: '#0049CC', link: '#005BFF', focus: '#005BFF',
  danger: '#EF4444', dangerFill: '#EF4444', success: '#16A34A', successFill: '#16A34A', warning: '#F59E0B',
  onColor: '#FFFFFF', paper: '#FFFFFF',
};
