import React from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { swipeDirection, swipeThreshold } from '@/lib/swipe';

/**
 * Content that switches its section on a long horizontal swipe (src/lib/swipe.ts). While the finger moves the
 * content leans a little that way, so the swipe is felt before it counts. Vertical scrolling inside wins as soon
 * as the finger goes more down than across.
 */
export function SwipeSwitch({ onSwipe, enabled = true, style, children }: {
  /** 1: the finger went left to right; -1: right to left. */
  onSwipe: (direction: 1 | -1) => void;
  enabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const width = useSharedValue(0);
  const lean = useSharedValue(0);
  const onSwipeRef = React.useRef(onSwipe);
  onSwipeRef.current = onSwipe;
  const emit = React.useCallback((direction: 1 | -1) => onSwipeRef.current(direction), []);

  const pan = React.useMemo(() => Gesture.Pan()
    .enabled(enabled)
    .activeOffsetX([-22, 22])
    .failOffsetY([-14, 14])
    .onUpdate((event) => {
      'worklet';
      if (reduceMotion) return;
      const threshold = swipeThreshold(width.value);
      // Follows the finger at a quarter of its travel, up to 28 dp.
      lean.value = Math.max(-28, Math.min(28, event.translationX * 0.25)) * Math.min(1, Math.abs(event.translationX) / threshold);
    })
    .onEnd((event) => {
      'worklet';
      const direction = swipeDirection(event.translationX, event.velocityX, width.value);
      if (direction) runOnJS(emit)(direction);
    })
    .onFinalize(() => {
      'worklet';
      lean.value = withSpring(0, { damping: 22, stiffness: 260 });
    }), [emit, enabled, lean, reduceMotion, width]);

  const leaning = useAnimatedStyle(() => ({ transform: [{ translateX: lean.value }] }));
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[{ flex: 1 }, style, leaning]} onLayout={(event) => { width.value = event.nativeEvent.layout.width; }}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}
