import { ConflictException } from '@nestjs/common';
import { OrderStatus, Prisma, Role, WaiterShiftStatus } from '@prisma/client';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { ACTION_KEYS, hasTillPower, resolvePermissions, resolvePositionPermissions } from '../common/permissions';

type PositionAccess = { role: Role; permissions: unknown; isStarter?: boolean };

export function losesOperationalAccess(before: PositionAccess, after: PositionAccess) {
  const old = resolvePositionPermissions(before);
  const next = resolvePositionPermissions(after);
  return (old.terminalAccess && !next.terminalAccess)
    || (old.adminAccess && !next.adminAccess && !next.terminalAccess && after.role !== Role.KITCHEN && after.role !== Role.BAR);
}

export function disablesWorkTracking(before: PositionAccess, after: PositionAccess) {
  return resolvePositionPermissions(before).workShiftRequired !== false && resolvePositionPermissions(after).workShiftRequired === false;
}

export async function assertNoActiveWorkShifts(db: Prisma.TransactionClient, userIds: string[]) {
  if (!userIds.length) return;
  const shift = await db.waiterShift.findFirst({
    where: { waiterId: { in: userIds }, status: WaiterShiftStatus.active },
    select: { id: true },
  });
  if (shift) throw new ConflictException('Перед отключением учёта завершите открытые рабочие смены.');
}

/** Managers may assign only workspaces below management and permissions they hold themselves. */
export function canManagePosition(actor: AuthUser, position: PositionAccess): boolean {
  if (actor.role === Role.OWNER) return true;
  const actorPermissions = actor.permissions ?? resolvePermissions(actor.role as Role, null);
  if (actor.role !== Role.ADMIN || !actorPermissions.sections.staff || !actorPermissions.actions.manageStaff || actorPermissions.readOnlySections?.includes('staff')
    || position.role === Role.OWNER) return false;
  const permissions = resolvePositionPermissions(position);
  // Parts of the panel opened to a cashier are the owner's decision, like the panel itself.
  if (permissions.adminAccess || permissions.office) return false;
  const production = position.role === Role.KITCHEN || position.role === Role.BAR;
  // A power without the administrator is handed over only by whoever does the same in the panel.
  const editsOrders = actorPermissions.sections.orders && !actorPermissions.readOnlySections?.includes('orders');
  if ((hasTillPower({ permissions }, 'tillCancel') || hasTillPower({ permissions }, 'tillEdit')) && !editsOrders) return false;
  if (hasTillPower({ permissions }, 'tillRefunds') && !(editsOrders && actorPermissions.actions.refundChecks)) return false;
  // Terminal menu/orders are operational defaults, not grants to the administration panel.
  return (!production || !permissions.sections.warehouse || (actorPermissions.sections.warehouse
      && (!actorPermissions.readOnlySections?.includes('warehouse') || permissions.readOnlySections?.includes('warehouse') === true)))
    && ACTION_KEYS.filter((key) => key === 'financeCashShifts' || key === 'createDeliveryOrders' || key === 'printReceipts'
      || key === 'closeShift' || (production && key.startsWith('warehouse')))
      .every((key) => !permissions.actions[key] || actorPermissions.actions[key]);
}

/** Changing the work interface must not strand an employee's current shift or orders. */
export async function assertStaffWorkspaceChange(
  db: Prisma.TransactionClient, cafeId: string | null, userIds: string[], operation = 'сменой рабочего места',
) {
  if (!userIds.length) return;
  const scope = cafeId ? { cafeId } : {};
  const [shift, cashShift, order] = await Promise.all([
    db.waiterShift.findFirst({ where: { ...scope, waiterId: { in: userIds }, status: WaiterShiftStatus.active }, select: { id: true } }),
    db.cashShift.findFirst({ where: { ...scope, openedById: { in: userIds }, closedAt: null }, select: { id: true } }),
    db.order.findFirst({ where: { ...scope, waiterId: { in: userIds }, status: { notIn: [OrderStatus.paid, OrderStatus.cancelled, OrderStatus.rejected] } }, select: { id: true } }),
  ]);
  if (shift || cashShift || order) {
    throw new ConflictException(`Перед ${operation} закройте смены и незакрытые заказы сотрудника`);
  }
}
