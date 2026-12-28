import { lockRecipeGraph } from '../warehouse/recipe-resolution';
import { visibleMenuDish } from '../categories/menu-visibility';
import { warehouseDateRange, warehouseDay } from '../warehouse/report-range';
import {
  sortWaiterRequests, waiterReprintableOrderIds, waiterRequestFromCancellation, waiterRequestFromPrint, waiterRequestFromRefund,
  WAITER_REQUESTS_DAYS, isWaiterRefundDay,
} from './waiter-requests';
import { orderHistoryFilter } from './order-archive.service';
import { closeItemRequests } from './item-requests';
import { recordExternalOrderReceipts, recordOrderReceipts } from '../finance/order-receipts';
import { receiptTaxes, recordOrderTaxes } from '../settings/order-taxes';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { assertOwnerOperation, hasPermission, resolveUserPermissions, type EmployeePermissions } from '../common/permissions';
import { assertAdminSectionAccess } from '../common/admin-section-access';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import {
  OrderItemStatus,
  OrderStatus,
  PaymentMethod,
  PaymentSource,
  PaymentStatus,
  Prisma,
  RejectionDecision,
  Role,
  TableStatus,
  KitchenEventType,
  WaiterShiftStatus,
  type OrderItemCancellationRequest,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../realtime/events.gateway';
import { SERVER_EVENTS } from '../realtime/events';
import { getCafeId } from '../tenant/tenant-context';
import { offlineWork, workTime, type SoldDish } from '../common/offline-work';
import { WaiterShiftsService } from '../waiter-shifts/waiter-shifts.service';
import { PushService } from '../push/push.service';
import { SettingsService } from '../settings/settings.service';
import { DishPopularityService } from '../dishes/dish-popularity.service';
import { AuditService, type AuditActor } from '../audit/audit.service';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { IngredientStockService, packagingSelection } from '../warehouse/ingredient-stock.service';
import { fromBase, normalizeUnit, toBase, unitLabel } from '../warehouse/units';
import { assertAssignableStation, lockStationRouting, PrepStation, ticketOnlyStations } from '../kitchen/preparation-stations';
import { shareTicketLine, tellTicketLines } from '../kitchen/kitchen-ticket-lines';
import { CreateOrderDto, CreateOrderItemDto, CreateTerminalDeliveryDto, OrderCompositionDto, UpdateOrderFulfillmentDto } from './dto/create-order.dto';
import type { SplitOrderDto } from './dto/split-order.dto';
import type { MoveOrderItemsDto } from './dto/move-items.dto';
import { moveSplitCheckItems } from './split-check-items';
import { requirePosOrderSource, sourceCatalog, sourceUnitPrice } from './source-catalog';
import { orderInclude, unitPricing, round2 } from './order.helpers';
import { resolveMenuSelections, selectionIdentity, type ModifierSelectionSnapshot } from '../warehouse/menu-modifiers';
import { lockOrder } from './order-lock';
import { checkoutOffers, OFFER_CHANGED, promotedOrder, saveItemDiscounts, type PromotionSelection } from './promotions';
import { tellGuest } from '../loyalty/guest-push';
import { loyalOrder, settleLoyalty, type LoyaltySelection } from '../loyalty/loyalty-checkout';
import type { PaymentActor } from '../payments/payment-taker';
import { openShiftAt } from '../cash-registers/cash-registers';
import { recordOrderItemChanges, type OrderItemHistoryDetails } from './order-history-events';
import { isOffsiteOrder, offsiteLabel, OFFSITE_SOURCES } from './order-fulfillment';
import { amountWithoutDelivery } from './order-net';
import { assertFixedComposition, assertNoManualHandover, assertPaidOutside, isAtlasOrder, type ExternalPayment } from './external-payment';
import { MERGED_ORDER_ACTION, aggregateOrderStatus, assertWaiterItemOperation, orderPermissionsFor, ticketDishes } from './order-policy';
import { buildNewOrderText, buildCancelText, buildEditVoiceText, buildReplacementText, numberToWordsRu, orderNumberWords, withVariantVoice } from '../tts/kitchen-voice';

/** Заказ ещё у кухни или бара. */
const DISHES_IN_WORK: OrderItemStatus[] = [OrderItemStatus.new, OrderItemStatus.accepted, OrderItemStatus.cooking, OrderItemStatus.ready];
const IN_KITCHEN_STATUSES: OrderStatus[] = [
  OrderStatus.sent_to_kitchen, OrderStatus.accepted_by_kitchen, OrderStatus.cooking, OrderStatus.partially_rejected,
];

/** Статусы «живого» заказа, который занимает стол. */
const ACTIVE_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.sent_to_kitchen,
  OrderStatus.accepted_by_kitchen,
  OrderStatus.cooking,
  OrderStatus.ready,
  OrderStatus.picked_up,
  OrderStatus.served,
  OrderStatus.waiting_payment,
  OrderStatus.partially_rejected,
];

const WAITER_HISTORY_PAGE_SIZE = 30;
const HISTORY_PERIOD_DAYS: ReadonlyMap<string, number> = new Map([['today', 1], ['week', 7], ['month', 30]]);
type OrderForCancellation = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
/** Часть порций блюда; без quantity отменяется вся строка. */
type CancelledPart = { quantity?: number; expectedQuantity?: number };
/** Отменённое: строка заказа, сколько порций и из скольких. */
type CancelledLine = { id: string; quantity: number; of: number };
type OrderHistoryItem = Pick<OrderForCancellation['items'][number], 'id' | 'dishNameSnapshot' | 'dishVariantNameSnapshot' | 'quantity'>;
type TerminalOrderTarget = { tableId: string; delivery?: never } | {
  tableId?: never;
  delivery: Pick<CreateTerminalDeliveryDto, 'customerName' | 'customerPhone' | 'deliveryAddress' | 'deliveryFee'> & { type: 'delivery' };
};
const cabinetOrderSelect = {
  id: true,
  orderNumber: true,
  source: true,
  orderSourceId: true,
  orderSourceNameSnapshot: true,
  finalAmount: true,
  refundedAmount: true,
  paymentStatus: true,
  status: true,
  createdAt: true,
  table: { select: { number: true } },
} satisfies Prisma.OrderSelect;

function formatCabinetOrder(order: Prisma.OrderGetPayload<{ select: typeof cabinetOrderSelect }>) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    source: order.source,
    orderSourceId: order.orderSourceId,
    orderSourceNameSnapshot: order.orderSourceNameSnapshot,
    tableNumber: order.table.number,
    finalAmount: String(order.finalAmount),
    refundedAmount: String(order.refundedAmount),
    paymentStatus: order.paymentStatus,
    status: order.status,
    createdAt: order.createdAt,
  };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function ownId(id: string | undefined) {
  if (!id || !UUID.test(id)) throw new BadRequestException('Некорректный id от кассы');
  return id;
}

/** Блюда получают id, которые дала касса. */
function nameDishes(data: Prisma.OrderItemUncheckedCreateWithoutOrderInput[], items: CreateOrderItemDto[]) {
  data.forEach((line, index) => { line.id = ownId(items[index].id); });
}

/** Добавки, которых в меню уже нет: в заказе остаются название и цена, а со склада по ним ничего не списывается. */
function soldSelections(sold: SoldDish | undefined, exclusions: string[]) {
  const options = (sold?.options ?? []).map(({ optionId, quantity, name, price }): ModifierSelectionSnapshot => ({
    optionId, groupId: '', name, quantity, price: String(price), ingredientId: null, amount: '0', amountUnit: 'g', fromCommonWarehouse: false, warehouseId: null,
  }));
  return { options, exclusions, exclusionNames: sold?.exclusionNames ?? [],
    price: options.reduce((sum, option) => sum.add(new Prisma.Decimal(option.price).mul(option.quantity)), new Prisma.Decimal(0)) };
}

const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  [PaymentMethod.qr]: 'QR',
  [PaymentMethod.cash]: 'Наличные',
  [PaymentMethod.card]: 'Карта',
  [PaymentMethod.mixed]: 'Смешанная',
};

const STATION_FINAL_ITEM_STATUSES = new Set<OrderItemStatus>([
  OrderItemStatus.rejected,
  OrderItemStatus.cancelled,
  OrderItemStatus.ready,
  OrderItemStatus.served,
]);

type StationOrder = {
  items: { prepStation: PrepStation; status: OrderItemStatus }[];
};

function stationHasWork(order: StationOrder, station: PrepStation) {
  return station !== PrepStation.none && order.items.some(
    (item) => item.prepStation === station && !STATION_FINAL_ITEM_STATUSES.has(item.status),
  );
}

function completedStationSuppressions(order: StationOrder) {
  const suppressions: Record<PrepStation, boolean> = {};
  for (const station of stationIds(order.items)) {
    const items = order.items.filter((item) => item.prepStation === station);
    if (items.length > 0 && items.every((item) => STATION_FINAL_ITEM_STATUSES.has(item.status))) {
      suppressions[station] = true;
    }
  }
  return suppressions;
}

function stationIds(items: { prepStation: PrepStation }[]) {
  return [...new Set(items.map((item) => item.prepStation))].filter((station) => station !== PrepStation.none);
}

function stationVoices(items: { prepStation: PrepStation }[], message: (station: PrepStation) => string | null) {
  return Object.fromEntries(stationIds(items).map((station) => [station, message(station)]));
}

function stationPushTargets(stations: Set<PrepStation>) {
  return ([[PrepStation.kitchen, Role.KITCHEN], [PrepStation.bar, Role.BAR]] as const).flatMap(([builtin, role]) => {
    return [...stations].filter((station) => station === builtin || (station !== PrepStation.kitchen && station !== PrepStation.bar)).map((station) => ({
      role, station,
      prepStation: station === builtin ? null : station,
      url: station === builtin ? `/${builtin}` : `/${builtin}?station=${encodeURIComponent(station)}`,
    }));
  });
}

function tableNumberVoice(value: number): string {
  return Number.isInteger(value) ? numberToWordsRu(value) : String(value);
}

function weightSnapshot(amount: number, measure: string): string {
  const [smallUnit, largeUnit] = measure === 'volume' ? ['мл', 'л'] : ['г', 'кг'];
  if (amount < 1000) return `${amount} ${smallUnit}`;
  const scaled = amount / 1000;
  const value = Number.isInteger(scaled)
    ? String(scaled)
    : scaled.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `${value} ${largeUnit}`;
}

const PARTIAL_REJECTION_PENDING_MESSAGE =
  'Ожидается решение официанта по частичному отказу';
const POPULARITY_EXCLUDED_ITEM_STATUSES = new Set<OrderItemStatus>([
  OrderItemStatus.rejected,
  OrderItemStatus.cancelled,
]);
const PAYMENT_ALLOWED_ITEM_STATUSES = new Set<OrderItemStatus>([
  OrderItemStatus.rejected,
  OrderItemStatus.cancelled,
  OrderItemStatus.served,
]);

/** Who acts on an order at the terminal: the id alone, or the session with its permissions. */
type OrderActor = string | { id: string; permissions?: EmployeePermissions };
const orderActorId = (actor: OrderActor) => typeof actor === 'string' ? actor : actor.id;
/** The till's cashier: «Просматривать все заказы» lets him see and work on every order, not only his own. */
const seesAllOrders = (actor: OrderActor) => typeof actor !== 'string' && actor.permissions?.actions?.viewAllOrders === true;
const terminalActor = (actor: OrderActor) => typeof actor === 'string'
  ? { id: actor, role: Role.WAITER } : { ...actor, role: Role.WAITER };

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private prisma: PrismaService,
    private events: EventsGateway,
    private shifts: WaiterShiftsService,
    private push: PushService,
    private settings: SettingsService,
    private dishPopularity: DishPopularityService,
    private audit: AuditService,
    private ingredientStock: IngredientStockService,
  ) {}

  /** Денежный формат для человекочитаемых описаний аудита. */
  private money(value: unknown): string {
    return `${Number(value)} с`;
  }

  // ---------- Чтение ----------

  findById(id: string) {
    return this.prisma.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
  }

  async findByIdForActor(id: string, actor: AuditActor) {
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id },
      include: {
        ...orderInclude,
        taxes: receiptTaxes,
        payments: {
          ...orderInclude.payments,
          select: { ...orderInclude.payments.select, cashier: { select: { name: true } } },
        },
      },
    });
    if (actor.role === Role.WAITER && !this.canWaiterViewOrder(order, actor)) {
      throw new ForbiddenException('Это не ваш заказ');
    }
    return order;
  }

  /** Активные заказы официанта и QR-заказы без назначенного официанта. */
  findActiveForWaiter(waiter: OrderActor) {
    const waiterId = orderActorId(waiter);
    return this.prisma.order.findMany({
      where: {
        ...(seesAllOrders(waiter) ? {} : { OR: [
          { waiterId },
          { source: 'qr', waiterId: null },
        ] }),
        // rejected/cancelled заказы завершены и не должны числиться активными за столом.
        status: { notIn: [OrderStatus.paid, OrderStatus.cancelled, OrderStatus.rejected] },
      },
      orderBy: { createdAt: 'desc' },
      include: orderInclude,
    });
  }

  /**
   * Сводка для личного кабинета официанта: статистика за 7 дней
   * (завершено / отменено / выручка) и последние заказы.
   */
  async waiterCabinet(waiterId: string, period: 'day' | 'week' | 'month' = 'week') {
    const since = new Date();
    if (period === 'day') {
      since.setDate(since.getDate() - 1);
    } else if (period === 'month') {
      since.setMonth(since.getMonth() - 1);
    } else {
      since.setDate(since.getDate() - 7);
    }

    const [completed, cancelled, revenue, recent, reprintableOrderIds] = await Promise.all([
      this.prisma.order.count({
        where: { waiterId, status: OrderStatus.paid, createdAt: { gte: since } },
      }),
      this.prisma.order.count({
        where: { waiterId, status: OrderStatus.cancelled, createdAt: { gte: since } },
      }),
      this.prisma.order.aggregate({
        _sum: { finalAmount: true, refundedAmount: true },
        where: { waiterId, status: OrderStatus.paid, createdAt: { gte: since } },
      }),
      this.prisma.order.findMany({
        where: { waiterId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 8,
        select: cabinetOrderSelect,
      }),
      waiterReprintableOrderIds(this.prisma, waiterId),
    ]);

    return {
      stats: {
        completed,
        cancelled,
        revenue: (revenue._sum.finalAmount ?? new Prisma.Decimal(0)).sub(revenue._sum.refundedAmount ?? 0).toString(),
      },
      recentOrders: recent.map(formatCabinetOrder),
      // The receipt can be printed again only for these orders; a refund only for today's.
      reprintableOrderIds,
      today: warehouseDay(new Date()),
    };
  }

  /** «Заявки» in the waiter's profile: their receipt prints, refunds and item cancellations. */
  async waiterRequests(waiterId: string) {
    const since = new Date(Date.now() - WAITER_REQUESTS_DAYS * 86_400_000);
    const order = { select: { orderNumber: true, source: true, table: { select: { number: true } } } };
    const [prints, refunds, cancellations] = await Promise.all([
      this.prisma.receiptPrintRequest.findMany({
        where: { waiterId, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { order: { select: { source: true } } },
      }),
      this.prisma.orderRefund.findMany({
        where: { requestedById: waiterId, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { order },
      }),
      this.prisma.orderItemCancellationRequest.findMany({
        where: { requestedById: waiterId, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { order },
      }),
    ]);
    return sortWaiterRequests([
      ...prints.map(waiterRequestFromPrint),
      ...refunds.map(waiterRequestFromRefund),
      ...cancellations.map(waiterRequestFromCancellation),
    ]);
  }

  async waiterOrderHistory(waiterId: string, cursor?: string, filter = 'all', period = 'all', dateFrom?: string, dateTo?: string) {
    const filters: Prisma.OrderWhereInput[] = [];
    if (period !== 'all') {
      if (period === 'custom') {
        if (typeof dateFrom !== 'string' || !dateFrom || typeof dateTo !== 'string' || !dateTo) {
          throw new BadRequestException('Укажите начало и конец периода истории заказов');
        }
      } else {
        const days = HISTORY_PERIOD_DAYS.get(period);
        if (!days) throw new BadRequestException('Неверный период истории заказов');
        const now = new Date();
        dateFrom = warehouseDay(new Date(now.getTime() - (days - 1) * 86_400_000));
        dateTo = warehouseDay(now);
      }
      const range = warehouseDateRange(dateFrom, dateTo);
      filters.push({
        OR: [{ closedAt: range }, { closedAt: null, createdAt: range }],
      });
    }
    const payment = orderHistoryFilter(filter);
    if (payment) filters.push(payment);
    if (cursor !== undefined) {
      const [timestamp, id, extra] = typeof cursor === 'string' ? cursor.split(',') : [];
      const createdAt = new Date(timestamp);
      if (!id || extra !== undefined || !Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== timestamp) {
        throw new BadRequestException('Неверный курсор истории заказов');
      }
      filters.push({ OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] });
    }

    const orders = await this.prisma.order.findMany({
      where: { waiterId, AND: filters },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: WAITER_HISTORY_PAGE_SIZE + 1,
      select: {
        ...cabinetOrderSelect,
        closedAt: true,
        items: {
          where: { status: { notIn: [OrderItemStatus.cancelled, OrderItemStatus.rejected] } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 2,
          select: { dishNameSnapshot: true, dishVariantNameSnapshot: true },
        },
      },
    });
    const page = orders.slice(0, WAITER_HISTORY_PAGE_SIZE);
    const last = page[page.length - 1];
    return {
      items: page.map((order) => ({ ...formatCabinetOrder(order), closedAt: order.closedAt, items: order.items })),
      nextCursor: orders.length > page.length ? `${last.createdAt.toISOString()},${last.id}` : null,
    };
  }

  // ---------- Создание заказа (официант → кухня) ----------

  create(actor: AuditActor, dto: CreateOrderDto) {
    return this.createTerminalOrder(actor, dto, { tableId: dto.tableId });
  }

  createTerminalDelivery(actor: AuditActor, dto: CreateTerminalDeliveryDto) {
    const { customerName, customerPhone, deliveryAddress, deliveryFee } = dto;
    return this.createTerminalOrder(actor, dto, { delivery: {
      type: 'delivery', customerName, customerPhone, deliveryAddress, deliveryFee,
    } });
  }

  async updateFulfillment(orderId: string, actor: AuditActor, dto: UpdateOrderFulfillmentDto) {
    if (!!dto.tableId === !!dto.delivery) throw new BadRequestException('Выберите стол или данные заказа вне зала');
    const source = dto.delivery ? 'delivery' : 'pos';
    await this.shifts.shiftForTerminalOrder(actor.id);
    const offsiteTable = dto.delivery && await this.terminalDeliveryTable();
    const tableId = offsiteTable ? offsiteTable.id : dto.tableId!;
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      this.assertOrderEditable(order, actor);
      if (order.updatedAt.getTime() !== Date.parse(dto.expectedUpdatedAt)) {
        throw new ConflictException('Заказ изменился. Обновите данные и повторите действие');
      }
      if (order.source === 'qr' || order.externalOrderId || order.splitFromOrderId
        || (await tx.order.count({ where: { splitFromOrderId: orderId } }))) {
        throw new BadRequestException('Тип заказа с QR, из интеграции или разделённого чека изменить нельзя');
      }
      if (order.requiresWaiterDecision || (order.status !== OrderStatus.sent_to_kitchen && order.status !== OrderStatus.ready)) {
        throw new BadRequestException('Тип можно изменить до начала приготовления или выдачи');
      }
      const active = order.items.filter((item) => item.status !== OrderItemStatus.cancelled && item.status !== OrderItemStatus.rejected);
      if (!active.length || active.some((item) => item.status !== OrderItemStatus.new && item.prepStation !== PrepStation.none)) {
        throw new BadRequestException('Тип можно изменить до начала приготовления или выдачи');
      }
      const policy = await this.orderPolicy(tx, actor);
      for (const item of active) {
        const stage = order.status === OrderStatus.sent_to_kitchen && item.prepStation === PrepStation.none
          ? { ...item, status: OrderItemStatus.new } : item;
        assertWaiterItemOperation(policy, order.status, stage, 'edit');
      }
      await this.shifts.shiftForTerminalOrder(actor.id, tx);
      const changedTable = order.tableId !== tableId;
      let previousTable: typeof order.table | undefined;
      if (changedTable) await this.lockTables(tx, order.cafeId, [order.tableId, tableId]);
      if (!offsiteTable) {
        const table = await tx.table.findUnique({ where: { id: tableId } });
        if (!table?.isActive || table.number === 0) throw new BadRequestException('Выберите действующий стол');
        if (changedTable && await this.activeOrderForTable(tableId, tx)) throw new ConflictException('Стол уже занят');
      }
      const wasOffsite = isOffsiteOrder(order.source);
      const offsite = isOffsiteOrder(source);
      if (wasOffsite !== offsite) await tx.orderItem.updateMany({
        where: { id: { in: active.map(({ id }) => id) } }, data: { takeaway: offsite },
      });
      if (wasOffsite !== offsite) await this.ingredientStock.syncOrderPackaging(tx, orderId);
      const previousDelivery = order.source === 'delivery' ? order : null;
      const fee = source === 'delivery' ? dto.delivery?.deliveryFee ?? previousDelivery?.deliveryFee ?? 0 : 0;
      const updated = await tx.order.update({
        where: { id: orderId },
        data: {
          tableId, source, deliveryFee: fee, finalAmount: amountWithoutDelivery(order).add(fee),
          deliveryCustomerName: source === 'delivery' ? (dto.delivery?.customerName ?? previousDelivery?.deliveryCustomerName) || null : null,
          deliveryCustomerPhone: source === 'delivery' ? dto.delivery?.customerPhone ?? previousDelivery?.deliveryCustomerPhone ?? null : null,
          deliveryAddress: source === 'delivery' ? dto.delivery?.deliveryAddress ?? previousDelivery?.deliveryAddress ?? null : null,
          pickupTime: null,
          comment: dto.comment === undefined ? order.comment : dto.comment.trim() || null,
        },
        include: orderInclude,
      });
      if (changedTable && !wasOffsite) {
        await this.updateTableAfterClosingCheck(tx, order);
        previousTable = { ...order.table, status: TableStatus.free };
      }
      if (changedTable && !offsite) {
        const status = this.tableStatusForOrderStatus(order.status) ?? TableStatus.ready;
        await this.updateOrderTable(tx, updated, status);
        updated.table.status = status;
      }
      return { updated, previousTable, previousSource: order.source };
    }).catch((error: unknown) => {
      if (this.isTableFamilyConstraintError(error)) throw new ConflictException('Стол уже занят');
      throw error;
    });
    if (result.previousTable) {
      const table = result.previousTable;
      this.emitTableStatus(table.id, table.number, table.status, table.hallId);
    }
    if (!isOffsiteOrder(result.updated.source)) {
      const table = result.updated.table;
      this.emitTableStatus(table.id, table.number, table.status, table.hallId);
    }
    this.emitStatusChanged(result.updated);
    await this.audit.log({ actor, actionType: AuditAction.ORDER_UPDATED, entityType: AuditEntity.ORDER, entityId: orderId,
      orderId, description: 'Изменён тип заказа ' + result.updated.orderNumber,
      oldValue: { source: result.previousSource }, newValue: { source: result.updated.source, deliveryFee: Number(result.updated.deliveryFee) } });
    return result.updated;
  }

  private async findTerminalOrderByKey(idempotencyKey: string | undefined, waiterId: string, target: TerminalOrderTarget, orderSourceId?: string) {
    if (!idempotencyKey) return null;
    const order = await this.prisma.order.findUnique({ where: { idempotencyKey }, include: orderInclude });
    if (order && (order.waiterId !== waiterId || (order.orderSourceId ?? null) !== (orderSourceId ?? null) || order.source !== (target.delivery?.type ?? 'pos')
      || (target.tableId && order.tableId !== target.tableId))) {
      throw new ConflictException('Ключ повтора уже использован для другого заказа');
    }
    return order;
  }

  private async terminalDeliveryTable() {
    const cafeId = getCafeId();
    if (!cafeId) throw new BadRequestException('Не удалось определить кафе');
    const settings = await this.settings.ensure();
    return this.ensureDeliveryTable(settings.id, settings.deliveryTableId, cafeId);
  }

  private async createTerminalOrder(actor: AuditActor, dto: OrderCompositionDto, target: TerminalOrderTarget) {
    const waiterId = actor.id;
    const delivery = target.delivery;
    const duplicate = await this.findTerminalOrderByKey(dto.idempotencyKey, waiterId, target, dto.orderSourceId);
    if (duplicate) return duplicate;

    await this.shifts.shiftForTerminalOrder(waiterId);

    const table = delivery
      ? await this.terminalDeliveryTable()
      : await this.prisma.table.findUnique({ where: { id: target.tableId } });
    const offline = offlineWork();
    if (!table || (!delivery && !table.isActive && !offline)) {
      throw new NotFoundException('Стол не найден');
    }

    if (!delivery && !offline && await this.activeOrderForTable(table.id)) {
      const existing = await this.findTerminalOrderByKey(dto.idempotencyKey, waiterId, target, dto.orderSourceId);
      if (existing) return existing;
      throw new BadRequestException('У этого стола уже есть активный заказ');
    }

    const items = delivery ? dto.items.map((item) => ({ ...item, takeaway: true })) : dto.items;

    let order: Awaited<ReturnType<typeof this.findById>>;
    try {
      order = await this.prisma.$transaction(async (tx) => {
        const source = dto.orderSourceId ? await requirePosOrderSource(tx, dto.orderSourceId) : null;
        const { itemsData } = await this.buildItemsData(items, tx, source?.id);
        if (dto.ownIds) nameDishes(itemsData, items);
        const hasPrep = itemsData.some((item) => item.prepStation !== PrepStation.none);
        const initialStatus = hasPrep ? OrderStatus.sent_to_kitchen : OrderStatus.ready;
        await this.ensureOrderStations(tx, itemsData);
        const activeShift = await this.shifts.shiftForTerminalOrder(waiterId, tx);
        const roundOrderTotal = offline?.roundOrderTotal ?? await this.shouldRoundOrderTotal(tx);
        const totals = this.calcTotals(itemsData, roundOrderTotal);
        const businessDate = this.businessDateOf(workTime());
        const orderNumber = offline?.number ? await this.offlineOrderNumber(tx, businessDate, offline.number) : await this.nextOrderNumber(tx, businessDate);
        // Пока касса работала без интернета, стол занял другой сотрудник: заказ кассы становится вторым чеком этого стола.
        const neighbour = offline && !delivery ? await this.activeOrderForTable(table.id, tx) : null;
        if (!delivery) {
          await tx.table.update({
            where: { id: table.id },
            data: { status: hasPrep ? TableStatus.sent_to_kitchen : TableStatus.ready },
          });
        }
        const createdOrder = await tx.order.create({
          data: {
            ...(dto.ownIds && { id: ownId(dto.idempotencyKey) }),
            ...(offline && { createdAt: offline.at, splitFromOrderId: neighbour && (neighbour.splitFromOrderId ?? neighbour.id) }),
            orderNumber,
            businessDate,
            tableId: table.id,
            waiterId,
            payrollOpenedById: waiterId,
            waiterShiftId: activeShift?.id ?? null,
            source: delivery?.type ?? 'pos',
            orderSourceId: source?.id,
            orderSourceNameSnapshot: source?.name,
            deliveryFee: delivery?.deliveryFee,
            deliveryCustomerName: delivery?.customerName || undefined,
            deliveryCustomerPhone: delivery?.customerPhone,
            deliveryAddress: delivery?.deliveryAddress,
            status: initialStatus,
            comment: dto.comment,
            idempotencyKey: dto.idempotencyKey,
            totalAmount: totals.total,
            discountAmount: totals.discount,
            roundOrderTotal,
            roundingAmount: totals.roundingAmount,
            finalAmount: totals.final.add(delivery?.deliveryFee ?? 0),
            items: { create: itemsData },
          },
          include: orderInclude,
        });
        // Списываем сырьё по техкартам блюд заказа (блюда без техкарты пропускаются).
        const ingredientStockWarnings = [...await this.ingredientStock.applyDishSale(tx, createdOrder.id, createdOrder.items),
          ...await this.ingredientStock.syncOrderPackaging(tx, createdOrder.id)];
        await this.recordAddedItems(tx, createdOrder.id, actor, createdOrder.items);
        if (offline) await tellTicketLines(tx, createdOrder.id, offline.quiet ? undefined : offline.told);
        return Object.assign(createdOrder, { ingredientStockWarnings });
      });
    } catch (err) {
      if (this.isUniqueConstraintError(err) || this.isTableFamilyConstraintError(err)) {
        const existing = await this.findTerminalOrderByKey(dto.idempotencyKey, waiterId, target, dto.orderSourceId);
        if (existing) return existing;
        if (!delivery && await this.activeOrderForTable(table.id)) {
          throw new BadRequestException('У этого стола уже есть активный заказ');
        }
      }
      throw err;
    }

    // Real-time: кухня получает новый заказ только если есть что готовить.
    if (!offline?.quiet && order.items.some((item) => item.prepStation !== PrepStation.none)) {
      this.events.emitToKitchen(SERVER_EVENTS.KITCHEN_NEW_ORDER, {
        ...order,
        voice: {
          byStation: stationVoices(order.items, (station) => buildNewOrderText(order, station)),
        },
      });
      this.events.emitToKitchen(SERVER_EVENTS.ORDER_NEW, order);
      void this.notifyKitchenNewOrder(order);
    }
    if (delivery) this.events.emitToAdmin(SERVER_EVENTS.ORDER_NEW, order);
    else this.emitTableStatus(table.id, table.number, order.table.status, table.hallId);
    // Уведомление официанту об отправке показывается локально на фронте (мгновенно).

    await this.audit.log({
      actor,
      actionType: AuditAction.ORDER_CREATED,
      entityType: AuditEntity.ORDER,
      entityId: order.id,
      orderId: order.id,
      tableId: order.tableId,
      description: `${actor.name ?? 'Сотрудник'} создал ${delivery ? 'заказ «' + offsiteLabel(delivery.type) + '»' : 'заказ'} ${order.orderNumber}${delivery ? '' : ` на столе ${table.number}`}, сумма ${this.money(order.finalAmount)}`,
      newValue: { orderNumber: order.orderNumber, finalAmount: Number(order.finalAmount) },
      metadata: { tableNumber: delivery ? null : table.number, itemsCount: order.items.length, source: order.source },
    });

    return order;
  }

  /**
   * Создаёт заказ из QR-сессии стола: без официанта (source=qr) и без требования активной
   * смены. Переиспользует ту же сборку позиций/итогов/склада, что и обычное создание.
   * Не накладывает ограничение «один активный заказ на стол» — QR-заказы аддитивны.
   */
  async createFromQr(params: { tableId: string; items: CreateOrderItemDto[]; comment?: string; idempotencyKey?: string }) {
    const { tableId } = params;
    if (params.idempotencyKey) {
      const existing = await this.prisma.order.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
        include: orderInclude,
      });
      if (existing) return existing;
    }

    const table = await this.prisma.table.findUnique({ where: { id: tableId } });
    if (!table || !table.isActive) {
      throw new NotFoundException('Стол не найден');
    }

    const { itemsData } = await this.buildItemsData(params.items);
    const hasPrep = itemsData.some((i) => i.prepStation !== PrepStation.none);
    const initialStatus = hasPrep ? OrderStatus.sent_to_kitchen : OrderStatus.ready;
    const initialTableStatus = hasPrep ? TableStatus.sent_to_kitchen : TableStatus.ready;

    let order: Awaited<ReturnType<typeof this.findById>> | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        order = await this.prisma.$transaction(async (tx) => {
          const { itemsData } = await this.buildItemsData(params.items, tx);
          const hasPrep = itemsData.some((item) => item.prepStation !== PrepStation.none);
          const initialStatus = hasPrep ? OrderStatus.sent_to_kitchen : OrderStatus.ready;
          const initialTableStatus = hasPrep ? TableStatus.sent_to_kitchen : TableStatus.ready;
          await this.ensureOrderStations(tx, itemsData);
          const roundOrderTotal = await this.shouldRoundOrderTotal(tx);
          const totals = this.calcTotals(itemsData, roundOrderTotal);
          const businessDate = this.businessDateOf();
          const orderNumber = await this.nextOrderNumber(tx, businessDate);
          await tx.table.update({ where: { id: tableId }, data: { status: initialTableStatus } });
          const createdOrder = await tx.order.create({
            data: {
              orderNumber,
              businessDate,
              tableId,
              waiterId: null,
              waiterShiftId: null,
              source: 'qr',
              status: initialStatus,
              comment: params.comment,
              idempotencyKey: params.idempotencyKey,
              totalAmount: totals.total,
              discountAmount: totals.discount,
              roundOrderTotal,
              roundingAmount: totals.roundingAmount,
              finalAmount: totals.final,
              items: { create: itemsData },
            },
            include: orderInclude,
          });
          // Списываем сырьё по техкартам блюд заказа (блюда без техкарты пропускаются).
          const ingredientStockWarnings = [...await this.ingredientStock.applyDishSale(tx, createdOrder.id, createdOrder.items),
            ...await this.ingredientStock.syncOrderPackaging(tx, createdOrder.id)];
          await this.recordAddedItems(tx, createdOrder.id, null, createdOrder.items);
          return Object.assign(createdOrder, { ingredientStockWarnings });
        });
        break;
      } catch (err) {
        if (!this.isUniqueConstraintError(err) && !this.isTableFamilyConstraintError(err)) throw err;
        if (params.idempotencyKey) {
          const existing = await this.prisma.order.findUnique({
            where: { idempotencyKey: params.idempotencyKey },
            include: orderInclude,
          });
          if (existing) return existing;
        }
        if (this.isTableFamilyConstraintError(err)) throw new ConflictException('У этого стола уже есть активный заказ');
        if (attempt === 2) throw err;
      }
    }
    if (!order) {
      throw new BadRequestException('Не удалось создать QR-заказ');
    }

    if (hasPrep) {
      this.events.emitToKitchen(SERVER_EVENTS.KITCHEN_NEW_ORDER, {
        ...order,
        voice: {
          byStation: stationVoices(order.items, (station) => buildNewOrderText(order, station)),
        },
      });
      this.events.emitToKitchen(SERVER_EVENTS.ORDER_NEW, order);
      void this.notifyKitchenNewOrder(order);
    }
    this.events.emitBroadcast(SERVER_EVENTS.TABLE_STATUS_CHANGED, {
      id: table.id,
      number: table.number,
      status: initialTableStatus,
      hallId: table.hallId,
    });
    this.events.emitToWaiters(SERVER_EVENTS.ORDER_STATUS_CHANGED, order);
    this.events.emitToWaiters(SERVER_EVENTS.NOTIFICATION_NEW, {
      message: `QR-заказ ${order.orderNumber} · Стол ${table.number}`,
      type: 'info',
      orderId: order.id,
      orderNumber: order.orderNumber,
      at: new Date().toISOString(),
    });
    // Админы видят все заказы — сообщим о новом QR-заказе.
    this.events.emitToAdmin(SERVER_EVENTS.ORDER_NEW, order);

    await this.audit.log({
      actor: null,
      actionType: AuditAction.ORDER_CREATED,
      entityType: AuditEntity.ORDER,
      entityId: order.id,
      orderId: order.id,
      tableId: order.tableId,
      description: `QR-меню: заказ ${order.orderNumber} на столе ${table.number}, сумма ${this.money(order.finalAmount)}`,
      newValue: { orderNumber: order.orderNumber, finalAmount: Number(order.finalAmount), source: 'qr' },
      metadata: { tableNumber: table.number, itemsCount: order.items.length, source: 'qr' },
    });

    return order;
  }

  /**
   * Создаёт обычный заказ Order из внешнего приложения доставки. Вся дальнейшая
   * обработка идёт через существующий workflow кухни; отдельной сущности заказа нет.
   */
  async createFromDelivery(params: {
    externalOrderId: string;
    customerName?: string;
    customerPhone?: string;
    deliveryAddress?: string;
    comment?: string;
    items: CreateOrderItemDto[];
    /** Подключённое приложение доставки (Atlas): свой источник заказов, работает без ключа API доставки. */
    channel?: {
      label: string; source?: 'delivery' | 'pickup'; orderSourceId?: string | null; orderSourceName?: string | null;
      /** Заказ оплачивается в приложении доставки: касса его не оплачивает. */
      externalPayment?: ExternalPayment;
    };
  }) {
    const cafeId = getCafeId();
    if (!cafeId) throw new BadRequestException('Не удалось определить кафе');

    const settings = await this.settings.ensure();

    const channelSource = params.channel?.orderSourceId ?? null;
    const existing = await this.prisma.order.findFirst({
      where: { externalOrderId: params.externalOrderId },
      include: orderInclude,
    });
    if (existing) return existing;

    const table = await this.ensureDeliveryTable(settings.id, settings.deliveryTableId, cafeId);
    const deliveryItems = params.items.map((item) => ({ ...item, takeaway: true }));
    const { itemsData } = await this.buildItemsData(deliveryItems, this.prisma, channelSource);
    const hasPrep = itemsData.some((item) => item.prepStation !== PrepStation.none);
    const initialStatus = hasPrep ? OrderStatus.sent_to_kitchen : OrderStatus.ready;

    let order: Awaited<ReturnType<typeof this.findById>> | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        order = await this.prisma.$transaction(async (tx) => {
          const { itemsData } = await this.buildItemsData(deliveryItems, tx, channelSource);
          const hasPrep = itemsData.some((item) => item.prepStation !== PrepStation.none);
          const initialStatus = hasPrep ? OrderStatus.sent_to_kitchen : OrderStatus.ready;
          await this.ensureOrderStations(tx, itemsData);
          // Доставка не получает ресторанный сервисный сбор: внешний клиент
          // ориентируется на цены меню, которые возвращает integration API.
          const totals = this.calcTotals(itemsData, settings.roundOrderTotal);
          const businessDate = this.businessDateOf();
          const orderNumber = await this.nextOrderNumber(tx, businessDate);
          const createdOrder = await tx.order.create({
            data: {
              orderNumber,
              businessDate,
              tableId: table.id,
              waiterId: null,
              waiterShiftId: null,
              source: params.channel?.source ?? 'delivery',
              orderSourceId: channelSource ?? undefined,
              orderSourceNameSnapshot: channelSource ? params.channel?.orderSourceName ?? undefined : undefined,
              externalOrderId: params.externalOrderId,
              externalPayment: params.channel?.externalPayment,
              deliveryCustomerName: params.customerName,
              deliveryCustomerPhone: params.customerPhone,
              deliveryAddress: params.deliveryAddress,
              status: initialStatus,
              comment: params.comment,
              totalAmount: totals.total,
              discountAmount: totals.discount,
              roundOrderTotal: settings.roundOrderTotal,
              roundingAmount: totals.roundingAmount,
              finalAmount: totals.final,
              items: { create: itemsData },
            },
            include: orderInclude,
          });
          const ingredientStockWarnings = [...await this.ingredientStock.applyDishSale(
            tx,
            createdOrder.id,
            createdOrder.items,
          ), ...await this.ingredientStock.syncOrderPackaging(tx, createdOrder.id)];
          await this.recordAddedItems(tx, createdOrder.id, null, createdOrder.items);
          return Object.assign(createdOrder, { ingredientStockWarnings });
        });
        break;
      } catch (err) {
        if (!this.isUniqueConstraintError(err)) throw err;
        const duplicate = await this.prisma.order.findFirst({
          where: { externalOrderId: params.externalOrderId },
          include: orderInclude,
        });
        if (duplicate) return duplicate;
        if (attempt === 2) throw err;
      }
    }
    if (!order) throw new BadRequestException('Не удалось создать заказ доставки');

    if (hasPrep) {
      this.events.emitToKitchen(SERVER_EVENTS.KITCHEN_NEW_ORDER, {
        ...order,
        voice: {
          byStation: stationVoices(order.items, (station) => buildNewOrderText(order, station)),
        },
      });
      this.events.emitToKitchen(SERVER_EVENTS.ORDER_NEW, order);
      void this.notifyKitchenNewOrder(order);
    }
    this.events.emitToAdmin(SERVER_EVENTS.ORDER_NEW, order);

    await this.audit.log({
      actor: null,
      actionType: AuditAction.ORDER_CREATED,
      entityType: AuditEntity.ORDER,
      entityId: order.id,
      orderId: order.id,
      tableId: order.tableId,
      description: `${params.channel?.label ?? 'API доставки'}: создан заказ ${order.orderNumber}, сумма ${this.money(order.finalAmount)}`,
      newValue: {
        orderNumber: order.orderNumber,
        externalOrderId: params.externalOrderId,
        finalAmount: Number(order.finalAmount),
        source: order.source,
      },
      metadata: { itemsCount: order.items.length, source: order.source },
    });

    return order;
  }

  /**
   * Проверка состава заказа доставки до его создания: те же правила, что при создании
   * (блюдо в меню и не в стоп-листе, вариант, добавки, вес). Ничего не записывает.
   */
  async checkDeliveryItems(items: CreateOrderItemDto[], orderSourceId?: string | null) {
    await this.buildItemsData(items.map((item) => ({ ...item, takeaway: true })), this.prisma, orderSourceId ?? null);
  }

  /** Создаёт невидимый служебный стол один раз для совместимости старого Order.tableId. */
  private async ensureDeliveryTable(settingsId: string, configuredTableId: string | null, cafeId: string) {
    if (configuredTableId) {
      const configured = await this.prisma.table.findUnique({ where: { id: configuredTableId } });
      if (configured?.cafeId === cafeId) return configured;
    }

    // Детерминированные id делают первый параллельный запрос безопасным: оба
    // запроса выполнят upsert одной и той же служебной пары зал/стол.
    const hallId = `delivery-hall:${cafeId}`;
    const tableId = `delivery-table:${cafeId}`;
    const hall = await this.prisma.hall.upsert({
      where: { id: hallId },
      update: { isActive: false },
      create: { id: hallId, name: '__DELIVERY__', isActive: false, sortOrder: -1 },
    });
    const table = await this.prisma.table.upsert({
      where: { id: tableId },
      update: { isActive: false },
      create: { id: tableId, hallId: hall.id, number: 0, seats: 1, isActive: false, sortOrder: -1 },
    });
    await this.prisma.settings.update({
      where: { id: settingsId },
      data: { deliveryTableId: table.id },
    });
    return table;
  }

  /** Официант берёт свободный QR-заказ. Все официанты видят его до первого успешного claim. */
  async claimQrOrder(orderId: string, actor: AuditActor) {
    const before = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { table: true, waiter: { select: { name: true } } },
    });
    if (!before) throw new NotFoundException('Заказ не найден');
    if (before.source !== 'qr') {
      throw new BadRequestException('Можно взять только заказ из QR-меню');
    }
    if (([OrderStatus.paid, OrderStatus.cancelled, OrderStatus.rejected] as OrderStatus[]).includes(before.status)) {
      throw new BadRequestException('Заказ уже закрыт');
    }
    if (before.waiterId === actor.id) {
      return this.findById(orderId);
    }
    if (before.waiterId) {
      throw new ConflictException(`QR-заказ уже взял официант ${before.waiter?.name ?? ''}`.trim());
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const activeShift = await this.shifts.shiftForTerminalOrder(actor.id, tx);
      const result = await tx.order.updateMany({
        where: {
          id: orderId,
          source: 'qr',
          waiterId: null,
          status: { notIn: [OrderStatus.paid, OrderStatus.cancelled, OrderStatus.rejected] },
        },
        data: {
          waiterId: actor.id,
          payrollOpenedById: actor.id,
          waiterShiftId: activeShift?.id ?? null,
        },
      });
      if (result.count !== 1) return null;
      return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
    });

    if (!updated) {
      const latest = await this.findById(orderId);
      if (latest.waiter?.id === actor.id) return latest;
      if (latest.waiter) {
        throw new ConflictException(`QR-заказ уже взял официант ${latest.waiter.name}`);
      }
      throw new BadRequestException('QR-заказ уже недоступен');
    }

    // Взять заказ — не новость для озвучки: официант не должен слышать уже прошедшие статусы кухни.
    this.events.emitToWaiters(SERVER_EVENTS.ORDER_STATUS_CHANGED, { ...updated, voice: { suppressWaiter: true } });
    this.events.emitToAdmin(SERVER_EVENTS.ORDER_STATUS_CHANGED, updated);
    this.events.emitBroadcast(SERVER_EVENTS.TABLES_UPDATED, {
      tableId: updated.table.id,
      action: 'claim-qr-order',
    });
    this.notifyWaiter(actor.id, `Вы взяли QR-заказ ${updated.orderNumber} · Стол ${updated.table.number}`, updated, 'success');

    await this.audit.log({
      actor,
      actionType: AuditAction.ORDER_UPDATED,
      entityType: AuditEntity.ORDER,
      entityId: updated.id,
      orderId: updated.id,
      tableId: updated.tableId,
      description: `${actor.name ?? 'Официант'} взял QR-заказ ${updated.orderNumber} на столе ${updated.table.number}`,
      oldValue: { waiterId: null },
      newValue: { waiterId: actor.id, waiterName: actor.name },
      metadata: { source: 'qr', tableNumber: updated.table.number },
    });

    return updated;
  }

  /** Отмена заказа официантом/админом/владельцем с причиной (audit обязателен). */
  async cancelOrder(orderId: string, actor: AuditActor & { permissions?: EmployeePermissions }, reason?: string) {
    assertOwnerOperation(actor, 'cancelOrders');
    const cleanReason = this.cancellationReason(reason);
    let changedItemIds: string[] = [];
    const updated = await this.prisma.$transaction(async tx => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      this.assertOrderEditable(order, actor);
      const active = order.items.filter(i => ![OrderItemStatus.cancelled, OrderItemStatus.rejected].includes(i.status as any));
      changedItemIds = active.map(i => i.id);
      const policy = await this.orderPolicy(tx, actor);
      if (actor.role === Role.WAITER && actor.identityRole !== Role.OWNER) {
        for (const item of active) assertWaiterItemOperation(policy, order.status, item, 'cancel');
      }
      const historyAt = workTime();
      for (const item of active) await this.cancelLine(tx, orderId, item, actor, cleanReason, historyAt);
      await recordOrderItemChanges(tx, orderId, actor, active.map((item) => this.removedItemHistory(item)), historyAt);
      await this.recalcOrder(tx, orderId);
      await this.updateTableAfterClosingCheck(tx, order);
      return tx.order.update({ where: { id: orderId }, data: { status: OrderStatus.cancelled, requiresWaiterDecision: false, closedAt: historyAt }, include: orderInclude });
    });
    Object.assign(updated, { kitchenChange: { itemIds: changedItemIds, kind: 'cancelled', reason: cleanReason } });
    this.emitStatusChanged(updated);
    this.emitTableStatus(updated.table.id, updated.table.number, updated.table.status, updated.table.hallId);
    await this.audit.log({ actor, actionType: AuditAction.ORDER_CANCELLED, entityType: AuditEntity.ORDER, entityId: orderId, orderId, tableId: updated.tableId,
      description: `${actor.name ?? 'Сотрудник'} отменил заказ ${updated.orderNumber}: ${cleanReason}`,
      metadata: { reason: cleanReason, itemIds: updated.items.filter(i => i.status === OrderItemStatus.cancelled).map(i => i.id) } });
    return updated;
  }

  private cancellationReason(reason?: string): string {
    if (!reason?.trim()) throw new BadRequestException('Укажите причину отмены или уменьшения количества');
    return reason.trim();
  }

  private assertOrderEditable(order: Awaited<ReturnType<OrdersService['findById']>>, actor: AuditActor) {
    if (actor.role === Role.WAITER && !this.canWaiterAccessOrder(order, actor)) throw new ForbiddenException('Это не ваш заказ');
    if (order.paymentStatus === PaymentStatus.paid || order.payments.length > 0 || order.fiscalizedAt) {
      throw new ForbiddenException('Заказ оплачен. Сначала выполните отмену оплаты или возврат через администратора');
    }
    if (order.closedAt || [OrderStatus.paid, OrderStatus.cancelled, OrderStatus.rejected].includes(order.status as any)) throw new BadRequestException('Заказ уже закрыт');
  }

  private assertCompositionEditable(order: { status: OrderStatus; source: string }) {
    if (isOffsiteOrder(order.source)
      && ([OrderStatus.picked_up, OrderStatus.served, OrderStatus.waiting_payment] as OrderStatus[]).includes(order.status)) {
      throw new BadRequestException('Заказ уже передан или ожидает оплаты');
    }
  }

  private async orderPolicy(tx: Prisma.TransactionClient, actor: AuditActor & { permissions?: EmployeePermissions }) {
    const settings = await tx.settings.findFirst({ select: { waiterOrderPermissions: true } });
    return orderPermissionsFor(actor, settings?.waiterOrderPermissions);
  }

  private async cancelLine(tx: Prisma.TransactionClient, orderId: string, item: { id: string; dishId: string | null; dishVariantId: string | null; quantity: number; status: OrderItemStatus; prepStation: PrepStation }, actor: AuditActor, reason: string, createdAt: Date) {
    await this.ingredientStock.restoreDishSale(tx, orderId, [item], reason);
    await tx.orderItem.update({ where: { id: item.id }, data: { status: OrderItemStatus.cancelled, rejectReason: reason } });
    // Готовое или поданное блюдо повару отменять поздно: бегунок «ОТМЕНА» по нему не печатается.
    if (item.status === OrderItemStatus.ready || item.status === OrderItemStatus.served || offlineWork()?.told.has(item.id)) {
      await tx.kitchenTicketLine.deleteMany({ where: { orderItemId: item.id } });
    }
    // Блюдо отменено — заявки по нему (отмена, смена статуса) больше не нужны.
    await closeItemRequests(tx, { orderId, itemId: item.id });
    await tx.orderItemSetComponent.updateMany({ where: { orderItemId: item.id, status: { notIn: [OrderItemStatus.cancelled, OrderItemStatus.rejected] } }, data: { status: OrderItemStatus.cancelled } });
    await tx.kitchenEvent.create({ data: { orderId, orderItemId: item.id, prepStation: item.prepStation, type: KitchenEventType.cancel, createdById: actor.id, reason, createdAt,
      comment: JSON.stringify({ previousStatus: item.status, quantity: item.quantity, actorName: actor.name ?? null }) } });
  }

  /**
   * Отмена части порций. Живая строка сохраняет свой статус и ход готовки, отменённые порции остаются в заказе
   * отдельной строкой: по ней видны причина, возврат на склад и отмена в отчётах.
   */
  private async cancelPortion(tx: Prisma.TransactionClient, orderId: string, line: OrderForCancellation['items'][number], quantity: number, actor: AuditActor, reason: string, createdAt: Date) {
    const raw = await tx.orderItem.findUniqueOrThrow({ where: { id: line.id }, include: { setComponents: true } });
    const { id: _id, orderId: _order, createdAt: _created, updatedAt: _updated, setComponents, ...copy } = raw;
    const left = line.quantity - quantity;
    const share = (amount: Prisma.Decimal, portions: number) => new Prisma.Decimal(round2(Number(amount) * portions / line.quantity));
    const sourceLineId = line.stockSourceLineId ?? line.id;
    const cancelled = await tx.orderItem.create({ data: { ...copy, packed: false, packaging: undefined, stockAccountingSnapshot: copy.stockAccountingSnapshot ?? undefined, modifierSelections: copy.modifierSelections ?? undefined, excludedIngredientIds: copy.excludedIngredientIds ?? undefined, excludedIngredientNames: copy.excludedIngredientNames ?? undefined, orderId, quantity,
      stockSourceLineId: sourceLineId, discountAmount: share(line.discountAmount, quantity), finalPrice: share(line.finalPrice, quantity),
      status: OrderItemStatus.cancelled, rejectReason: reason,
      setComponents: { create: setComponents.map(({ id, orderItemId, createdAt, ...c }) => ({ ...c, status: OrderItemStatus.cancelled })) } } });
    await this.ingredientStock.restoreDishSale(tx, orderId, [{ ...cancelled, sourceLineId, sourceLineQuantity: line.quantity, sourceStatus: line.status }], reason);
    await tx.orderItem.update({ where: { id: line.id }, data: { quantity: left, discountAmount: share(line.discountAmount, left), finalPrice: share(line.finalPrice, left) } });
    // Касса без интернета уже напечатала повару «ОТМЕНА» на эти порции.
    if (offlineWork()?.told.has(line.id)) await shareTicketLine(tx, line.id, quantity);
    await tx.kitchenEvent.create({ data: { orderId, orderItemId: cancelled.id, prepStation: cancelled.prepStation, type: KitchenEventType.cancel, createdById: actor.id, reason, createdAt,
      comment: JSON.stringify({ originalItemId: line.id, removedQuantity: quantity, actorName: actor.name ?? null }) } });
    return cancelled;
  }

  async callAdministrator(orderId: string, actor: AuditActor) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: orderInclude });
    if (!order) throw new NotFoundException('Заказ не найден');
    if (!this.canWaiterAccessOrder(order, actor)) {
      throw new ForbiddenException('Это не ваш заказ');
    }

    const waiterName = actor.name?.trim() || order.waiter?.name || 'Официант';
    const delivery = order.source === 'delivery';
    const hallName = delivery ? 'Доставка' : order.table.hall?.name?.trim() || 'Без зала';
    const place = delivery ? hallName : `${hallName} · Стол ${order.table.number}`;
    const message = `${place}: ${delivery ? waiterName : `официант ${waiterName}`} зовёт администратора`;
    const dto = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      hallName,
      tableNumber: order.table.number,
      waiterId: actor.id,
      waiterName,
      createdAt: new Date().toISOString(),
      message,
      voice: {
        text: delivery ? `Доставка. ${waiterName} вызывает администратора.`
          : `Зал ${hallName}. Стол номер ${tableNumberVoice(order.table.number)}. Официант ${waiterName} вызывает администратора.`,
      },
    };

    this.events.emitToCafeAdmins(order.cafeId, SERVER_EVENTS.ADMINISTRATOR_CALLED, dto);
    void this.push.notifyRole(
      Role.ADMIN,
      {
        title: 'Вызов администратора',
        body: message,
        type: 'info',
        orderId: order.id,
        orderNumber: order.orderNumber,
        url: '/admin',
      },
      order.cafeId,
    );
    return dto;
  }

  /** Подпись позиции для сопоставления старого и нового состава при редактировании. */
  private editItemSig(
    dishId: string | null | undefined,
    variantId: string | null | undefined,
    weightGrams: number | null | undefined,
    comment: string | null | undefined,
    comps:
      | {
          action: string;
          originalDishId: string | null;
          finalDishId: string | null;
          originalVariantNameSnapshot: string | null;
          finalVariantNameSnapshot?: string | null;
          quantity: number;
        }[]
      | undefined,
    modifierSelections?: unknown,
    excludedIngredientIds?: unknown,
  ): string {
    const base = `${dishId ?? ''}|${variantId ?? ''}|${weightGrams ?? ''}|${(comment ?? '').trim()}|${selectionIdentity(modifierSelections, excludedIngredientIds)}`;
    if (!comps || comps.length === 0) return base;
    const sig = comps
      .map(
        (c) =>
          `${c.action}:${c.originalDishId ?? ''}:${c.finalDishId ?? ''}:${c.originalVariantNameSnapshot ?? ''}:${c.finalVariantNameSnapshot ?? ''}:${c.quantity}`,
      )
      .sort()
      .join(',');
    return `${base}|set[${sig}]`;
  }

  /**
   * Переносит статус кухни (принято/готовится/готово/подано) с неизменных старых позиций
   * на соответствующие новые. Реально новые/заменённые позиции остаются «new». Мутирует
   * статусы внутри itemsData (и блюд состава сета).
   */
  private carryItemProgress(
    oldItems: {
      dishId: string | null;
      dishVariantId: string | null;
      weightGrams: number | null;
      comment: string | null;
      status: OrderItemStatus;
      setComponents: {
        action: string;
        originalDishId: string | null;
        finalDishId: string | null;
        originalVariantNameSnapshot: string | null;
        finalVariantNameSnapshot?: string | null;
        quantity: number;
      }[];
    }[],
    itemsData: Prisma.OrderItemUncheckedCreateWithoutOrderInput[],
  ) {
    const PROGRESS: OrderItemStatus[] = [
      OrderItemStatus.accepted,
      OrderItemStatus.cooking,
      OrderItemStatus.ready,
      OrderItemStatus.served,
    ];
    // Пул статусов старых позиций по подписи (может быть несколько одинаковых).
    const pool = new Map<string, OrderItemStatus[]>();
    for (const it of oldItems) {
      const sig = this.editItemSig(it.dishId, it.dishVariantId, it.weightGrams, it.comment, it.setComponents, (it as any).modifierSelections, (it as any).excludedIngredientIds);
      const arr = pool.get(sig) ?? [];
      arr.push(it.status);
      pool.set(sig, arr);
    }
    for (const data of itemsData) {
      if (data.prepStation === PrepStation.none) continue; // «без отправки» всегда готово
      const create = (data.setComponents as { create?: any[] } | undefined)?.create;
      const sig = this.editItemSig(data.dishId, data.dishVariantId, data.weightGrams as number | null | undefined, data.comment, create as any, data.modifierSelections, data.excludedIngredientIds);
      const arr = pool.get(sig);
      if (!arr || arr.length === 0) continue;
      const carried = arr.shift()!;
      if (!PROGRESS.includes(carried)) continue;
      data.status = carried;
      // Неизменный сет: переносим статус и на блюда состава (кроме удалённых).
      if (Array.isArray(create)) {
        for (const r of create) {
          if (r.status !== OrderItemStatus.cancelled) r.status = carried;
        }
      }
    }
  }

  /**
   * Полное редактирование состава заказа официантом.
   * Разрешено в статусах: sent_to_kitchen, accepted_by_kitchen, cooking.
   * Неизменные позиции сохраняют статус кухни; заказ в работе не возвращается в «Новые».
   */
  async editOrder(orderId: string, actor: AuditActor & { permissions?: EmployeePermissions }, requestedItems: CreateOrderItemDto[], comment?: string, reason?: string) {
    if (!requestedItems.length) throw new BadRequestException('Заказ не может быть пустым — используйте отмену');
    let changedItemIds: string[] = [];
    const updated = await this.prisma.$transaction(async tx => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      this.assertOrderEditable(order, actor);
      this.assertCompositionEditable(order);
      assertFixedComposition(order);
      const items = isOffsiteOrder(order.source)
        ? requestedItems.map((item) => ({ ...item, takeaway: true }))
        : requestedItems;
      const policy = await this.orderPolicy(tx, actor);
      const active = order.items.filter(i => ![OrderItemStatus.cancelled, OrderItemStatus.rejected].includes(i.status as any));
      const prepared = await this.buildItemsData(items, tx, order.orderSourceId, true, active.map(i => i.dishId).filter((id): id is string => !!id));
      const used = new Set<string>();
      const additions: { input: CreateOrderItemDto; quantityIncrease?: true }[] = [];
      const history: OrderItemHistoryDetails[] = [];
      const historyAt = new Date();
      const changed: string[] = [];
      const signature = (i: any) => this.editItemSig(i.dishId, i.dishVariantId, i.weightGrams, '', Array.isArray(i.setComponents) ? i.setComponents : i.setComponents?.create, i.modifierSelections, i.excludedIngredientIds);
      for (let index = 0; index < items.length; index++) {
        const input = items[index]; const data = prepared.itemsData[index];
        const old = input.id ? active.find(i => i.id === input.id) : active.find(i => !used.has(i.id) && signature(i) === signature(data));
        if (input.id && (!old || used.has(old.id))) throw new BadRequestException('Позиция изменилась. Обновите заказ и повторите действие');
        if (!old) { additions.push({ input }); continue; }
        used.add(old.id);
        const sameContent = signature(old) === signature(data);
        const notesChanged = (old.comment ?? '') !== (input.comment ?? '') || old.takeaway !== (input.takeaway ?? false);
        if (sameContent && old.quantity === input.quantity && !notesChanged) continue;
        if (actor.role === Role.WAITER) assertWaiterItemOperation(policy, order.status, old, 'edit');
        if (!sameContent || input.quantity < old.quantity) {
          assertOwnerOperation(actor, 'cancelItems');
          if (actor.role === Role.WAITER) assertWaiterItemOperation(policy, order.status, old, 'cancel');
          const cleanReason = this.cancellationReason(reason);
          if (!sameContent) {
            await this.cancelLine(tx, orderId, old, actor, cleanReason, historyAt);
            history.push(this.removedItemHistory(old));
            additions.push({ input });
          } else {
            const cancelled = await this.cancelPortion(tx, orderId, old, old.quantity - input.quantity, actor, cleanReason, historyAt);
            await tx.orderItem.update({ where: { id: old.id }, data: { comment: input.comment ?? null, takeaway: input.takeaway ?? false } });
            history.push(this.reducedItemHistory(cancelled, old.quantity));
          }
        } else {
          await tx.orderItem.update({ where: { id: old.id }, data: { comment: input.comment ?? null, takeaway: input.takeaway ?? false } });
          // Extra portions are fresh tasks, never inherit an already cooking/ready portion's progress.
          if (input.quantity > old.quantity) {
            additions.push({ input: { ...input, id: undefined, quantity: input.quantity - old.quantity }, quantityIncrease: true });
            history.push({ action: 'quantity_changed', ...this.itemHistoryIdentity(old), previousQuantity: old.quantity, quantity: input.quantity });
          }
        }
        changed.push(old.id);
      }
      for (const old of active.filter(i => !used.has(i.id))) {
        assertOwnerOperation(actor, 'cancelItems');
        if (actor.role === Role.WAITER) { assertWaiterItemOperation(policy, order.status, old, 'edit'); assertWaiterItemOperation(policy, order.status, old, 'cancel'); }
        await this.cancelLine(tx, orderId, old, actor, this.cancellationReason(reason), historyAt);
        history.push(this.removedItemHistory(old));
        changed.push(old.id);
      }
      if (comment !== undefined && comment !== (order.comment ?? '')) {
        if (actor.role === Role.WAITER) for (const old of active) assertWaiterItemOperation(policy, order.status, old, 'edit');
        changed.push(...active.map(i => i.id));
      }
      if (additions.length) {
        if (actor.role === Role.WAITER) assertWaiterItemOperation(policy, OrderStatus.sent_to_kitchen, { status: OrderItemStatus.new }, 'edit');
        const built = await this.buildItemsData(additions.map(({ input }) => input), tx, order.orderSourceId);
        const created = await this.createOrderItems(tx, orderId, built.itemsData);
        await this.ingredientStock.applyDishSale(tx, orderId, created);
        changed.push(...created.map(i => i.id));
        created.forEach((item, index) => {
          if (!additions[index].quantityIncrease) history.push({ action: 'added', ...this.itemHistoryIdentity(item), quantity: item.quantity });
        });
      }
      await recordOrderItemChanges(tx, orderId, actor, history, historyAt);
      changedItemIds = [...new Set(changed)];
      await this.recalcOrder(tx, orderId);
      const status = await this.statusFromActiveItems(tx, orderId);
      const nextTableStatus = this.tableStatusForOrderStatus(status);
      if (nextTableStatus) await this.updateOrderTable(tx, order, nextTableStatus);
      if (changedItemIds.length) await tx.kitchenEvent.createMany({ data: changedItemIds.map(orderItemId => ({ orderId, orderItemId,
        type: KitchenEventType.change, createdById: actor.id, reason: reason?.trim(), createdAt: historyAt,
        comment: JSON.stringify({ actorName: actor.name ?? null, orderComment: comment }) })) });
      return tx.order.update({ where: { id: orderId }, data: { comment, status, requiresWaiterDecision: await this.pendingRejectedDecisions(tx, orderId) > 0 }, include: orderInclude });
    }, { timeout: 15000 });
    Object.assign(updated, { kitchenChange: { itemIds: changedItemIds, kind: 'edited', reason: reason?.trim() } });
    this.emitStatusChanged(updated);
    const added = updated.items.filter(i => changedItemIds.includes(i.id) && i.status === OrderItemStatus.new);
    if (added.length) void this.notifyKitchenNewOrder({ ...updated, items: added });
    const tableStatus = this.tableStatusForOrderStatus(updated.status);
    if (tableStatus) this.emitTableStatus(updated.table.id, updated.table.number, tableStatus, updated.table.hallId);
    await this.audit.log({ actor, actionType: AuditAction.ORDER_UPDATED, entityType: AuditEntity.ORDER, entityId: orderId, orderId, tableId: updated.tableId,
      description: `${actor.name ?? 'Сотрудник'} изменил заказ ${updated.orderNumber}`, metadata: { reason: reason ?? null } });
    return updated;
  }

  /** Карта «название блюда → суммарное количество» по позициям заказа. */
  private itemQtyMap(items: { dishNameSnapshot: string; dishVariantNameSnapshot?: string | null; quantity: number }[]) {
    const m = new Map<string, number>();
    for (const it of items) {
      const name = this.orderItemName(it);
      m.set(name, (m.get(name) ?? 0) + it.quantity);
    }
    return m;
  }

  private orderItemName(item: { dishNameSnapshot: string; dishVariantNameSnapshot?: string | null }) {
    return item.dishVariantNameSnapshot
      ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}`
      : item.dishNameSnapshot;
  }

  private itemHistoryIdentity(item: OrderHistoryItem) {
    return { itemId: item.id, name: this.orderItemName(item) };
  }

  private removedItemHistory(item: OrderHistoryItem): OrderItemHistoryDetails {
    return { action: 'removed', ...this.itemHistoryIdentity(item), quantity: item.quantity };
  }

  /** В заказе осталось меньше порций: `cancelled` — строка с отменёнными. */
  private reducedItemHistory(cancelled: OrderHistoryItem, previousQuantity: number): OrderItemHistoryDetails {
    return { action: 'quantity_changed', ...this.itemHistoryIdentity(cancelled), previousQuantity, quantity: previousQuantity - cancelled.quantity };
  }

  private recordAddedItems(
    tx: Prisma.TransactionClient, orderId: string, actor: Pick<AuditActor, 'id' | 'name'> | null,
    items: readonly OrderHistoryItem[],
  ) {
    return recordOrderItemChanges(tx, orderId, actor, items.map((item) => ({
      action: 'added', ...this.itemHistoryIdentity(item), quantity: item.quantity,
    })));
  }

  /**
   * Озвучиваемое название блюда для уведомления официанту:
   * использует voiceName, если задан, и добавляет размер порции прописью
   * («1 кг» → «один килограмм») — аналогично тому, как кухня озвучивает.
   */
  private waiterItemVoiceName(item: {
    dishNameSnapshot: string;
    dishVariantNameSnapshot?: string | null;
    dishVoiceSnapshot?: string | null;
    weightGrams?: number | null;
  }) {
    const voiceName = item.dishVoiceSnapshot?.trim() || item.dishNameSnapshot;
    // У старых строк могла сохраниться масса без снимка варианта. Не теряем
    // порцию в озвучке: «500 г» должно звучать как «пол килограмма».
    const portion =
      item.dishVariantNameSnapshot?.trim() ||
      (item.weightGrams ? weightSnapshot(item.weightGrams, 'weight') : null);
    return withVariantVoice(voiceName, portion);
  }

  private waiterLocationVoice(order: { source?: string; table: { number: number; hall?: { name?: string | null } | null } }) {
    if (isOffsiteOrder(order.source)) return offsiteLabel(order.source);
    const hallName = order.table.hall?.name?.trim();
    return [hallName ? `Зал ${hallName}` : null, `Стол номер ${tableNumberVoice(order.table.number)}`]
      .filter(Boolean)
      .join('. ');
  }

  private readyItemsWaiterText(
    names: string[],
    order: { source?: string; table: { number: number; hall?: { name?: string | null } | null } },
  ) {
    const uniqueNames = [...new Set(names.map((name) => name.trim()).filter(Boolean))];
    const location = this.waiterLocationVoice(order);
    if (uniqueNames.length === 1) {
      return `Блюдо ${uniqueNames[0]} готово. ${location}.`;
    }
    return `Готовы блюда: ${uniqueNames.join(', ')}. ${location}.`;
  }

  /**
   * Озвучка официанту при ПОЛНОЙ готовности заказа: номер заказа + место + «Заберите».
   * Без перечисления блюд — когда готово всё, официанту важен номер заказа, а не список.
   */
  private readyOrderWaiterText(order: {
    orderNumber: string;
    source?: string;
    table: { number: number; hall?: { name?: string | null } | null };
  }) {
    const num = orderNumberWords(String(order.orderNumber));
    if (isOffsiteOrder(order.source)) return `${offsiteLabel(order.source)}. Заказ номер ${num} готов к выдаче.`;
    const location = this.waiterLocationVoice(order);
    return `Заказ номер ${num} готово. ${location}. Заберите.`;
  }

  /** Человеко-читаемая сводка различий составов: «добавил X ×1, убрал Y ×2». */
  private describeItemDiff(before: Map<string, number>, after: Map<string, number>) {
    const added: string[] = [];
    const removed: string[] = [];
    const names = new Set([...before.keys(), ...after.keys()]);
    for (const name of names) {
      const delta = (after.get(name) ?? 0) - (before.get(name) ?? 0);
      if (delta > 0) added.push(`${name} ×${delta}`);
      else if (delta < 0) removed.push(`${name} ×${-delta}`);
    }
    const parts: string[] = [];
    if (added.length) parts.push(`добавил ${added.join(', ')}`);
    if (removed.length) parts.push(`убрал ${removed.join(', ')}`);
    return parts.join('; ');
  }

  /** Добавить блюда к существующему заказу того же стола. */
  async addItems(orderId: string, actor: AuditActor, requestedItems: CreateOrderItemDto[], idempotencyKey?: string, ownIds = false) {
    const waiterId = actor.id;
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: orderInclude });
    if (!order) throw new NotFoundException('Заказ не найден');
    if (!this.canWaiterAccessOrder(order, actor)) {
      throw new ForbiddenException('Это не ваш заказ');
    }
    if (([OrderStatus.paid, OrderStatus.cancelled] as OrderStatus[]).includes(order.status)) {
      throw new BadRequestException('Заказ уже закрыт');
    }
    assertFixedComposition(order);

    const activeShift = await this.shifts.shiftForTerminalOrder(waiterId);

    const actionType = 'add_items';
    if (idempotencyKey) {
      const existingAction = await this.prisma.orderAction.findUnique({
        where: { type_idempotencyKey: { type: actionType, idempotencyKey } },
      });
      if (existingAction) {
        if (existingAction.orderId !== orderId) {
          throw new BadRequestException('Ключ повтора уже использован для другого заказа');
        }
        return this.findById(orderId);
      }
    }

    const applied = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      if (idempotencyKey) {
        const createdAction = await tx.orderAction.createMany({
          data: { orderId, type: actionType, idempotencyKey, userId: waiterId },
          skipDuplicates: true,
        });
        if (createdAction.count === 0) {
          const existingAction = await tx.orderAction.findUnique({
            where: { type_idempotencyKey: { type: actionType, idempotencyKey } },
          });
          if (existingAction?.orderId !== orderId) {
            throw new BadRequestException('Ключ повтора уже использован для другого заказа');
          }
          return false;
        }
      }
      const latest = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      this.assertOrderEditable(latest, actor);
      this.assertCompositionEditable(latest);
      assertWaiterItemOperation(await this.orderPolicy(tx, actor), OrderStatus.sent_to_kitchen, { status: OrderItemStatus.new }, 'edit');
      const items = isOffsiteOrder(latest.source)
        ? requestedItems.map((item) => ({ ...item, takeaway: true })) : requestedItems;
      const fresh = await this.buildItemsData(items, tx, latest.orderSourceId);
      if (ownIds) nameDishes(fresh.itemsData, items);
      const hasPrepAdded = fresh.itemsData.some((item) => item.prepStation !== PrepStation.none);
      const createdItems = await this.createOrderItems(tx, orderId, fresh.itemsData);
      const ingredientStockWarnings = await this.ingredientStock.applyDishSale(tx, orderId, createdItems);
      await this.recordAddedItems(tx, orderId, actor, createdItems);
      const offline = offlineWork();
      if (offline) await tellTicketLines(tx, orderId, offline.quiet ? undefined : offline.told);
      await this.recalcOrder(tx, orderId);
      // Статус заказа всегда считаем по составу активных позиций, а не
      // принудительно откатываем в «отправлен на кухню». Иначе заказ, где часть
      // блюд уже «готовится»/«готов», после добавления новых позиций терял свой
      // прогресс. Новые блюда всё равно уезжают на станцию — отдельно по
      // hasPrepAdded (эмит/озвучка кухни ниже).
      const nextStatus = await this.statusFromActiveItems(tx, orderId);
      await tx.order.update({
        where: { id: orderId },
        data: {
          status: nextStatus,
          requiresWaiterDecision: false,
          waiterShiftId: activeShift?.id ?? null,
        },
      });
      return { applied: true, ingredientStockWarnings, hasPrepAdded, createdItemIds: createdItems.map(i => i.id) };
    });

    const updated = await this.findById(orderId);
    if (applied && typeof applied === 'object' && applied.ingredientStockWarnings.length > 0) {
      Object.assign(updated, { ingredientStockWarnings: applied.ingredientStockWarnings });
    }
    if (applied) {
      if (applied.hasPrepAdded && !offlineWork()?.quiet) {
        const addedItems = updated.items.filter(i => applied.createdItemIds.includes(i.id));
        this.events.emitToKitchen(SERVER_EVENTS.KITCHEN_NEW_ORDER, {
          ...updated,
          items: addedItems,
          voice: {
            byStation: stationVoices(addedItems, (station) => buildEditVoiceText(updated.orderNumber, order.items, updated.items, station)),
          },
        });
        void this.notifyKitchenNewOrder({ ...updated, items: addedItems });
      }
      // Кухня уже озвучила добавленные позиции через kitchen:new_order.
      // Официанту не нужно заново проговаривать историю отмен в заказе.
      this.emitStatusChanged(updated, { suppressWaiter: true });
      const addedCount = requestedItems.reduce((sum, i) => sum + i.quantity, 0);
      await this.audit.log({
        actor,
        actionType: AuditAction.ORDER_ITEM_ADDED,
        entityType: AuditEntity.ORDER,
        entityId: orderId,
        orderId,
        tableId: updated.tableId,
        description: `${actor.name ?? 'Сотрудник'} добавил ${addedCount} поз. в заказ ${updated.orderNumber} (стол ${updated.table.number})`,
        newValue: { items: requestedItems.map((i) => ({ dishId: i.dishId, variantId: i.variantId, quantity: i.quantity })) },
        metadata: { tableNumber: updated.table.number, finalAmount: Number(updated.finalAmount), orderHistoryRecorded: true },
      });
    }
    return updated;
  }

  // ---------- Действия кухни ----------

  /**
   * Станционный приём заказа в работу: переводит в «готовится» только позиции
   * своей станции (кухня/бар). Глобальный статус заказа пересчитывается по всем
   * активным позициям, поэтому заказ «готов» только когда готовы обе станции.
   * С `itemIds` в работу уходят только названные блюда: повар начинает их по одному.
   */
  /**
   * acceptOnly — «Принять»: новые блюда станции становятся принятыми, готовку каждого повар начинает отдельно.
   * Иначе блюда (все или названные) уходят в готовку, и по каждому пишется событие — от него идёт таймер блюда.
   */
  async stationAccept(orderId: string, kitchenUserId: string, station: PrepStation, stationName?: string, itemIds: string[] = [], acceptOnly = false) {
    const order = await this.getMutableOrder(orderId);
    this.ensureStationDecision(order, station);

    const only = !acceptOnly && itemIds.length > 0 ? new Set(itemIds) : null;
    const from: OrderItemStatus[] = acceptOnly ? [OrderItemStatus.new] : [OrderItemStatus.new, OrderItemStatus.accepted];
    const to = acceptOnly ? OrderItemStatus.accepted : OrderItemStatus.cooking;
    const targetIds = order.items
      .filter((it) => it.prepStation === station && from.includes(it.status) && (!only || only.has(it.id)))
      .map((it) => it.id);
    // Официант слышит «приняла ваш заказ» один раз: когда станция впервые берёт заказ.
    const alreadyStarted = order.items.some((it) => it.prepStation === station
      && ([OrderItemStatus.accepted, OrderItemStatus.cooking, OrderItemStatus.ready, OrderItemStatus.served] as OrderItemStatus[]).includes(it.status));

    let applied = false;
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockKitchenSnapshot(tx, orderId, order);
      if (targetIds.length === 0) {
        return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      }
      applied = true;
      await tx.orderItem.updateMany({
        where: { id: { in: targetIds }, orderId },
        data: { status: to },
      });
      // Состав сетов этой станции идёт вместе с сетом, чтобы кухня могла
      // отмечать каждое блюдо внутри сета по отдельности.
      await tx.orderItemSetComponent.updateMany({
        where: { status: { in: from }, orderItem: { orderId, prepStation: station, id: { in: targetIds } } },
        data: { status: to },
      });
      // Первое событие без блюда — момент принятия заказа станцией (статистика берёт самое раннее).
      if (!alreadyStarted) {
        await tx.kitchenEvent.create({
          data: { orderId, prepStation: station, type: KitchenEventType.accept, createdById: kitchenUserId },
        });
      }
      if (!acceptOnly) {
        await tx.kitchenEvent.createMany({
          data: targetIds.map((orderItemId) => ({
            cafeId: order.cafeId, orderId, orderItemId, prepStation: station, type: KitchenEventType.accept, createdById: kitchenUserId,
          })),
        });
      }
      await this.recalcSetParents(tx, orderId);
      const nextStatus = await this.statusFromActiveItems(tx, orderId);
      if (nextStatus !== order.status) {
        const nextTableStatus = this.tableStatusForOrderStatus(nextStatus);
        if (nextTableStatus) {
          await this.updateOrderTable(tx, order, nextTableStatus);
        }
      }
      return tx.order.update({
        where: { id: orderId },
        data: { status: nextStatus },
        include: orderInclude,
      });
    });

    if (applied && alreadyStarted) {
      this.emitStatusChanged(updated, { suppressWaiter: true });
    } else if (applied) {
      const acceptedText = stationName && stationName !== 'Бар' && stationName !== 'Кухня'
        ? `Станция «${stationName}» приняла ваш заказ`
        : station === PrepStation.bar ? 'Бар принял ваш заказ'
        : station === PrepStation.kitchen ? 'Кухня приняла ваш заказ' : `Станция ${stationName ?? station} приняла ваш заказ`;
      this.emitStatusChanged(updated, {
        waiterText: `${acceptedText}. Стол номер ${tableNumberVoice(updated.table.number)}.`,
      });
      if (updated.status !== order.status) {
        const tableStatus = this.tableStatusForOrderStatus(updated.status);
        if (tableStatus) {
          this.emitTableStatus(updated.table.id, updated.table.number, tableStatus, updated.table.hallId);
        }
      }
      this.notifyWaiter(
        updated.waiterId,
        `Стол №${updated.table.number}: ${acceptedText}`,
        updated,
        'success',
      );
    }
    return updated;
  }

  async kitchenReadyStation(orderId: string, userId: string, station: PrepStation) {
    const order = await this.getMutableOrder(orderId);
    return this.kitchenReadyItems(orderId, order.items.filter((item) => item.prepStation === station).map((item) => item.id), userId, station);
  }

  async kitchenRejectStation(orderId: string, userId: string, station: PrepStation, reason: string, comment?: string, stationName?: string) {
    const order = await this.getMutableOrder(orderId);
    return this.kitchenRejectItems(orderId, order.items.filter((item) => item.prepStation === station).map((item) => item.id), userId, reason, comment, station, [], [], stationName);
  }

  async kitchenReady(orderId: string, kitchenUserId: string) {
    const order = await this.getMutableOrder(orderId);
    this.ensureNoPendingWaiterDecision(order);
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockKitchenSnapshot(tx, orderId, order);
      await tx.orderItem.updateMany({
        where: { orderId, status: { in: [OrderItemStatus.cooking, OrderItemStatus.accepted, OrderItemStatus.new] } },
        data: { status: OrderItemStatus.ready },
      });
      await tx.kitchenEvent.create({
        data: { orderId, type: KitchenEventType.ready_order, createdById: kitchenUserId },
      });
      await this.updateOrderTable(tx, order, TableStatus.ready);
      return tx.order.update({
        where: { id: orderId },
        data: { status: OrderStatus.ready },
        include: orderInclude,
      });
    });

    const readyVoice = this.readyOrderWaiterText(updated);
    this.emitStatusChanged(updated, { waiterText: readyVoice });
    this.emitTableStatus(updated.table.id, updated.table.number, TableStatus.ready, updated.table.hallId);
    this.events.emitToWaiter(updated.waiterId, SERVER_EVENTS.WAITER_ORDER_READY, {
      ...updated,
      voice: { waiterText: readyVoice },
    });
    this.notifyWaiter(
      updated.waiterId,
      `Стол №${updated.table.number} — заказ готов. Заберите с кухни.`,
      updated,
      'success',
    );
    return updated;
  }

  /** Отказ по всему заказу с причиной. */
  async kitchenRejectOrder(orderId: string, kitchenUserId: string, reason: string, comment?: string) {
    const order = await this.getMutableOrder(orderId);
    this.ensureNoPendingWaiterDecision(order);
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockKitchenSnapshot(tx, orderId, order);
      const itemsToReject = order.items.filter(item =>
        ![OrderItemStatus.rejected, OrderItemStatus.cancelled].includes(item.status as any)
      );
      await this.ingredientStock.restoreDishSale(tx, orderId, itemsToReject, reason);
      await tx.orderItem.updateMany({
        where: { orderId, status: { notIn: [OrderItemStatus.rejected, OrderItemStatus.cancelled] } },
        data: { status: OrderItemStatus.rejected, rejectReason: reason, rejectionDecision: RejectionDecision.pending },
      });
      await this.ingredientStock.syncOrderPackaging(tx, orderId);
      await tx.kitchenEvent.create({
        data: { orderId, type: KitchenEventType.reject_order, reason, comment, createdById: kitchenUserId },
      });
      await this.updateTableAfterClosingCheck(tx, order);
      const o = await tx.order.update({
        where: { id: orderId },
        data: { status: OrderStatus.rejected, requiresWaiterDecision: false },
        include: orderInclude,
      });
      return o;
    });

    this.emitStatusChanged(updated);
    this.emitTableStatus(updated.table.id, updated.table.number, updated.table.status, updated.table.hallId);
    this.events.emitToWaiter(updated.waiterId, SERVER_EVENTS.WAITER_ORDER_REJECTED, updated);
    this.notifyWaiter(
      updated.waiterId,
      `Стол №${updated.table.number}. Кухня отказала в заказе. Причина: ${reason}`,
      updated,
      'error',
    );
    return updated;
  }

  /** Отказ по одному блюду. Заказ становится «частично отказан». */
  async kitchenRejectItem(
    orderId: string,
    itemId: string,
    kitchenUserId: string,
    reason: string,
    comment?: string,
  ) {
    const order = await this.getMutableOrder(orderId);
    this.ensureNoPendingWaiterDecision(order);
    const item = await this.prisma.orderItem.findFirst({ where: { id: itemId, orderId } });
    if (!item) throw new NotFoundException('Блюдо в заказе не найдено');

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockKitchenSnapshot(tx, orderId, order);
      await this.ingredientStock.restoreDishSale(tx, orderId, [item], reason);
      await tx.orderItem.update({
        where: { id: itemId },
        data: { status: OrderItemStatus.rejected, rejectReason: reason, rejectionDecision: RejectionDecision.pending },
      });
      await tx.kitchenEvent.create({
        data: {
          orderId,
          orderItemId: itemId,
          type: KitchenEventType.reject_item,
          reason,
          comment,
          createdById: kitchenUserId,
        },
      });

      // Если отказаны все блюда — заказ rejected, иначе partially_rejected.
      const remaining = await tx.orderItem.count({
        where: { orderId, status: { notIn: [OrderItemStatus.rejected, OrderItemStatus.cancelled] } },
      });
      await this.recalcOrder(tx, orderId);
      if (remaining === 0) {
        await this.updateTableAfterClosingCheck(tx, order);
      }
      const o = await tx.order.update({
        where: { id: orderId },
        data: {
          status: remaining === 0 ? OrderStatus.rejected : OrderStatus.partially_rejected,
          requiresWaiterDecision: remaining > 0 && (order.source !== 'delivery' || !!order.waiterId),
        },
        include: orderInclude,
      });
      return o;
    });

    this.emitStatusChanged(updated);
    if (updated.status === OrderStatus.rejected) {
      this.emitTableStatus(updated.table.id, updated.table.number, updated.table.status, updated.table.hallId);
    }
    this.events.emitToWaiter(updated.waiterId, SERVER_EVENTS.WAITER_ORDER_REJECTED, updated);
    const partialText =
      updated.status === OrderStatus.partially_rejected
        ? ' Уточните у клиента: продолжить заказ, заменить блюдо или отменить заказ?'
        : '';
    const itemName = this.orderItemName(item);
    this.notifyWaiter(
      updated.waiterId,
      `Стол №${updated.table.number}. Кухня отказала блюдо: ${itemName}. Причина: ${reason}.${partialText}`,
      updated,
      'error',
    );
    return updated;
  }

  /** Отметить одно блюдо готовым. Заказ становится ready если все активные готовы. */
  async kitchenReadyItem(orderId: string, itemId: string, kitchenUserId: string) {
    const order = await this.getMutableOrder(orderId);
    this.ensureNoPendingWaiterDecision(order);
    const item = await this.prisma.orderItem.findFirst({ where: { id: itemId, orderId } });
    if (!item) throw new NotFoundException('Блюдо в заказе не найдено');

    if (item.status === OrderItemStatus.ready) {
      return this.findById(orderId);
    }

    if (item.status === OrderItemStatus.rejected || item.status === OrderItemStatus.cancelled) {
      throw new BadRequestException('Нельзя приготовить отмененное или отказанное блюдо');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockKitchenSnapshot(tx, orderId, order);
      if (item.status !== OrderItemStatus.served) {
      }
      await tx.orderItem.update({
        where: { id: itemId },
        data: { status: OrderItemStatus.ready },
      });
      await tx.kitchenEvent.create({
        data: {
          orderId,
          orderItemId: itemId,
          type: KitchenEventType.ready_item,
          createdById: kitchenUserId,
        },
      });

      const nextStatus = await this.statusFromActiveItems(tx, orderId);
      if (nextStatus !== order.status) {
        const nextTableStatus = this.tableStatusForOrderStatus(nextStatus);
        if (nextTableStatus) {
          await this.updateOrderTable(tx, order, nextTableStatus);
        }
      }

      return tx.order.update({
        where: { id: orderId },
        data: { status: nextStatus },
        include: orderInclude,
      });
    });

    const fullyReadyVoice = updated.status === OrderStatus.ready ? this.readyOrderWaiterText(updated) : null;
    this.emitStatusChanged(
      updated,
      fullyReadyVoice
        ? { waiterText: fullyReadyVoice }
        : { waiterText: this.readyItemsWaiterText([this.waiterItemVoiceName(item)], updated) },
    );
    if (updated.status !== order.status) {
      const tableStatus = this.tableStatusForOrderStatus(updated.status);
      if (tableStatus) {
        this.emitTableStatus(updated.table.id, updated.table.number, tableStatus, updated.table.hallId);
      }
    }

    if (updated.status === OrderStatus.ready) {
      this.events.emitToWaiter(updated.waiterId, SERVER_EVENTS.WAITER_ORDER_READY, {
        ...updated,
        voice: { waiterText: fullyReadyVoice },
      });
      this.notifyWaiter(
        updated.waiterId,
        `Заказ ${updated.orderNumber} готов полностью`,
        updated,
        'success',
      );
    } else {
      const itemName = this.orderItemName(item);
      this.notifyWaiter(
        updated.waiterId,
        `Заказ ${updated.orderNumber}: ${itemName} готов`,
        updated,
        'success',
      );
    }

    return updated;
  }

  /**
   * Пакетно отметить несколько блюд готовыми (массовое действие кухни «Готово выбранные»).
   * Атомарно: один пересчёт статуса заказа, одно уведомление официанту.
   */
  async kitchenReadyItems(
    orderId: string,
    itemIds: string[],
    kitchenUserId: string,
    station: PrepStation = PrepStation.kitchen,
    setComponentIds: string[] = [],
    partial: { itemId: string; quantity: number }[] = [],
  ) {
    const order = await this.getMutableOrder(orderId);
    this.ensureStationDecision(order, station);

    const items = order.items.filter(
      (it) =>
        itemIds.includes(it.id) && it.prepStation === station &&
        ![OrderItemStatus.rejected, OrderItemStatus.cancelled, OrderItemStatus.ready, OrderItemStatus.served].includes(
          it.status as any,
        ),
    );
    const partialMap = new Map(partial.map((p) => [p.itemId, p.quantity]));
    const setParentIds = new Set(
      (
        await this.prisma.orderItemSetComponent.findMany({
          where: { orderItemId: { in: items.map((it) => it.id) } },
          select: { orderItemId: true },
          distinct: ['orderItemId'],
        })
      ).map((component) => component.orderItemId),
    );
    // Для частичной готовности строку заказа разделяем: исходная строка остаётся
    // в работе с остатком, а готовое количество становится отдельной ready-строкой.
    // Сеты сюда не входят — их состав отмечается готовым отдельными компонентами.
    const partialItems = items.filter((it) => {
      const quantity = partialMap.get(it.id);
      return !setParentIds.has(it.id) && quantity && quantity > 0 && quantity < it.quantity;
    });
    const partialIds = new Set(partialItems.map((it) => it.id));
    const fullItems = items.filter((it) => !partialIds.has(it.id));
    const targetIds = fullItems.map((it) => it.id);

    // Блюда внутри сетов — отдельные позиции для кухни.
    const targetComponents = await this.resolveSetComponents(orderId, setComponentIds, [
      OrderItemStatus.rejected,
      OrderItemStatus.cancelled,
      OrderItemStatus.ready,
      OrderItemStatus.served,
    ], station);

    const doneCount = targetIds.length + partialItems.length + targetComponents.length;
    if (doneCount === 0) {
      throw new BadRequestException('Нет блюд, которые можно отметить готовыми');
    }
    const readyNames = [
      ...order.items
        .filter((it) => targetIds.includes(it.id))
        .map((it) => this.waiterItemVoiceName(it)),
      ...partialItems.map(
        (it) => `${this.waiterItemVoiceName(it)} (${partialMap.get(it.id)} шт.)`,
      ),
      ...targetComponents.map((c) =>
        c.action === 'replaced' && c.finalNameSnapshot
          ? [c.finalNameSnapshot, c.finalVariantNameSnapshot].filter(Boolean).join(' ')
          : c.originalNameSnapshot,
      ),
    ];

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockKitchenSnapshot(tx, orderId, order);
      const partialReadyIds: string[] = [];
      if (targetIds.length > 0) {
        await tx.orderItem.updateMany({
          where: { id: { in: targetIds }, orderId },
          data: { status: OrderItemStatus.ready },
        });
        // Если среди выбранных есть сет целиком — синхронизируем его состав.
        await tx.orderItemSetComponent.updateMany({
          where: {
            orderItemId: { in: targetIds },
            status: { notIn: [OrderItemStatus.rejected, OrderItemStatus.cancelled] },
          },
          data: { status: OrderItemStatus.ready },
        });
      }
      for (const it of partialItems) {
        const readyQuantity = partialMap.get(it.id)!;
        const remainingQuantity = it.quantity - readyQuantity;
        const readyDiscount = round2((Number(it.discountAmount) / it.quantity) * readyQuantity);
        const readyFinal = round2((Number(it.finalPrice) / it.quantity) * readyQuantity);

        await tx.orderItem.update({
          where: { id: it.id },
          data: {
            quantity: remainingQuantity,
            // Вычитание от исходной суммы сохраняет итог заказа без округлительной погрешности.
            discountAmount: new Prisma.Decimal(round2(Number(it.discountAmount) - readyDiscount)),
            finalPrice: new Prisma.Decimal(round2(Number(it.finalPrice) - readyFinal)),
          },
        });
        const readyItem = await tx.orderItem.create({
          data: {
            orderId,
            dishId: it.dishId,
            dishVariantId: it.dishVariantId,
            dishNameSnapshot: it.dishNameSnapshot,
            dishVariantNameSnapshot: it.dishVariantNameSnapshot,
            weightGrams: it.weightGrams,
            dishVoiceSnapshot: it.dishVoiceSnapshot,
            priceSnapshot: it.priceSnapshot,
            quantity: readyQuantity,
            stockSourceLineId: it.stockSourceLineId ?? it.id,
            stockAccountingSnapshot: it.stockAccountingSnapshot ?? undefined,
            modifierSelections: it.modifierSelections ?? undefined,
            excludedIngredientIds: it.excludedIngredientIds ?? undefined,
            excludedIngredientNames: it.excludedIngredientNames ?? undefined,
            discountAmount: new Prisma.Decimal(readyDiscount),
            finalPrice: new Prisma.Decimal(readyFinal),
            status: OrderItemStatus.ready,
            prepStation: it.prepStation,
            comment: it.comment,
            takeaway: it.takeaway,
            packed: it.packed,
            guestNumber: it.guestNumber,
            replacementForItemId: it.replacementForItemId,
          },
          select: { id: true },
        });
        await shareTicketLine(tx, it.id, readyQuantity, readyItem.id);
        partialReadyIds.push(readyItem.id);
      }
      if (targetComponents.length > 0) {
        await tx.orderItemSetComponent.updateMany({
          where: { id: { in: targetComponents.map((c) => c.id) } },
          data: { status: OrderItemStatus.ready },
        });
      }
      await tx.kitchenEvent.createMany({
        data: [
          ...targetIds.map((id) => ({ orderId, orderItemId: id })),
          ...partialReadyIds.map((id) => ({ orderId, orderItemId: id })),
          ...targetComponents.map((c) => ({ orderId, orderItemId: c.orderItemId })),
        ].map((e) => ({ ...e, prepStation: station, type: KitchenEventType.ready_item, createdById: kitchenUserId })),
      });

      // Статус сета выводим из его состава (готов только когда готовы все блюда).
      await this.recalcSetParents(tx, orderId);
      const nextStatus = await this.statusFromActiveItems(tx, orderId);
      if (nextStatus !== order.status) {
        const nextTableStatus = this.tableStatusForOrderStatus(nextStatus);
        if (nextTableStatus) {
          await this.updateOrderTable(tx, order, nextTableStatus);
        }
      }

      return tx.order.update({
        where: { id: orderId },
        data: { status: nextStatus },
        include: orderInclude,
      });
    });

    const batchReadyVoice = updated.status === OrderStatus.ready ? this.readyOrderWaiterText(updated) : null;
    this.emitStatusChanged(
      updated,
      batchReadyVoice
        ? { waiterText: batchReadyVoice }
        : { waiterText: this.readyItemsWaiterText(readyNames, updated) },
    );
    if (updated.status !== order.status) {
      const tableStatus = this.tableStatusForOrderStatus(updated.status);
      if (tableStatus) {
        this.emitTableStatus(updated.table.id, updated.table.number, tableStatus, updated.table.hallId);
      }
    }

    if (updated.status === OrderStatus.ready) {
      this.events.emitToWaiter(updated.waiterId, SERVER_EVENTS.WAITER_ORDER_READY, {
        ...updated,
        voice: { waiterText: batchReadyVoice },
      });
      this.notifyWaiter(updated.waiterId, `Заказ ${updated.orderNumber} готов полностью`, updated, 'success');
    } else {
      this.notifyWaiter(
        updated.waiterId,
        `Заказ ${updated.orderNumber}: готово позиций — ${doneCount}`,
        updated,
        'success',
      );
    }

    return updated;
  }

  /**
   * Возвращает блюда состава сетов заказа по их id, отсекая позиции в финальных
   * статусах (нельзя повторно отметить готовыми/отказанными).
   */
  private async resolveSetComponents(
    orderId: string,
    componentIds: string[],
    excludeStatuses: OrderItemStatus[],
    station: PrepStation,
  ) {
    if (!componentIds?.length) return [];
    return this.prisma.orderItemSetComponent.findMany({
      where: {
        id: { in: componentIds },
        status: { notIn: excludeStatuses },
        orderItem: { orderId, prepStation: station },
      },
      select: {
        id: true,
        orderItemId: true,
        action: true,
        originalNameSnapshot: true,
        finalNameSnapshot: true,
        finalVariantNameSnapshot: true,
        status: true,
      },
    });
  }

  /**
   * Пакетный отказ по нескольким блюдам (массовое действие кухни «Отказать выбранные»).
   * Атомарно: один пересчёт сумм, одно уведомление официанту.
   */
  async kitchenRejectItems(
    orderId: string,
    itemIds: string[],
    kitchenUserId: string,
    reason: string,
    comment?: string,
    station: PrepStation = PrepStation.kitchen,
    setComponentIds: string[] = [],
    partial: { itemId: string; quantity: number }[] = [],
    stationName?: string,
  ) {
    const order = await this.getMutableOrder(orderId);
    this.ensureStationDecision(order, station);

    const items = order.items.filter(
      (it) =>
        itemIds.includes(it.id) && it.prepStation === station &&
        ![OrderItemStatus.rejected, OrderItemStatus.cancelled].includes(it.status as any),
    );
    // Блюда внутри сетов — отдельные позиции для кухни.
    const components = await this.resolveSetComponents(orderId, setComponentIds, [
      OrderItemStatus.rejected,
      OrderItemStatus.cancelled,
    ], station);
    if (items.length === 0 && components.length === 0) {
      throw new BadRequestException('Нет блюд, которые можно отказать');
    }

    // Частичный отказ по количеству — только для обычных позиций (не сетов).
    // Отказываем меньше, чем заказано → остаток остаётся активным, отказанная часть
    // выделяется в отдельную позицию (она проходит обычный путь решения официанта).
    const partialMap = new Map(partial.map((p) => [p.itemId, p.quantity]));
    const fullItems = items.filter((it) => {
      const q = partialMap.get(it.id);
      return !(q && q > 0 && q < it.quantity);
    });
    const partialItems = items.filter((it) => {
      const q = partialMap.get(it.id);
      return q && q > 0 && q < it.quantity;
    });
    const fullIds = fullItems.map((it) => it.id);
    // Остатки для возврата на склад: полные позиции целиком + отказанная часть частичных.
    const inventoryToRestore = [
      ...fullItems,
      ...partialItems.map((it) => ({
        dishId: it.dishId,
        dishVariantId: it.dishVariantId,
        quantity: partialMap.get(it.id)!,
      })),
    ];

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockKitchenSnapshot(tx, orderId, order);
      await this.ingredientStock.restoreDishSale(tx, orderId, fullItems, reason);
      if (fullIds.length > 0) {
        await tx.orderItem.updateMany({
          where: { id: { in: fullIds }, orderId },
          data: { status: OrderItemStatus.rejected, rejectReason: reason, rejectionDecision: RejectionDecision.pending },
        });
        // Сет целиком — отказываем и его состав.
        await tx.orderItemSetComponent.updateMany({
          where: {
            orderItemId: { in: fullIds },
            status: { notIn: [OrderItemStatus.rejected, OrderItemStatus.cancelled] },
          },
          data: { status: OrderItemStatus.rejected, rejectReason: reason },
        });
      }
      // Частичный отказ: уменьшаем количество исходной позиции и заводим
      // отдельную отказанную позицию на отказанное количество.
      const partialRejectedIds: string[] = [];
      const quantityChanges: OrderItemHistoryDetails[] = [];
      const historyAt = new Date();
      for (const it of partialItems) {
        const rejectQty = partialMap.get(it.id)!;
        const keepQty = it.quantity - rejectQty;
        const unitDiscount = Number(it.discountAmount) / it.quantity;
        const unitFinal = Number(it.finalPrice) / it.quantity;
        await tx.orderItem.update({
          where: { id: it.id },
          data: {
            quantity: keepQty,
            discountAmount: new Prisma.Decimal(round2(unitDiscount * keepQty)),
            finalPrice: new Prisma.Decimal(round2(unitFinal * keepQty)),
          },
        });
        const rejected = await tx.orderItem.create({
          data: {
            orderId,
            dishId: it.dishId,
            dishVariantId: it.dishVariantId,
            dishNameSnapshot: it.dishNameSnapshot,
            dishVariantNameSnapshot: it.dishVariantNameSnapshot,
            dishVoiceSnapshot: it.dishVoiceSnapshot,
            priceSnapshot: it.priceSnapshot,
            quantity: rejectQty,
            stockSourceLineId: it.stockSourceLineId ?? it.id,
            stockAccountingSnapshot: it.stockAccountingSnapshot ?? undefined,
            modifierSelections: it.modifierSelections ?? undefined,
            excludedIngredientIds: it.excludedIngredientIds ?? undefined,
            excludedIngredientNames: it.excludedIngredientNames ?? undefined,
            discountAmount: new Prisma.Decimal(round2(unitDiscount * rejectQty)),
            finalPrice: new Prisma.Decimal(round2(unitFinal * rejectQty)),
            status: OrderItemStatus.rejected,
            prepStation: it.prepStation,
            comment: it.comment,
            takeaway: it.takeaway,
            guestNumber: it.guestNumber,
            rejectReason: reason,
            rejectionDecision: RejectionDecision.pending,
          },
        });
        await this.ingredientStock.restoreDishSale(tx, orderId, [{ ...rejected, sourceLineId: it.stockSourceLineId ?? it.id, sourceLineQuantity: it.quantity, sourceStatus: it.status }], reason);
        await shareTicketLine(tx, it.id, rejectQty);
        partialRejectedIds.push(rejected.id);
        quantityChanges.push({ action: 'quantity_changed', ...this.itemHistoryIdentity(rejected), previousQuantity: it.quantity, quantity: keepQty });
      }
      await recordOrderItemChanges(tx, orderId, { id: kitchenUserId }, quantityChanges, historyAt);
      if (components.length > 0) {
        for (const component of components) {
          const parent = order.items.find((item) => item.id === component.orderItemId);
          if (parent) await this.ingredientStock.restoreDishSale(tx, orderId, [{
            id: component.id, sourceLineId: parent.id, componentId: component.id, quantity: parent.quantity,
            sourceStatus: component.status, prepStation: parent.prepStation,
          }], reason);
        }
        await tx.orderItemSetComponent.updateMany({
          where: { id: { in: components.map((c) => c.id) } },
          data: { status: OrderItemStatus.rejected, rejectReason: reason },
        });
      }
      await tx.kitchenEvent.createMany({
        data: [
          ...fullIds.map((id) => ({ orderId, orderItemId: id })),
          ...partialRejectedIds.map((id) => ({ orderId, orderItemId: id })),
          ...components.map((c) => ({ orderId, orderItemId: c.orderItemId })),
        ].map((e) => ({ ...e, prepStation: station, type: KitchenEventType.reject_item, reason, comment, createdById: kitchenUserId, createdAt: historyAt })),
      });

      // Статус сета выводим из состава; сет, отказанный целиком, возвращает остатки.
      const setsRejected = await this.recalcSetParents(tx, orderId);
      if (setsRejected.length > 0) {
        await tx.orderItem.updateMany({
          where: { id: { in: setsRejected.map((it) => it.id) } },
          data: { rejectionDecision: RejectionDecision.pending },
        });
      }
      await this.ingredientStock.restoreDishSale(tx, orderId, setsRejected, reason);

      // Если отказаны все блюда — заказ rejected, иначе partially_rejected.
      const remaining = await tx.orderItem.count({
        where: { orderId, status: { notIn: [OrderItemStatus.rejected, OrderItemStatus.cancelled] } },
      });
      await this.recalcOrder(tx, orderId);
      if (remaining === 0) {
        await this.updateTableAfterClosingCheck(tx, order);
      }
      return tx.order.update({
        where: { id: orderId },
        data: {
          status: remaining === 0 ? OrderStatus.rejected : OrderStatus.partially_rejected,
          requiresWaiterDecision: remaining > 0 && (order.source !== 'delivery' || !!order.waiterId),
        },
        include: orderInclude,
      });
    });

    this.emitStatusChanged(updated);
    if (updated.status === OrderStatus.rejected) {
      this.emitTableStatus(updated.table.id, updated.table.number, updated.table.status, updated.table.hallId);
    }
    this.events.emitToWaiter(updated.waiterId, SERVER_EVENTS.WAITER_ORDER_REJECTED, updated);
    const componentNames = components.map((c) =>
      c.action === 'replaced' && c.finalNameSnapshot
        ? [c.finalNameSnapshot, c.finalVariantNameSnapshot].filter(Boolean).join(' ')
        : c.originalNameSnapshot,
    );
    const names = [
      ...fullItems.map((it) => this.orderItemName(it)),
      ...partialItems.map((it) => `${this.orderItemName(it)} (${partialMap.get(it.id)} шт.)`),
      ...componentNames,
    ].join(', ');
    const stationLabel = stationName ?? (station === PrepStation.bar ? 'Бар' : 'Кухня');
    const partialText =
      updated.status === OrderStatus.partially_rejected
        ? ' Уточните у клиента: продолжить заказ, заменить блюдо или отменить заказ?'
        : '';
    this.notifyWaiter(
      updated.waiterId,
      `Стол №${updated.table.number}. Отказ, станция «${stationLabel}»: ${names}. Причина: ${reason}.${partialText}`,
      updated,
      'error',
    );
    return updated;
  }

  // ---------- Действия официанта после готовности ----------

  async resolvePartialRejection(orderId: string, waiter: OrderActor) {
    const order = await this.assertOwnedOrder(orderId, waiter);
    if (order.status !== OrderStatus.partially_rejected || !order.requiresWaiterDecision) {
      throw new BadRequestException('По этому заказу нет ожидающего решения по частичному отказу');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const latest = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      this.assertOrderEditable(latest, terminalActor(waiter));
      if (!latest.requiresWaiterDecision) throw new ConflictException('Решение по отказу уже принято. Обновите заказ');

      await tx.orderItem.updateMany({
        where: {
          orderId,
          status: OrderItemStatus.rejected,
          OR: [{ rejectionDecision: null }, { rejectionDecision: RejectionDecision.pending }],
        },
        data: { rejectionDecision: RejectionDecision.removed },
      });
      const nextStatus = await this.statusFromActiveItems(tx, orderId);
      const nextTableStatus = this.tableStatusForOrderStatus(nextStatus);
      if (nextTableStatus) {
        await this.updateOrderTable(tx, order, nextTableStatus);
      }
      return tx.order.update({
        where: { id: orderId },
        data: { status: nextStatus, requiresWaiterDecision: false },
        include: orderInclude,
      });
    });

    // Решение по уже озвученному частичному отказу — это техническое
    // обновление, а не новый отказ для официанта.
    this.emitStatusChanged(updated, { suppressWaiter: true });
    const tableStatus = this.tableStatusForOrderStatus(updated.status);
    if (tableStatus) {
      this.emitTableStatus(updated.table.id, updated.table.number, tableStatus, updated.table.hallId);
    }
    return updated;
  }

  async removeRejectedItem(orderId: string, itemId: string, waiter: OrderActor) {
    const order = await this.assertOwnedOrder(orderId, waiter);
    if (order.status !== OrderStatus.partially_rejected || !order.requiresWaiterDecision) {
      throw new BadRequestException('По этому заказу нет ожидающего решения по частичному отказу');
    }
    const item = await this.prisma.orderItem.findFirst({
      where: { id: itemId, orderId, status: OrderItemStatus.rejected },
    });
    if (!item) throw new NotFoundException('Отказанное блюдо не найдено');

    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const latest = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      this.assertOrderEditable(latest, terminalActor(waiter));
      if (!latest.requiresWaiterDecision) throw new ConflictException('Решение по отказу уже принято. Обновите заказ');
      const currentItem = latest.items.find(i => i.id === itemId);
      if (!currentItem || currentItem.status !== OrderItemStatus.rejected || currentItem.rejectionDecision === RejectionDecision.replaced || currentItem.rejectionDecision === RejectionDecision.removed) throw new ConflictException('Позиция уже обработана. Обновите заказ');

      await tx.orderItem.update({
        where: { id: itemId },
        data: { rejectionDecision: RejectionDecision.removed },
      });
      await this.recalcOrder(tx, orderId);
      const pending = await this.pendingRejectedDecisions(tx, orderId);
      const nextStatus = pending > 0 ? OrderStatus.partially_rejected : await this.statusFromActiveItems(tx, orderId);
      const nextTableStatus = this.tableStatusForOrderStatus(nextStatus);
      if (nextTableStatus) {
        await this.updateOrderTable(tx, order, nextTableStatus);
      }
      return tx.order.update({
        where: { id: orderId },
        data: { status: nextStatus, requiresWaiterDecision: pending > 0 },
        include: orderInclude,
      });
    });

    // Не повторяем голос старого отказа, когда официант убирает другую позицию.
    this.emitStatusChanged(updated, { suppressWaiter: true });
    const tableStatus = this.tableStatusForOrderStatus(updated.status);
    if (tableStatus) {
      this.emitTableStatus(updated.table.id, updated.table.number, tableStatus, updated.table.hallId);
    }
    return updated;
  }

  async replaceRejectedItem(orderId: string, itemId: string, waiter: OrderActor, requestedItem: CreateOrderItemDto) {
    const waiterId = orderActorId(waiter);
    const order = await this.assertOwnedOrder(orderId, waiter);
    assertFixedComposition(order);
    if (order.status !== OrderStatus.partially_rejected || !order.requiresWaiterDecision) {
      throw new BadRequestException('По этому заказу нет ожидающего решения по частичному отказу');
    }
    const item = await this.prisma.orderItem.findFirst({
      where: { id: itemId, orderId, status: OrderItemStatus.rejected },
    });
    if (!item) throw new NotFoundException('Отказанное блюдо не найдено');

    const activeShift = await this.shifts.shiftForTerminalOrder(waiterId);
    const oldName = this.orderItemName(item);
    const replacement = isOffsiteOrder(order.source) ? { ...requestedItem, takeaway: true } : requestedItem;
    const { itemsData } = await this.buildItemsData([replacement], this.prisma, order.orderSourceId);
    const replacementData = itemsData[0];
    replacementData.comment = [replacementData.comment, `Замена вместо ${oldName}`].filter(Boolean).join(' · ');
    replacementData.replacementForItemId = itemId;
    const replacementName = this.orderItemName({
      dishNameSnapshot: String(replacementData.dishNameSnapshot),
      dishVariantNameSnapshot: replacementData.dishVariantNameSnapshot ? String(replacementData.dishVariantNameSnapshot) : null,
    });
    const hasPrepAdded = itemsData.some((i) => i.prepStation !== PrepStation.none);

    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const latest = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      this.assertOrderEditable(latest, terminalActor(waiter));
      if (!latest.requiresWaiterDecision) throw new ConflictException('Решение по отказу уже принято. Обновите заказ');
      const currentItem = latest.items.find(i => i.id === itemId);
      if (!currentItem || currentItem.status !== OrderItemStatus.rejected || currentItem.rejectionDecision === RejectionDecision.replaced || currentItem.rejectionDecision === RejectionDecision.removed) throw new ConflictException('Позиция уже обработана. Обновите заказ');
      assertWaiterItemOperation(await this.orderPolicy(tx, terminalActor(waiter)), OrderStatus.sent_to_kitchen, { status: OrderItemStatus.new }, 'edit');

      await tx.orderItem.update({
        where: { id: itemId },
        data: { rejectionDecision: RejectionDecision.replaced },
      });
      const fresh = await this.buildItemsData([replacement], tx, latest.orderSourceId);
      fresh.itemsData[0].comment = [fresh.itemsData[0].comment, `Замена вместо ${oldName}`].filter(Boolean).join(' · ');
      fresh.itemsData[0].replacementForItemId = itemId;
      const createdItems = await this.createOrderItems(tx, orderId, fresh.itemsData);
      const ingredientStockWarnings = await this.ingredientStock.applyDishSale(tx, orderId, createdItems);
      await this.recordAddedItems(tx, orderId, { id: waiterId }, createdItems);
      await this.recalcOrder(tx, orderId);
      const pending = await this.pendingRejectedDecisions(tx, orderId);
      const nextStatus = pending > 0 ? OrderStatus.partially_rejected : await this.statusFromActiveItems(tx, orderId);
      const nextTableStatus = this.tableStatusForOrderStatus(nextStatus);
      if (nextTableStatus) {
        await this.updateOrderTable(tx, order, nextTableStatus);
      }
      const updatedOrder = await tx.order.update({
        where: { id: orderId },
        data: { status: nextStatus, requiresWaiterDecision: pending > 0, waiterShiftId: activeShift?.id ?? null },
        include: orderInclude,
      });
      return Object.assign(updatedOrder, { ingredientStockWarnings });
    });

    if (hasPrepAdded) {
      const replacementStation = replacementData.prepStation as PrepStation;
      const replacementItems = updated.items.filter(i => i.replacementForItemId === itemId);
      this.events.emitToKitchen(SERVER_EVENTS.KITCHEN_NEW_ORDER, {
        ...updated,
        items: replacementItems,
        voice: {
          byStation: { [replacementStation]: buildReplacementText(updated.orderNumber, oldName, replacementName) },
        },
      });
      void this.notifyKitchenNewOrder({ ...updated, items: replacementItems });
    }
    // Новую замену озвучивает только её станция через kitchen:new_order.
    this.emitStatusChanged(updated, { suppressWaiter: true });
    const tableStatus = this.tableStatusForOrderStatus(updated.status);
    if (tableStatus) {
      this.emitTableStatus(updated.table.id, updated.table.number, tableStatus, updated.table.hallId);
    }
    return updated;
  }

  /** Отмена блюда: всей строки или, если указано `part.quantity`, только части порций. */
  async cancelReadyItem(orderId: string, itemId: string, actor: AuditActor & { permissions?: EmployeePermissions }, reason: string, part?: CancelledPart) {
    assertOwnerOperation(actor, 'cancelItems');
    const cleanReason = this.cancellationReason(reason);
    const { updated, request, line } = await this.prisma.$transaction(async tx => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      this.assertOrderEditable(order, actor);
      assertFixedComposition(order);
      const item = this.cancellableItem(order, itemId);
      const quantity = this.cancelledQuantity(item, part);
      if (actor.role === Role.WAITER && actor.identityRole !== Role.OWNER) {
        assertWaiterItemOperation(await this.orderPolicy(tx, actor), order.status, item, 'cancel');
      }
      // Заявка на эти же порции исполнена; о большем числе порций — ещё ждёт решения.
      const pending = await tx.orderItemCancellationRequest.findFirst({ where: { orderId, itemId, kind: 'cancel', status: 'pending', quantity: { lte: quantity } } });
      const { updated, line } = await this.applyItemCancellation(tx, order, item, actor, cleanReason, quantity);
      const request = pending && await this.recordCancellationDecision(tx, pending.id, actor, 'approved');
      return { updated, request, line };
    });
    if (request) this.emitItemCancellationRequest(request, updated.orderNumber);
    return this.publishItemCancellation(updated, line, actor, cleanReason);
  }

  /**
   * Радиальное меню позиции: «С собой / В заведении» и «Упаковать».
   * Запрет на отмену блюд (cancelItems, политика официанта) сюда намеренно не применяется:
   * эти действия не меняют состав и сумму заказа. Упаковки списываются со склада через syncOrderPackaging.
   */
  async updateItemService(orderId: string, itemId: string, actor: AuditActor, dto: {
    takeaway?: boolean; packed?: boolean; packaging?: { ingredientId: string; quantity: number }[];
  }) {
    return this.updateItemsService(orderId, actor, { ...dto, itemIds: [itemId] });
  }

  /**
   * «Поменять статус» и «Упаковать» для одного или нескольких блюд (радиальное меню и панель «Изменить»).
   * Запрет на отмену блюд сюда не применяется: состав и сумма блюд не меняются. Упаковки — через syncOrderPackaging.
   * Несколько блюд в одну упаковку: выбранные упаковки записываются на первое блюдо, остальные лишь отмечены упакованными.
   * После оплаты (последний закрытый заказ, в день оплаты) — только упаковка и без подтверждения: меняется лишь склад.
   */
  async updateItemsService(orderId: string, actor: AuditActor, dto: {
    itemIds: string[]; takeaway?: boolean; packed?: boolean; packaging?: { ingredientId: string; quantity: number }[];
  }) {
    if (dto.takeaway === undefined && dto.packed === undefined) throw new BadRequestException('Нечего изменять');
    if (dto.packaging?.length && dto.packed !== true) throw new BadRequestException('Упаковки выбираются вместе с «Упаковать»');
    const itemIds = [...new Set(dto.itemIds)];
    if (!itemIds.length) throw new BadRequestException('Выберите блюда');
    const { updated, changes, warnings } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      if (order.status === OrderStatus.paid) {
        if (dto.takeaway !== undefined) throw new BadRequestException('Заказ уже оплачен: смену статуса отправьте заявкой администратору');
        await this.assertClosedOrderService(tx, order, actor);
      } else this.assertOrderEditable(order, actor);
      const items = itemIds.map((id) => this.cancellableItem(order, id));
      if (dto.takeaway === false && isOffsiteOrder(order.source)) {
        throw new BadRequestException('В заказе навынос все блюда с собой');
      }
      const label = (item: typeof items[number]) => [item.dishNameSnapshot, item.dishVariantNameSnapshot].filter(Boolean).join(' · ');
      const changes: string[] = [];
      if (dto.takeaway !== undefined) {
        for (const item of items) {
          if (dto.takeaway === item.takeaway) continue;
          await tx.orderItem.update({ where: { id: item.id }, data: { takeaway: dto.takeaway } });
          changes.push(`${label(item)}: ${dto.takeaway ? 'с собой' : 'в заведении'}`);
        }
      }
      if (dto.packed === true) {
        const already = items.filter((item) => item.packed);
        if (already.length) throw new BadRequestException(`Уже упаковано: ${already.map(label).join(', ')}`);
        const options = new Map((await this.ingredientStock.packagingOptions(tx)).map((option) => [option.id, option]));
        const choices = new Map<string, number>();
        for (const choice of dto.packaging ?? []) {
          if (!options.has(choice.ingredientId)) throw new BadRequestException('Упаковка не найдена или отключена');
          choices.set(choice.ingredientId, (choices.get(choice.ingredientId) ?? 0) + choice.quantity);
        }
        // Не больше 10 упаковок на одно блюдо (упакованные вместе — на каждое).
        const total = [...choices.values()].reduce((sum, quantity) => sum + quantity, 0);
        if (total > 10 * items.length) throw new BadRequestException(`Не больше ${10 * items.length} упаковок на ${items.length > 1 ? 'эти блюда' : 'блюдо'}`);
        const packaging = [...choices].map(([ingredientId, quantity]) => ({ ingredientId,
          amount: new Prisma.Decimal(toBase(quantity, normalizeUnit(options.get(ingredientId)!.displayUnit))).toDecimalPlaces(3).toString() }));
        const choiceLabel = packaging.map(({ ingredientId }) => `${options.get(ingredientId)!.name} × ${choices.get(ingredientId)}`).join(', ');
        for (const [index, item] of items.entries()) {
          await tx.orderItem.update({ where: { id: item.id }, data: {
            packed: true, packaging: index === 0 && packaging.length ? packaging : Prisma.DbNull } });
        }
        changes.push(`${items.map(label).join(', ')}: упаковано${choiceLabel ? ' (' + choiceLabel + ')' : ''}`);
      } else if (dto.packed === false) {
        for (const item of items) {
          if (!item.packed) continue;
          await tx.orderItem.update({ where: { id: item.id }, data: { packed: false, packaging: Prisma.DbNull } });
          changes.push(`${label(item)}: упаковка снята`);
        }
      }
      if (!changes.length) return { updated: order, changes, warnings: [] };
      const warnings = await this.ingredientStock.syncOrderPackaging(tx, orderId);
      const updated = await tx.order.update({ where: { id: orderId }, data: { updatedAt: new Date() }, include: orderInclude });
      return { updated, changes, warnings };
    });
    if (!changes.length) return updated;
    this.emitStatusChanged(updated);
    await this.audit.log({ actor, actionType: AuditAction.ORDER_UPDATED, entityType: AuditEntity.ORDER, entityId: updated.id, orderId: updated.id, tableId: updated.tableId,
      description: `${actor.name ?? 'Сотрудник'} изменил блюда в заказе ${updated.orderNumber}: ${changes.join('; ')}`,
      metadata: { ...dto, itemIds } as unknown as Prisma.InputJsonValue });
    return Object.assign(updated, { ingredientStockWarnings: warnings });
  }

  /** Самый последний оплаченный заказ официанта — если он закрыт сегодня. */
  private async lastClosedOrderId(db: Prisma.TransactionClient | PrismaService, waiterId: string) {
    const row = await db.order.findFirst({
      where: { waiterId, status: OrderStatus.paid },
      orderBy: [{ closedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      select: { id: true, closedAt: true, createdAt: true },
    });
    return row && isWaiterRefundDay(row) ? row.id : null;
  }

  /** Последний закрытый заказ официанта для раздела «Заказы»: упаковать, заявка на статус или возврат. */
  async lastClosedForWaiter(waiterId: string) {
    const id = await this.lastClosedOrderId(this.prisma, waiterId);
    return id ? this.prisma.order.findUnique({ where: { id }, include: orderInclude }) : null;
  }

  /** После оплаты: только в день оплаты; официант — только свой самый последний закрытый заказ. */
  private async assertClosedOrderService(tx: Prisma.TransactionClient, order: { id: string; waiterId: string | null; closedAt: Date | null; createdAt: Date }, actor: AuditActor) {
    if (!isWaiterRefundDay(order)) throw new BadRequestException('Закрытый заказ можно изменить только в день оплаты');
    if (actor.role === Role.WAITER && (order.waiterId !== actor.id || await this.lastClosedOrderId(tx, actor.id) !== order.id)) {
      throw new BadRequestException('После оплаты можно изменить только последний закрытый заказ');
    }
  }

  /** Варианты для «Упаковать»: упаковки кафе и предзаполнение (выбор официанта или техкарта блюда). */
  async itemPackaging(orderId: string, itemId: string, actor: AuditActor) {
    return this.itemsPackaging(orderId, [itemId], actor);
  }

  /** То же для нескольких блюд в одну упаковку: предзаполнение — сумма по выбранным блюдам. */
  async itemsPackaging(orderId: string, itemIds: string[], actor: AuditActor) {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
    if (actor.role === Role.WAITER && !this.canWaiterAccessOrder(order, actor)) throw new ForbiddenException('Это не ваш заказ');
    const items = [...new Set(itemIds)].map((id) => order.items.find((line) => line.id === id));
    if (!items.length || items.some((item) => !item)) throw new NotFoundException('Блюдо не найдено');
    const all = await this.ingredientStock.packagingOptions(this.prisma);
    const byId = new Map(all.map((option) => [option.id, option]));
    const relevant = new Set<string>();
    const totals = new Map<string, Prisma.Decimal>();
    for (const item of items) {
      const recipe = await this.ingredientStock.recipePackaging(this.prisma, item!);
      const chosen = item!.packed
        ? packagingSelection(item!.packaging).map((row) => ({ ingredientId: row.ingredientId, amount: new Prisma.Decimal(row.amount) }))
        : recipe;
      for (const { ingredientId } of recipe) relevant.add(ingredientId);
      for (const { ingredientId, amount } of chosen) {
        relevant.add(ingredientId);
        totals.set(ingredientId, (totals.get(ingredientId) ?? new Prisma.Decimal(0)).add(amount));
      }
    }
    // Официанту — упаковки для остатков, плюс упаковки из техкарт этих блюд и уже выбранные.
    const options = all.filter((option) => option.leftoverPacking || relevant.has(option.id));
    return {
      options: options.map((option) => ({ id: option.id, name: option.name, unit: unitLabel(normalizeUnit(option.displayUnit)) })),
      selected: [...totals].filter(([ingredientId]) => byId.has(ingredientId)).map(([ingredientId, amount]) => ({ ingredientId,
        quantity: Math.ceil(fromBase(Number(amount), normalizeUnit(byId.get(ingredientId)!.displayUnit)) - 1e-9) })),
    };
  }

  /** После оплаты «с собой / в заведении» — заявкой администратору; меняет только списание упаковки. */
  async requestItemStatus(orderId: string, itemIds: string[], actor: AuthUser, takeaway: boolean) {
    const { order, created } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId, cafeId: actor.cafeId }, include: orderInclude });
      if (order.status !== OrderStatus.paid) throw new BadRequestException('Заказ ещё не оплачен: статус меняется сразу');
      if (!takeaway && isOffsiteOrder(order.source)) throw new BadRequestException('В заказе навынос все блюда с собой');
      await this.assertClosedOrderService(tx, order, actor);
      const created: OrderItemCancellationRequest[] = [];
      for (const itemId of new Set(itemIds)) {
        const item = this.cancellableItem(order, itemId);
        if (item.takeaway === takeaway) continue;
        if (await tx.orderItemCancellationRequest.findFirst({ where: { orderId, itemId, status: 'pending' } })) continue;
        created.push(await tx.orderItemCancellationRequest.create({ data: {
          cafeId: order.cafeId, orderId, itemId, quantity: item.quantity, kind: 'status', takeaway,
          itemName: [item.dishNameSnapshot, item.dishVariantNameSnapshot].filter(Boolean).join(' · '),
          reason: takeaway ? 'Смена статуса: с собой' : 'Смена статуса: в заведении',
          requestedById: actor.id, requestedByName: actor.name,
        } }));
      }
      if (!created.length) throw new BadRequestException('Статус уже такой или заявка уже отправлена');
      return { order, created };
    });
    for (const request of created) this.emitItemCancellationRequest(request, order.orderNumber, order);
    return created;
  }

  /** Упаковка заказа целиком (пакет на доставку): варианты и текущий выбор; auto — по умолчанию из карточек упаковок. */
  async orderPackaging(orderId: string, actor: AuditActor) {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
    if (actor.role === Role.WAITER && !this.canWaiterAccessOrder(order, actor)) throw new ForbiddenException('Это не ваш заказ');
    const options = await this.ingredientStock.packagingOptions(this.prisma);
    const byId = new Map(options.map((option) => [option.id, option]));
    const auto = order.packaging == null;
    const chosen = isAtlasOrder(order) ? [] : !auto ? packagingSelection(order.packaging)
      : isOffsiteOrder(order.source) ? await this.ingredientStock.orderPackagingDefaults(this.prisma) : [];
    return {
      auto,
      options: options.map((option) => ({ id: option.id, name: option.name, unit: unitLabel(normalizeUnit(option.displayUnit)) })),
      selected: chosen.filter(({ ingredientId }) => byId.has(ingredientId)).map(({ ingredientId, amount }) => ({ ingredientId,
        quantity: Math.round(fromBase(Number(amount), normalizeUnit(byId.get(ingredientId)!.displayUnit)) * 1000) / 1000 })),
    };
  }

  /** Кассир или официант меняет упаковку заказа; списание и возврат — через syncOrderPackaging. */
  async updateOrderPackaging(orderId: string, actor: AuditActor, dto: { packaging?: { ingredientId: string; quantity: number }[] | null }) {
    const { updated, label, warnings } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      this.assertOrderEditable(order, actor);
      if (isAtlasOrder(order)) throw new BadRequestException('На заказы Atlas упаковка заказа не ставится: только контейнеры блюд');
      let label = 'по умолчанию';
      let rows: { ingredientId: string; amount: string }[] | null = null;
      if (dto.packaging) {
        const options = new Map((await this.ingredientStock.packagingOptions(tx)).map((option) => [option.id, option]));
        const choices = new Map<string, number>();
        for (const choice of dto.packaging) {
          if (!options.has(choice.ingredientId)) throw new BadRequestException('Упаковка не найдена или отключена');
          choices.set(choice.ingredientId, (choices.get(choice.ingredientId) ?? 0) + choice.quantity);
        }
        rows = [...choices].map(([ingredientId, quantity]) => ({ ingredientId,
          amount: new Prisma.Decimal(toBase(quantity, normalizeUnit(options.get(ingredientId)!.displayUnit))).toDecimalPlaces(3).toString() }));
        label = rows.length ? [...choices].map(([ingredientId, quantity]) => `${options.get(ingredientId)!.name} × ${quantity}`).join(', ') : 'без упаковки';
      }
      await tx.order.update({ where: { id: orderId }, data: { packaging: rows ?? Prisma.DbNull } });
      const warnings = await this.ingredientStock.syncOrderPackaging(tx, orderId);
      const updated = await tx.order.update({ where: { id: orderId }, data: { updatedAt: new Date() }, include: orderInclude });
      return { updated, label, warnings };
    });
    this.emitStatusChanged(updated);
    await this.audit.log({ actor, actionType: AuditAction.ORDER_UPDATED, entityType: AuditEntity.ORDER, entityId: updated.id, orderId: updated.id, tableId: updated.tableId,
      description: `${actor.name ?? 'Сотрудник'} изменил упаковку заказа ${updated.orderNumber}: ${label}`,
      metadata: { packaging: dto.packaging ?? null } as unknown as Prisma.InputJsonValue });
    return Object.assign(updated, { ingredientStockWarnings: warnings });
  }

  async pendingItemCancellations(actor: AuthUser) {
    assertAdminSectionAccess(actor, 'orders', true);
    return this.prisma.orderItemCancellationRequest.findMany({
      where: { cafeId: actor.cafeId, status: 'pending' },
      include: { order: { select: { orderNumber: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async waiterItemCancellations(orderId: string, actor: AuthUser) {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId, cafeId: actor.cafeId } });
    if (!this.canWaiterAccessOrder(order, actor)) throw new ForbiddenException('Это не ваш заказ');
    return this.prisma.orderItemCancellationRequest.findMany({
      where: { cafeId: actor.cafeId, orderId, status: 'pending' }, select: { itemId: true, kind: true },
    });
  }

  async requestItemCancellation(orderId: string, itemId: string, actor: AuthUser, reason: string, part?: CancelledPart) {
    const cleanReason = this.cancellationReason(reason);
    const { order, request, created } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId, cafeId: actor.cafeId }, include: orderInclude });
      this.assertOrderEditable(order, actor);
      assertFixedComposition(order);
      const item = this.cancellableItem(order, itemId);
      const pending = await tx.orderItemCancellationRequest.findFirst({ where: { orderId, itemId, status: 'pending' } });
      if (pending) return { order, request: pending, created: false };
      const quantity = this.cancelledQuantity(item, part);
      const itemName = [item.dishNameSnapshot, item.dishVariantNameSnapshot].filter(Boolean).join(' · ');
      const request = await tx.orderItemCancellationRequest.create({ data: {
        cafeId: order.cafeId, orderId, itemId, itemName, quantity, reason: cleanReason,
        requestedById: actor.id, requestedByName: actor.name,
      } });
      return { order, request, created: true };
    });
    if (created) this.emitItemCancellationRequest(request, order.orderNumber, order);
    return request;
  }

  async decideItemCancellation(orderId: string, requestId: string, actor: AuthUser, status: 'approved' | 'rejected') {
    assertAdminSectionAccess(actor, 'orders', true);
    const kind = (await this.prisma.orderItemCancellationRequest.findFirst({ where: { id: requestId, orderId, cafeId: actor.cafeId }, select: { kind: true } }))?.kind;
    if (status === 'approved' && kind !== 'status') assertOwnerOperation(actor, 'cancelItems');
    const { request, updated, line, statusOrder, orderNumber, changed } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId, cafeId: actor.cafeId }, include: orderInclude });
      const pending = await tx.orderItemCancellationRequest.findFirstOrThrow({ where: { id: requestId, orderId, cafeId: actor.cafeId } });
      if (pending.status === status) return { request: pending, updated: null, line: null, statusOrder: null, orderNumber: order.orderNumber, changed: false };
      if (pending.status !== 'pending') throw new ConflictException('Заявка уже рассмотрена');
      if (status === 'approved' && pending.kind !== 'status') assertFixedComposition(order);
      let updated: OrderForCancellation | null = null;
      let line: CancelledLine | null = null;
      let statusOrder: OrderForCancellation | null = null;
      if (status === 'approved' && pending.kind === 'status') {
        // Смена «с собой / в заведении» после оплаты: сумма чека не меняется, только списание упаковки.
        const item = this.cancellableItem(order, pending.itemId);
        await tx.orderItem.update({ where: { id: item.id }, data: { takeaway: pending.takeaway ?? true } });
        await this.ingredientStock.syncOrderPackaging(tx, orderId);
        statusOrder = await tx.order.update({ where: { id: orderId }, data: { updatedAt: new Date() }, include: orderInclude });
      } else if (status === 'approved') {
        this.assertOrderEditable(order, actor);
        const item = this.cancellableItem(order, pending.itemId);
        // Порций в строке больше, чем в заявке, — просили отменить только часть.
        if (item.quantity < pending.quantity) throw new ConflictException('Количество блюда изменилось. Отклоните заявку или отмените позицию в заказе.');
        ({ updated, line } = await this.applyItemCancellation(tx, order, item, actor, pending.reason, pending.quantity));
      }
      const request = await this.recordCancellationDecision(tx, requestId, actor, status);
      return { request, updated, line, statusOrder, orderNumber: order.orderNumber, changed: true };
    });
    if (changed) this.emitItemCancellationRequest(request, orderNumber);
    if (statusOrder) this.emitStatusChanged(statusOrder);
    if (updated && line) await this.publishItemCancellation(updated, line, actor, request.reason);
    return request;
  }

  private cancellableItem(order: OrderForCancellation, itemId: string) {
    const item = order.items.find((line) => line.id === itemId);
    if (!item) throw new NotFoundException('Блюдо не найдено');
    if (item.status === OrderItemStatus.cancelled || item.status === OrderItemStatus.rejected) {
      throw new BadRequestException('Блюдо уже отменено или отклонено');
    }
    return item;
  }

  /** Сколько порций отменить. Число в заказе, которое видел сотрудник, не даёт повтору запроса отменить ещё одну порцию. */
  private cancelledQuantity(item: { quantity: number }, part: CancelledPart = {}) {
    const quantity = part.quantity ?? item.quantity;
    if (quantity > item.quantity || (part.expectedQuantity ?? item.quantity) !== item.quantity) {
      throw new ConflictException('Количество блюда изменилось. Обновите заказ и повторите отмену');
    }
    return quantity;
  }

  private recordCancellationDecision(tx: Prisma.TransactionClient, id: string, actor: AuditActor, status: 'approved' | 'rejected') {
    return tx.orderItemCancellationRequest.update({ where: { id }, data: { status, decidedById: actor.id, decidedAt: new Date() } });
  }

  /** Заявки закрыты без решения администратора: обновить очередь и «Заявки» официанта без уведомления. */
  private emitItemRequestsClosed(order: { cafeId: string | null; id: string; orderNumber: string; waiterId: string | null }) {
    const event = { cafeId: order.cafeId, orderId: order.id, orderNumber: order.orderNumber, status: 'closed' };
    this.events.emitToAdmin(SERVER_EVENTS.ORDER_ITEM_CANCELLATION_UPDATED, event);
    if (order.waiterId) this.events.emitToWaiter(order.waiterId, SERVER_EVENTS.ORDER_ITEM_CANCELLATION_UPDATED, event);
  }

  private emitItemCancellationRequest(request: OrderItemCancellationRequest, orderNumber: string, order?: { source: string; table: { number: number } }) {
    const event = {
      cafeId: request.cafeId, orderId: request.orderId, orderNumber, status: request.status, kind: request.kind,
      // Для уведомления администратору: кто и с какого стола.
      requestedByName: request.requestedByName, source: order?.source, tableNumber: order?.table.number,
    };
    this.events.emitToAdmin(SERVER_EVENTS.ORDER_ITEM_CANCELLATION_UPDATED, event);
    this.events.emitToWaiter(request.requestedById, SERVER_EVENTS.ORDER_ITEM_CANCELLATION_UPDATED, event);
  }

  private async applyItemCancellation(tx: Prisma.TransactionClient, order: OrderForCancellation, item: OrderForCancellation['items'][number], actor: AuditActor, reason: string, quantity: number) {
    const orderId = order.id;
    const historyAt = workTime();
    const line: CancelledLine = { id: item.id, quantity, of: item.quantity };
    if (quantity < item.quantity) {
      const cancelled = await this.cancelPortion(tx, orderId, item, quantity, actor, reason, historyAt);
      line.id = cancelled.id;
      await recordOrderItemChanges(tx, orderId, actor, [this.reducedItemHistory(cancelled, item.quantity)], historyAt);
    } else {
      await this.cancelLine(tx, orderId, item, actor, reason, historyAt);
      await recordOrderItemChanges(tx, orderId, actor, [this.removedItemHistory(item)], historyAt);
    }
    await this.recalcOrder(tx, orderId);
    const status = await this.statusFromActiveItems(tx, orderId);
    const tableStatus = this.tableStatusForOrderStatus(status);
    if (tableStatus === TableStatus.free) await this.updateTableAfterClosingCheck(tx, order);
    else if (tableStatus) await this.updateOrderTable(tx, order, tableStatus);
    const updated = await tx.order.update({ where: { id: orderId }, data: { status, requiresWaiterDecision: await this.pendingRejectedDecisions(tx, orderId) > 0,
      ...(status === OrderStatus.cancelled ? { closedAt: historyAt } : {}) }, include: orderInclude });
    return { updated, line };
  }

  private async publishItemCancellation(updated: OrderForCancellation, line: CancelledLine, actor: AuditActor, cleanReason: string) {
    Object.assign(updated, { kitchenChange: { itemIds: [line.id], kind: 'cancelled', reason: cleanReason } });
    this.emitStatusChanged(updated);
    const tableStatus = this.tableStatusForOrderStatus(updated.status);
    if (tableStatus) this.emitTableStatus(updated.table.id, updated.table.number, updated.table.status, updated.table.hallId);
    await this.audit.log({ actor, actionType: AuditAction.ORDER_UPDATED, entityType: AuditEntity.ORDER, entityId: updated.id, orderId: updated.id, tableId: updated.tableId,
      description: `${actor.name ?? 'Сотрудник'} отменил блюдо${line.quantity < line.of ? ` (${line.quantity} из ${line.of})` : ''} в заказе ${updated.orderNumber}: ${cleanReason}`,
      metadata: { itemId: line.id, quantity: line.quantity, reason: cleanReason } });
    return updated;
  }

  async pickedUp(orderId: string, waiter: OrderActor) {
    const waiterId = orderActorId(waiter);
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      if (!this.canWaiterAccessOrder(order, waiter)) throw new ForbiddenException('Это не ваш заказ');
      assertNoManualHandover(order);
      if (order.requiresWaiterDecision) throw new BadRequestException(PARTIAL_REJECTION_PENDING_MESSAGE);
      const delivery = order.source === 'delivery';
      if (delivery && order.status === OrderStatus.picked_up) return order;
      const tickets = ticketDishes(order.items, await ticketOnlyStations(tx, order.cafeId));
      const byTicket = delivery && tickets.only && IN_KITCHEN_STATUSES.includes(order.status);
      if (delivery && order.status !== OrderStatus.ready && !byTicket) {
        throw new BadRequestException('Дождитесь готовности всех позиций доставки');
      }
      if (delivery && tickets.only) await this.markTicketDishes(tx, tickets.byTicket, OrderItemStatus.ready);
      if (!byTicket && !order.items.some((item) => item.status === OrderItemStatus.ready)
        || ([OrderStatus.paid, OrderStatus.cancelled, OrderStatus.rejected, OrderStatus.waiting_payment] as OrderStatus[]).includes(order.status)) {
        throw new BadRequestException('Заказ ещё не готов');
      }
      return tx.order.update({
        where: { id: orderId },
        data: { status: OrderStatus.picked_up, requiresWaiterDecision: false },
        include: orderInclude,
      });
    });
    this.emitStatusChanged(updated);
    return updated;
  }

  async served(orderId: string, waiter: OrderActor) {
    const waiterId = orderActorId(waiter);
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      if (!this.canWaiterAccessOrder(order, waiter)) throw new ForbiddenException('Это не ваш заказ');
      assertNoManualHandover(order);
      if (order.requiresWaiterDecision) throw new BadRequestException(PARTIAL_REJECTION_PENDING_MESSAGE);
      const delivery = order.source === 'delivery';
      if (offlineWork()) {
        // Без интернета готовность никто не мог отметить: касса знает только, что блюда отдали гостям.
        if (([OrderStatus.served, OrderStatus.waiting_payment, OrderStatus.paid] as OrderStatus[]).includes(order.status)
          && !order.items.some((item) => DISHES_IN_WORK.includes(item.status))) return order;
        this.assertOrderEditable(order, terminalActor(waiter));
        await this.serveOpenItems(tx, orderId);
        await tellTicketLines(tx, orderId);
        await this.updateOrderTable(tx, order, TableStatus.served);
        return tx.order.update({ where: { id: orderId }, data: { status: await this.statusFromActiveItems(tx, orderId) }, include: orderInclude });
      }
      if (delivery && order.status === OrderStatus.served) return order;
      const needsCourier = delivery && Boolean(order.externalOrderId || order.deliveryAddress);
      if (needsCourier && order.status !== OrderStatus.picked_up) {
        throw new BadRequestException('Сначала передайте заказ курьеру');
      }
      if (order.source === 'pickup' && order.status === OrderStatus.served) return order;
      // Цех работает только по бегункам: готовность никто не отмечает, блюда подают сразу. На вынос отдают, когда готово всё.
      const tickets = ticketDishes(order.items, await ticketOnlyStations(tx, order.cafeId));
      const dishes = tickets.only || !isOffsiteOrder(order.source) ? tickets.byTicket : [];
      const byTicket = dishes.length > 0 && IN_KITCHEN_STATUSES.includes(order.status);
      if (order.source === 'pickup' && order.status !== OrderStatus.ready && !byTicket) {
        throw new BadRequestException('Дождитесь готовности всех позиций самовывоза');
      }
      if (!byTicket && !([OrderStatus.picked_up, OrderStatus.ready, OrderStatus.partially_rejected] as OrderStatus[]).includes(order.status)) {
        throw new BadRequestException('Сначала заберите заказ с кухни');
      }
      await this.markTicketDishes(tx, dishes, OrderItemStatus.served);
      await tx.orderItem.updateMany({
        where: { orderId, status: OrderItemStatus.ready },
        data: { status: OrderItemStatus.served },
      });
      const nextStatus = await this.statusFromActiveItems(tx, orderId);
      const nextTableStatus = this.tableStatusForOrderStatus(nextStatus) ?? TableStatus.served;
      if (!delivery) await this.updateOrderTable(tx, order, nextTableStatus);
      return tx.order.update({
        where: { id: orderId },
        data: { status: nextStatus, requiresWaiterDecision: false },
        include: orderInclude,
      });
    });
    this.emitStatusChanged(updated);
    if (!isOffsiteOrder(updated.source)) this.emitTableStatus(updated.table.id, updated.table.number, updated.table.status, updated.table.hallId);
    return updated;
  }

  /** Move selected units to a new unpaid check on the same table. */
  async splitCheck(orderId: string, actor: AuditActor, input: SplitOrderDto) {
    const key = orderId + ':' + input.idempotencyKey;
    const request = new Map(input.items.map(({ itemId, quantity }) => [itemId, quantity]));
    if (!request.size || request.size !== input.items.length) throw new BadRequestException('Укажите каждую позицию один раз');
    const signature = createHash('sha256').update(JSON.stringify([
      input.expectedUpdatedAt, Array.from(request).sort(([a], [b]) => a.localeCompare(b)),
    ])).digest('hex');
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const source = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      if (!this.canWaiterAccessOrder(source, actor)) throw new ForbiddenException('Это не ваш заказ');
      assertFixedComposition(source);
      const existing = await tx.orderAction.findUnique({ where: { type_idempotencyKey: { type: 'split_check', idempotencyKey: key } } });
      if (existing) {
        const details = existing.details as { signature?: string; newOrderId?: string } | null;
        if (existing.userId !== actor.id || details?.signature !== signature || !details.newOrderId) {
          throw new ConflictException('Ключ операции уже использован');
        }
        const newOrder = await tx.order.findUniqueOrThrow({ where: { id: details.newOrderId }, include: orderInclude });
        if (!this.canWaiterAccessOrder(newOrder, actor)) throw new ForbiddenException('Это не ваш заказ');
        return { sourceOrder: source, newOrder, changed: false };
      }
      this.assertOrderEditable(source, actor);
      this.ensureNoPendingWaiterDecision(source);
      if (isOffsiteOrder(source.source)) throw new BadRequestException('Разделение по позициям доступно для заказов в зале');
      if (source.status !== OrderStatus.served && source.status !== OrderStatus.waiting_payment) {
        throw new BadRequestException('Разделить чек можно после подачи всех позиций');
      }
      this.ensureAllActiveItemsServed(source);
      if (source.updatedAt.getTime() !== Date.parse(input.expectedUpdatedAt)) {
        throw new ConflictException('Чек изменился. Обновите его перед разделением');
      }
      const active = await tx.orderItem.findMany({
        where: { orderId, status: OrderItemStatus.served },
        include: { setComponents: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const selected = active.flatMap((item) => request.has(item.id) ? [{ item, quantity: request.get(item.id)! }] : []);
      if (selected.length !== request.size || selected.some(({ item, quantity }) => !Number.isSafeInteger(quantity) || quantity < 1 || quantity > item.quantity)) {
        throw new BadRequestException('Выбранные позиции или их количество изменились');
      }
      if (selected.length === active.length && selected.every(({ item, quantity }) => quantity === item.quantity)) {
        throw new BadRequestException('Оставьте хотя бы одну позицию в исходном чеке');
      }
      const newOrder = await tx.order.create({ data: {
        cafeId: source.cafeId, tableId: source.tableId, waiterId: source.waiterId, waiterShiftId: source.waiterShiftId,
        payrollOpenedById: source.payrollOpenedById,
        splitFromOrderId: source.splitFromOrderId ?? source.id,
        orderSourceId: source.orderSourceId, orderSourceNameSnapshot: source.orderSourceNameSnapshot,
        businessDate: source.businessDate, orderNumber: await this.nextOrderNumber(tx, source.businessDate),
        status: source.status, source: 'pos', comment: source.comment,
        roundOrderTotal: source.roundOrderTotal,
      } });
      await moveSplitCheckItems(tx, source.id, newOrder.id, selected);
      await this.recalcOrder(tx, source.id);
      await this.recalcOrder(tx, newOrder.id);
      if (source.roundOrderTotal) await this.preserveSplitTotal(tx, source, newOrder.id);
      await tx.order.update({ where: { id: source.id }, data: {
        updatedAt: new Date(Math.max(Date.now(), source.updatedAt.getTime() + 1)),
      } });
      await tx.orderAction.create({ data: {
        orderId: source.id, type: 'split_check', idempotencyKey: key, userId: actor.id,
        details: { signature, newOrderId: newOrder.id },
      } });
      await recordOrderItemChanges(tx, orderId, actor, selected.map(({ item, quantity }): OrderItemHistoryDetails => {
        if (quantity === item.quantity) return this.removedItemHistory(item);
        return { action: 'quantity_changed', ...this.itemHistoryIdentity(item), previousQuantity: item.quantity, quantity: item.quantity - quantity };
      }));
      const childOrder = await tx.order.findUniqueOrThrow({ where: { id: newOrder.id }, include: orderInclude });
      await this.recordAddedItems(tx, newOrder.id, actor, childOrder.items);
      return {
        sourceOrder: await tx.order.findUniqueOrThrow({ where: { id: source.id }, include: orderInclude }),
        newOrder: childOrder,
        changed: true,
      };
    }, { timeout: 20000 });
    const { sourceOrder, newOrder, changed } = result;
    if (changed) {
      this.emitStatusChanged(sourceOrder);
      this.emitStatusChanged(newOrder);
      await this.audit.log({
        actor, actionType: AuditAction.ORDER_UPDATED, entityType: AuditEntity.ORDER,
        entityId: sourceOrder.id, orderId: sourceOrder.id, tableId: sourceOrder.tableId,
        description: `Из чека ${sourceOrder.orderNumber} выделен чек ${newOrder.orderNumber}`,
        metadata: { newOrderId: newOrder.id, items: input.items.map(({ itemId, quantity }) => ({ itemId, quantity })) },
      });
    }
    return { sourceOrder, newOrder };
  }

  /**
   * Перенести выбранные блюда (целиком или часть количества) на другой стол: в его текущий заказ,
   * а свободному столу — в новый заказ того же официанта. Склад, история позиций и события кухни едут вместе с блюдом.
   */
  async moveItemsToTable(orderId: string, actor: AuditActor, input: MoveOrderItemsDto) {
    const key = orderId + ':' + input.idempotencyKey;
    const request = new Map(input.items.map(({ itemId, quantity }) => [itemId, quantity]));
    if (!request.size || request.size !== input.items.length) throw new BadRequestException('Укажите каждую позицию один раз');
    const signature = createHash('sha256').update(JSON.stringify([
      input.targetTableId, Array.from(request).sort(([a], [b]) => a.localeCompare(b)),
    ])).digest('hex');
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const source = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      if (actor.role === Role.WAITER && !this.canWaiterAccessOrder(source, actor)) throw new ForbiddenException('Это не ваш заказ');
      const existing = await tx.orderAction.findUnique({ where: { type_idempotencyKey: { type: 'move_items', idempotencyKey: key } } });
      if (existing) {
        const details = existing.details as { signature?: string; targetOrderId?: string } | null;
        if (existing.userId !== actor.id || details?.signature !== signature || !details.targetOrderId) {
          throw new ConflictException('Ключ операции уже использован');
        }
        const targetOrder = await tx.order.findUniqueOrThrow({ where: { id: details.targetOrderId }, include: orderInclude });
        return { sourceOrder: source, targetOrder, created: false, changed: false, moved: [] as { name: string; quantity: number }[], previousTable: source.table };
      }
      this.assertOrderEditable(source, actor);
      this.ensureNoPendingWaiterDecision(source);
      if (isOffsiteOrder(source.source)) throw new BadRequestException('Переносить блюда можно только между столами зала');
      if (source.tableId === input.targetTableId) throw new BadRequestException('Блюда уже на этом столе');
      const table = await tx.table.findUnique({ where: { id: input.targetTableId } });
      const settings = await tx.settings.findFirst({ select: { deliveryTableId: true } });
      if (!table || table.id === settings?.deliveryTableId) throw new NotFoundException('Стол не найден');
      if (!table.isActive) throw new BadRequestException('Стол отключён');

      const checks = await this.lockTableChecks(tx, table.id);
      await this.lockTables(tx, source.cafeId, [source.tableId, table.id]);
      // У стола с несколькими чеками блюда добавляются в последний открытый, как новые позиции.
      const newest = [...checks].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))[0];
      const current = newest ? await tx.order.findUniqueOrThrow({ where: { id: newest.id }, include: orderInclude }) : null;
      if (current) {
        this.assertOrderEditable(current, actor);
        this.ensureNoPendingWaiterDecision(current);
      }

      const active = await tx.orderItem.findMany({
        where: { orderId, status: { notIn: [OrderItemStatus.rejected, OrderItemStatus.cancelled] } },
        include: { setComponents: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const selected = active.flatMap((item) => request.has(item.id) ? [{ item, quantity: request.get(item.id)! }] : []);
      if (selected.length !== request.size || selected.some(({ item, quantity }) => !Number.isSafeInteger(quantity) || quantity < 1 || quantity > item.quantity)) {
        throw new BadRequestException('Выбранные блюда или их количество изменились. Обновите заказ');
      }
      const whole = selected.length === active.length && selected.every(({ item, quantity }) => quantity === item.quantity);
      if (await tx.orderItemCancellationRequest.count({ where: { orderId, itemId: { in: [...request.keys()] }, status: 'pending' } })) {
        throw new BadRequestException('По блюду ждёт решения заявка администратору');
      }

      const now = new Date();
      const moved = selected.map(({ item, quantity }) => ({ name: this.orderItemName(item), quantity }));
      if (whole && !current) {
        // Весь заказ на свободный стол: заказ переезжает целиком, с номером, комментарием и скидками.
        await tx.order.update({ where: { id: source.id }, data: {
          tableId: table.id, updatedAt: new Date(Math.max(now.getTime(), source.updatedAt.getTime() + 1)),
        } });
        for (const tableId of [source.tableId, table.id]) await this.syncTableStatus(tx, tableId);
        await tx.orderAction.create({ data: {
          orderId: source.id, type: 'move_items', idempotencyKey: key, userId: actor.id,
          details: { signature, targetOrderId: source.id, targetTableId: table.id, whole: true },
        } });
        const order = await tx.order.findUniqueOrThrow({ where: { id: source.id }, include: orderInclude });
        return { sourceOrder: order, targetOrder: order, created: false, changed: true, moved, previousTable: source.table };
      }

      const target = current ?? await tx.order.create({ data: {
        cafeId: source.cafeId, tableId: table.id, waiterId: source.waiterId, waiterShiftId: source.waiterShiftId,
        payrollOpenedById: source.payrollOpenedById ?? source.waiterId,
        orderSourceId: source.orderSourceId, orderSourceNameSnapshot: source.orderSourceNameSnapshot,
        businessDate: source.businessDate, orderNumber: await this.nextOrderNumber(tx, source.businessDate),
        status: source.status, source: 'pos', roundOrderTotal: source.roundOrderTotal,
      } });
      const movedIds = await moveSplitCheckItems(tx, source.id, target.id, selected);
      for (const order of [source, target]) {
        await this.recalcOrder(tx, order.id);
        // Весь заказ влился в заказ занятого стола: опустевший заказ закрывается.
        const emptied = whole && order.id === source.id;
        const status = emptied ? OrderStatus.cancelled : await this.statusFromActiveItems(tx, order.id);
        await tx.order.update({ where: { id: order.id }, data: {
          status, updatedAt: new Date(Math.max(now.getTime(), order.updatedAt.getTime() + 1)),
          ...(emptied ? { closedAt: now } : {}),
        } });
        await this.syncTableStatus(tx, order.tableId);
      }
      if (whole) {
        // Отметка, что заказ не отменён, а влит в другой: отчёт по официантам не считает его отменой.
        await tx.orderAction.create({ data: {
          orderId: source.id, type: MERGED_ORDER_ACTION, idempotencyKey: source.id, userId: actor.id,
          details: { targetOrderId: target.id, targetTableId: table.id },
        } });
      }
      await tx.orderAction.create({ data: {
        orderId: source.id, type: 'move_items', idempotencyKey: key, userId: actor.id,
        details: { signature, targetOrderId: target.id, targetTableId: table.id },
      } });
      await recordOrderItemChanges(tx, source.id, actor, selected.map(({ item, quantity }): OrderItemHistoryDetails => {
        if (quantity === item.quantity) return this.removedItemHistory(item);
        return { action: 'quantity_changed', ...this.itemHistoryIdentity(item), previousQuantity: item.quantity, quantity: item.quantity - quantity };
      }));
      const targetOrder = await tx.order.findUniqueOrThrow({ where: { id: target.id }, include: orderInclude });
      await this.recordAddedItems(tx, target.id, actor, targetOrder.items.filter((item) => movedIds.includes(item.id)));
      return {
        sourceOrder: await tx.order.findUniqueOrThrow({ where: { id: source.id }, include: orderInclude }),
        targetOrder, created: !current, changed: true, moved, previousTable: source.table,
      };
    }, { timeout: 20000 });
    const { sourceOrder, targetOrder, created, changed, moved, previousTable } = result;
    if (changed) {
      const sameOrder = sourceOrder.id === targetOrder.id;
      this.emitStatusChanged(sourceOrder);
      if (!sameOrder) this.emitStatusChanged(targetOrder);
      const freed = sameOrder ? await this.prisma.table.findUniqueOrThrow({ where: { id: previousTable.id } }) : sourceOrder.table;
      for (const table of [freed, targetOrder.table]) this.emitTableStatus(table.id, table.number, table.status, table.hallId);
      const list = moved.map(({ name, quantity }) => `${name} ×${quantity}`).join(', ');
      await this.audit.log({
        actor, actionType: AuditAction.ORDER_ITEMS_MOVED, entityType: AuditEntity.ORDER,
        entityId: sourceOrder.id, orderId: sourceOrder.id, tableId: previousTable.id,
        description: sameOrder
          ? `${actor.name ?? 'Сотрудник'} перенёс весь заказ ${sourceOrder.orderNumber} (${list}) со стола ${previousTable.number} на стол ${targetOrder.table.number}`
          : `${actor.name ?? 'Сотрудник'} перенёс ${list} из заказа ${sourceOrder.orderNumber} (стол ${previousTable.number}) `
            + `в ${created ? 'новый ' : ''}заказ ${targetOrder.orderNumber} (стол ${targetOrder.table.number})`
            + (sourceOrder.status === OrderStatus.cancelled ? `; заказ ${sourceOrder.orderNumber} закрыт: все блюда перенесены` : ''),
        oldValue: { tableId: previousTable.id, tableNumber: previousTable.number, orderNumber: sourceOrder.orderNumber },
        newValue: { tableId: targetOrder.tableId, tableNumber: targetOrder.table.number, orderNumber: targetOrder.orderNumber },
        metadata: { targetOrderId: targetOrder.id, newOrder: created, wholeOrder: sameOrder || sourceOrder.status === OrderStatus.cancelled, items: input.items.map(({ itemId, quantity }) => ({ itemId, quantity })) },
      });
      // Если блюда легли в заказ другого официанта (перенос делал администратор), он узнаёт об этом.
      if (targetOrder.waiterId && targetOrder.waiterId !== actor.id && targetOrder.waiterId !== sourceOrder.waiterId) {
        this.notifyWaiter(targetOrder.waiterId, `На стол №${targetOrder.table.number} перенесены блюда: ${list}`, targetOrder, 'info');
      }
    }
    return { sourceOrder, targetOrder };
  }

  /** Стол показывает статус своего последнего открытого чека; без чеков он свободен. */
  private async syncTableStatus(tx: Prisma.TransactionClient, tableId: string) {
    const latest = await tx.order.findFirst({
      where: { tableId, source: { notIn: [...OFFSITE_SOURCES] }, status: { in: ACTIVE_ORDER_STATUSES } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { status: true },
    });
    const status = latest ? this.tableStatusForOrderStatus(latest.status) ?? TableStatus.sent_to_kitchen : TableStatus.free;
    await tx.table.update({ where: { id: tableId }, data: { status } });
  }

  /** Independent rounding may discount the same som twice. Retain the original
   * total by sharing its rounding adjustment between both checks in that case. */
  private async preserveSplitTotal(tx: Prisma.TransactionClient, original: {
    id: string; finalAmount: Prisma.Decimal; roundingAmount: Prisma.Decimal; packagingFee: Prisma.Decimal;
  }, childId: string) {
    const [remaining, child] = await Promise.all([original.id, childId].map((id) => tx.order.findUniqueOrThrow({
      where: { id }, select: { id: true, finalAmount: true, roundingAmount: true, packagingFee: true },
    })));
    // Платная упаковка считается по целым штукам на каждый чек и в округление не входит.
    const base = (order: { finalAmount: Prisma.Decimal; packagingFee: Prisma.Decimal }) => order.finalAmount.sub(order.packagingFee);
    if (base(remaining).add(base(child)).eq(base(original))) return;
    const remainingSubtotal = base(remaining).add(remaining.roundingAmount);
    const childSubtotal = base(child).add(child.roundingAmount);
    const rounding = remainingSubtotal.add(childSubtotal).sub(base(original));
    if (rounding.lt(0)) throw new ConflictException('Итог чека не совпадает с суммой его позиций');
    const childRounding = rounding.mul(childSubtotal).div(remainingSubtotal.add(childSubtotal)).toDecimalPlaces(2);
    for (const { id, subtotal, adjustment, fee } of [
      { id: remaining.id, subtotal: remainingSubtotal, adjustment: rounding.sub(childRounding), fee: remaining.packagingFee },
      { id: child.id, subtotal: childSubtotal, adjustment: childRounding, fee: child.packagingFee },
    ]) {
      await tx.order.update({ where: { id }, data: { roundingAmount: adjustment, finalAmount: subtotal.sub(adjustment).add(fee) } });
    }
  }

  /** Перевод к оплате. */
  async toPayment(orderId: string, waiter: OrderActor) {
    const waiterId = orderActorId(waiter);
    await this.assertOwnedOrder(orderId, waiter);
    const order = await this.findById(orderId);
    assertPaidOutside(order);
    if (order.requiresWaiterDecision) {
      throw new BadRequestException(PARTIAL_REJECTION_PENDING_MESSAGE);
    }
    if (([OrderStatus.paid, OrderStatus.cancelled, OrderStatus.rejected] as OrderStatus[]).includes(order.status)) {
      throw new BadRequestException('Заказ нельзя оплатить');
    }
    this.ensureAllActiveItemsServed(order);
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const latest = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      this.assertOrderEditable(latest, terminalActor(waiter));
      this.ensureNoPendingWaiterDecision(latest);
      this.ensureAllActiveItemsServed(latest);
      await this.updateOrderTable(tx, latest, TableStatus.waiting_payment);
      return tx.order.update({
        where: { id: orderId },
        data: { status: OrderStatus.waiting_payment },
        include: orderInclude,
      });
    });
    this.emitStatusChanged(updated);
    this.emitTableStatus(updated.table.id, updated.table.number, TableStatus.waiting_payment, updated.table.hallId);
    return updated;
  }

  /** Promotions for the payment screen of an open order this employee may close. */
  async paymentOffers(orderId: string, actor: AuditActor & PaymentActor) {
    const order = await this.findById(orderId);
    this.assertOrderEditable(order, actor);
    const [offers, loyalty] = await Promise.all([
      checkoutOffers(this.prisma, order, actor),
      this.prisma.loyaltySettings.count({ where: { cafeId: order.cafeId ?? '', connected: true } }),
    ]);
    return { ...offers, loyalty: loyalty > 0 };
  }

  /** The check with the chosen promotion and guest, for the payment screen: what to take and how many bonuses may be spent. */
  async paymentQuote(orderId: string, actor: AuditActor & PaymentActor, selection: PromotionSelection & LoyaltySelection) {
    const order = await this.findById(orderId);
    this.assertOrderEditable(order, actor);
    const promoted = await promotedOrder(this.prisma, order, actor, selection, new Date());
    const { order: quoted, loyalty } = await loyalOrder(this.prisma, promoted, selection, false);
    return {
      baseAmount: Number(order.finalAmount), finalAmount: Number(quoted.finalAmount),
      promotionAmount: selection.promotionId ? Number(quoted.promotionAmount) : 0,
      loyalty: loyalty && {
        clientId: loyalty.client.id, program: loyalty.client.group.program, percent: Number(loyalty.client.group.percent),
        balance: Number(loyalty.client.balance), discount: Number(loyalty.quote.discount), spent: Number(loyalty.quote.spent),
        maxSpend: Number(loyalty.quote.maxSpend), earned: Number(loyalty.quote.earned),
      },
    };
  }

  private assertMatchingPayment(
    order: Prisma.OrderGetPayload<{ include: typeof orderInclude }>,
    method: PaymentMethod,
    source: PaymentSource,
    parts: { method: PaymentMethod; amount: number }[],
    selection: PromotionSelection & LoyaltySelection,
  ) {
    if (order.paymentStatus === PaymentStatus.refunded || order.refundedAmount.gt(0)) {
      throw new ConflictException('По этому чеку уже оформлен возврат');
    }
    // У старых чеков способ оплаты может храниться только в заказе.
    const expected = parts.map((part) => `${source}:${part.method}:${part.amount.toFixed(2)}`).sort();
    const recorded = order.payments.map((part) => `${part.source}:${part.method}:${part.amount.toFixed(2)}`).sort();
    const matches = recorded.length
      ? expected.length === recorded.length && expected.every((part, index) => part === recorded[index])
      : source === PaymentSource.normal && method !== PaymentMethod.mixed;
    // A repeated request is the same payment only with the same promotion and guest: they are never applied a second time.
    if (order.paymentMethod !== method || !matches || order.promotionId !== (selection.promotionId ?? null)
      || (selection.clientId && (order.loyaltyClientId !== selection.clientId || (selection.bonuses !== undefined && !order.loyaltySpent.eq(selection.bonuses))))) {
      throw new ConflictException('Чек уже оплачен. Обновите его, чтобы увидеть фактическую оплату');
    }
  }

  /** Приём оплаты: закрывает заказ, освобождает стол. Вызывается из PaymentsService. */
  async markPaid(
    orderId: string,
    actor: AuditActor & PaymentActor,
    method: PaymentMethod,
    parts?: { method: PaymentMethod; amount: number }[],
    source: PaymentSource = PaymentSource.normal,
    expectedAmount?: number,
    selection: PromotionSelection & LoyaltySelection = {},
  ) {
    const cashierId = actor.id;
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: orderInclude });
    if (!order) throw new NotFoundException('Заказ не найден');
    if (actor.role === Role.WAITER && !this.canWaiterAccessOrder(order, actor)) {
      throw new ForbiddenException('Это не ваш заказ');
    }
    assertPaidOutside(order);
    // With a promotion the employee confirms the check with the discount; the server checks it in the transaction.
    const priced = !!(selection.promotionId || selection.clientId);
    if (priced && expectedAmount === undefined) throw new BadRequestException('Подтвердите сумму со скидкой');
    const promotionPending = priced && order.status !== OrderStatus.paid;
    if (!promotionPending && expectedAmount !== undefined && !order.finalAmount.eq(expectedAmount)) {
      throw new ConflictException('Сумма заказа изменилась. Обновите заказ перед оплатой');
    }
    // Смешанная/раздельная оплата: суммы частей должны точно совпадать с итогом заказа (с акцией — с итогом со скидкой).
    const final = promotionPending ? expectedAmount! : Number(order.finalAmount);
    let paymentParts: { method: PaymentMethod; amount: number }[];
    if (source === PaymentSource.split || method === PaymentMethod.mixed) {
      paymentParts = (parts ?? []).filter((p) => p.amount > 0);
      if (source === PaymentSource.normal && paymentParts.length < 2) {
        throw new BadRequestException('Для смешанной оплаты укажите суммы по двум или более способам оплаты');
      } else if (source === PaymentSource.split && paymentParts.length < 2) {
        throw new BadRequestException('Для раздельной оплаты укажите минимум два платежа');
      }
      const amounts = paymentParts.map(({ amount }) => new Prisma.Decimal(amount));
      if (amounts.some((amount) => amount.decimalPlaces() > 2)) {
        throw new BadRequestException('Укажите суммы оплаты с точностью до двух знаков после запятой');
      }
      const sum = amounts.reduce((total, amount) => total.add(amount), new Prisma.Decimal(0));
      if (!sum.eq(final)) {
        throw new BadRequestException('Сумма частей оплаты должна совпадать с итогом заказа');
      }
    } else {
      paymentParts = [{ method, amount: final }];
    }

    if (order.status === OrderStatus.paid) {
      this.assertMatchingPayment(order, method, source, paymentParts, selection);
      return order;
    }
    this.ensureAllActiveItemsServed(order);

    const { updated, applied, closedRequests, level } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const locked = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      if (locked.status === OrderStatus.paid) {
        if (actor.role === Role.WAITER && !this.canWaiterAccessOrder(locked, actor)) {
          throw new ForbiddenException('Это не ваш заказ');
        }
        // The other request of a double tap already closed the check: the same payment, nothing applied twice.
        this.assertMatchingPayment(locked, method, source, paymentParts, selection);
        return { updated: locked, applied: false, closedRequests: 0 };
      }
      if (!locked.finalAmount.eq(order.finalAmount)) throw new ConflictException('Сумма заказа изменилась. Обновите заказ перед оплатой');
      this.assertOrderEditable(locked, actor);
      this.ensureAllActiveItemsServed(locked);
      const closedAt = workTime();
      const promoted = await promotedOrder(tx, locked, actor, selection, closedAt);
      const { order: latest, loyalty } = await loyalOrder(tx, promoted, selection, true);
      // The amount the employee saw and took must still be the amount of the check.
      if (priced && !latest.finalAmount.eq(expectedAmount!)) throw new ConflictException(OFFER_CHANGED);
      await saveItemDiscounts(tx, locked, latest);
      const existingPayment = await tx.payment.findFirst({ where: { orderId, status: PaymentStatus.paid } });
      if (!existingPayment) {
        await tx.payment.createMany({
          data: paymentParts.map((p) => ({
            orderId,
            amount: p.amount,
            method: p.method,
            source,
            status: PaymentStatus.paid,
            cashierId,
            paidAt: closedAt,
          })),
        });
      }
      if (latest.cafeId) await recordOrderReceipts(tx, latest.cafeId, orderId, cashierId, closedAt, actor.registerId);
      const roundedPayable = latest.roundingAmount?.gt(0) ? amountWithoutDelivery(latest) : undefined;
      const taxItems = roundedPayable === undefined ? latest.items : await tx.orderItem.findMany({
        where: { orderId },
        select: { id: true, dishId: true, status: true, finalPrice: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      await recordOrderTaxes(tx, orderId, latest.cafeId, taxItems, closedAt, roundedPayable);
      await this.snapshotPayrollCategories(tx, orderId, latest.items);
      await this.updateTableAfterClosingCheck(tx, latest);
      const updated = await tx.order.update({
        where: { id: orderId },
        data: {
          status: OrderStatus.paid,
          paymentStatus: PaymentStatus.paid,
          paymentMethod: method,
          promotionId: latest.promotionId,
          promotionName: latest.promotionName,
          promotionAmount: latest.promotionAmount,
          loyaltyClientId: latest.loyaltyClientId,
          loyaltyDiscount: latest.loyaltyDiscount,
          loyaltySpent: latest.loyaltySpent,
          loyaltyEarned: latest.loyaltyEarned,
          loyaltyLines: latest.loyaltyLines ?? undefined,
          discountAmount: latest.discountAmount,
          finalAmount: latest.finalAmount,
          roundingAmount: latest.roundingAmount,
          closedAt,
        },
        include: orderInclude,
      });
      const level = loyalty ? await settleLoyalty(tx, updated, loyalty, actor, closedAt) : undefined;
      // После оплаты блюдо уже не отменить — только вернуть: заявки на отмену закрываются.
      const closedRequests = await closeItemRequests(tx, { orderId, kind: 'cancel' });
      return { updated, applied: true, closedRequests, level };
    });

    if (!applied) return updated;
    if (updated.loyaltyClientId) void tellGuest(this.prisma, { kind: 'purchase', orderId, level });
    if (closedRequests) this.emitItemRequestsClosed(updated);
    this.emitStatusChanged(updated);
    this.emitTableStatus(updated.table.id, updated.table.number, updated.table.status, updated.table.hallId);

    const methodLabel = PAYMENT_METHOD_LABEL[method] ?? method;
    await this.audit.log({
      actor,
      actionType: AuditAction.ORDER_PAID,
      entityType: AuditEntity.PAYMENT,
      entityId: updated.id,
      orderId: updated.id,
      tableId: updated.tableId,
      description: `${actor.name ?? 'Сотрудник'} принял оплату по заказу ${updated.orderNumber} (стол ${updated.table.number}): ${this.money(updated.finalAmount)} · ${methodLabel}`,
      newValue: { paymentMethod: method, finalAmount: Number(updated.finalAmount),
        ...(updated.promotionId && { promotionId: updated.promotionId, promotion: updated.promotionName,
          discount: Number(updated.promotionAmount), birthdayConfirmed: selection.birthdayConfirmed === true }),
        ...(updated.loyaltyClientId && { loyaltyClientId: updated.loyaltyClientId, loyaltyDiscount: Number(updated.loyaltyDiscount),
          bonusesSpent: Number(updated.loyaltySpent), bonusesEarned: Number(updated.loyaltyEarned) }) },
      metadata: { method, amount: Number(updated.finalAmount), tableNumber: updated.table.number },
    });

    const paidDishIds = updated.items
      .filter((item) => item.dishId && !POPULARITY_EXCLUDED_ITEM_STATUSES.has(item.status))
      .map((item) => item.dishId!);
    void this.dishPopularity.recalculateDishes(paidDishIds).catch((err) => {
      this.logger.error(
        `Failed to recalculate dish popularity after payment for order ${updated.id}`,
        err instanceof Error ? err.stack : String(err),
      );
    });

    return updated;
  }

  /**
   * Курьер Atlas забрал готовый заказ: «Забран» ставит Atlas, не кассир. Заказ, который кухня ещё не отметила
   * готовым, не трогаем — его статус дойдёт до «Выполнен» и закроется целиком.
   */
  async externalPickedUp(orderId: string) {
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      if (order.status !== OrderStatus.ready || order.source !== 'delivery') return null;
      return tx.order.update({ where: { id: orderId }, data: { status: OrderStatus.picked_up }, include: orderInclude });
    });
    if (updated) this.emitStatusChanged(updated);
    return updated;
  }

  /**
   * Курьер Atlas назвал код выдачи, и Atlas отдал ему заказ: на кассе заказ «Забран», даже если кухня не успела
   * отметить готовность, — еда уже у курьера, и с кухни она уходит. Повтор безопасен.
   */
  async handedToCourier(orderId: string) {
    const open: OrderStatus[] = [
      OrderStatus.sent_to_kitchen, OrderStatus.accepted_by_kitchen, OrderStatus.cooking, OrderStatus.ready, OrderStatus.partially_rejected,
    ];
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      if (!open.includes(order.status) || order.source !== 'delivery') return null;
      await this.serveOpenItems(tx, orderId);
      return tx.order.update({ where: { id: orderId }, data: { status: OrderStatus.picked_up }, include: orderInclude });
    });
    if (updated) this.emitStatusChanged(updated);
    return updated;
  }

  /**
   * Касса может сейчас принять у курьера наличные за выкуп: сотруднику разрешено принимать оплату, и смена кассы
   * открыта, если смены включены. Проверяется до выдачи заказа, чтобы заказ не ушёл без записанных денег.
   */
  async assertCanTakeCourierCash(actor: AuditActor & PaymentActor & { cafeId?: string | null }) {
    if (actor.role === Role.WAITER && actor.permissions?.actions && !actor.permissions.actions.acceptOrderPayments) {
      throw new ForbiddenException('Для вашей должности отключён приём оплаты, а курьер отдаёт деньги за заказ');
    }
    await this.settings.assertMayTakePayment(actor);
    if (!actor.cafeId) return;
    const settings = await this.prisma.settings.findFirst({ where: { cafeId: actor.cafeId }, select: { cashShiftsEnabled: true } });
    if (settings?.cashShiftsEnabled && !await openShiftAt(this.prisma, actor.cafeId, actor.registerId)) {
      throw new ConflictException('Откройте кассовую смену: курьер отдаёт наличные за заказ');
    }
  }

  /**
   * Atlas сообщил, что заказ выполнен (доставлен или выдан). Оплаченный онлайн заказ закрывается оплаченным по QR,
   * без кассы и кассовой смены; в выручку идёт сумма блюд заказа EDU POS — доставка остаётся в Atlas. Заказ с оплатой
   * курьеру и самовывоз наличными становятся выданными: их деньги принимает касса.
   * Повтор безопасен: оплаченный заказ не меняется.
   */
  async closeExternal(orderId: string, actor: AuditActor) {
    const { updated, method } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      const finished = ([OrderStatus.paid, OrderStatus.cancelled, OrderStatus.rejected] as OrderStatus[]).includes(order.status);
      const handedOver = ([OrderStatus.served, OrderStatus.waiting_payment] as OrderStatus[]).includes(order.status);
      const online = order.externalPayment === 'online';
      if (finished || (!online && handedOver)) return { updated: null, method: null };
      await this.serveOpenItems(tx, orderId);
      if (!online) {
        // Оплата курьеру и самовывоз наличными: деньги принимает касса, заказ ждёт её оплаты.
        const served = await tx.order.update({
          where: { id: orderId }, data: { status: OrderStatus.served, requiresWaiterDecision: false }, include: orderInclude,
        });
        return { updated: served, method: null };
      }
      const updated = await this.settleExternal(tx, order, actor, PaymentMethod.qr,
        (closedAt) => recordExternalOrderReceipts(tx, order.cafeId!, orderId, actor.id, closedAt));
      return { updated, method: PaymentMethod.qr };
    });
    if (!updated) return null;
    this.emitStatusChanged(updated);
    if (!method) return updated;
    await this.afterExternalPaid(updated, actor, method, `Atlas: заказ ${updated.orderNumber} выполнен и закрыт: ${this.money(updated.finalAmount)} · оплачен онлайн`);
    return updated;
  }

  /**
   * Заказ Atlas с оплатой курьеру — выкуп: курьер забирает готовый заказ и отдаёт кассиру наличные.
   * Деньги идут в ящик и смену этой кассы, как обычная оплата наличными; заказ закрывается оплаченным.
   */
  async courierPaid(orderId: string, actor: AuditActor & PaymentActor) {
    await this.settings.assertMayTakePayment(actor);
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: orderInclude });
    if (!order) throw new NotFoundException('Заказ не найден');
    if (actor.role === Role.WAITER && !this.canWaiterAccessOrder(order, actor)) throw new ForbiddenException('Это не ваш заказ');
    if (order.externalPayment !== 'courier') throw new BadRequestException('Этот заказ не оплачивается курьеру');
    const { updated, applied } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const locked = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      if (locked.status === OrderStatus.paid) return { updated: locked, applied: false };
      if (!([OrderStatus.ready, OrderStatus.picked_up, OrderStatus.served, OrderStatus.waiting_payment] as OrderStatus[]).includes(locked.status)) {
        throw new BadRequestException(([OrderStatus.cancelled, OrderStatus.rejected] as OrderStatus[]).includes(locked.status)
          ? 'Заказ отменён' : 'Заказ ещё готовится: курьер платит, когда забирает готовый заказ');
      }
      await this.serveOpenItems(tx, orderId);
      const updated = await this.settleExternal(tx, locked, actor, PaymentMethod.cash,
        (closedAt) => recordOrderReceipts(tx, locked.cafeId!, orderId, actor.id, closedAt, actor.registerId));
      return { updated, applied: true };
    });
    if (!applied) return updated;
    this.emitStatusChanged(updated);
    await this.afterExternalPaid(updated, actor, PaymentMethod.cash,
      `Atlas: курьер забрал заказ ${updated.orderNumber} и оплатил ${this.money(updated.finalAmount)} наличными`);
    return updated;
  }

  /** Клиент получил заказ: всё, что не отменено, считается выданным — даже если кухня не отметила готовность. */
  private async serveOpenItems(tx: Prisma.TransactionClient, orderId: string) {
    const open = { notIn: [OrderItemStatus.served, OrderItemStatus.cancelled, OrderItemStatus.rejected] };
    await tx.orderItem.updateMany({ where: { orderId, status: open }, data: { status: OrderItemStatus.served } });
    await tx.orderItemSetComponent.updateMany({ where: { orderItem: { orderId }, status: open }, data: { status: OrderItemStatus.served } });
  }

  /** Закрывает заказ Atlas оплаченным: один платёж на сумму блюд, проводка денег — через record. */
  private async settleExternal(tx: Prisma.TransactionClient, order: Prisma.OrderGetPayload<{ include: typeof orderInclude }>,
    actor: AuditActor, method: PaymentMethod, record: (closedAt: Date) => Promise<void>) {
    const orderId = order.id;
    const closedAt = new Date();
    if (!await tx.payment.findFirst({ where: { orderId, status: PaymentStatus.paid } })) {
      await tx.payment.create({
        data: { orderId, amount: order.finalAmount, method, source: PaymentSource.normal, status: PaymentStatus.paid, cashierId: actor.id },
      });
    }
    if (order.cafeId) await record(closedAt);
    const roundedPayable = order.roundingAmount?.gt(0) ? amountWithoutDelivery(order) : undefined;
    const taxItems = await tx.orderItem.findMany({
      where: { orderId },
      select: { id: true, dishId: true, status: true, finalPrice: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    await recordOrderTaxes(tx, orderId, order.cafeId, taxItems, closedAt, roundedPayable);
    await this.snapshotPayrollCategories(tx, orderId, order.items);
    await this.updateTableAfterClosingCheck(tx, order);
    const updated = await tx.order.update({
      where: { id: orderId },
      data: { status: OrderStatus.paid, paymentStatus: PaymentStatus.paid, paymentMethod: method, requiresWaiterDecision: false, closedAt },
      include: orderInclude,
    });
    await closeItemRequests(tx, { orderId, kind: 'cancel' });
    return updated;
  }

  private async afterExternalPaid(updated: Prisma.OrderGetPayload<{ include: typeof orderInclude }>, actor: AuditActor,
    method: PaymentMethod, description: string) {
    await this.audit.log({
      actor,
      actionType: AuditAction.ORDER_PAID,
      entityType: AuditEntity.PAYMENT,
      entityId: updated.id,
      orderId: updated.id,
      tableId: updated.tableId,
      description,
      newValue: { paymentMethod: method, finalAmount: Number(updated.finalAmount), externalPayment: updated.externalPayment },
      metadata: { method, amount: Number(updated.finalAmount), external: 'atlas' },
    });
    const dishIds = updated.items.filter((item) => item.dishId && !POPULARITY_EXCLUDED_ITEM_STATUSES.has(item.status)).map((item) => item.dishId!);
    void this.dishPopularity.recalculateDishes(dishIds).catch(() => undefined);
  }

  private async snapshotPayrollCategories(
    tx: Prisma.TransactionClient, orderId: string, items: { dishId: string | null }[],
  ) {
    const dishIds = [...new Set(items.flatMap(({ dishId }) => dishId ? [dishId] : []))];
    if (!dishIds.length) return;
    const dishes = await tx.dish.findMany({ where: { id: { in: dishIds } }, select: { id: true, categoryId: true } });
    const groups = new Map<string, string[]>();
    for (const { id, categoryId } of dishes) {
      if (!categoryId) continue;
      const group = groups.get(categoryId) ?? [];
      group.push(id);
      groups.set(categoryId, group);
    }
    for (const [categoryId, ids] of groups) {
      await tx.orderItem.updateMany({ where: { orderId, dishId: { in: ids } }, data: { payrollCategoryId: categoryId } });
    }
  }

  /** Ручная корректировка статуса заказа администратором/владельцем. */
  async adminUpdateStatus(orderId: string, actor: AuthUser, targetStatus: OrderStatus, reason?: string) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.OWNER) {
      throw new ForbiddenException('Недостаточно прав');
    }

    const allowed: OrderStatus[] = [
      OrderStatus.sent_to_kitchen,
      OrderStatus.accepted_by_kitchen,
      OrderStatus.cooking,
      OrderStatus.ready,
      OrderStatus.picked_up,
      OrderStatus.served,
      OrderStatus.waiting_payment,
      OrderStatus.cancelled,
    ];
    if (!allowed.includes(targetStatus)) {
      throw new BadRequestException('Этот статус нельзя выставить вручную');
    }

    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: orderInclude });
    if (!order) throw new NotFoundException('Заказ не найден');
    if (order.status === targetStatus) return order;

    const targetTableStatus = this.tableStatusForOrderStatus(targetStatus);
    if (!targetTableStatus) {
      throw new BadRequestException('Для выбранного статуса нет статуса стола');
    }

    const targetIsActive = ACTIVE_ORDER_STATUSES.includes(targetStatus);
    if (targetIsActive) {
      const activeOrder = await this.activeOrderForTable(order.tableId);
      if (activeOrder && (activeOrder.splitFromOrderId ?? activeOrder.id) !== (order.splitFromOrderId ?? order.id)) {
        throw new BadRequestException('На этом столе уже есть активный заказ');
      }
    }

    const fromClosedCancelled = ([OrderStatus.cancelled, OrderStatus.rejected] as OrderStatus[]).includes(order.status);
    const toClosedCancelled = targetStatus === OrderStatus.cancelled;
    const targetItemStatus = this.itemStatusForManualOrderStatus(targetStatus);
    const cleanReason = reason?.trim();
    if (toClosedCancelled) {
      assertOwnerOperation(actor, 'cancelOrders');
      this.cancellationReason(cleanReason);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const latest = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      if (latest.updatedAt.getTime() !== order.updatedAt.getTime()) throw new ConflictException('Заказ изменился. Обновите его и повторите действие');
      if (latest.status === OrderStatus.paid || latest.paymentStatus === PaymentStatus.paid || latest.paymentStatus === PaymentStatus.refunded) {
        if (actor.role !== Role.OWNER && !hasPermission(actor.permissions, 'actions.refundChecks')) {
          throw new ForbiddenException('Нет права на возврат или отмену оплаченного чека');
        }
        throw new ConflictException('Для оплаченного заказа оформите возврат в карточке заказа');
      }
      if (fromClosedCancelled && targetIsActive) {
        await this.ingredientStock.applyDishSale(tx, order.id, order.items, true);
      }

      if (!fromClosedCancelled && toClosedCancelled) {
        const closedItemStatuses: OrderItemStatus[] = [
          OrderItemStatus.rejected,
          OrderItemStatus.cancelled,
          OrderItemStatus.served,
        ];
        const itemsToRestore = order.items.filter(
          (item) => !closedItemStatuses.includes(item.status),
        );
        await this.ingredientStock.restoreDishSale(tx, order.id, itemsToRestore, cleanReason);
      }

      if (targetItemStatus) {
        await tx.orderItem.updateMany({
          where: { orderId },
          data: { status: targetItemStatus, rejectionDecision: null },
        });
        await tx.orderItemSetComponent.updateMany({
          where: { orderItem: { orderId } },
          data: { status: targetItemStatus },
        });
      }

      if (toClosedCancelled) {
        const cancelled = order.items.filter(item => item.status !== OrderItemStatus.cancelled && item.status !== OrderItemStatus.rejected);
        const historyAt = new Date();
        await tx.kitchenEvent.createMany({ data: cancelled
          .map(item => ({ orderId, orderItemId: item.id, prepStation: item.prepStation, type: KitchenEventType.cancel, reason: cleanReason,
            createdById: actor.id, createdAt: historyAt, comment: JSON.stringify({ previousStatus: item.status, quantity: item.quantity, actorName: actor.name ?? null, administrative: true }) })) });
        await recordOrderItemChanges(tx, orderId, actor, cancelled.map((item) => this.removedItemHistory(item)), historyAt);
      }

      if (targetStatus !== OrderStatus.paid) {
        await tx.payment.updateMany({
          where: { orderId, status: PaymentStatus.paid },
          data: { status: PaymentStatus.cancelled },
        });
      }

      if (toClosedCancelled) await this.updateTableAfterClosingCheck(tx, latest);
      else await this.updateOrderTable(tx, latest, targetTableStatus);
      const result = await tx.order.update({
        where: { id: orderId },
        data: {
          status: targetStatus,
          requiresWaiterDecision: false,
          paymentStatus: targetStatus === OrderStatus.paid ? PaymentStatus.paid : PaymentStatus.pending,
          paymentMethod: targetStatus === OrderStatus.paid ? order.paymentMethod : null,
          closedAt: toClosedCancelled ? new Date() : null,
        },
        include: orderInclude,
      });
      // Отмена возвращает упаковки на склад, повторное открытие списывает снова.
      await this.ingredientStock.syncOrderPackaging(tx, orderId);
      return result;
    });

    this.emitStatusChanged(updated);
    this.emitTableStatus(updated.table.id, updated.table.number, updated.table.status, updated.table.hallId);

    await this.audit.log({
      actor,
      actionType: AuditAction.ORDER_UPDATED,
      entityType: AuditEntity.ORDER,
      entityId: order.id,
      orderId: order.id,
      tableId: order.tableId,
      description:
        `${actor.name ?? 'Сотрудник'} вручную изменил статус заказа ${order.orderNumber}: ${order.status} → ${targetStatus}` +
        (cleanReason ? ` · причина: ${cleanReason}` : ''),
      oldValue: { status: order.status, paymentMethod: order.paymentMethod },
      newValue: { status: targetStatus, paymentMethod: updated.paymentMethod },
      metadata: {
        reason: cleanReason ?? null,
        tableNumber: order.table.number,
        orderNumber: order.orderNumber,
      },
    });

    return updated;
  }

  // ---------- Внутренние помощники ----------

  private async buildItemsData(items: CreateOrderItemDto[], client: Prisma.TransactionClient = this.prisma, orderSourceId?: string | null, skipInventory = false, existingDishIds: string[] = []): Promise<{
    itemsData: Prisma.OrderItemUncheckedCreateWithoutOrderInput[];
  }> {
    if (client !== this.prisma) await lockRecipeGraph(client, true);
    const offline = offlineWork();
    // Гость уже заказал и, может быть, заплатил: блюдо, которое с тех пор сняли с продажи, всё равно продано.
    if (offline) existingDishIds = items.map((i) => i.dishId);
    const dishIds = [...new Set(items.map((i) => i.dishId))];
    const variantIds = [...new Set(items.map((i) => i.variantId).filter((id): id is string => !!id))];
    const dishes = await client.dish.findMany({
      where: { id: { in: dishIds }, OR: [visibleMenuDish, { id: { in: existingDishIds } }] },
      include: {
        variants: { orderBy: { sortOrder: 'asc' } },
        _count: { select: { recipeItems: true } },
        category: { select: { prepStation: true } },
        setComponents: { select: { dishId: true, dishVariantId: true, quantity: true } },
      },
    });
    const byId = new Map(dishes.map((d) => [d.id, d]));
    const variants = variantIds.length
      ? await client.dishVariant.findMany({ where: { id: { in: variantIds } } })
      : [];
    const variantById = new Map(variants.map((variant) => [variant.id, variant]));

    // Имена блюд состава сета (оригиналы + замены) — для снимков.
    const componentDishIds = [
      ...new Set(
        items.flatMap((i) =>
          (i.setComponents ?? []).flatMap((c) =>
            [c.originalDishId, c.finalDishId].filter((x): x is string => !!x),
          ),
        ),
      ),
    ];
    const catalog = orderSourceId ? await sourceCatalog(client, orderSourceId, [...dishIds, ...componentDishIds]) : null;
    const componentDishes = componentDishIds.length
      ? await client.dish.findMany({
          where: { id: { in: componentDishIds } },
          select: { id: true, categoryId: true, name: true, price: true, isSet: true, isActive: true, _count: { select: { variants: true } } },
        })
      : [];
    const compById = new Map(componentDishes.map((d) => [d.id, d]));

    // Варианты блюд состава сета (например, «1 л») — для снимков названия/цены.
    const componentVariantIds = [
      ...new Set(
        items.flatMap((i) =>
          (i.setComponents ?? [])
            .flatMap((c) => [c.originalVariantId, c.finalVariantId])
            .filter((x): x is string => !!x),
        ),
      ),
    ];
    const componentVariants = componentVariantIds.length
      ? await client.dishVariant.findMany({
          where: { id: { in: componentVariantIds } },
          select: { id: true, dishId: true, name: true, price: true },
        })
      : [];
    const compVariantById = new Map(componentVariants.map((v) => [v.id, v]));


    const selections = await Promise.all(items.map(async (input) => {
      const existing = input.id && skipInventory ? await client.orderItem.findFirst({ where: { id: input.id, dishId: input.dishId } }) : null;
      const options = input.modifierSelections ?? (existing?.modifierSelections as { optionId: string; quantity: number }[] | null) ?? [];
      const exclusions = input.excludedIngredientIds ?? (existing?.excludedIngredientIds as string[] | null) ?? [];
      const resolved = resolveMenuSelections(client, input.dishId, options, exclusions, existing ?? undefined, input.variantId);
      return offline ? resolved.catch((error: unknown) => {
        if (error instanceof BadRequestException) return soldSelections(offline.sold.get(input.id ?? ''), exclusions);
        throw error;
      }) : resolved;
    }));
    // The dishes are written in one go: a millisecond between them keeps the order in which they were entered.
    const addedAt = workTime().getTime();
    const itemsData = items.map((i, index): Prisma.OrderItemUncheckedCreateWithoutOrderInput => {
      const dish = byId.get(i.dishId);
      if (!dish || (catalog && !catalog.visible(dish) && !existingDishIds.includes(dish.id))) {
        throw new BadRequestException(`Блюдо недоступно`);
      }
      if (!dish.isAvailable && !existingDishIds.includes(dish.id)) {
        throw new BadRequestException(`Блюдо «${dish.name}» сейчас недоступно`);
      }
      const hasVariants = dish.variants.length > 0;
      const variant = i.variantId ? variantById.get(i.variantId) : null;
      if (dish.isWeighted && !i.weightGrams) {
        throw new BadRequestException(`Выберите вес блюда «${dish.name}»`);
      }
      if (!dish.isWeighted && i.weightGrams) {
        throw new BadRequestException(`Блюдо «${dish.name}» не является весовым`);
      }
      if (!dish.isWeighted && hasVariants && !variant) {
        throw new BadRequestException(`Выберите вариант блюда «${dish.name}»`);
      }
      if ((!hasVariants || dish.isWeighted) && i.variantId) {
        throw new BadRequestException(`У блюда «${dish.name}» нет вариантов`);
      }
      if (variant && variant.dishId !== dish.id) {
        throw new BadRequestException('Вариант не относится к выбранному блюду');
      }

      // Направление позиции: приоритет у блюда, иначе — направление категории.
      const prepStation = dish.prepStation ?? dish.category.prepStation;
      // «Без отправки»: позиция не готовится — сразу «готова», на кухню/бар не уходит.
      const initialStatus =
        prepStation === PrepStation.none ? OrderItemStatus.ready : OrderItemStatus.new;

      // Состав сета с изменениями (только для блюд-сетов).
      // Цена сета меняется: убрали блюдо → минус его цена; заменили → разница цен.
      let setComponents: Prisma.OrderItemSetComponentUncheckedCreateNestedManyWithoutOrderItemInput | undefined;
      let setDelta = 0;
      if (dish.isSet) {
        // Состав ключуем по блюду + варианту: одно блюдо с разными вариантами — разные строки.
        const compKey = (dishId: string, variantId?: string | null) => `${dishId}|${variantId ?? ''}`;
        const qtyByOrig = new Map(
          dish.setComponents.map((sc) => [compKey(sc.dishId, sc.dishVariantId), sc.quantity]),
        );
        const rows = (i.setComponents ?? []).map((c, idx) => {
          const orig = compById.get(c.originalDishId);
          if (!orig) throw new BadRequestException('Блюдо состава сета не найдено');
          const origVariant = c.originalVariantId ? compVariantById.get(c.originalVariantId) : null;
          if (c.originalVariantId && (!origVariant || origVariant.dishId !== c.originalDishId)) {
            throw new BadRequestException('Вариант блюда состава не найден');
          }
          const qty = qtyByOrig.get(compKey(c.originalDishId, c.originalVariantId)) ?? 1;
          // Цена оригинала — вариант, если он задан, иначе базовая цена блюда.
          const origPrice = Number(sourceUnitPrice(catalog, orig, origVariant));
          let finalDishId: string | null = null;
          let finalVariantId: string | null = null;
          let finalNameSnapshot: string | null = null;
          let finalVariantNameSnapshot: string | null = null;
          let priceDelta = 0;
          if (c.action === 'removed') {
            priceDelta = -origPrice * qty;
          } else if (c.action === 'replaced') {
            if (!c.finalDishId) throw new BadRequestException('Не указано блюдо замены');
            const fin = compById.get(c.finalDishId);
            if (!fin || !fin.isActive || (catalog && !catalog.visible(fin) && !skipInventory)) throw new BadRequestException('Блюдо замены недоступно');
            if (fin.isSet) throw new BadRequestException('Нельзя заменить на сет');
            const finalVariant = c.finalVariantId ? compVariantById.get(c.finalVariantId) : null;
            if (c.finalVariantId && (!finalVariant || finalVariant.dishId !== c.finalDishId)) {
              throw new BadRequestException('Вариант блюда замены не найден');
            }
            if (fin._count.variants > 0 && !finalVariant) {
              throw new BadRequestException(`Выберите вариант блюда «${fin.name}»`);
            }
            if (fin._count.variants === 0 && c.finalVariantId) {
              throw new BadRequestException(`У блюда «${fin.name}» нет вариантов`);
            }
            finalDishId = fin.id;
            finalVariantId = finalVariant?.id ?? null;
            finalNameSnapshot = fin.name;
            finalVariantNameSnapshot = finalVariant?.name ?? null;
            const finalPrice = Number(sourceUnitPrice(catalog, fin, finalVariant));
            priceDelta = (finalPrice - origPrice) * qty;
          }
          setDelta += priceDelta;
          return {
            originalDishId: c.originalDishId,
            originalNameSnapshot: orig.name,
            originalVariantNameSnapshot: origVariant?.name ?? null,
            finalDishId,
            finalVariantId,
            finalNameSnapshot,
            finalVariantNameSnapshot,
            action: c.action,
            // Удалённое из сета блюдо («без X») кухня не готовит; «без отправки» сразу готово.
            status:
              c.action === 'removed' ? OrderItemStatus.cancelled : initialStatus,
            quantity: qty,
            sortOrder: idx,
            priceDelta: new Prisma.Decimal(round2(priceDelta)),
          };
        });
        if (rows.length > 0) setComponents = { create: rows };
      }

      const menuPrice = sourceUnitPrice(catalog, dish, variant);
      const basePrice = dish.isWeighted ? Number(menuPrice) * i.weightGrams! / dish.weightedPriceBase : menuPrice;
      const selected = selections[index];
      const pricing = unitPricing(new Prisma.Decimal(basePrice).add(selected.price), dish.discountType, dish.discountValue);
      // Для сета корректируем цену на дельту состава (не уходим в минус).
      const menuUnit = dish.isSet ? Math.max(0, round2(pricing.unit + setDelta)) : pricing.unit;
      const menuFinal = dish.isSet ? Math.max(0, round2(pricing.unitFinal + setDelta)) : pricing.unitFinal;
      const { unit, final: unitFinal } = offline?.sold.get(i.id ?? '') ?? { unit: menuUnit, final: menuFinal };
      if (offline && round2(unitFinal) !== round2(menuFinal)) offline.repriced.push({ name: dish.name, menu: menuFinal, sold: unitFinal });
      const finalPrice = round2(unitFinal * i.quantity);
      const lineDiscount = Math.max(0, round2(round2(unit * i.quantity) - finalPrice));
      return {
        createdAt: new Date(addedAt + index),
        dishId: dish.id,
        dishVariantId: variant?.id,
        dishNameSnapshot: dish.name,
        dishVariantNameSnapshot: dish.isWeighted ? weightSnapshot(i.weightGrams!, dish.weightedMeasure) : variant?.name,
        weightGrams: dish.isWeighted ? i.weightGrams : null,
        modifierSelections: selected.options,
        excludedIngredientIds: selected.exclusions,
        excludedIngredientNames: selected.exclusionNames,
        dishVoiceSnapshot: dish.voiceName ?? null,
        priceSnapshot: new Prisma.Decimal(unit),
        quantity: i.quantity,
        discountAmount: new Prisma.Decimal(lineDiscount),
        finalPrice: new Prisma.Decimal(finalPrice),
        status: initialStatus,
        prepStation,
        comment: i.comment,
        takeaway: i.takeaway ?? false,
        guestNumber: i.guestNumber ?? null,
        setComponents,
      };
    });

    return { itemsData };
  }

  private async ensureOrderStations(tx: Prisma.TransactionClient, items: Prisma.OrderItemUncheckedCreateWithoutOrderInput[]) {
    const cafeId = getCafeId();
    const stations = stationIds(items.map((item) => ({ prepStation: item.prepStation ?? PrepStation.kitchen })));
    if (!cafeId || !stations.length) return;
    await lockStationRouting(tx, cafeId, 'shared');
    await Promise.all(stations.map((station) => assertAssignableStation(tx, station)));
  }

  /** Создаёт позиции заказа по одной (поддерживает вложенный состав сета). */
  private async createOrderItems(
    tx: Prisma.TransactionClient,
    orderId: string,
    itemsData: Prisma.OrderItemUncheckedCreateWithoutOrderInput[],
  ) {
    await this.ensureOrderStations(tx, itemsData);
    const created = [];
    for (const item of itemsData) {
      created.push(await tx.orderItem.create({ data: { ...item, orderId } }));
    }
    return created;
  }

  private calcTotals(
    items: {
      discountAmount?: string | number | Prisma.Decimal | Prisma.DecimalJsLike | null;
      finalPrice: string | number | Prisma.Decimal | Prisma.DecimalJsLike;
    }[],
    roundOrderTotal = false,
  ) {
    let discount = 0;
    let final = 0;
    for (const i of items) {
      discount += Number(i.discountAmount ?? 0);
      final += Number(i.finalPrice);
    }
    const beforeRounding = round2(final);
    const payable = roundOrderTotal ? Math.floor(beforeRounding) : beforeRounding;
    return {
      // Weighted lines retain their extended amounts after the unit snapshot is rounded to cents.
      total: new Prisma.Decimal(round2(final + discount)),
      discount: new Prisma.Decimal(round2(discount)),
      final: new Prisma.Decimal(payable),
      roundingAmount: new Prisma.Decimal(round2(beforeRounding - payable)),
    };
  }

  /** Пересчитывает суммы заказа по его актуальным (не отказанным) позициям. */
  private async recalcOrder(tx: Prisma.TransactionClient, orderId: string) {
    const { roundOrderTotal, deliveryFee, packagingFee, items } = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { roundOrderTotal: true, deliveryFee: true, packagingFee: true, items: { select: { status: true, discountAmount: true, finalPrice: true } } },
    });
    const active = items.filter((item) => item.status !== OrderItemStatus.rejected && item.status !== OrderItemStatus.cancelled);
    const totals = this.calcTotals(active, roundOrderTotal);
    await tx.order.update({
      where: { id: orderId },
      data: {
        totalAmount: totals.total,
        discountAmount: totals.discount,
        serviceChargeAmount: 0,
        roundingAmount: totals.roundingAmount,
        // Платная упаковка (packagingFee) остаётся внутри итога; syncOrderPackaging ниже приведёт её к составу.
        finalAmount: totals.final.add(active.length ? deliveryFee : 0).add(packagingFee),
      },
    });
    // Состав или статусы позиций изменились — упаковки навынос/«Упаковать» приводим в соответствие.
    await this.ingredientStock.syncOrderPackaging(tx, orderId);
  }

  private async shouldRoundOrderTotal(tx: Prisma.TransactionClient) {
    const settings = await tx.settings.findFirst({ select: { roundOrderTotal: true } });
    return settings?.roundOrderTotal ?? false;
  }

  private async lockKitchenSnapshot(tx: Prisma.TransactionClient, orderId: string, previous: { status: OrderStatus; updatedAt: Date; items: { id: string; status: OrderItemStatus; quantity: number }[] }) {
    await lockOrder(tx, orderId);
    const current = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
    const signature = (order: typeof previous) => JSON.stringify({
      status: order.status, updatedAt: order.updatedAt,
      items: order.items.map(item => [item.id, item.status, item.quantity]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    });
    if (signature(current) !== signature(previous)) throw new ConflictException('Заказ изменился. Обновите очередь и повторите действие.');
  }

  private async statusFromActiveItems(tx: Prisma.TransactionClient, orderId: string): Promise<OrderStatus> {
    const items = await tx.orderItem.findMany({ where: { orderId }, select: { status: true, prepStation: true, cafeId: true } });
    return aggregateOrderStatus(items, await ticketOnlyStations(tx, items[0]?.cafeId));
  }

  /** The cook with paper tickets only marks nothing: the till marks his dishes for him. */
  private async markTicketDishes(
    tx: Prisma.TransactionClient, items: { id: string }[], status: typeof OrderItemStatus.ready | typeof OrderItemStatus.served,
  ) {
    if (!items.length) return;
    const ids = items.map(({ id }) => id);
    await tx.orderItem.updateMany({ where: { id: { in: ids } }, data: { status } });
    await tx.orderItemSetComponent.updateMany({
      where: { orderItemId: { in: ids }, status: { notIn: [OrderItemStatus.rejected, OrderItemStatus.cancelled] } },
      data: { status: OrderItemStatus.ready },
    });
  }

  /** «Заказ готов» на кассе: заказ на вынос с кухни без планшета готов к выдаче (Atlas узнаёт об этом и зовёт курьера). */
  async readyByTickets(orderId: string, actor: OrderActor) {
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
      if (!this.canWaiterAccessOrder(order, actor)) throw new ForbiddenException('Это не ваш заказ');
      if (order.requiresWaiterDecision) throw new BadRequestException(PARTIAL_REJECTION_PENDING_MESSAGE);
      if (order.status === OrderStatus.ready) return order;
      const { byTicket } = ticketDishes(order.items, await ticketOnlyStations(tx, order.cafeId));
      if (!byTicket.length || !IN_KITCHEN_STATUSES.includes(order.status)) throw new BadRequestException('Готовность этого заказа отмечает кухня');
      await this.markTicketDishes(tx, byTicket, OrderItemStatus.ready);
      const status = await this.statusFromActiveItems(tx, orderId);
      const tableStatus = this.tableStatusForOrderStatus(status);
      if (tableStatus && !isOffsiteOrder(order.source)) await this.updateOrderTable(tx, order, tableStatus);
      return tx.order.update({ where: { id: orderId }, data: { status }, include: orderInclude });
    });
    this.emitStatusChanged(updated);
    if (!isOffsiteOrder(updated.source)) this.emitTableStatus(updated.table.id, updated.table.number, updated.table.status, updated.table.hallId);
    return updated;
  }

  private pendingRejectedDecisions(tx: Prisma.TransactionClient, orderId: string) {
    return tx.orderItem.count({
      where: {
        orderId,
        status: OrderItemStatus.rejected,
        OR: [{ rejectionDecision: null }, { rejectionDecision: RejectionDecision.pending }],
      },
    });
  }

  /**
   * Статус блюда-сета как агрегат статусов его состава: сет готов только когда
   * готовы все блюда внутри, и отказан только когда отказаны все.
   */
  private aggregateItemStatus(componentStatuses: OrderItemStatus[]): OrderItemStatus {
    const active = componentStatuses.filter(
      (s) => s !== OrderItemStatus.rejected && s !== OrderItemStatus.cancelled,
    );
    if (active.length === 0) {
      return componentStatuses.includes(OrderItemStatus.rejected)
        ? OrderItemStatus.rejected
        : OrderItemStatus.cancelled;
    }
    if (active.includes(OrderItemStatus.cooking)) return OrderItemStatus.cooking;
    if (active.includes(OrderItemStatus.accepted)) return OrderItemStatus.accepted;
    if (active.includes(OrderItemStatus.new)) return OrderItemStatus.new;
    if (active.every((s) => s === OrderItemStatus.served)) return OrderItemStatus.served;
    return OrderItemStatus.ready;
  }

  /**
   * Пересчитывает статус блюд-сетов из статусов их состава. Возвращает позиции,
   * которые при этом стали отказанными (нужно вернуть остатки на склад).
   */
  private async recalcSetParents(tx: Prisma.TransactionClient, orderId: string) {
    const setItems = await tx.orderItem.findMany({
      where: { orderId, setComponents: { some: {} } },
      select: {
        id: true,
        status: true,
        dishId: true,
        dishVariantId: true,
        quantity: true,
        setComponents: { select: { status: true } },
      },
    });
    const becameRejected: { id: string; dishId: string | null; dishVariantId: string | null; quantity: number }[] = [];
    for (const item of setItems) {
      const next = this.aggregateItemStatus(item.setComponents.map((c) => c.status));
      if (next === item.status) continue;
      await tx.orderItem.update({ where: { id: item.id }, data: { status: next } });
      if (
        next === OrderItemStatus.rejected &&
        item.status !== OrderItemStatus.rejected &&
        item.status !== OrderItemStatus.cancelled
      ) {
        becameRejected.push({
          id: item.id,
          dishId: item.dishId,
          dishVariantId: item.dishVariantId,
          quantity: item.quantity,
        });
      }
    }
    return becameRejected;
  }

  private tableStatusForOrderStatus(status: OrderStatus): TableStatus | null {
    switch (status) {
      case OrderStatus.sent_to_kitchen:
        return TableStatus.sent_to_kitchen;
      case OrderStatus.accepted_by_kitchen:
        return TableStatus.accepted;
      case OrderStatus.cooking:
        return TableStatus.cooking;
      case OrderStatus.ready:
        return TableStatus.ready;
      case OrderStatus.picked_up:
      case OrderStatus.served:
        return TableStatus.served;
      case OrderStatus.waiting_payment:
        return TableStatus.waiting_payment;
      case OrderStatus.paid:
      case OrderStatus.rejected:
      case OrderStatus.cancelled:
        return TableStatus.free;
      default:
        return null;
    }
  }

  private itemStatusForManualOrderStatus(status: OrderStatus): OrderItemStatus | null {
    switch (status) {
      case OrderStatus.sent_to_kitchen:
        return OrderItemStatus.new;
      case OrderStatus.accepted_by_kitchen:
        return OrderItemStatus.accepted;
      case OrderStatus.cooking:
        return OrderItemStatus.cooking;
      case OrderStatus.ready:
      case OrderStatus.picked_up:
        return OrderItemStatus.ready;
      case OrderStatus.served:
      case OrderStatus.waiting_payment:
        return OrderItemStatus.served;
      case OrderStatus.cancelled:
        return OrderItemStatus.cancelled;
      default:
        return null;
    }
  }

  private ensureNoPendingWaiterDecision(order: { requiresWaiterDecision: boolean }) {
    if (order.requiresWaiterDecision) {
      throw new BadRequestException(PARTIAL_REJECTION_PENDING_MESSAGE);
    }
  }

  private ensureAllActiveItemsServed(order: { items: { status: OrderItemStatus }[] }) {
    const activeItems = order.items.filter(
      (item) => item.status !== OrderItemStatus.rejected && item.status !== OrderItemStatus.cancelled,
    );
    const hasPendingItem = activeItems.some((item) => !PAYMENT_ALLOWED_ITEM_STATUSES.has(item.status));
    if (activeItems.length === 0 || hasPendingItem) {
      throw new BadRequestException('Нельзя оплатить заказ: есть неподанные блюда');
    }
  }

  /**
   * Станционный аналог: ожидание решения официанта блокирует только ту станцию,
   * где есть отказанная позиция. Другая станция работает независимо.
   */
  private ensureStationDecision(
    order: { requiresWaiterDecision: boolean; items: { prepStation: PrepStation; status: OrderItemStatus }[] },
    station: PrepStation,
  ) {
    if (
      order.requiresWaiterDecision &&
      order.items.some((it) => it.prepStation === station && it.status === OrderItemStatus.rejected)
    ) {
      throw new BadRequestException(PARTIAL_REJECTION_PENDING_MESSAGE);
    }
  }

  /** Локальная полночь — бизнес-день заказа (для дневной нумерации). */
  private businessDateOf(date = new Date()): Date {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  /** Следующий номер заказа в пределах бизнес-дня (каждый день начинается с №1). */
  private async nextOrderNumber(tx: Prisma.TransactionClient, businessDate: Date): Promise<string> {
    // Нумерация в пределах кафе (raw-запрос middleware не скоупит — фильтруем явно).
    const cafeId = getCafeId();
    // MAX + 1 должен выполняться последовательно. Без транзакционной блокировки
    // два параллельных заказа могут прочитать один MAX и получить одинаковый номер.
    const lockKey = `order-number:${cafeId ?? 'global'}:${businessDate.toISOString()}`;
    // pg_advisory_xact_lock() returns PostgreSQL `void`. Returning it directly
    // makes Prisma fail with P2010 while deserializing the raw-query result.
    // Keep the blocking lock call inside a subquery and expose only a supported
    // integer column to Prisma.
    await tx.$queryRaw<Array<{ locked: number }>>`
      SELECT 1::integer AS locked
      FROM (SELECT pg_advisory_xact_lock(hashtext(${lockKey}))) AS acquired_lock
    `;
    const result: any[] = cafeId
      ? await tx.$queryRaw`
          SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(order_number, '[^0-9]', '', 'g') AS INTEGER)), 0) as max_num
          FROM orders WHERE business_date = (${businessDate}::timestamptz AT TIME ZONE 'UTC') AND cafe_id = ${cafeId}
            AND order_number ~ '^№?[0-9]+$'`
      : await tx.$queryRaw`
          SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(order_number, '[^0-9]', '', 'g') AS INTEGER)), 0) as max_num
          FROM orders WHERE business_date = (${businessDate}::timestamptz AT TIME ZONE 'UTC')`;
    const max = Number(result[0]?.max_num || 0);
    return `№${max + 1}`;
  }

  /**
   * Номер, который касса дала заказу без интернета («№А5»): он уже напечатан на бегунке и чеке, поэтому остаётся.
   * Такой же номер другой кассы получает добавку.
   */
  private async offlineOrderNumber(tx: Prisma.TransactionClient, businessDate: Date, number: string): Promise<string> {
    const taken = await tx.order.findMany({ where: { cafeId: getCafeId(), businessDate, orderNumber: { startsWith: number } }, select: { orderNumber: true } });
    const numbers = new Set(taken.map(({ orderNumber }) => orderNumber));
    let free = number;
    for (let copy = 2; numbers.has(free); copy++) free = `${number}/${copy}`;
    return free;
  }

  private async getMutableOrder(orderId: string) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId }, include: { items: true, table: true } });
    if (!order) throw new NotFoundException('Заказ не найден');
    if (([OrderStatus.paid, OrderStatus.cancelled] as OrderStatus[]).includes(order.status)) {
      throw new BadRequestException('Заказ уже закрыт');
    }
    return order;
  }

  private async assertOwnedOrder(orderId: string, waiter: OrderActor) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Заказ не найден');
    if (!this.canWaiterAccessOrder(order, waiter)) {
      throw new ForbiddenException('Это не ваш заказ');
    }
    return order;
  }

  private canWaiterViewOrder(order: { waiterId: string | null; source: string }, waiter: OrderActor) {
    return this.canWaiterAccessOrder(order, waiter) || (order.source === 'qr' && order.waiterId === null);
  }

  /** A waiter works on his own orders; the till's cashier (who sees every order) works on any of them. */
  private canWaiterAccessOrder(order: { waiterId: string | null; source: string }, waiter: OrderActor) {
    return order.waiterId === orderActorId(waiter) || seesAllOrders(waiter);
  }

  // ---------- Действия со столом (закрыть / перенести / передать) ----------

  private async lockTables(tx: Prisma.TransactionClient, cafeId: string | null, ids: string[]) {
    await tx.$queryRaw`
      SELECT id FROM tables WHERE id IN (${Prisma.join(ids)}) AND cafe_id IS NOT DISTINCT FROM ${cafeId}
      ORDER BY id FOR UPDATE
    `;
  }

  private async updateOrderTable(tx: Prisma.TransactionClient, order: { source: string; tableId: string }, status: TableStatus) {
    if (!isOffsiteOrder(order.source)) await tx.table.update({ where: { id: order.tableId }, data: { status } });
  }

  private async updateTableAfterClosingCheck(
    tx: Prisma.TransactionClient, order: { id: string; tableId: string; cafeId: string | null; source: string },
  ) {
    if (isOffsiteOrder(order.source)) return;
    // Two sibling checks can be paid concurrently. Take the table lock before
    // reading the other checks so the second payment observes the first one.
    await this.lockTables(tx, order.cafeId, [order.tableId]);
    const other = await tx.order.findFirst({
      where: { tableId: order.tableId, id: { not: order.id }, source: { notIn: [...OFFSITE_SOURCES] }, status: { in: ACTIVE_ORDER_STATUSES } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { status: true },
    });
    const status = other ? this.tableStatusForOrderStatus(other.status) ?? TableStatus.sent_to_kitchen : TableStatus.free;
    await tx.table.update({ where: { id: order.tableId }, data: { status } });
  }

  /** Активный заказ стола (если есть). */
  private activeOrderForTable(tableId: string, tx: Prisma.TransactionClient = this.prisma) {
    return tx.order.findFirst({
      where: { tableId, source: { notIn: [...OFFSITE_SOURCES] }, status: { in: ACTIVE_ORDER_STATUSES } },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async lockTableChecks(tx: Prisma.TransactionClient, tableId: string) {
    const find = () => tx.order.findMany({
      where: { tableId, source: { notIn: [...OFFSITE_SOURCES] }, status: { in: ACTIVE_ORDER_STATUSES } }, orderBy: { id: 'asc' },
    });
    const orders = await find();
    for (const { id } of orders) await lockOrder(tx, id);
    const current = await find();
    if (current.length !== orders.length || current.some(({ id }, index) => id !== orders[index].id)) {
      throw new ConflictException('Чеки стола изменились. Обновите стол и повторите действие');
    }
    return current;
  }

  /** Закрыть стол — сделать его свободным. Нельзя при незавершённом заказе. */
  async closeTable(tableId: string, actor: AuditActor) {
    const table = await this.prisma.table.findUnique({ where: { id: tableId } });
    if (!table) throw new NotFoundException('Стол не найден');

    const active = await this.activeOrderForTable(tableId);
    if (active) {
      throw new BadRequestException(
        'У этого стола есть активный заказ. Завершите или оплатите заказ перед закрытием стола.',
      );
    }

    const prevStatus = table.status;
    const updated = await this.prisma.table.update({
      where: { id: tableId },
      data: { status: TableStatus.free },
    });
    this.emitTableStatus(updated.id, updated.number, TableStatus.free, updated.hallId);

    // Визит завершён: закрываем QR-сессии стола, чтобы гости (в т.ч. ушедшие домой
    // с открытой вкладкой) больше не могли заказывать до нового визита.
    const closedSessions = await this.prisma.qrTableSession.updateMany({
      where: { tableId, status: { in: ['draft', 'submitted'] } },
      data: { status: 'closed' },
    });
    if (closedSessions.count > 0) {
      this.events.emitToQrTable(tableId, SERVER_EVENTS.QR_SESSION_CLOSED, { tableId });
    }

    await this.audit.log({
      actor,
      actionType: AuditAction.TABLE_CLOSED,
      entityType: AuditEntity.TABLE,
      entityId: table.id,
      tableId: table.id,
      description: `${actor.name ?? 'Сотрудник'} закрыл стол ${table.number}`,
      oldValue: { status: prevStatus },
      newValue: { status: TableStatus.free },
      metadata: { tableNumber: table.number },
    });
    return updated;
  }

  /** Перенести активный заказ на другой (свободный) стол. */
  async moveTable(sourceTableId: string, targetTableId: string, actor: AuditActor) {
    if (sourceTableId === targetTableId) {
      throw new BadRequestException('Нельзя перенести заказ на тот же стол');
    }
    const [source, target] = await Promise.all([
      this.prisma.table.findUnique({ where: { id: sourceTableId } }),
      this.prisma.table.findUnique({ where: { id: targetTableId } }),
    ]);
    if (!source) throw new NotFoundException('Исходный стол не найден');
    if (!target) throw new NotFoundException('Целевой стол не найден');
    if (!target.isActive) throw new BadRequestException('Целевой стол отключён');

    const moved = await this.prisma.$transaction(async (tx) => {
      const orders = await this.lockTableChecks(tx, sourceTableId);
      if (!orders.length) throw new BadRequestException('У стола нет активного заказа для переноса');
      if (actor.role === Role.WAITER && orders.some((order) => !this.canWaiterAccessOrder(order, actor))) {
        throw new ForbiddenException('Это не ваш заказ');
      }
      await this.lockTables(tx, source.cafeId, [sourceTableId, targetTableId]);
      if (await this.activeOrderForTable(targetTableId, tx)) throw new BadRequestException('Целевой стол занят');
      const from = await tx.table.findUniqueOrThrow({ where: { id: sourceTableId }, select: { status: true } });
      await tx.table.update({ where: { id: targetTableId }, data: { status: from.status } });
      await tx.table.update({ where: { id: sourceTableId }, data: { status: TableStatus.free } });
      const ids = orders.map(({ id }) => id);
      await tx.order.updateMany({ where: { id: { in: ids } }, data: { tableId: targetTableId } });
      return tx.order.findMany({
        where: { id: { in: ids } }, include: orderInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
    });
    const [updated] = moved;

    this.emitTableStatus(source.id, source.number, TableStatus.free, source.hallId);
    this.emitTableStatus(target.id, target.number, updated.table.status, target.hallId);
    for (const order of moved) this.emitStatusChanged(order);
    // Уведомление о переносе показывается локально на фронте у инициатора.

    await this.audit.log({
      actor,
      actionType: AuditAction.TABLE_MOVED,
      entityType: AuditEntity.ORDER,
      entityId: updated.id,
      orderId: updated.id,
      tableId: targetTableId,
      description: `${actor.name ?? 'Сотрудник'} перенёс заказ ${updated.orderNumber} со стола ${source.number} на стол ${target.number}`,
      oldValue: { tableId: sourceTableId, tableNumber: source.number },
      newValue: { tableId: targetTableId, tableNumber: target.number },
      metadata: {
        fromTableNumber: source.number,
        toTableNumber: target.number,
        orderNumber: updated.orderNumber,
        orderIds: moved.map(({ id }) => id),
        amount: Number(updated.finalAmount),
      },
    });
    return updated;
  }

  /** Передать стол (активный заказ) другому официанту. */
  async transferTable(sourceTableId: string, waiterId: string, actor: AuditActor) {
    const byUserId = actor.id;
    const waiter = await this.prisma.user.findUnique({ where: { id: waiterId }, include: { position: true } });
    if (!waiter || !resolveUserPermissions(waiter).terminalAccess || !waiter.isActive) {
      throw new BadRequestException('Официант недоступен');
    }
    const { assigned, previousWaiters } = await this.prisma.$transaction(async (db) => {
      const orders = await this.lockTableChecks(db, sourceTableId);
      if (!orders.length) throw new BadRequestException('У стола нет активного заказа для передачи');
      if (actor.role === Role.WAITER && orders.some((order) => !this.canWaiterAccessOrder(order, actor))) {
        throw new ForbiddenException('Это не ваш заказ');
      }
      if (orders.every((order) => waiterId === order.waiterId)) {
        throw new BadRequestException('Стол уже закреплён за этим официантом');
      }
      const shift = await this.shifts.shiftForTerminalOrder(waiterId, db);
      const ids = orders.map(({ id }) => id);
      const uncaptured = new Map<string, string[]>();
      for (const order of orders) {
        if (order.payrollOpenedById) continue;
        const previousOwner = order.waiterId ?? waiterId;
        const list = uncaptured.get(previousOwner) ?? [];
        list.push(order.id);
        uncaptured.set(previousOwner, list);
      }
      for (const [opener, orderIds] of uncaptured) {
        await db.order.updateMany({ where: { id: { in: orderIds }, payrollOpenedById: null },
          data: { payrollOpenedById: opener } });
      }
      await db.order.updateMany({ where: { id: { in: ids } }, data: { waiterId, waiterShiftId: shift?.id ?? null } });
      const assigned = await db.order.findMany({ where: { id: { in: ids } }, include: orderInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      return { assigned, previousWaiters: new Map(orders.map(({ id, waiterId }) => [id, waiterId])) };
    });
    const [updated] = assigned;
    const fromWaiterId = previousWaiters.get(updated.id);

    // История передачи (ТЗ §18 — audit log). fromWaiterId не null: метод доступен только
    // владельцу заказа-официанту (QR-заказ без официанта сюда не дойдёт).
    const fromWaiter = fromWaiterId
      ? await this.prisma.user.findUnique({ where: { id: fromWaiterId }, select: { name: true } })
      : null;
    await this.audit.log({
      actor,
      actionType: AuditAction.TABLE_TRANSFERRED,
      entityType: AuditEntity.ORDER,
      entityId: updated.id,
      orderId: updated.id,
      tableId: sourceTableId,
      description: `${actor.name ?? 'Сотрудник'} передал стол ${updated.table.number} официанту ${waiter.name}`,
      oldValue: { waiterId: fromWaiterId ?? null, waiterName: fromWaiter?.name },
      newValue: { waiterId, waiterName: waiter.name },
      metadata: {
        tableNumber: updated.table.number,
        orderNumber: updated.orderNumber,
        orderIds: assigned.map(({ id }) => id),
        fromWaiterName: fromWaiter?.name,
        toWaiterName: waiter.name,
      },
    });

    for (const order of assigned) this.emitStatusChanged(order);
    this.notifyWaiter(waiterId, `Вам передан стол №${updated.table.number}`, updated, 'info');
    // Бывшему официанту — только если передачу сделал не он сам (напр. админ).
    for (const previousId of new Set(previousWaiters.values())) {
      if (!previousId || previousId === waiterId || previousId === byUserId) continue;
      this.notifyWaiter(
        previousId,
        `Стол №${updated.table.number} передан официанту ${waiter.name}`,
        updated,
        'info',
      );
    }
    return updated;
  }

  /** Сотрудники, которые сейчас могут принимать заказы на кассе. */
  async availableWaiters() {
    const employees = await this.prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true, name: true, role: true, permissions: true,
        position: { select: { role: true, permissions: true, isStarter: true } },
        waiterShifts: { where: { status: WaiterShiftStatus.active }, select: { id: true }, take: 1 },
      },
      orderBy: { name: 'asc' },
    });
    return employees.filter((employee) => {
      const permissions = resolveUserPermissions(employee);
      return permissions.terminalAccess && (permissions.workShiftRequired === false || employee.waiterShifts.length > 0);
    }).map(({ id, name }) => ({ id, name }));
  }

  // ---------- Real-time helpers ----------

  private isUniqueConstraintError(err: unknown) {
    return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
  }

  private isTableFamilyConstraintError(err: unknown) {
    return err instanceof Error && err.message.includes('orders_one_active_family_per_table');
  }

  private emitStatusChanged(
    order: { waiterId: string | null } & Record<string, unknown>,
    voice?: {
      waiterText?: string;
      suppressWaiter?: boolean;
      byStation?: Record<PrepStation, string | null>;
      suppressStations?: Record<PrepStation, boolean>;
    },
  ) {
    // Полная отмена/отказ — добавляем озвучку «Заказ номер … отменён» (ТЗ §4).
    const status = order.status as OrderStatus | undefined;
    let payload = order;
    if (offlineWork()?.quiet) payload = { ...order, voice: { suppressWaiter: true } };
    else if (status === OrderStatus.cancelled || status === OrderStatus.rejected) {
      payload = {
        ...order,
        voice: {
          text: buildCancelText({ orderNumber: String(order.orderNumber) }),
          ...voice,
        },
      };
    } else if (voice) {
      payload = { ...order, voice: { ...(order.voice as Record<string, unknown> | undefined), ...voice } };
    }
    // The order's waiter (a QR order may have none) and the till's cashiers who see every order.
    this.events.emitToOrderWatchers(order.waiterId, SERVER_EVENTS.ORDER_STATUS_CHANGED, payload);
    this.events.emitToKitchen(SERVER_EVENTS.ORDER_STATUS_CHANGED, payload);
    this.events.emitToAdmin(SERVER_EVENTS.ORDER_STATUS_CHANGED, payload);
    // Station announcements (including item/order cancellation) must also arrive
    // while native JS is suspended. Match the same station suppression as PWA voice.
    const stationVoice = payload.voice as {
      text?: string; byStation?: Record<PrepStation, string | null>;
      suppressStations?: Record<PrepStation, boolean>;
    } | undefined;
    const changedAt = order.updatedAt instanceof Date ? order.updatedAt.toISOString() : String(order.updatedAt ?? '');
    const candidateStations = Array.isArray(order.items) ? stationIds(order.items) : [PrepStation.kitchen, PrepStation.bar];
    const updates = new Map(candidateStations.flatMap((station) => {
      const message = stationVoice?.byStation ? stationVoice.byStation[station] : stationVoice?.text;
      return message && !stationVoice?.suppressStations?.[station] ? [[station, message] as const] : [];
    }));
    for (const { role, station, url, prepStation } of stationPushTargets(new Set(updates.keys()))) {
      void this.push.notifyRole(role, {
        title: 'Обновление заказа', body: updates.get(station)!, type: 'info', channel: 'kitchen',
        notificationId: `kitchen-status:${String(order.id)}:${changedAt}:${station}`,
        orderId: String(order.id), orderNumber: String(order.orderNumber), url,
      }, typeof order.cafeId === 'string' ? order.cafeId : undefined, prepStation);
    }
    // Гости QR-меню стола видят смену статуса своего заказа.
    if (order.source === 'qr' && typeof order.tableId === 'string') {
      this.events.emitToQrTable(order.tableId as string, SERVER_EVENTS.QR_ORDER_STATUS_CHANGED, {
        tableId: order.tableId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
      });
    }
  }

  private emitTableStatus(id: string, number: number, status: TableStatus, hallId: string) {
    if (number !== 0) this.events.emitBroadcast(SERVER_EVENTS.TABLE_STATUS_CHANGED, { id, number, status, hallId });
  }

  private notifyWaiter(
    waiterId: string | null | undefined,
    message: string,
    order: { id: string; orderNumber: string },
    type: 'info' | 'success' | 'error' = 'info',
  ) {
    // QR-заказ может быть без официанта — уведомлять некого.
    if (!waiterId) return;
    const payload = {
      notificationId: randomUUID(),
      message,
      type,
      orderId: order.id,
      orderNumber: order.orderNumber,
      at: new Date().toISOString(),
    };
    this.events.emitToWaiter(waiterId, SERVER_EVENTS.NOTIFICATION_NEW, {
      ...payload,
    });
    void this.push.notifyWaiter(waiterId, {
      title: 'EDU POS',
      body: message,
      type,
      orderId: order.id,
      orderNumber: order.orderNumber,
      url: '/waiter',
      notificationId: payload.notificationId,
      at: payload.at,
    });
  }

  private async notifyKitchenNewOrder(order: {
    id: string;
    updatedAt?: Date;
    orderNumber: string;
    source?: string;
    cafeId?: string | null;
    table: { number: number };
    items?: { prepStation: PrepStation }[];
  }) {
    // Цех без планшета узнаёт о заказе из бегунка: уведомлять там некого.
    const paper = await ticketOnlyStations(this.prisma, order.cafeId);
    const stations = new Set((order.items ? stationIds(order.items) : [PrepStation.kitchen]).filter((station) => !paper.has(station)));
    const payload = {
      title: 'EDU POS',
      notificationId: `kitchen:${order.id}:${order.updatedAt?.toISOString() ?? randomUUID()}`,
      body:
        order.source === 'delivery'
          ? `Новый заказ доставки ${order.orderNumber}`
          : `Новый заказ ${order.orderNumber} · Стол ${order.table.number}`,
      type: 'info' as const,
      orderId: order.id,
      orderNumber: order.orderNumber,
      channel: 'kitchen' as const,
    };
    return Promise.all(stationPushTargets(stations).map(({ role, url, prepStation }) =>
      this.push.notifyRole(role, { ...payload, url }, order.cafeId, prepStation),
    ));
  }
}
