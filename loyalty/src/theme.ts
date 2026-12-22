import { Platform, type TextStyle } from 'react-native';

/** Quiet page, slightly lifted groups, strong text. Colour belongs to the restaurant tiles only. */
const light = {
  dark: false,
  page: '#FFFFFF',
  card: '#F5F5F5',
  line: '#E8E8E8',
  badge: '#E3E3E3',
  text: '#181818',
  soft: '#6B6B6B',
  danger: '#C8211B',
  /** Tint of the glass and of the glass that has nothing to show through (see `OverMap`). */
  glass: 'rgba(255,255,255,0.16)',
  glassPlain: 'rgba(255,255,255,0.94)',
  glassShadow: '0px 8px 22px rgba(0,0,0,0.10), 0px 1px 4px rgba(0,0,0,0.06)',
  drop: 'rgba(0,0,0,0.075)',
  scrim: 'rgba(0,0,0,0.32)',
};

export type Palette = typeof light;

const dark: Palette = {
  dark: true,
  page: '#0E0E0F',
  card: '#1B1B1D',
  line: '#2C2C2F',
  badge: '#343438',
  text: '#F4F4F5',
  soft: '#A0A0A6',
  danger: '#FF7A73',
  glass: 'rgba(20,20,22,0.2)',
  glassPlain: 'rgba(30,30,33,0.94)',
  glassShadow: '0px 6px 24px rgba(0,0,0,0.45), 0px 1px 3px rgba(0,0,0,0.3)',
  drop: 'rgba(255,255,255,0.14)',
  scrim: 'rgba(0,0,0,0.6)',
};

export const palettes = { light, dark };

type Weight = Pick<TextStyle, 'fontFamily' | 'fontWeight'>;

/** The phone's own font: Roboto on Android, San Francisco on iPhone. A browser has neither for sure, so it loads Roboto. */
export const fonts: Record<'regular' | 'medium' | 'bold', Weight> = Platform.OS === 'web'
  ? {
    regular: { fontFamily: 'Roboto_400Regular' },
    medium: { fontFamily: 'Roboto_500Medium' },
    bold: { fontFamily: 'Roboto_700Bold' },
  }
  : { regular: { fontWeight: '400' }, medium: { fontWeight: '500' }, bold: { fontWeight: '700' } };

export const layout = {
  margin: 14,
  radius: 22,
  /** Content never gets wider than this on tablets. */
  maxWidth: 480,
  /** Floating controls at the top of a screen. */
  headerTop: 8,
  headerHeight: 46,
  tabBarHeight: 62,
  tabBarBottom: 14,
};
