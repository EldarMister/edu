// Native counterpart of PWA qr/useRowDrag.ts: rows are dragged by their grip, the neighbours move aside, the list scrolls
// by itself under a finger at its edge, and the new order goes to `onReorder`.
import React from 'react';
import { PanResponder, StyleSheet, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { createStore, useStore, type StoreApi } from 'zustand';
import { ScrollView, View } from '@/components/themed';
import { useT } from '@/lib/i18n';
import { colors, useThemeColor } from '@/theme';
import { dragPlace, neighbourShift, reordered, settledShift, type RowSlot } from './rowOrder';

const EDGE = 56;
const SCROLL_STEP = 12;
/** The share of the remaining way a row covers per frame: close to the PWA's 160 ms ease. */
const EASE = 0.32;

interface DragState {
  /** The dragged row and how far every row of its list is from its place. */
  drag: { group: string; index: number; offsets: number[] } | null;
  /** The order the rows were dropped in, shown until the server has answered. */
  order: { group: string; ids: string[] } | null;
}
type Session = {
  group: string; ids: string[]; slots: RowSlot[]; index: number; target: number;
  startY: number; pointerY: number; startScroll: number; view: { top: number; bottom: number } | null;
  frame: number; released: boolean; changed: boolean;
};

export interface RowDragController {
  store: StoreApi<DragState>;
  layout: (group: string, id: string, slot: RowSlot) => void;
  start: (group: string, ids: string[], id: string, y: number) => void;
  move: (y: number) => void;
  finish: (commit: boolean) => void;
}

/** `scrollProps` go to the ScrollView around the rows; `settled` drops the shown order once the save has ended. */
export function useRowDrag(onReorder: (group: string, ids: string[]) => void) {
  const [store] = React.useState(() => createStore<DragState>(() => ({ drag: null, order: null })));
  const reorder = React.useRef(onReorder);
  reorder.current = onReorder;
  const scroller = React.useRef<React.ElementRef<typeof ScrollView>>(null);
  const scroll = React.useRef({ y: 0, height: 0, content: 0 });
  const session = React.useRef<Session | null>(null);

  const controller = React.useMemo<RowDragController>(() => {
    const slots = new Map<string, RowSlot>();
    const key = (group: string, id: string) => `${group} ${id}`;

    function tick() {
      const state = session.current;
      if (!state) return;
      const box = scroll.current;
      if (!state.released && state.view) {
        const step = state.pointerY < state.view.top + EDGE ? -SCROLL_STEP : state.pointerY > state.view.bottom - EDGE ? SCROLL_STEP : 0;
        const next = Math.min(Math.max(0, box.content - box.height), Math.max(0, box.y + step));
        if (step && next !== box.y) {
          box.y = next;
          scroller.current?.scrollTo({ y: next, animated: false });
        }
      }
      const placed = dragPlace(state.slots, state.index, state.pointerY - state.startY + box.y - state.startScroll);
      if (!state.released) state.target = placed.target;
      const target = state.released && !state.changed ? state.index : state.target;
      const before = store.getState().drag?.offsets ?? state.slots.map(() => 0);
      const offsets = state.slots.map((_, position) => {
        if (position === state.index && !state.released) return placed.dy;
        const goal = position === state.index ? settledShift(state.slots, state.index, target) : neighbourShift(state.slots, state.index, target, position);
        const left = goal - before[position];
        return Math.abs(left) < 0.5 ? goal : before[position] + left * EASE;
      });
      const still = offsets.every((offset, position) => offset === before[position]);
      if (state.released && still) {
        session.current = null;
        if (!state.changed) {
          store.setState({ drag: null });
          return;
        }
        // The rows lose their shifts in the same render in which they take their new places.
        const ids = reordered(state.ids, state.index, target);
        store.setState({ drag: null, order: { group: state.group, ids } });
        reorder.current(state.group, ids);
        return;
      }
      if (!still || !store.getState().drag) store.setState({ drag: { group: state.group, index: state.index, offsets } });
      state.frame = requestAnimationFrame(tick);
    }

    return {
      store,
      layout: (group, id, slot) => { slots.set(key(group, id), slot); },
      start(group, ids, id, y) {
        if (session.current) return;
        const index = ids.indexOf(id);
        const measured = ids.map((item) => slots.get(key(group, item)));
        if (index < 0 || ids.length < 2 || measured.some((slot) => !slot)) return;
        const next: Session = {
          group, ids, slots: measured as RowSlot[], index, target: index, startY: y, pointerY: y, startScroll: scroll.current.y,
          view: null, frame: 0, released: false, changed: false,
        };
        session.current = next;
        scroller.current?.measureInWindow((_x: number, top: number, _width: number, height: number) => { next.view = { top, bottom: top + height }; });
        store.setState({ drag: { group, index, offsets: ids.map(() => 0) } });
        next.frame = requestAnimationFrame(tick);
      },
      move(y) {
        if (session.current && !session.current.released) session.current.pointerY = y;
      },
      finish(commit) {
        const state = session.current;
        if (!state || state.released) return;
        // The last move may not have had its frame yet.
        state.target = dragPlace(state.slots, state.index, state.pointerY - state.startY + scroll.current.y - state.startScroll).target;
        state.released = true;
        state.changed = commit && state.target !== state.index;
      },
    };
  }, [store]);

  React.useEffect(() => () => {
    if (session.current) cancelAnimationFrame(session.current.frame);
    session.current = null;
  }, []);

  const dragging = useStore(store, (state) => state.drag !== null);
  const order = useStore(store, (state) => state.order);
  return {
    controller,
    order,
    settled: (ids: string[]) => { if (store.getState().order?.ids === ids) store.setState({ order: null }); },
    scrollProps: {
      ref: scroller,
      scrollEnabled: !dragging,
      scrollEventThrottle: 16,
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        // While a row is dragged the list goes only where the drag itself scrolls it.
        if (!session.current) scroll.current.y = event.nativeEvent.contentOffset.y;
      },
      onLayout: (event: LayoutChangeEvent) => { scroll.current.height = event.nativeEvent.layout.height; },
      onContentSizeChange: (_width: number, height: number) => { scroll.current.content = height; },
    },
  };
}

/** One row of a list. A drag re-renders only this shell: the row's own content stays as it is. */
export function DragRow({ rows, group, id, position, children }: {
  rows: RowDragController; group: string; id: string; position: number; children: React.ReactNode;
}) {
  const shift = useStore(rows.store, ({ drag }) => (drag?.group === group ? drag.offsets[position] ?? 0 : 0));
  const dragged = useStore(rows.store, ({ drag }) => drag?.group === group && drag.index === position);
  return <View style={[{ transform: [{ translateY: shift }] }, dragged && styles.dragged]}
    onLayout={(event) => rows.layout(group, id, { top: event.nativeEvent.layout.y, height: event.nativeEvent.layout.height })}>
    {children}
  </View>;
}

/** PWA `.qr-tree-grip`. The arrows of the PWA grip are the actions a screen reader offers. */
export function RowGrip({ rows, group, ids, id, label, hidden, onNudge }: {
  rows: RowDragController; group: string; ids: string[]; id: string; label: string;
  /** Nothing to sort now: the place stays empty. */
  hidden: boolean;
  onNudge: (delta: number) => void;
}) {
  const t = useT();
  const map = useThemeColor();
  const latest = React.useRef({ rows, group, ids, id });
  latest.current = { rows, group, ids, id };
  const responder = React.useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: (_, gesture) => latest.current.rows.start(latest.current.group, latest.current.ids, latest.current.id, gesture.y0),
    onPanResponderMove: (_, gesture) => latest.current.rows.move(gesture.moveY),
    onPanResponderRelease: () => latest.current.rows.finish(true),
    onPanResponderTerminate: () => latest.current.rows.finish(false),
    onPanResponderTerminationRequest: () => false,
  }), []);
  if (hidden) return <View style={styles.grip} />;
  const index = ids.indexOf(id);
  return <View {...responder.panHandlers} style={styles.grip} accessible accessibilityRole="adjustable"
    accessibilityLabel={`${t('Переместить')}: ${label}`}
    accessibilityActions={[
      ...(index > 0 ? [{ name: 'decrement', label: t('Переместить вверх') }] : []),
      ...(index < ids.length - 1 ? [{ name: 'increment', label: t('Переместить вниз') }] : []),
    ]}
    onAccessibilityAction={(event) => {
      if (event.nativeEvent.actionName === 'decrement') onNudge(-1);
      if (event.nativeEvent.actionName === 'increment') onNudge(1);
    }}>
    <Svg width={16} height={16} viewBox="0 0 16 16" fill={map(colors.textMuted)}>
      {[5.5, 10.5].map((cy) => [3, 8, 13].map((cx) => <Circle key={`${cx}:${cy}`} cx={cx} cy={cy} r={1.3} />))}
    </Svg>
  </View>;
}

const styles = StyleSheet.create({
  dragged: { zIndex: 2, elevation: 8, shadowColor: '#0F172A', shadowOpacity: 0.22, shadowRadius: 22, shadowOffset: { width: 0, height: 8 } },
  grip: { width: 28, alignSelf: 'stretch', minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: 0.7 },
});
