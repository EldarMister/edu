import { useMemo, useState, type ReactNode } from 'react';
import type { Hall, Order } from '@/types';
import { displayOrderNumber, money, timeHM } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { ORDER_STATUS, ORDER_TONE, TABLE_STATUS, TABLE_TONE, isForeignTable, waiterTableStatus } from '@/lib/status';
import { swipeTarget } from '@/lib/swipe';
import { useTillRefundRequests } from '@/features/refunds/api';
import { ORDER_TYPES, orderType, orderTypeLabel, type OrderType } from '../OrderFulfillmentFields';
import { WaiterFloorPlan } from '../TablesGrid';
import { PosKeyboard } from './PosKeyboard';
import { Chevron, IconBars, IconBell, IconClose, IconLock, IconPencil, IconPlus, IconReceipt, IconSearch, PagedGrid, PosBadge } from './PosParts';

/** The screens of the till's bottom bar. */
export type BoardView = 'orders' | 'tables' | 'archive';
const VIEWS: { key: BoardView; label: string }[] = [
  { key: 'orders', label: 'Заказы' },
  { key: 'tables', label: 'Столы' },
  { key: 'archive', label: 'Архив чеков' },
];

/** The bottom bar of the till's main screens: the functions, the screens and the lock. */
export function PosBar({ view, onView, functionsOpen, onFunctions, onLock }: {
  view: BoardView;
  onView: (view: BoardView) => void;
  functionsOpen: boolean;
  onFunctions: () => void;
  onLock: () => void;
}) {
  const t = useT();
  const refundRequests = useTillRefundRequests();
  return (
    <div className="pos-row">
      <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Функции')} aria-haspopup="dialog"
        aria-expanded={functionsOpen} onClick={onFunctions}><IconBars /></button>
      <div className="pos-joined" style={{ flex: '1 1 0' }}>
        {VIEWS.map(({ key, label }) => (
          <button key={key} type="button" aria-pressed={view === key}
            className={`pos-tile pos-tile--grow${view === key ? ' pos-tile--accent' : ''}`} onClick={() => onView(key)}>
            {t(label)}{key === 'archive' && <PosBadge count={refundRequests} label={t('Заявки на возврат')} />}
          </button>
        ))}
      </div>
      <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Заблокировать кассу')} onClick={onLock}><IconLock /></button>
    </div>
  );
}

const SORTS = [
  { key: 'time', label: 'По времени' },
  { key: 'table', label: 'По столам' },
  { key: 'waiter', label: 'По официантам' },
] as const;
type Sort = (typeof SORTS)[number]['key'];
/** The sections of the orders board: every open order, or the orders of one kind. */
const SECTIONS = [{ value: 'all', label: 'Все заказы' }, ...ORDER_TYPES] as const;
type Section = 'all' | OrderType;

const needsAttention = (order: Order) => order.requiresWaiterDecision || ['ready', 'rejected'].includes(order.status);
/** Why an order carries «!»: the hint shown on hovering or tapping the mark. */
const attentionHint = (order: Order) => order.requiresWaiterDecision
  ? 'Кухня отказала в блюде: решите, убрать его или заменить'
  : order.status === 'ready' ? 'Заказ готов: отнесите гостям' : 'Кухня отказала в заказе';
/**
 * The inside of an order or table tile, in three levels: the number and the status large on top (with the marks that
 * need a look beside the number), whose it is and where in one middle line, and the time and the sum under a rule.
 */
function CardBody({ number, status, meta, marks, time, sum }: {
  number: ReactNode; status: string; meta: string; marks: ReactNode; time?: string; sum?: string;
}) {
  return <>
    <span className="pos-order-top">
      <span className="pos-order-number">{number}</span>
      <span className="pos-order-flags">{marks}</span>
    </span>
    <span className="pos-card-status">{status}</span>
    <span className="pos-card-meta">{meta}</span>
    {(time || sum) && <span className="pos-card-foot">
      <span className="pos-card-time">{time}</span>
      {sum && <span className="pos-card-sum">{sum}</span>}
    </span>}
  </>;
}

/** A mark on a tile that explains itself on hover and on a tap, without opening the order. */
function Mark({ hint, className, children }: { hint: string; className?: string; children: ReactNode }) {
  return <span className={`pos-order-mark${className ? ' ' + className : ''}`} role="img" aria-label={hint}
    data-tooltip={hint} data-tooltip-tone="dark" data-tooltip-tap="">{children}</span>;
}
const unclaimedQr = (order: Order) => order.source === 'qr' && !order.waiter;
const placeNumber = (order: Order) => orderType(order.source) === 'dine_in'
  ? order.table.name || String(order.table.number) : displayOrderNumber(order.orderNumber);
/** Whose the order is: its waiter, else where it came from (Atlas, a delivery service, the QR menu of a table). */
const orderOwner = (order: Order, t: (text: string) => string) => order.waiter?.name
  ?? order.orderSourceNameSnapshot ?? t(order.source === 'qr' ? 'QR-заказ' : 'Онлайн-заказ');

/** The terminal's home screen: every open order as a tile, or the tables of a hall. */
export function PosBoard({
  view, onView, orders, lastClosed, halls, ordersByTable, selectedTableId, useMap, tableViewerId, attentionCount,
  canWork, onOpenOrder, onClaimQr, onOpenClosed, onSelectTable, onQuickCheck, onHandover, functionsOpen, onFunctions, onLock, banner, gate,
}: {
  view: Exclude<BoardView, 'archive'>;
  onView: (view: BoardView) => void;
  orders: Order[];
  lastClosed?: Order | null;
  halls: Hall[];
  ordersByTable: Map<string, Order>;
  selectedTableId: string | null;
  useMap?: boolean;
  /** Set for a waiter: tables of other waiters show only as taken. */
  tableViewerId: string | null;
  attentionCount: number;
  canWork: boolean;
  onOpenOrder: (order: Order) => void;
  onClaimQr: (order: Order) => void;
  onOpenClosed: (order: Order) => void;
  onSelectTable: (tableId: string) => void;
  /** An order without a table: delivery or takeaway. */
  onQuickCheck?: () => void;
  /** Курьер Atlas пришёл за заказом: кассир вводит код выдачи, который он называет. */
  onHandover?: () => void;
  functionsOpen: boolean;
  onFunctions: () => void;
  onLock: () => void;
  banner?: ReactNode;
  /** Shown instead of the tiles while the work shift is not started. */
  gate?: ReactNode;
}) {
  const t = useT();
  const [waiterId, setWaiterId] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('time');
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [section, setSection] = useState<Section>('all');
  const [search, setSearch] = useState<string | null>(null);
  const [hallId, setHallId] = useState(() => halls.find((hall) =>
    hall.tables.some(({ id }) => id === selectedTableId))?.id ?? halls[0]?.id ?? '');
  const hall = halls.find(({ id }) => id === hallId) ?? halls[0];
  const query = (search ?? '').trim().toLowerCase();

  const waiters = useMemo(() => {
    const names = new Map<string, string>();
    for (const order of orders) if (order.waiter) names.set(order.waiter.id, order.waiter.name);
    return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [orders]);
  const waiter = waiters.find(({ id }) => id === waiterId) ?? null;
  const stepWaiter = (direction: 1 | -1) => {
    const ids = [null, ...waiters.map(({ id }) => id)];
    setWaiterId(ids[(ids.indexOf(waiter?.id ?? null) + direction + ids.length) % ids.length]);
  };
  const stepHall = (direction: 1 | -1) => {
    const next = swipeTarget(halls.map(({ id }) => id), hall?.id, direction);
    if (next) setHallId(next);
  };

  const sectionCounts = useMemo(() => {
    const counts: Record<Section, number> = { all: orders.length, dine_in: 0, delivery: 0, pickup: 0 };
    for (const order of orders) counts[orderType(order.source)]++;
    return counts;
  }, [orders]);

  const shownOrders = useMemo(() => orders.filter((order) =>
    (section === 'all' || orderType(order.source) === section)
    && (!waiter || order.waiter?.id === waiter.id) && (!attentionOnly || needsAttention(order) || unclaimedQr(order))
    && (!query || [placeNumber(order), displayOrderNumber(order.orderNumber), order.waiter?.name ?? '', order.table.hall?.name ?? '']
      .some((text) => text.toLowerCase().includes(query)))).sort((a, b) => {
    if (sort === 'table') return orderType(a.source).localeCompare(orderType(b.source)) || a.table.number - b.table.number;
    if (sort === 'waiter') return (a.waiter?.name ?? '').localeCompare(b.waiter?.name ?? '', 'ru') || a.table.number - b.table.number;
    return Number(needsAttention(b)) - Number(needsAttention(a)) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  }), [orders, section, waiter, attentionOnly, query, sort]);

  const orderTile = (order: Order, closed = false) => {
    const type = orderType(order.source);
    const qr = unclaimedQr(order);
    const place = type === 'dine_in' ? order.table.hall?.name : t(orderTypeLabel(type));
    return (
      <button key={order.id} type="button" className="pos-tile pos-order-tile pos-order-card"
        data-tone={closed ? 'dim' : order.requiresWaiterDecision ? 'red' : qr ? 'green' : ORDER_TONE[order.status]}
        onClick={() => closed ? onOpenClosed(order) : qr ? onClaimQr(order) : onOpenOrder(order)}>
        <CardBody number={placeNumber(order)} status={t(ORDER_STATUS[order.status].label)}
          meta={[orderOwner(order, t), place].filter(Boolean).join(' · ')}
          time={timeHM(order.createdAt)} sum={money(order.finalAmount)} marks={<>
            {qr && <span className="pos-card-take">QR · {t('Взять')}</span>}
            {(order.status === 'waiting_payment' || closed) && <Mark hint={t(closed ? 'Последний закрытый заказ' : 'Ждёт оплаты')}><IconReceipt /></Mark>}
            {!closed && needsAttention(order) && <Mark hint={t(attentionHint(order))} className="pos-order-alert">!</Mark>}
            {order.comment && <Mark hint={`${t('Комментарий')}: ${order.comment}`} className="pos-order-note"><IconPencil /></Mark>}
          </>} />
      </button>
    );
  };

  const tables = (hall?.tables ?? []).filter((table) =>
    !query || (table.name ?? '').toLowerCase().includes(query) || String(table.number).includes(query));
  const showMap = !!hall && (hall.useFloorPlan ?? useMap) && !query;
  const tableTile = (table: Hall['tables'][number]) => {
    const status = waiterTableStatus(table, tableViewerId);
    const foreign = isForeignTable(table, tableViewerId);
    // Someone else's table shows only that it is taken: no order, sum or time.
    const order = foreign ? undefined : ordersByTable.get(table.id);
    const meta = table.occupiedBy
      ? [table.occupiedBy.name, order ? `${t('Заказ')} ${displayOrderNumber(order.orderNumber)}` : ''].filter(Boolean).join(' · ')
      : `${table.seats} ${t('мест')}`;
    return (
      <button key={table.id} type="button" aria-pressed={table.id === selectedTableId}
        className={`pos-tile pos-order-tile pos-order-card${status === 'free' ? ' pos-tile--dark' : ''}`}
        data-tone={TABLE_TONE[status]} onClick={() => onSelectTable(table.id)}>
        <CardBody number={table.name || table.number} status={t(TABLE_STATUS[status].label)} meta={meta}
          time={order ? timeHM(order.createdAt) : undefined} sum={order ? money(order.finalAmount) : undefined} marks={<>
            {status === 'waiting_payment' && !foreign && <Mark hint={t('Ждёт оплаты')}><IconReceipt /></Mark>}
            {status === 'ready' && !foreign && <Mark hint={t('Заказ готов: отнесите гостям')} className="pos-order-alert">!</Mark>}
            {order?.comment && <Mark hint={`${t('Комментарий')}: ${order.comment}`} className="pos-order-note"><IconPencil /></Mark>}
          </>} />
      </button>
    );
  };

  const newTiles = view === 'orders' && !query ? [
    ...(section === 'all' || section === 'dine_in' ? [<button key="new" type="button" className="pos-tile pos-tile--green pos-new-tile" disabled={!canWork} onClick={() => onView('tables')}>
      <IconPlus size={30} />{t('Новый заказ')}
    </button>] : []),
    ...(onQuickCheck && section !== 'dine_in' ? [<button key="quick" type="button" className="pos-tile pos-tile--green pos-new-tile" disabled={!canWork} onClick={onQuickCheck}>
      <IconPlus size={30} />{t('Быстрый чек')}
    </button>] : []),
  ] : [];
  const cells = view === 'orders'
    ? [...newTiles, ...shownOrders.map((order) => orderTile(order)),
      ...(lastClosed && !query && !attentionOnly && (section === 'all' || orderType(lastClosed.source) === section) && (!waiter || lastClosed.waiter?.id === waiter.id) ? [orderTile(lastClosed, true)] : [])]
    : tables.map(tableTile);

  return (
    <div className="pos">
      {search === null ? (
        <div className="pos-row">
          <div className="pos-joined" style={{ flex: '2 1 0' }}>
            {view === 'orders' ? <>
              <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Предыдущий официант')}
                disabled={!waiters.length} onClick={() => stepWaiter(-1)}><Chevron direction="left" /></button>
              <span className="pos-tile pos-tile--grow" aria-live="polite">{waiter?.name ?? t('Все официанты')}</span>
              <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Следующий официант')}
                disabled={!waiters.length} onClick={() => stepWaiter(1)}><Chevron direction="right" /></button>
            </> : <>
              <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Предыдущий зал')}
                disabled={halls.length < 2} onClick={() => stepHall(-1)}><Chevron direction="left" /></button>
              <span className="pos-tile pos-tile--grow" aria-live="polite">{hall?.name ?? t('Залы')}</span>
              <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Следующий зал')}
                disabled={halls.length < 2} onClick={() => stepHall(1)}><Chevron direction="right" /></button>
            </>}
          </div>
          {view === 'orders'
            ? <button type="button" className="pos-tile pos-tile--grow" title={t('Сортировка')}
              onClick={() => setSort(SORTS[(SORTS.findIndex(({ key }) => key === sort) + 1) % SORTS.length].key)}>
              {t(SORTS.find(({ key }) => key === sort)!.label)}
            </button>
            : onQuickCheck ? <button type="button" className="pos-tile pos-tile--grow" disabled={!canWork} onClick={onQuickCheck}>
              <IconPlus size={20} />{t('Быстрый чек')}
            </button> : <span className="pos-tile pos-tile--grow" />}
          <button type="button" className={`pos-tile pos-tile--fixed${attentionOnly && view === 'orders' ? ' pos-tile--accent' : ''}`}
            aria-pressed={attentionOnly} aria-label={`${t('Требуют внимания')}: ${attentionCount}`}
            onClick={() => { setAttentionOnly(view === 'orders' ? !attentionOnly : true); onView('orders'); }}>
            <IconBell />{attentionCount}
          </button>
          <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Поиск')} onClick={() => setSearch('')}><IconSearch /></button>
        </div>
      ) : (
        <div className="pos-row">
          <input className="pos-search" autoFocus value={search} placeholder={t(view === 'orders' ? 'Стол, номер заказа или официант' : 'Номер или название стола')}
            aria-label={t('Поиск')} onChange={(event) => setSearch(event.target.value)} />
          <button type="button" className="pos-tile pos-tile--fixed" onClick={() => setSearch('')}>{t('Очистить')}</button>
          <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Закрыть поиск')} onClick={() => setSearch(null)}><IconClose /></button>
        </div>
      )}

      {view === 'orders' && search === null && !gate && <div className="pos-row pos-sections">
        <div className="pos-joined" style={{ flex: '1 1 0' }} role="group" aria-label={t('Раздел заказов')}>
          {SECTIONS.map(({ value, label }) => (
            <button key={value} type="button" aria-pressed={section === value}
              className={`pos-tile pos-tile--grow${section === value ? ' pos-tile--accent' : ''}`} onClick={() => setSection(value)}>
              {t(label)}<span className="pos-section-count">{sectionCounts[value]}</span>
            </button>
          ))}
        </div>
        {onHandover && <button type="button" className="pos-tile" onClick={onHandover}>{t('Выдать по коду')}</button>}
      </div>}

      {banner}
      {gate ? <div className="pos-panel pos-panel--gate">{gate}</div> : showMap && view === 'tables'
        ? <div className="pos-panel"><WaiterFloorPlan fill hall={hall} selectedTableId={selectedTableId} onSelect={onSelectTable} viewerId={tableViewerId} /></div>
        : cells.length ? <PagedGrid free pairedArrows fit={view === 'tables'} cells={cells} columns={5} minRow={view === 'orders' ? 180 : 104}
          resetKey={`${view}:${hall?.id}:${section}:${waiter?.id}:${sort}:${attentionOnly}:${query}`}
          label={t(view === 'orders' ? 'Заказы' : 'Столы')} />
          : <p className="pos-empty">{t(view === 'orders' ? 'Активных заказов нет' : query ? 'Ничего не найдено' : 'В этом зале пока нет столов')}</p>}

      {search !== null
        ? <PosKeyboard initial="digits" onKey={(key) => setSearch((search ?? '') + key)} onBackspace={() => setSearch((search ?? '').slice(0, -1))} />
        : <PosBar view={view} onView={onView} functionsOpen={functionsOpen} onFunctions={onFunctions} onLock={onLock} />}
    </div>
  );
}
