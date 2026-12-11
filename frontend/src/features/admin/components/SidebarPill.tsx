import { useEffect, useRef } from 'react';

type Row = { el: HTMLElement; x: number; y: number; w: number; h: number };
type Drag = { pointer: number; start: number; origin: number; moved: boolean };

const ROWS = '.workspace-nav-section, .workspace-nav-child';
// The spring of SlidingTabs (the terminal's bottom navigation), so both highlights feel alike.
const STIFFNESS = 330;
const DAMPING = 27;
const DRAG_START = 6;

/**
 * The sidebar's selection highlight as one moving pill, in the manner of the iOS tab bar:
 * pressing it lifts it, dragging carries it over the rows and stretches it towards the pointer,
 * letting go opens the row under it (the same click the row gets from a tap).
 *
 * Works on the rendered navigation: it reads the rows and the selected one from the DOM,
 * so the sidebar's own markup and handlers stay as they are.
 */
function attachSidebarPill(nav: HTMLElement, pill: HTMLElement) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let rows: Row[] = [];
  let current: HTMLElement | null = null;
  let over: Row | null = null;
  let drag: Drag | null = null;
  let size = { x: 0, w: 0, h: 0 };
  let pos = 0;
  let velocity = 0;
  let target = 0;
  let lift = 0;
  let liftTarget = 0;
  let afterDrop = false;
  let suppressClick = false;
  let frame = 0;
  let loop = 0;
  let last = 0;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let clickTimer: ReturnType<typeof setTimeout> | undefined;

  function topOf(el: HTMLElement) {
    let y = 0;
    let node: HTMLElement | null = el;
    while (node && node !== nav) {
      y += node.offsetTop;
      node = node.offsetParent as HTMLElement | null;
    }
    return node === nav ? y : null;
  }
  function leftOf(el: HTMLElement) {
    let x = 0;
    let node: HTMLElement | null = el;
    while (node && node !== nav) {
      x += node.offsetLeft;
      node = node.offsetParent as HTMLElement | null;
    }
    return x;
  }

  /** Rows the pill can rest on: section headings and the pages of the open section. */
  function collect() {
    const list: Row[] = [];
    nav.querySelectorAll<HTMLElement>(ROWS).forEach((el) => {
      if (el.classList.contains('workspace-nav-child')) {
        if (el.closest('.workspace-nav-collapse')?.getAttribute('data-expanded') !== 'true') return;
      } else if (el.parentElement?.querySelector('.workspace-nav-child[aria-current="page"]')) {
        // The open section's own heading only folds its submenu.
        return;
      }
      const y = topOf(el);
      if (y == null || !el.offsetHeight) return;
      list.push({ el, x: leftOf(el), y, w: el.offsetWidth, h: el.offsetHeight });
    });
    rows = list.sort((a, b) => a.y - b.y);
  }

  function shape(row: Row) {
    size = { x: row.x, w: row.w, h: row.h };
    pill.style.width = `${row.w}px`;
    pill.style.height = `${row.h}px`;
    pill.style.borderRadius = getComputedStyle(row.el).borderRadius;
  }

  function paint() {
    const base = Math.max(1, size.h);
    const gap = target - pos;
    // Stretch by the distance to the pointer: a fast pull makes a long drop.
    const stretch = reduceMotion.matches ? 0 : Math.min(base * 0.58, Math.abs(gap) * 0.22);
    const shift = (gap < 0 ? -stretch : stretch) / 2;
    const scaleX = 1 + lift * 0.03 - (stretch / base) * 0.08;
    const scaleY = 1 + lift * 0.08 + stretch / base;
    pill.style.transform = `translate3d(${size.x}px, ${pos + shift}px, 0) scale(${scaleX}, ${scaleY})`;
    pill.style.setProperty('--pill-lift', lift.toFixed(3));
  }

  function tick(now: number) {
    const dt = Math.min(0.032, (now - last) / 1000 || 0.016);
    last = now;
    if (reduceMotion.matches) {
      pos = target; velocity = 0; lift = liftTarget;
    } else {
      velocity += (STIFFNESS * (target - pos) - DAMPING * velocity) * dt;
      pos += velocity * dt;
      lift += (liftTarget - lift) * Math.min(1, dt * 18);
    }
    const still = Math.abs(target - pos) < 0.3 && Math.abs(velocity) < 4 && Math.abs(liftTarget - lift) < 0.01;
    if (still && !drag?.moved) {
      pos = target; velocity = 0; lift = liftTarget; loop = 0; afterDrop = false;
      paint();
      return;
    }
    paint();
    loop = requestAnimationFrame(tick);
  }
  function run() {
    if (loop) return;
    last = performance.now();
    loop = requestAnimationFrame(tick);
  }

  function hide() {
    current = null;
    pill.style.opacity = '0';
    nav.removeAttribute('data-pill');
  }

  function sync(mode: 'follow' | 'spring' = 'follow') {
    frame = 0;
    if (!nav.clientHeight) { hide(); return; }
    collect();
    if (drag?.moved) return;
    const el = nav.querySelector<HTMLElement>(':is(.workspace-nav-section, .workspace-nav-child)[aria-current="page"]');
    const row = el ? rows.find((item) => item.el === el) : undefined;
    if (!row) {
      // After a drop the new page's row may not be laid out yet: the pill waits where it landed.
      if (!afterDrop) hide();
      return;
    }
    const fresh = current !== row.el;
    current = row.el;
    shape(row);
    pill.style.opacity = '1';
    nav.setAttribute('data-pill', 'on');
    target = row.y;
    if (afterDrop || mode === 'spring') { run(); return; }
    // A click moves the highlight at once; the rows of an opening submenu carry it along frame by frame.
    pos = row.y;
    velocity = 0;
    paint();
    if (fresh && !reduceMotion.matches) {
      pill.animate?.({ scale: ['1', '1.03 1.1', '1'] }, { duration: 320, easing: 'cubic-bezier(.24,.74,.4,1)' });
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(() => sync());
  }

  function setOver(next: Row | null) {
    if (over?.el === next?.el) return;
    over?.el.removeAttribute('data-pill-over');
    over = next;
    next?.el.setAttribute('data-pill-over', '');
    if (next) shape(next);
  }

  function down(event: PointerEvent) {
    suppressClick = false;
    if (!event.isPrimary || event.button !== 0 || !current || drag) return;
    const row = (event.target as Element | null)?.closest?.(ROWS);
    if (row !== current) return;
    clearTimeout(settle);
    afterDrop = false;
    drag = { pointer: event.pointerId, start: event.clientY, origin: pos, moved: false };
    liftTarget = 1;
    run();
  }

  function move(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return;
    const distance = event.clientY - drag.start;
    if (!drag.moved) {
      if (Math.abs(distance) < DRAG_START) return;
      drag.moved = true;
      collect();
      // Keeps the drag alive when the pointer leaves the sidebar; a pointer that cannot be captured still drags inside it.
      try { nav.setPointerCapture(event.pointerId); } catch { /* not an active pointer */ }
      nav.setAttribute('data-pill-dragging', '');
    }
    if (!rows.length) return;
    event.preventDefault();
    const next = Math.min(rows[rows.length - 1].y, Math.max(rows[0].y, drag.origin + distance));
    target = next;
    const middle = next + size.h / 2;
    let nearest = rows[0];
    for (const row of rows) {
      if (Math.abs(row.y + row.h / 2 - middle) < Math.abs(nearest.y + nearest.h / 2 - middle)) nearest = row;
    }
    setOver(nearest);
    run();
  }

  function finish(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return;
    const moved = drag.moved;
    drag = null;
    liftTarget = 0;
    run();
    if (!moved) return;
    try { if (nav.hasPointerCapture(event.pointerId)) nav.releasePointerCapture(event.pointerId); } catch { /* already released */ }
    nav.removeAttribute('data-pill-dragging');
    const chosen = event.type === 'pointerup' ? over : null;
    setOver(null);
    // The browser may still send the click that ends this press; it must not land on a row.
    suppressClick = true;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => { suppressClick = false; }, 350);
    if (chosen && chosen.el !== current) {
      afterDrop = true;
      target = chosen.y;
      shape(chosen);
      chosen.el.click();
      // If the choice did not go through (unsaved-changes dialog), the pill returns to the open page.
      settle = setTimeout(() => { afterDrop = false; sync('spring'); }, 500);
    } else {
      sync('spring');
    }
  }

  function click(event: MouseEvent) {
    if (!suppressClick || !event.isTrusted) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  const resize = new ResizeObserver(schedule);
  function observe() {
    resize.disconnect();
    resize.observe(nav);
    for (const child of Array.from(nav.children)) if (child !== pill) resize.observe(child);
  }
  const mutation = new MutationObserver((records) => {
    if (records.some((record) => record.type === 'childList' && record.target === nav)) observe();
    schedule();
  });
  mutation.observe(nav, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-current', 'data-expanded'] });
  observe();
  nav.addEventListener('pointerdown', down);
  nav.addEventListener('pointermove', move);
  nav.addEventListener('pointerup', finish);
  nav.addEventListener('pointercancel', finish);
  nav.addEventListener('click', click, true);
  sync();

  return () => {
    resize.disconnect();
    mutation.disconnect();
    nav.removeEventListener('pointerdown', down);
    nav.removeEventListener('pointermove', move);
    nav.removeEventListener('pointerup', finish);
    nav.removeEventListener('pointercancel', finish);
    nav.removeEventListener('click', click, true);
    cancelAnimationFrame(frame);
    cancelAnimationFrame(loop);
    clearTimeout(settle);
    clearTimeout(clickTimer);
    over?.el.removeAttribute('data-pill-over');
    nav.removeAttribute('data-pill');
    nav.removeAttribute('data-pill-dragging');
  };
}

/** Put it inside the expanded sidebar's `<nav class="workspace-nav">`, after the sections. */
export function SidebarPill() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const pill = ref.current;
    const nav = pill?.parentElement;
    if (!pill || !nav) return;
    return attachSidebarPill(nav, pill);
  }, []);
  return <span ref={ref} aria-hidden="true" className="workspace-nav-pill bg-primary" />;
}
