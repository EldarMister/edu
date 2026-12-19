import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { IconCard, IconCash, IconQr } from '@/features/admin/components/icons';
import { displayOrderNumber, money, orderPlaceLabel } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { Order } from '@/types';
import { PaymentKeypad, type PaymentKey } from './PaymentKeypad';
import { normalizeAmount, quickCashAmounts, tenderTotals, type TenderAmounts, type TenderMethod } from './paymentAmounts';
import { PaymentQrPreview } from './PaymentQrPreview';
import { SplitBillMenu } from './SplitBillMenu';
import type { AmountSplitMode, SplitMode } from './splitBillModel';

const METHODS = [
  { value: 'cash', label: 'Наличные', Icon: IconCash },
  { value: 'card', label: 'Карта', Icon: IconCard },
  { value: 'qr', label: 'QR-код', Icon: IconQr },
] as const;
const EMPTY = { cash: '', card: '', qr: '' };

function animatePaymentButton(event: MouseEvent<HTMLDivElement>) {
  const button = event.target instanceof Element ? event.target.closest('button.payment-button') : null;
  if (!button || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  button.animate(
    [{ scale: '1' }, { scale: '0.96', offset: 0.3 }, { scale: '1' }],
    { duration: 160, easing: 'ease-out' },
  );
}

export function FullScreenPayment({ order, total, discount, ready, enabled, qrImageUrl, allItemsServed, open, busy, error,
  splitOpen, onClose, onSplitAmount, onSplitItems, onConfirm, printOption }: {
  order: Order;
  /** What the guest pays: the check with the chosen promotion. */
  total: number;
  /** «Скидки и акции» under the total. */
  discount?: ReactNode;
  /** The promotions are loaded and, for a birthday, confirmed. */
  ready: boolean;
  enabled: readonly string[];
  qrImageUrl: string | null;
  allItemsServed: boolean;
  open: boolean;
  busy: boolean;
  error: string;
  splitOpen: boolean;
  onClose: () => void;
  onSplitAmount: (mode: AmountSplitMode) => void;
  onSplitItems?: () => void;
  onConfirm: (amounts: TenderAmounts, active: TenderMethod) => void;
  printOption?: React.ReactNode;
}) {
  const t = useT();
  const [draft, setDraft] = useState(EMPTY);
  const [active, setActive] = useState<TenderMethod>();
  const replaceAmount = useRef(true);
  const [splitAnchor, setSplitAnchor] = useState<HTMLButtonElement | null>(null);
  const splitTrigger = useRef<HTMLButtonElement>(null);
  const prevSplitOpen = useRef(false);
  const methods = METHODS.filter(({ value }) => enabled.includes(value));
  const selected = active && enabled.includes(active) ? active : undefined;
  const entered = {
    cash: enabled.includes('cash') ? Number(draft.cash) || 0 : 0,
    card: enabled.includes('card') ? Number(draft.card) || 0 : 0,
    qr: enabled.includes('qr') ? Number(draft.qr) || 0 : 0,
  };
  const { amounts, remaining, change, over } = tenderTotals(total, entered);
  const showQrWarning = !qrImageUrl && (selected === 'qr' || entered.qr > 0);
  const qrMissing = !qrImageUrl && (entered.qr > 0 || (total === 0 && selected === 'qr'));
  const canSplitAmount = methods.some(({ value }) => value !== 'qr' || !!qrImageUrl) && Math.round(total * 100) >= 2;
  const availableSplitModes: SplitMode[] = [];
  if (allItemsServed && canSplitAmount) availableSplitModes.push('amount', 'equal');
  if (allItemsServed && onSplitItems) availableSplitModes.push('items');
  const cashDue = amounts.cash + remaining;
  // Shown from the order total when nothing is left for cash, so the row keeps its place.
  const cashPresets = enabled.includes('cash') ? quickCashAmounts(cashDue > 0 ? cashDue : total) : [];
  const canConfirm = ready && selected && allItemsServed && !busy && !remaining && !over && !qrMissing;
  const qrLink = qrImageUrl && (selected === 'qr' || entered.qr > 0)
    ? <PaymentQrPreview url={qrImageUrl} modal amount={entered.qr > 0 ? entered.qr : total} /> : null;

  useEffect(() => {
    if (prevSplitOpen.current && !splitOpen) splitTrigger.current?.focus({ preventScroll: true });
    prevSplitOpen.current = splitOpen;
  }, [splitOpen]);

  function focusTender(method: TenderMethod) {
    setActive(method);
    replaceAmount.current = true;
  }

  function activate(method: TenderMethod) {
    if (entered[method] > 0) return;
    replaceAmount.current = true;

    if (remaining > 0) {
      setDraft((current) => ({ ...current, [method]: String(remaining) }));
    } else if (METHODS.filter(({ value }) => entered[value] > 0).length === 1 && !over) {
      // Переключение единственного способа оплаты, пока кассир не разделил сумму.
      setDraft({ ...EMPTY, [method]: String(total) });
    }
  }

  function changeAmount(method: TenderMethod, value: string) {
    const next = normalizeAmount(value);
    if (next === null) return;
    setDraft((current) => ({ ...current, [method]: next }));
    replaceAmount.current = false;
  }

  function pressKey(key: PaymentKey) {
    if (!selected) return;
    if (key === 'clear') {
      changeAmount(selected, '');
      return;
    }
    const value = draft[selected];
    if (key === 'backspace') {
      changeAmount(selected, value.slice(0, -1));
      return;
    }
    const base = replaceAmount.current || (value === '0' && key !== '.') ? '' : value;
    changeAmount(selected, base + key);
  }

  function applyCashPreset(amount: number) {
    setActive('cash');
    changeAmount('cash', String(amount));
    replaceAmount.current = true;
  }

  function exactAmount() {
    if (!selected) return;
    const other = METHODS.reduce((sum, { value }) => value === selected ? sum : sum + Math.round(entered[value] * 100), 0);
    changeAmount(selected, String(Math.max(0, Math.round(total * 100) - other) / 100));
    replaceAmount.current = true;
  }

  return (
    <Modal open={open} fullScreen title={`${t('Оплата заказа')} · ${displayOrderNumber(order.orderNumber)}`}
      onClose={() => { if (!busy && !splitOpen) onClose(); }}>
      <div className="grid h-full min-h-[36rem] grid-cols-[minmax(0,9fr)_minmax(0,11fr)]" onClickCapture={animatePaymentButton}>
        <aside className="flex justify-center border-r border-border bg-background p-4 min-[900px]:p-6 xl:p-8">
          <PaymentKeypad disabled={busy || !selected} onKey={pressKey} onExact={exactAmount}
            showCashPresets={enabled.includes('cash')} cashPresets={cashPresets}
            cashPresetsDisabled={busy || cashDue <= 0 || (selected !== undefined && selected !== 'cash')}
            onCashPreset={applyCashPreset} />
        </aside>
        {/* Everything fits the screen: spacing and row heights follow the window height (vh), so nothing scrolls. */}
        <div className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-[clamp(0.75rem,2.2vh,1.5rem)] px-5 py-[clamp(1rem,3vh,2.5rem)] min-[900px]:px-8 xl:px-12">
          <div>
            <p className="text-base text-text-muted">{orderPlaceLabel(order, t)}</p>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="text-xl font-medium text-text-secondary xl:text-2xl">{t('К оплате')}</h3>
              <p className="text-4xl font-semibold tabular-nums text-text-primary xl:text-5xl">{money(total)}</p>
            </div>
            {discount && <div className="mt-2">{discount}</div>}
          </div>

          {!allItemsServed && <p role="alert" className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">
            {t('Нельзя принять оплату: есть неподанные блюда.')}
          </p>}

          {methods.length > 0 ? <fieldset disabled={busy} className="min-w-0">
            <legend className="mb-[clamp(0.5rem,1.2vh,0.75rem)] text-base font-medium text-text-secondary">{t('Способ оплаты')}</legend>
            <div className="grid gap-[clamp(0.5rem,1.2vh,0.75rem)]">
              {methods.map(({ value, label, Icon }) => (
                <label key={value}
                  className={`grid min-h-[clamp(3.5rem,8.5vh,5rem)] cursor-text grid-cols-[minmax(0,1fr)_minmax(5.5rem,40%)] items-center gap-x-3 rounded-xl border px-3 py-1.5 text-lg transition-colors min-[900px]:px-5 xl:text-xl ${
                    selected === value ? 'border-primary bg-primary/5 ring-1 ring-inset ring-primary/30' : 'border-border hover:bg-background'
                  }`}>
                  <span className="flex min-w-0 items-center gap-3 font-medium text-text-primary">
                    <span aria-hidden="true" className={`shrink-0 ${selected === value ? 'text-primary' : 'text-text-muted'}`}><Icon /></span>
                    <span className="min-w-0">
                      <span className="block break-words">{t(label)}</span>
                      {/* The change sits under «Наличные», so the row keeps its height. */}
                      {value === 'cash' && <span className="block text-sm font-normal text-text-secondary" aria-live="polite">
                        {!over && change > 0 && `${t('Сдача')} ${money(change)}`}
                      </span>}
                    </span>
                  </span>
                  <span className="flex min-w-0 items-baseline gap-1.5">
                    <input aria-label={t(label)} type="text" inputMode="none"
                      className="w-full min-w-0 bg-transparent py-1 text-right text-2xl font-semibold tabular-nums text-text-primary outline-none placeholder:text-text-light lg:text-3xl"
                      value={draft[value]} placeholder="0" onFocus={() => focusTender(value)}
                      onClick={() => activate(value)}
                      onKeyDown={(event) => { if (event.key === 'Enter') activate(value); }}
                      onChange={(event) => changeAmount(value, event.target.value)} />
                    <span aria-hidden="true" className="text-sm text-text-muted">с</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset> : <p role="alert" className="text-sm text-warning">{t('Нет доступных способов оплаты')}</p>}

          {showQrWarning && <p role="alert" className="text-sm text-warning">
            {t('QR-код не загружен. Добавьте его в настройках или выберите другой способ оплаты.')}
          </p>}
          <div className="space-y-[clamp(0.25rem,1vh,0.75rem)] border-t border-border pt-[clamp(0.5rem,1.5vh,1rem)] text-base">
            <div aria-live="polite">
              {over ? <p className="text-danger">{t('Сумма превышает итог заказа')}</p> : (
                <div className="flex justify-between gap-3">
                  <span className="text-text-muted">{t('Осталось к оплате')}</span>
                  <span className="font-medium text-text-primary">{money(remaining)}</span>
                </div>
              )}
            </div>
            {/* «Напечатать товарный чек» and the QR for the guest share one row. */}
            {(printOption || qrLink) && <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4">
              {printOption}
              {qrLink && <span className="ml-auto">{qrLink}</span>}
            </div>}
            {error && <p role="alert" className="text-danger">{error}</p>}
          </div>

          <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-border pt-[clamp(0.5rem,1.5vh,1rem)]">
            <button ref={splitTrigger} type="button" className="payment-button btn-secondary btn-lg h-[clamp(3.5rem,8.5vh,5rem)] grow whitespace-nowrap text-lg xl:text-xl"
              disabled={busy || splitOpen || !ready || !availableSplitModes.length}
              aria-haspopup="dialog" aria-expanded={!!splitAnchor}
              onClick={(event) => setSplitAnchor(splitAnchor ? null : event.currentTarget)}>
              {t('Разделить')}
            </button>
            {splitAnchor && !busy && !splitOpen && <SplitBillMenu anchor={splitAnchor} modes={['amount', 'items', 'equal']}
              availableModes={availableSplitModes} onClose={() => setSplitAnchor(null)}
              onSelect={(mode) => { if (mode === 'items') onSplitItems?.(); else onSplitAmount(mode); }} />}
            <button type="button" className="payment-button payment-accept btn-primary btn-lg h-[clamp(3.5rem,8.5vh,5rem)] grow text-lg font-semibold xl:text-xl"
              disabled={!canConfirm} onClick={() => { if (canConfirm) onConfirm(amounts, selected); }}>
              {busy ? <Spinner /> : t('Принять оплату')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
