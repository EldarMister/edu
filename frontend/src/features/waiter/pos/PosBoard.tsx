import { useMemo, useState, type ReactNode } from 'react';
import type { Hall, Order } from '@/types';
import { displayOrderNumber, money, orderItemDisplayName, timeHM } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { ORDER_STATUS, TABLE_STATUS, isForeignTable, waiterTableStatus } from '@/lib/status';
import { swipeTarget } from '@/lib/swipe';
import { ORDER_TYPES, orderType, orderTypeLabel, type OrderType } from '../OrderFulfillmentFields';
import { WaiterFloorPlan } from '../TablesGrid';
import { PosKeyboard } from './PosKeyboard';
import { Chevron, IconBars, IconBell, IconClose, IconLock, IconPencil, IconPlus, IconReceipt, IconSearch, PagedGrid } from './PosParts';

export type BoardView = 'orders' | 'tables';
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
const unclaimedQr = (order: Order) => order.source === 'qr' && !order.waiter;
const placeNumber = (order: Order) => orderType(order.source) === 'dine_in'
  ? order.table.name || String(order.table.number) : displayOrderNumber(order.orderNumber);

/** The terminal's home screen: every open order as a tile, or the tables of a hall. */
export function PosBoard({
  view, onView, orders, lastClosed, halls, ordersByTable, selectedTableId, useMap, tableViewerId, attentionCount,
  canWork, onOpenOrder, onClaimQr, onOpenClosed, onSelectTable, onQuickCheck, functionsOpen, onFunctions, onLock, banner, gate,
}: {
  view: BoardView;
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
    const items = order.items.filter(({ status }) => status !== 'cancelled' && status !== 'rejected');
    const flags = !closed && needsAttention(order) || order.status === 'waiting_payment' || closed || order.comment || qr;
    return (
      <button key={order.id} type="button" className="pos-tile pos-order-tile"
        data-tone={closed ? 'dim' : order.requiresWaiterDecision || order.status === 'rejected' ? 'red'
          : order.status === 'ready' || qr ? 'green' : undefined}
        onClick={() => closed ? onOpenClosed(order) : qr ? onClaimQr(order) : onOpenOrder(order)}>
        <span className="pos-order-top">
          <span className="pos-order-number">{placeNumber(order)}</span>
          <span className="pos-order-total">{money(order.finalAmount)}</span>
        </span>
        <span className="pos-order-meta">{order.waiter?.name ?? t('QR-заказ')}</span>
        <span className="pos-order-meta">
          {[timeHM(order.createdAt), place, t(ORDER_STATUS[order.status].label)].filter(Boolean).join(' • ')}
        </span>
        {/* The dishes of the order: as many lines as the tile has room for. */}
        {items.length > 0 && <span className="pos-order-items">
          {items.map((item) => <span key={item.id}>
            {item.quantity > 1 && <b>{item.quantity} × </b>}{orderItemDisplayName(item)}
          </span>)}
        </span>}
        {flags && <span className="pos-order-flags">
          {(order.status === 'waiting_payment' || closed) && <IconReceipt />}
          {!closed && needsAttention(order) && <span className="font-bold text-[#ff2a1a]" aria-label={t('Требует внимания')}>!</span>}
          {order.comment && <span className="text-[#a99cf0]"><IconPencil /></span>}
          {qr && <span className="text-xs font-semibold">QR · {t('Взять')}</span>}
        </span>}
      </button>
    );
  };

  const tables = (hall?.tables ?? []).filter((table) =>
    !query || (table.name ?? '').toLowerCase().includes(query) || String(table.number).includes(query));
  const showMap = !!hall && (hall.useFloorPlan ?? useMap) && !query;
  const tableTile = (table: Hall['tables'][number]) => {
    const status = waiterTableStatus(table, tableViewerId);
    const foreign = isForeignTable(table, tableViewerId);
    const order = ordersByTable.get(table.id);
    return (
      <button key={table.id} type="button" aria-pressed={table.id === selectedTableId}
        className={`pos-tile pos-order-tile${status === 'free' ? ' pos-tile--dark' : ''}`}
        data-tone={foreign ? 'red' : status === 'ready' ? 'green' : undefined} onClick={() => onSelectTable(table.id)}>
        <span className="pos-order-top">
          <span className="pos-order-number">{table.name || table.number}</span>
          {order && !foreign && <span className="pos-order-total">{money(order.finalAmount)}</span>}
        </span>
        <span className="pos-order-meta">{table.occupiedBy?.name ?? t('Свободен')}</span>
        <span className="pos-order-meta">{t(TABLE_STATUS[status].label)} • {table.seats} {t('мест')}</span>
        <span className="pos-order-flags">
          {status === 'waiting_payment' && !foreign && <IconReceipt />}
          {status === 'ready' && !foreign && <span className="font-bold text-[#ff2a1a]">!</span>}
        </span>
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
      </div>}

      {banner}
      {gate ? <div className="pos-panel pos-panel--gate">{gate}</div> : showMap && view === 'tables'
        ? <div className="pos-panel"><WaiterFloorPlan fill hall={hall} selectedTableId={selectedTableId} onSelect={onSelectTable} viewerId={tableViewerId} /></div>
        : cells.length ? <PagedGrid free pairedArrows fit={view === 'tables'} cells={cells} columns={5} minRow={view === 'orders' ? 150 : 104}
          resetKey={`${view}:${hall?.id}:${section}:${waiter?.id}:${sort}:${attentionOnly}:${query}`}
          label={t(view === 'orders' ? 'Заказы' : 'Столы')} />
          : <p className="pos-empty">{t(view === 'orders' ? 'Активных заказов нет' : query ? 'Ничего не найдено' : 'В этом зале пока нет столов')}</p>}

      {search !== null
        ? <PosKeyboard initial="digits" onKey={(key) => setSearch((search ?? '') + key)} onBackspace={() => setSearch((search ?? '').slice(0, -1))} />
        : <div className="pos-row">
          <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Функции')} aria-haspopup="dialog"
            aria-expanded={functionsOpen} onClick={onFunctions}><IconBars /></button>
          <div className="pos-joined" style={{ flex: '1 1 0' }}>
            {(['orders', 'tables'] as const).map((key) => (
              <button key={key} type="button" aria-pressed={view === key}
                className={`pos-tile pos-tile--grow${view === key ? ' pos-tile--accent' : ''}`} onClick={() => onView(key)}>
                {t(key === 'orders' ? 'Заказы' : 'Столы')}
              </button>
            ))}
          </div>
          <button type="button" className="pos-tile pos-tile--fixed" aria-label={t('Заблокировать кассу')} onClick={onLock}><IconLock /></button>
        </div>}
    </div>
  );
}
