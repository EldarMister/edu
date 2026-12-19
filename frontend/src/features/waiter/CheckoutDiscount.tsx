import { useEffect, useRef, useState } from 'react';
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

const PercentIcon = () => <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor"
  strokeWidth="1.6" strokeLinecap="round"><path d="m5.5 14.5 9-9" /><circle cx="6.5" cy="6.5" r="1.8" /><circle cx="13.5" cy="13.5" r="1.8" /></svg>;

/**
 * The promotion on the payment screen. Promotions are rare, so it stays a small neutral button in the till's colours
 * that opens a short menu; a chosen promotion reads as one quiet line with its discount and a cross to take it off.
 */
export function CheckoutDiscount({ discount, busy, onChange, floating = false }: {
  discount: CheckoutDiscountState;
  busy: boolean;
  onChange: () => void;
  /** The menu opens over the screen instead of pushing it down (the full-screen till, which never scrolls). */
  floating?: boolean;
}) {
  const { query, selected, offers, blocked, confirmed, setConfirmed } = discount;
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const root = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setExpanded(false); };
    // Escape closes only the menu: the payment window closes on an Escape nobody has handled yet.
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setExpanded(false); } };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key); };
  }, [expanded]);
  if (query.isError) return <div className="text-sm text-text-muted" role="status">
    {t('Скидки не загрузились')}: {apiError(query.error)}{' '}
    <button type="button" className="px-1 py-2 font-medium text-primary" onClick={() => void query.refetch()}>{t('Повторить')}</button>
  </div>;
  if (query.isPending) return <p className="min-h-10 py-2.5 text-sm text-text-muted">{t('Проверяем скидки…')}</p>;
  if (blocked) return <p className="text-sm font-medium text-danger" role="alert">{t(blocked)}</p>;
  if (!offers.length) return null;
  function choose(id: string) {
    discount.select(id);
    onChange();
    setExpanded(false);
  }
  const check = <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round"><path d="m3.5 8.5 3 3 6-7" /></svg>;
  const item = 'flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left hover:bg-background disabled:cursor-default disabled:text-text-muted disabled:hover:bg-transparent';
  return <fieldset ref={root} disabled={busy} className="relative min-w-0 text-sm">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="flex min-w-0 max-w-full items-center gap-1">
      <button type="button" aria-haspopup="menu" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className={`inline-flex min-h-10 min-w-0 items-center gap-2 rounded-lg border border-border px-3 text-left transition-colors hover:bg-background ${
          selected ? 'text-text-primary' : 'text-text-secondary'}`}>
        <span className="shrink-0 text-text-muted"><PercentIcon /></span>
        <span className="min-w-0 break-words">{selected ? selected.name : t('Скидка')}</span>
        {selected && <span className="whitespace-nowrap font-semibold tabular-nums">−{money(selected.amount)}</span>}
        <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" className={`shrink-0 text-text-muted ${expanded ? 'rotate-180' : ''}`}>
          <path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>
      {selected && <button type="button" aria-label={t('Убрать скидку')} title={t('Убрать скидку')} onClick={() => choose('')}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-text-muted hover:bg-background hover:text-text-primary">
        <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7"
          strokeLinecap="round"><path d="m4 4 8 8M12 4l-8 8" /></svg>
      </button>}
      </span>
      {selected && <span className="text-xs text-text-muted">{t('До акции')} {money(query.data?.baseAmount ?? 0)}</span>}
    </div>
    {expanded && <div role="menu" className={`mt-1 max-h-64 overflow-y-auto rounded-xl border border-border bg-card py-1 shadow-soft ${
      floating ? 'absolute left-0 top-full z-20 w-[min(24rem,100%)]' : ''}`}>
      <button type="button" role="menuitemradio" aria-checked={!selected} className={item} onClick={() => choose('')}>
        <span className="w-4 shrink-0 text-primary">{!selected && check}</span>
        <span className="min-w-0 flex-1">{t('Без акции')}</span>
      </button>
      {offers.map((offer) => <button type="button" role="menuitemradio" key={offer.id} aria-checked={selected?.id === offer.id}
        className={item} disabled={!!offer.restricted} onClick={() => choose(offer.id)}>
        <span className="w-4 shrink-0 text-primary">{selected?.id === offer.id && check}</span>
        <span className="min-w-0 flex-1 break-words">{offer.name}{offer.type === 'percent' && ` · −${offer.value}%`}
          {offer.restricted ? <span className="block text-xs">{t(offer.restricted)}</span>
            : offer.birthday && <span className="block text-xs text-text-muted">{t('Для именинников')}</span>}</span>
        <span className="whitespace-nowrap font-medium tabular-nums">−{money(offer.amount)}</span>
      </button>)}
    </div>}
    {selected?.birthday && <label className="mt-1 flex min-h-10 cursor-pointer items-center gap-2 text-text-secondary">
      <input className="h-5 w-5 shrink-0 accent-primary" type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
      {t('Подтверждаю, что сегодня день рождения гостя')}
    </label>}
  </fieldset>;
}
