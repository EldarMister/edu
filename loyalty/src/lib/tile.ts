const COLOURS = [
  { light: ['#F6D3E4', '#A81C63'], dark: ['#4A1B34', '#F7B9D8'] },
  { light: ['#FCE0C8', '#9A4708'], dark: ['#4A2A12', '#FBC79C'] },
  { light: ['#D2ECDA', '#17673A'], dark: ['#173A26', '#A9E0BC'] },
  { light: ['#D4E4FC', '#1C4FA3'], dark: ['#1A3158', '#B0CEFB'] },
  { light: ['#E2DAFB', '#5733B8'], dark: ['#33265E', '#CDBFFA'] },
  { light: ['#F8EABD', '#755700'], dark: ['#40330C', '#F0D98B'] },
] as const;

/** The letter and colours of a restaurant. They come from its name, so they are the same everywhere. */
export function tileOf(name: string, dark: boolean) {
  const letter = (name.match(/[\p{L}\p{N}]/u)?.[0] ?? '').toUpperCase();
  let sum = 0;
  for (const char of name) sum = (sum * 139 + char.codePointAt(0)!) >>> 0;
  const [back, front] = COLOURS[sum % COLOURS.length]![dark ? 'dark' : 'light'];
  return { letter, back, front };
}
