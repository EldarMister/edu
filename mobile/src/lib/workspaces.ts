import type { AuthUser, Role } from '@/types';
import { getDefaultPermissionsByRole, officePermissions, resolvePermissions, TILL_POWERS } from './permissions';

/** `office` — the back office of the cash desk: the parts of the administration panel its cashier may open (PWA /office). */
export type Workspace = 'terminal' | 'admin' | 'production' | 'office';
export type WorkspaceDestination = 'terminal' | 'admin' | 'kitchen' | 'bar' | 'warehouse' | 'office';

/**
 * Workspaces the app opens for the account. Anyone with the administration panel (owners included) works there
 * and never in the cash desk, as in the PWA: only staff without the panel, such as waiters and cashiers, use it.
 */
export function accessForUser(user: AuthUser) {
  const permissions = resolvePermissions(user.role, user.permissions);
  const access = user.access ?? {
    terminal: permissions.terminalAccess === true, admin: permissions.adminAccess === true,
    production: user.role === 'KITCHEN' ? 'kitchen' as const : user.role === 'BAR' ? 'bar' as const : null,
  };
  const office = user.role !== 'OWNER' && !access.admin && access.terminal && Object.keys(permissions.office ?? {}).length > 0;
  return access.admin ? { ...access, terminal: false, office: false } : { ...access, office };
}

export function canOpenWorkspace(user: AuthUser, target: WorkspaceDestination) {
  const access = accessForUser(user);
  const permissions = resolvePermissions(user.role, user.permissions);
  if (target === 'terminal') return access.terminal;
  if (target === 'admin') return access.admin;
  if (target === 'office') return access.office;
  if (target === 'warehouse') return permissions.sections.warehouse && access.admin;
  return access.production === target || (access.admin && permissions.sections.orders);
}

export function homeWorkspace(user: AuthUser): Workspace | null {
  const access = accessForUser(user);
  if (user.role === 'WAITER' && access.terminal) return 'terminal';
  if (access.production) return 'production';
  if (access.admin) return 'admin';
  return access.terminal ? 'terminal' : null;
}

export function activeWorkspace(user: AuthUser, workspace: Workspace | null): Workspace | null {
  const access = accessForUser(user);
  return workspace && access[workspace] ? workspace : homeWorkspace(user);
}

export function workspacePermissions(user: AuthUser, workspace: Workspace) {
  const base = resolvePermissions(user.role, user.permissions);
  if (workspace === 'admin') return base;
  if (workspace === 'office') return officePermissions(base);
  if (workspace === 'terminal') {
    const permissions = getDefaultPermissionsByRole('WAITER');
    permissions.actions.financeCashShifts = base.actions.financeCashShifts;
    permissions.actions.acceptOrderPayments = base.actions.acceptOrderPayments;
    permissions.actions.printReceipts = base.actions.printReceipts;
    permissions.actions.requestReceiptPrints = base.actions.requestReceiptPrints
      && (user.role !== 'OWNER' || user.permissions?.ownerOperations?.printRequests !== false);
    permissions.ownerOperations = base.ownerOperations;
    permissions.actions.createDeliveryOrders = base.actions.createDeliveryOrders;
    permissions.actions.viewAllOrders = base.actions.viewAllOrders;
    permissions.actions.closeShift = base.actions.closeShift;
    for (const power of TILL_POWERS) permissions.actions[power] = base.actions[power];
    return permissions;
  }
  const permissions = getDefaultPermissionsByRole(user.role);
  if (!base.adminAccess || !base.sections.warehouse) return permissions;
  permissions.sections.warehouse = base.sections.warehouse;
  permissions.readOnlySections = base.readOnlySections?.filter((section) => section === 'warehouse');
  for (const action of Object.keys(permissions.actions) as (keyof typeof permissions.actions)[]) {
    if (action.startsWith('warehouse')) permissions.actions[action] = base.actions[action];
  }
  return permissions;
}

export function workspaceRole(user: AuthUser, workspace: Workspace): Role {
  return workspace === 'terminal' ? 'WAITER' : workspace === 'office' ? 'ADMIN' : workspace === 'admin' ? user.role === 'OWNER' ? 'OWNER' : 'ADMIN' : user.role;
}
