import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { OrderItemStatus, PaymentMethod } from '@prisma/client';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { CashShiftsService } from '../cash-shifts/cash-shifts.module';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { runOffline, type OfflineWork, type SoldDish } from '../common/offline-work';
import { DishesService } from '../dishes/dishes.service';
import type { CreateOrderItemDto } from '../orders/dto/create-order.dto';
import { tellTicketLines } from '../kitchen/kitchen-ticket-lines';
import { OrdersService } from '../orders/orders.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import type { OfflineCashShiftDto, OfflineItemDto, OfflineOperationDto, OfflineOrderDto } from './till-offline.dto';

const DONE = 'till_offline';
const KEPT_MS = 30 * 24 * 60 * 60_000;
const ENDS: readonly string[] = ['served', 'pay', 'cancel'];

/**
 * The till without the internet: what it takes along to be able to work, and the orders it brings when the internet is back.
 * An order comes with everything that was done to it, in turn; each step goes through the same service as a step made
 * online and is recorded once, however many times the till sends it.
 */
@Injectable()
export class TillOfflineService {
  constructor(
    private readonly prisma: PrismaService, private readonly auth: AuthService, private readonly strategy: JwtStrategy, private readonly orders: OrdersService,
    private readonly payments: PaymentsService, private readonly cashShifts: CashShiftsService, private readonly dishes: DishesService,
    private readonly settings: SettingsService, private readonly audit: AuditService,
  ) {}

  async supplies(user: AuthUser) {
    const cafe = await this.settings.ensure();
    return {
      cafeId: user.cafeId,
      pass: await this.auth.issueOfflinePass(user),
      modifiers: await this.dishes.allModifiers(),
      receipt: {
        receiptLanguage: cafe.receiptLanguage, receiptPrintCafeName: cafe.receiptPrintCafeName, receiptPrintAddress: cafe.receiptPrintAddress,
        receiptPrintPhone: cafe.receiptPrintPhone, receiptPrintComment: cafe.receiptPrintComment,
        receiptLogoData: cafe.receiptPrintLogo ? cafe.receiptLogoData ?? cafe.logoData : null,
        cafeName: cafe.cafeName, address: cafe.address, phone: cafe.phone, phone2: cafe.phone2, instagram: cafe.instagram, website: cafe.website,
        thanks: cafe.receiptText,
      },
    };
  }

  /** What was refused stops the order: the next steps rest on it, and the till shows the reason to the cashier. */
  async order(sender: AuthUser, { orderId, operations }: OfflineOrderDto) {
    let done = 0;
    let refusal: { status: number; message: string } | null = null;
    for (const operation of operations) {
      try {
        await this.once(sender, orderId, operation, operations);
        done++;
      } catch (error) {
        if (!(error instanceof HttpException) || error.getStatus() >= 500) throw error;
        refusal = { status: error.getStatus(), message: this.reason(error) };
        break;
      }
    }
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true } });
    return { done, refusal, order: order && await this.orders.findById(orderId) };
  }

  async openCashShift(sender: AuthUser, { pass, at, amount }: OfflineCashShiftDto) {
    const actor = await this.employee(sender, pass);
    await runOffline(this.work(at), () => this.cashShifts.open(actor.cafeId!, actor.id, amount, actor.workspace, actor.registerId)).catch((error: unknown) => {
      // Sent again, or opened at another computer of the same till: the drawer has its shift.
      if (!(error instanceof ConflictException)) throw error;
    });
    return { ok: true };
  }

  private async once(sender: AuthUser, orderId: string, operation: OfflineOperationDto, all: OfflineOperationDto[]) {
    const key = { type_idempotencyKey: { type: DONE, idempotencyKey: operation.id } };
    if (await this.prisma.orderAction.findUnique({ where: key, select: { id: true } })) return;
    const actor = await this.employee(sender, operation.pass);
    const later = all.slice(all.indexOf(operation) + 1);
    const cancels = operation.kind === 'cancel' || operation.kind === 'cancel-item';
    const work = this.work(operation.at, {
      // A dish already eaten is not cooked again, and the kitchen hears nothing of an order it has never known.
      quiet: cancels ? all.some(({ kind }) => kind === 'create') : later.some(({ kind }) => ENDS.includes(kind)),
      paid: all.some(({ kind }) => kind === 'pay'),
      number: operation.number, roundOrderTotal: operation.roundOrderTotal,
      told: new Set(operation.told), sold: new Map((operation.items ?? []).map((item) => [item.id, this.sold(item)])),
    });
    await runOffline(work, () => this.apply(actor, orderId, operation));
    // The answer about the order may have been lost while the server had recorded it: the till's own tickets are told apart then too.
    if (work.told.size && !cancels) await this.prisma.$transaction((tx) => tellTicketLines(tx, orderId, work.told));
    await this.prisma.orderAction.createMany({
      data: { orderId, type: DONE, idempotencyKey: operation.id, userId: actor.id, createdAt: work.at, details: { kind: operation.kind, sentBy: sender.id } }, skipDuplicates: true,
    });
    if (work.repriced.length) {
      await this.audit.log({ actor, actionType: AuditAction.ORDER_UPDATED, entityType: AuditEntity.ORDER, entityId: orderId, orderId,
        description: 'Касса работала без интернета, пока в меню менялись цены. Блюда проданы по прежним: '
          + work.repriced.map(({ name, sold, menu }) => `${name} — ${sold} с вместо ${menu} с`).join(', '), metadata: { repriced: work.repriced } });
    }
  }

  private async apply(actor: AuthUser, orderId: string, operation: OfflineOperationDto) {
    const { kind, items, reason = '' } = operation;
    if (kind === 'create') {
      if (operation.delivery) this.allow(actor.permissions.actions.createDeliveryOrders, 'Для вашей должности отключены заказы на доставку');
      const order = { orderSourceId: operation.orderSourceId, comment: operation.comment, idempotencyKey: orderId, ownIds: true, items: this.lines(items) };
      if (operation.delivery) return this.orders.createTerminalDelivery(actor, order);
      if (!operation.tableId) throw new BadRequestException('Не указан стол заказа');
      return this.orders.create(actor, { ...order, tableId: operation.tableId });
    }
    if (kind === 'add') return this.orders.addItems(orderId, actor, this.lines(items), operation.key ?? operation.id, true);
    if (kind === 'served') return this.orders.served(orderId, actor);
    if (kind === 'cancel') {
      // The answer to the first sending was lost.
      if ((await this.orders.findById(orderId)).status === 'cancelled') return;
      return this.orders.cancelOrder(orderId, actor, reason);
    }
    if (kind === 'cancel-item') {
      const item = await this.prisma.orderItem.findFirst({ where: { orderId, id: operation.itemId ?? '' }, select: { id: true, status: true, quantity: true } });
      if (!item) throw new BadRequestException('Блюдо не найдено');
      if (item.status === OrderItemStatus.cancelled) return;
      const { quantity, expectedQuantity } = operation;
      // The answer to the first sending was lost: these portions are cancelled already.
      if (quantity && expectedQuantity && item.quantity === expectedQuantity - quantity) return;
      return this.orders.cancelReadyItem(orderId, item.id, actor, reason, { quantity, expectedQuantity });
    }
    this.allow(actor.permissions.actions.acceptOrderPayments, 'Для вашей должности отключён приём оплаты');
    if (operation.expectedAmount === undefined) throw new BadRequestException('Не указана сумма оплаты');
    return this.payments.pay(actor, orderId, operation.method ?? PaymentMethod.cash, operation.cashAmount, operation.qrAmount, operation.splitPayments, operation.cardAmount, operation.expectedAmount);
  }

  /** The dishes without what only this service understands. */
  private lines(items: OfflineItemDto[] = []): CreateOrderItemDto[] {
    if (!items.length) throw new BadRequestException('Добавьте хотя бы одно блюдо');
    return items.map(({ unit, unitFinal, soldModifiers, excludedNames, ...item }) => item);
  }

  private sold({ unit, unitFinal, soldModifiers = [], excludedNames = [] }: OfflineItemDto): SoldDish {
    if (unitFinal > unit) throw new BadRequestException('Цена блюда со скидкой больше его цены');
    return { unit, final: unitFinal, options: soldModifiers, exclusionNames: excludedNames };
  }

  /** The one who did it, with the rights they have now: it may be another employee who sends the work. */
  private async employee(sender: AuthUser, pass: string): Promise<AuthUser> {
    if (!sender.cafeId) throw new ForbiddenException('Заведение не назначено');
    const id = await this.auth.offlineEmployee(pass, sender.cafeId);
    if (id === sender.id) return sender;
    try {
      return await this.strategy.validate({ headers: { 'x-edu-workspace': 'terminal', 'x-edu-register': sender.registerId ?? undefined } }, { sub: id, role: '' });
    } catch (error) {
      // «401» would end the session of the employee who only sends it.
      if (error instanceof UnauthorizedException) throw new ForbiddenException('Сотрудник, который оформил заказ без интернета, отключён');
      throw error;
    }
  }

  private work(at: string, more: Partial<OfflineWork> = {}): OfflineWork {
    const time = new Date(at).getTime();
    if (time < Date.now() - KEPT_MS) throw new BadRequestException('Заказ оформлен без интернета слишком давно');
    return { quiet: false, paid: false, told: new Set(), sold: new Map(), repriced: [], ...more, at: new Date(Math.min(time, Date.now())) };
  }

  private allow(allowed: boolean | undefined, message: string) {
    if (!allowed) throw new ForbiddenException(message);
  }

  private reason(error: HttpException) {
    const answer = error.getResponse();
    const message = typeof answer === 'string' ? answer : (answer as { message?: string | string[] }).message;
    return (Array.isArray(message) ? message[0] : message) ?? error.message;
  }
}
