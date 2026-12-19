import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, apiError } from '@/lib/api';
import { money } from '@/lib/format';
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
interface Offers { baseAmount: number; blocked: string | null; offers: Offer[] }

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
  const selected = offers.find((offer) => !offer.restricted && (choice === undefined ? offer.automatic : offer.id === choice));
  const changed = query.data && query.data.baseAmount !== Number(order.finalAmount);
  const blocked = changed ? 'Сумма изменилась. Откройте заказ заново.' : query.data?.blocked ?? null;
  // Without the list (no connection, an older server) the check is paid at its full price: payment never waits for it.
  const loaded = query.isError || (query.isSuccess && !query.isFetching);
  return {
    selected, offers, confirmed, blocked, setConfirmed, query,
    select(id: string) { setChoice(id); setConfirmed(false); },
    ready: open && loaded && !blocked && (!selected?.birthday || confirmed),
    payload: { promotionId: selected?.id, birthdayConfirmed: selected?.birthday ? confirmed : undefined },
  };
}

export type CheckoutDiscountState = ReturnType<typeof useCheckoutDiscount>;

/** «Скидки и акции» on the payment screen: the chosen promotion and the list to change it. */
export function CheckoutDiscount({ discount, busy, onChange, floating = false }: {
  discount: CheckoutDiscountState;
  busy: boolean;
  onChange: () => void;
  /** The list opens over the screen instead of pushing it down (the full-screen till, which never scrolls). */
  floating?: boolean;
}) {
  const { query, selected, offers, blocked, confirmed, setConfirmed } = discount;
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  if (query.isError) return <div className="text-sm text-text-muted" role="status">
    {t('Скидки не загрузились')}: {apiError(query.error)}{' '}
    <button type="button" className="px-1 py-2 font-medium text-primary" onClick={() => void query.refetch()}>{t('Повторить')}</button>
  </div>;
  if (query.isPending) return <p className="text-sm text-text-muted">{t('Проверяем скидки…')}</p>;
  if (blocked) return <p className="text-sm font-medium text-danger" role="alert">{t(blocked)}</p>;
  if (!offers.length) return null;
  function choose(id: string) {
    discount.select(id);
    onChange();
    setExpanded(false);
  }
  return <fieldset disabled={busy} className={`min-w-0 text-sm ${floating ? 'relative' : ''}`}>
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
      className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-left font-medium text-primary">
      <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary text-xs text-white">%</span>
      <span className="min-w-0 flex-1 break-words">{selected ? selected.name : t('Скидки и акции')}</span>
      {selected && <span className="whitespace-nowrap tabular-nums">−{money(selected.amount)}</span>}
      <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" className={expanded ? 'rotate-180' : ''}>
        <path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    </button>
    {expanded && <div className={`mt-1 max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-white ${
      floating ? 'absolute inset-x-0 top-full z-20 shadow-soft' : ''}`}>
      <button type="button" className="min-h-11 w-full px-3 text-left hover:bg-primary/5 aria-pressed:bg-primary/10" aria-pressed={!selected}
        onClick={() => choose('')}>{t('Без акции')}</button>
      {offers.map((offer) => <button type="button" key={offer.id} aria-pressed={selected?.id === offer.id}
        className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-primary/5 aria-pressed:bg-primary/10 disabled:text-text-muted"
        disabled={!!offer.restricted} onClick={() => choose(offer.id)}>
        <span className="min-w-0 break-words">{offer.name}{offer.type === 'percent' && ` · −${offer.value}%`}
          {offer.restricted ? <span className="block text-xs">{t(offer.restricted)}</span>
            : offer.birthday && <span className="block text-xs text-text-muted">{t('Для именинников')}</span>}</span>
        <span className="whitespace-nowrap font-medium tabular-nums">−{money(offer.amount)}</span>
      </button>)}
    </div>}
    {selected && <div className="mt-1 flex items-center justify-between gap-3 text-xs text-text-muted">
      <span>{t('До акции')} · {money(query.data?.baseAmount ?? 0)}</span>
      <button type="button" className="min-h-8 font-medium text-primary" onClick={() => choose('')}>{t('Убрать скидку')}</button>
    </div>}
    {selected?.birthday && <label className="flex min-h-10 cursor-pointer items-center gap-2">
      <input className="h-5 w-5 shrink-0 accent-primary" type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
      {t('Подтверждаю, что сегодня день рождения гостя')}
    </label>}
  </fieldset>;
}
