import type { AuthUser, Role } from '@/types';
import { getDefaultPermissionsByRole, officePermissions, resolvePermissions } from './permissions';

/** `office` is the part of the administration panel a cashier opens from the terminal, at /office. */
export type Workspace = 'terminal' | 'admin' | 'production' | 'office';
export type WorkspaceDestination = 'terminal' | 'admin' | 'kitchen' | 'bar' | 'warehouse' | 'office';
export const OFFICE_PATH = '/office';
/** The print station: the window on the till's computer that prints waiters' requests by itself. */
export const PRINT_STATION_PATH = '/print-station';

/**
 * Workspaces this PWA opens for the account. Anyone with the administration panel (owners included) works there
 * and never in the cashier terminal: in the PWA only staff without the panel, such as waiters and cashiers, use it.
 */
export function accessForUser(user: AuthUser) {
  const permissions = resolvePermissions(user.role, user.permissions);
  const access = user.access ?? {
    terminal: permissions.terminalAccess === true, admin: permissions.adminAccess === true,
    production: user.role === 'KITCHEN' ? 'kitchen' as const : user.role === 'BAR' ? 'bar' as const : null,
  };
  // The back office is opened from the terminal, so it follows it.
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

export function homeForUser(user: AuthUser): string {
  const access = accessForUser(user);
  if (user.role === 'WAITER' && access.terminal) return '/waiter';
  if (access.production) return '/' + access.production;
  if (access.admin) return user.role === 'OWNER' ? '/owner' : '/admin';
  if (access.terminal) return '/waiter';
  return '/access-denied';
}

export function workspaceForPath(path: string, user?: AuthUser | null): Workspace {
  if (path.startsWith('/waiter')) return 'terminal';
  if (path.startsWith(OFFICE_PATH)) return 'office';
  // The station works with the rights its employee has in their own workspace: the panel's or the till's.
  if (path.startsWith(PRINT_STATION_PATH)) return user && !accessForUser(user).admin ? 'terminal' : 'admin';
  if (user && ['/kitchen', '/bar', '/warehouse'].some((prefix) => path.startsWith(prefix)) && accessForUser(user).production) return 'production';
  return 'admin';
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
    permissions.actions.createDeliveryOrders = base.actions.createDeliveryOrders;
    permissions.actions.viewAllOrders = base.actions.viewAllOrders;
    permissions.actions.closeShift = base.actions.closeShift;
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
  return workspace === 'terminal' ? 'WAITER' : workspace === 'office' ? 'ADMIN'
    : workspace === 'admin' ? user.role === 'OWNER' ? 'OWNER' : 'ADMIN' : user.role;
}
