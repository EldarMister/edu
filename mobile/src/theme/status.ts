import type { Order, OrderItem, OrderItemStatus, OrderStatus, PrepStation, PrepStationEntry, TableStatus } from '@/types';
import { colors } from './index';

export interface StatusMeta {
  label: string;
  /** Цвет фона бейджа. */
  bg: string;
  /** Цвет текста бейджа. */
  fg: string;
  /** Цвет точки статуса (для столов/легенды). */
  dot: string;
}

// Зеркало frontend/src/lib/status.ts (цвета статусов по ТЗ §4.2).
export const TABLE_STATUS: Record<TableStatus, StatusMeta> = {
  free: { label: 'Свободен', bg: colors.successSoft, fg: colors.success, dot: colors.success },
  // Red since 6.12.2026 (the owner's request), as in the PWA.
  occupied: { label: 'Занят', bg: colors.dangerSoft, fg: colors.danger, dot: colors.danger },
  sent_to_kitchen: { label: 'На кухне', bg: colors.orange100, fg: colors.orange600, dot: colors.orange500 },
  accepted: { label: 'Готовится', bg: colors.orange100, fg: colors.orange600, dot: colors.orange500 },
  cooking: { label: 'Готовится', bg: colors.orange100, fg: colors.orange600, dot: colors.orange500 },
  ready: { label: 'Готов', bg: colors.primarySoft, fg: colors.primary, dot: colors.primary },
  served: { label: 'Подан', bg: colors.purple100, fg: colors.purple600, dot: colors.purple500 },
  waiting_payment: { label: 'Оплата', bg: colors.pink100, fg: colors.pink600, dot: colors.pink500 },
  paid: { label: 'Оплачен', bg: colors.slate100, fg: colors.textMuted, dot: colors.textLight },
};

/** The fill of a tile on the wide cash desk (PWA TABLE_TONE / ORDER_TONE); no tone — the plain tile. */
export type StatusTone = 'green' | 'red' | 'orange' | 'blue' | 'purple' | 'pink';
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
export function isForeignTable(table: { status: TableStatus; occupiedBy?: { id: string } | null }, viewerId?: string | null): boolean {
  return !!viewerId && table.status !== 'free' && !!table.occupiedBy && table.occupiedBy.id !== viewerId;
}

/** The status a waiter sees on a table: «Занят» for someone else's, its own stage for their own. */
export function waiterTableStatus(table: { status: TableStatus; occupiedBy?: { id: string } | null }, viewerId?: string | null): TableStatus {
  return isForeignTable(table, viewerId) ? 'occupied' : table.status;
}

export const ORDER_STATUS: Record<OrderStatus, StatusMeta> = {
  draft: { label: 'Черновик', bg: colors.slate100, fg: colors.textMuted, dot: colors.textLight },
  sent_to_kitchen: { label: 'Отправлен на кухню', bg: colors.warningSoft, fg: colors.warning, dot: colors.warning },
  accepted_by_kitchen: { label: 'Принят кухней', bg: colors.orange100, fg: colors.orange600, dot: colors.orange500 },
  cooking: { label: 'Готовится', bg: colors.orange100, fg: colors.orange600, dot: colors.orange500 },
  ready: { label: 'Готов', bg: colors.primary, fg: colors.white, dot: colors.primary },
  picked_up: { label: 'Забран', bg: colors.primarySoft, fg: colors.primary, dot: colors.primary },
  served: { label: 'Подан гостям', bg: colors.warningSoft, fg: colors.warning, dot: colors.warning },
  waiting_payment: { label: 'Ожидает оплаты', bg: colors.purple100, fg: colors.purple600, dot: colors.purple500 },
  paid: { label: 'Оплачен', bg: colors.successSoft, fg: colors.success, dot: colors.success },
  rejected: { label: 'Отказан', bg: colors.dangerSoft, fg: colors.danger, dot: colors.danger },
  partially_rejected: { label: 'Частичный отказ', bg: colors.dangerSoft, fg: colors.danger, dot: colors.danger },
  cancelled: { label: 'Отменён', bg: colors.slate100, fg: colors.textMuted, dot: colors.textLight },
};

const STATION_ITEM_STATUS: Partial<Record<OrderItemStatus, StatusMeta>> = {
  new: { label: 'Отправлен', bg: colors.warningSoft, fg: colors.warning, dot: colors.warning },
  accepted: { label: 'Принят', bg: colors.orange100, fg: colors.orange600, dot: colors.orange500 },
  cooking: { label: 'Готовится', bg: colors.orange100, fg: colors.orange600, dot: colors.orange500 },
  ready: { label: 'Готов', bg: colors.primarySoft, fg: colors.primary, dot: colors.primary },
  served: { label: 'Подан', bg: colors.purple100, fg: colors.purple600, dot: colors.purple500 },
};

function aggregateStationStatus(items: OrderItem[]): OrderItemStatus | null {
  const active = items.filter((item) => item.status !== 'rejected' && item.status !== 'cancelled');
  if (active.length === 0) return null;
  const statuses = new Set(active.map((item) => item.status));
  if (statuses.has('cooking')) return 'cooking';
  if (statuses.has('accepted')) return 'accepted';
  if (statuses.has('new')) return 'new';
  if (statuses.has('ready')) return 'ready';
  if (statuses.has('served')) return 'served';
  return null;
}

export interface StationStatusChip {
  station: PrepStation;
  stationLabel: string;
  label: string;
  bg: string;
  fg: string;
}

export function orderStationStatuses(order: Pick<Order, 'items' | 'status'>, stations: PrepStationEntry[]): StationStatusChip[] {
  if (['paid', 'cancelled', 'rejected', 'waiting_payment'].includes(order.status)) return [];

  const itemsByStation = new Map<PrepStation, OrderItem[]>();
  for (const item of order.items) {
    if (item.prepStation === 'none') continue;
    const items = itemsByStation.get(item.prepStation);
    if (items) items.push(item);
    else itemsByStation.set(item.prepStation, [item]);
  }
  if (itemsByStation.size < 2) return [];
  const chips: StationStatusChip[] = [];
  const statuses = new Set<OrderItemStatus>();
  for (const [station, items] of itemsByStation) {
    const status = aggregateStationStatus(items);
    if (!status) continue;
    const meta = STATION_ITEM_STATUS[status];
    if (!meta) continue;
    statuses.add(status);
    chips.push({ station, stationLabel: stations.find((entry) => entry.id === station)?.name ?? 'Станция', label: meta.label, bg: meta.bg, fg: meta.fg });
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
