import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { SheetHandle } from '@/components/SheetHandle';
import { useDialogEscape } from '@/components/useDialogEscape';
import type { Dish } from '@/types';
import { dishUnitPrice, money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { wheelTick } from '@/lib/sound';

const DEFAULT_WEIGHT = 500;
const STEP = 10;
/** Grams in a kilogram, millilitres in a litre. */
const LARGE = 1000;
/** The left wheel stops at 99 kilograms or litres: two digits, like the hours of a clock. */
const MAX_LARGE = 99;
const MAX_WEIGHT = MAX_LARGE * LARGE + LARGE - STEP;
/** Height of a wheel row in pixels; five rows are visible. */
const ROW = 44;
const SHEET_MS = 420;
const STEPS = [-100, -50, 50, 100, 200];
/** Rows a key moves a wheel by; Home and End go past either end and stop there. */
const KEY_ROWS: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5, Home: -1000, End: 1000 };

function clampWeight(value: number) {
  return Math.min(MAX_WEIGHT, Math.max(0, Math.round(value / STEP) * STEP));
}

export function WeightPickerSheet({
  dish,
  onClose,
  onAdd,
}: {
  dish: Dish | null;
  onClose: () => void;
  onAdd: (weightGrams: number) => void;
}) {
  const t = useT();
  const [renderDish, setRenderDish] = useState<Dish | null>(dish);
  const [visible, setVisible] = useState(false);
  const [weight, setWeight] = useState(DEFAULT_WEIGHT);
  const panel = useRef<HTMLDivElement>(null);
  useDialogEscape(panel, !!dish, onClose);

  useEffect(() => {
    if (dish) {
      setRenderDish(dish);
      setWeight(DEFAULT_WEIGHT);
      const id = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(id);
    }
    setVisible(false);
    const id = setTimeout(() => setRenderDish(null), SHEET_MS);
    return () => clearTimeout(id);
  }, [dish]);

  if (!renderDish) return null;

  const volume = renderDish.weightedMeasure === 'volume';
  const large = Math.floor(weight / LARGE);
  const small = weight % LARGE;
  const basePrice = Number(renderDish.price) * weight / (renderDish.weightedPriceBase ?? 100);
  const price = dishUnitPrice(String(basePrice), renderDish.discountType, renderDish.discountValue);

  return (
    <div className="fixed inset-0 z-[75]">
      <button
        type="button"
        className="absolute inset-0 h-full w-full bg-slate-950/40 transition-opacity"
        style={{ opacity: visible ? 1 : 0, transitionDuration: `${SHEET_MS}ms` }}
        onClick={onClose}
        aria-label={t('Закрыть')}
      />
      <div
        ref={panel}
        className="terminal-dialog receipt-modal absolute inset-x-0 bottom-0 mx-auto flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl"
        data-visible={visible}
        data-modal-panel={dish ? true : undefined}
        style={{
          transition: `transform ${SHEET_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
        }}
        role="dialog"
        aria-modal={!!dish}
        aria-label={t(volume ? 'Выбор объёма' : 'Выбор веса')}
      >
        <SheetHandle panel={panel} onClose={onClose} enabled={!!dish} className="md:hidden" />
        <div className="no-scrollbar flex min-h-0 flex-col overflow-y-auto px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-5 md:pt-3">
          <div className="mt-2 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[24px] font-bold leading-tight text-text-primary">{t('Весовой')}</h2>
              <p className="mt-2 text-[16px] text-text-muted">{t(volume ? 'Выберите объём' : 'Выберите вес')}</p>
            </div>
            <button
              type="button"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-700"
              onClick={onClose}
              aria-label={t('Закрыть')}
            >
              <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M5 5l14 14M19 5 5 19" />
              </svg>
            </button>
          </div>

          <div className="mt-3 flex justify-center gap-2">
            <Wheel
              label={t(volume ? 'Литры' : 'Килограммы')}
              unit={t(volume ? 'л' : 'кг')}
              count={MAX_LARGE + 1}
              step={1}
              value={large}
              onChange={(next) => setWeight(clampWeight(next * LARGE + small))}
              onType={(typed) => setWeight(clampWeight(Math.min(MAX_LARGE, typed) * LARGE + small))}
            />
            <Wheel
              label={t(volume ? 'Миллилитры' : 'Граммы')}
              unit={t(volume ? 'мл' : 'г')}
              count={LARGE / STEP}
              step={STEP}
              value={small}
              onChange={(next) => setWeight(clampWeight(large * LARGE + next))}
              // A typed thousand or more is the whole weight, as read from the scales: it sets the left wheel too.
              onType={(typed) => setWeight(clampWeight(typed >= LARGE ? typed : large * LARGE + typed))}
            />
          </div>

          <div className="mt-3 grid grid-cols-5 gap-2">
            {STEPS.map((delta) => (
              <button
                key={delta}
                type="button"
                className="pos-option flex h-[52px] min-w-0 items-center justify-center rounded-xl border border-border bg-white text-[17px] font-semibold text-primary shadow-md transition active:scale-95 disabled:opacity-35"
                onClick={() => setWeight((current) => clampWeight(current + delta))}
                disabled={delta < 0 ? weight === 0 : weight >= MAX_WEIGHT}
              >
                {delta < 0 ? `−${-delta}` : `+${delta}`}
              </button>
            ))}
          </div>

          <div className="mt-3 flex min-h-[62px] items-center justify-between rounded-xl border border-border bg-white px-4 py-2.5 shadow-sm">
            <p className="text-[13px] text-text-muted">{t('Стоимость')}</p>
            <p className="text-[20px] font-semibold leading-6 text-text-primary">{money(price)}</p>
          </div>

          <button
            type="button"
            className="btn-primary mt-4 h-14 w-full rounded-xl text-[18px] font-semibold disabled:opacity-50"
            disabled={weight <= 0}
            onClick={() => onAdd(weight)}
          >
            {t('Добавить')}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * One column of the picker, like the wheels of a phone alarm clock: five rows are visible and the middle one is
 * the value. A finger scrolls it natively and it snaps to a row; the mouse wheel, a mouse drag, a click on a row
 * and the arrow keys move it too. A click on the chosen row lets the number be typed. Every row that passes the
 * middle clicks.
 */
function Wheel({ label, unit, count, step, value, onChange, onType }: {
  label: string;
  unit: string;
  count: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
  onType: (typed: number) => void;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const row = Math.round(value / step);
  // The row this wheel last reported or was sent to: a value that only echoes its own scrolling is not scrolled to again.
  const shown = useRef(row);
  // The row a scroll started from here is heading to; the rows it passes on the way are not reported.
  const heading = useRef<number | null>(null);
  // The row in the middle at the last click of the wheel.
  const ticked = useRef(row);
  const settleTimer = useRef<number>();
  const drag = useRef<{ id: number; y: number; top: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const [typing, setTyping] = useState<string | null>(null);
  const typingCancelled = useRef(false);
  const change = useRef(onChange);
  change.current = onChange;

  const clampRow = (next: number) => Math.max(0, Math.min(count - 1, next));

  function scrollToRow(next: number) {
    const element = box.current;
    if (!element) return;
    shown.current = next;
    if (Math.abs(element.scrollTop - next * ROW) < 1) {
      heading.current = null;
      return;
    }
    heading.current = next;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollTo({ top: next * ROW, behavior: smooth ? 'smooth' : 'auto' });
  }

  function go(next: number) {
    const target = clampRow(next);
    const changed = target !== shown.current;
    scrollToRow(target);
    if (changed) change.current(target * step);
  }
  const move = useRef(go);
  move.current = go;

  function report() {
    const element = box.current;
    if (!element) return;
    const next = clampRow(Math.round(element.scrollTop / ROW));
    if (next === shown.current) return;
    shown.current = next;
    change.current(next * step);
  }

  function onScroll() {
    const element = box.current;
    if (!element) return;
    const middle = clampRow(Math.round(element.scrollTop / ROW));
    if (middle !== ticked.current) {
      ticked.current = middle;
      wheelTick();
    }
    // When the wheel stops, it stands on a row whatever happened on the way: a scroll cut short still counts.
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      heading.current = null;
      if (!drag.current) delete element.dataset.drag;
      report();
    }, 120);
    if (heading.current === null) report();
    else if (Math.abs(element.scrollTop - heading.current * ROW) < 1) heading.current = null;
  }

  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = shown.current * ROW;
    return () => window.clearTimeout(settleTimer.current);
  }, []);

  // A value set from outside (the step buttons, the other wheel's carry) rolls the wheel to it.
  useEffect(() => {
    if (row !== shown.current) scrollToRow(row);
  }, [row]);

  // One notch of a mouse wheel is one row; a touchpad sends many small steps that add up to a row.
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let rest = 0;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      event.preventDefault();
      const notch = event.deltaMode !== 0 || Math.abs(event.deltaY) >= 50;
      rest = notch ? 0 : rest + event.deltaY;
      const rows = notch ? Math.sign(event.deltaY) : Math.trunc(rest / ROW);
      if (!rows) return;
      if (!notch) rest -= rows * ROW;
      move.current(shown.current + rows);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    drag.current = null;
    if (!state.moved) return;
    dragged.current = true;
    const element = event.currentTarget;
    const next = clampRow(Math.round(element.scrollTop / ROW));
    // Snapping comes back once the wheel has rolled onto the row (see onScroll), so the release is not a jump.
    if (Math.abs(element.scrollTop - next * ROW) < 1) delete element.dataset.drag;
    go(next);
  }

  function finishTyping() {
    const typed = Number(typing);
    setTyping(null);
    if (!typingCancelled.current && typing?.trim() && Number.isFinite(typed) && typed >= 0) onType(typed);
  }

  return (
    <div className="flex min-w-0 max-w-[150px] flex-1 flex-col items-center">
      <span className="text-[14px] font-semibold leading-5 text-text-secondary" aria-hidden="true">{unit}</span>
      {/* The focus ring is on the frame: the wheel itself is masked to fade its outer rows. */}
      <div className="relative mt-1 w-full rounded-xl has-[[role=listbox]:focus-visible]:ring-2 has-[[role=listbox]:focus-visible]:ring-primary/40">
        <div
          ref={box}
          role="listbox"
          tabIndex={0}
          aria-label={label}
          aria-activedescendant={`${id}-${row}`}
          className="no-scrollbar cursor-grab select-none snap-y snap-mandatory overflow-y-auto overscroll-contain outline-none [mask-image:linear-gradient(to_bottom,rgb(0_0_0/0.18),#000_36%,#000_64%,rgb(0_0_0/0.18))] data-[drag]:cursor-grabbing data-[drag]:snap-none"
          style={{ height: ROW * 5, paddingBlock: ROW * 2, touchAction: 'pan-y' }}
          onScroll={onScroll}
          onPointerDown={(event) => {
            dragged.current = false;
            // A finger takes the wheel over from a scroll that was still running; a mouse does so once it drags.
            if (event.pointerType !== 'mouse') heading.current = null;
            else if (event.button === 0) {
              drag.current = { id: event.pointerId, y: event.clientY, top: event.currentTarget.scrollTop, moved: false };
            }
          }}
          onPointerMove={(event) => {
            const state = drag.current;
            if (!state || state.id !== event.pointerId) return;
            const distance = event.clientY - state.y;
            if (!state.moved) {
              if (Math.abs(distance) < 4) return;
              state.moved = true;
              heading.current = null;
              event.currentTarget.setPointerCapture(event.pointerId);
              event.currentTarget.dataset.drag = '';
            }
            event.currentTarget.scrollTop = state.top - distance;
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={(event) => {
            const rows = KEY_ROWS[event.key];
            if (!rows) return;
            event.preventDefault();
            go(shown.current + rows);
          }}
        >
          {Array.from({ length: count }, (_, index) => (
            <div
              key={index}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === row}
              className={`flex snap-center items-center justify-center text-[24px] tabular-nums transition-[transform,color] duration-150 ${
                index === row ? 'scale-[1.3] font-semibold text-text-primary' : 'text-text-muted'}`}
              style={{ height: ROW }}
              onClick={() => {
                if (dragged.current) return;
                if (index !== shown.current) go(index);
                // Only a wheel at rest is typed into: a second quick click on a row still rolling in is not a request to type.
                else if (heading.current === null && Math.abs((box.current?.scrollTop ?? 0) - index * ROW) < 1) {
                  typingCancelled.current = false;
                  setTyping(String(index * step));
                }
              }}
            >
              {index * step}
            </div>
          ))}
        </div>
        {typing !== null && (
          <input
            autoFocus
            type="number"
            min="0"
            step={step}
            inputMode="numeric"
            value={typing}
            onChange={(event) => setTyping(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={finishTyping}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== 'Escape') return;
              // Escape drops the typed number and leaves the dialog open; the next one closes it.
              event.preventDefault();
              typingCancelled.current = event.key === 'Escape';
              event.currentTarget.blur();
            }}
            className="absolute inset-x-1 top-1/2 -translate-y-1/2 rounded-lg border border-primary bg-white px-1 text-center text-[26px] font-bold text-text-primary outline-none ring-2 ring-primary/15"
            style={{ height: ROW }}
            aria-label={label}
          />
        )}
      </div>
    </div>
  );
}
