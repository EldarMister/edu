import { useId, useState } from 'react';
import { View } from 'react-native';
import { useColors } from '@/settings';
import type { GlassProps } from './Glass.types';

/** Width of the rim that bends the page, in px. */
const RIM = 18;
/** The middle is blurred so that the label on it reads; the rim stays sharp. */
const CALM = 5;

/**
 * `bend` — how far the rim bends the page, in px; `split` — red, green and blue bend a little differently, as in a prism.
 * White text on black splits into neon, so the dark glass is gentler.
 */
const LIGHT = {
  bend: 62, split: [1, 0.92, 0.84], blur: 0.6, saturate: 1.5,
  fill: 'linear-gradient(150deg, rgba(255,255,255,0.3), rgba(255,255,255,0.18) 45%, rgba(255,255,255,0.24))',
  shade: 'inset 0 0 0 0.5px rgba(0,0,0,0.08), inset 0 -5px 9px -5px rgba(0,0,0,0.13), inset 0 5px 9px -6px rgba(0,0,0,0.07)',
  edge: 'linear-gradient(135deg, #fff, rgba(255,255,255,0.25) 32%, rgba(0,0,0,0.05) 52%, rgba(255,255,255,0.35) 70%, #fff)',
};
const DARK = {
  bend: 52, split: [1, 0.96, 0.92], blur: 1.6, saturate: 1.1,
  fill: 'linear-gradient(150deg, rgba(255,255,255,0.13), rgba(255,255,255,0.07) 45%, rgba(255,255,255,0.1))',
  shade: 'inset 0 7px 12px -8px rgba(255,255,255,0.26), inset 0 -6px 12px -8px rgba(255,255,255,0.14)',
  edge: 'linear-gradient(135deg, rgba(255,255,255,0.6), rgba(255,255,255,0.1) 32%, rgba(255,255,255,0.05) 55%, rgba(255,255,255,0.14) 72%, rgba(255,255,255,0.42))',
};

// Only Chromium can run an SVG filter on the backdrop; other browsers get blur.
const bends = typeof navigator !== 'undefined' && /Chrome\//.test(navigator.userAgent);

/**
 * Browser only: the glass of the tab bar and the switches. An SVG displacement map bends the page at the rim much harder
 * than the buttons do, CSS draws the light on it.
 */
export function BarGlass({ radius, style, contentStyle, children }: GlassProps) {
  const colors = useColors();
  const { bend, split, blur, saturate, fill, shade, edge } = colors.dark ? DARK : LIGHT;
  const id = `glass${useId().replace(/\W/g, '')}`;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { width, height } = size;
  const map = bends && width ? rimMap(width, height, radius) : null;
  return (
    <View
      style={[{ borderRadius: radius, boxShadow: colors.glassShadow }, style]}
      onLayout={({ nativeEvent: { layout } }) => {
        const next = { width: Math.round(layout.width), height: Math.round(layout.height) };
        // A hidden tab measures zero: keep the last size, so that nothing is redrawn when it comes back.
        if (next.width && (next.width !== width || next.height !== height)) setSize(next);
      }}
    >
      {map ? (
        <svg width={0} height={0} style={{ position: 'absolute' }} aria-hidden>
          <filter id={id} x={0} y={0} width={width} height={height} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
            <feImage href={map.bend} x={0} y={0} width={width} height={height} preserveAspectRatio="none" result="rim" />
            <feImage href={map.middle} x={0} y={0} width={width} height={height} preserveAspectRatio="none" result="middle" />
            {split.map((part, i) => [
              <feDisplacementMap key={`bend${i}`} in="SourceGraphic" in2="rim" scale={bend * part} xChannelSelector="R" yChannelSelector="G" />,
              <feColorMatrix key={`keep${i}`} values={`${only(0, i)} ${only(1, i)} ${only(2, i)} 0 0 0 1 0`} result={`light${i}`} />,
            ])}
            <feBlend in="light0" in2="light1" mode="screen" result="two" />
            <feBlend in="two" in2="light2" mode="screen" result="bent" />
            <feGaussianBlur in="bent" stdDeviation={CALM} />
            <feComposite in2="middle" operator="in" result="calm" />
            <feMerge><feMergeNode in="bent" /><feMergeNode in="calm" /></feMerge>
          </filter>
        </svg>
      ) : null}
      <div
        style={{
          position: 'absolute', inset: 0, borderRadius: radius, pointerEvents: 'none', background: fill, boxShadow: shade,
          backdropFilter: map ? `blur(${blur}px) url(#${id}) saturate(${saturate})` : `blur(6px) saturate(${saturate})`,
        }}
      />
      {/* The line of light along the edge: brightest where the light falls and where it leaves. */}
      <div
        style={{
          position: 'absolute', inset: 0, borderRadius: radius, pointerEvents: 'none', padding: 1.25, background: edge,
          mask: 'linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)',
        }}
      />
      <View style={[{ flexGrow: 1 }, contentStyle]}>{children}</View>
    </View>
  );
}

/** A row of the colour matrix that lets one channel through. */
const only = (row: number, channel: number) => (row === channel ? [0, 1, 2].map((i) => (i === row ? 1 : 0)).join(' ') : '0 0 0') + ' 0 0';

/** Glass comes in a handful of sizes; each map is drawn once. */
const maps = new Map<string, { bend: string; middle: string }>();

/**
 * `bend`: red and green say where each pixel takes its picture from — at the rim, from further inside.
 * `middle`: how much each pixel belongs to the middle of the glass.
 */
function rimMap(width: number, height: number, radius: number): { bend: string; middle: string } {
  const key = [width, height, radius].join();
  const ready = maps.get(key);
  if (ready) return ready;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(width, height);
  const inside = context.createImageData(width, height);
  const r = Math.min(radius, width / 2, height / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [dx, dy] = [x + 0.5 - width / 2, y + 0.5 - height / 2];
      const [px, py] = [Math.abs(dx) - (width / 2 - r), Math.abs(dy) - (height / 2 - r)];
      const corner = Math.hypot(Math.max(px, 0), Math.max(py, 0));
      const depth = r - corner - Math.min(Math.max(px, py), 0);
      const t = Math.min(Math.max(1 - depth / RIM, 0), 1);
      const bend = 1 - Math.sqrt(1 - t * t);
      const [nx, ny] = corner > 0 ? [Math.max(px, 0) / corner, Math.max(py, 0) / corner] : px > py ? [1, 0] : [0, 1];
      const i = (y * width + x) * 4;
      image.data[i] = 128 - 127 * bend * nx * Math.sign(dx);
      image.data[i + 1] = 128 - 127 * bend * ny * Math.sign(dy);
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
      inside.data[i + 3] = 255 * Math.min(Math.max((depth - RIM * 0.3) / (RIM * 0.6), 0), 1);
    }
  }
  const save = (data: ImageData) => {
    context.putImageData(data, 0, 0);
    return canvas.toDataURL();
  };
  const made = { bend: save(image), middle: save(inside) };
  maps.set(key, made);
  return made;
}
