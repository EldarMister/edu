import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { AuthUser } from './decorators/current-user.decorator';
import { EmployeePermissions, getDefaultPermissionsByRole, officePermissions, TILL_POWERS } from './permissions';

/** `office` is the part of the administration panel a cashier opens from the terminal. */
export type Workspace = 'terminal' | 'admin' | 'production' | 'office';
export interface WorkspaceAccess { terminal: boolean; admin: boolean; production: 'kitchen' | 'bar' | null; office: boolean }

/**
 * Terminal rights that make an employee the till's staff. A waiter account without any of them only serves:
 * no PIN for the till and, while the till takes payment, no payment.
 */
export const CASHIER_ACTIONS = ['viewAllOrders', 'printReceipts', 'createDeliveryOrders', 'financeCashShifts'] as const;

/** «Просматривать все заказы»: the till's cashier sees and works on every order of the venue, not only his own. */
export function seesAllOrders(actor: { permissions?: EmployeePermissions }) {
  return actor.permissions?.actions?.viewAllOrders === true;
}

/** The till's staff: everyone the till lets in except the owner and a plain waiter. */
export function isTillCashier(role: string, permissions: EmployeePermissions) {
  if (role === Role.OWNER || !workspaceAccess(role, permissions).terminal) return false;
  return role !== Role.WAITER || CASHIER_ACTIONS.some((action) => permissions.actions?.[action] === true);
}

export function workspaceAccess(role: string, permissions: EmployeePermissions): WorkspaceAccess {
  return { terminal: role === Role.OWNER || permissions.terminalAccess === true,
    admin: role === Role.OWNER || permissions.adminAccess === true,
    production: role === Role.KITCHEN ? 'kitchen' : role === Role.BAR ? 'bar' : null,
    // The owner and administrators have the panel itself.
    office: role !== Role.OWNER && permissions.terminalAccess === true && permissions.adminAccess !== true
      && Object.keys(permissions.office ?? {}).length > 0 };
}

/** Workspace is a validated operational context, never a role change in storage. */
export function projectWorkspaceUser(user: AuthUser, requested?: unknown): AuthUser {
  const identityRole = user.identityRole ?? user.role;
  const access = workspaceAccess(identityRole, user.permissions);
  const workspace = requested === undefined || requested === ''
    ? identityRole === Role.WAITER ? 'terminal' : access.production ? 'production' : 'admin'
    : requested;
  if (!['terminal', 'admin', 'production', 'office'].includes(workspace as string)) {
    throw new ForbiddenException('Неизвестное рабочее пространство');
  }
  if ((workspace === 'terminal' && !access.terminal) || (workspace === 'admin' && !access.admin)
    || (workspace === 'production' && !access.production) || (workspace === 'office' && !access.office)) {
    throw new ForbiddenException('Ваша должность не имеет доступа к этому рабочему пространству');
  }
  let role: string = identityRole;
  let permissions = user.permissions;
  if (workspace === 'terminal') {
    role = Role.WAITER;
    permissions = getDefaultPermissionsByRole(Role.WAITER);
    permissions.actions.financeCashShifts = user.permissions.actions.financeCashShifts;
    permissions.actions.acceptOrderPayments = user.permissions.actions.acceptOrderPayments;
    permissions.actions.printReceipts = user.permissions.actions.printReceipts;
    permissions.actions.requestReceiptPrints = user.permissions.actions.requestReceiptPrints && user.permissions.ownerOperations?.printRequests !== false;
    permissions.ownerOperations = user.permissions.ownerOperations;
    permissions.actions.createDeliveryOrders = user.permissions.actions.createDeliveryOrders;
    permissions.actions.viewAllOrders = user.permissions.actions.viewAllOrders;
    permissions.actions.closeShift = user.permissions.actions.closeShift;
    for (const power of TILL_POWERS) permissions.actions[power] = user.permissions.actions[power];
  } else if (workspace === 'admin') {
    role = identityRole === Role.OWNER ? Role.OWNER : Role.ADMIN;
  } else if (workspace === 'office') {
    role = Role.ADMIN;
    permissions = officePermissions(user.permissions);
  } else {
    permissions = getDefaultPermissionsByRole(identityRole as Role);
    if (access.admin && user.permissions.sections.warehouse) {
      permissions.sections.warehouse = true;
      permissions.readOnlySections = user.permissions.readOnlySections?.filter((section) => section === 'warehouse');
      for (const action of Object.keys(permissions.actions) as (keyof typeof permissions.actions)[]) {
        if (action.startsWith('warehouse')) permissions.actions[action] = user.permissions.actions[action];
      }
    }
  }
  return { ...user, role, identityRole, workspace: workspace as Workspace, access, permissions };
}
