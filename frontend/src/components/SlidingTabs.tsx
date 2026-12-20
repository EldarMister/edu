import { useCallback, useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react';

const moves = {
  hop: [
    { transform: 'scale(1)' },
    { transform: 'translateY(-9px) scale(1.08, 1.12)', offset: 0.36 },
    { transform: 'translateY(1px) scale(1.2, 0.83)', offset: 0.67 },
    { transform: 'translateY(-3px) scale(1.04)', offset: 0.83 },
    { transform: 'scale(1)' },
  ],
  turn: [
    { transform: 'perspective(100px) rotateY(0deg) scale(1)' },
    { transform: 'perspective(100px) rotateY(220deg) scale(1.23)', offset: 0.53 },
    { transform: 'perspective(100px) rotateY(380deg) scale(1.07)', offset: 0.87 },
    { transform: 'perspective(100px) rotateY(360deg) scale(1)' },
  ],
  pop: [
    { transform: 'scale(0.78)' },
    { transform: 'translateY(-3px) scale(1.27)', offset: 0.44 },
    { transform: 'scale(0.95)', offset: 0.75 },
    { transform: 'scale(1)' },
  ],
  wave: [
    { transform: 'rotate(0) scale(1)' },
    { transform: 'translateY(-3px) rotate(-22deg) scale(1.13)', offset: 0.27 },
    { transform: 'translateY(-2px) rotate(17deg) scale(1.1)', offset: 0.55 },
    { transform: 'rotate(-8deg)', offset: 0.78 },
    { transform: 'rotate(0) scale(1)' },
  ],
} satisfies Record<string, Keyframe[]>;

type TabItem<T extends string> = {
  key: T;
  label: string;
  icon?: ReactNode;
  badge?: number;
  motion?: keyof typeof moves;
  accessory?: ReactNode;
};
type Slot = { center: number; width: number; top: number; height: number };
type Frame = { center: number; width: number; compression: number; velocity: number; time: number };
type Drag = {
  pointer: number; start: number; origin: number; moved: boolean;
  /** The row's scroller and where it stood when the drag began: a pill held at its edge scrolls it along. */
  scroller: HTMLElement | null; scrollStart: number; last: number;
};
/** How near the scroller's edge the finger turns the row, and the fastest it turns, in px per second. */
const EDGE_ZONE = 48;
const EDGE_SPEED = 720;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function SlidingTabs<T extends string>({
  items, value, onChange, label, className, itemClassName, pillClassName, iconPill = false,
  draggable = false, pressed = false, vertical = false,
}: {
  items: readonly TabItem<T>[];
  value: T | null;
  onChange: (value: T) => void;
  label: string;
  className: string;
  itemClassName: (active: boolean) => string;
  pillClassName: string;
  iconPill?: boolean;
  draggable?: boolean;
  pressed?: boolean;
  /** A column of tabs: the pill springs up and down, and is dragged up and down. */
  vertical?: boolean;
}) {
  const root = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const slots = useRef<Slot[]>([]);
  const trackWidth = useRef(0);
  const selection = useRef(-1);
  const goal = useRef<Slot>();
  const frame = useRef<Frame>();
  const raf = useRef(0);
  const reduce = useRef(false);
  const drag = useRef<Drag>();
  const suppressClick = useRef(false);
  const edgeRaf = useRef(0);
  const edgeTime = useRef(0);
  const activeIndex = items.findIndex((item) => item.key === value);
  const iconMotion = items[activeIndex]?.motion;

  const tick = useCallback(function update(time: number) {
    raf.current = 0;
    const target = goal.current;
    const node = pill.current;
    const state = frame.current;
    if (!target || !node || !state) return;

    const direct = reduce.current;
    const step = clamp((time - state.time) / 1000, 0.001, 0.024);
    state.time = time;
    const compression = drag.current && !direct ? 0.83 : 1;
    state.velocity = direct ? 0 : state.velocity +
      ((target.center - state.center) * 330 - state.velocity * 27) * step;
    state.center = direct ? target.center : state.center + state.velocity * step;
    const mix = direct ? 1 : 1 - Math.exp(-19 * step);
    state.width += (target.width - state.width) * mix;
    state.compression += (compression - state.compression) * mix;

    const settled = direct || (Math.abs(target.center - state.center) < 0.12 &&
      Math.abs(state.velocity) < 2 && Math.abs(target.width - state.width) < 0.2 &&
      Math.abs(compression - state.compression) < 0.004);
    if (settled) {
      state.center = target.center;
      state.width = target.width;
      state.compression = compression;
      state.velocity = 0;
    }
    const stretch = drag.current && !drag.current.moved ? 0 : Math.min(
      state.width * 0.58, Math.abs(target.center - state.center) * 0.22 + Math.abs(state.velocity) * 0.026,
    );
    const width = Math.min(trackWidth.current, state.width * state.compression + stretch);
    const left = clamp(state.center + Math.sign(state.velocity) * stretch * 0.18 - width / 2, 0, trackWidth.current - width);
    const heightScale = state.compression - stretch / state.width * 0.17;
    // Along the row: "width"; across it: "height". A column swaps them on screen.
    const layoutWidth = `${vertical ? target.height : target.width}px`;
    const layoutHeight = `${vertical ? target.width : target.height}px`;
    if (node.style.width !== layoutWidth) node.style.width = layoutWidth;
    if (node.style.height !== layoutHeight) node.style.height = layoutHeight;
    // Keep the pill's layout size fixed during drag; only transform the painted shape.
    const translate = left + (width - target.width) / 2;
    node.style.transform = vertical
      ? `translate3d(${target.top}px, ${translate}px, 0) scale(${heightScale}, ${width / target.width})`
      : `translate3d(${translate}px, ${target.top}px, 0) scale(${width / target.width}, ${heightScale})`;
    node.style.visibility = 'visible';
    if (!settled) raf.current = requestAnimationFrame(update);
  }, [vertical]);

  const moveTo = useCallback((target?: Slot) => {
    goal.current = target;
    if (!target || !trackWidth.current) {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      frame.current = undefined;
      if (pill.current) pill.current.style.visibility = 'hidden';
      return;
    }
    if (!frame.current) {
      frame.current = { center: target.center, width: target.width, compression: 1, velocity: 0, time: performance.now() };
      tick(performance.now());
    } else if (!raf.current) {
      frame.current.time = performance.now();
      raf.current = requestAnimationFrame(tick);
    }
  }, [tick]);

  const measure = useCallback(() => {
    const node = root.current;
    if (!node) return;
    trackWidth.current = vertical ? node.clientHeight : node.clientWidth;
    slots.current = Array.from(node.querySelectorAll<HTMLButtonElement>(':scope > [data-slide-tab]'), (button) => vertical ? {
      center: button.offsetTop + button.offsetHeight / 2,
      width: button.offsetHeight,
      top: button.offsetLeft,
      height: button.offsetWidth,
    } : {
      center: button.offsetLeft + button.offsetWidth / 2,
      width: iconPill ? Math.min(button.offsetWidth * 0.8, 60) : button.offsetWidth,
      top: button.offsetTop + (iconPill ? 5 : 0),
      height: iconPill ? 33 : button.offsetHeight,
    });
    if (!drag.current) moveTo(slots.current[selection.current]);
  }, [iconPill, moveTo, vertical]);

  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    function updateMotion() {
      reduce.current = media.matches;
      if (media.matches) root.current?.querySelectorAll('[data-slide-icon] svg').forEach((icon) => {
        icon.getAnimations().forEach((animation) => animation.cancel());
      });
      moveTo(goal.current);
    }
    updateMotion();
    media.addEventListener('change', updateMotion);
    const observer = new ResizeObserver(measure);
    if (root.current) {
      observer.observe(root.current);
      root.current.querySelectorAll(':scope > [data-slide-tab]').forEach((button) => observer.observe(button));
    }
    return () => {
      media.removeEventListener('change', updateMotion);
      observer.disconnect();
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, [measure, moveTo]);

  useLayoutEffect(() => {
    const changed = selection.current !== -1 && selection.current !== activeIndex;
    selection.current = activeIndex;
    drag.current = undefined;
    measure();
    if (changed && !vertical) revealActive(root.current, activeIndex, reduce.current);
    if (!changed || !iconMotion || reduce.current) return;
    const icon = root.current?.querySelector('[aria-current="page"] [data-slide-icon] svg');
    const animation = icon?.animate?.(moves[iconMotion], { duration: 570, easing: 'cubic-bezier(.26,.75,.32,1)' });
    return () => animation?.cancel();
  }, [activeIndex, iconMotion, measure, vertical]);

  function start(event: PointerEvent<HTMLButtonElement>) {
    suppressClick.current = false;
    const slot = slots.current[selection.current];
    if (!draggable || !slot || !event.isPrimary || event.button !== 0 ||
        !pill.current || !frame.current || drag.current) return;
    const bounds = pill.current.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) return;
    const scroller = scrollerOf(root.current, vertical);
    const at = vertical ? event.clientY : event.clientX;
    drag.current = { pointer: event.pointerId, start: at, origin: frame.current.center, moved: false,
      scroller, scrollStart: scroller ? (vertical ? scroller.scrollTop : scroller.scrollLeft) : 0, last: at };
    event.currentTarget.setPointerCapture(event.pointerId);
    moveTo({ ...slot, center: frame.current.center });
  }

  /** Where the dragged pill stands: under the finger, counting how far the row has scrolled meanwhile. */
  function dragCenter(gesture: Drag) {
    const scrolled = gesture.scroller ? (vertical ? gesture.scroller.scrollTop : gesture.scroller.scrollLeft) - gesture.scrollStart : 0;
    return gesture.origin + gesture.last - gesture.start + scrolled;
  }

  function follow(gesture: Drag) {
    const currentSlot = slots.current[selection.current];
    if (!currentSlot) return;
    moveTo({ ...currentSlot, center: clamp(dragCenter(gesture), slots.current[0].center, slots.current.at(-1)!.center) });
  }

  // A pill held near the edge of a long row scrolls the row, faster the nearer the finger, until it is let go.
  function edgeScroll(time: number) {
    edgeRaf.current = 0;
    // By time, not by frame: the same speed on a 60 and a 120 Hz screen; a long pause does not jump.
    const elapsed = Math.min(32, edgeTime.current ? time - edgeTime.current : 16);
    edgeTime.current = time;
    const gesture = drag.current;
    const scroller = gesture?.scroller;
    if (!gesture?.moved || !scroller) return;
    const box = scroller.getBoundingClientRect();
    const [from, to] = vertical ? [box.top, box.bottom] : [box.left, box.right];
    const near = gesture.last < from + EDGE_ZONE ? -(from + EDGE_ZONE - gesture.last)
      : gesture.last > to - EDGE_ZONE ? gesture.last - (to - EDGE_ZONE) : 0;
    if (!near) return;
    const before = vertical ? scroller.scrollTop : scroller.scrollLeft;
    const step = Math.sign(near) * Math.max(1, Math.min(1, Math.abs(near) / EDGE_ZONE) * EDGE_SPEED * elapsed / 1000);
    // Instant: a row that scrolls smoothly by CSS would not have moved yet when it is read back.
    scroller.scrollBy(vertical ? { top: step, behavior: 'instant' } : { left: step, behavior: 'instant' });
    const after = vertical ? scroller.scrollTop : scroller.scrollLeft;
    if (after === before) return;
    follow(gesture);
    edgeRaf.current = requestAnimationFrame(edgeScroll);
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.pointer !== event.pointerId || !slots.current[selection.current]) return;
    gesture.last = vertical ? event.clientY : event.clientX;
    if (!gesture.moved && Math.abs(gesture.last - gesture.start) < 6) return;
    gesture.moved = true;
    follow(gesture);
    if (!edgeRaf.current) { edgeTime.current = 0; edgeRaf.current = requestAnimationFrame(edgeScroll); }
  }

  function finish(event: PointerEvent<HTMLButtonElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.pointer !== event.pointerId) return;
    drag.current = undefined;
    cancelAnimationFrame(edgeRaf.current);
    edgeRaf.current = 0;
    const previous = selection.current;
    let nearest = previous;
    if (gesture.moved && event.type === 'pointerup') {
      suppressClick.current = true;
      gesture.last = vertical ? event.clientY : event.clientX;
      const center = dragCenter(gesture);
      slots.current.forEach((slot, index) => {
        if (Math.abs(slot.center - center) < Math.abs(slots.current[nearest].center - center)) nearest = index;
      });
    }
    moveTo(slots.current[nearest]);
    if (nearest !== previous) onChange(items[nearest].key);
  }

  return (
    <nav ref={root} aria-label={label} className={`relative isolate ${className}`}>
      <span ref={pill} aria-hidden="true" className={`pointer-events-none invisible absolute left-0 top-0 ${pillClassName}`} />
      {items.map((item, index) => {
        const active = index === activeIndex;
        return (
          <button
            key={item.key}
            data-slide-tab=""
            type="button"
            aria-pressed={pressed ? active : undefined}
            aria-current={!pressed && active ? 'page' : undefined}
            // Only the picked tab holds the pill a finger drags; on the others a sideways swipe still scrolls a long row.
            className={`relative ${itemClassName(active)} ${draggable ? 'select-none' : ''} ${draggable && active ? `${vertical ? 'touch-pan-x' : 'touch-pan-y'} cursor-grab active:cursor-grabbing` : ''}`}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={finish}
            onLostPointerCapture={finish}
            onClick={(event) => {
              if (suppressClick.current && event.detail !== 0) {
                suppressClick.current = false;
                return;
              }
              onChange(item.key);
            }}
          >
            {item.icon && <span data-slide-icon="" className="relative">
              {item.icon}
              {!!item.badge && <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-medium text-white">{item.badge}</span>}
            </span>}
            {item.label}
            {item.accessory}
          </button>
        );
      })}
    </nav>
  );
}

/** The nearest parent that scrolls the row along its length, if it is long enough to scroll. */
function scrollerOf(row: HTMLElement | null, vertical: boolean) {
  let node = row?.parentElement ?? null;
  while (node && !(vertical
    ? node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)
    : node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX))) node = node.parentElement;
  return node;
}

/**
 * A tab chosen elsewhere (a swipe across the content) may sit outside a long, sideways scrolling row: scroll the
 * row just enough to show it, once per change, so a row scrolled by hand is not pulled back on every layout.
 */
function revealActive(row: HTMLElement | null, index: number, instant: boolean) {
  const tab = row?.querySelectorAll<HTMLElement>(':scope > [data-slide-tab]')[index];
  let scroller = row?.parentElement ?? null;
  while (scroller && !(scroller.scrollWidth > scroller.clientWidth && /auto|scroll/.test(getComputedStyle(scroller).overflowX))) {
    scroller = scroller.parentElement;
  }
  if (!tab || !scroller) return;
  const view = scroller.getBoundingClientRect();
  const box = tab.getBoundingClientRect();
  const margin = 16;
  const shift = box.left - margin < view.left ? box.left - margin - view.left
    : box.right + margin > view.right ? box.right + margin - view.right : 0;
  if (shift) scroller.scrollBy({ left: shift, behavior: instant ? 'auto' : 'smooth' });
}
