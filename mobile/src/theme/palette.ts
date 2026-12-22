export type ThemeMode = 'light' | 'dark';
/** The colours of a scope: the wide cash desk is dark with a palette of its own. */
export type ThemeVariant = ThemeMode | 'till';

export const darkPalette = {
  background: '#101010', card: '#191919', raised: '#252525', inset: '#131313', selected: '#303030', border: '#373737',
  textPrimary: '#F0F0F0', textSecondary: '#D3D3D3', textMuted: '#AEAEAE', textLight: '#999999',
  primary: '#2664D8', primaryHover: '#245BC1', link: '#8AB6FF', focus: '#8AB6FF',
  danger: '#FF8B90', dangerFill: '#B62740', success: '#5CD395', successFill: '#157347', warning: '#FAC668',
  onColor: '#FFFFFF', paper: '#FFFFFF',
} as const;
export type DarkPalette = { [K in keyof typeof darkPalette]: string };

/** PWA pos.css, :root[data-pos][data-theme='dark']: what stands beside the black tiles (payment, reports, dialogs). */
export const tillPalette: DarkPalette = {
  ...darkPalette, background: '#000000', card: '#1C1C1C', raised: '#2B2B2B', inset: '#141414', selected: '#3A3A3A', border: '#3E3E3E',
  textPrimary: '#FFFFFF', textSecondary: '#D6D6D6', textMuted: '#A0A0A0', textLight: '#808080',
  danger: '#FF6262', success: '#00CF6C', warning: '#FAC668',
};

const neutralText: Record<string, keyof DarkPalette> = {
  '#0f172a': 'textPrimary', '#14213e': 'textPrimary', '#162445': 'textPrimary',
  '#1a294a': 'textPrimary', '#1f3156': 'textPrimary', '#334155': 'textPrimary',
  '#475569': 'textSecondary', '#536686': 'textSecondary', '#506383': 'textSecondary',
  '#354767': 'textSecondary', '#64748b': 'textMuted', '#64799e': 'textMuted',
  '#657691': 'textMuted', '#62789c': 'textMuted', '#94a3b8': 'textLight',
  '#93a3be': 'textLight',
  '#172440': 'textPrimary', '#1c2a48': 'textPrimary',
  '#6e7e9a': 'textMuted', '#4b5563': 'textMuted', '#a4b0c2': 'textLight', '#b8c2d2': 'textLight',
};
const neutralSurface = new Set(['#f8fafc', '#f1f5f9', '#edf1f5', '#f3f5f7', '#f8fafd', '#fafbfc', '#f9fafb', '#f7faff', '#f4f8ff', '#f5f7fb', '#f5f8fd', '#edf2fa']);
const selectedSurface = new Set(['#edf4ff', '#edf3ff', '#edf6ff', '#eef4ff', '#f2f7ff', '#eaf1ff', '#f1f6ff', '#eff6ff', '#dbeafe', '#e8f0ff']);
const neutralBorder = new Set(['#e2e8f0', '#e8eef7', '#dce5f2', '#e1e8f3', '#e4ebf5', '#e9eef5', '#e8eef6', '#e4eaf4', '#d8dee6', '#dbe7ff', '#d1d5db', '#e6ecf5', '#edf1f7', '#d8e2f0', '#cad6e9']);

function hex(value: string) {
  const lowered = value.toLowerCase();
  return /^#[a-f0-9]{3}$/.test(lowered) ? `#${[...lowered.slice(1)].map((v) => v + v).join('')}` : lowered;
}

type ColorRole = 'background' | 'border' | 'shadow' | 'foreground';
function colorRole(property: string): ColorRole {
  if (property === 'backgroundColor') return 'background';
  if (property === 'shadowColor') return 'shadow';
  return property.toLowerCase().includes('border') || property === 'outlineColor' ? 'border' : 'foreground';
}

// Every themed View/Text maps its colours on render; the answer only depends on the role and the value.
const colorCache = (): Record<ColorRole, Map<string, unknown>> => ({
  background: new Map(), border: new Map(), shadow: new Map(), foreground: new Map(),
});
// StyleSheet objects live for the whole app: map each one once and hand back the same
// object on every render, so React Native's prop diff can skip it without a deep compare.
const variants: Record<Exclude<ThemeVariant, 'light'>, { palette: DarkPalette; colors: ReturnType<typeof colorCache>; styles: WeakMap<object, object> }> = {
  dark: { palette: darkPalette, colors: colorCache(), styles: new WeakMap() },
  till: { palette: tillPalette, colors: colorCache(), styles: new WeakMap() },
};

/** Interpret the existing light palette by usage, never mutate a StyleSheet.
 * White foregrounds stay white; white surfaces become cards. Public/paper
 * content bypasses this mapping through a light ThemeScope. */
export function themeColor(value: unknown, property: string, mode: ThemeVariant): any {
  if (mode === 'light' || typeof value !== 'string') return value;
  const role = colorRole(property);
  const cache = variants[mode].colors[role];
  if (cache.has(value)) return cache.get(value);
  const mapped = darkColor(value, role, variants[mode].palette);
  if (cache.size > 2000) cache.clear();
  cache.set(value, mapped);
  return mapped;
}

function darkColor(value: string, role: ColorRole, palette: DarkPalette): any {
  const key = hex(value);
  const background = role === 'background';
  const border = role === 'border';
  if (role === 'shadow') return '#000000';
  if (key === '#ffffff' || key === 'white') return background ? palette.card : '#FFFFFF';
  if (key === '#005bff') return background ? palette.primary : palette.link;
  if (key === '#0049cc') return background ? palette.primaryHover : '#AECEFF';
  // Primary at 90% on a card, mixed opaque (selected table tile): the same mix over the dark card.
  if (key === '#1a6bff') return background || border ? '#255DC5' : palette.link;
  if (key === '#397eff' || key === '#a7c6ff') return palette.focus;
  if (key === '#ef4444' || key === '#dc2626') return background ? palette.dangerFill : palette.danger;
  if (key === '#16a34a') return background ? palette.successFill : palette.success;
  if (key === '#f59e0b') return background ? '#925C00' : palette.warning;
  if (key === '#b45309') return background ? '#925C00' : palette.warning;
  // PWA supply payment chips: light-dark(text) pairs.
  if (key === '#0878b4') return background ? value : '#7DCBF4';
  if (key === '#11743f') return background ? value : '#76D6A4';
  if (key === '#885000') return background ? value : '#FFCA72';
  if (neutralText[key]) return background ? palette.raised : palette[neutralText[key]];
  if (neutralBorder.has(key)) return border ? palette.border : background ? palette.raised : palette.textLight;
  if (key === '#f8fafc') return background ? palette.background : value;
  if (neutralSurface.has(key)) return background ? palette.raised : border ? palette.border : value;
  if (selectedSurface.has(key)) return background ? palette.selected : border ? '#3D577C' : palette.link;
  if (key === '#ffedd5') return background ? '#332819' : palette.warning;
  if (key === '#f3e8ff') return background ? '#2C2340' : '#C4ACFF';
  if (key === '#fce7f3') return background ? '#382333' : '#F5A4D2';
  if (key === '#fee2e2' || key === '#fff1f1') return background ? '#352129' : palette.danger;
  if (key === '#f97316' || key === '#ea580c') return background ? '#A54C16' : palette.warning;
  if (key === '#a855f7' || key === '#9333ea') return background ? '#7843AD' : '#C4ACFF';
  if (key === '#ec4899' || key === '#db2777') return background ? '#B42B71' : '#F5A4D2';
  if (key === '#f87171') return palette.danger;
  if (key === '#cbd5e1') return background ? '#484848' : palette.border;
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(key);
  if (rgba) {
    const rgb = rgba.slice(1, 4).map(Number);
    const base = `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    const solidSurface = background && Number(rgba[4] ?? 1) >= 0.5;
    const mapped = darkColor(base, border ? 'border' : solidSurface ? 'background' : 'foreground', palette);
    if (typeof mapped === 'string' && /^#[a-f\d]{6}$/i.test(mapped) && mapped.toLowerCase() !== base) {
      return `rgba(${[1, 3, 5].map((i) => parseInt(mapped.slice(i, i + 2), 16)).join(', ')}, ${rgba[4] ?? 1})`;
    }
  }
  return value;
}

export function themeStyle<T>(style: T, mode: ThemeVariant): T {
  if (!style || mode === 'light') return style;
  if (Array.isArray(style)) return style.map((item) => themeStyle(item, mode)) as T;
  if (typeof style !== 'object') return style;
  const mappedStyles = variants[mode].styles;
  const cached = mappedStyles.get(style as object);
  if (cached) return cached as T;
  let next: Record<string, unknown> | null = null;
  for (const property of Object.keys(style)) {
    if (property !== 'color' && !property.endsWith('Color')) continue;
    const value = (style as Record<string, unknown>)[property];
    const mapped = themeColor(value, property, mode);
    if (mapped === value) continue;
    next ??= { ...(style as Record<string, unknown>) };
    next[property] = mapped;
  }
  const result = (next ?? style) as T;
  mappedStyles.set(style as object, result as object);
  return result;
}
