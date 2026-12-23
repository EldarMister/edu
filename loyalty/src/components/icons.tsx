import Svg, { Path } from 'react-native-svg';
import { useColors } from '@/settings';

const PATHS = {
  home: 'M4 10.3 12 3.8l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19zM9.6 20.5v-5a1.2 1.2 0 0 1 1.2-1.2h2.4a1.2 1.2 0 0 1 1.2 1.2v5',
  history: 'M6 3.5h12v17l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5zM9.3 8.3h5.4M9.3 12.2h5.4',
  restaurants: 'M5 3.5v4.2a2.7 2.7 0 0 0 5.4 0V3.5M7.7 3.5v17M17.8 20.5v-6.2h-2.2c-.9 0-1.4-.6-1.4-1.5 0-4.4 1.2-8.2 3.6-9.3z',
  map: 'M12 21s6.8-6.2 6.8-11.2A6.8 6.8 0 0 0 5.2 9.8C5.2 14.8 12 21 12 21zM12 12.4a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z',
  qr: 'M4 8.4V5.5A1.5 1.5 0 0 1 5.5 4h2.9M15.6 4h2.9A1.5 1.5 0 0 1 20 5.5v2.9M20 15.6v2.9a1.5 1.5 0 0 1-1.5 1.5h-2.9M8.4 20H5.5A1.5 1.5 0 0 1 4 18.5v-2.9M8.2 8.2h2.6v2.6H8.2zM13.2 8.2h2.6v2.6h-2.6zM8.2 13.2h2.6v2.6H8.2zM13.4 13.4h.1M15.7 15.7h.1',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  check: 'M5.5 12.6l4.2 4.2 8.8-9.4',
  back: 'M14.5 5.5 8 12l6.5 6.5',
  next: 'M9.5 5.5 16 12l-6.5 6.5',
  updown: 'M8 9.5 12 5.5l4 4M8 14.5l4 4 4-4',
  calendar: 'M6.6 5.6h10.8a2 2 0 0 1 2 2v9.8a2 2 0 0 1-2 2H6.6a2 2 0 0 1-2-2V7.6a2 2 0 0 1 2-2zM4.8 10h14.4M8.6 3.8v3.4M15.4 3.8v3.4',
  period: 'M4.4 12a7.6 7.6 0 1 0 2.4-5.5M4.3 4.4v3.7H8M12 8.1v4.2l2.9 1.7',
  plus: 'M12 6v12M6 12h12',
  search: 'M10.8 17.6a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6zM15.8 15.8l4.4 4.4',
  bowl: 'M3.8 11.5h16.4a8.2 8.2 0 0 1-5 7.5v1.2H8.8V19a8.2 8.2 0 0 1-5-7.5zM9 8.2c0-1.4 1.4-1.6 1.4-3M13.4 8.2c0-1.4 1.4-1.6 1.4-3',
  phone: 'M8.6 4.2H6A1.8 1.8 0 0 0 4.2 6c0 7.6 6.2 13.8 13.8 13.8a1.8 1.8 0 0 0 1.8-1.8v-2.6l-4-1.7-1.8 1.9a12 12 0 0 1-5.6-5.6l1.9-1.8z',
  palette: 'M12 3.8a8.2 8.2 0 1 0 0 16.4c1.3 0 1.9-.9 1.6-1.9-.5-1.5.4-2.7 2-2.7h1.7a2.9 2.9 0 0 0 2.9-2.9C20.2 7.7 16.5 3.8 12 3.8zM8 12.3h.1M9.7 8.5h.1M14 8.2h.1',
  globe: 'M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4zM3.8 12h16.4M12 3.8c2.3 2.3 3.4 5 3.4 8.2s-1.1 5.9-3.4 8.2c-2.3-2.3-3.4-5-3.4-8.2s1.1-5.9 3.4-8.2z',
  signOut: 'M10 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H10M15 8l4 4-4 4M19 12H9.5',
  bell: 'M6.2 16.8V11a5.8 5.8 0 0 1 11.6 0v5.8l1.7 1.7h-15zM10 21h4M12 3.2v2',
  paper: 'M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9.5A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5zM13.8 3.8v4h4M9 12.5h6M9 16h4',
  shield: 'M12 3.5l7 2.6v5.4c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6.1zM9 12l2.2 2.2 4-4.2',
  removeUser: 'M9.5 11.5a3.7 3.7 0 1 0 0-7.4 3.7 3.7 0 0 0 0 7.4zM3 20c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5M17 6.5l4 4M21 6.5l-4 4',
};

/** The chosen tab is filled; `cut` is drawn over the fill in the colour of the page. */
const FILLED: Partial<Record<IconName, { fill: string; cut?: string }>> = {
  home: { fill: 'M4 10.3 12 3.8l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-3.6v-4.2a1.2 1.2 0 0 0-1.2-1.2h-3.4a1.2 1.2 0 0 0-1.2 1.2v4.2H5.5A1.5 1.5 0 0 1 4 19z' },
  history: { fill: 'M6 3.5h12v17l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5z', cut: 'M9.3 8.3h5.4M9.3 12.2h5.4' },
  restaurants: { fill: 'M5 3.5v4.2a2.7 2.7 0 0 0 5.4 0V3.5v4.2zM7.7 3.5v17M17.8 20.5v-6.2h-2.2c-.9 0-1.4-.6-1.4-1.5 0-4.4 1.2-8.2 3.6-9.3z' },
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24, color, weight = 1.7, filled }: {
  name: IconName;
  size?: number;
  color?: string;
  weight?: number;
  filled?: boolean;
}) {
  const colors = useColors();
  const ink = color ?? colors.text;
  const solid = filled ? FILLED[name] : undefined;
  const line = { strokeWidth: weight, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={solid?.fill ?? PATHS[name]} stroke={ink} fill={solid ? ink : 'none'} {...line} />
      {solid?.cut ? <Path d={solid.cut} stroke={colors.page} {...line} /> : null}
    </Svg>
  );
}

/** The sign of ordo +: the letter o with a plus. The same shape is in scripts/make-assets.mjs. */
export function Mark({ size = 24 }: { size?: number }) {
  const colors = useColors();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9.3 9.2a5.4 5.4 0 1 0 0 10.8 5.4 5.4 0 0 0 0-10.8z" stroke={colors.text} strokeWidth={3.6} />
      <Path d="M19.6 2.2v5.6M16.8 5h5.6" stroke={colors.text} strokeWidth={2.4} strokeLinecap="round" />
    </Svg>
  );
}

/** The sign of Apple, in the colour of the text, as Apple asks. */
export function AppleSign({ size = 20 }: { size?: number }) {
  const { text } = useColors();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path fill={text} d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </Svg>
  );
}

/** The sign of Google, in its own colours. */
export function GoogleSign({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </Svg>
  );
}
