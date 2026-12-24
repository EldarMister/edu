import React from 'react';
import { StyleSheet, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, Easing, runOnJS, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue,
  withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import type { ScrollView } from '@/components/themed';
import { colors, useThemedStyle } from '@/theme';

/**
 * A row the highlight can rest on: a section heading or a page of an open section.
 * `fold`: the heading of the section that is open now — a drop on it changes nothing.
 * `expandable`: a closed section with pages — the pill held over it opens them.
 */
export type NavPillRow = { id: string; section: string; child?: boolean; radius: number; fold?: boolean; expandable?: boolean };
/** `inner`: the row's place inside its section, which changes at once; the section itself slides. */
type Rect = { id: string; y: number; h: number; r: number; inner: number };

// The same spring as the terminal's bottom tabs (WaiterTabBar), so both highlights feel alike.
const SPRING = { stiffness: 330, damping: 27, mass: 1 };
// Rows below an opening submenu slide for 180 ms (submenuLayout); the highlight rides along.
const LAYOUT = { duration: 180, easing: Easing.linear };
const SHAPE = { duration: 140 };
const DRAG_START = 6;
// Holding the pill this close to the list's edge scrolls the list, faster in the outer half.
const SCROLL_EDGE = 56;
const SCROLL_STEP = [0, 4, 9];
// Holding the pill this long over a closed section opens its pages.
const PREVIEW_DELAY = 350;

/**
 * The drawer's selection highlight as one moving pill, in the manner of the iOS tab bar:
 * touching it lifts it, dragging carries it over the rows and stretches it towards the finger,
 * letting go selects the row under it. A tap on a row works as before.
 * Held near the edge, it scrolls the list; held over a closed section, it asks to open that section's pages.
 */
export function useNavPill({ rows, activeId, onCommit, onPreview }: {
  rows: NavPillRow[];
  /** The highlighted row, or null when none is on screen (compact sidebar, collapsed section). */
  activeId: string | null;
  onCommit: (id: string) => void;
  /** The closed section the pill is held over; null when the drag ends. */
  onPreview: (section: string | null) => void;
}) {
  const reduceMotion = useReducedMotion();
  const parts = React.useRef({
    wrap: {} as Record<string, number>, head: {} as Record<string, number>,
    kids: {} as Record<string, number>, kid: {} as Record<string, { y: number; h: number }>,
  });
  const latest = React.useRef({ rows, activeId, onCommit, onPreview });
  latest.current = { rows, activeId, onCommit, onPreview };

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
  // Window coordinates of the finger: the list may scroll under it while the pill is held.
  const touchStart = useSharedValue(0);
  const lastTouch = useSharedValue(0);
  const origin = useSharedValue(0);
  const overId = useSharedValue('');
  const scrollY = useSharedValue(0);
  const scrollStart = useSharedValue(0);
  const viewTop = useSharedValue(-1e6);
  const viewBottom = useSharedValue(1e6);
  /** Bumped when the rows are measured again, so that a held pill looks up the row under it. */
  const measured = useSharedValue(0);
  const measureCount = React.useRef(0);
  /**
   * How far the row under a held pill has moved since the press (a submenu folded above it).
   * The pill moves by as much, so it stays on its row and does not jump to the row that arrives under the finger.
   */
  const rowShift = useSharedValue(0);
  const rowShiftTotal = React.useRef(0);
  const overRow = React.useRef<string | null>(null);
  const scrollRef = React.useRef<ScrollView>(null);
  const scrollBox = React.useRef({ offset: 0, view: 0, content: 0 });
  const edgeTimer = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const dwell = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The section whose pages this drag has opened. */
  const previewed = React.useRef<string | null>(null);

  /** A pressed row that must stay under the finger while a long list above it folds. */
  const kept = React.useRef<{ id: string; y: number; until: number } | null>(null);

  const placed = React.useRef<string | null>(null);
  const placedInner = React.useRef(0);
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
        list.push({ id: row.id, y: wrap + kids + kid.y, h: kid.h, r: row.radius, inner: kid.y });
      } else {
        const head = p.head[row.section];
        if (head == null) continue;
        list.push({ id: row.id, y: wrap, h: head, r: row.radius, inner: 0 });
      }
    }
    if (dragActive.current && overRow.current) {
      const before = rectList.current.find((item) => item.id === overRow.current);
      const after = list.find((item) => item.id === overRow.current);
      if (before && after && after.y !== before.y) {
        rowShiftTotal.current += after.y - before.y;
        rowShift.value = rowShiftTotal.current;
      }
    }
    rectList.current = list;
    rects.value = list;
    measureCount.current += 1;
    measured.value = measureCount.current;
    if (dragActive.current) return;

    if (kept.current && Date.now() > kept.current.until) kept.current = null;
    const pressed = kept.current && list.find((item) => item.id === kept.current?.id);
    if (kept.current && pressed && pressed.y !== kept.current.y) {
      const y = Math.max(0, scrollBox.current.offset + pressed.y - kept.current.y);
      kept.current.y = pressed.y;
      scrollBox.current.offset = y;
      scrollRef.current?.scrollTo({ y, animated: false });
      scrollY.value = y;
    }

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
    // A list of categories opened or folded above the row: the row jumps inside its section, and the pill with it.
    const jumped = !fresh && rect.inner !== placedInner.current;
    placedInner.current = rect.inner;
    shown.value = 1;
    if (reduceMotion || jumped || (fresh && !afterDrop)) {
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
  }, [corner, height, measured, pop, rects, reduceMotion, rowShift, scrollY, shown, target, top]);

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
    if (edgeTimer.current) clearInterval(edgeTimer.current);
    if (dwell.current) clearTimeout(dwell.current);
  }, []);

  /** Scrolls the list while the pill is held at its edge: -2…2, the sign is the direction. */
  const setEdge = React.useCallback((speed: number) => {
    if (edgeTimer.current) { clearInterval(edgeTimer.current); edgeTimer.current = null; }
    if (!speed) return;
    const step = SCROLL_STEP[Math.min(2, Math.abs(speed))] * Math.sign(speed);
    edgeTimer.current = setInterval(() => {
      const box = scrollBox.current;
      const y = Math.min(Math.max(0, box.content - box.view), Math.max(0, box.offset + step));
      if (y === box.offset) return;
      box.offset = y;
      scrollRef.current?.scrollTo({ y, animated: false });
      scrollY.value = y;
    }, 16);
  }, [scrollY]);

  const hold = React.useCallback((value: boolean) => setHeld(value), []);
  const hover = React.useCallback((id: string) => {
    setOver(id);
    overRow.current = id;
    if (dwell.current) { clearTimeout(dwell.current); dwell.current = null; }
    const row = latest.current.rows.find((item) => item.id === id);
    // The opened pages fold as soon as the pill leaves their section (its heading and its pages).
    if (previewed.current && row?.section !== previewed.current) {
      previewed.current = null;
      latest.current.onPreview(null);
    }
    if (row?.expandable) dwell.current = setTimeout(() => {
      dwell.current = null;
      previewed.current = row.section;
      latest.current.onPreview(row.section);
    }, PREVIEW_DELAY);
  }, []);
  const beginDrag = React.useCallback(() => {
    scrollRef.current?.measureInWindow((_x, y, _width, viewHeight) => {
      viewTop.value = y;
      viewBottom.value = y + viewHeight;
    });
    dragActive.current = true;
    suppressPress.current = true;
    dropped.current = false;
    if (settle.current) { clearTimeout(settle.current); settle.current = null; }
    // From here on the pill alone is the highlight.
    if (ownTimer.current) { clearTimeout(ownTimer.current); ownTimer.current = null; }
    setPillId(placed.current);
  }, [viewBottom, viewTop]);
  const release = React.useCallback((id: string, dragged: boolean) => {
    setHeld(false);
    setOver(null);
    setEdge(0);
    if (dwell.current) { clearTimeout(dwell.current); dwell.current = null; }
    previewed.current = null;
    overRow.current = null;
    rowShiftTotal.current = 0;
    rowShift.value = 0;
    if (!dragged) return;
    dragActive.current = false;
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = setTimeout(() => { suppressPress.current = false; }, 350);
    const rect = id ? rectList.current.find((item) => item.id === id) : undefined;
    const row = id ? latest.current.rows.find((item) => item.id === id) : undefined;
    if (!rect || !row || row.fold || rect.id === latest.current.activeId) {
      latest.current.onPreview(null);
      place('spring');
      return;
    }
    dropped.current = true;
    target.value = rect.y;
    top.value = withSpring(rect.y, SPRING);
    height.value = withTiming(rect.h, SHAPE);
    corner.value = withTiming(rect.r, SHAPE);
    // The choice first, then the preview: its section is the current one by the time its pages would fold.
    latest.current.onCommit(rect.id);
    latest.current.onPreview(null);
    // If the choice did not go through (unsaved-changes dialog), the pill returns to the open page.
    settle.current = setTimeout(() => { settle.current = null; dropped.current = false; place('spring'); }, 500);
  }, [corner, height, place, rowShift, setEdge, target, top]);

  // The pill sits under the finger: by the finger's travel plus what the list has scrolled since the press.
  useAnimatedReaction(
    () => (dragging.value
      ? { distance: lastTouch.value - touchStart.value + scrollY.value - scrollStart.value + rowShift.value, measured: measured.value }
      : null),
    (state) => {
      if (!state) return;
      const list = rects.value;
      if (!list.length) return;
      const next = Math.min(list[list.length - 1].y, Math.max(list[0].y, origin.value + state.distance));
      target.value = next;
      top.value = withSpring(next, SPRING);
      const middle = next + height.value / 2;
      let nearest = 0;
      for (let index = 1; index < list.length; index++) {
        if (Math.abs(list[index].y + list[index].h / 2 - middle) < Math.abs(list[nearest].y + list[nearest].h / 2 - middle)) nearest = index;
      }
      if (list[nearest].id !== overId.value) {
        overId.value = list[nearest].id;
        height.value = withTiming(list[nearest].h, SHAPE);
        corner.value = withTiming(list[nearest].r, SHAPE);
        runOnJS(hover)(list[nearest].id);
      }
    },
  );
  // How deep the finger is in the list's top or bottom edge zone.
  useAnimatedReaction(
    () => {
      if (!dragging.value) return 0;
      const below = lastTouch.value - (viewBottom.value - SCROLL_EDGE);
      const above = viewTop.value + SCROLL_EDGE - lastTouch.value;
      if (below > 0) return below > SCROLL_EDGE / 2 ? 2 : 1;
      if (above > 0) return above > SCROLL_EDGE / 2 ? -2 : -1;
      return 0;
    },
    (speed, previous) => {
      if (speed !== previous) runOnJS(setEdge)(speed);
    },
  );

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
      touchStart.value = touch.absoluteY;
      lastTouch.value = touch.absoluteY;
      scrollStart.value = scrollY.value;
      origin.value = top.value;
      overId.value = '';
      lift.value = withSpring(1, SPRING);
      // The list must not scroll under a finger that holds the pill.
      runOnJS(hold)(true);
    })
    .onTouchesMove((event, manager) => {
      'worklet';
      const touch = event.allTouches[0];
      if (!touch || !armed.value) return;
      if (!dragging.value) {
        if (Math.abs(touch.absoluteY - touchStart.value) < DRAG_START) return;
        dragging.value = true;
        manager.activate();
        runOnJS(beginDrag)();
      }
      // The reaction above moves the pill.
      lastTouch.value = touch.absoluteY;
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
      // The rows may have moved since the last touch (a submenu opened): the row under the pill is looked up now.
      const list = rects.value;
      let id = '';
      if (dragged && success && list.length) {
        const middle = target.value + height.value / 2;
        let nearest = 0;
        for (let index = 1; index < list.length; index++) {
          if (Math.abs(list[index].y + list[index].h / 2 - middle) < Math.abs(list[nearest].y + list[nearest].h / 2 - middle)) nearest = index;
        }
        id = list[nearest].id;
      }
      overId.value = '';
      runOnJS(release)(id, dragged);
    }), [activeId, armed, beginDrag, dragging, height, hold, lastTouch, lift, origin, overId, rects, release, scrollStart, scrollY, shown, target, top, touchStart]);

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
    /** For the list's ScrollView: its position is followed, and it is scrolled while the pill is held at an edge. */
    scroll: {
      ref: scrollRef,
      scrollEnabled: !held,
      scrollEventThrottle: 16,
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        // While the pill scrolls the list, the positions it set are newer than the events that report them.
        if (edgeTimer.current) return;
        scrollBox.current.offset = event.nativeEvent.contentOffset.y;
        scrollY.value = event.nativeEvent.contentOffset.y;
      },
      onLayout: (event: LayoutChangeEvent) => { scrollBox.current.view = event.nativeEvent.layout.height; },
      onContentSizeChange: (_width: number, contentHeight: number) => { scrollBox.current.content = contentHeight; },
    },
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
    /** Call it when a row is pressed whose choice folds a list above it. */
    keep: (id: string) => {
      const rect = rectList.current.find((item) => item.id === id);
      kept.current = rect ? { id, y: rect.y, until: Date.now() + 800 } : null;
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
