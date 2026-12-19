import { ConflictException } from '@nestjs/common';
import { PaymentMethod, PaymentStatus, Prisma, Role } from '@prisma/client';
import { warehouseDay } from '../warehouse/report-range';
import { cashCustodyDate, refundCashCustody } from './cash-custody';
import { ensureFinanceAccounts, lockFinance } from './finance-ledger';
import { openShiftAt, registerAccount, resolveRegister } from '../cash-registers/cash-registers';

/** Payments of an order reach the drawer of the till where they were taken (`registerId`, or the cafe's main till). */
export async function recordOrderReceipts(
  tx: Prisma.TransactionClient, cafeId: string, orderId: string, actorId: string, now: Date, registerId?: string | null,
) {
  await lockFinance(tx, cafeId);
  const payments = await tx.payment.findMany({
    where: { cafeId, orderId, status: PaymentStatus.paid },
    select: { id: true, method: true, amount: true, cashierId: true, cashier: { select: { role: true } } },
  });
  const received = payments.filter(({ amount }) => amount.gt(0));
  if (!received.length) return;
  const accounts = await ensureFinanceAccounts(tx, cafeId);
  const register = await resolveRegister(tx, cafeId, registerId);
  const shift = await tx.cashShift.findFirst({ where: { cafeId, registerId: register.id, closedAt: null } });
  const drawerId = shift?.accountId ?? (await registerAccount(tx, cafeId, register)).id;
  const settings = await tx.settings.findFirst({
    where: { cafeId }, select: {
      cashShiftsEnabled: true, cashHandoverEnabled: true, cardSettlementAccountId: true, qrSettlementAccountId: true,
    },
  });
  if (!shift && settings?.cashShiftsEnabled) throw new ConflictException('Откройте кассовую смену перед оплатой');
  const routing = shift ?? settings;
  const data = received.map(({ id, amount, method, cashierId, cashier }) => {
    const cash = method === PaymentMethod.cash;
    if (cash && settings?.cashHandoverEnabled && cashier.role === Role.WAITER) {
      return {
        cafeId, actorId, amount, kind: 'sale' as const, sourceKey: 'sale:' + id, paymentMethod: method,
        accountId: accounts.cash.id, cashCustodianId: cashierId, cashCustodyDay: cashCustodyDate(warehouseDay(now)),
        occurredAt: now, note: 'Наличные у сотрудника',
      };
    }
    const bankAccountId = method === PaymentMethod.card ? routing?.cardSettlementAccountId
      : method === PaymentMethod.qr ? routing?.qrSettlementAccountId : undefined;
    return {
      cafeId, actorId, amount, kind: 'sale' as const, sourceKey: 'sale:' + id, paymentMethod: method,
      accountId: cash ? drawerId : bankAccountId ?? accounts.noncash.id,
      cashShiftId: shift?.id, pendingCashShift: !!shift, occurredAt: shift && now < shift.openedAt ? shift.openedAt : now, note: 'Оплата заказа',
    };
  });
  await tx.financeEntry.createMany({ data, skipDuplicates: true });
}

export async function reverseOrderReceipts(
  tx: Prisma.TransactionClient, cafeId: string, orderId: string, actorId: string, registerId?: string | null,
) {
  await lockFinance(tx, cafeId);
  const payments = await tx.payment.findMany({
    where: { cafeId, orderId, status: PaymentStatus.paid }, select: { id: true, method: true },
  });
  if (!payments.length) return;
  const sales = await tx.financeEntry.findMany({
    where: { cafeId, sourceKey: { in: payments.map(({ id }) => 'sale:' + id) } },
    include: { account: { select: { type: true } } },
  });
  if (!sales.length) return;
  const methodBySource = new Map(payments.map(({ id, method }) => ['sale:' + id, method]));
  const settings = await tx.settings.findFirst({ where: { cafeId }, select: { cashShiftsEnabled: true } });
  const shift = await openShiftAt(tx, cafeId, registerId);
  const drawerSales = sales.filter(({ cashCustodianId }) => !cashCustodianId);
  if (drawerSales.some((sale) => sale.account.type === 'cash' && settings?.cashShiftsEnabled && !shift)) {
    throw new ConflictException('Для возврата наличных откройте кассовую смену');
  }
  const occurredAt = new Date();
  const data: Prisma.FinanceEntryCreateManyInput[] = [];
  const remainingByDay = new Map<string, Prisma.Decimal>();
  for (const sale of sales) {
    const sourceKey = 'refund:' + sale.sourceKey;
    if (await tx.financeEntry.findUnique({ where: { cafeId_sourceKey: { cafeId, sourceKey } }, select: { id: true } })) continue;
    const paymentMethod = sale.paymentMethod ?? methodBySource.get(sale.sourceKey ?? '');
    const refund = { cafeId, actorId, kind: 'refund' as const, occurredAt, paymentMethod, note: 'Отмена оплаты заказа' };
    const custody = await refundCashCustody(tx, sale, sale.amount, remainingByDay);
    const drawerAmount = sale.amount.sub(custody);
    if (drawerAmount.gt(0)) {
      if (sale.cashCustodianId && settings?.cashShiftsEnabled && !shift) {
        throw new ConflictException('Для возврата наличных откройте кассовую смену');
      }
      data.push({
        // Cash goes back out of the drawer of the till where the refund is made.
        ...refund, sourceKey, accountId: shift && sale.account.type === 'cash' ? shift.accountId : sale.accountId,
        amount: drawerAmount.negated(), cashShiftId: shift?.id, pendingCashShift: !!shift,
      });
    }
    if (custody.gt(0)) data.push({
      ...refund, sourceKey: drawerAmount.isZero() ? sourceKey : sourceKey + ':custody',
      accountId: sale.accountId, cashCustodianId: sale.cashCustodianId, cashCustodyDay: sale.cashCustodyDay,
      amount: custody.negated(),
    });
  }
  if (data.length) await tx.financeEntry.createMany({ data, skipDuplicates: true });
}

/** Счёт, на котором лежат деньги заказов Atlas с оплатой курьеру, пока курьер или Atlas не передал их кафе. */
export const ATLAS_COURIER_ACCOUNT = 'Atlas — у курьеров';

/**
 * Деньги заказа, оплаченного в приложении доставки (Atlas), — без кассы и кассовой смены: кассир их не принимал.
 * Онлайн-оплата — перевод клиента по QR кафе: на счёт QR-оплат из настроек, иначе на «Расчётный счёт».
 * Оплата курьеру — на отдельный счёт «Atlas — у курьеров», а не в ящик кассы: наличные у курьера.
 */
export async function recordExternalOrderReceipts(
  tx: Prisma.TransactionClient, cafeId: string, orderId: string, actorId: string, now: Date,
) {
  await lockFinance(tx, cafeId);
  const payments = await tx.payment.findMany({
    where: { cafeId, orderId, status: PaymentStatus.paid }, select: { id: true, method: true, amount: true },
  });
  const received = payments.filter(({ amount }) => amount.gt(0));
  if (!received.length) return;
  const accounts = await ensureFinanceAccounts(tx, cafeId);
  const settings = await tx.settings.findFirst({ where: { cafeId }, select: { qrSettlementAccountId: true } });
  const courier = received.some(({ method }) => method === PaymentMethod.cash)
    ? await ensureNamedAccount(tx, cafeId, ATLAS_COURIER_ACCOUNT, 'cash') : null;
  await tx.financeEntry.createMany({
    data: received.map(({ id, amount, method }) => ({
      cafeId, actorId, amount, kind: 'sale' as const, sourceKey: 'sale:' + id, paymentMethod: method,
      accountId: method === PaymentMethod.cash ? courier!.id : settings?.qrSettlementAccountId ?? accounts.noncash.id,
      occurredAt: now, note: method === PaymentMethod.cash ? 'Заказ Atlas: оплата курьеру' : 'Заказ Atlas: оплачен онлайн',
    })),
    skipDuplicates: true,
  });
}

async function ensureNamedAccount(tx: Prisma.TransactionClient, cafeId: string, name: string, type: 'cash' | 'noncash') {
  const existing = await tx.financeAccount.findFirst({ where: { cafeId, name } });
  if (existing) {
    return existing.archivedAt ? tx.financeAccount.update({ where: { cafeId, id: existing.id }, data: { archivedAt: null } }) : existing;
  }
  return tx.financeAccount.create({ data: { cafeId, name, type } });
}
