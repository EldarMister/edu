import React from 'react';
import { StyleSheet, type LayoutChangeEvent, type ScrollViewProps, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { useThemedStyle } from '@/theme';

const iconMoves = {
  hop: {
    offsets: [0, 0.36, 0.67, 0.83, 1],
    y: [0, -9, 1, -3, 0], xScale: [1, 1.08, 1.2, 1.04, 1], yScale: [1, 1.12, 0.83, 1.04, 1],
  },
  turn: {
    offsets: [0, 0.53, 0.87, 1], turn: [0, 220, 380, 360], xScale: [1, 1.23, 1.07, 1],
  },
  pop: {
    offsets: [0, 0.44, 0.75, 1], y: [0, -3, 0, 0], xScale: [0.78, 1.27, 0.95, 1],
  },
  wave: {
    offsets: [0, 0.27, 0.55, 0.78, 1], y: [0, -3, -2, 0, 0],
    rotate: [0, -22, 17, -8, 0], xScale: [1, 1.13, 1.1, 1, 1],
  },
} satisfies Record<string, {
  offsets: number[]; y?: number[]; rotate?: number[]; turn?: number[]; xScale: number[]; yScale?: number[];
}>;

export type SlidingTabMotion = keyof typeof iconMoves;

/** PWA tab icon keyframes share a single 570ms easing curve. */
export function SlidingTabIcon({ motion, active, children }: {
  motion: SlidingTabMotion; active: boolean; children: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(1);
  const previous = React.useRef(active);
  React.useEffect(() => {
    const selected = active && !previous.current;
    previous.current = active;
    if (selected && !reduced) {
      progress.value = 0;
      progress.value = withTiming(1, { duration: 570, easing: Easing.bezier(0.26, 0.75, 0.32, 1) });
    } else if (!active || reduced) {
      cancelAnimation(progress);
      progress.value = 1;
    }
  }, [active, motion, progress, reduced]);
  const frames: (typeof iconMoves)[SlidingTabMotion] & {
    y?: number[]; rotate?: number[]; turn?: number[]; yScale?: number[];
  } = iconMoves[motion];
  const style = useAnimatedStyle(() => {
    const position = progress.value;
    const scaleX = interpolate(position, frames.offsets, frames.xScale);
    return { transform: [
      { perspective: 100 },
      { translateY: frames.y ? interpolate(position, frames.offsets, frames.y) : 0 },
      { rotate: frames.rotate ? interpolate(position, frames.offsets, frames.rotate) + 'deg' : '0deg' },
      { rotateY: frames.turn ? interpolate(position, frames.offsets, frames.turn) + 'deg' : '0deg' },
      { scaleX },
      { scaleY: frames.yScale ? interpolate(position, frames.offsets, frames.yScale) : scaleX },
    ] };
  });
  return <Animated.View style={style}>{children}</Animated.View>;
}

export type SlidingTabItem<T extends string> = {
  key: T;
  label: string;
  icon?: React.ReactNode;
  motion?: SlidingTabMotion;
  /** Счётчик/бейдж справа от подписи (PWA `accessory`). */
  accessory?: React.ReactNode | ((active: boolean) => React.ReactNode);
};

type Slot = { center: number; width: number; top: number; height: number };

/**
 * Порт PWA components/SlidingTabs: пилюля активной вкладки пружинит к новой
 * вкладке (та же физика 330/27, растяжение по скорости), а при `draggable`
 * её можно утащить пальцем на соседнюю вкладку — отпускание выбирает ближайшую.
 */
export function SlidingTabs<T extends string>({
  items,
  value,
  onChange,
  label,
  draggable = false,
  pressed = false,
  gap = 8,
  style,
  pillStyle,
  itemStyle,
  textStyle,
  translate = true,
  scroll,
}: {
  items: readonly SlidingTabItem<T>[];
  value: T | null;
  onChange: (value: T) => void;
  label: string;
  draggable?: boolean;
  pressed?: boolean;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  pillStyle: StyleProp<ViewStyle>;
  itemStyle: (active: boolean) => StyleProp<ViewStyle>;
  textStyle: (active: boolean) => StyleProp<TextStyle>;
  translate?: boolean;
  scroll?: Pick<ScrollViewProps, 'style' | 'contentContainerStyle' | 'keyboardShouldPersistTaps'>;
}) {
  const reduceMotion = useReducedMotion();
  const activeIndex = items.findIndex((item) => item.key === value);
  const slots = React.useRef<(Slot | undefined)[]>([]);
  const suppressPress = React.useRef(false);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  const itemsRef = React.useRef(items);
  itemsRef.current = items;

  // Physics state lives on the UI thread, like the PWA requestAnimationFrame loop.
  const trackWidth = useSharedValue(0);
  const viewportWidth = useSharedValue(0);
  const centers = useSharedValue<number[]>([]);
  const targetCenter = useSharedValue(0);
  const targetWidth = useSharedValue(0);
  const targetTop = useSharedValue(0);
  const targetHeight = useSharedValue(0);
  const center = useSharedValue(0);
  const width = useSharedValue(0);
  const velocity = useSharedValue(0);
  const compression = useSharedValue(1);
  const initialized = useSharedValue(false);
  const visible = useSharedValue(false);
  const running = useSharedValue(false);
  const direct = useSharedValue(reduceMotion);
  const dragging = useSharedValue(false);
  const dragMoved = useSharedValue(false);
  const dragStart = useSharedValue(0);
  const dragStartY = useSharedValue(0);
  const dragStartAt = useSharedValue(0);
  const dragOrigin = useSharedValue(0);
  React.useEffect(() => { direct.value = reduceMotion; }, [direct, reduceMotion]);

  // Stable worklet: re-registering the frame callback on every render (clock ticks) is wasteful.
  const tick = React.useCallback((info: { timeSincePreviousFrame: number | null }) => {
    'worklet';
    if (!running.value) return;
    const step = Math.min(0.024, Math.max(0.001, (info.timeSincePreviousFrame ?? 16) / 1000));
    const instant = direct.value;
    const squeeze = dragging.value && !instant ? 0.83 : 1;
    velocity.value = instant ? 0 : velocity.value + ((targetCenter.value - center.value) * 330 - velocity.value * 27) * step;
    center.value = instant ? targetCenter.value : center.value + velocity.value * step;
    const mix = instant ? 1 : 1 - Math.exp(-19 * step);
    width.value += (targetWidth.value - width.value) * mix;
    compression.value += (squeeze - compression.value) * mix;
    const settled = instant || (Math.abs(targetCenter.value - center.value) < 0.12 && Math.abs(velocity.value) < 2
      && Math.abs(targetWidth.value - width.value) < 0.2 && Math.abs(squeeze - compression.value) < 0.004);
    if (settled) {
      center.value = targetCenter.value;
      width.value = targetWidth.value;
      compression.value = squeeze;
      velocity.value = 0;
      if (!dragging.value) {
        running.value = false;
        runOnJS(pause)();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const frame = useFrameCallback(tick, false);

  function pause() {
    if (!running.value) frame.setActive(false);
  }

  function kick() {
    running.value = true;
    frame.setActive(true);
  }

  const moveTo = React.useCallback((slot: Slot | undefined) => {
    if (!slot || trackWidth.value <= 0) {
      // Like PWA: a pill that disappears reappears in place instead of sliding in.
      visible.value = false;
      initialized.value = false;
      running.value = false;
      return;
    }
    targetCenter.value = slot.center;
    targetWidth.value = slot.width;
    targetTop.value = slot.top;
    targetHeight.value = slot.height;
    visible.value = true;
    if (!initialized.value) {
      initialized.value = true;
      center.value = slot.center;
      width.value = slot.width;
      compression.value = 1;
      velocity.value = 0;
      return;
    }
    kick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sync = React.useCallback(() => {
    centers.value = slots.current.map((slot) => slot?.center ?? 0);
    if (!dragging.value) moveTo(activeIndex >= 0 ? slots.current[activeIndex] : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, moveTo]);

  React.useEffect(() => {
    dragging.value = false;
    sync();
  }, [sync]);

  const onSlotLayout = (index: number) => (event: LayoutChangeEvent) => {
    const { x, y, width: w, height: h } = event.nativeEvent.layout;
    const previous = slots.current[index];
    if (previous && previous.center === x + w / 2 && previous.width === w && previous.top === y && previous.height === h) return;
    slots.current[index] = { center: x + w / 2, width: w, top: y, height: h };
    sync();
  };

  const finishDrag = (nearest: number) => {
    setTimeout(() => { suppressPress.current = false; }, 350);
    const item = itemsRef.current[nearest];
    if (item && nearest !== activeIndex) onChangeRef.current(item.key);
    else moveTo(slots.current[activeIndex]);
  };
  const beginDrag = () => {
    suppressPress.current = true;
    kick();
  };

  const pan = Gesture.Pan()
    .enabled(draggable && activeIndex >= 0)
    .manualActivation(true)
    .onTouchesDown((event, state) => {
      'worklet';
      const touch = event.allTouches[0];
      const half = (width.value * compression.value) / 2;
      if (!touch || !visible.value || touch.x < center.value - half || touch.x > center.value + half
        || touch.y < targetTop.value || touch.y > targetTop.value + targetHeight.value) {
        state.fail();
        return;
      }
      dragStart.value = touch.x;
      dragStartY.value = touch.y;
      dragStartAt.value = Date.now();
      dragOrigin.value = center.value;
      dragMoved.value = false;
    })
    .onTouchesMove((event, state) => {
      'worklet';
      const touch = event.allTouches[0];
      if (!touch) return;
      const distance = touch.x - dragStart.value;
      if (!dragMoved.value) {
        const horizontal = Math.abs(distance);
        const vertical = Math.abs(touch.y - dragStartY.value);
        if (Math.max(horizontal, vertical) < 6) return;
        // A swipe scrolls overflowing tabs. Holding the active pill before moving drags it.
        const overflow = viewportWidth.value > 0 && trackWidth.value > viewportWidth.value + 1;
        if (vertical >= horizontal || (overflow && Date.now() - dragStartAt.value < 220)) {
          state.fail();
          return;
        }
        dragMoved.value = true;
        dragging.value = true;
        state.activate();
        runOnJS(beginDrag)();
      }
      const list = centers.value;
      if (!list.length) return;
      targetCenter.value = Math.min(list[list.length - 1], Math.max(list[0], dragOrigin.value + distance));
    })
    .onTouchesUp((_event, state) => {
      'worklet';
      if (!dragMoved.value) state.fail();
      else state.end();
    })
    .onFinalize((_event, success) => {
      'worklet';
      if (!dragging.value) return;
      dragging.value = false;
      const list = centers.value;
      let nearest = 0;
      for (let index = 1; index < list.length; index++) {
        if (Math.abs(list[index] - targetCenter.value) < Math.abs(list[nearest] - targetCenter.value)) nearest = index;
      }
      runOnJS(finishDrag)(success ? nearest : -1);
    });

  const animatedPill = useAnimatedStyle(() => {
    const tw = Math.max(1, targetWidth.value);
    const moving = dragging.value && !dragMoved.value;
    const stretch = moving ? 0 : Math.min(width.value * 0.58,
      Math.abs(targetCenter.value - center.value) * 0.22 + Math.abs(velocity.value) * 0.026);
    const painted = Math.min(trackWidth.value || tw, width.value * compression.value + stretch);
    const left = Math.min(Math.max(0, center.value + Math.sign(velocity.value) * stretch * 0.18 - painted / 2),
      Math.max(0, trackWidth.value - painted));
    const heightScale = compression.value - (width.value > 0 ? (stretch / width.value) * 0.17 : 0);
    return {
      opacity: visible.value ? 1 : 0,
      width: tw,
      height: targetHeight.value,
      transform: [
        { translateX: left + (painted - tw) / 2 },
        { translateY: targetTop.value },
        { scaleX: painted / tw },
        { scaleY: heightScale },
      ],
    };
  });

  const themedPill = useThemedStyle(pillStyle);

  const row = (
    <GestureDetector gesture={pan}>
      <View
        accessibilityRole="tablist"
        accessibilityLabel={label}
        style={[styles.row, { gap }, style]}
        onLayout={(event) => {
          trackWidth.value = event.nativeEvent.layout.width;
          sync();
        }}
      >
        <Animated.View pointerEvents="none" style={[styles.pill, themedPill, animatedPill]} />
        {items.map((item, index) => {
          const active = index === activeIndex;
          const accessory = typeof item.accessory === 'function' ? item.accessory(active) : item.accessory;
          return (
            <FastPressable
              key={item.key}
              onLayout={onSlotLayout(index)}
              accessibilityRole={pressed ? 'togglebutton' : 'tab'}
              accessibilityState={pressed ? { checked: active } : { selected: active }}
              accessibilityLabel={item.label}
              onPressIn={() => { suppressPress.current = false; }}
              onPress={() => {
                if (suppressPress.current) {
                  suppressPress.current = false;
                  return;
                }
                onChange(item.key);
              }}
              style={itemStyle(active)}
            >
              {item.icon && item.motion ? <SlidingTabIcon motion={item.motion} active={active}>{item.icon}</SlidingTabIcon> : item.icon}
              <Text style={textStyle(active)} translate={translate} numberOfLines={1}>{item.label}</Text>
              {accessory}
            </FastPressable>
          );
        })}
      </View>
    </GestureDetector>
  );
  if (!scroll) return row;
  const nativeScroll = Gesture.Native().requireExternalGestureToFail(pan);
  return (
    <GestureDetector gesture={nativeScroll}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} {...scroll}
        onLayout={(event) => { viewportWidth.value = event.nativeEvent.layout.width; }}>
        {row}
      </ScrollView>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  row: { position: 'relative', flexDirection: 'row', alignItems: 'center' },
  pill: { position: 'absolute', left: 0, top: 0 },
});
