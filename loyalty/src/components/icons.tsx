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
  palette: 'M12 3.8a8.2 8.2 0 1 0 0 16.4c1.3 0 1.9-.9 1.6-1.9-.5-1.5.4-2.7 2-2.7h1.7a2.9 2.9 0 0 0 2.9-2.9C20.2 7.7 16.5 3.8 12 3.8zM8 12.3h.1M9.7 8.5h.1M14 8.2h.1',
  globe: 'M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4zM3.8 12h16.4M12 3.8c2.3 2.3 3.4 5 3.4 8.2s-1.1 5.9-3.4 8.2c-2.3-2.3-3.4-5-3.4-8.2s1.1-5.9 3.4-8.2z',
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
