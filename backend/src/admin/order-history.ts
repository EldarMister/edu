import { NotFoundException } from '@nestjs/common';
import { KitchenEventType, OrderStatus, PaymentStatus, type Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit.constants';
import { HISTORY_ITEM_CHANGE } from '../orders/order-history-events';

type Event = { id: string; at: string; kind: string; action: string; actor: string | null; detail?: string };

const itemLabels = { added: 'Добавили товар', removed: 'Убрали товар', quantity_changed: 'Изменили количество товаров' } as const;
const kitchenLabels = {
  accept: 'Приняли заказ на кухне', ready_order: 'Заказ приготовили', ready_item: 'Отметили готовность блюда',
  reject_order: 'Отклонили заказ на кухне', reject_item: 'Отклонили блюдо на кухне', cancel: 'Отменили блюдо',
} as const;
const payments = { cash: 'Наличные', card: 'Карта', qr: 'QR', mixed: 'Смешанная оплата' } as const;
const auditLabels = { TABLE_MOVED: 'Перенесли заказ на другой стол', TABLE_TRANSFERRED: 'Передали заказ другому официанту' } as const;
const statusLabels: Record<OrderStatus, string> = {
  draft: 'Черновик', sent_to_kitchen: 'Отправлен на кухню', accepted_by_kitchen: 'Принят на кухне', cooking: 'Готовится',
  partially_rejected: 'Частично отклонён', ready: 'Готов', rejected: 'Отклонён', picked_up: 'Забран', served: 'Подан',
  waiting_payment: 'Ожидает оплаты', paid: 'Оплачен', cancelled: 'Отменён',
};
const auditActions = [AuditAction.ORDER_CREATED, AuditAction.ORDER_PAID, AuditAction.ORDER_CANCELLED,
  AuditAction.ORDER_UPDATED, AuditAction.ORDER_ITEM_ADDED, AuditAction.TABLE_MOVED, AuditAction.TABLE_TRANSFERRED];
const nameSelect = { select: { name: true } } as const;
const amount = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const count = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function quantity(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? count.format(value) : undefined;
}

function statusLabel(value: unknown) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(statusLabels, value)
    ? statusLabels[value as OrderStatus] : undefined;
}

function event(id: string, at: Date, kind: string, action: string, actor: string | null, detail?: string): Event {
  return { id, at: at.toISOString(), kind, action, actor, ...(detail ? { detail } : {}) };
}

export async function readOrderHistory(db: Prisma.TransactionClient, orderId: string, cafeId: string | null): Promise<{ events: Event[] }> {
  const order = await db.order.findFirst({
    where: { id: orderId, cafeId },
    select: { id: true, createdAt: true, closedAt: true, status: true, source: true,
      items: { where: { cafeId }, select: { id: true, dishId: true, dishVariantId: true, dishNameSnapshot: true, dishVariantNameSnapshot: true } },
      payments: { where: { cafeId, status: { in: [PaymentStatus.paid, PaymentStatus.refunded] } },
        select: { id: true, paidAt: true, method: true, amount: true, cashier: nameSelect } },
      actions: { where: { cafeId, type: HISTORY_ITEM_CHANGE }, select: { id: true, createdAt: true, userId: true, details: true } },
      kitchenEvents: { where: { cafeId }, orderBy: { id: 'asc' },
        select: { id: true, type: true, orderItemId: true, createdAt: true, createdById: true, createdBy: nameSelect } },
      refunds: { where: { cafeId }, select: { id: true, status: true, amount: true, requestedById: true,
        requestedByName: true, decidedById: true, decidedByName: true, createdAt: true, decidedAt: true } },
      cancellationRequests: { where: { cafeId }, select: { id: true, status: true, itemName: true,
        requestedByName: true, decidedById: true, createdAt: true, decidedAt: true } },
    },
  });
  if (!order) throw new NotFoundException('Заказ не найден');

  const decisionActorIds = [...new Set(order.cancellationRequests.flatMap(({ decidedById }) => decidedById ? [decidedById] : []))];
  const [audit, decisionActors] = await Promise.all([
    db.auditLog.findMany({ where: { cafeId, orderId, actionType: { in: auditActions } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, actionType: true, createdAt: true, userName: true, oldValue: true, newValue: true, metadata: true } }),
    decisionActorIds.length ? db.user.findMany({ where: { cafeId, id: { in: decisionActorIds } }, select: { id: true, name: true } }) : [],
  ]);
  const decisionActorNames = new Map(decisionActors.map(({ id, name }) => [id, name]));
  const itemName = (item: typeof order.items[number]) => [item.dishNameSnapshot, item.dishVariantNameSnapshot].filter(Boolean).join(' · ');
  const itemNames = new Map(order.items.map((item) => [item.id, itemName(item)]));
  const productNames = new Map(order.items.filter((item) => item.dishId)
    .map((item) => [JSON.stringify([item.dishId, item.dishVariantId]), itemName(item)]));
  const openedBy = audit.find(({ actionType }) => actionType === AuditAction.ORDER_CREATED)?.userName ?? null;
  const events = [event(`opened:${order.id}`, order.createdAt, 'opened', 'Открыли заказ', openedBy,
    order.source === 'qr' ? 'QR-меню' : undefined)];

  // A cancellation of the same line in the same transaction is already represented by the precise item event.
  const savedCancellations = new Set<string>();
  const savedEdits = new Set<string>();
  for (const row of order.actions) {
    const { action, name, itemId, quantity: units, previousQuantity, actorName } = record(row.details);
    if ((action !== 'added' && action !== 'removed' && action !== 'quantity_changed') || typeof name !== 'string' || !name.trim()) continue;
    const after = quantity(units);
    const before = quantity(previousQuantity);
    const detail = action === 'quantity_changed' && before !== undefined && after !== undefined
      ? `${name} · ${before} → ${after}` : after !== undefined ? `${name} × ${after}` : name;
    events.push(event(`item:${row.id}`, row.createdAt, action, itemLabels[action], text(actorName) ?? null, detail));
    savedEdits.add(`${row.createdAt.getTime()}:${row.userId}`);
    if (typeof itemId === 'string' && action !== 'added') savedCancellations.add(`${row.createdAt.getTime()}:${itemId}`);
  }

  const legacyEdits = new Set<string>();
  for (const row of order.kitchenEvents) {
    if (row.type === KitchenEventType.change) {
      const key = `${row.createdAt.getTime()}:${row.createdById}`;
      if (!savedEdits.has(key) && !legacyEdits.has(key)) {
        legacyEdits.add(key);
        events.push(event(`kitchen:${row.id}`, row.createdAt, 'edited', 'Изменили заказ', row.createdBy.name));
      }
      continue;
    }
    if (row.type === KitchenEventType.cancel && savedCancellations.has(`${row.createdAt.getTime()}:${row.orderItemId}`)) continue;
    events.push(event(`kitchen:${row.id}`, row.createdAt, 'kitchen', kitchenLabels[row.type], row.createdBy.name,
      row.orderItemId ? itemNames.get(row.orderItemId) : undefined));
  }
  for (const row of order.payments) {
    events.push(event(`payment:${row.id}`, row.paidAt, 'payment', 'Приняли оплату', row.cashier.name,
      `${payments[row.method]} · ${amount.format(row.amount.toNumber())} с`));
  }
  for (const row of order.refunds) {
    const detail = `${amount.format(row.amount.toNumber())} с`;
    if (!row.decidedAt || row.decidedById !== row.requestedById) {
      events.push(event(`refund-request:${row.id}`, row.createdAt, 'refund', 'Запросили возврат', row.requestedByName, detail));
    }
    if (row.decidedAt) events.push(event(`refund-decision:${row.id}`, row.decidedAt, 'refund',
      row.status === 'approved' ? 'Провели возврат' : 'Отклонили возврат', row.decidedByName, detail));
  }
  for (const row of order.cancellationRequests) {
    events.push(event(`cancel-request:${row.id}`, row.createdAt, 'cancellation', 'Запросили отмену блюда', row.requestedByName, row.itemName));
    if (row.decidedAt) events.push(event(`cancel-decision:${row.id}`, row.decidedAt, 'cancellation',
      row.status === 'approved' ? 'Одобрили отмену блюда' : 'Отклонили отмену блюда',
      row.decidedById ? decisionActorNames.get(row.decidedById) ?? null : null, row.itemName));
  }

  const cancelled = order.status === OrderStatus.cancelled || order.status === OrderStatus.rejected;
  const closedAt = order.closedAt;
  const closingCancellation = cancelled && closedAt ? audit.find((row) => row.createdAt >= closedAt
    && (row.actionType === AuditAction.ORDER_CANCELLED || row.actionType === AuditAction.ORDER_UPDATED
      && (record(row.newValue).status === 'cancelled' || record(row.newValue).status === 'rejected'))) : undefined;
  const lastPayment = audit.filter((row) => row.actionType === AuditAction.ORDER_PAID).at(-1);
  if (order.closedAt) {
    const actor = cancelled ? closingCancellation?.userName : lastPayment?.userName ?? order.payments[0]?.cashier.name;
    events.push(event(`closed:${order.id}`, order.closedAt, 'closed', cancelled ? 'Закрыли отменённый заказ' : 'Закрыли заказ', actor ?? null));
  }

  for (const row of audit) {
    const { id, createdAt, userName, actionType } = row;
    const oldValue = record(row.oldValue);
    const newValue = record(row.newValue);
    const metadata = record(row.metadata);
    let action: string | undefined;
    let detail: string | undefined;
    if (actionType === AuditAction.TABLE_MOVED || actionType === AuditAction.TABLE_TRANSFERRED) action = auditLabels[actionType];
    if (actionType === AuditAction.ORDER_PAID && !order.payments.length) action = 'Приняли оплату';
    if (actionType === AuditAction.ORDER_CANCELLED && closingCancellation?.id !== id) action = 'Отменили заказ';
    if (actionType === AuditAction.ORDER_UPDATED) {
      const fromStatus = statusLabel(oldValue.status);
      const toStatus = statusLabel(newValue.status);
      if (fromStatus && toStatus && closingCancellation?.id !== id) {
        action = 'Изменили статус заказа';
        detail = `${fromStatus} → ${toStatus}`;
      } else if (text(metadata.newOrderId)) action = 'Разделили чек';
      else if (text(newValue.source) && text(oldValue.source)) action = 'Изменили тип заказа';
      else if (metadata.source === 'qr' && text(newValue.waiterId)) action = 'Приняли заказ из QR-меню';
    }
    if (actionType === AuditAction.ORDER_ITEM_ADDED && metadata.orderHistoryRecorded !== true) {
      action = 'Добавили товары';
      if (Array.isArray(newValue.items)) detail = newValue.items.flatMap((value: unknown) => {
        const item = record(value);
        const name = productNames.get(JSON.stringify([item.dishId, item.variantId ?? null]));
        const units = quantity(item.quantity);
        return name && units !== undefined ? [`${name} × ${units}`] : [];
      }).join(', ');
    }
    if (action) events.push(event(`audit:${id}`, createdAt, 'audit', action, userName, detail));
  }

  return { events: events.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id)) };
}
