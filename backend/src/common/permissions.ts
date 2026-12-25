import { Role } from '@prisma/client';
import { ForbiddenException } from '@nestjs/common';

/**
 * Права доступа сотрудника: к разделам (sections) и к действиям (actions).
 * Хранятся в StaffPosition.permissions. Пусто/невалидно — берём дефолты по роли.
 */
export const SECTION_KEYS = [
  'statistics',
  'orders',
  'tables',
  'menu',
  'marketing',
  'warehouse',
  'staff',
  'journal',
  'checks',
  'settings',
  'finance',
] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];

export const ACTION_KEYS = [
  'editMenu',
  'refundChecks',
  'exportReports',
  'closeShift',
  'financeCashShifts',
  'acceptOrderPayments',
  'printReceipts',
  'requestReceiptPrints',
  'createDeliveryOrders',
  'viewAllOrders',
  'tillCancel',
  'tillEdit',
  'tillRefunds',
  'manageStaff',
  'editPermissions',
  'warehouseReceive',
  'warehouseTransfer',
  'warehouseWriteoff',
  'warehouseCount',
  'warehouseApprove',
  'warehouseRecipes',
  'warehouseProduce',
  'warehouseCosts',
  'warehouseReports',
  'warehouseSettings',
] as const;
export type ActionKey = (typeof ACTION_KEYS)[number];

/**
 * What an employee of the till does alone, where others ask the administrator: cancel dishes and orders and change
 * an order at any stage, refund a paid check. Off until the owner allows it to a position.
 */
export const TILL_POWERS = ['tillCancel', 'tillEdit', 'tillRefunds'] as const satisfies readonly ActionKey[];
export type TillPower = (typeof TILL_POWERS)[number];

export function hasTillPower(actor: { permissions?: EmployeePermissions }, power: TillPower) {
  return actor.permissions?.actions?.[power] === true;
}

/**
 * Parts of the administration panel a cashier may open from the terminal («бэк-офис кассы»), each at its own level.
 * They are separate from `sections`: a terminal position keeps operational section defaults that grant nothing there.
 */
export const OFFICE_KEYS = ['cashShifts', 'transactions', 'supplies', 'warehouse', 'menu', 'tables', 'staff', 'shifts', 'statistics', 'journal'] as const;
export type OfficeKey = (typeof OFFICE_KEYS)[number];
export type OfficeLevel = 'view' | 'full';
export type OfficeAccess = Partial<Record<OfficeKey, OfficeLevel>>;
/** Reports have nothing to change: their level is always «view». */
export const OFFICE_VIEW_ONLY: readonly OfficeKey[] = ['statistics', 'journal'];
/** A right to act with nothing to look at alone: its level is always «full». */
export const OFFICE_FULL_ONLY: readonly OfficeKey[] = ['shifts'];

export interface EmployeePermissions {
  sections: Record<SectionKey, boolean>;
  actions: Record<ActionKey, boolean>;
  readOnlySections?: SectionKey[];
  office?: OfficeAccess;
  terminalAccess?: boolean;
  adminAccess?: boolean;
  /** A cashier's position: its employees open a locked register with a PIN. */
  cashier?: boolean;
  workShiftRequired?: boolean;
  /**
   * How this position starts a work shift: `self` — on its own, `approval` — only after a manager confirms.
   * Absent — as the cafe's common setting «Требовать подтверждения начала рабочей смены» says.
   */
  workShiftStart?: WorkShiftStart;
  ownerOperations?: OwnerOperations;
}

export const WORK_SHIFT_START_MODES = ['self', 'approval'] as const;
export type WorkShiftStart = (typeof WORK_SHIFT_START_MODES)[number];

function workShiftRules(source: { workShiftRequired?: unknown; workShiftStart?: unknown }) {
  return {
    ...(typeof source.workShiftRequired === 'boolean' ? { workShiftRequired: source.workShiftRequired } : {}),
    ...(WORK_SHIFT_START_MODES.includes(source.workShiftStart as WorkShiftStart) ? { workShiftStart: source.workShiftStart as WorkShiftStart } : {}),
  };
}

export const OWNER_OPERATION_KEYS = ['refunds', 'cancelOrders', 'cancelItems', 'printRequests'] as const;
export type OwnerOperation = (typeof OWNER_OPERATION_KEYS)[number];
export type OwnerOperations = Record<OwnerOperation, boolean>;
const defaultOwnerOperations: OwnerOperations = { refunds: true, cancelOrders: true, cancelItems: true, printRequests: true };

export function assertOwnerOperation(actor: { role?: string | null; identityRole?: string | null; permissions?: EmployeePermissions }, operation: OwnerOperation) {
  if ((actor.identityRole ?? actor.role) === Role.OWNER && actor.permissions?.ownerOperations?.[operation] === false) {
    throw new ForbiddenException('Действие отключено в настройках прав владельца');
  }
}

export type FixedWorkspace = 'admin' | 'terminal' | 'production';

export function fixedPositionWorkspace(role: Role, stored: unknown, isStarter = false): FixedWorkspace | null {
  if (role === Role.ADMIN && isStarter) return 'admin';
  if (!stored || typeof stored !== 'object' || !('fixedWorkspace' in stored)) return null;
  if (stored.fixedWorkspace === 'admin' && role === Role.ADMIN) return 'admin';
  if (stored.fixedWorkspace === 'terminal' && role === Role.WAITER) return 'terminal';
  if (stored.fixedWorkspace === 'production' && (role === Role.KITCHEN || role === Role.BAR)) return 'production';
  return null;
}

export const READ_ONLY_SECTION_KEYS: SectionKey[] = ['orders', 'tables', 'menu', 'marketing', 'warehouse', 'staff', 'checks', 'settings', 'finance'];
export const SECTION_WRITE_ACTIONS: Partial<Record<SectionKey, ActionKey[]>> = {
  menu: ['editMenu'], staff: ['manageStaff'], checks: ['refundChecks'],
  warehouse: ['warehouseReceive', 'warehouseTransfer', 'warehouseWriteoff', 'warehouseCount', 'warehouseApprove',
    'warehouseRecipes', 'warehouseProduce', 'warehouseSettings'],
};

const allSections = (value: boolean): Record<SectionKey, boolean> =>
  SECTION_KEYS.reduce((acc, k) => ((acc[k] = value), acc), {} as Record<SectionKey, boolean>);
const allActions = (value: boolean): Record<ActionKey, boolean> =>
  ACTION_KEYS.reduce((acc, k) => ((acc[k] = value), acc), {} as Record<ActionKey, boolean>);

const terminalDefaults = { acceptOrderPayments: true, printReceipts: false, requestReceiptPrints: true };

/**
 * Дефолтные права по роли. Подобраны так, чтобы НЕ менять текущее поведение:
 * админ по умолчанию видит рабочие разделы, владелец — все разделы.
 */
export function getDefaultPermissionsByRole(role: Role): EmployeePermissions {
  switch (role) {
    case Role.OWNER:
      return { sections: allSections(true), actions: allActions(true), terminalAccess: true, adminAccess: true,
        ownerOperations: { ...defaultOwnerOperations } };
    case Role.ADMIN:
      return {
        terminalAccess: false, adminAccess: true,
        sections: {
          statistics: false,
          orders: true,
          tables: true,
          menu: true,
          marketing: false,
          warehouse: true,
          staff: true,
          journal: false,
          checks: true,
          settings: false,
          finance: false,
        },
        actions: {
          editMenu: true,
          refundChecks: true,
          exportReports: true,
          closeShift: true,
          financeCashShifts: false,
          ...terminalDefaults,
          createDeliveryOrders: false,
          viewAllOrders: false,
          tillCancel: false,
          tillEdit: false,
          tillRefunds: false,
          manageStaff: false,
          editPermissions: false,
          warehouseReceive: true,
          warehouseTransfer: true,
          warehouseWriteoff: true,
          warehouseCount: true,
          warehouseApprove: false,
          warehouseRecipes: true,
          warehouseProduce: true,
          warehouseCosts: true,
          warehouseReports: true,
          warehouseSettings: false,
        },
      };
    case Role.WAITER:
      return {
        terminalAccess: true, adminAccess: false,
        sections: { ...allSections(false), tables: true, menu: true, orders: true },
        actions: { ...allActions(false), ...terminalDefaults },
      };
    case Role.KITCHEN:
      return {
        terminalAccess: false, adminAccess: false,
        sections: { ...allSections(false), orders: true },
        actions: { ...allActions(false), ...terminalDefaults },
      };
    case Role.BAR:
      return {
        terminalAccess: false, adminAccess: false,
        sections: { ...allSections(false), orders: true },
        actions: { ...allActions(false), ...terminalDefaults },
      };
    default:
      return { sections: allSections(false), actions: allActions(false), terminalAccess: false, adminAccess: false };
  }
}

function pickOffice(src: unknown): OfficeAccess {
  const out: OfficeAccess = {};
  if (!src || typeof src !== 'object') return out;
  for (const key of OFFICE_KEYS) {
    const level = (src as Record<string, unknown>)[key];
    if (level === 'view' || level === 'full') out[key] = OFFICE_VIEW_ONLY.includes(key) ? 'view' : OFFICE_FULL_ONLY.includes(key) ? 'full' : level;
  }
  return out;
}

/**
 * What the cash desk's back office may do: an administrator who holds only what the position's office rights name.
 * Nothing is taken from the stored sections and actions, and the finance section is never opened as a whole.
 */
export function officePermissions(source: EmployeePermissions): EmployeePermissions {
  const office = source.office ?? {};
  const sections = allSections(false);
  const actions = allActions(false);
  const readOnlySections: SectionKey[] = [];
  const open = (section: SectionKey, level: OfficeLevel | undefined, write: ActionKey[] = []) => {
    if (!level) return;
    sections[section] = true;
    if (level === 'full') for (const action of write) actions[action] = true;
    else if (READ_ONLY_SECTION_KEYS.includes(section)) readOnlySections.push(section);
  };
  open('menu', office.menu, ['editMenu']);
  open('tables', office.tables);
  open('staff', office.staff, ['manageStaff']);
  open('statistics', office.statistics);
  // Employees' work shifts: start, end and approve them; the employee list itself stays as `staff` sets it.
  if (office.shifts) {
    sections.staff = true;
    actions.closeShift = true;
    if (readOnlySections.includes('staff')) readOnlySections.splice(readOnlySections.indexOf('staff'), 1);
  }
  open('journal', office.journal);
  // Supplies live in the warehouse section: alone they add receiving, the whole warehouse adds the daily operations.
  const warehouse = office.warehouse === 'full' || office.supplies === 'full' ? 'full' : office.warehouse ?? office.supplies;
  open('warehouse', warehouse);
  if (warehouse) actions.warehouseCosts = true;
  if (office.supplies === 'full' || office.warehouse === 'full') actions.warehouseReceive = true;
  if (office.warehouse) actions.warehouseReports = true;
  if (office.warehouse === 'full') {
    for (const action of ['warehouseTransfer', 'warehouseWriteoff', 'warehouseCount', 'warehouseRecipes', 'warehouseProduce'] as const) actions[action] = true;
  }
  actions.financeCashShifts = !!office.cashShifts;
  return { sections, actions, readOnlySections, office, terminalAccess: true, adminAccess: false, ...workShiftRules(source) };
}

/** Достать только известные boolean-ключи из произвольного объекта. */
function pick<T extends string>(keys: readonly T[], src: unknown, fallback: Record<T, boolean>): Record<T, boolean> {
  const out = { ...fallback };
  if (src && typeof src === 'object') {
    for (const k of keys) {
      const v = (src as Record<string, unknown>)[k];
      if (typeof v === 'boolean') out[k] = v;
    }
  }
  return out;
}

/**
 * Итоговые права: известные ключи накладываются на дефолты роли или текущие
 * настройки при частичном обновлении. Владелец всегда получает полный доступ.
 */
export function resolvePermissions(role: Role, stored: unknown, def = getDefaultPermissionsByRole(role)): EmployeePermissions {
  if (role === Role.OWNER) {
    const allowed = stored && typeof stored === 'object' && 'ownerOperations' in stored ? stored.ownerOperations : null;
    return { ...getDefaultPermissionsByRole(role), ownerOperations: pick(OWNER_OPERATION_KEYS, allowed, defaultOwnerOperations) };
  }
  if (!stored || typeof stored !== 'object') return def;
  const s = stored as { sections?: unknown; actions?: unknown; readOnlySections?: unknown; terminalAccess?: unknown; adminAccess?: unknown;
    workShiftRequired?: unknown; workShiftStart?: unknown; office?: unknown; cashier?: unknown };
  const permissions: EmployeePermissions = {
    sections: pick(SECTION_KEYS, s.sections, def.sections),
    actions: pick(ACTION_KEYS, s.actions, def.actions),
    terminalAccess: typeof s.terminalAccess === 'boolean' ? s.terminalAccess : def.terminalAccess,
    adminAccess: typeof s.adminAccess === 'boolean' ? s.adminAccess : def.adminAccess,
  };
  const fixedWorkspace = fixedPositionWorkspace(role, stored);
  if (fixedWorkspace) permissions.adminAccess = fixedWorkspace === 'admin';
  if (fixedWorkspace === 'production' || fixedWorkspace === 'admin') permissions.terminalAccess = false;
  Object.assign(permissions, workShiftRules(def), workShiftRules(s));
  // An edit sends «default» to go back to the cafe's common rule: a missing key keeps the current one.
  if (s.workShiftStart === 'default') delete permissions.workShiftStart;
  // The back office belongs to the cash desk: without the terminal there is nowhere to open it from.
  const office = pickOffice(s.office === undefined ? def.office : s.office);
  if (permissions.terminalAccess && Object.keys(office).length) permissions.office = office;
  // A cashier works at the register and nowhere else: the mark needs the terminal and does not go with the admin panel.
  // A position that was never asked is a cashier's when it has the cash desk's back office, as a waiter's has none;
  // an answer, yes or no, is kept as given.
  if (permissions.terminalAccess && !permissions.adminAccess) {
    const answer = typeof s.cashier === 'boolean' ? s.cashier : def.cashier;
    if (typeof answer === 'boolean') permissions.cashier = answer;
    else if (permissions.office) permissions.cashier = true;
  }
  const selected = Array.isArray(s.readOnlySections) ? s.readOnlySections : def.readOnlySections;
  if (selected) {
    permissions.readOnlySections = READ_ONLY_SECTION_KEYS.filter((key) => permissions.sections[key] && selected.includes(key));
    for (const section of permissions.readOnlySections) {
      for (const action of SECTION_WRITE_ACTIONS[section] ?? []) permissions.actions[action] = false;
    }
  }
  return permissions;
}

/** Resolve the assigned position once; raw employee overrides are only a legacy fallback. */
export function resolvePositionPermissions(position: { role: Role | string; permissions?: unknown; isStarter?: boolean }): EmployeePermissions {
  const role = position.role as Role;
  const fixed = fixedPositionWorkspace(role, position.permissions, position.isStarter);
  const stored = position.permissions && typeof position.permissions === 'object' ? position.permissions : {};
  return resolvePermissions(role, fixed ? { ...stored, fixedWorkspace: fixed } : position.permissions);
}

export function resolveUserPermissions(user: {
  role: Role | string; permissions?: unknown;
  position?: { role: Role | string; permissions: unknown; isStarter?: boolean } | null;
}): EmployeePermissions {
  return user.position?.role === user.role ? resolvePositionPermissions(user.position) : resolvePermissions(user.role as Role, user.permissions);
}

/** Нормализовать входные данные перед сохранением (whitelist ключей, только boolean). */
export function sanitizePermissionsInput(role: Role, input: unknown, fallback?: EmployeePermissions): EmployeePermissions {
  return resolvePermissions(role, input, fallback);
}

/** Проверка одного права по строке вида "sections.warehouse" / "actions.editMenu". */
export function hasPermission(perms: EmployeePermissions, path: string): boolean {
  const [group, key] = path.split('.') as ['sections' | 'actions', string];
  const bag = perms[group] as Record<string, boolean> | undefined;
  return !!bag && bag[key] === true;
}
