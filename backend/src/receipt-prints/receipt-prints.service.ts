import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma, ReceiptPrintStatus, ReceiptPrintType, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../realtime/events.gateway';
import { SERVER_EVENTS } from '../realtime/events';
import { isOffsiteOrder, offsiteLabel } from '../orders/order-fulfillment';
import { FiscalService } from '../fiscal/fiscal.service';
import { PaymentsService } from '../payments/payments.service';
import { SettingsService } from '../settings/settings.service';
import type { AuditActor } from '../audit/audit.service';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import type { EmployeePermissions } from '../common/permissions';
import { seesAllOrders } from '../common/workspace-access';
import { PushService } from '../push/push.service';
import { lockOrder } from '../orders/order-lock';
import { resolveRegister } from '../cash-registers/cash-registers';
import { RECEIPT_REQUEST_TTL_MS } from './receipt-print-access';
import { assertWaiterCanReprint } from '../orders/waiter-requests';
import { buildReceiptDocument } from './receipt-document';

const withWaiter = {
  waiter: { select: { id: true, name: true } },
  order: { select: { source: true } },
} satisfies Prisma.ReceiptPrintRequestInclude;

type RequestWithWaiter = Prisma.ReceiptPrintRequestGetPayload<{ include: typeof withWaiter }>;
type PrintableOrder = Prisma.OrderGetPayload<{
  include: {
    table: { select: { number: true } };
    waiter: { select: { id: true; name: true } };
  };
}>;
const PRINTABLE_ORDER_TTL_MS = 24 * 60 * 60 * 1000;
/** Automatic printing takes only fresh requests: older ones were surely handled at the till while it was off. */
const STATION_REQUEST_WINDOW_MS = 15 * 60 * 1000;
/** Whoever took a request for longer than this without a word has lost it: the waiter's next press starts it anew. */
const LOST_REQUEST_MS = 3 * 60 * 1000;
const PRELIMINARY_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.sent_to_kitchen,
  OrderStatus.accepted_by_kitchen,
  OrderStatus.cooking,
  OrderStatus.ready,
  OrderStatus.picked_up,
  OrderStatus.served,
  OrderStatus.waiting_payment,
  OrderStatus.partially_rejected,
];

const UNITS = ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const TEENS = [
  'десять',
  'одиннадцать',
  'двенадцать',
  'тринадцать',
  'четырнадцать',
  'пятнадцать',
  'шестнадцать',
  'семнадцать',
  'восемнадцать',
  'девятнадцать',
];
const TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];

function numberToWordsRu(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1000) return String(n);
  if (n === 0) return UNITS[0];
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(HUNDREDS[h]);
  if (rest >= 10 && rest < 20) {
    parts.push(TEENS[rest - 10]);
  } else {
    const t = Math.floor(rest / 10);
    const u = rest % 10;
    if (t) parts.push(TENS[t]);
    if (u) parts.push(UNITS[u]);
  }
  return parts.join(' ');
}

function tableNumberVoice(value: number): string {
  return Number.isInteger(value) ? numberToWordsRu(value) : String(value);
}

@Injectable()
export class ReceiptPrintsService {
  constructor(
    private prisma: PrismaService,
    private events: EventsGateway,
    private fiscal: FiscalService,
    private push: PushService,
    private payments: PaymentsService,
    private settings: SettingsService,
  ) {}

  private serialize(r: RequestWithWaiter) {
    return {
      id: r.id,
      source: 'request',
      priority: true,
      orderId: r.orderId,
      orderNumber: r.orderNumber,
      orderSource: r.order.source,
      tableNumber: r.tableNumber,
      type: r.type,
      waiterId: r.waiterId,
      waiterName: r.waiter?.name ?? '',
      amount: String(r.amount),
      status: r.status,
      // Who took it: the print station finds the requests it took but did not finish.
      decidedById: r.decidedById,
      createdAt: r.createdAt.toISOString(),
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    };
  }

  private withRequestVoice(dto: ReturnType<ReceiptPrintsService['serialize']>) {
    const documentName = dto.type === ReceiptPrintType.preliminary ? 'счёта' : 'чека';
    const place = isOffsiteOrder(dto.orderSource) ? offsiteLabel(dto.orderSource) : `Стол номер ${tableNumberVoice(dto.tableNumber)}`;
    return { ...dto, voice: { text: `Заявка на печать ${documentName}. ${place}. ${dto.waiterName.replace(/\.$/, '')}.` } };
  }

  private serializeOrder(order: PrintableOrder) {
    const type =
      order.status === OrderStatus.paid ? ReceiptPrintType.receipt : ReceiptPrintType.preliminary;
    return {
      id: `order:${type}:${order.id}`,
      source: 'order',
      priority: false,
      orderId: order.id,
      orderNumber: order.orderNumber,
      orderSource: order.source,
      tableNumber: order.table.number,
      type,
      waiterId: order.waiterId,
      waiterName: order.waiter?.name ?? '',
      amount: String(order.finalAmount),
      status: null,
      createdAt: order.createdAt.toISOString(),
      decidedAt: null,
    };
  }

  private async purgeExpired() {
    const cutoff = new Date(Date.now() - RECEIPT_REQUEST_TTL_MS);
    await this.prisma.receiptPrintRequest.deleteMany({
      where: {
        createdAt: { lt: cutoff },
      },
    });
  }

  /** Официант просит напечатать счёт или чек. Заявка уходит на кассу: она печатает сама либо ждёт кассира. */
  async create(
    actor: AuditActor & { permissions?: EmployeePermissions },
    orderId: string,
    type: ReceiptPrintType = ReceiptPrintType.receipt,
  ) {
    await this.purgeExpired();

    const { request, created } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { table: { select: { number: true } } },
      });
      // The till's cashier asks for anyone's check: the request, and its answer, are then the cashier's own.
      const anyOrder = seesAllOrders(actor);
      const foreign = actor.role === Role.WAITER && order.waiterId !== actor.id;
      if (foreign && !anyOrder) {
        throw new ForbiddenException('Это не ваш заказ');
      }
      const waiterId = foreign ? actor.id : order.waiterId;
      if (!waiterId) {
        throw new BadRequestException('У заказа нет официанта: напечатайте на кассе');
      }
      if (type === ReceiptPrintType.receipt && order.status !== OrderStatus.paid) {
        throw new BadRequestException('Чек можно запросить после оплаты');
      }
      if (type === ReceiptPrintType.receipt && actor.role === Role.WAITER && !anyOrder) {
        await assertWaiterCanReprint(tx, actor.id, orderId);
      }
      // The till may ask for the bill of a paid order again, as whoever prints directly may.
      const billAgain = anyOrder && order.status === OrderStatus.paid;
      if (type === ReceiptPrintType.preliminary && !billAgain && !PRELIMINARY_ORDER_STATUSES.includes(order.status) && order.status !== OrderStatus.draft) {
        throw new BadRequestException('Счёт доступен для открытого заказа');
      }
      const existing = await tx.receiptPrintRequest.findFirst({
        where: { orderId, type, status: { in: [ReceiptPrintStatus.pending, ReceiptPrintStatus.approved] } },
        orderBy: { createdAt: 'asc' },
        include: withWaiter,
      });
      // The answer goes to whoever asked: a second person would wait for it in vain.
      if (existing && actor.role === Role.WAITER && existing.waiterId !== actor.id) {
        throw new BadRequestException(`Печать уже запросил сотрудник ${existing.waiter?.name ?? ''}`.trim());
      }
      if (existing?.status === ReceiptPrintStatus.approved && existing.decidedAt && existing.decidedAt.getTime() < Date.now() - LOST_REQUEST_MS) {
        const request = await tx.receiptPrintRequest.update({
          where: { id: existing.id }, include: withWaiter,
          data: { status: ReceiptPrintStatus.pending, decidedById: null, decidedAt: null, amount: order.finalAmount, createdAt: new Date() },
        });
        return { request, created: true };
      }
      if (existing) return { request: existing, created: false };

      const request = await tx.receiptPrintRequest.create({
        data: {
          orderId,
          waiterId,
          tableNumber: order.table.number,
          orderNumber: order.orderNumber,
          amount: order.finalAmount,
          type,
          status: ReceiptPrintStatus.pending,
        },
        include: withWaiter,
      });
      return { request, created: true };
    });
    if (!created) return this.serialize(request);
    const dto = this.withRequestVoice(this.serialize(request));
    this.events.emitToReceiptPrinters(SERVER_EVENTS.RECEIPT_PRINT_REQUEST_CREATED, dto);
    return dto;
  }

  /** Заявки всегда в приоритете. Остальные документы зависят от режима заведения; `requestsOnly` их не берёт. */
  async listPending(terminalId?: string, requestsOnly = false) {
    await this.purgeExpired();

    const printableCutoff = new Date(Date.now() - PRINTABLE_ORDER_TTL_MS);

    const [requests, settings] = await Promise.all([
      this.prisma.receiptPrintRequest.findMany({
        where: { OR: [
          { status: ReceiptPrintStatus.pending },
          { status: ReceiptPrintStatus.approved, decidedById: terminalId },
        ] },
        orderBy: { createdAt: 'asc' },
        include: withWaiter,
      }),
      this.prisma.settings.findFirst({ select: { receiptPrintRequestsOnly: true } }),
    ]);
    const asked = requests.map((request) => this.withRequestVoice(this.serialize(request)));
    if (requestsOnly || settings?.receiptPrintRequestsOnly) return asked;

    const orders = await this.prisma.order.findMany({
      where: {
        waiterId: terminalId,
        OR: [
          { status: { in: PRELIMINARY_ORDER_STATUSES }, updatedAt: { gte: printableCutoff } },
          { status: OrderStatus.paid, closedAt: { gte: printableCutoff } },
          { status: OrderStatus.paid, closedAt: null, updatedAt: { gte: printableCutoff } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        table: { select: { number: true } },
        waiter: { select: { id: true, name: true } },
      },
    });

    const activeRequestKeys = new Set(requests.map((r) => `${r.orderId}:${r.type}`));
    const printableOrders = orders.filter((order) => {
      const type =
        order.status === OrderStatus.paid ? ReceiptPrintType.receipt : ReceiptPrintType.preliminary;
      return !activeRequestKeys.has(`${order.id}:${type}`);
    });

    return [
      ...asked,
      ...printableOrders.map((order) => this.serializeOrder(order)),
    ];
  }

  /**
   * Всё, что нужно кассе и программе печати для Windows за один опрос: заведение, касса автопечати и свежие заявки.
   * `till` — касса, за которой стоит это устройство: касса печатает сама, только если выбрана именно она.
   * Касса не выбрана — автопечать выключена, заявки ждут кассира.
   */
  async station(actor: AuthUser) {
    const settings = await this.settings.ensure();
    const register = await this.settings.receiptPrintRegister(settings);
    const cafeId = settings.cafeId;
    const till = cafeId ? await resolveRegister(this.prisma, cafeId, actor.registerId) : null;
    const requests = register ? await this.prisma.receiptPrintRequest.findMany({
      where: { status: ReceiptPrintStatus.pending, createdAt: { gte: new Date(Date.now() - STATION_REQUEST_WINDOW_MS) } },
      orderBy: { createdAt: 'asc' },
      include: withWaiter,
    }) : [];
    return {
      cafeName: settings.cafeName,
      employee: { id: actor.id, name: actor.name },
      register,
      till: till && { id: till.id, number: till.number, name: till.name },
      requests: requests.map((request) => this.serialize(request)),
    };
  }

  /** «Печатать сразу» прямо на кассе: автопечать переходит к кассе этого устройства или выключается. Решает владелец. */
  async setAutomatic(actor: AuthUser, enabled: boolean) {
    const { cafeId } = await this.settings.ensure();
    if (!cafeId) throw new ForbiddenException('Кафе не выбрано');
    const till = enabled ? await resolveRegister(this.prisma, cafeId, actor.registerId) : null;
    await this.settings.update({ receiptPrintRegisterId: till?.id ?? null }, { ...actor, role: actor.identityRole ?? actor.role });
    return this.station(actor);
  }

  /**
   * Готовый документ принятой заявки для кассы и программы печати. Чек сначала пробивается на ККМ, если она подключена;
   * ошибка ККМ печать не останавливает: выходит товарный чек, а программа показывает предупреждение.
   */
  async document(actor: AuthUser, id: string) {
    const request = await this.prisma.receiptPrintRequest.findUnique({ where: { id } });
    if (!request) throw new NotFoundException('Заявка не найдена или устарела');
    if (request.decidedById !== actor.id) throw new ForbiddenException('Заявку обрабатывает другой сотрудник');
    if (request.status !== ReceiptPrintStatus.approved) throw new BadRequestException('Заявка уже обработана или недоступна');

    const receipt = await this.payments.receipt(actor, request.orderId, { requestId: id });
    if (request.type === ReceiptPrintType.preliminary) return { ...buildReceiptDocument(receipt, { preliminary: true }), warning: null };
    let warning: string | null = null;
    const fiscal = await this.fiscal.fiscalizeOrder(request.orderId).catch((error: unknown) => {
      warning = `ККМ недоступна: ${error instanceof Error ? error.message : 'неизвестная ошибка'}`;
      return null;
    });
    if (fiscal && !fiscal.success) warning = `ККМ вернула ошибку: ${fiscal.error ?? 'неизвестная ошибка'}`;
    return { ...buildReceiptDocument(receipt, { fiscal }), warning };
  }

  /** Касса взяла заявку: теперь её печатает только она. */
  async approve(actor: AuditActor, id: string) {
    await this.purgeExpired();
    const updated = await this.decidePending(actor.id, id, ReceiptPrintStatus.approved);
    const dto = this.serialize(updated);

    this.events.emitToWaiter(updated.waiterId, SERVER_EVENTS.RECEIPT_PRINT_REQUEST_APPROVED, dto);
    this.events.emitToReceiptPrinters(SERVER_EVENTS.RECEIPT_PRINT_REQUEST_APPROVED, dto);
    return dto;
  }

  /** Бумага не вышла: заявка снова ждёт, её напечатает кассир или другая касса. */
  async release(actor: AuditActor, id: string) {
    const { count } = await this.prisma.receiptPrintRequest.updateMany({
      where: { id, status: ReceiptPrintStatus.approved, decidedById: actor.id },
      data: { status: ReceiptPrintStatus.pending, decidedById: null, decidedAt: null },
    });
    if (!count) throw new BadRequestException('Заявка уже обработана или недоступна');
    const dto = this.withRequestVoice(this.serialize(await this.prisma.receiptPrintRequest.findUniqueOrThrow({ where: { id }, include: withWaiter })));
    this.events.emitToReceiptPrinters(SERVER_EVENTS.RECEIPT_PRINT_REQUEST_CREATED, dto);
    return dto;
  }

  /** Касса подтвердила: бумага вышла. */
  async markPrinted(actor: AuditActor, id: string) {
    await this.purgeExpired();
    const request = await this.prisma.receiptPrintRequest.findUnique({ where: { id } });
    if (!request) throw new NotFoundException('Заявка не найдена');
    if (actor.role === Role.WAITER && request.decidedById !== actor.id) {
      throw new ForbiddenException('Заявку обрабатывает другой сотрудник');
    }
    if (request.status === ReceiptPrintStatus.printed) {
      const printed = await this.prisma.receiptPrintRequest.findUniqueOrThrow({ where: { id }, include: withWaiter });
      return this.serialize(printed);
    }
    if (request.status !== ReceiptPrintStatus.approved) {
      throw new BadRequestException('Заявка ещё не подтверждена');
    }

    const result = await this.prisma.receiptPrintRequest.updateMany({
      where: { id, status: ReceiptPrintStatus.approved },
      data: {
        status: ReceiptPrintStatus.printed,
        decidedById: request.decidedById ?? actor.id,
        decidedAt: request.decidedAt ?? new Date(),
      },
    });
    const updated = await this.prisma.receiptPrintRequest.findUniqueOrThrow({ where: { id }, include: withWaiter });
    const dto = this.serialize(updated);
    if (!result.count) return dto;

    // ККМ: финальный (товарный) чек пробивается фискально, если подключён провайдер.
    // Предчек (preliminary) не фискализируется. Ошибка ККМ не блокирует flow печати —
    // FiscalService сам пишет результат/ошибку в заказ и при выключенной ККМ ничего не делает.
    if (request.type === ReceiptPrintType.receipt) {
      this.fiscal.fiscalizeOrder(request.orderId).catch(() => undefined);
    }

    this.events.emitToWaiter(request.waiterId, SERVER_EVENTS.RECEIPT_PRINT_REQUEST_PRINTED, dto);
    this.events.emitToReceiptPrinters(SERVER_EVENTS.RECEIPT_PRINT_REQUEST_PRINTED, dto);
    const label = dto.type === ReceiptPrintType.preliminary ? 'Счёт' : 'Чек';
    void this.push.notifyWaiter(request.waiterId, {
      title: 'Печать завершена', body: `${label} ${dto.orderNumber} распечатан. Заберите ${label.toLowerCase()}.`,
      orderId: dto.orderId, orderNumber: dto.orderNumber, type: 'success', channel: 'payments',
      notificationId: `receipt:${dto.id}:printed`, url: '/waiter',
    });
    return dto;
  }

  /** Кассир отклоняет заявку: чек не печатается → статус rejected. */
  async reject(actor: AuditActor, id: string) {
    await this.purgeExpired();
    const updated = await this.decidePending(actor.id, id, ReceiptPrintStatus.rejected);
    const dto = this.serialize(updated);

    this.events.emitToWaiter(updated.waiterId, SERVER_EVENTS.RECEIPT_PRINT_REQUEST_REJECTED, dto);
    this.events.emitToReceiptPrinters(SERVER_EVENTS.RECEIPT_PRINT_REQUEST_REJECTED, dto);
    void this.push.notifyWaiter(updated.waiterId, {
      title: 'Печать отклонена', body: `Касса отклонила печать ${dto.type === ReceiptPrintType.preliminary ? 'счёта' : 'чека'} ${dto.orderNumber}`,
      orderId: dto.orderId, orderNumber: dto.orderNumber, type: 'error', channel: 'payments',
      notificationId: `receipt:${dto.id}:rejected`, url: '/waiter',
    });
    return dto;
  }

  private async decidePending(actorId: string, id: string, status: ReceiptPrintStatus) {
    try {
      return await this.prisma.receiptPrintRequest.update({
        where: { id, status: ReceiptPrintStatus.pending },
        data: { status, decidedById: actorId, decidedAt: new Date() },
        include: withWaiter,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new BadRequestException('Заявка уже обработана или недоступна');
      }
      throw error;
    }
  }
}
