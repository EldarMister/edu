import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '@/components/Modal';
import { useQuery } from '@tanstack/react-query';
import { api, apiError } from '@/lib/api';
import { displayOrderNumber, money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { Order } from '@/types';

interface Offer {
  id: string;
  name: string;
  type: 'percent' | 'fixed';
  value: number;
  birthday: boolean;
  automatic: boolean;
  amount: number;
  finalAmount: number;
  /** Why this employee may not take payment with it, or null. */
  restricted: string | null;
}
interface Offers { baseAmount: number; blocked: string | null; offers: Offer[]; /** The cafe has ordo + connected. */ loyalty?: boolean }

/**
 * Promotions for the payment screen. The best automatic one the employee may use is chosen at once; the employee
 * may pick another or none. The server works the discount out again when the payment is taken.
 */
export function useCheckoutDiscount(order: Order, open: boolean) {
  const query = useQuery({
    queryKey: ['checkout-offers', order.id, order.updatedAt],
    queryFn: async () => (await api.get<Offers>(`/payments/${order.id}/promotions`)).data,
    enabled: open, retry: 1, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const [choice, setChoice] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  const offers = query.data?.offers ?? [];
  const selected = offers.find((offer) => !offer.restricted && (choice === undefined ? offer.automatic && !offer.birthday : offer.id === choice));
  const changed = query.data && query.data.baseAmount !== Number(order.finalAmount);
  const blocked = changed ? 'Сумма изменилась. Откройте заказ заново.' : query.data?.blocked ?? null;
  // Without the list (no connection, an older server) the check is paid at its full price: payment never waits for it.
  const loaded = query.isError || (query.isSuccess && !query.isFetching);
  return {
    selected, offers, confirmed, blocked, query, orderNumber: order.orderNumber,
    /** The choice made in the panel: a promotion (with the birthday confirmation, if it asks for one) or none. */
    apply(id: string, birthdayConfirmed = false) { setChoice(id); setConfirmed(birthdayConfirmed); },
    ready: open && loaded && !blocked && (!selected?.birthday || confirmed),
    payload: { promotionId: selected?.id, birthdayConfirmed: selected?.birthday ? confirmed : undefined },
  };
}

export type CheckoutDiscountState = ReturnType<typeof useCheckoutDiscount>;

const PercentIcon = () => <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor"
  strokeWidth="1.6" strokeLinecap="round"><path d="m5.5 14.5 9-9" /><circle cx="6.5" cy="6.5" r="1.8" /><circle cx="13.5" cy="13.5" r="1.8" /></svg>;

/**
 * The promotion on the payment screen. Without one there is a «Скидки и акции» row that opens the panel; a chosen
 * promotion replaces the row with a line under the amount: its name, the discount and a cross that takes it off.
 */
export function CheckoutDiscount({ discount, busy, onChange }: {
  discount: CheckoutDiscountState;
  busy: boolean;
  onChange: () => void;
}) {
  const { query, selected, offers, blocked } = discount;
  const t = useT();
  const [panel, setPanel] = useState(false);
  if (query.isError) return <div className="text-sm text-text-muted" role="status">
    {t('Скидки не загрузились')}: {apiError(query.error)}{' '}
    <button type="button" className="px-1 py-2 font-medium text-primary" onClick={() => void query.refetch()}>{t('Повторить')}</button>
  </div>;
  if (query.isPending) return <p className="min-h-10 py-2.5 text-sm text-text-muted">{t('Проверяем скидки…')}</p>;
  if (blocked) return <p className="text-sm font-medium text-danger" role="alert">{t(blocked)}</p>;
  if (!offers.length) return null;
  function apply(id: string, confirmed = false) {
    discount.apply(id, confirmed);
    onChange();
    setPanel(false);
  }
  return <fieldset disabled={busy} className="min-w-0 text-sm">
    {selected ? <div className="flex justify-center">
      <span className="inline-flex min-h-10 max-w-full items-center gap-1 rounded-full border border-primary/40 bg-primary/10 pl-3 text-text-primary">
        <button type="button" className="flex min-h-10 min-w-0 items-center gap-2 text-left" aria-haspopup="dialog"
          title={t('Скидки и акции')} onClick={() => setPanel(true)}>
          <span className="shrink-0 text-primary"><PercentIcon /></span>
          <span className="min-w-0 break-words font-medium">{selected.name}</span>
          <span className="whitespace-nowrap font-semibold tabular-nums">· −{money(selected.amount)}</span>
        </button>
        <button type="button" aria-label={t('Убрать скидку')} title={t('Убрать скидку')} onClick={() => apply('')}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-text-muted hover:text-text-primary">
          <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7"
            strokeLinecap="round"><path d="m4 4 8 8M12 4l-8 8" /></svg>
        </button>
      </span>
    </div> : <button type="button" aria-haspopup="dialog" onClick={() => setPanel(true)}
      className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-border px-4 text-left transition-colors hover:bg-background">
      <span className="shrink-0 text-text-muted"><PercentIcon /></span>
      <span className="min-w-0 flex-1 text-[15px] font-semibold text-text-primary">{t('Скидки и акции')}</span>
      <span className="shrink-0 text-text-muted">{t('Не выбрана')}</span>
      <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" className="shrink-0 text-text-muted">
        <path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>}
    {panel && createPortal(<DiscountPanel discount={discount} onApply={apply} onClose={() => setPanel(false)} />, document.body)}
  </fieldset>;
}

/**
 * The list of promotions for the check: the choice and the birthday confirmation take effect only on «Применить».
 * On the till it is a dialog in the middle of the screen made of the till's flat tiles; on a phone, a sheet.
 */
function DiscountPanel({ discount, onApply, onClose }: {
  discount: CheckoutDiscountState; onApply: (id: string, confirmed?: boolean) => void; onClose: () => void;
}) {
  const t = useT();
  const { offers, query } = discount;
  const [choice, setChoice] = useState(discount.selected?.id ?? '');
  const [confirmed, setConfirmed] = useState(discount.selected ? discount.confirmed : false);
  const chosen = offers.find((offer) => offer.id === choice && !offer.restricted);
  const base = query.data?.baseAmount ?? 0;
  const needsConfirmation = !!chosen?.birthday;
  const describe = (offer: Offer) => offer.restricted ? t(offer.restricted)
    : [offer.type === 'percent' ? `${t('Скидка')} ${offer.value}%` : t('Скидка'), offer.birthday && t('Для именинников')].filter(Boolean).join(' · ');
  const apply = () => onApply(chosen?.id ?? '', needsConfirmation && confirmed);
  const applyLabel = t(chosen ? 'Применить скидку' : 'Применить');
  const confirmLabel = t('Подтверждаю, что сегодня день рождения гостя');
  if (document.documentElement.hasAttribute('data-pos')) {
    const choices = [{ id: '', name: t('Без скидки') }, ...offers];
    return <Modal open kind="sheet" manageFocus title={t('Скидки и акции')} onClose={onClose} panelClassName="receipt-modal max-w-xl"
      footer={<div className="flex gap-2">
        <button type="button" className="btn-secondary btn-lg" onClick={onClose}>{t('Отмена')}</button>
        <button type="button" className="btn-primary btn-lg" disabled={needsConfirmation && !confirmed} onClick={apply}>{applyLabel}</button>
      </div>}>
      <p className="pos-discount-hint">{t('Доступные акции для заказа')} {displayOrderNumber(discount.orderNumber)}</p>
      <div role="radiogroup" aria-label={t('Скидки и акции')} className="pos-dialog-list">
        {choices.map((option) => {
          const offer = 'amount' in option ? option : undefined;
          const active = (chosen?.id ?? '') === option.id;
          return <button type="button" role="radio" key={option.id || 'none'} aria-checked={active} disabled={!!offer?.restricted}
            data-dialog-initial-focus={active || undefined}
            className={`pos-tile pos-discount-option${active ? ' pos-tile--accent' : ''}`}
            onClick={() => { if (!active) { setChoice(option.id); setConfirmed(false); } }}>
            <span className="min-w-0 flex-1">
              <span className="pos-discount-name">{option.name}</span>
              {offer && <span className="pos-discount-meta">{describe(offer)}</span>}
            </span>
            {offer && <span className="pos-discount-amount">−{money(offer.amount)}</span>}
          </button>;
        })}
      </div>
      {needsConfirmation && <label className="pos-tile pos-discount-confirm">
        <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        {confirmLabel}
      </label>}
      <dl className="pos-discount-totals">
        <div><dt>{t('Сумма заказа')}</dt><dd>{money(base)}</dd></div>
        <div><dt>{t('Скидка')}</dt><dd className="pos-discount-saving">{chosen ? '−' + money(chosen.amount) : money(0)}</dd></div>
        <div className="pos-discount-total"><dt>{t('Итого')}</dt><dd>{money(chosen?.finalAmount ?? base)}</dd></div>
      </dl>
    </Modal>;
  }
  const card = (active: boolean) => `flex min-h-14 w-full items-center gap-3 rounded-xl border px-4 py-2.5 text-left transition-colors disabled:cursor-default disabled:opacity-60 ${
    active ? 'border-primary bg-primary/10' : 'border-border hover:bg-background'}`;
  const mark = (active: boolean) => <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${
    active ? 'border-primary text-primary' : 'border-border'}`}>
    {active && <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3.5 8.5 3 3 6-7" /></svg>}
  </span>;
  const row = 'flex items-baseline justify-between gap-3';
  return <Modal open kind="sheet" everywhere manageFocus title={t('Скидки и акции')} onClose={onClose} panelClassName="max-w-md"
    footer={<button type="button" className="btn-primary btn-lg w-full" disabled={needsConfirmation && !confirmed}
      onClick={apply}>{applyLabel}</button>}>
    <div className="space-y-3 text-sm">
      <p className="text-text-muted">{t('Доступные акции для заказа')} {displayOrderNumber(discount.orderNumber)}</p>
      <div role="radiogroup" aria-label={t('Скидки и акции')} className="space-y-2">
        <button type="button" role="radio" aria-checked={!chosen} className={card(!chosen)} onClick={() => { setChoice(''); setConfirmed(false); }}>
          {mark(!chosen)}<span className="text-[15px] text-text-primary">{t('Без скидки')}</span>
        </button>
        {offers.map((offer) => <button type="button" role="radio" key={offer.id} aria-checked={chosen?.id === offer.id} disabled={!!offer.restricted}
          className={card(chosen?.id === offer.id)} onClick={() => { if (choice !== offer.id) { setChoice(offer.id); setConfirmed(false); } }}>
          {mark(chosen?.id === offer.id)}
          <span className="min-w-0 flex-1">
            <span className="block break-words text-[15px] font-semibold text-text-primary">{offer.name}</span>
            <span className="block text-xs text-text-muted">{describe(offer)}</span>
          </span>
          <span className="whitespace-nowrap font-semibold tabular-nums text-success">−{money(offer.amount)}</span>
        </button>)}
      </div>
      {needsConfirmation && <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-text-primary">
        <input className="h-5 w-5 shrink-0 accent-primary" type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        {confirmLabel}
      </label>}
      <dl className="space-y-2 border-t border-border pt-3 text-[15px]">
        <div className={row}><dt className="text-text-secondary">{t('Сумма заказа')}</dt><dd className="tabular-nums">{money(base)}</dd></div>
        <div className={row}><dt className="text-text-secondary">{t('Скидка')}</dt>
          <dd className="tabular-nums text-success">{chosen ? '−' + money(chosen.amount) : money(0)}</dd></div>
        <div className={row}><dt className="font-semibold">{t('Итого')}</dt>
          <dd className="text-2xl font-bold tabular-nums">{money(chosen?.finalAmount ?? base)}</dd></div>
      </dl>
    </div>
  </Modal>;
}
