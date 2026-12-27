import * as React from 'react';
import { View } from 'react-native-web';
type End = { x: number; y: number } | [number, number];
const read = (p: End | undefined, fallback: { x: number; y: number }) => !p ? fallback : Array.isArray(p) ? { x: p[0], y: p[1] } : p;
export function LinearGradient({ colors, locations, start, end, style, ...props }: { colors: string[]; locations?: number[]; start?: End; end?: End; style?: object } & Record<string, unknown>) {
  const a = read(start, { x: .5, y: 0 }), b = read(end, { x: .5, y: 1 }), angle = Math.atan2(b.x - a.x, -(b.y - a.y)) * 180 / Math.PI;
  const stops = colors.map((color, i) => `${color} ${((locations?.[i] ?? i / Math.max(1, colors.length - 1)) * 100).toFixed(2)}%`).join(', ');
  return <View {...props} style={[style, { backgroundImage: `linear-gradient(${angle}deg, ${stops})` }]}/>;
}
