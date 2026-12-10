import type { Order, OrderItem, OrderItemStatus, TableStatus, OrderStatus } from '@/types';

interface StatusMeta {
  label: string;
  /** tailwind-классы для бейджа */
  badge: string;
  /** цвет точки/заливки стола */
  dot: string;
}

// Цвета статусов по ТЗ §4.2: свободен — зелёный, занят — красный (по просьбе владельца, 6.12.2026),
// готовится — оранжевый, готов — синий, отказ — красный, оплачен — серый.
export const TABLE_STATUS: Record<TableStatus, StatusMeta> = {
  free: { label: 'Свободен', badge: 'bg-success/10 text-success', dot: 'bg-success' },
  occupied: { label: 'Занят', badge: 'bg-danger/10 text-danger', dot: 'bg-danger' },
  sent_to_kitchen: { label: 'На кухне', badge: 'bg-orange-100 text-orange-600', dot: 'bg-orange-500' },
  accepted: { label: 'Готовится', badge: 'bg-orange-100 text-orange-600', dot: 'bg-orange-500' },
  cooking: { label: 'Готовится', badge: 'bg-orange-100 text-orange-600', dot: 'bg-orange-500' },
  ready: { label: 'Готов', badge: 'bg-primary/10 text-primary', dot: 'bg-primary' },
  served: { label: 'Подан', badge: 'bg-purple-100 text-purple-600', dot: 'bg-purple-500' },
  waiting_payment: { label: 'Оплата', badge: 'bg-pink-100 text-pink-600', dot: 'bg-pink-500' },
  paid: { label: 'Оплачен', badge: 'bg-slate-100 text-text-muted', dot: 'bg-text-light' },
};

/**
 * The colour a table or an order is filled with on the register, the same as the waiter's table badge:
 * taken is red, cooking orange, ready blue, served purple, waiting for payment pink. A free table has none.
 */
export type StatusTone = 'red' | 'orange' | 'blue' | 'purple' | 'pink';

export const TABLE_TONE: Partial<Record<TableStatus, StatusTone>> = {
  occupied: 'red', sent_to_kitchen: 'orange', accepted: 'orange', cooking: 'orange',
  ready: 'blue', served: 'purple', waiting_payment: 'pink',
};

export const ORDER_TONE: Partial<Record<OrderStatus, StatusTone>> = {
  draft: 'red', sent_to_kitchen: 'orange', accepted_by_kitchen: 'orange', cooking: 'orange',
  ready: 'blue', picked_up: 'blue', served: 'purple', waiting_payment: 'pink',
  rejected: 'red', partially_rejected: 'red',
};

/** A table another waiter serves: the waiter sees only that it is taken (red), not its order's stages. */
export function isForeignTable(table: { status: TableStatus; occupiedBy?: { id: string } | null }, viewerId?: string | null) {
  return !!viewerId && table.status !== 'free' && !!table.occupiedBy && table.occupiedBy.id !== viewerId;
}

/** The status a waiter sees on a table: «Занят» for someone else's, its own stage for their own. */
export function waiterTableStatus(table: { status: TableStatus; occupiedBy?: { id: string } | null }, viewerId?: string | null): TableStatus {
  return isForeignTable(table, viewerId) ? 'occupied' : table.status;
}

export const ORDER_STATUS: Record<OrderStatus, StatusMeta> = {
  draft: { label: 'Черновик', badge: 'bg-slate-100 text-text-muted', dot: 'bg-text-light' },
  sent_to_kitchen: { label: 'Отправлен на кухню', badge: 'bg-warning/10 text-warning', dot: 'bg-warning' },
  accepted_by_kitchen: { label: 'Принят кухней', badge: 'bg-orange-100 text-orange-600', dot: 'bg-orange-500' },
  cooking: { label: 'Готовится', badge: 'bg-orange-100 text-orange-600', dot: 'bg-orange-500' },
  ready: { label: 'Готов', badge: 'bg-primary text-white', dot: 'bg-primary' },
  picked_up: { label: 'Забран', badge: 'bg-primary/10 text-primary', dot: 'bg-primary' },
  served: { label: 'Подан гостям', badge: 'bg-warning/10 text-warning', dot: 'bg-warning' },
  waiting_payment: { label: 'Ожидает оплаты', badge: 'bg-purple-100 text-purple-600', dot: 'bg-purple-500' },
  paid: { label: 'Оплачен', badge: 'bg-success/10 text-success', dot: 'bg-success' },
  rejected: { label: 'Отказан', badge: 'bg-danger/10 text-danger', dot: 'bg-danger' },
  partially_rejected: { label: 'Частичный отказ', badge: 'bg-danger/10 text-danger', dot: 'bg-danger' },
  cancelled: { label: 'Отменён', badge: 'bg-slate-100 text-text-muted', dot: 'bg-text-light' },
};

// Статусы станций показывают, какая часть заказа ещё готовится.

const STATION_LABEL: Record<string, string> = { kitchen: 'Кухня', bar: 'Бар' };

// Подпись/цвет агрегатного статуса станции. «new» для станции — это «отправлен»
// (официант отправил, станция ещё не приняла).
const STATION_ITEM_STATUS: Partial<Record<OrderItemStatus, StatusMeta>> = {
  new: { label: 'Отправлен', badge: 'bg-warning/10 text-warning', dot: 'bg-warning' },
  accepted: { label: 'Принят', badge: 'bg-orange-100 text-orange-600', dot: 'bg-orange-500' },
  cooking: { label: 'Готовится', badge: 'bg-orange-100 text-orange-600', dot: 'bg-orange-500' },
  ready: { label: 'Готов', badge: 'bg-primary/10 text-primary', dot: 'bg-primary' },
  served: { label: 'Подан', badge: 'bg-purple-100 text-purple-600', dot: 'bg-purple-500' },
};

/** Агрегатный статус позиций одной станции (как statusFromActiveItems на бэке). */
function aggregateStationStatus(items: OrderItem[]): OrderItemStatus | null {
  const active = items.filter((i) => i.status !== 'rejected' && i.status !== 'cancelled');
  if (active.length === 0) return null;
  const set = new Set(active.map((i) => i.status));
  if (set.has('cooking')) return 'cooking';
  if (set.has('accepted')) return 'accepted';
  if (set.has('new')) return 'new';
  if (set.has('ready')) return 'ready';
  if (set.has('served')) return 'served';
  return null;
}

export interface StationStatusChip {
  station: string;
  stationLabel: string;
  label: string;
  badge: string;
}

/**
 * Показываем отдельные бейджи, когда у станций разные статусы.
 */
export function orderStationStatuses(order: Pick<Order, 'items'>): StationStatusChip[] {
  const grouped = new Map<string, OrderItem[]>();
  for (const item of order.items) {
    if (!item.prepStation || item.prepStation === 'none') continue;
    const items = grouped.get(item.prepStation);
    if (items) items.push(item);
    else grouped.set(item.prepStation, [item]);
  }
  const statuses = new Set<OrderItemStatus>();
  const chips: StationStatusChip[] = [];
  for (const [station, items] of grouped) {
    const agg = aggregateStationStatus(items);
    if (!agg) continue;
    const meta = STATION_ITEM_STATUS[agg];
    if (!meta) continue;
    statuses.add(agg);
    chips.push({ station, stationLabel: STATION_LABEL[station] ?? 'Станция', label: meta.label, badge: meta.badge });
  }
  return statuses.size > 1 ? chips : [];
}

export const REJECT_REASONS = [
  'Нет ингредиентов',
  'Блюдо временно недоступно',
  'Большая загруженность',
  'Ошибка в заказе',
  'Другая причина',
];
