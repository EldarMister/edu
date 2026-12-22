import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useColors } from '@/settings';

/** The page dissolves into its background at the edge of the screen, under the floating controls. `solid` — px that stay covered;
 * the glass above needs something to bend, so where there is only glass `strength` is low. */
export function Fade({ edge, height, solid = 0, strength = 1 }: { edge: 'top' | 'bottom'; height: number; solid?: number; strength?: number }) {
  const id = `fade${useId().replace(/\W/g, '')}`;
  const colors = useColors();
  const top = edge === 'top';
  return (
    <View style={[styles.place, { height }, top ? { top: 0 } : { bottom: 0 }]}>
      <Svg width="100%" height={height}>
        <Defs>
          <LinearGradient id={id} x1="0" x2="0" y1={top ? '0' : '1'} y2={top ? '1' : '0'}>
            <Stop offset={0} stopColor={colors.page} stopOpacity={0.96 * strength} />
            <Stop offset={solid / height} stopColor={colors.page} stopOpacity={0.9 * strength} />
            <Stop offset={(solid / height + 1) / 2} stopColor={colors.page} stopOpacity={0.4 * strength} />
            <Stop offset={1} stopColor={colors.page} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={height} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({ place: { position: 'absolute', left: 0, right: 0, pointerEvents: 'none' } });
