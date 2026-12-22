import type { ReactNode } from 'react';
import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  ReduceMotion, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useColors } from '@/settings';
import { Glass } from './Glass';

const DOWN = { mass: 1, damping: 26, stiffness: 620, reduceMotion: ReduceMotion.System };
/** Overshoots a little: the button wobbles back like a drop. */
const UP = { mass: 1, damping: 11, stiffness: 300, reduceMotion: ReduceMotion.System };

/** `by` — how much the button grows (or, below zero, gives in) under the finger. */
function usePress(by: number) {
  const pressed = useSharedValue(0);
  const scaled = useAnimatedStyle(() => ({ transform: [{ scale: 1 + pressed.value * by }] }));
  return {
    pressed,
    scaled,
    onPressIn: () => { pressed.value = withSpring(1, DOWN); },
    // Even the shortest tap is seen to the end before it is let go.
    onPressOut: () => {
      pressed.value = withSequence(withTiming(1, { duration: 70, reduceMotion: ReduceMotion.System }), withSpring(0, UP));
    },
  };
}

type Props = Omit<PressableProps, 'style' | 'children'> & { children?: ReactNode };

/** A solid button: it gives in under the finger and springs back. `box` places it, `style` is the button itself. */
export function Press({ by = -0.05, box, style, children, ...props }: Props & {
  by?: number;
  box?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
}) {
  const { scaled, onPressIn, onPressOut } = usePress(by);
  return (
    <Animated.View style={[box, scaled]}>
      <Pressable accessibilityRole="button" {...props} onPressIn={onPressIn} onPressOut={onPressOut} style={style}>{children}</Pressable>
    </Animated.View>
  );
}

/** A glass button: it swells under the finger and lights up from within. */
export function GlassButton({ radius, label, style, contentStyle, children, ...props }: Props & {
  radius: number;
  label: string;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const { drop } = useColors();
  const { pressed, scaled, onPressIn, onPressOut } = usePress(0.12);
  const glow = useAnimatedStyle(() => ({ opacity: Math.max(pressed.value, 0) }));
  return (
    <Animated.View style={[style, scaled]}>
      <Glass radius={radius} style={styles.fill}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.glow, { borderRadius: radius, backgroundColor: drop }, glow]} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          {...props}
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          style={[styles.content, contentStyle]}
        >
          {children}
        </Pressable>
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flexGrow: 1 },
  glow: { pointerEvents: 'none' },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
});
