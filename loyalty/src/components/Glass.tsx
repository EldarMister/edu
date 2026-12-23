import { useContext } from 'react';
import { Platform, View } from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import { useColors } from '@/settings';
import { OverMap, type GlassProps } from './Glass.types';

/**
 * Liquid glass for floating controls: the system material on iOS 26, a refracting shader on Android 13 and later, blur on
 * older phones. It bends the live page under it. The contents must stay inside: glass leaves itself out of what it
 * refracts, and anything beside it would show through as a double.
 *
 * No `legibilityFloor` here: on Android it is a dark veil, the thicker the lighter the page, and white glass turns grey.
 */
export function Glass({ radius, style, contentStyle, calm, dense, bar, children }: GlassProps) {
  const colors = useColors();
  const tint = dense ? colors.glassDense : calm ? colors.glassCalm : bar ? colors.glassBar : colors.glass;
  const plain = useContext(OverMap).overMap && Platform.OS === 'android';
  return (
    <View style={[{ borderRadius: radius, boxShadow: colors.glassShadow }, style]}>
      <LiquidGlassView
        variant="clear"
        borderRadius={radius}
        blurRadius={calm || dense ? 14 : 4}
        thickness={1.5}
        edgeReflectionStrength={colors.dark ? 0.55 : 1}
        interactive
        tintColor={plain ? colors.glassPlain : tint}
        paused={plain}
        style={[{ flexGrow: 1 }, contentStyle]}
      >
        {children}
      </LiquidGlassView>
    </View>
  );
}
