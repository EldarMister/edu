import { useEffect, useLayoutEffect, useRef, type PointerEvent } from 'react';

type DragState = {
  pointerId: number;
  parent: HTMLElement;
  rows: HTMLElement[];
  rects: DOMRect[];
  ids: string[];
  group: string;
  index: number;
  target: number;
  startY: number;
  pointerY: number;
  scroller: HTMLElement | null;
  startScroll: number;
  frame: number;
};

/** Строки, которые ждут, пока список перерисуется в новом порядке. */
type Settling = { parent: HTMLElement; group: string; rows: HTMLElement[]; ids: string[] | null; timer: number };

const EDGE = 56;
const SCROLL_STEP = 12;
const SNAP_MS = 140;

const groupRows = (parent: HTMLElement, group: string) =>
  [...parent.children].filter((node): node is HTMLElement => node instanceof HTMLElement && node.dataset.dragGroup === group);

function release(rows: HTMLElement[]) {
  for (const row of rows) {
    row.style.transform = '';
    row.style.transition = '';
    delete row.dataset.dragging;
  }
}

/**
 * Перетаскивание строк за ручку — мышью и пальцем. Строки одной группы лежат в общем родителе
 * и помечены data-drag-group / data-drag-id; соседи раздвигаются, новый порядок уходит в onReorder.
 */
export function useRowDrag(onReorder: (group: string, ids: string[]) => void) {
  const drag = useRef<DragState | null>(null);
  const settling = useRef<Settling | null>(null);
  const reorder = useRef(onReorder);
  reorder.current = onReorder;

  function settle() {
    const wait = settling.current;
    if (!wait) return;
    settling.current = null;
    window.clearTimeout(wait.timer);
    release(wait.rows);
  }

  // Сдвиги снимаем в том же кадре, в котором строки встали в новом порядке, — иначе список дёрнется.
  useLayoutEffect(() => {
    const wait = settling.current;
    if (!wait?.ids) return;
    const now = groupRows(wait.parent, wait.group).map((row) => row.dataset.dragId);
    if (now.join('\n') === wait.ids.join('\n')) settle();
  });

  function place(state: DragState) {
    const scrolled = (state.scroller?.scrollTop ?? 0) - state.startScroll;
    const own = state.rects[state.index];
    const first = state.rects[0];
    const last = state.rects[state.rects.length - 1];
    const dy = Math.min(last.bottom - own.bottom, Math.max(first.top - own.top, state.pointerY - state.startY + scrolled));
    // Строка меняется местами с соседом, когда её передний край прошёл его середину:
    // так высокая строка (раскрытая категория) тоже дотягивается до первого и последнего места.
    let target = state.index;
    state.rects.forEach((rect, index) => {
      const middle = rect.top + rect.height / 2;
      if (index > state.index && own.bottom + dy > middle) target += 1;
      if (index < state.index && own.top + dy < middle) target -= 1;
    });
    state.target = target;
    state.rows.forEach((row, index) => {
      if (index === state.index) {
        row.style.transform = `translateY(${dy}px)`;
        return;
      }
      const shift = index > state.index && index <= target ? -own.height : index < state.index && index >= target ? own.height : 0;
      row.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  }

  // Указатель у края списка — список сам прокручивается под ним.
  function tick() {
    const state = drag.current;
    if (!state) return;
    const scroller = state.scroller;
    if (scroller) {
      const box = scroller.getBoundingClientRect();
      const before = scroller.scrollTop;
      if (state.pointerY < box.top + EDGE) scroller.scrollTop = before - SCROLL_STEP;
      else if (state.pointerY > box.bottom - EDGE) scroller.scrollTop = before + SCROLL_STEP;
      if (scroller.scrollTop !== before) place(state);
    }
    state.frame = requestAnimationFrame(tick);
  }

  function finish(commit: boolean) {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    cancelAnimationFrame(state.frame);
    document.documentElement.classList.remove('qr-row-dragging');
    const row = state.rows[state.index];
    const changed = commit && state.target !== state.index;
    const own = state.rects[state.index];
    const slot = state.rects[state.target];
    // Строка доезжает до своего места (или возвращается), и только потом список перестраивается.
    row.style.transition = `transform ${SNAP_MS}ms ease`;
    row.style.transform = changed ? `translateY(${state.target > state.index ? slot.bottom - own.bottom : slot.top - own.top}px)` : '';
    if (!changed) {
      for (const other of state.rows) if (other !== row) other.style.transform = '';
    }
    const wait: Settling = { parent: state.parent, group: state.group, rows: state.rows, ids: null, timer: 0 };
    settling.current = wait;
    wait.timer = window.setTimeout(() => {
      if (!changed) {
        settle();
        return;
      }
      const ids = [...state.ids];
      const [moved] = ids.splice(state.index, 1);
      ids.splice(state.target, 0, moved);
      wait.ids = ids;
      // Если список так и не перерисовался (сохранение отклонено) — возвращаем строки сами.
      wait.timer = window.setTimeout(settle, 600);
      reorder.current(state.group, ids);
    }, SNAP_MS + 10);
  }

  useEffect(() => () => {
    if (drag.current) {
      cancelAnimationFrame(drag.current.frame);
      release(drag.current.rows);
      drag.current = null;
      document.documentElement.classList.remove('qr-row-dragging');
    }
    settle();
  }, []);

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (drag.current || settling.current || (event.pointerType === 'mouse' && event.button !== 0)) return;
      const row = event.currentTarget.closest<HTMLElement>('[data-drag-id]');
      const group = row?.dataset.dragGroup;
      const parent = row?.parentElement;
      if (!row || !group || !parent) return;
      const rows = groupRows(parent, group);
      const index = rows.indexOf(row);
      if (index < 0 || rows.length < 2) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const scroller = row.closest<HTMLElement>('.workspace-main');
      rows.forEach((node, position) => {
        node.style.transition = position === index ? 'none' : 'transform 160ms ease';
      });
      row.dataset.dragging = 'true';
      document.documentElement.classList.add('qr-row-dragging');
      drag.current = {
        pointerId: event.pointerId,
        parent,
        rows,
        rects: rows.map((node) => node.getBoundingClientRect()),
        ids: rows.map((node) => node.dataset.dragId ?? ''),
        group,
        index,
        target: index,
        startY: event.clientY,
        pointerY: event.clientY,
        scroller,
        startScroll: scroller?.scrollTop ?? 0,
        frame: requestAnimationFrame(tick),
      };
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const state = drag.current;
      if (!state || event.pointerId !== state.pointerId) return;
      state.pointerY = event.clientY;
      place(state);
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      if (drag.current?.pointerId === event.pointerId) finish(true);
    },
    onPointerCancel(event: PointerEvent<HTMLElement>) {
      if (drag.current?.pointerId === event.pointerId) finish(false);
    },
  };
}
