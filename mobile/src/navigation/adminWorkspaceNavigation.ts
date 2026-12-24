import type { ActionKey } from '@/types';
import type { AppsView } from '@/services/api/qrMenu';

export type AdminSection = 'stats' | 'orders' | 'requests' | 'receipts' | 'tables' | 'menu' | 'warehouse' | 'staff' | 'audit' | 'apps' | 'ai' | 'finance' | 'settings' | 'profile'
  | 'marketing';
export type WarehouseView =
  | 'balances' | 'supplies' | 'processing' | 'transfers' | 'writeoffs' | 'movement'
  | 'inventory' | 'suppliers' | 'locations' | 'packages' | 'production';

export type MenuView = 'goods' | 'recipes' | 'preparations' | 'ingredients' | 'packaging' | 'categories' | 'ingredientCategories' | 'stations';
export type StatisticsView = 'overview' | 'sales' | 'products' | 'staff' | 'categories' | 'payments' | 'taxes' | 'abc';

export type RequestView = 'refunds' | 'cancellations' | 'receipts';

export type StaffView = 'employees' | 'shifts' | 'positions' | 'stations' | 'registers';

/** PWA marketingNav: «Скидки и акции»; ordo + adds the clients, their groups and the loyalty programme. */
export type MarketingView = 'clients' | 'clientGroups' | 'programs' | 'exclusions' | 'promotions';

export type FinanceView = 'transactions' | 'cashFlow' | 'profitLoss' | 'cashShifts' | 'cashHandover' | 'payroll' | 'accounts' | 'categories';

export interface CashHandoverFilter {
  date: string;
  employeeId: string;
}
export type SettingsView = 'general' | 'billing' | 'payments' | 'orders' | 'receipt' | 'taxes' | 'warehouse';

export type WorkspaceEntry =
  | { section: 'finance'; key: FinanceView; label: string }
  | { section: 'requests'; key: RequestView; label: string }
  | { section: 'settings'; key: SettingsView; label: string; title?: string }
  | { section: 'warehouse'; key: WarehouseView; label: string }
  | { section: 'menu'; key: MenuView; label: string }
  | { section: 'stats'; key: StatisticsView; label: string }
  | { section: 'staff'; key: StaffView; label: string }
  | { section: 'apps'; key: AppsView; label: string }
  | { section: 'marketing'; key: MarketingView; label: string }
  | { section: 'tables'; key: TablesWorkspaceView; label: string };

/** PWA TABLES_NAV: «Столы» has the map editor and the list as two sidebar entries. */
export type TablesWorkspaceView = 'map' | 'list';
export const tablesNavigation: Array<Extract<WorkspaceEntry, { section: 'tables' }>> = [
  { section: 'tables', key: 'map', label: 'Редактор столов' },
  { section: 'tables', key: 'list', label: 'Список столов' },
];

/** PWA statisticsViews.ts: report titles; as in Poster every report is its own menu item, no tabs inside a report page. */
export const STATISTICS_LABELS: Record<StatisticsView, string> = {
  overview: 'Обзор',
  sales: 'Продажи',
  products: 'Товары',
  staff: 'Сотрудники',
  categories: 'Категории',
  abc: 'ABC-анализ',
  payments: 'Оплаты',
  taxes: 'Налоги',
};

const STATISTICS_ORDER: readonly StatisticsView[] = ['overview', 'sales', 'staff', 'categories', 'products', 'abc', 'payments', 'taxes'];

export const statisticsNavigation: Array<Extract<WorkspaceEntry, { section: 'stats' }>> = STATISTICS_ORDER
  .map((key) => ({ section: 'stats' as const, key, label: STATISTICS_LABELS[key] }));

/** PWA currentViewLabel: «Продажи» is «Статистика продаж», ABC-анализ is «ABC», the rest are named by their label. */
export function statisticsTitle(view: StatisticsView) {
  return view === 'sales' ? 'Статистика продаж' : view === 'abc' ? 'ABC' : STATISTICS_LABELS[view];
}

type WarehousePolicy = {
  warehouseProductionEnabled: boolean;
  warehouseProcessingEnabled: boolean;
  productionInUse: boolean;
  processingInUse: boolean;
};

const warehouseEntries: Array<{ key: WarehouseView; label: string; permission?: ActionKey; costs?: boolean }> = [
  { key: 'balances', label: 'Остатки' },
  { key: 'supplies', label: 'Поставки', permission: 'warehouseReceive', costs: true },
  { key: 'processing', label: 'Переработки', permission: 'warehouseProduce', costs: true },
  { key: 'transfers', label: 'Перемещения', permission: 'warehouseTransfer' },
  { key: 'writeoffs', label: 'Списания', permission: 'warehouseWriteoff' },
  { key: 'movement', label: 'Отчёт по движению', permission: 'warehouseReports', costs: true },
  { key: 'inventory', label: 'Инвентаризации', permission: 'warehouseCount' },
  { key: 'suppliers', label: 'Поставщики', permission: 'warehouseSettings' },
  { key: 'locations', label: 'Склады', permission: 'warehouseSettings' },
  { key: 'packages', label: 'Фасовки', permission: 'warehouseSettings' },
  { key: 'production', label: 'Производства', permission: 'warehouseProduce' },
];
export const requestsNavigation: Array<Extract<WorkspaceEntry, { section: 'requests' }>> = [
  { section: 'requests', key: 'refunds', label: 'Заявки на возврат' },
  { section: 'requests', key: 'cancellations', label: 'Отмены блюд' },
  { section: 'requests', key: 'receipts', label: 'Печать чека' },
];
export const financeNavigation: Array<Extract<WorkspaceEntry, { section: 'finance' }>> = [
  { section: 'finance', key: 'transactions', label: 'Транзакции' },
  { section: 'finance', key: 'cashFlow', label: 'Движение денег' },
  { section: 'finance', key: 'profitLoss', label: 'Прибыли и убытки (P&L)' },
  { section: 'finance', key: 'cashShifts', label: 'Кассовые смены' },
  { section: 'finance', key: 'cashHandover', label: 'Сдача наличных' },
  { section: 'finance', key: 'payroll', label: 'Зарплата' },
  { section: 'finance', key: 'accounts', label: 'Счета' },
  { section: 'finance', key: 'categories', label: 'Категории' },
];
const marketingEntries: Array<Extract<WorkspaceEntry, { section: 'marketing' }>> = [
  { section: 'marketing', key: 'clients', label: 'Клиенты' },
  { section: 'marketing', key: 'clientGroups', label: 'Группы клиентов' },
  { section: 'marketing', key: 'programs', label: 'Программы лояльности' },
  { section: 'marketing', key: 'exclusions', label: 'Исключения' },
  { section: 'marketing', key: 'promotions', label: 'Скидки и акции' },
];
/** PWA marketingNav: with ordo + connected the cafe also has clients, their groups and the terms of the loyalty programme, as in Poster. */
export function marketingNavigation(ordoConnected: boolean | undefined) {
  return marketingEntries.filter(({ key }) => ordoConnected || key === 'promotions');
}
/**
 * PWA appsNav: «Все приложения» and, under it, the apps that are connected — QR-меню, Онлайн-меню, Табло заказов, Atlas, ordo +.
 * Until the statuses load only «Все приложения» is shown.
 */
export function appsNav(qr: boolean | undefined, online: boolean | undefined, queue: boolean | undefined, atlas?: boolean, ordo?: boolean):
  Array<Extract<WorkspaceEntry, { section: 'apps' }>> {
  return [
    { section: 'apps', key: 'all', label: 'Все приложения' },
    ...(qr ? [{ section: 'apps' as const, key: 'qr' as const, label: 'QR-меню' }] : []),
    ...(online ? [{ section: 'apps' as const, key: 'online' as const, label: 'Онлайн-меню' }] : []),
    ...(queue ? [{ section: 'apps' as const, key: 'queue' as const, label: 'Табло заказов' }] : []),
    ...(atlas ? [{ section: 'apps' as const, key: 'atlas' as const, label: 'Atlas' }] : []),
    ...(ordo ? [{ section: 'apps' as const, key: 'ordo' as const, label: 'ordo +' }] : []),
  ];
}
/** PWA ATLAS_NAV_ITEM: без доступа к «Меню» в «Приложениях» есть только кабинет Atlas — его входящие заказы. */
export const ATLAS_NAV_ITEM: Extract<WorkspaceEntry, { section: 'apps' }> = { section: 'apps', key: 'atlas', label: 'Atlas' };
/** PWA SETTINGS_NAV: the Poster settings sections; title names the page when it differs from the menu label. */
export const settingsNavigation: Array<Extract<WorkspaceEntry, { section: 'settings' }>> = [
  { section: 'settings', key: 'general', label: 'Общие', title: 'Настройки компании' },
  // Счета и тариф EDU POS — только владельцу.
  { section: 'settings', key: 'billing', label: 'Оплата подписки' },
  { section: 'settings', key: 'payments', label: 'Оплата и касса' },
  { section: 'settings', key: 'orders', label: 'Заказы' },
  { section: 'settings', key: 'receipt', label: 'Чек и ККМ' },
  { section: 'settings', key: 'taxes', label: 'Налоги' },
  { section: 'settings', key: 'warehouse', label: 'Склад', title: 'Складской учёт' },
];

/** The warehouse page needs the warehouse section and its settings permission, as in the PWA; «Оплата подписки» is the owner's. */
export function settingsEntries(canWarehouseSettings: boolean, isOwner = false) {
  return settingsNavigation.filter(({ key }) => key === 'billing' ? isOwner : key !== 'warehouse' || canWarehouseSettings);
}

const staffEntries: Array<Extract<WorkspaceEntry, { section: 'staff' }>> = [
  { section: 'staff', key: 'employees', label: 'Сотрудники' },
  { section: 'staff', key: 'shifts', label: 'Смены' },
  { section: 'staff', key: 'positions', label: 'Должности' },
  { section: 'staff', key: 'stations', label: 'Станции' },
  { section: 'staff', key: 'registers', label: 'Кассы' },
];

export function staffNavigation(isOwner: boolean, mayManageShifts = false) {
  // PWA PERSONNEL_NAV: positions and the cafe's tills («Кассы») are the owner's.
  return staffEntries.filter(({ key }) => (key !== 'positions' && key !== 'registers' || isOwner) && (key !== 'shifts' || mayManageShifts));
}

/** Legacy settings links: «ККМ» now lives on «Чек и ККМ», as in the PWA. */
export function resolveSettingsView(view: string | undefined) {
  return view === 'fiscal' ? 'receipt' : view;
}

export function resolveAdminSection(section: AdminSection | undefined, view: string | undefined): AdminSection | undefined {
  // Legacy links: stations moved from the menu to personnel, receipt prints into the requests group.
  if (section === 'receipts') return 'requests';
  return section === 'menu' && view === 'stations' ? 'staff' : section;
}

// PWA MENU_NAV: Товары, Техкарты, Полуфабрикаты*, Ингредиенты*, Упаковки*, the two category pages, Цехи (with staff access).
const menuEntries: Array<{ key: MenuView; label: string; requiresWarehouse?: boolean; requiresStaff?: boolean }> = [
  { key: 'goods', label: 'Товары' },
  { key: 'recipes', label: 'Техкарты' },
  { key: 'preparations', label: 'Полуфабрикаты', requiresWarehouse: true },
  { key: 'ingredients', label: 'Ингредиенты', requiresWarehouse: true },
  { key: 'packaging', label: 'Упаковки', requiresWarehouse: true },
  { key: 'categories', label: 'Категории товаров и тех. карт' },
  { key: 'ingredientCategories', label: 'Категории ингредиентов', requiresWarehouse: true },
  { key: 'stations', label: 'Цехи', requiresStaff: true },
];

/**
 * PWA warehouseViewAllowed: read-only warehouse access opens every view except the movement report,
 * cost views still require warehouseCosts.
 */
export function warehouseNavigation(canAction: (action: ActionKey) => boolean, warehouseCount: number, policy?: WarehousePolicy,
  readOnly = false, staffMode = false) {
  return warehouseEntries.filter(({ key, permission, costs }) => {
    if (staffMode && !['balances', 'processing', 'production', 'locations'].includes(key)) return false;
    if (costs && !canAction('warehouseCosts')) return false;
    if (permission && !canAction(permission) && !(readOnly && permission !== 'warehouseReports')) return false;
    if (key === 'transfers') return warehouseCount > 1;
    if (key === 'processing') return !!(policy?.warehouseProcessingEnabled || policy?.processingInUse);
    if (key === 'production') return !!(policy?.warehouseProductionEnabled || policy?.productionInUse);
    return true;
  }).map(({ key, label }) => ({ section: 'warehouse' as const, key, label }));
}

/**
 * PWA AdminApp officeViews: the pages the cash desk's back office offers under its sections. Its menu has no «Цехи» and
 * one «Категории» for the category pages; an app opens inside «Приложения», so that section has no bar of its own.
 */
export function officeViews(section: AdminSection, entries: readonly WorkspaceEntry[] = []): WorkspaceEntry[] {
  if (section === 'apps') return [];
  return entries.filter((entry) => entry.section !== 'menu' || (entry.key !== 'stations' && entry.key !== 'ingredientCategories'))
    .map((entry) => entry.section === 'menu' && entry.key === 'categories' ? { ...entry, label: 'Категории' } : entry);
}

export function menuNavigation(canUseWarehouse: boolean, canUseStaff = false) {
  return menuEntries.filter(({ requiresWarehouse, requiresStaff }) => (canUseWarehouse || !requiresWarehouse) && (canUseStaff || !requiresStaff))
    .map(({ key, label }) => ({ section: 'menu' as const, key, label }));
}
