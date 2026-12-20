import React from 'react';
import { PixelRatio, StyleSheet, type LayoutChangeEvent, type ScrollViewProps, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { useThemedStyle } from '@/theme';
import { PILL_STRIP, pillStrip } from './slidingPill';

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

/** A row that scrolls (its own ScrollView, or one around it): a pill held at its edge scrolls it along, as in the PWA.
 *  `view` is kept by the scroller's onLayout/onScroll/onContentSizeChange. */
export type EdgeScroller = {
  ref: React.RefObject<{
    scrollTo: (options: { x: number; animated?: boolean }) => void;
    measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => void;
  } | null>;
  view: React.MutableRefObject<{ x: number; width: number; content?: number }>;
};
/** How near the scroller's edge the finger turns the row, and the fastest it turns, in dp per second. */
const EDGE_ZONE = 48;
const EDGE_SPEED = 720;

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
  onActiveSlot,
  edgeScroller,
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
  /** Where the active tab sits in the row (left edge and width), each time it is placed: lets a scrolling
   *  parent bring it into view. */
  onActiveSlot?: (slot: { left: number; width: number }) => void;
  /** The ScrollView the row sits in, when it is not the row's own (`scroll`). */
  edgeScroller?: EdgeScroller;
}) {
  const reduceMotion = useReducedMotion();
  const activeIndex = items.findIndex((item) => item.key === value);
  const slots = React.useRef<(Slot | undefined)[]>([]);
  const suppressPress = React.useRef(false);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  const itemsRef = React.useRef(items);
  itemsRef.current = items;
  const onActiveSlotRef = React.useRef(onActiveSlot);
  onActiveSlotRef.current = onActiveSlot;

  // Physics state lives on the UI thread, like the PWA requestAnimationFrame loop.
  const trackWidth = useSharedValue(0);
  // The JS copy decides whether the pill can be placed: a shared value written in onLayout is read back
  // asynchronously, so the first sync after layout could still see 0 and leave the pill hidden and undraggable.
  const trackWidthJs = React.useRef(0);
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
  const dragOrigin = useSharedValue(0);
  // The finger on screen, for scrolling the row while the pill is held at its edge.
  const fingerX = useSharedValue(0);
  const fingerStartX = useSharedValue(0);
  // Layout height of the pill's pieces: React sets it once per slot height, it never animates.
  const [pillHeight, setPillHeight] = React.useState(0);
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
    if (!slot || trackWidthJs.current <= 0) {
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
    setPillHeight((current) => current === slot.height ? current : slot.height);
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

  // A tab chosen elsewhere (a swipe across the content) may be scrolled out of a long row: bring it into view,
  // once per change of the active tab, so a row the user scrolled by hand is not pulled back on every layout.
  const scrollRef = React.useRef<React.ElementRef<typeof ScrollView>>(null);
  const scrollView = React.useRef<{ x: number; width: number; content?: number }>({ x: 0, width: 0 });
  const edgeScrollerRef = React.useRef(edgeScroller);
  edgeScrollerRef.current = edgeScroller;
  const edge = React.useRef<{ raf: number; time: number; from: number; to: number; x: number; scrollStart: number } | null>(null);
  const revealed = React.useRef(-1);
  const reveal = React.useCallback((slot: Slot) => {
    const left = slot.center - slot.width / 2;
    onActiveSlotRef.current?.({ left, width: slot.width });
    const view = scrollView.current;
    if (!view.width) return;
    if (left - 16 < view.x) scrollRef.current?.scrollTo({ x: Math.max(0, left - 16), animated: true });
    else if (left + slot.width + 16 > view.x + view.width) scrollRef.current?.scrollTo({ x: left + slot.width + 16 - view.width, animated: true });
  }, []);

  const sync = React.useCallback(() => {
    centers.value = slots.current.map((slot) => slot?.center ?? 0);
    const slot = activeIndex >= 0 ? slots.current[activeIndex] : undefined;
    if (!dragging.value) moveTo(slot);
    if (slot && trackWidthJs.current > 0 && revealed.current !== activeIndex) {
      revealed.current = activeIndex;
      reveal(slot);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, moveTo, reveal]);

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

  const scrollerOf = (): EdgeScroller | undefined => edgeScrollerRef.current
    ?? (scroll && scrollRef.current ? { ref: scrollRef as unknown as EdgeScroller['ref'], view: scrollView } : undefined);

  const stopEdge = () => {
    if (edge.current) cancelAnimationFrame(edge.current.raf);
    edge.current = null;
  };
  React.useEffect(() => stopEdge, []);

  // A pill held near the edge of a long row scrolls the row, faster the nearer the finger, until it is let go.
  // By time, not by frame: the same speed at 60 and 120 Hz. The position is kept here: onScroll reports late.
  const edgeStep = (time: number) => {
    const state = edge.current;
    const scroller = scrollerOf();
    if (!state || !scroller?.ref.current || !dragging.value) { stopEdge(); return; }
    const elapsed = Math.min(32, state.time ? time - state.time : 16);
    state.time = time;
    const finger = fingerX.value;
    const near = finger < state.from + EDGE_ZONE ? finger - (state.from + EDGE_ZONE)
      : finger > state.to - EDGE_ZONE ? finger - (state.to - EDGE_ZONE) : 0;
    const view = scroller.view.current;
    const max = Math.max(0, (view.content ?? 0) - view.width);
    if (near && max > 0) {
      const step = Math.sign(near) * Math.max(1, Math.min(1, Math.abs(near) / EDGE_ZONE) * EDGE_SPEED * elapsed / 1000);
      const x = Math.min(max, Math.max(0, state.x + step));
      if (x !== state.x) {
        state.x = x;
        view.x = x;
        scroller.ref.current.scrollTo({ x, animated: false });
        const list = centers.value;
        if (list.length) {
          targetCenter.value = Math.min(list[list.length - 1], Math.max(list[0],
            dragOrigin.value + finger - fingerStartX.value + x - state.scrollStart));
        }
      }
    }
    state.raf = requestAnimationFrame(edgeStep);
  };

  const startEdge = () => {
    stopEdge();
    const scroller = scrollerOf();
    const node = scroller?.ref.current;
    if (!scroller || !node) return;
    const x = scroller.view.current.x;
    node.measureInWindow((left, _top, w) => {
      if (!dragging.value || !w) return;
      edge.current = { raf: requestAnimationFrame(edgeStep), time: 0, from: left, to: left + w, x, scrollStart: x };
    });
  };

  const finishDrag = (nearest: number) => {
    stopEdge();
    setTimeout(() => { suppressPress.current = false; }, 350);
    const item = itemsRef.current[nearest];
    if (item && nearest !== activeIndex) onChangeRef.current(item.key);
    else moveTo(slots.current[activeIndex]);
  };
  const beginDrag = () => {
    suppressPress.current = true;
    kick();
    startEdge();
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
      fingerStartX.value = touch.absoluteX;
      fingerX.value = touch.absoluteX;
      dragOrigin.value = center.value;
      dragMoved.value = false;
    })
    .onTouchesMove((event, state) => {
      'worklet';
      const touch = event.allTouches[0];
      if (!touch) return;
      fingerX.value = touch.absoluteX;
      const distance = touch.x - dragStart.value;
      if (!dragMoved.value) {
        const horizontal = Math.abs(distance);
        const vertical = Math.abs(touch.y - dragStartY.value);
        if (Math.max(horizontal, vertical) < 6) return;
        // A gesture starting outside the pill stays available to the scroll view.
        if (vertical >= horizontal) {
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

  // The pill is drawn by transforms only. Its layout size never animates: on Android (old architecture)
  // Reanimated applies width/height through the native modules queue, frames after the transforms, so a busy
  // queue (cards re-rendering after an action) showed the pill squashed. Two caps and a strip between them
  // that stretches keep the corners round at any width.
  const pillHeightValue = useSharedValue(0);
  const pillShape = StyleSheet.flatten(useThemedStyle(pillStyle)) ?? {};
  const radius = typeof pillShape.borderRadius === 'number' ? pillShape.borderRadius : 0;
  // A cap is as wide as two radii; in whole device pixels too, so its width does not depend on where the row is.
  const cap = PixelRatio.roundToNearestPixel(2 * Math.max(0, Math.min(radius, pillHeight / 2))) / 2;
  const capValue = useSharedValue(0);
  React.useEffect(() => { capValue.value = cap; pillHeightValue.value = pillHeight; }, [cap, capValue, pillHeight, pillHeightValue]);
  // The strip is asked for in whole device pixels and its scale is counted from the width it really got
  // (see slidingPill.ts): a size Yoga had to round made the pill wider or narrower than its tab on tablets.
  const stripWidth = PixelRatio.roundToNearestPixel(PILL_STRIP);
  const strip = useSharedValue(stripWidth);

  // Every shared value is read right here: Reanimated subscribes a derived value or style only to the shared
  // values in its own closure, not to those a helper function reads (a helper left the pill frozen mid-move).
  const geometry = useDerivedValue(() => {
    const moving = dragging.value && !dragMoved.value;
    const stretch = moving ? 0 : Math.min(width.value * 0.58,
      Math.abs(targetCenter.value - center.value) * 0.22 + Math.abs(velocity.value) * 0.026);
    const painted = Math.min(trackWidth.value || width.value, width.value * compression.value + stretch);
    const left = Math.min(Math.max(0, center.value + Math.sign(velocity.value) * stretch * 0.18 - painted / 2),
      Math.max(0, trackWidth.value - painted));
    const heightScale = compression.value - (width.value > 0 ? (stretch / width.value) * 0.17 : 0);
    const base = pillHeightValue.value || targetHeight.value || 1;
    // The layout height follows the slot through React; until it lands the scale makes up the difference.
    const scaleY = Math.max(0, heightScale * targetHeight.value / base);
    const translateY = targetTop.value + (targetHeight.value - base) / 2;
    return { painted, left, scaleY, translateY };
  });
  const middleStyle = useAnimatedStyle(() => {
    const g = geometry.value;
    const middle = pillStrip(g.painted, capValue.value, strip.value);
    return {
      opacity: visible.value ? 1 : 0,
      transform: [
        { translateX: g.left + middle.offset },
        { translateY: g.translateY },
        { scaleX: middle.scaleX },
        { scaleY: g.scaleY },
      ],
    };
  });
  const leftCapStyle = useAnimatedStyle(() => {
    const g = geometry.value;
    return { opacity: visible.value ? 1 : 0, transform: [{ translateX: g.left }, { translateY: g.translateY }, { scaleY: g.scaleY }] };
  });
  const rightCapStyle = useAnimatedStyle(() => {
    const g = geometry.value;
    return {
      opacity: visible.value ? 1 : 0,
      transform: [{ translateX: g.left + Math.max(g.painted, 2 * capValue.value) - 2 * capValue.value }, { translateY: g.translateY }, { scaleY: g.scaleY }],
    };
  });

  const row = (
    <GestureDetector gesture={pan}>
      <View
        accessibilityRole="tablist"
        accessibilityLabel={label}
        style={[styles.row, { gap }, style]}
        onLayout={(event) => {
          trackWidthJs.current = event.nativeEvent.layout.width;
          trackWidth.value = event.nativeEvent.layout.width;
          sync();
        }}
      >
        {pillHeight > 0 ? <>
          <Animated.View pointerEvents="none" onLayout={(event) => { strip.value = event.nativeEvent.layout.width; }}
            style={[styles.pill, pillShape, { width: stripWidth, height: pillHeight, borderRadius: 0 }, middleStyle]} />
          {cap > 0 ? <>
            <Animated.View pointerEvents="none" style={[styles.pill, pillShape, { width: 2 * cap, height: pillHeight, borderRadius: cap }, leftCapStyle]} />
            <Animated.View pointerEvents="none" style={[styles.pill, pillShape, { width: 2 * cap, height: pillHeight, borderRadius: cap }, rightCapStyle]} />
          </> : null}
        </> : null}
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
      <ScrollView ref={scrollRef} horizontal showsHorizontalScrollIndicator={false} {...scroll} scrollEventThrottle={32}
        onLayout={(event) => { scrollView.current.width = event.nativeEvent.layout.width; }}
        onScroll={(event) => { scrollView.current.x = event.nativeEvent.contentOffset.x; }}
        onContentSizeChange={(width) => { scrollView.current.content = width; }}>
        {row}
      </ScrollView>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  row: { position: 'relative', flexDirection: 'row', alignItems: 'center' },
  pill: { position: 'absolute', left: 0, top: 0 },
});
