import { useEffect } from 'react';
import Animated, { interpolateColor, ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { makeStyles, useColors } from '@/settings';

const TRAVEL = 20;

/** Only the look: the row it stands in is the switch. */
export function Toggle({ on }: { on: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const at = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    at.value = withSpring(on ? 1 : 0, { damping: 20, stiffness: 300, mass: 0.7, overshootClamping: true, reduceMotion: ReduceMotion.System });
  }, [on, at]);
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(at.value, [0, 1], [colors.line, colors.text]) }));
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * TRAVEL }] }));
  return (
    <Animated.View style={[styles.track, track]}>
      <Animated.View style={[styles.knob, knob]} />
    </Animated.View>
  );
}

const useStyles = makeStyles((colors) => ({
  track: { width: 50, height: 30, borderRadius: 15, padding: 3 },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.page },
}));
