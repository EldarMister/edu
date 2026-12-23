import type { CSSProperties } from 'react';
import { View } from 'react-native';
import { Glass as Optics } from 'glisse';
import { useColors } from '@/settings';
import { BarGlass } from './BarGlass';
import type { GlassProps } from './Glass.types';

/** `shine` — the light along the edge, `volume` — the light inside: the glass is thicker towards its rim. */
const LIGHT = { shine: 0.9, volume: 'inset 0 -5px 9px -5px rgba(0,0,0,0.13), inset 0 5px 9px -6px rgba(0,0,0,0.06)' };
const DARK = { shine: 0.42, volume: 'inset 0 7px 12px -8px rgba(255,255,255,0.3), inset 0 -6px 12px -8px rgba(255,255,255,0.14)' };

/** The same glass for the browser, by glisse: it bends the live page at the rim and splits the light there. */
export function Glass(props: GlassProps) {
  return props.bar ? <BarGlass {...props} /> : <Clear {...props} />;
}

function Clear({ radius, style, contentStyle, calm, dense, children }: GlassProps) {
  const colors = useColors();
  const { shine, volume } = colors.dark ? DARK : LIGHT;
  const layer: CSSProperties = { position: 'absolute', inset: 0, borderRadius: radius, pointerEvents: 'none' };
  const look = {
    ...layer,
    '--lg-blur': calm || dense ? '12px' : '3px',
    '--lg-glass-clear': dense ? colors.glassDense : calm ? colors.glassCalm : colors.glass,
    '--lg-rim-shine': shine,
    '--lg-glass-bend': 3.4,
    '--lg-glass-dispersion': 1.8,
  } as CSSProperties;
  return (
    <View style={[{ borderRadius: radius, boxShadow: colors.glassShadow }, style]}>
      <Optics variant="clear" data-theme={colors.dark ? 'dark' : 'light'} style={look} />
      <div style={{ ...layer, boxShadow: volume }} />
      <View style={[{ flexGrow: 1 }, contentStyle]}>{children}</View>
    </View>
  );
}
