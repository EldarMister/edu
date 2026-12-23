import { Platform, type TextStyle } from 'react-native';

/** Quiet page, slightly lifted groups, strong text. Colour belongs to the restaurant tiles only. */
const light = {
  dark: false,
  page: '#FFFFFF',
  card: '#F5F5F5',
  line: '#E8E8E8',
  text: '#181818',
  soft: '#6B6B6B',
  danger: '#C8211B',
  /** Tints of the glass: of buttons, of the tab bar, of the glass that has nothing to show through (see `OverMap`), of menus, of boxes with a question. */
  glass: 'rgba(255,255,255,0.2)',
  glassBar: 'rgba(255,255,255,0.16)',
  glassPlain: 'rgba(255,255,255,0.94)',
  glassCalm: 'rgba(252,252,252,0.56)',
  glassDense: 'rgba(252,252,252,0.86)',
  glassShadow: '0px 8px 22px rgba(0,0,0,0.10), 0px 1px 4px rgba(0,0,0,0.06)',
  drop: 'rgba(0,0,0,0.075)',
  scrim: 'rgba(0,0,0,0.32)',
  /** The water on the sign-in screen, from the back wave to the front one. How dense they are at the crest and below it, and
   * the light on the crests: in the dark the water only glows. */
  waves: {
    colors: ['#FFE3CC', '#FFD0C2', '#FFC2CE', '#EBC6EE', '#D0D0FF'],
    crest: 'FF',
    slope: '66',
    edge: 'rgba(255,255,255,0.7)',
  },
};

export type Palette = typeof light;

const dark: Palette = {
  dark: true,
  page: '#0E0E0F',
  card: '#1B1B1D',
  line: '#2C2C2F',
  text: '#F4F4F5',
  soft: '#A0A0A6',
  danger: '#FF7A73',
  /** Lighter than the page: black glass on a black page would leave nothing but its outline. */
  glass: 'rgba(255,255,255,0.1)',
  glassBar: 'rgba(255,255,255,0.08)',
  glassPlain: 'rgba(30,30,33,0.94)',
  glassCalm: 'rgba(56,56,60,0.56)',
  glassDense: 'rgba(40,40,43,0.86)',
  glassShadow: '0px 4px 14px rgba(0,0,0,0.26)',
  drop: 'rgba(255,255,255,0.14)',
  scrim: 'rgba(0,0,0,0.6)',
  waves: {
    colors: ['#E5788C', '#DE66A0', '#BC6ADC', '#8F78F2', '#6C8CFA'],
    crest: '6B',
    slope: '26',
    edge: 'rgba(255,255,255,0.12)',
  },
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
