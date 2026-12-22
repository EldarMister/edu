import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

type IconProps = { color: string; size?: number };
const CHEVRONS = { up: 'm5 15 7-7 7 7', down: 'm5 9 7 7 7-7', left: 'm15 5-7 7 7 7', right: 'm9 5 7 7-7 7' };

function Glyph({ children, size, color, fill = false, stroke = 2 }: { children?: React.ReactNode; size: number; color: string; fill?: boolean; stroke?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? color : 'none'} stroke={fill ? 'none' : color}
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">{children}</Svg>
  );
}

export const Chevron = ({ direction, color, size = 26 }: IconProps & { direction: keyof typeof CHEVRONS }) =>
  <Glyph size={size} color={color}><Path d={CHEVRONS[direction]} /></Glyph>;
export const IconSearch = ({ color, size = 24 }: IconProps) => <Glyph size={size} color={color}><Circle cx={11} cy={11} r={7} /><Path d="m20 20-3.5-3.5" /></Glyph>;
export const IconBell = ({ color, size = 20 }: IconProps) => <Glyph size={size} color={color} fill><Path fill={color} d="M12 2a6 6 0 0 0-6 6v4.6L4.2 16a1 1 0 0 0 .9 1.5h13.8a1 1 0 0 0 .9-1.5L18 12.6V8a6 6 0 0 0-6-6Zm-2.5 17a2.5 2.5 0 0 0 5 0Z" /></Glyph>;
export const IconBars = ({ color, size = 24 }: IconProps) => <Glyph size={size} color={color}><Path d="M4 6h16M4 12h16M4 18h16" /></Glyph>;
export const IconLock = ({ color, size = 22 }: IconProps) => <Glyph size={size} color={color} fill><Path fill={color} d="M7 10V7a5 5 0 0 1 10 0v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Zm2.5 0h5V7a2.5 2.5 0 0 0-5 0Z" /></Glyph>;
export const IconPlus = ({ color, size = 24 }: IconProps) => <Glyph size={size} color={color}><Path d="M12 5v14M5 12h14" /></Glyph>;
export const IconClose = ({ color, size = 26 }: IconProps) => <Glyph size={size} color={color}><Path d="M6 6l12 12M18 6 6 18" /></Glyph>;
export const IconShift = ({ color, size = 20 }: IconProps) => <Glyph size={size} color={color}><Path d="M12 4 4 12h4v7h8v-7h4Z" /></Glyph>;
export const IconBackspace = ({ color, size = 30 }: IconProps) => <Glyph size={size} color={color}><Path d="M21 12H5m0 0 5-5m-5 5 5 5" /></Glyph>;
export const IconReceipt = ({ color, size = 16 }: IconProps) => <Glyph size={size} color={color} fill><Path fill={color} d="M6 2h9l4 4v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm8 1.5V7h3.5Z" /></Glyph>;
export const IconTrash = ({ color, size = 19 }: IconProps) => <Glyph size={size} color={color} stroke={1.7}><Path d="M4.5 6.5h15M9.5 6.5V4.8c0-.4.3-.8.8-.8h3.4c.5 0 .8.4.8.8v1.7M6.5 6.5l.9 12.6c.1.8.7 1.4 1.5 1.4h6.2c.8 0 1.4-.6 1.5-1.4l.9-12.6" /></Glyph>;
export const IconGuestAdd = ({ color, size = 22 }: IconProps) => <Glyph size={size} color={color}><Circle cx={9} cy={8} r={4} /><Path d="M2 21a7 7 0 0 1 14 0M19 8v6m-3-3h6" /></Glyph>;
export const IconPencil = ({ color, size = 15 }: IconProps) => <Glyph size={size} color={color} fill><Path fill={color} d="m4 16.5 9.8-9.8 3.5 3.5L7.5 20H4Zm11.2-11.2 1.6-1.6a1.5 1.5 0 0 1 2.1 0l1.4 1.4a1.5 1.5 0 0 1 0 2.1l-1.6 1.6Z" /></Glyph>;
