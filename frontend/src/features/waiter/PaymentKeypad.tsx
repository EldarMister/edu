import type { MouseEvent } from 'react';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';

const KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'backspace'] as const;
const KEYPAD_BUTTON = 'payment-button grid min-h-[3.25rem] place-items-center rounded-xl border border-border bg-card text-text-primary select-none enabled:active:bg-background disabled:cursor-not-allowed disabled:opacity-50';

export type PaymentKey = (typeof KEYS)[number] | 'clear';

/** A short press of the big buttons of the till's money screens. */
export function animatePaymentButton(event: MouseEvent) {
  const button = event.target instanceof Element ? event.target.closest('button.payment-button') : null;
  if (!button || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  button.animate(
    [{ scale: '1' }, { scale: '0.96', offset: 0.3 }, { scale: '1' }],
    { duration: 160, easing: 'ease-out' },
  );
}

/**
 * The till keypad fills its column: quick cash sums on top, digits, then «Точная сумма» and C, all in
 * equal rows. The quick-sum row is always there while cash is on, so the keys never jump when it empties.
 */
export function PaymentKeypad({ disabled, onKey, onExact, exactLabel, showCashPresets, cashPresets, cashPresetsDisabled, onCashPreset }: {
  disabled: boolean;
  onKey: (key: PaymentKey) => void;
  onExact: () => void;
  /** «Точная сумма» unless the screen gives the wide key another meaning. */
  exactLabel?: string;
  showCashPresets: boolean;
  cashPresets: readonly number[];
  cashPresetsDisabled: boolean;
  onCashPreset: (amount: number) => void;
}) {
  const t = useT();
  const presets = showCashPresets ? [0, 1].map((index) => cashPresets[index]) : [];
  return (
    <div role="group" aria-label={t('Клавиатура ввода суммы')}
      className={`grid h-full w-full max-w-4xl grid-cols-6 gap-3 xl:gap-4 ${presets.length ? 'grid-rows-6' : 'grid-rows-5'}`}>
      {presets.map((amount, index) => amount === undefined
        ? <span key={index} aria-hidden="true" className="col-span-3 rounded-xl border border-dashed border-border" />
        : <button key={index} type="button" aria-label={t('Быстрая сумма наличными') + ' ' + money(amount)}
          className={`${KEYPAD_BUTTON} col-span-3 px-1 text-2xl font-semibold tabular-nums lg:text-3xl xl:text-4xl`}
          disabled={cashPresetsDisabled} onPointerDown={(event) => event.preventDefault()} onClick={() => onCashPreset(amount)}>
          {money(amount)}
        </button>)}
      {KEYS.map(key => (
        <button key={key} type="button" disabled={disabled}
          aria-label={key === 'backspace' ? t('Стереть цифру') : undefined}
          className={`${KEYPAD_BUTTON} col-span-2 text-3xl font-medium tabular-nums lg:text-4xl xl:text-5xl`}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => onKey(key)}>
          {key === 'backspace' ? '⌫' : key}
        </button>
      ))}
      <button type="button" className={`${KEYPAD_BUTTON} col-span-4 text-xl font-semibold lg:text-2xl`}
        disabled={disabled} onPointerDown={(event) => event.preventDefault()} onClick={onExact}>
        {exactLabel ?? t('Точная сумма')}
      </button>
      <button type="button" className={`${KEYPAD_BUTTON} col-span-2 text-3xl font-medium lg:text-4xl`}
        aria-label={t('Очистить сумму')} disabled={disabled}
        onPointerDown={(event) => event.preventDefault()} onClick={() => onKey('clear')}>
        C
      </button>
    </div>
  );
}
