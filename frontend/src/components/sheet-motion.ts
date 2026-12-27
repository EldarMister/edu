import { useEffect, useState, type CSSProperties } from 'react';

const SHEET_MS = 300;
const SHEET_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * How every sheet of the phone comes and goes: it slides from the bottom, stays in the page (`mounted`) while it
 * slides away, and does neither when the phone is asked for less motion.
 */
export function useSheetMotion(open: boolean) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      // Two frames: the sheet has to be painted below the screen before it moves up, or it jumps.
      let second = 0;
      const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setVisible(true)); });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    setVisible(false);
    const timer = setTimeout(() => setMounted(false), still() ? 0 : SHEET_MS);
    return () => clearTimeout(timer);
  }, [open]);

  const ms = still() ? 0 : SHEET_MS;
  const shade: CSSProperties = { transition: `opacity ${ms}ms ease`, opacity: visible ? 1 : 0 };
  const panel: CSSProperties = { transition: `transform ${ms}ms ${SHEET_EASE}` };
  return { mounted, visible, shade, panel };
}
