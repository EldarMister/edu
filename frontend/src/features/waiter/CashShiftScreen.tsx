import type { FormEvent } from 'react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { Toggle } from '@/components/Toggle';
import { IconCash } from '@/features/admin/components/icons';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { animatePaymentButton, PaymentKeypad, type PaymentKey } from './PaymentKeypad';
import { normalizeAmount } from './paymentAmounts';

/**
 * Opening and closing a cash shift on the till, laid out as the payment screen: the keypad on the left,
 * the counted cash on the right. `expected` is set when the shift closes: the difference shows while the cash is typed in.
 */
export function CashShiftScreen({ registerName, expected, amount, onAmount, comment, onComment, employeeShifts, valid, busy, error, onClose, onSubmit }: {
  registerName: string | null;
  expected: number | null;
  amount: string;
  onAmount: (amount: string) => void;
  comment: string;
  onComment: (comment: string) => void;
  /** «Закрыть смены сотрудников», for those who may do it. */
  employeeShifts?: { checked: boolean; onChange: (checked: boolean) => void };
  valid: boolean;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const t = useT();
  const closing = expected !== null;
  const title = t(closing ? 'Закрытие кассовой смены' : 'Открытие кассовой смены') + (registerName ? ' · ' + registerName : '');
  const difference = closing && valid ? Math.round(Number(amount) * 100 - expected * 100) / 100 : null;

  function change(value: string) {
    const next = normalizeAmount(value);
    if (next !== null) onAmount(next);
  }

  function pressKey(key: PaymentKey) {
    if (key === 'clear') onAmount('');
    else if (key === 'backspace') onAmount(amount.slice(0, -1));
    else change((amount === '0' && key !== '.' ? '' : amount) + key);
  }

  return (
    <Modal open kind="screen" everywhere dismissible={!busy} title={title} onClose={onClose}>
      <form onSubmit={onSubmit} onClickCapture={animatePaymentButton}
        className="grid h-full min-h-[32rem] grid-cols-[minmax(0,9fr)_minmax(0,11fr)]">
        <aside className="flex justify-center border-r border-border bg-background p-4 min-[900px]:p-6 xl:p-8">
          {/* The wide key: nothing in the drawer when the shift opens, as much as expected when it closes. */}
          <PaymentKeypad disabled={busy} onKey={pressKey} showCashPresets={false} cashPresets={[]} cashPresetsDisabled onCashPreset={() => undefined}
            exactLabel={t(closing ? 'По расчёту' : 'Размена нет')} onExact={() => change(String(Math.max(0, expected ?? 0)))} />
        </aside>
        <div className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-[clamp(0.75rem,2.2vh,1.5rem)] px-5 py-[clamp(1rem,3vh,2.5rem)] min-[900px]:px-8 xl:px-12">
          {closing ? <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="text-xl font-medium text-text-secondary xl:text-2xl">{t('По расчёту в кассе')}</h3>
            <p className="text-4xl font-semibold tabular-nums text-text-primary xl:text-5xl">{money(expected)}</p>
          </div> : <h3 className="text-xl font-medium text-text-secondary xl:text-2xl">{t('Пересчитайте наличные в ящике')}</h3>}

          <label className="grid min-h-[clamp(4rem,10vh,6rem)] cursor-text grid-cols-[minmax(0,1fr)_minmax(7rem,50%)] items-center gap-x-3 rounded-xl border border-primary bg-primary/5 px-3 py-1.5 text-lg ring-1 ring-inset ring-primary/30 min-[900px]:px-5 xl:text-xl">
            <span className="flex min-w-0 items-center gap-3 font-medium text-text-primary">
              <span aria-hidden="true" className="shrink-0 text-primary"><IconCash /></span>
              <span className="min-w-0 break-words">{t(closing ? 'Осталось в ящике' : 'Остаток в кассе')}</span>
            </span>
            <span className="flex min-w-0 items-baseline gap-1.5">
              <input type="text" inputMode="none" autoFocus disabled={busy} value={amount} placeholder="0"
                className="w-full min-w-0 bg-transparent py-1 text-right text-3xl font-semibold tabular-nums text-text-primary outline-none placeholder:text-text-light lg:text-4xl"
                onChange={(event) => change(event.target.value)} />
              <span aria-hidden="true" className="text-sm text-text-muted">с</span>
            </span>
          </label>

          {closing ? <>
            <div aria-live="polite" className="flex min-h-8 items-baseline justify-between gap-3 text-lg">
              <span className="text-text-muted">{t(difference === null || difference === 0 ? 'Разница' : difference < 0 ? 'Недостача' : 'Излишек')}</span>
              <span className={`text-2xl font-semibold tabular-nums ${difference === null ? 'text-text-light'
                : difference === 0 ? 'text-success' : difference < 0 ? 'text-danger' : 'text-warning'}`}>
                {difference === null ? '—' : money(Math.abs(difference))}
              </span>
            </div>
            <label className="block text-base font-medium text-text-secondary">{t('Комментарий')}
              <input className="input mt-2 h-14 w-full text-lg" value={comment} maxLength={500} disabled={busy}
                onChange={(event) => onComment(event.target.value)} />
            </label>
            {employeeShifts && <div className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border px-3 text-lg min-[900px]:px-5">
              <span className="text-text-primary">{t('Закрыть смены сотрудников')}</span>
              <Toggle ariaLabel={t('Закрыть смены сотрудников')} checked={employeeShifts.checked} disabled={busy} onChange={employeeShifts.onChange} />
            </div>}
            <p className="text-base text-text-muted">
              {t('Если забираете выручку, сначала проведите инкассацию. При закрытии укажите сумму, которую оставили в ящике.')}
            </p>
          </> : <p className="text-base text-text-muted">{t('Если размена нет, введите 0.')}</p>}

          {error && <p role="alert" className="text-base text-danger">{error}</p>}

          <div className="mt-auto flex items-center gap-3 border-t border-border pt-[clamp(0.5rem,1.5vh,1rem)]">
            <button type="button" className="payment-button btn-secondary btn-lg h-[clamp(3.5rem,8.5vh,5rem)] grow whitespace-nowrap text-lg xl:text-xl"
              disabled={busy} onClick={onClose}>{t('Отмена')}</button>
            <button type="submit" className="payment-button payment-accept btn-primary btn-lg h-[clamp(3.5rem,8.5vh,5rem)] grow text-lg font-semibold xl:text-xl"
              disabled={!valid || busy}>{busy ? <Spinner /> : t(closing ? 'Закрыть смену' : 'Открыть смену')}</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
