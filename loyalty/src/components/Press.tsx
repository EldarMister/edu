import { useCallback, useId, useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { useColors } from '@/settings';
import { Glass } from './Glass';

const DOWN = { mass: 1, damping: 26, stiffness: 620, reduceMotion: ReduceMotion.System };
/** Overshoots a little: the button wobbles back like a drop. */
const UP = { mass: 1, damping: 11, stiffness: 300, reduceMotion: ReduceMotion.System };

/** `pressed` runs from 0 to 1 while a finger is on the button. */
function usePress() {
  const pressed = useSharedValue(0);
  return {
    pressed,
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
  const { pressed, onPressIn, onPressOut } = usePress();
  const scaled = useAnimatedStyle(() => ({ transform: [{ scale: 1 + pressed.value * by }] }));
  return (
    <Animated.View style={[box, scaled]}>
      <Pressable accessibilityRole="button" {...props} onPressIn={onPressIn} onPressOut={onPressOut} style={style}>{children}</Pressable>
    </Animated.View>
  );
}

/** How many px the longer side of a glass button gains under the finger, and how far the finger can pull the button. */
const SWELL = 10;
const PULL = 8;
/** Across the light under the finger. */
const SPOT = 150;

/**
 * A glass button: it swells under the finger, lights up where it is touched, and while the finger wanders it stretches
 * after it like a drop. The stretch is that of glisse (`usePress` in its sources), and through it of iOS 26.
 */
export function GlassButton({ radius, label, bar, calm, style, contentStyle, children, ...props }: Props & {
  radius: number;
  label: string;
  /** Stands beside the tab bar and is made of the same glass. */
  bar?: boolean;
  /** Stands on a photo: denser, so that the sign on it is seen over any. */
  calm?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const { drop } = useColors();
  const id = `spot${useId().replace(/\W/g, '')}`;
  const { pressed, onPressIn, onPressOut } = usePress();
  const size = useSharedValue({ width: 1, height: 1 });
  const start = useSharedValue({ x: 0, y: 0 });
  const finger = useSharedValue({ x: 0, y: 0 });
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);

  const letGo = useCallback(() => {
    'worklet';
    dx.value = withSpring(0, UP);
    dy.value = withSpring(0, UP);
  }, [dx, dy]);
  // Never becomes active, only watches: the press itself stays with Pressable.
  const watch = useMemo(() => Gesture.Manual()
    .onTouchesDown((e) => {
      const { x, y } = e.allTouches[0]!;
      start.value = { x, y };
      finger.value = { x, y };
    })
    .onTouchesMove((e) => {
      const { x, y } = e.allTouches[0]!;
      finger.value = { x, y };
      dx.value = withSpring(x - start.value.x, DOWN);
      dy.value = withSpring(y - start.value.y, DOWN);
    })
    // On a phone a gesture that never became active is not finalized when the finger goes up: it has to be let go here.
    .onTouchesUp(letGo)
    .onTouchesCancelled(letGo)
    .onFinalize(letGo), [dx, dy, finger, letGo, start]);

  const shape = useAnimatedStyle(() => {
    const { width, height } = size.value;
    const aspect = width / height;
    // A wide button gives way sideways less than a round one.
    const [x, y] = [dx.value / aspect, dy.value];
    const way = Math.hypot(x, y);
    const rubber = 1 - 1 / (1 + way / height / (5 * aspect));
    const [nx, ny] = way > 0.5 ? [x / way, y / way] : [0, 0];
    const longer = 1 + (PULL / height) * rubber * Math.abs(Math.abs(nx) - Math.abs(ny));
    const along = Math.abs(nx) > Math.abs(ny);
    const swell = 1 + (SWELL / Math.max(width, height)) * pressed.value;
    return {
      transform: [
        { translateX: nx * PULL * rubber },
        { translateY: ny * PULL * rubber },
        { scaleX: swell * (along ? longer : 1 / longer) },
        { scaleY: swell * (along ? 1 / longer : longer) },
      ],
    };
  });
  const lit = useAnimatedStyle(() => ({ opacity: Math.min(Math.max(pressed.value, 0), 1) }));
  const spot = useAnimatedStyle(() => ({
    transform: [{ translateX: finger.value.x - SPOT / 2 }, { translateY: finger.value.y - SPOT / 2 }],
  }));

  return (
    <GestureDetector gesture={watch}>
      <Animated.View style={[style, shape]} onLayout={({ nativeEvent: { layout } }) => { size.value = { width: layout.width || 1, height: layout.height || 1 }; }}>
        <Glass bar={bar} calm={calm} radius={radius} style={styles.fill}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.light, { borderRadius: radius, backgroundColor: drop }, lit]}>
            <Animated.View style={[styles.spot, spot]}>
              <Svg width={SPOT} height={SPOT}>
                <Defs>
                  <RadialGradient id={id} cx="50%" cy="50%" r="50%">
                    <Stop offset={0} stopColor="#FFFFFF" stopOpacity={0.24} />
                    <Stop offset={1} stopColor="#FFFFFF" stopOpacity={0} />
                  </RadialGradient>
                </Defs>
                <Circle cx={SPOT / 2} cy={SPOT / 2} r={SPOT / 2} fill={`url(#${id})`} />
              </Svg>
            </Animated.View>
          </Animated.View>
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
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: { flexGrow: 1 },
  light: { pointerEvents: 'none', overflow: 'hidden' },
  spot: { position: 'absolute', left: 0, top: 0, width: SPOT, height: SPOT },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
});
