import React from 'react';
import { StyleSheet, type LayoutChangeEvent } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, Easing, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { colors, useThemedStyle } from '@/theme';

/** A row the highlight can rest on: a section heading or a page of the open section. */
export type NavPillRow = { id: string; section: string; child?: boolean; radius: number };
type Rect = { id: string; y: number; h: number; r: number };

// The same spring as the terminal's bottom tabs (WaiterTabBar), so both highlights feel alike.
const SPRING = { stiffness: 330, damping: 27, mass: 1 };
// Rows below an opening submenu slide for 180 ms (submenuLayout); the highlight rides along.
const LAYOUT = { duration: 180, easing: Easing.linear };
const SHAPE = { duration: 140 };
const DRAG_START = 6;

/**
 * The drawer's selection highlight as one moving pill, in the manner of the iOS tab bar:
 * touching it lifts it, dragging carries it over the rows and stretches it towards the finger,
 * letting go selects the row under it. A tap on a row works as before.
 */
export function useNavPill({ rows, activeId, onCommit }: {
  rows: NavPillRow[];
  /** The highlighted row, or null when none is on screen (compact sidebar, collapsed section). */
  activeId: string | null;
  onCommit: (id: string) => void;
}) {
  const reduceMotion = useReducedMotion();
  const parts = React.useRef({
    wrap: {} as Record<string, number>, head: {} as Record<string, number>,
    kids: {} as Record<string, number>, kid: {} as Record<string, { y: number; h: number }>,
  });
  const latest = React.useRef({ rows, activeId, onCommit });
  latest.current = { rows, activeId, onCommit };

  const rects = useSharedValue<Rect[]>([]);
  const rectList = React.useRef<Rect[]>([]);
  const top = useSharedValue(0);
  const target = useSharedValue(0);
  const height = useSharedValue(0);
  const corner = useSharedValue(0);
  const shown = useSharedValue(0);
  const lift = useSharedValue(0);
  const pop = useSharedValue(0);
  const armed = useSharedValue(false);
  const dragging = useSharedValue(false);
  const touchStart = useSharedValue(0);
  const origin = useSharedValue(0);
  const overIndex = useSharedValue(-1);

  const placed = React.useRef<string | null>(null);
  const dropped = React.useRef(false);
  const dragActive = React.useRef(false);
  const suppressPress = React.useRef(false);
  const frame = React.useRef<number | null>(null);
  const settle = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const ownTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * The row the pill stands on. A newly chosen row paints its own background for a moment more:
   * it may still be sliding into place (a submenu opening above it) while the pill is already there.
   */
  const [pillId, setPillId] = React.useState<string | null>(null);
  const [over, setOver] = React.useState<string | null>(null);
  const [held, setHeld] = React.useState(false);

  const place = React.useCallback((mode: 'layout' | 'spring' = 'layout') => {
    const p = parts.current;
    const list: Rect[] = [];
    for (const row of latest.current.rows) {
      const wrap = p.wrap[row.section];
      if (wrap == null) continue;
      if (row.child) {
        const kids = p.kids[row.section];
        const kid = p.kid[row.id];
        if (kids == null || !kid) continue;
        list.push({ id: row.id, y: wrap + kids + kid.y, h: kid.h, r: row.radius });
      } else {
        const head = p.head[row.section];
        if (head == null) continue;
        list.push({ id: row.id, y: wrap, h: head, r: row.radius });
      }
    }
    rectList.current = list;
    rects.value = list;
    if (dragActive.current) return;

    const id = latest.current.activeId;
    const rect = id ? list.find((item) => item.id === id) : undefined;
    if (!rect) {
      // After a drop the new page's row may not be measured yet: the pill waits where it landed.
      if (dropped.current) return;
      shown.value = 0;
      if (placed.current !== null) { placed.current = null; setPillId(null); }
      return;
    }
    const fresh = placed.current !== rect.id;
    if (fresh) {
      placed.current = rect.id;
      if (ownTimer.current) clearTimeout(ownTimer.current);
      ownTimer.current = setTimeout(() => { ownTimer.current = null; setPillId(placed.current); }, 220);
    }
    const afterDrop = dropped.current;
    if (fresh) dropped.current = false;
    shown.value = 1;
    if (reduceMotion || (fresh && !afterDrop)) {
      // A tap moves the highlight at once (the label turns white in the same frame) with a small swell.
      cancelAnimation(top); cancelAnimation(target); cancelAnimation(height); cancelAnimation(corner);
      top.value = rect.y; target.value = rect.y; height.value = rect.h; corner.value = rect.r;
      if (fresh && !reduceMotion) pop.value = withSequence(withTiming(1, { duration: 110 }), withSpring(0, SPRING));
      return;
    }
    if (afterDrop || mode === 'spring') {
      target.value = rect.y;
      top.value = withSpring(rect.y, SPRING);
    } else {
      target.value = withTiming(rect.y, LAYOUT);
      top.value = withTiming(rect.y, LAYOUT);
    }
    height.value = withTiming(rect.h, SHAPE);
    corner.value = withTiming(rect.r, SHAPE);
  }, [corner, height, pop, rects, reduceMotion, shown, target, top]);

  const schedule = React.useCallback(() => {
    if (frame.current != null) return;
    frame.current = requestAnimationFrame(() => { frame.current = null; place(); });
  }, [place]);

  const signature = rows.map((row) => row.id).join('|');
  React.useEffect(() => { place(); }, [activeId, place, signature]);
  React.useEffect(() => () => {
    if (frame.current != null) cancelAnimationFrame(frame.current);
    if (settle.current) clearTimeout(settle.current);
    if (pressTimer.current) clearTimeout(pressTimer.current);
    if (ownTimer.current) clearTimeout(ownTimer.current);
  }, []);

  const hold = React.useCallback((value: boolean) => setHeld(value), []);
  const hover = React.useCallback((id: string) => setOver(id), []);
  const beginDrag = React.useCallback(() => {
    dragActive.current = true;
    suppressPress.current = true;
    dropped.current = false;
    if (settle.current) { clearTimeout(settle.current); settle.current = null; }
    // From here on the pill alone is the highlight.
    if (ownTimer.current) { clearTimeout(ownTimer.current); ownTimer.current = null; }
    setPillId(placed.current);
  }, []);
  const release = React.useCallback((index: number, dragged: boolean) => {
    setHeld(false);
    setOver(null);
    if (!dragged) return;
    dragActive.current = false;
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = setTimeout(() => { suppressPress.current = false; }, 350);
    const rect = index >= 0 ? rectList.current[index] : undefined;
    if (!rect || rect.id === latest.current.activeId) { place('spring'); return; }
    dropped.current = true;
    target.value = rect.y;
    top.value = withSpring(rect.y, SPRING);
    height.value = withTiming(rect.h, SHAPE);
    corner.value = withTiming(rect.r, SHAPE);
    latest.current.onCommit(rect.id);
    // If the choice did not go through (unsaved-changes dialog), the pill returns to the open page.
    settle.current = setTimeout(() => { settle.current = null; dropped.current = false; place('spring'); }, 500);
  }, [corner, height, place, target, top]);

  const gesture = React.useMemo(() => Gesture.Pan()
    .enabled(activeId != null)
    .manualActivation(true)
    .onTouchesDown((event, manager) => {
      'worklet';
      const touch = event.allTouches[0];
      if (!touch || event.numberOfTouches > 1 || !shown.value || touch.y < top.value || touch.y > top.value + height.value) {
        manager.fail();
        return;
      }
      armed.value = true;
      touchStart.value = touch.y;
      origin.value = top.value;
      overIndex.value = -1;
      lift.value = withSpring(1, SPRING);
      // The list must not scroll under a finger that holds the pill.
      runOnJS(hold)(true);
    })
    .onTouchesMove((event, manager) => {
      'worklet';
      const touch = event.allTouches[0];
      if (!touch || !armed.value) return;
      const distance = touch.y - touchStart.value;
      if (!dragging.value) {
        if (Math.abs(distance) < DRAG_START) return;
        dragging.value = true;
        manager.activate();
        runOnJS(beginDrag)();
      }
      const list = rects.value;
      if (!list.length) return;
      const next = Math.min(list[list.length - 1].y, Math.max(list[0].y, origin.value + distance));
      target.value = next;
      top.value = withSpring(next, SPRING);
      const middle = next + height.value / 2;
      let nearest = 0;
      for (let index = 1; index < list.length; index++) {
        if (Math.abs(list[index].y + list[index].h / 2 - middle) < Math.abs(list[nearest].y + list[nearest].h / 2 - middle)) nearest = index;
      }
      if (nearest !== overIndex.value) {
        overIndex.value = nearest;
        height.value = withTiming(list[nearest].h, SHAPE);
        corner.value = withTiming(list[nearest].r, SHAPE);
        runOnJS(hover)(list[nearest].id);
      }
    })
    .onTouchesUp((_event, manager) => {
      'worklet';
      if (!dragging.value) manager.fail();
      else manager.end();
    })
    .onFinalize((_event, success) => {
      'worklet';
      if (!armed.value) return;
      armed.value = false;
      lift.value = withSpring(0, SPRING);
      const dragged = dragging.value;
      dragging.value = false;
      const index = overIndex.value;
      overIndex.value = -1;
      runOnJS(release)(dragged && success ? index : -1, dragged);
    }), [activeId, armed, beginDrag, corner, dragging, height, hold, hover, lift, origin, overIndex, rects, release, shown, target, top, touchStart]);

  const pillStyle = useAnimatedStyle(() => {
    const base = Math.max(1, height.value);
    // Stretch by the distance to the finger, as the bottom tabs do: a fast pull makes a long drop.
    const gap = target.value - top.value;
    const stretch = reduceMotion ? 0 : Math.min(base * 0.58, Math.abs(gap) * 0.22);
    return {
      opacity: shown.value,
      height: base,
      borderRadius: corner.value,
      shadowOpacity: lift.value * 0.35,
      transform: [
        // The leading edge reaches towards the finger; the trailing edge stays behind.
        { translateY: top.value + (gap < 0 ? -stretch : stretch) / 2 },
        { scaleX: 1 + lift.value * 0.03 + pop.value * 0.03 - (stretch / base) * 0.08 },
        { scaleY: 1 + lift.value * 0.08 + stretch / base },
      ],
    };
  });
  const sheenStyle = useAnimatedStyle(() => ({ opacity: lift.value, borderRadius: corner.value }));

  const measure = (store: Record<string, number>, key: string, axis: 'y' | 'height') => (event: LayoutChangeEvent) => {
    const value = event.nativeEvent.layout[axis];
    if (store[key] === value) return;
    store[key] = value;
    schedule();
  };

  return {
    gesture, pillStyle, sheenStyle, pillId, over, held,
    onWrap: (section: string) => measure(parts.current.wrap, section, 'y'),
    onHead: (section: string) => measure(parts.current.head, section, 'height'),
    onKids: (section: string) => measure(parts.current.kids, section, 'y'),
    onKid: (id: string) => (event: LayoutChangeEvent) => {
      const { y, height: h } = event.nativeEvent.layout;
      const known = parts.current.kid[id];
      if (known && known.y === y && known.h === h) return;
      parts.current.kid[id] = { y, h };
      schedule();
    },
    /** A press that a finished drag must not turn into a tap on the row under the finger. */
    press: (action: () => void) => ({
      onPressIn: () => { suppressPress.current = false; },
      onPress: () => {
        if (suppressPress.current) { suppressPress.current = false; return; }
        action();
      },
    }),
  };
}

export type NavPill = ReturnType<typeof useNavPill>;

export function NavPillView({ pill }: { pill: NavPill }) {
  const surface = useThemedStyle(styles.pill);
  return <Animated.View pointerEvents="none" style={[surface, pill.pillStyle]}>
    <Animated.View style={[styles.sheen, pill.sheenStyle]} />
  </Animated.View>;
}

const styles = StyleSheet.create({
  pill: {
    position: 'absolute', left: 0, right: 0, top: 0, backgroundColor: colors.primary,
    shadowColor: colors.primary, shadowRadius: 12, shadowOffset: { width: 0, height: 4 },
  },
  // The "glass" of a lifted pill: a light film with a bright rim.
  sheen: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
});
