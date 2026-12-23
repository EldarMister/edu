import { memo, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion, useAnimatedStyle, useDerivedValue, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useColors } from '@/settings';
import { Glass } from './Glass';

const INSET = 4;
/** The front edge of the drop runs ahead, the back edge catches up — that is what makes it stretch. */
export const FRONT = { mass: 1, damping: 25, stiffness: 340, reduceMotion: ReduceMotion.System };
export const BACK = { mass: 1, damping: 21, stiffness: 170, reduceMotion: ReduceMotion.System };
export const RISE = { mass: 1, damping: 17, stiffness: 330, reduceMotion: ReduceMotion.System };
/** Lands with a wobble. */
export const FALL = { mass: 1, damping: 13, stiffness: 210, reduceMotion: ReduceMotion.System };

/** How much a lifted drop outgrows its place, and how much it magnifies what is under it. */
const WIDER = 0.2;
const TALLER = 0.4;
const ZOOM = 0.24;
/** The items outside begin this far under the edge of the drop, so that its round ends leave no gaps. */
const UNDER = 7;

export interface LiquidBarItem {
  key: string;
  label: string;
  render: (active: boolean) => ReactNode;
}

/**
 * A glass bar whose selection is a drop. Under a finger the drop rises out of the bar and becomes a lens: it follows the
 * finger, stretches, and magnifies what it passes over. The items are drawn three times — left of the drop, right of it,
 * and enlarged inside it — so what lies under the lens never shows twice.
 */
export function LiquidBar({ items, index, onChange, width, height, role }: {
  items: LiquidBarItem[];
  index: number;
  onChange: (index: number) => void;
  width: number;
  height: number;
  role: 'tab' | 'radio';
}) {
  const colors = useColors();
  const inner = width - INSET * 2;
  const step = inner / items.length;
  const body = height - INSET * 2;
  const last = items.length - 1;

  const from = useSharedValue(index * step);
  const to = useSharedValue((index + 1) * step);
  /** 0 — the drop lies in the bar, 1 — it is lifted. */
  const lift = useSharedValue(0);
  const held = useSharedValue(false);
  const target = useSharedValue(index);

  const settle = useCallback((i: number) => {
    'worklet';
    const right = i * step >= from.value;
    from.value = withSpring(i * step, right ? BACK : FRONT);
    to.value = withSpring((i + 1) * step, right ? FRONT : BACK);
  }, [from, to, step]);

  const wanted = useRef(index);
  useEffect(() => {
    // The choice came from elsewhere: the drop still rises on its way there.
    if (wanted.current !== index) {
      lift.value = withSequence(withTiming(0.8, { duration: 130, reduceMotion: ReduceMotion.System }), withDelay(110, withSpring(0, FALL)));
    }
    wanted.current = index;
    settle(index);
  }, [index, settle, lift]);

  const pick = useCallback((i: number) => {
    if (i === wanted.current) return;
    wanted.current = i;
    onChange(i);
  }, [onChange]);

  // Lifting the finger after a drag also counts as a press on the item where the drag began: when the last drag ended.
  const dragEnd = useRef(0);
  const markDrag = useCallback((over: boolean) => { dragEnd.current = over ? Date.now() : Infinity; }, []);
  /** A touch that became neither a press nor a drag: the drop goes back. A press gets here first. */
  const release = useCallback(() => { setTimeout(() => settle(wanted.current), 90); }, [settle]);

  const pan = Gesture.Pan()
    .activeOffsetX([-6, 6])
    .onBegin((e) => {
      held.value = true;
      lift.value = withSpring(1, RISE);
      target.value = Math.min(Math.max(Math.floor((e.x - INSET) / step), 0), last);
      settle(target.value);
    })
    .onStart(() => { scheduleOnRN(markDrag, false); })
    .onUpdate((e) => {
      const wish = e.x - INSET - step / 2;
      const start = Math.min(Math.max(wish, 0), step * last);
      // Past the ends the drop gives a little, like something tied to the bar.
      const x = start + Math.min(Math.max((wish - start) * 0.12, -10), 10);
      const pull = Math.min(Math.abs(e.velocityX) / 70, 18);
      from.value = withSpring(x - (e.velocityX > 0 ? pull : 0), FRONT);
      to.value = withSpring(x + step + (e.velocityX < 0 ? pull : 0), FRONT);
      target.value = Math.round(start / step);
    })
    .onFinalize((_e, dragged) => {
      if (!held.value) return;
      held.value = false;
      lift.value = withDelay(90, withSpring(0, FALL));
      if (dragged) {
        settle(target.value);
        scheduleOnRN(markDrag, true);
        scheduleOnRN(pick, target.value);
      } else {
        scheduleOnRN(release);
      }
    });

  // Where the drop is, how wide and tall it has become, and where its edges cut the items under it.
  const shape = useDerivedValue(() => {
    const stretch = (to.value - from.value) / step;
    const middle = (from.value + to.value) / 2;
    const wide = stretch * (1 + WIDER * lift.value);
    const tall = (1 - Math.min(Math.max(stretch - 1, 0), 1) * 0.16) * (1 + TALLER * lift.value);
    const half = (step * wide) / 2 - UNDER;
    return { middle, wide, tall, zoom: 1 + ZOOM * lift.value, left: middle - half, right: middle + half };
  });

  const drop = useAnimatedStyle(() => ({
    transform: [{ translateX: shape.value.middle - step / 2 }, { scaleX: shape.value.wide }, { scaleY: shape.value.tall }],
  }));
  // The enlarged items keep their proportions, however the drop itself is stretched.
  const lens = useAnimatedStyle(() => ({
    transform: [{ scaleX: shape.value.zoom / shape.value.wide }, { scaleY: shape.value.zoom / shape.value.tall }],
  }));
  const inside = useAnimatedStyle(() => ({ transform: [{ translateX: step / 2 - shape.value.middle }] }));
  // Lifted, the drop turns clear; on a dark page it keeps some of its light, or it would look like a hole.
  const kept = colors.dark ? 0.5 : 0;
  const resting = useAnimatedStyle(() => ({ opacity: 1 - (1 - kept) * Math.min(Math.max(lift.value, 0), 1) }));
  const shadow = useAnimatedStyle(() => ({ opacity: Math.min(Math.max(lift.value, 0), 1) }));
  const left = useAnimatedStyle(() => ({ transform: [{ translateX: shape.value.left - inner }] }));
  const leftBack = useAnimatedStyle(() => ({ transform: [{ translateX: inner - shape.value.left }] }));
  const right = useAnimatedStyle(() => ({ transform: [{ translateX: shape.value.right }] }));
  const rightBack = useAnimatedStyle(() => ({ transform: [{ translateX: -shape.value.right }] }));
  const whole = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.02 * lift.value }] }));

  const radius = body / 2;
  const size = useMemo(() => ({ width: inner, height: body }), [inner, body]);
  return (
    <Animated.View style={[{ width, height }, whole]}>
      <Glass bar radius={height / 2} style={StyleSheet.absoluteFill}>
        <View style={[styles.window, size]}>
          <Animated.View style={[styles.clip, left]}><Animated.View style={leftBack}><Items items={items} size={size} /></Animated.View></Animated.View>
          <Animated.View style={[styles.clip, right]}><Animated.View style={rightBack}><Items items={items} size={size} /></Animated.View></Animated.View>
        </View>
      </Glass>

      <Animated.View style={[styles.drop, { width: step, height: body }, drop]}>
        <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: radius, boxShadow: colors.glassShadow }, shadow]} />
        <Glass bar radius={radius} style={[StyleSheet.absoluteFill, styles.flat]} contentStyle={{ borderRadius: radius, overflow: 'hidden' }}>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.drop }, resting]} />
          <Animated.View style={[StyleSheet.absoluteFill, lens]}>
            <Animated.View style={[size, inside]}><Items items={items} size={size} active /></Animated.View>
          </Animated.View>
        </Glass>
      </Animated.View>

      <GestureDetector gesture={pan}>
        <View accessibilityRole={role === 'tab' ? 'tablist' : 'radiogroup'} style={[StyleSheet.absoluteFill, styles.touch]}>
          {items.map((item, i) => (
            <Pressable
              key={item.key}
              accessibilityRole={role}
              accessibilityLabel={item.label}
              aria-selected={role === 'tab' ? i === index : undefined}
              aria-checked={role === 'radio' ? i === index : undefined}
              style={styles.item}
              onPress={() => { if (Date.now() - dragEnd.current > 300) pick(i); }}
            />
          ))}
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

const Items = memo(function Items({ items, size, active = false }: { items: LiquidBarItem[]; size: { width: number; height: number }; active?: boolean }) {
  return (
    <View style={[styles.items, size]} aria-hidden importantForAccessibility="no-hide-descendants">
      {items.map((item) => <View key={item.key} style={styles.item}>{item.render(active)}</View>)}
    </View>
  );
});

const styles = StyleSheet.create({
  window: { position: 'absolute', left: INSET, top: INSET, overflow: 'hidden' },
  clip: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  items: { flexDirection: 'row' },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  drop: { position: 'absolute', left: INSET, top: INSET, pointerEvents: 'none' },
  flat: { boxShadow: 'none' },
  touch: { flexDirection: 'row', paddingHorizontal: INSET },
});
