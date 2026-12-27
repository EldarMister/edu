import type { ActionKey, EmployeePermissions, OfficeAccess, OfficeKey, OfficeLevel, OwnerOperations, Role, SectionKey } from '@/types';

export const SECTION_KEYS: SectionKey[] = [
  'statistics',
  'finance',
  'orders',
  'tables',
  'menu',
  'marketing',
  'warehouse',
  'staff',
  'journal',
  'paymentReconciliation',
  'checks',
  'settings',
];

export const ACTION_KEYS: ActionKey[] = [
  'editMenu',
  'refundChecks',
  'exportReports',
  'closeShift',
  'financeCashShifts',
  'acceptOrderPayments', 'printReceipts', 'requestReceiptPrints',
  'createDeliveryOrders',
  'viewAllOrders',
  'tillCancel', 'tillEdit', 'tillRefunds',
  'manageStaff',
  'editPermissions',
  'warehouseReceive', 'warehouseTransfer', 'warehouseWriteoff', 'warehouseCount', 'warehouseApprove',
  'warehouseRecipes', 'warehouseProduce', 'warehouseCosts', 'warehouseReports', 'warehouseSettings',
];

/** What an employee of the till does alone, where others ask the administrator (mirror of the backend). */
export const TILL_POWERS = ['tillCancel', 'tillEdit', 'tillRefunds'] as const satisfies readonly ActionKey[];

export const READ_ONLY_SECTION_KEYS: SectionKey[] = ['finance', 'orders', 'tables', 'menu', 'marketing', 'warehouse', 'staff', 'checks', 'settings'];
export const SECTION_WRITE_ACTIONS: Partial<Record<SectionKey, ActionKey[]>> = {
  menu: ['editMenu'], staff: ['manageStaff'], checks: ['refundChecks'],
  warehouse: ['warehouseReceive', 'warehouseTransfer', 'warehouseWriteoff', 'warehouseCount', 'warehouseApprove',
    'warehouseRecipes', 'warehouseProduce', 'warehouseSettings'],
};

/** Подписи разделов — как в референсе. */
export const SECTION_LABELS: Record<SectionKey, string> = {
  statistics: 'Статистика',
  finance: 'Финансы',
  orders: 'Заказы',
  tables: 'Столы',
  menu: 'Меню',
  marketing: 'Маркетинг',
  warehouse: 'Склад',
  staff: 'Персонал',
  journal: 'Журнал',
  paymentReconciliation: 'Сверка оплат',
  checks: 'Чеки / Оплата',
  settings: 'Настройки',
};

/** Подписи дополнительных прав — как в референсе. */
export const ACTION_LABELS: Record<ActionKey, string> = {
  editMenu: 'Редактировать меню',
  refundChecks: 'Возврат / отмена чеков',
  exportReports: 'Экспорт отчётов',
  closeShift: 'Закрывать рабочие смены сотрудников',
  financeCashShifts: 'Кассовые смены: открытие и закрытие',
  acceptOrderPayments: 'Принимать оплату',
  printReceipts: 'Печатать чеки и счета',
  requestReceiptPrints: 'Отправлять заявки на печать',
  createDeliveryOrders: 'Оформлять доставку',
  viewAllOrders: 'Просматривать все заказы заведения',
  tillCancel: 'Отменять блюда и заказы',
  tillEdit: 'Менять заказ на любом этапе',
  tillRefunds: 'Оформлять возвраты',
  manageStaff: 'Управление сотрудниками',
  editPermissions: 'Редактирование прав доступа',
  warehouseReceive: 'Склад: приход и возврат поставщику',
  warehouseTransfer: 'Склад: перемещения',
  warehouseWriteoff: 'Склад: списания',
  warehouseCount: 'Склад: подсчёт остатков',
  warehouseApprove: 'Склад: проведение и сторнирование документов',
  warehouseRecipes: 'Склад: редактирование техкарт',
  warehouseProduce: 'Склад: производство заготовок',
  warehouseCosts: 'Склад: просмотр себестоимости',
  warehouseReports: 'Склад: отчёты',
  warehouseSettings: 'Склад: настройки и справочник',
};

const allSections = (v: boolean): Record<SectionKey, boolean> =>
  SECTION_KEYS.reduce((a, k) => ((a[k] = v), a), {} as Record<SectionKey, boolean>);
const allActions = (v: boolean): Record<ActionKey, boolean> =>
  ACTION_KEYS.reduce((a, k) => ((a[k] = v), a), {} as Record<ActionKey, boolean>);

const terminalDefaults = { acceptOrderPayments: true, printReceipts: false, requestReceiptPrints: true };

/** Дефолты по роли (зеркало бэкенда) — на случай, если permissions ещё не пришли. */
export function getDefaultPermissionsByRole(role: Role): EmployeePermissions {
  switch (role) {
    case 'OWNER':
      return { sections: allSections(true), actions: allActions(true), terminalAccess: true, adminAccess: true };
    case 'ADMIN':
      return {
        terminalAccess: false, adminAccess: true,
        sections: {
          statistics: false,
          finance: false,
          orders: true,
          tables: true,
          menu: true,
          marketing: false,
          warehouse: true,
          staff: true,
          journal: false,
          paymentReconciliation: false,
          checks: true,
          settings: false,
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
          tillCancel: false, tillEdit: false, tillRefunds: false,
          manageStaff: false,
          editPermissions: false,
          warehouseReceive: true, warehouseTransfer: true, warehouseWriteoff: true, warehouseCount: true,
          warehouseApprove: false, warehouseRecipes: true, warehouseProduce: true, warehouseCosts: true,
          warehouseReports: true, warehouseSettings: false,
        },
      };
    case 'WAITER':
      return { sections: { ...allSections(false), tables: true, menu: true, orders: true }, actions: { ...allActions(false), ...terminalDefaults }, terminalAccess: true, adminAccess: false };
    case 'KITCHEN':
    case 'BAR':
      return { sections: { ...allSections(false), orders: true }, actions: { ...allActions(false), ...terminalDefaults }, terminalAccess: false, adminAccess: false };
    default:
      return { sections: allSections(false), actions: allActions(false) };
  }
}

/**
 * Terminal rights that make an employee the till's staff (the server checks the same list). Without any of them the
 * terminal treats the employee as a waiter: bottom tabs only, and no payment while the till takes it.
 */
export const CASHIER_ACTIONS: ActionKey[] = ['viewAllOrders', 'printReceipts', 'createDeliveryOrders', 'financeCashShifts'];

/** Parts of the administration panel a cashier may open from the terminal («бэк-офис кассы»). */
export const OFFICE_KEYS: OfficeKey[] = ['cashShifts', 'transactions', 'supplies', 'warehouse', 'menu', 'tables', 'staff', 'shifts', 'statistics', 'journal'];
/** Reports have nothing to change: their level is always «view». */
export const OFFICE_VIEW_ONLY: OfficeKey[] = ['statistics', 'journal'];
/** A right to act with nothing to look at alone: its level is always «full». */
export const OFFICE_FULL_ONLY: OfficeKey[] = ['shifts'];
export const OFFICE_LABELS: Record<OfficeKey, string> = {
  cashShifts: 'Кассовые смены', transactions: 'Транзакции', supplies: 'Поставки', warehouse: 'Склад целиком', menu: 'Меню',
  tables: 'Столы и залы', staff: 'Сотрудники', shifts: 'Смены сотрудников', statistics: 'Статистика', journal: 'Журнал действий',
};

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
 * Rights of the register's back office (PWA officePermissions, mirror of the backend): the chosen parts of the
 * administration panel at their levels and nothing else. Reports stay view-only, approvals and settings stay with the panel.
 */
export function officePermissions(source: EmployeePermissions): EmployeePermissions {
  const office = source.office ?? {};
  const none = <T extends string>(keys: T[]) => Object.fromEntries(keys.map((key) => [key, false])) as Record<T, boolean>;
  const sections = none(SECTION_KEYS);
  const actions = none(ACTION_KEYS);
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
  // Supplies alone open the warehouse for its supplies; the whole warehouse includes them.
  const warehouse = office.warehouse === 'full' || office.supplies === 'full' ? 'full' : office.warehouse ?? office.supplies;
  open('warehouse', warehouse);
  if (warehouse) actions.warehouseCosts = true;
  if (office.supplies === 'full' || office.warehouse === 'full') actions.warehouseReceive = true;
  if (office.warehouse) actions.warehouseReports = true;
  if (office.warehouse === 'full') {
    for (const action of ['warehouseTransfer', 'warehouseWriteoff', 'warehouseCount', 'warehouseRecipes', 'warehouseProduce'] as const) actions[action] = true;
  }
  // The amounts of a cash shift are its report; correcting it needs the full level (usePermissions.officeLevel).
  actions.financeCashShifts = !!office.cashShifts;
  return { sections, actions, readOnlySections, office, terminalAccess: true, adminAccess: false,
    ...(source.workShiftRequired === undefined ? {} : { workShiftRequired: source.workShiftRequired }),
    ...(source.workShiftStart ? { workShiftStart: source.workShiftStart } : {}) };
}

function pick<T extends string>(keys: T[], src: unknown, fallback: Record<T, boolean>): Record<T, boolean> {
  const out = { ...fallback };
  if (src && typeof src === 'object') {
    for (const k of keys) {
      const v = (src as Record<string, unknown>)[k];
      if (typeof v === 'boolean') out[k] = v;
    }
  }
  return out;
}

/** Итоговые права: дефолты по роли + сохранённое. Владелец — всегда полный доступ. */
export function resolvePermissions(role: Role, stored: unknown): EmployeePermissions {
  const def = getDefaultPermissionsByRole(role);
  if (role === 'OWNER') {
    const operations = stored && typeof stored === 'object' ? (stored as Partial<EmployeePermissions>).ownerOperations : undefined;
    const defaults: OwnerOperations = { refunds: true, cancelOrders: true, cancelItems: true, printRequests: true };
    return { ...def, ownerOperations: pick(Object.keys(defaults) as (keyof OwnerOperations)[], operations, defaults) };
  }
  if (!stored || typeof stored !== 'object') return def;
  const s = stored as { sections?: unknown; actions?: unknown; readOnlySections?: unknown; terminalAccess?: unknown; adminAccess?: unknown; workShiftRequired?: unknown;
    workShiftStart?: unknown; office?: unknown; cashier?: unknown };
  const permissions: EmployeePermissions = {
    terminalAccess: typeof s.terminalAccess === 'boolean' ? s.terminalAccess : def.terminalAccess,
    adminAccess: typeof s.adminAccess === 'boolean' ? s.adminAccess : def.adminAccess,
    sections: pick(SECTION_KEYS, s.sections, def.sections),
    actions: pick(ACTION_KEYS, s.actions, def.actions),
  };
  if (typeof s.workShiftRequired === 'boolean') permissions.workShiftRequired = s.workShiftRequired;
  if (s.workShiftStart === 'self' || s.workShiftStart === 'approval') permissions.workShiftStart = s.workShiftStart;
  const office = pickOffice(s.office);
  if (permissions.terminalAccess && Object.keys(office).length) permissions.office = office;
  // A cashier's position (mirror of the backend): the stored answer, or the cash desk's back office when never asked.
  if (permissions.terminalAccess && !permissions.adminAccess) {
    if (typeof s.cashier === 'boolean') permissions.cashier = s.cashier;
    else if (permissions.office) permissions.cashier = true;
  }
  if (Array.isArray(s.readOnlySections)) {
    const selected = s.readOnlySections;
    permissions.readOnlySections = READ_ONLY_SECTION_KEYS.filter((key) => permissions.sections[key] && selected.includes(key));
    for (const section of permissions.readOnlySections) {
      for (const action of SECTION_WRITE_ACTIONS[section] ?? []) permissions.actions[action] = false;
    }
  }
  return permissions;
}

/** Проверка одного права: "sections.warehouse" / "actions.editMenu". */
export function hasPermission(perms: EmployeePermissions, path: string): boolean {
  const [group, key] = path.split('.') as ['sections' | 'actions', string];
  const bag = perms[group] as Record<string, boolean> | undefined;
  return !!bag && bag[key] === true;
}
