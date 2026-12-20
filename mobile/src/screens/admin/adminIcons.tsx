import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useThemeColor } from '@/theme';

/** Admin-only line icons ported from PWA features/admin/components/icons.tsx (20px, stroke 1.8). */
export type AdminIconName = 'money' | 'columns' | 'copy' | 'sliders' | 'tables' | 'edit' | 'trash' | 'plus' | 'qr' | 'x' | 'lock' | 'ai';

export function AdminIcon({ name, size = 20, color, strokeWidth = 1.8 }: {
  name: AdminIconName;
  size?: number;
  color: string;
  strokeWidth?: number;
}) {
  const mapColor = useThemeColor();
  const p = { stroke: mapColor(color), strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {name === 'money' && <><Rect x="2" y="5" width="20" height="14" rx="2" {...p} /><Circle cx="12" cy="12" r="3" {...p} /></>}
    {name === 'columns' && <><Rect x="2" y="4" width="20" height="16" rx="1.5" {...p} /><Path d="M2 9h20M9 4v16M16 4v16" {...p} /></>}
    {name === 'copy' && <><Rect x="8" y="8" width="12" height="12" rx="2" {...p} /><Path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" {...p} /></>}
    {name === 'sliders' && <Path d="M3 6h18M3 12h18M3 18h18M8 3v6M16 9v6M10 15v6" {...p} />}
    {name === 'tables' && <>
      <Rect x="3" y="3" width="7" height="7" rx="1.5" {...p} /><Rect x="14" y="3" width="7" height="7" rx="1.5" {...p} />
      <Rect x="3" y="14" width="7" height="7" rx="1.5" {...p} /><Rect x="14" y="14" width="7" height="7" rx="1.5" {...p} />
    </>}
    {name === 'edit' && <Path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" {...p} />}
    {name === 'trash' && <Path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" {...p} />}
    {name === 'plus' && <Path d="M12 5v14M5 12h14" {...p} />}
    {name === 'qr' && <>
      <Rect x="3" y="3" width="7" height="7" rx="1" {...p} /><Rect x="14" y="3" width="7" height="7" rx="1" {...p} />
      <Rect x="3" y="14" width="7" height="7" rx="1" {...p} /><Path d="M14 14h3v3M21 14v.01M14 21h3M21 17v4" {...p} />
    </>}
    {name === 'x' && <Path d="M18 6 6 18M6 6l12 12" {...p} />}
    {name === 'lock' && <><Rect x="5" y="11" width="14" height="10" rx="2" {...p} /><Path d="M8 11V7a4 4 0 0 1 8 0v4" {...p} /></>}
    {/* PWA IconAi: the EDU AI section. */}
    {name === 'ai' && <><Path d="M10.5 4c.5 3.6 3.4 6.5 7 7-3.6.5-6.5 3.4-7 7-.5-3.6-3.4-6.5-7-7 3.6-.5 6.5-3.4 7-7Z" {...p} /><Path d="M19 3v4M17 5h4" {...p} /></>}
  </Svg>;
}
