import { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import { makeStyles, useColors } from '@/settings';

/** From the back of the water to the front: how long a wave takes to turn round, where it starts, how far it lies aside and below. */
const LAYERS = [
  { turn: 36000, from: 12, aside: -0.42, below: 0 },
  { turn: -29000, from: 40, aside: 0.46, below: 0.02 },
  { turn: 25000, from: 33, aside: -0.2, below: 0.085 },
  { turn: -32000, from: 5, aside: 0.3, below: 0.13 },
  { turn: 22000, from: 20, aside: -0.34, below: 0.2 },
];
/** The rounder the square, the calmer the water. */
const ROUND = 0.37;
/** The water comes up in this time. */
const RISE = 1300;

/**
 * Water that stands in the lower part of the screen and rolls. A wave is a large square with very round corners turning
 * about its middle: only its upper edge is seen, and the passing corners are the crests. So nothing but transforms move,
 * and there are no pictures as large as the screen to keep in memory. `level` — where the water begins, 0 is the top;
 * `from` — where it comes up from, at first below the screen.
 */
export function Waves({ level, from = 1.1 }: { level: number; from?: number }) {
  const styles = useStyles();
  const { waves } = useColors();
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const side = Math.max(width * 2.3, height * 1.25);
  const depth = height * (from - level);

  const risen = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    risen.value = withTiming(1, { duration: RISE, easing: Easing.out(Easing.cubic) });
  }, [risen]);
  const water = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - risen.value) * depth }] }));

  return (
    <View style={styles.window} aria-hidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[StyleSheet.absoluteFill, water]}>
        {LAYERS.map((layer, i) => (
          <Wave
            key={layer.turn}
            turn={layer.turn}
            from={layer.from}
            still={still}
            style={{
              width: side,
              height: side,
              borderRadius: side * ROUND,
              left: (width - side) / 2 + layer.aside * width,
              top: height * (level + layer.below),
              borderColor: waves.edge,
              backgroundImage: `radial-gradient(circle, ${waves.colors[i]}00 44%, ${waves.colors[i]}${waves.slope} 60%, ${waves.colors[i]}${waves.crest} 74%)`,
            }}
          />
        ))}
      </Animated.View>
    </View>
  );
}

function Wave({ turn, from, still, style }: { turn: number; from: number; still: boolean; style: object }) {
  const styles = useStyles();
  const angle = useSharedValue(from);
  useEffect(() => {
    if (!still) angle.value = withRepeat(withTiming(from + Math.sign(turn) * 360, { duration: Math.abs(turn), easing: Easing.linear }), -1);
  }, [angle, from, still, turn]);
  const turned = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value}deg` }] }));
  return <Animated.View style={[styles.wave, style, turned]} />;
}

const useStyles = makeStyles(() => ({
  window: { ...StyleSheet.absoluteFill, overflow: 'hidden', pointerEvents: 'none' },
  wave: { position: 'absolute', borderWidth: 1 },
}));
