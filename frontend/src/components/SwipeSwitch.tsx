import { useEffect, useRef, type ReactNode } from 'react';
import { swipeDirection, swipeThreshold } from '@/lib/swipe';

/**
 * Content that switches its section on a long horizontal swipe of a finger (src/lib/swipe.ts), like the mobile
 * app's SwipeSwitch. While the finger moves the content leans a little that way, so the swipe is felt before it
 * counts. Vertical scrolling inside wins as soon as the finger goes more down than across; a mouse never swipes.
 */
export function SwipeSwitch({ onSwipe, enabled = true, className = '', children }: {
  /** 1: the finger went left to right; -1: right to left. */
  onSwipe: (direction: 1 | -1) => void;
  enabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onSwipeRef = useRef(onSwipe);
  onSwipeRef.current = onSwipe;

  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let gesture: { id: number; x: number; y: number; across: boolean; samples: { x: number; t: number }[] } | null = null;
    let suppressClick = false;

    function lean(offset: number) {
      element!.style.transition = '';
      element!.style.transform = offset ? `translateX(${offset}px)` : '';
    }
    function settle() {
      if (!element!.style.transform) return;
      element!.style.transition = 'transform 220ms cubic-bezier(.2,0,0,1)';
      element!.style.transform = '';
    }
    function down(event: PointerEvent) {
      if (event.pointerType === 'mouse' || !event.isPrimary) return;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, across: false, samples: [{ x: event.clientX, t: event.timeStamp }] };
    }
    function move(event: PointerEvent) {
      if (!gesture || event.pointerId !== gesture.id) return;
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      if (!gesture.across) {
        // The same slop as the app: 22 across starts a swipe, 14 down first leaves it to the scroll.
        if (Math.abs(dy) > 14 && Math.abs(dy) >= Math.abs(dx)) {
          gesture = null;
          return;
        }
        if (Math.abs(dx) <= 22 || Math.abs(dx) <= Math.abs(dy)) return;
        gesture.across = true;
      }
      gesture.samples.push({ x: event.clientX, t: event.timeStamp });
      while (gesture.samples.length > 2 && event.timeStamp - gesture.samples[0].t > 100) gesture.samples.shift();
      if (!reduce.matches) {
        // Follows the finger at a quarter of its travel, up to 28 px.
        const threshold = swipeThreshold(element!.clientWidth);
        lean(Math.max(-28, Math.min(28, dx * 0.25)) * Math.min(1, Math.abs(dx) / threshold));
      }
    }
    function up(event: PointerEvent) {
      if (!gesture || event.pointerId !== gesture.id) return;
      const { across, x, samples } = gesture;
      gesture = null;
      settle();
      if (!across) return;
      // A swipe that ended on a button must not press it.
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      const first = samples[0];
      const elapsed = event.timeStamp - first.t;
      const velocity = elapsed > 0 ? ((event.clientX - first.x) / elapsed) * 1000 : 0;
      const direction = swipeDirection(event.clientX - x, velocity, element!.clientWidth);
      if (direction) onSwipeRef.current(direction);
    }
    function cancel(event: PointerEvent) {
      if (!gesture || event.pointerId !== gesture.id) return;
      gesture = null;
      settle();
    }
    function click(event: MouseEvent) {
      if (!suppressClick) return;
      suppressClick = false;
      event.stopPropagation();
      event.preventDefault();
    }

    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', cancel);
    element.addEventListener('click', click, true);
    return () => {
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', cancel);
      element.removeEventListener('click', click, true);
      element.style.transform = '';
      element.style.transition = '';
    };
  }, [enabled]);

  // pan-y: the browser keeps the vertical scroll and hands sideways moves to the swipe.
  return (
    <div ref={ref} className={className} style={enabled ? { touchAction: 'pan-y' } : undefined}>
      {children}
    </div>
  );
}
