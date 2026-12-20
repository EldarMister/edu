import { CASHIER_ACTIONS } from '@/lib/permissions';
import { usePublicSettings } from '@/services/api/settings';
import { useAuth } from '@/store/auth';
import { usePermissions } from './usePermissions';

/**
 * Кто работает на кассе (PWA WaiterApp `waiterRole`): простой официант — WAITER без прав кассира `CASHIER_ACTIONS`.
 * Касса всегда работает как WAITER (workspaceRole), поэтому решают роль аккаунта и его права кассира.
 */
export function usePlainWaiter() {
  const { canAction } = usePermissions();
  const role = useAuth((state) => state.user?.role);
  return role === 'WAITER' && !CASHIER_ACTIONS.some((action) => canAction(action));
}

/**
 * «Кто принимает оплату» (PWA canTakePayment): пока оплату принимает касса, простой официант только обслуживает —
 * сервер ему тоже откажет. Кассир, администратор и владелец принимают оплату по праву «Принимать оплату».
 */
export function useCanTakePayment() {
  const { canAction } = usePermissions();
  const plainWaiter = usePlainWaiter();
  const paymentTaker = usePublicSettings().data?.paymentTaker;
  return canAction('acceptOrderPayments') && (!plainWaiter || paymentTaker !== 'register');
}

/** The till's cashier («Просматривать все заказы») sees every table at its real stage and works on any of them. */
export function useSeesAllOrders() {
  return usePermissions().canAction('viewAllOrders');
}
