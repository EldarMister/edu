import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { api, apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { Order } from '@/types';
import type { CheckoutDiscountState } from './CheckoutDiscount';

interface TillClient {
  id: string;
  name: string;
  cardNumber: string | null;
  /** Has the ordo + app; otherwise written down by the cafe itself. */
  fromApp: boolean;
  group: string;
  program: 'bonus' | 'discount';
  percent: number;
  balance: number;
  birthdayToday: boolean;
}
interface Quote {
  baseAmount: number;
  finalAmount: number;
  promotionAmount: number;
  loyalty: { program: TillClient['program']; percent: number; balance: number; discount: number; spent: number; maxSpend: number; earned: number } | null;
}
type Selection = CheckoutDiscountState['payload'] & { clientId?: string; bonuses?: number };

/** The check with the promotion and the guest, as the server will work it out when the payment is taken. */
function useQuote(order: Order, { promotionId, birthdayConfirmed, clientId, bonuses }: Selection, enabled: boolean) {
  return useQuery({
    queryKey: ['checkout-quote', order.id, order.updatedAt, promotionId ?? null, !!birthdayConfirmed, clientId, bonuses ?? 'all'],
    queryFn: async () => (await api.post<Quote>(`/payments/${order.id}/quote`, { promotionId, birthdayConfirmed, clientId, bonuses })).data,
    enabled: enabled && !!clientId, placeholderData: keepPreviousData, retry: 1, gcTime: 30_000, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
}

/** Bonuses are never typed in: all that the cafe allows for this check, worked out by the server, or none. */
const bonusesOf = (spend: boolean) => spend ? undefined : 0;

/** The guest of ordo + on the payment screen. Until one is chosen, the check is paid as before. */
export function useCheckoutClient(order: Order, open: boolean, discount: CheckoutDiscountState) {
  const [chosen, setChosen] = useState<{ client: TillClient; spend: boolean }>();
  const selection = { ...discount.payload, clientId: chosen?.client.id, bonuses: bonusesOf(chosen?.spend ?? true) };
  const query = useQuote(order, selection, open);
  const quote = chosen && !query.isPlaceholderData ? query.data : undefined;
  return {
    order, client: chosen?.client, quote, query, promotion: discount.payload,
    offered: !!discount.query.data?.loyalty,
    choose: (client?: TillClient, spend = true) => setChosen(client && { client, spend }),
    ready: !chosen || (!!quote && !query.isError),
    /** What the guest pays; undefined — no guest, or their conditions are still loading. */
    total: quote?.finalAmount,
    payload: chosen && quote ? { clientId: chosen.client.id, bonuses: quote.loyalty?.spent ?? 0 } : {},
  };
}

export type CheckoutClientState = ReturnType<typeof useCheckoutClient>;

const PersonIcon = () => <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor"
  strokeWidth="1.6" strokeLinecap="round"><circle cx="10" cy="6.75" r="3.25" /><path d="M3.75 16.5c.8-3 3.2-4.5 6.25-4.5s5.45 1.5 6.25 4.5" /></svg>;

/** Under the amount: a row that opens the search; a chosen guest replaces it with their name and what the visit gives them. */
export function CheckoutClient({ state, busy, onChange }: { state: CheckoutClientState; busy: boolean; onChange: () => void }) {
  const t = useT();
  const [panel, setPanel] = useState(false);
  if (!state.offered) return null;
  const { client, quote, query } = state;
  function choose(next?: TillClient, spend?: boolean) {
    state.choose(next, spend);
    onChange();
    setPanel(false);
  }
  const loyalty = quote?.loyalty;
  const effect = !loyalty ? null : loyalty.program === 'discount' ? loyalty.discount > 0 && `−${money(loyalty.discount)}`
    : [loyalty.spent > 0 && `−${money(loyalty.spent)}`, loyalty.earned > 0 && `+${money(loyalty.earned)}`].filter(Boolean).join(' · ');
  return <fieldset disabled={busy} className="mt-3 min-w-0 text-sm">
    {client ? <>
      <div className="flex justify-center">
        <span className="inline-flex min-h-10 max-w-full items-center gap-1 rounded-full border border-primary/40 bg-primary/10 pl-3 text-text-primary">
          <button type="button" className="flex min-h-10 min-w-0 items-center gap-2 text-left" aria-haspopup="dialog" title={t('Клиент ordo +')}
            onClick={() => setPanel(true)}>
            <span className="shrink-0 text-primary"><PersonIcon /></span>
            <span className="min-w-0 break-words font-medium">{client.name}</span>
            {effect && <span className="whitespace-nowrap font-semibold tabular-nums">· {effect}</span>}
          </button>
          <button type="button" aria-label={t('Убрать клиента')} title={t('Убрать клиента')} onClick={() => choose()}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-text-muted hover:text-text-primary">
            <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7"
              strokeLinecap="round"><path d="m4 4 8 8M12 4l-8 8" /></svg>
          </button>
        </span>
      </div>
      {query.isError && <p role="alert" className="mt-1 text-center text-danger">{apiError(query.error)}{' '}
        <button type="button" className="px-1 py-2 font-medium text-primary" onClick={() => void query.refetch()}>{t('Повторить')}</button>
      </p>}
    </> : <button type="button" aria-haspopup="dialog" onClick={() => setPanel(true)}
      className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-border px-4 text-left transition-colors hover:bg-background">
      <span className="shrink-0 text-text-muted"><PersonIcon /></span>
      <span className="min-w-0 flex-1 text-[15px] font-semibold text-text-primary">{t('Клиент ordo +')}</span>
      <span className="shrink-0 text-text-muted">{t('Не выбран')}</span>
      <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" className="shrink-0 text-text-muted">
        <path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>}
    {panel && createPortal(<ClientPanel state={state} onApply={choose} onClose={() => setPanel(false)} />, document.body)}
  </fieldset>;
}

const conditions = (client: TillClient, t: (text: string) => string) =>
  `${client.group} · ${t(client.program === 'bonus' ? 'Бонусы' : 'Скидка')} ${client.percent}%`;

/**
 * First the guest, then what the visit gives them. With bonuses to spend there are two buttons, each with what is left to
 * pay: spend all that the check allows, or none. On the till a dialog of the till's flat tiles; on a phone a sheet.
 */
function ClientPanel({ state, onApply, onClose }: {
  state: CheckoutClientState; onApply: (client: TillClient, spend: boolean) => void; onClose: () => void;
}) {
  const t = useT();
  const pos = document.documentElement.hasAttribute('data-pos');
  const [client, setClient] = useState(state.client);
  const selection = { ...state.promotion, clientId: client?.id };
  const query = useQuote(state.order, { ...selection, bonuses: bonusesOf(true) }, true);
  const quote = client && !query.isPlaceholderData && !query.isError ? query.data : undefined;
  const loyalty = quote?.loyalty;
  const choice = !!loyalty && loyalty.spent > 0;
  const unspent = useQuote(state.order, { ...selection, bonuses: bonusesOf(false) }, choice);
  const kept = choice && !unspent.isPlaceholderData && !unspent.isError ? unspent.data : undefined;
  const failed = query.isError ? query : choice && unspent.isError ? unspent : undefined;
  const tile = 'pos-tile pos-discount-option';
  const card = 'flex min-h-14 w-full items-center gap-3 rounded-xl border border-border px-4 py-2.5 text-left transition-colors hover:bg-background';
  const line = pos ? undefined : 'flex items-baseline justify-between gap-3';
  const row = (label: string, value: string, saving = false) => <div className={line}>
    <dt className={pos ? undefined : 'text-text-secondary'}>{t(label)}</dt>
    <dd className={pos ? saving ? 'pos-discount-saving' : undefined : `tabular-nums ${saving ? 'text-success' : ''}`}>{value}</dd>
  </div>;
  const answer = (look: string, label: string, total: number, spend: boolean) =>
    <button type="button" className={`${look} min-h-16 min-w-0 flex-col gap-0.5 px-2 py-2 text-base tabular-nums`} onClick={() => onApply(client!, spend)}>
      <span>{label}</span><span className="text-[13px] font-normal opacity-80">{t('К оплате')} {money(total)}</span>
    </button>;
  const footer = client && loyalty && (!choice
    ? <button type="button" className="btn-primary btn-lg w-full" onClick={() => onApply(client, true)}>{t('Применить')}</button>
    : kept && <div className="grid grid-cols-2 gap-2">
      {answer('btn-secondary', t('Не списывать'), kept.finalAmount, false)}
      {answer('btn-primary', `${t('Списать')} ${money(loyalty.spent)}`, quote.finalAmount, true)}
    </div>);
  return <Modal open kind="sheet" everywhere={!pos} manageFocus title={t('Клиент ordo +')} onClose={onClose} footer={footer}
    panelClassName={pos ? 'receipt-modal max-w-xl' : 'max-w-md'}>
    {!client ? <ClientSearch option={pos ? tile : card} pos={pos} onPick={setClient} /> : <div className={pos ? undefined : 'space-y-3 text-sm'}>
      <div className={`flex items-center justify-between gap-3 ${pos ? 'pos-client-card' : 'rounded-xl bg-background py-2 pl-4 pr-2'}`}>
        <div className="min-w-0">
          <p className={pos ? 'pos-discount-name' : 'break-words text-[15px] font-semibold text-text-primary'}>{client.name}</p>
          <p className={pos ? 'pos-discount-meta' : 'text-xs text-text-muted'}>{conditions(client, t)}
            {client.birthdayToday && ` · ${t('Сегодня день рождения')}`}</p>
        </div>
        <button type="button" className="min-h-11 shrink-0 px-2 font-medium text-primary" onClick={() => setClient(undefined)}>{t('Другой клиент')}</button>
      </div>
      {failed ? <p role="alert" className="text-sm text-danger">{apiError(failed.error)}{' '}
        <button type="button" className="px-1 py-2 font-medium text-primary" onClick={() => void failed.refetch()}>{t('Повторить')}</button></p>
        : quote && loyalty && (!choice || kept) ? <dl className={pos ? 'pos-discount-totals' : 'space-y-2 pt-1 text-[15px]'}>
          {row('Сумма заказа', money(quote.baseAmount))}
          {quote.promotionAmount > 0 && row('Акция', `−${money(quote.promotionAmount)}`, true)}
          {loyalty.discount > 0 && row('Скидка клиента', `−${money(loyalty.discount)}`, true)}
          {loyalty.program === 'bonus' && row('Бонусов у клиента', money(Math.max(0, loyalty.balance)))}
          {choice ? row('Можно списать на этот чек', money(loyalty.spent)) : <>
            <div className={pos ? 'pos-discount-total' : line}><dt className={pos ? undefined : 'font-semibold'}>{t('Итого')}</dt>
              <dd className={pos ? undefined : 'text-2xl font-bold tabular-nums'}>{money(quote.finalAmount)}</dd></div>
            {loyalty.program === 'bonus' && row('Начислим бонусов', `+${money(loyalty.earned)}`)}
          </>}
        </dl> : <div className="grid min-h-24 place-items-center"><Spinner /></div>}
    </div>}
  </Modal>;
}

function ClientSearch({ option, pos, onPick }: { option: string; pos: boolean; onPick: (client: TillClient) => void }) {
  const t = useT();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const identify = useMutation({
    mutationFn: async (code: string) => (await api.post<TillClient>('/loyalty-till/identify', { code })).data,
    onSuccess: onPick,
  });
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const found = useQuery({
    queryKey: ['till-clients', query],
    queryFn: async () => (await api.get<TillClient[]>('/loyalty-till/clients', { params: { q: query } })).data,
    enabled: query.length >= 2, placeholderData: keepPreviousData, gcTime: 0, retry: 1,
  });
  const clients = query.length >= 2 ? found.data ?? [] : [];
  /** A scanner types the card and presses Enter. */
  function submit(event: FormEvent) {
    event.preventDefault();
    const code = text.replace(/[\s-]/g, '');
    if (/^\d{8}$/.test(code)) identify.mutate(code);
    else if (clients.length === 1 && query === text.trim()) onPick(clients[0]);
    else if (/^\d{4,}$/.test(code) && !clients.length) identify.mutate(code);
  }
  function scanned(code: string) {
    setScanning(false);
    setText(code);
    identify.mutate(code);
  }
  return <div className="space-y-3 text-sm">
    <form className="flex gap-2" onSubmit={submit}>
      <input data-dialog-initial-focus className="input h-12 min-w-0 flex-1 text-base" type="search" autoComplete="off" enterKeyHint="search"
        aria-label={t('Номер карты или имя')} placeholder={t('Номер карты или имя')} value={text}
        onChange={(event) => { setText(event.target.value); identify.reset(); }} />
      <button className="btn-primary btn-lg !w-auto !flex-none px-6" disabled={identify.isPending || text.trim().length < 2}>{identify.isPending ? <Spinner /> : t('Найти')}</button>
    </form>
    {canScan() && !scanning && <button type="button" className="btn-secondary btn-lg w-full" onClick={() => { identify.reset(); setScanning(true); }}>{t('Сканировать QR')}</button>}
    {scanning && <CardScanner onCode={scanned} onClose={() => setScanning(false)} />}
    {identify.isError && <p role="alert" className="text-danger">{apiError(identify.error)}</p>}
    {found.isError && query.length >= 2 && <p role="alert" className="text-danger">{apiError(found.error)}</p>}
    {clients.length > 0 ? <div className={pos ? 'pos-dialog-list' : 'space-y-2'}>
      {clients.map((client) => <button type="button" key={client.id} className={option} onClick={() => onPick(client)}>
        <span className="min-w-0 flex-1">
          <span className={pos ? 'pos-discount-name' : 'block break-words text-[15px] font-semibold text-text-primary'}>{client.name}</span>
          <span className={pos ? 'pos-discount-meta' : 'block text-xs text-text-muted'}>
            {conditions(client, t)}</span>
        </span>
        {client.program === 'bonus' && <span className={pos ? 'pos-discount-amount' : 'whitespace-nowrap font-semibold tabular-nums'}>{money(client.balance)}</span>}
      </button>)}
    </div> : <p className="text-text-muted">{t(query.length >= 2 && found.isSuccess && !found.isFetching
      ? 'Никого не нашли. Если у гостя есть ordo +, введите номер под его QR-кодом.'
      : 'Попросите гостя открыть карту в ordo + и отсканируйте QR-код или введите номер под ним.')}</p>}
  </div>;
}

// ---- Камера телефона ----

interface Detector { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> }
const detectorClass = () => (window as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => Detector }).BarcodeDetector;
/** Chrome on Android reads codes itself. Elsewhere the number is typed in, or a scanner types it. */
const canScan = () => !!detectorClass() && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && matchMedia('(pointer: coarse)').matches;

function CardScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const report = useRef(onCode);
  report.current = onCode;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stream: MediaStream | undefined, timer: ReturnType<typeof setTimeout> | undefined, stopped = false;
    void (async () => {
      try {
        const detector = new (detectorClass()!)({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stopped || !video.current) { stream.getTracks().forEach((track) => track.stop()); return; }
        video.current.srcObject = stream;
        await video.current.play();
        const look = async () => {
          if (stopped || !video.current) return;
          const code = (await detector.detect(video.current).catch(() => [])).map(({ rawValue }) => rawValue.trim()).find((value) => /^\d{8}$/.test(value));
          if (stopped) return;
          if (code) report.current(code); else timer = setTimeout(look, 200);
        };
        await look();
      } catch {
        if (!stopped) setFailed(true);
      }
    })();
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((track) => track.stop()); };
  }, []);
  return <div className="space-y-2">
    {failed ? <p role="alert" className="text-danger">{t('Камера недоступна. Введите номер под QR-кодом.')}</p>
      : <video ref={video} muted playsInline className="aspect-[4/3] w-full rounded-xl bg-black object-cover" />}
    <button type="button" className="btn-secondary btn-md w-full" onClick={onClose}>{t('Закрыть камеру')}</button>
  </div>;
}
