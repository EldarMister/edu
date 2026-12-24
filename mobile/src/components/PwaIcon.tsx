import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useThemeColor } from '@/theme/runtime';

export type PwaIconName =
  | 'grid'
  | 'menu'
  | 'list'
  | 'user'
  | 'cart'
  | 'search'
  | 'chevronDown'
  | 'chevronLeft'
  | 'chevronRight'
  | 'pencil'
  | 'move'
  | 'transfer'
  | 'trendUp'
  | 'plus'
  | 'minus'
  | 'close'
  | 'bag'
  | 'clock'
  | 'lock'
  | 'info'
  | 'rotateCcw'
  | 'refresh'
  | 'undoAction'
  | 'check'
  | 'eye'
  | 'speaker'
  | 'chart'
  | 'trash'
  | 'qr'
  | 'radio'
  | 'power'
  | 'dotsVertical'
  | 'adminStats'
  | 'adminOrders'
  | 'adminCheckCircle'
  | 'adminStaff'
  | 'adminReconcile'
  | 'adminJournal'
  | 'adminSettings'
  | 'adminPrinter'
  | 'export'
  | 'adminWarehouse'
  | 'adminMarketing'
  | 'logout'
  | 'split'
  | 'cash'
  | 'money'
  | 'card'
  | 'burger'
  | 'columns'
  | 'import'
  | 'ellipsis'
  | 'adminApps'
  | 'globe';

export function PwaIcon({
  name,
  size = 22,
  color,
  strokeWidth = 1.8,
  heavy = false,
}: {
  name: PwaIconName;
  size?: number;
  color: string;
  strokeWidth?: number;
  /** The thick −, + and tick of the large counters (PWA RoundBtn large, PickRow). */
  heavy?: boolean;
}) {
  const mapColor = useThemeColor();
  color = mapColor(color);
  const common = {
    stroke: color,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {name === 'grid' && (
        <>
          <Rect x="3" y="3" width="7" height="7" rx="1.5" {...common} />
          <Rect x="14" y="3" width="7" height="7" rx="1.5" {...common} />
          <Rect x="3" y="14" width="7" height="7" rx="1.5" {...common} />
          <Rect x="14" y="14" width="7" height="7" rx="1.5" {...common} />
        </>
      )}
      {name === 'menu' && <Path d="M4 6h16M4 12h16M4 18h10" {...common} />}
      {name === 'list' && <Path d="M8 6h12M8 12h12M8 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01" {...common} />}
      {name === 'user' && (
        <>
          <Circle cx="12" cy="8" r="4" {...common} />
          <Path d="M4 21c0-4 4-6 8-6s8 2 8 6" {...common} />
        </>
      )}
      {name === 'cart' && (
        <>
          <Path d="M3 4h2l2.4 12.3a1 1 0 0 0 1 .7h8.7a1 1 0 0 0 1-.8L21 8H6" {...common} />
          <Circle cx="9" cy="20" r="1.4" {...common} />
          <Circle cx="18" cy="20" r="1.4" {...common} />
        </>
      )}
      {name === 'search' && (
        <>
          <Circle cx="11" cy="11" r="7" {...common} />
          <Path d="m20 20-3-3" {...common} />
        </>
      )}
      {name === 'chevronDown' && <Path d="m6 9 6 6 6-6" {...common} strokeWidth={2} />}
      {name === 'chevronLeft' && <Path d="m15 18-6-6 6-6" {...common} strokeWidth={2} />}
      {name === 'chevronRight' && <Path d="m9 18 6-6-6-6" {...common} strokeWidth={2} />}
      {name === 'pencil' && <Path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" {...common} />}
      {name === 'move' && <Path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20" {...common} />}
      {name === 'trendUp' && <><Path d="M3 17l6-6 4 4 7-7" {...common} /><Path d="M17 8h4v4" {...common} /></>}
      {name === 'transfer' && <Path d="M16 3h5v5M21 3l-7 7M8 21H3v-5M3 21l7-7" {...common} />}
      {name === 'plus' && <Path d="M5 12h14M12 5v14" {...common} strokeWidth={heavy ? 3.4 : 2.4} />}
      {name === 'minus' && <Path d="M5 12h14" {...common} strokeWidth={heavy ? 3.4 : 2.4} />}
      {name === 'close' && <Path d="M18 6 6 18M6 6l12 12" {...common} strokeWidth={2} />}
      {name === 'bag' && (
        <>
          <Path d="M6 2 4 6v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6l-2-4Z" {...common} strokeWidth={2} />
          <Path d="M4 6h16M16 10a4 4 0 0 1-8 0" {...common} strokeWidth={2} />
        </>
      )}
      {name === 'clock' && (
        <>
          <Circle cx="12" cy="12" r="9" {...common} strokeWidth={2} />
          <Path d="M12 7v5l3 2" {...common} strokeWidth={2} />
        </>
      )}
      {name === 'lock' && (
        <>
          <Rect x="4" y="11" width="16" height="10" rx="2" {...common} />
          <Path d="M8 11V7a4 4 0 0 1 8 0v4" {...common} />
        </>
      )}
      {name === 'info' && (
        <>
          <Circle cx="12" cy="12" r="9" {...common} strokeWidth={2} />
          <Path d="M12 16v-4M12 8h.01" {...common} strokeWidth={2} />
        </>
      )}
      {name === 'refresh' && (
        <Path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" {...common} strokeWidth={2} />
      )}
      {name === 'rotateCcw' && (
        <>
          <Path d="M3 7v6h6" {...common} strokeWidth={2} />
          <Path d="M3 13a9 9 0 1 0 3-7.7L3 8" {...common} strokeWidth={2} />
        </>
      )}
      {name === 'undoAction' && (
        <Path
          d="M13.8 7.8H8.2m0 0 2.45-2.45M8.2 7.8l2.45 2.45M8.65 7.8h5.65a4.65 4.65 0 1 1 0 9.3h-3.4"
          {...common}
          strokeWidth={2.35}
        />
      )}
      {name === 'check' && <Path d="M20 6 9 17l-5-5" {...common} strokeWidth={heavy ? 3 : 2.5} />}
      {name === 'trash' && (
        <>
          <Path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" {...common} strokeWidth={2} />
          <Path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" {...common} strokeWidth={2} />
        </>
      )}
      {name === 'qr' && (
        <>
          <Rect x="3" y="3" width="7" height="7" rx="1" {...common} strokeWidth={2} />
          <Rect x="14" y="3" width="7" height="7" rx="1" {...common} strokeWidth={2} />
          <Rect x="3" y="14" width="7" height="7" rx="1" {...common} strokeWidth={2} />
          <Path d="M14 14h3v3M21 14v3M17 21h4M14 18v3" {...common} strokeWidth={2} />
        </>
      )}
      {name === 'radio' && (
        <>
          <Path d="M10.5 3.5h3M12 3.5v3.25" {...common} strokeWidth={2} />
          <Rect x="7" y="6.5" width="10" height="14" rx="2.25" {...common} strokeWidth={2} />
          <Circle cx="12" cy="10.3" r="0.9" fill={color} />
          <Path d="M10 13.3h4M10 15.8h4M10 18.3h4" {...common} strokeWidth={1.75} />
        </>
      )}
      {name === 'power' && (
        <>
          <Path d="M12 2v10" {...common} strokeWidth={2.2} />
          <Path d="M6.4 6.6a8 8 0 1 0 11.2 0" {...common} strokeWidth={2.2} />
        </>
      )}
      {name === 'chart' && (
        <>
          <Path d="M3 3v18h18" {...common} strokeWidth={2} />
          <Path d="M7 15v3M12 10v8M17 6v12" {...common} strokeWidth={2.4} />
        </>
      )}
      {name === 'eye' && (
        <>
          <Path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" {...common} strokeWidth={2} />
          <Circle cx="12" cy="12" r="3" {...common} strokeWidth={2} />
        </>
      )}
      {name === 'speaker' && (
        <>
          <Path d="M11 5 6 9H3v6h3l5 4V5Z" {...common} strokeWidth={2} />
          <Path d="M15.5 8.5a5 5 0 0 1 0 7" {...common} strokeWidth={2} />
          <Path d="M18.5 5.5a9 9 0 0 1 0 13" {...common} strokeWidth={2} />
        </>
      )}
      {name === 'dotsVertical' && (
        <>
          <Circle cx="12" cy="5" r="1.6" fill={color} />
          <Circle cx="12" cy="12" r="1.6" fill={color} />
          <Circle cx="12" cy="19" r="1.6" fill={color} />
        </>
      )}
      {name === 'adminStats' && <><Path d="M3 3v18h18" {...common} /><Path d="M7 14l3-3 3 3 5-6" {...common} /></>}
      {name === 'adminCheckCircle' && <><Circle cx="12" cy="12" r="9" {...common} /><Path d="M8 12l3 3 5-6" {...common} /></>}
      {name === 'adminOrders' && <><Rect x="4" y="3" width="16" height="18" rx="2" {...common} /><Path d="M8 8h8M8 12h8M8 16h5" {...common} /></>}
      {name === 'adminStaff' && <><Circle cx="9" cy="8" r="3.5" {...common} /><Path d="M2 21c0-3.5 3.5-5.5 7-5.5s7 2 7 5.5M17 8a3 3 0 0 1 0 6M22 21c0-2.5-1.5-4.2-3.5-5" {...common} /></>}
      {name === 'adminReconcile' && <><Path d="M9 11l3 3L22 4" {...common} /><Path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" {...common} /></>}
      {name === 'adminJournal' && <><Path d="M4 5a2 2 0 0 1 2-2h11a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2Z" {...common} /><Path d="M4 5a2 2 0 0 0 2 2h12M8 11h7M8 15h5" {...common} /></>}
      {name === 'adminSettings' && <><Circle cx="12" cy="12" r="3" {...common} /><Path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.2.62.78 1.05 1.43 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" {...common} /></>}
      {name === 'adminPrinter' && <><Path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" {...common} /><Rect x="6" y="14" width="12" height="8" rx="1" {...common} /></>}
      {name === 'export' && <Path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M12 15V3m-4 4 4-4 4 4" {...common} />}
      {name === 'adminWarehouse' && <><Path d="M3 21V8l9-5 9 5v13M3 21h18" {...common} /><Rect x="8" y="13" width="8" height="8" rx="1" {...common} /><Path d="M8 17h8" {...common} /></>}
      {name === 'adminMarketing' && <><Path d="M3 4a1 1 0 0 1 1-1h8l9 9a1.5 1.5 0 0 1 0 2l-7 7a1.5 1.5 0 0 1-2 0l-9-9z" {...common} /><Circle cx="8" cy="8" r="1.5" {...common} /></>}
      {name === 'adminApps' && <><Rect x={4} y={4} width={6.5} height={6.5} rx={1.5} {...common} /><Rect x={13.5} y={4} width={6.5} height={6.5} rx={1.5} {...common} /><Rect x={4} y={13.5} width={6.5} height={6.5} rx={1.5} {...common} /><Rect x={13.5} y={13.5} width={6.5} height={6.5} rx={1.5} {...common} /></>}
      {name === 'globe' && <><Circle cx="12" cy="12" r="9" {...common} /><Path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" {...common} /></>}
      {name === 'logout' && <><Path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" {...common} /><Path d="M16 17l5-5-5-5M21 12H9" {...common} /></>}
      {name === 'split' && <Path d="M12 21v-5a5 5 0 0 0-1.5-3.5L5 7m0 0h5M5 7v5m7 4a5 5 0 0 1 1.5-3.5L19 7m0 0h-5m5 0v5" {...common} />}
      {name === 'cash' && <><Rect x="2" y="6" width="20" height="12" rx="2" {...common} /><Circle cx="12" cy="12" r="2.5" {...common} /><Path d="M6 12h.01M18 12h.01" {...common} /></>}
      {name === 'money' && <><Rect x="2" y="5" width="20" height="14" rx="2" {...common} /><Circle cx="12" cy="12" r="3" {...common} /></>}
      {name === 'card' && <><Rect x="2" y="5" width="20" height="14" rx="2" {...common} /><Path d="M2 10h20" {...common} /></>}
      {name === 'burger' && <Path d="M4 6h16M4 12h16M4 18h16" {...common} />}
      {name === 'columns' && <><Rect x="2" y="4" width="20" height="16" rx="1.5" {...common} /><Path d="M2 9h20M9 4v16M16 4v16" {...common} /></>}
      {name === 'import' && <Path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M12 3v12m-4-4 4 4 4-4" {...common} />}
      {name === 'ellipsis' && <Path d="M5 12h.01M12 12h.01M19 12h.01" {...common} strokeWidth={3.5} />}
    </Svg>
  );
}
