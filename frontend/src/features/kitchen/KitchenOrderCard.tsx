import { type ReactNode, useEffect, useMemo, useState } from 'react';
import type { Order, OrderItemStatus, OrderSetComponent, OrderStatus } from '@/types';
import type { KitchenTab } from './api';
import { OrderBadge } from '@/components/StatusBadge';
import { displayOrderNumber, hallSuffix, timeHM, dateDM, elapsed, orderItemDisplayName, tableLabel } from '@/lib/format';
import { Spinner } from '@/components/Spinner';

/** Порог «долгого» ожидания, после которого таймер краснеет (сек). */
const SLOW_AFTER = 20 * 60;

const FINAL_ITEM_STATUSES: OrderItemStatus[] = ['rejected', 'cancelled', 'ready', 'served'];
const QR_ORDER_COMMENT = 'Заказ из QR-меню';

// The three button colours of the product: blue starts, green finishes, red refuses.
// The green is fixed: the theme's success colour is too light under white text in the dark theme.
const BUTTON = 'inline-flex select-none items-center justify-center gap-2 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const START = `${BUTTON} bg-primary text-white hover:bg-primary-hover`;
const DONE = `${BUTTON} bg-[#15803d] text-white hover:bg-[#166534]`;
const REFUSE = `${BUTTON} bg-danger text-white hover:opacity-90`;

/**
 * «Готово» stays locked for a few seconds after dishes are started («Начать», «Готовить все», «Принять»), so a second
 * tap meant for «Начать» does not mark them ready by mistake. Kept by order outside the card: an accepted order moves
 * to the other tab, into another card.
 */
const READY_LOCK_MS = 5000;
const readyLocks = new Map<string, number>();

/** A cancellable action of this order that has not gone to the waiter yet. */
export type KitchenPendingAction = { id: number; type: 'reject' | 'ready'; count: number; secondsLeft: number };

function kitchenCardBadgeStatus(order: Order, tab: KitchenTab): OrderStatus {
  if (tab === 'cancelled' || tab === 'rejected') return tab;
  if (tab !== 'ready' || order.status === 'paid') return order.status;

  const activeItems = order.items.filter((item) => item.status !== 'rejected' && item.status !== 'cancelled');
  if (activeItems.length === 0) return order.status;
  if (activeItems.every((item) => item.status === 'served')) return 'served';
  if (activeItems.every((item) => item.status === 'ready' || item.status === 'served')) return 'ready';
  return order.status;
}

function isQrOrder(order: Order) {
  return order.source === 'qr' || order.comment?.trim() === QR_ORDER_COMMENT;
}

function kitchenItemComment(comment: string | null, qrOrder: boolean) {
  if (!comment) return null;
  const value = comment.trim();
  if (!qrOrder) return value;
  const withoutGuestPrefix = value.replace(/^Гость\s+\d+\s*·\s*/, '').trim();
  if (/^Гость\s+\d+$/.test(withoutGuestPrefix)) return null;
  return withoutGuestPrefix || null;
}

function kitchenOrderComment(comment: string | null, qrOrder: boolean) {
  if (!comment) return null;
  const value = comment.trim();
  if (qrOrder && value === QR_ORDER_COMMENT) return null;
  return value;
}

/** Accepted by the station, but nobody cooks it yet: the dish waits for «Начать». */
function waiting(status: OrderItemStatus | undefined) {
  return status === 'new' || status === 'accepted';
}

/** How long the dish has been cooking; empty when the start was not recorded (an order accepted before this screen). */
function cookingTime(startedAt: string | null | undefined, now: number) {
  return startedAt ? elapsed(startedAt, now) : '';
}

/** Русское склонение: 1 позиция, 2 позиции, 5 позиций. */
function pluralPositions(n: number): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return 'позиций';
  if (b > 1 && b < 5) return 'позиции';
  if (b === 1) return 'позиция';
  return 'позиций';
}

/**
 * One order of the station: a column of the board on a tablet, a card of the feed on a phone.
 * Every dish has its own large button («Начать», then «Готово»); the buttons under the list act on the whole order.
 * A touch on a dish picks it instead: several dishes, a part of the quantity, or a refusal.
 */
export function KitchenOrderCard({
  order,
  tab,
  now,
  submitting,
  readOnly = false,
  board = false,
  pendingTypes,
  pendingPartial,
  pendingActions,
  onUndo,
  onAccept,
  onBatch,
}: {
  order: Order;
  tab: KitchenTab;
  now: number;
  submitting: boolean;
  readOnly?: boolean;
  /** A column of the board: it is as tall as the screen at most and its dishes scroll inside it. */
  board?: boolean;
  /** Блюда заказа с отложенным (ещё не подтверждённым) действием. */
  pendingTypes: ReadonlyMap<string, 'reject' | 'ready'>;
  /** Количество в частичных действиях, ещё находящихся в окне отмены. */
  pendingPartial: { itemId: string; quantity: number }[];
  pendingActions: KitchenPendingAction[];
  onUndo: (id: number) => void;
  /** Takes the named dishes into work; without ids, the whole order. */
  onAccept: (itemIds?: string[]) => void;
  onBatch: (
    type: 'reject' | 'ready',
    ids: { itemIds: string[]; setComponentIds: string[]; partial?: { itemId: string; quantity: number }[] },
  ) => void;
}) {
  const active = tab === 'new' || tab === 'in_work';
  const waitSec = Math.floor((now - new Date(order.createdAt).getTime()) / 1000);
  const slow = waitSec > SLOW_AFTER && active;
  const badgeStatus = kitchenCardBadgeStatus(order, tab);
  const historyAt = order.stationHistoryAt ?? order.createdAt;
  const qrOrder = isQrOrder(order);
  const deliveryOrder = order.source === 'delivery' || order.source === 'pickup';
  const visibleOrderComment = kitchenOrderComment(order.comment, qrOrder);
  // Частичный отказ/ожидание решения — только если отказ есть среди позиций ЭТОЙ станции.
  // Станции независимы: отказ на баре не блокирует кухню и наоборот.
  const stationRejected = order.items.some((it) => it.status === 'rejected');
  const waitingDecision = order.requiresWaiterDecision && stationRejected;
  const canSelect = !readOnly && active && !waitingDecision;

  // «С собой»: если все живые позиции навынос — бейдж на весь заказ, иначе помечаем точечно.
  const liveItems = order.items.filter((it) => it.status !== 'rejected' && it.status !== 'cancelled');
  const allTakeaway = liveItems.length > 0 && liveItems.every((it) => it.takeaway);

  const [, setLockTick] = useState(0);
  const lockUntil = readyLocks.get(order.id) ?? 0;
  const lockLeft = Math.ceil((lockUntil - Date.now()) / 1000);
  const locked = lockLeft > 0;
  // The board's clock ticks each second; this one also unlocks on time when it does not.
  useEffect(() => {
    if (!locked) return;
    const timer = window.setTimeout(() => setLockTick((tick) => tick + 1), Math.max(0, lockUntil - Date.now()) + 30);
    return () => window.clearTimeout(timer);
  }, [locked, lockUntil, lockLeft]);
  function accept(itemIds?: string[]) {
    readyLocks.set(order.id, Date.now() + READY_LOCK_MS);
    setLockTick((tick) => tick + 1);
    onAccept(itemIds);
  }
  // While locked, «Готово» shows the seconds left over its label (the label itself stays, for gesture control).
  const readyLock = locked ? { disabled: true, 'data-lock': String(lockLeft) } : {};

  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Сколько штук обработать у выбранной позиции (по умолчанию — всё количество).
  const [actionQtys, setActionQtys] = useState<Record<string, number>>({});
  // Свёрнутые сеты (по id позиции-сета): по умолчанию состав раскрыт.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const pendingQuantityById = new Map(pendingPartial.map((item) => [item.itemId, item.quantity]));
  const selectionMode = selected.size > 0;

  const toggleCollapsed = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  // Карта статусов по id — и обычные позиции, и блюда внутри сетов.
  // id блюд состава нужны, чтобы при отправке разделить их от обычных позиций.
  const { statusById, componentIds, setOfComponent } = useMemo(() => {
    const statusById = new Map<string, OrderItemStatus>();
    const componentIds = new Set<string>();
    const setOfComponent = new Map<string, string>();
    for (const it of order.items) {
      statusById.set(it.id, it.status);
      for (const sc of it.setComponents ?? []) {
        statusById.set(sc.id, sc.status);
        componentIds.add(sc.id);
        setOfComponent.set(sc.id, it.id);
      }
    }
    return { statusById, componentIds, setOfComponent };
  }, [order.items]);

  // Nothing of the picked dishes is being cooked yet: the green button would skip the cooking, so the blue one starts it.
  const selectedAllNew = tab === 'in_work' && selectionMode && [...selected].every((id) => waiting(statusById.get(id)));

  // Позицию можно выбрать, если она ещё «живая» и по ней нет отложенного действия.
  const isSelectable = (status: OrderItemStatus, id: string) =>
    canSelect && !FINAL_ITEM_STATUSES.includes(status) && !pendingTypes.has(id);

  // Чистим выбор от позиций, которые стали невыбираемыми (обновление по сокету / отложенное действие).
  useEffect(() => {
    setSelected((prev) => {
      const next = new Set(
        [...prev].filter((id) => {
          const status = statusById.get(id);
          return status !== undefined && isSelectable(status, id);
        }),
      );
      return next.size === prev.size ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusById, pendingTypes, canSelect]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  // Выбор/снятие всего сета сразу: добавляем или убираем все его выбираемые блюда.
  function toggleSet(ids: string[], allSelected: boolean) {
    if (ids.length === 0) return;
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) (allSelected ? next.delete(id) : next.add(id));
      return next;
    });
  }

  function runBatch(type: 'reject' | 'ready') {
    if (selected.size === 0) return;
    const itemIds: string[] = [];
    const setComponentIds: string[] = [];
    for (const id of selected) (componentIds.has(id) ? setComponentIds : itemIds).push(id);
    // Частичное действие по количеству — только для обычных позиций.
    const partial: { itemId: string; quantity: number }[] = [];
    for (const id of itemIds) {
      const it = order.items.find((i) => i.id === id);
      if (!it) continue;
      const qty = actionQtys[id] ?? it.quantity;
      if (qty > 0 && qty < it.quantity) partial.push({ itemId: id, quantity: qty });
    }
    onBatch(type, { itemIds, setComponentIds, partial: partial.length > 0 ? partial : undefined });
    clearSelection();
  }

  /** «Начать» по выбранным: блюдо сета уводит в работу весь сет, начать часть количества нельзя. */
  function startSelected() {
    const ids = new Set<string>();
    for (const id of selected) ids.add(setOfComponent.get(id) ?? id);
    if (ids.size === 0) return;
    accept([...ids]);
    clearSelection();
  }

  function clearSelection() {
    setSelected(new Set());
    setActionQtys({});
  }

  // Все ещё «живые» позиции станции (для действий по всему заказу).
  // У сета берём его блюда состава, у обычного блюда — саму позицию.
  function collectAllActive(): { itemIds: string[]; setComponentIds: string[] } {
    const itemIds: string[] = [];
    const setComponentIds: string[] = [];
    for (const it of order.items) {
      const setParts = it.setComponents ?? [];
      if (setParts.length > 0) {
        for (const sc of setParts) {
          if (isSelectable(sc.status, sc.id)) setComponentIds.push(sc.id);
        }
      } else if (isSelectable(it.status, it.id)) {
        itemIds.push(it.id);
      }
    }
    return { itemIds, setComponentIds };
  }

  /** Действие по всему заказу (отмена/готово целиком) — переиспользует ту же логику onBatch. */
  function runWhole(type: 'reject' | 'ready') {
    const ids = collectAllActive();
    if (ids.itemIds.length === 0 && ids.setComponentIds.length === 0) return;
    onBatch(type, ids);
    clearSelection();
  }

  // A new order is only accepted, as a whole. Once it is in work every dish has its own button: start, then ready.
  const quickActions = canSelect && !selectionMode && tab === 'in_work';
  // Dishes of the order that are accepted but not being cooked yet («Готовить все» starts them).
  const waitingIds = order.items.filter((it) => waiting(it.status) && isSelectable(it.status, it.id)).map((it) => it.id);

  /**
   * Подпись блюда состава сета для кухни (с вариантом, например «Coca-Cola 1 л»).
   * Для замены показываем наглядно: старое блюдо зачёркнуто → новое выделено.
   */
  const componentLabel = (sc: OrderSetComponent): ReactNode => {
    const orig = sc.originalVariantNameSnapshot
      ? `${sc.originalNameSnapshot} ${sc.originalVariantNameSnapshot}`
      : sc.originalNameSnapshot;
    if (sc.action !== 'replaced') return orig;
    const final = sc.finalVariantNameSnapshot
      ? `${sc.finalNameSnapshot} ${sc.finalVariantNameSnapshot}`
      : sc.finalNameSnapshot;
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <span className="text-text-muted line-through">{orig}</span>
        <span className="font-semibold text-text-muted">&gt;</span>
        <span className="font-semibold text-primary">{final}</span>
      </span>
    );
  };

  // Единая строка позиции — и для обычных блюд, и для блюд внутри сета.
  // Нажатие на строку выбирает блюдо: так отказывают, берут несколько блюд или часть количества.
  function renderLine(id: string, status: OrderItemStatus, content: ReactNode, quantity?: number) {
    const selectable = isSelectable(status, id);
    const pendingType = pendingTypes.get(id);
    const pending = pendingType !== undefined;
    const pendingQuantity = pendingQuantityById.get(id);
    const pendingPartially = pending && pendingQuantity !== undefined;
    const cancelled = status === 'cancelled';
    const rejected = status === 'rejected' || cancelled || (pending && !pendingPartially && pendingType === 'reject');
    const isReady = status === 'ready' || status === 'served' || (pending && !pendingPartially && pendingType === 'ready');
    // Заказ уже в работе, а позиция всё ещё «new» — значит её добавили/заменили при
    // редактировании. Подсвечиваем, чтобы повар видел, какое блюдо изменилось.
    const isFresh = tab === 'in_work' && status === 'new' && !pending;
    const checked = selected.has(id);
    const body = (
      <>
        {selectable && <input type="checkbox" checked={checked} onChange={() => toggle(id)} className="peer sr-only" />}
        {selectable && selectionMode && <CheckMark state={checked ? 'on' : 'off'} />}
        {quantity !== undefined && (
          <span className={`w-7 shrink-0 text-[19px] font-bold leading-6 tabular-nums ${rejected || isReady ? 'text-text-muted' : 'text-text-primary'}`}>
            {quantity}
          </span>
        )}
        <span
          className={`min-w-0 flex-1 leading-snug ${
            rejected ? 'text-danger line-through' : isReady ? 'text-text-muted' : isFresh ? 'text-primary' : 'text-text-primary'
          }`}
        >
          {content}
        </span>
        {isFresh && (
          <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
            Новое
          </span>
        )}
        {isReady && <span className="shrink-0 text-[13px] font-bold text-green-600">✓ {status === 'served' ? 'Подано гостям' : 'Готово'}</span>}
        {rejected && <span className="shrink-0 text-[13px] font-bold text-danger">{cancelled ? 'Отменено' : 'Отказ'}</span>}
        {pendingPartially && (
          <span className={`shrink-0 text-[12px] font-semibold ${pendingType === 'ready' ? 'text-green-600' : 'text-danger'}`}>
            {pendingType === 'ready' ? 'Готово' : 'Отказать'}: {pendingQuantity} из {order.items.find((it) => it.id === id)?.quantity ?? ''}
          </span>
        )}
      </>
    );

    return selectable ? (
      <label className="group flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 transition-colors focus-within:bg-primary/5 active:bg-primary/5">
        {body}
      </label>
    ) : (
      <div className="flex min-w-0 flex-1 items-start gap-2.5">{body}</div>
    );
  }

  const place = deliveryOrder
    ? order.externalOrderId ? `Внешний заказ ${order.externalOrderId}` : order.pickupTime ? `К ${order.pickupTime}` : null
    : `${tableLabel(order.table)}${hallSuffix(order.table)}`;
  const facts = [place, order.waiter?.name].filter(Boolean).join(' · ');
  const hasFooter = pendingActions.length > 0 || canSelect || waitingDecision;

  return (
    <article data-order-id={order.id} className={`card flex min-h-0 flex-col overflow-hidden ${board ? 'max-h-full' : ''}`}>
      {/* Шапка: номер и время ожидания видны издалека */}
      <header className="shrink-0 px-3 pb-2.5 pt-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[22px] font-bold leading-none text-text-primary">{displayOrderNumber(order.orderNumber)}</p>
            {facts && <p className="mt-1.5 truncate text-[13px] text-text-muted">{facts}</p>}
          </div>
          {active ? (
            <div className="shrink-0 text-right">
              <p className={`rounded-lg px-2 py-1 text-[17px] font-bold leading-none tabular-nums ${slow ? 'bg-danger text-white' : 'bg-background text-text-primary'}`}>
                {elapsed(order.createdAt, now)}
              </p>
              <p className="mt-1 text-[12px] text-text-muted">{timeHM(order.createdAt)}</p>
            </div>
          ) : (
            <div className="shrink-0 text-right">
              {/* Завершённые/отказанные показываем с датой — их смотрят позже. */}
              <p className="text-[13px] text-text-muted">{dateDM(historyAt)} {timeHM(historyAt)}</p>
              <div className="mt-1"><OrderBadge status={badgeStatus} source={order.source} /></div>
            </div>
          )}
        </div>

        {(qrOrder || allTakeaway || deliveryOrder || (stationRejected && active)) && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {qrOrder && (
              <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">{QR_ORDER_COMMENT}</span>
            )}
            {allTakeaway && (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                <TakeawayIcon /> Весь заказ с собой
              </span>
            )}
            {deliveryOrder && (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">
                <DeliveryIcon /> {order.source === 'pickup' ? 'Самовывоз' : 'Доставка'}
              </span>
            )}
            {stationRejected && active && (
              <span className="rounded-full bg-danger/10 px-2 py-0.5 text-[11px] font-medium text-danger">Частичный отказ</span>
            )}
            {stationRejected && active && waitingDecision && (
              <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning">Ожидает решения официанта</span>
            )}
          </div>
        )}

        {/* Комментарий к заказу — над блюдами: его читают до начала готовки. */}
        {visibleOrderComment && (
          <p className="mt-2 break-words rounded-lg bg-warning/15 px-2.5 py-1.5 text-[14px] font-medium text-warning">{visibleOrderComment}</p>
        )}
      </header>

      {/* Позиции */}
      <ul className={`space-y-2 px-3 pb-3 ${board ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain' : ''}`}>
        {order.items.map((it) => {
          const itemName = orderItemDisplayName(it);
          const itemComment = kitchenItemComment(it.comment, qrOrder);
          const historyReason = (tab === 'cancelled' || tab === 'rejected') && it.rejectReason;
          const setParts = it.setComponents ?? [];
          const isSet = setParts.length > 0;
          const details = (
            <>
              <span className="text-[16px] font-semibold">{itemName}</span>
              {/* Точечная метка «с собой» — только если весь заказ не навынос. */}
              {it.takeaway && !allTakeaway && (
                <span className="ml-1.5 inline-flex items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-primary">
                  <TakeawayIcon /> с собой
                </span>
              )}
              {it.modifierSelections?.map((option) => <span key={option.optionId} className="block text-[14px] font-medium text-primary">
                {option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : `+ ${option.name} ×${option.quantity}`}
              </span>)}
              {it.excludedIngredientNames?.map((name) => <span key={name} className="block text-[14px] font-medium text-warning">Без {name}</span>)}
              {itemComment && (
                <span className="mt-1 block break-words rounded-md bg-warning/15 px-2 py-1 text-[14px] font-medium text-warning">{itemComment}</span>
              )}
            </>
          );

          if (!isSet) {
            const selectable = isSelectable(it.status, it.id);
            // Степпер количества применяется и к «Отказать», и к «Готово».
            const showStepper = tab !== 'ready' && selected.has(it.id) && it.quantity > 1 && selectable;
            const actionQty = actionQtys[it.id] ?? it.quantity;
            return (
              <li key={it.id} className={`rounded-xl border ${selected.has(it.id) ? 'border-primary' : 'border-border'}`}>
                <div className="flex items-start gap-2 px-3 py-2.5">
                  {renderLine(it.id, it.status, details, it.quantity)}
                  {active && it.createdAt && <span className="shrink-0 pt-0.5 text-[12px] tabular-nums text-text-muted">{timeHM(it.createdAt)}</span>}
                </div>
                {historyReason && <p className="px-3 pb-2 text-sm text-text-muted">Причина: {historyReason}</p>}
                {showStepper && (
                  <div className="flex items-center gap-2.5 px-3 pb-2.5 text-[14px] text-text-secondary">
                    <span>Количество:</span>
                    <QtyStepper
                      value={actionQty}
                      min={1}
                      max={it.quantity}
                      onChange={(v) => setActionQtys((prev) => ({ ...prev, [it.id]: v }))}
                    />
                    <span className="text-text-muted">из {it.quantity}</span>
                  </div>
                )}
                {quickActions && selectable && (waiting(it.status) ? (
                  <button type="button" aria-label={`Начать: ${itemName}`} disabled={submitting}
                    className={`${START} h-12 w-full rounded-b-[11px] text-[16px]`} onClick={() => accept([it.id])}>
                    Начать
                  </button>
                ) : (
                  // The running time is drawn by CSS from the attribute: the button's own text must not change
                  // every second, or gesture control would take it for a new button.
                  <button type="button" aria-label={`Готово: ${itemName}`} data-timer={locked ? '' : cookingTime(it.cookingStartedAt, now)}
                    {...readyLock} className={`kitchen-timer kitchen-lock ${DONE} h-12 w-full rounded-b-[11px] text-[16px]`}
                    onClick={() => onBatch('ready', { itemIds: [it.id], setComponentIds: [] })}>
                    Готово
                  </button>
                ))}
              </li>
            );
          }

          // Сет: заголовок выбирается целиком (вся начинка), рядом — стрелка
          // раскрытия/сворачивания состава. В работу сет уходит целиком, готовность — по блюдам.
          const setSelectableIds = setParts
            .filter((sc) => sc.action !== 'removed' && isSelectable(sc.status, sc.id))
            .map((sc) => sc.id);
          const setSelectable = canSelect && setSelectableIds.length > 0;
          const setAllSelected = setSelectableIds.length > 0 && setSelectableIds.every((id) => selected.has(id));
          const setSomeSelected = setSelectableIds.some((id) => selected.has(id));
          const isCollapsed = collapsed.has(it.id);
          const setStartable = quickActions && waiting(it.status) && !pendingTypes.has(it.id) && setSelectableIds.length > 0;
          const setHeader = (
            <>
              <span className="w-7 shrink-0 text-[19px] font-bold leading-6 tabular-nums text-text-primary">{it.quantity}</span>
              <span className="min-w-0 flex-1 leading-snug text-text-primary">{details}</span>
            </>
          );
          return (
            <li key={it.id} className={`rounded-xl border ${setSomeSelected ? 'border-primary' : 'border-border'}`}>
              <div className="flex items-start gap-2 px-3 py-2.5">
                {setSelectable ? (
                  <label className="group flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 transition-colors focus-within:bg-primary/5 active:bg-primary/5">
                    <input
                      type="checkbox"
                      checked={setAllSelected}
                      onChange={() => toggleSet(setSelectableIds, setAllSelected)}
                      className="peer sr-only"
                    />
                    {selectionMode && <CheckMark state={setAllSelected ? 'on' : setSomeSelected ? 'part' : 'off'} />}
                    {setHeader}
                  </label>
                ) : (
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">{setHeader}</div>
                )}
                <button
                  type="button"
                  onClick={() => toggleCollapsed(it.id)}
                  aria-label={isCollapsed ? 'Раскрыть состав' : 'Свернуть состав'}
                  aria-expanded={!isCollapsed}
                  className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-background hover:text-text-secondary"
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`transition-transform ${isCollapsed ? '' : 'rotate-180'}`}
                    aria-hidden
                  >
                    <path d="m6 15 6-6 6 6" />
                  </svg>
                </button>
              </div>
              {!isCollapsed && (
                <ul className="border-t border-border text-[15px]">
                  {setParts.map((sc) =>
                    sc.action === 'removed' ? (
                      <li key={sc.id} className="flex flex-wrap items-center gap-1.5 px-3 py-2 font-medium text-danger">
                        <span className="line-through">{sc.originalNameSnapshot}</span>
                        <span className="text-[12px]">— убрали</span>
                      </li>
                    ) : (
                      // Каждое блюдо внутри сета — отдельная выбираемая позиция.
                      <li key={sc.id} className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          {renderLine(sc.id, sc.status, componentLabel(sc))}
                          {quickActions && !waiting(sc.status) && isSelectable(sc.status, sc.id) && (
                            <button type="button" aria-label={`Готово: ${sc.finalNameSnapshot ?? sc.originalNameSnapshot}`}
                              {...readyLock} className={`kitchen-lock ${DONE} h-10 shrink-0 rounded-lg px-3.5 text-[14px]`}
                              onClick={() => onBatch('ready', { itemIds: [], setComponentIds: [sc.id] })}>
                              Готово
                            </button>
                          )}
                        </div>
                        {(tab === 'rejected' || tab === 'cancelled') && sc.rejectReason &&
                          <p className="mt-1 text-sm text-text-muted">Причина: {sc.rejectReason}</p>}
                      </li>
                    ),
                  )}
                </ul>
              )}
              {historyReason && <p className="px-3 pb-2 text-sm text-text-muted">Причина: {historyReason}</p>}
              {setStartable && (
                <button type="button" aria-label={`Начать: ${itemName}`} disabled={submitting}
                  className={`${START} h-12 w-full rounded-b-[11px] text-[16px]`} onClick={() => accept([it.id])}>
                  Начать
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {hasFooter && (
        <footer className="shrink-0 space-y-2 border-t border-border p-3">
          {/* Отложенные действия: пока идёт отсчёт, их можно вернуть прямо в карточке заказа. */}
          {pendingActions.map((action) => (
            <div key={action.id} className="flex items-center gap-2.5 rounded-xl bg-background px-3 py-2">
              <p className="min-w-0 flex-1 text-[14px] leading-snug text-text-primary">
                <span className="font-semibold">
                  {action.count} {pluralPositions(action.count)} — {action.type === 'reject' ? 'отказ' : 'готово'}
                </span>
                <span className="block text-[13px] text-text-muted">
                  Отправим через <span className="font-semibold tabular-nums text-danger">{String(action.secondsLeft).padStart(2, '0')} сек</span>
                </span>
              </p>
              <button type="button" aria-label={'Отменить действие по заказу ' + displayOrderNumber(order.orderNumber)}
                onClick={() => onUndo(action.id)}
                className="btn-secondary h-11 shrink-0 px-3.5 text-[14px] font-semibold text-primary">
                Отменить
              </button>
            </div>
          ))}

          {waitingDecision && (
            <p className="rounded-lg border border-warning/20 bg-warning/10 px-2.5 py-2 text-[13px] text-warning">
              Ожидаем решение официанта по частичному отказу
            </p>
          )}

          {/* Выбраны блюда → действия по выбранным. Ничего не выбрано → действия по всему заказу. */}
          {canSelect && selectionMode ? (
            <>
              <p className="text-[13px] font-medium text-text-secondary">Выбрано: {selected.size}</p>
              <div className="flex gap-2">
                <button type="button" aria-label="Снять выбор" onClick={clearSelection} className="btn-secondary h-12 w-12 shrink-0 px-0">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                    <path d="m6 6 12 12M18 6 6 18" />
                  </svg>
                </button>
                <button type="button" onClick={() => runBatch('reject')} className={`${REFUSE} h-12 min-w-0 flex-1 rounded-xl px-2 text-[15px]`}>
                  Отказать
                </button>
                {tab === 'new' ? null : selectedAllNew ? (
                  <button type="button" disabled={submitting} onClick={startSelected} className={`${START} h-12 min-w-0 flex-1 rounded-xl px-2 text-[15px]`}>
                    Начать
                  </button>
                ) : (
                  <button type="button" onClick={() => runBatch('ready')} {...readyLock} className={`kitchen-lock ${DONE} h-12 min-w-0 flex-1 rounded-xl px-2 text-[15px]`}>
                    Готово
                  </button>
                )}
              </div>
            </>
          ) : canSelect ? (
            <div className="flex gap-2">
              <button type="button" aria-label="Отменить заказ" onClick={() => runWhole('reject')} disabled={submitting}
                className={`${REFUSE} h-12 shrink-0 rounded-xl px-3.5 text-[15px]`}>
                Отказ
              </button>
              {tab === 'new' ? (
                <button type="button" disabled={submitting} onClick={() => accept()} className={`${START} h-12 min-w-0 flex-1 rounded-xl px-2 text-[16px]`}>
                  {submitting ? <Spinner /> : 'Принять'}
                </button>
              ) : waitingIds.length > 0 ? (
                <button type="button" disabled={submitting} onClick={() => accept(waitingIds)} className={`${START} h-12 min-w-0 flex-1 rounded-xl px-2 text-[16px]`}>
                  {submitting ? <Spinner /> : 'Готовить все'}
                </button>
              ) : (
                <button type="button" onClick={() => runWhole('ready')} disabled={submitting} {...readyLock} className={`kitchen-lock ${DONE} h-12 min-w-0 flex-1 rounded-xl px-2 text-[16px]`}>
                  Всё готово
                </button>
              )}
            </div>
          ) : null}
        </footer>
      )}
    </article>
  );
}

/** The check box of a dish, drawn once some dish of the order is picked. */
function CheckMark({ state }: { state: 'on' | 'part' | 'off' }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border text-white transition-all duration-150 ease-out peer-focus-visible:ring-2 peer-focus-visible:ring-primary/25 ${
        state === 'off' ? 'border-slate-300 bg-white group-hover:border-primary/70' : 'border-primary bg-primary'
      }`}
    >
      {state === 'on' ? (
        <svg width="13" height="10" viewBox="0 0 13 10" fill="none" aria-hidden="true">
          <path d="M1.5 5.1 4.8 8.2 11.5 1.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : state === 'part' ? (
        <svg width="12" height="3" viewBox="0 0 12 3" fill="none" aria-hidden="true">
          <path d="M1.5 1.5h9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      ) : null}
    </span>
  );
}

/** Степпер выбора количества для действия над позицией. */
function QtyStepper({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const btn =
    'flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-white text-text-secondary transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-40 disabled:hover:border-border disabled:hover:text-text-secondary';
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className={btn} disabled={value <= min} onClick={() => onChange(clamp(value - 1))} aria-label="Меньше">
        <svg width="15" height="15" viewBox="0 0 14 14" fill="none"><path d="M3 7h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
      <span className="min-w-[1.5rem] text-center text-[16px] font-semibold text-text-primary">{value}</span>
      <button type="button" className={btn} disabled={value >= max} onClick={() => onChange(clamp(value + 1))} aria-label="Больше">
        <svg width="15" height="15" viewBox="0 0 14 14" fill="none"><path d="M7 3v8M3 7h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
    </span>
  );
}

/** Иконка пакета — метка «с собой» (навынос). */
function TakeawayIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden>
      <path d="M6 2 4 6v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6l-2-4Z" />
      <path d="M4 6h16M16 10a4 4 0 0 1-8 0" />
    </svg>
  );
}

/** Иконка доставки для бейджа внешнего онлайн-заказа. */
function DeliveryIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden>
      <path d="M10 17h4V5H2v12h3" />
      <path d="M14 9h4l4 4v4h-3" />
      <circle cx="7.5" cy="17.5" r="2.5" />
      <circle cx="16.5" cy="17.5" r="2.5" />
    </svg>
  );
}
