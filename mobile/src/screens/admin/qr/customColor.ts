// The «Свой цвет» swatch of PWA qr/QrDesignPage.tsx: a native colour input there; React Native has none,
// so the swatch opens a palette of hues and shades instead.

/** PWA `.qr-swatch--custom`: conic-gradient(#e11d48, #f59e0b, #16a34a, #0ea5e9, #7c3aed, #e11d48). */
export const CUSTOM_SWATCH_STOPS = ['#e11d48', '#f59e0b', '#16a34a', '#0ea5e9', '#7c3aed', '#e11d48'] as const;

const channel = (value: number) => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, '0');

export function hexToRgb(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function rgbToHex(red: number, green: number, blue: number) {
  return '#' + channel(red) + channel(green) + channel(blue);
}

/** A point of the conic gradient: `share` from 0 (top) clockwise to 1. */
export function conicColor(share: number, stops: readonly string[] = CUSTOM_SWATCH_STOPS) {
  const position = Math.max(0, Math.min(1, share)) * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(position));
  const part = position - index;
  const from = hexToRgb(stops[index]);
  const to = hexToRgb(stops[index + 1]);
  return rgbToHex(...from.map((value, at) => value + (to[at] - value) * part) as [number, number, number]);
}

/** HSL (hue 0–360, saturation and lightness 0–100) to a lower-case `#rrggbb`. */
export function hslToHex(hue: number, saturation: number, lightness: number) {
  const s = saturation / 100;
  const l = lightness / 100;
  const k = (n: number) => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)));
  return rgbToHex(f(0), f(8), f(4));
}

const HUES = [0, 20, 35, 50, 90, 140, 170, 195, 215, 235, 265, 290, 320, 340];
const LIGHTNESS = [30, 40, 50, 60, 72];

/** Rows of the palette: every hue from dark to light, then a row of greys. */
export function customColorPalette(): string[][] {
  return [
    ...LIGHTNESS.map((lightness) => HUES.map((hue) => hslToHex(hue, lightness >= 72 ? 80 : 75, lightness))),
    [0, 13, 25, 38, 50, 63, 75, 88, 96].map((lightness) => hslToHex(0, 0, lightness)),
  ];
}
