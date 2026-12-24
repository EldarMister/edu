import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentMethod, PaymentSource, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';
import { SettingsService } from '../settings/settings.service';
import type { AuditActor } from '../audit/audit.service';
import type { PaymentPartDto } from './dto/pay.dto';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { terminalReceiptOrderScope } from '../receipt-prints/receipt-print-access';
import { seesAllOrders } from '../common/workspace-access';
import { receiptTaxes } from '../settings/order-taxes';
import { paidModifiers } from '../warehouse/menu-modifiers';
import type { PaymentActor } from './payment-taker';
import type { PromotionSelection } from '../orders/promotions';
import type { LoyaltySelection } from '../loyalty/loyalty-checkout';

@Injectable()
export class PaymentsService {
  constructor(
    private prisma: PrismaService,
    private orders: OrdersService,
    private settings: SettingsService,
  ) {}

  /** Promotions for the payment screen: what fits the check now and whether this employee may use each. */
  async promotions(actor: AuthUser, orderId: string) {
    await this.settings.assertMayTakePayment(actor);
    return this.orders.paymentOffers(orderId, actor);
  }

  /** The check with the chosen promotion and guest, before the money is taken. */
  async quote(actor: AuthUser, orderId: string, selection: PromotionSelection & LoyaltySelection) {
    await this.settings.assertMayTakePayment(actor);
    return this.orders.paymentQuote(orderId, actor, selection);
  }

  /** Приём оплаты официантом/кассиром. Способ должен быть включён в настройках. */
  async pay(
    actor: AuditActor & PaymentActor,
    orderId: string,
    method: PaymentMethod,
    cashAmount?: number,
    qrAmount?: number,
    splitPayments?: PaymentPartDto[],
    cardAmount?: number,
    expectedAmount?: number,
    selection: PromotionSelection & LoyaltySelection = {},
  ) {
    await this.settings.assertMayTakePayment(actor);
    if (splitPayments?.length) {
      const parts = splitPayments.filter((p) => p.amount > 0);
      if (parts.length < 2) {
        throw new BadRequestException('Для раздельной оплаты укажите минимум два платежа');
      }
      for (const part of parts) {
        if (part.method === PaymentMethod.mixed) {
          throw new BadRequestException('В строке раздельной оплаты укажите конкретный способ оплаты');
        }
        await this.settings.assertMethodEnabled(part.method);
      }
      const unique = [...new Set(parts.map((p) => p.method))];
      const orderMethod = unique.length === 1 ? unique[0] : PaymentMethod.mixed;
      return this.orders.markPaid(orderId, actor, orderMethod, parts, PaymentSource.split, expectedAmount, selection);
    }

    if (method === PaymentMethod.mixed) {
      const parts = [
        { method: PaymentMethod.cash, amount: cashAmount ?? 0 },
        { method: PaymentMethod.qr, amount: qrAmount ?? 0 },
        { method: PaymentMethod.card, amount: cardAmount ?? 0 },
      ].filter((part) => part.amount > 0);
      for (const part of parts) await this.settings.assertMethodEnabled(part.method);
      return this.orders.markPaid(orderId, actor, method, parts, PaymentSource.normal, expectedAmount, selection);
    }
    await this.settings.assertMethodEnabled(method);
    return this.orders.markPaid(orderId, actor, method, undefined, PaymentSource.normal, expectedAmount, selection);
  }

  /** Данные для печати чека (ТЗ §4.8) — реквизиты берём из настроек заведения. */
  async receipt(actor: AuthUser, orderId: string, print?: { requestId?: string }) {
    const scope = print && actor.role === Role.WAITER ? terminalReceiptOrderScope(actor, print.requestId) : undefined;
    const [order, settings] = await Promise.all([
      this.prisma.order.findUnique({
        where: { id: orderId, AND: scope },
        include: {
          table: { select: { number: true } },
          waiter: { select: { name: true } },
          loyaltyClient: { select: { name: true } },
          taxes: receiptTaxes,
          items: {
            where: { status: { notIn: ['rejected', 'cancelled'] } },
            select: {
              id: true,
              dishNameSnapshot: true,
              dishVariantNameSnapshot: true,
              quantity: true,
              priceSnapshot: true,
              finalPrice: true,
              guestNumber: true,
              modifierSelections: true,
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
          payments: {
            where: { status: 'paid' },
            select: { method: true, amount: true, source: true },
            orderBy: { paidAt: 'asc' },
          },
        },
      }),
      this.settings.ensure(),
    ]);
    if (!order) {
      if (scope) throw new ForbiddenException('Нет доступа к печати этого чека');
      throw new NotFoundException('Заказ не найден');
    }
    if (!scope && actor.role === Role.WAITER && order.waiterId !== actor.id && !seesAllOrders(actor)) {
      throw new ForbiddenException('Это не ваш заказ');
    }

    // Dishes are printed at their price: bonuses are a line of their own, as if the guest paid with them.
    const lines = (order.loyaltyLines ?? {}) as Record<string, [earned: number, spent: number]>;
    return {
      receiptLanguage: settings.receiptLanguage,
      receiptPrintCafeName: settings.receiptPrintCafeName,
      receiptPrintAddress: settings.receiptPrintAddress,
      receiptPrintPhone: settings.receiptPrintPhone,
      receiptPrintComment: settings.receiptPrintComment,
      receiptPrintTaxTotals: settings.receiptPrintTaxTotals,
      comment: settings.receiptPrintComment && order.comment?.trim() !== 'Заказ из QR-меню' ? order.comment?.trim() || null : null,
      receiptLogoData: settings.receiptPrintLogo ? settings.receiptLogoData ?? settings.logoData : null,
      cafeName: settings.cafeName,
      address: settings.address,
      phone: settings.phone,
      phone2: settings.phone2,
      instagram: settings.instagram,
      website: settings.website,
      orderNumber: order.orderNumber,
      orderSourceNameSnapshot: order.orderSourceNameSnapshot,
      tableNumber: order.table.number,
      source: order.source,
      waiter: order.waiter?.name ?? (order.source === 'delivery' ? 'Онлайн-заказ' : 'QR-меню'),
      date: (order.closedAt ?? order.createdAt).toISOString(),
      items: order.items.map(({ id, modifierSelections, ...item }) => ({ ...item, modifiers: paidModifiers(modifierSelections),
        finalPrice: item.finalPrice.add((lines[id]?.[1] ?? 0) / 100) })),
      taxes: order.taxes,
      totalAmount: order.totalAmount,
      discountAmount: order.discountAmount,
      promotionName: order.promotionName,
      promotionAmount: order.promotionAmount,
      loyaltyDiscount: order.loyaltyDiscount,
      loyaltySpent: order.loyaltySpent,
      // ordo +: the guest of the check. Null — paid without one.
      loyalty: order.loyaltyClient && { client: order.loyaltyClient.name, earned: order.loyaltyEarned },
      serviceChargeAmount: order.serviceChargeAmount,
      deliveryFee: order.deliveryFee,
      packagingFee: order.packagingFee,
      packagingCharges: order.packagingCharges,
      roundingAmount: order.roundingAmount,
      finalAmount: order.finalAmount,
      paymentMethod: order.paymentMethod,
      // Разбивка платежа по способам оплаты.
      payments: order.payments.map((p) => ({ method: p.method, amount: String(p.amount), source: p.source })),
      thanks: settings.receiptText,
    };
  }
}
