import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { EmployeePermissions } from '../common/permissions';

/** «Кто принимает оплату» in the payment settings: the till (the default) or the waiters themselves. */
export const PAYMENT_TAKERS = ['register', 'waiter'] as const;
export type PaymentTaker = (typeof PAYMENT_TAKERS)[number];

/**
 * Terminal rights that make an employee the till's staff. Without any of them the terminal treats the employee
 * as a waiter (bottom tabs, no «Функции»); the PWA checks the same list in WaiterApp.
 */
export const CASHIER_ACTIONS = ['viewAllOrders', 'printReceipts', 'createDeliveryOrders', 'financeCashShifts'] as const;

export interface PaymentActor {
  role?: string | null;
  identityRole?: string | null;
  permissions?: EmployeePermissions;
}

/** A waiter account at the terminal with no cashier right. Owners and administrators at the terminal are not waiters. */
export function isPlainWaiter(actor: PaymentActor) {
  if (actor.role !== Role.WAITER || (actor.identityRole ?? actor.role) !== Role.WAITER) return false;
  return !CASHIER_ACTIONS.some((action) => actor.permissions?.actions?.[action] === true);
}

/** With the till taking payment, a waiter can neither bring an order to payment nor take the money. */
export function assertMayTakePayment(actor: PaymentActor, taker: string | null | undefined) {
  if (taker === 'register' && isPlainWaiter(actor)) {
    throw new ForbiddenException('Оплату принимает касса: попросите кассира закрыть счёт');
  }
}
