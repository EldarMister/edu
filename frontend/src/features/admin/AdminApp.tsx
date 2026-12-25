import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { TouchEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/hooks/usePermissions';
import type { SectionKey } from '@/types';
import { useT } from '@/lib/i18n';
import { ConnectionStatus, OfflineBanner } from '@/components/ConnectionStatus';
import { BrandLogo } from '@/components/BrandLogo';
import { SidebarProfile } from './components/SidebarProfile';
import { AdminProfilePage } from './pages/AdminProfilePage';
import { isMenuListView, keepMenuRowInPlace, MenuNavCategories, menuCategoryOf, MenuNavFold, useMenuNavCategories, type MenuListView } from './components/MenuNavCategories';
import { SidebarFlyout } from './components/SidebarFlyout';
import { SidebarPill } from './components/SidebarPill';
import { disconnectSocket, useSocketEvent } from '@/lib/socket';
import { applyOrderStatusToCache } from '@/lib/order-cache';
import { beep } from '@/lib/sound';
import { money } from '@/lib/format';
import { adminVoice } from '@/services/adminVoice';
import { useNotifications } from '@/store/notifications';
import type { AdministratorCall, Order, ReceiptPrintRequest } from '@/types';
import { useCanManageOrderRefunds, usePendingRefunds, useRefundUpdates } from '@/features/refunds/api';
import { RefundQueuePage } from '@/features/refunds/OrderRefunds';
import { ItemCancellationQueuePage } from '@/features/requests/ItemCancellationQueuePage';
import { useItemCancellationQueue, useItemCancellationUpdates } from '@/features/requests/item-cancellations';
import { REQUEST_TOAST_MS, requestToastMessage } from '@/features/requests/request-toast';
import {
  IconStats,
  IconOrders,
  IconTables,
  IconMenu,
  IconMarketing,
  IconStaff,
  IconSettings,
  IconJournal,
  IconWarehouse,
  IconMoney,
  IconApps,
  IconAi,
} from './components/icons';
import { StatisticsPage } from './pages/StatisticsPage';
import { StatisticsAbcPage } from './pages/StatisticsAbcPage';
import { StatisticsOverviewPage } from './pages/StatisticsOverviewPage';
import { StatisticsExpensesPage } from './pages/StatisticsExpensesPage';
import { STATISTICS_LABELS, STATISTICS_NAV, statisticsView, type StatisticsView } from './pages/statisticsViews';
import { OrdersPage } from './pages/OrdersPage';
import { ClientGroupsPage } from './pages/marketing/ClientGroupsPage';
import { ClientsPage } from './pages/marketing/ClientsPage';
import { LoyaltyExclusionsPage } from './pages/marketing/LoyaltyExclusionsPage';
import { LoyaltyProgramsPage } from './pages/marketing/LoyaltyProgramsPage';
import { marketingNav, PromotionsPage } from './pages/marketing/PromotionsPage';
import { TablesPage } from './pages/TablesPage';
import { MenuPage } from './pages/MenuPage';
import { ingredientCategoriesNav, MenuCategoryWorkspace, productCategoriesNav, selectedCategoryNav } from './pages/MenuCategoryWorkspace';
import { StaffPage } from './pages/StaffPage';
import { WorkShiftsPage, useWorkShiftRegister } from './pages/WorkShiftsPage';
import { WorkspaceLinks } from '@/components/WorkspaceLinks';
import { PositionsPage } from './pages/PositionsPage';
import { FinancePage } from './pages/finance/FinancePage';
import { useReceiptPrintRequests } from './api';
import { cashShiftKey, financeKey, useFinanceAccess } from './pages/finance/api';
import { FINANCE_NAV, PERSONNEL_NAV } from './pages/finance/navigation';
import { AuditPage } from './pages/AuditPage';
import { ReceiptPrintsPage } from './pages/ReceiptPrintsPage';
import { WarehouseSection } from './pages/warehouse/WarehouseSection';
import { WAREHOUSE_NAV, MENU_NAV, WORKSHOP_NAV_ITEM, warehouseViewAllowed, warehouseViewInUse, type WarehouseView, type MenuWorkspaceView } from './pages/warehouse/navigation';
import { useWarehousePolicy } from './pages/warehouse/settings-api';
import { useWarehouseLocations } from './pages/warehouse/api';
import { useWorkspaceScroll } from './pages/warehouse/workspace-route';
import { StationsPage } from './pages/StationsPage';
import { CashRegistersPage } from './pages/CashRegistersPage';
import { ONLINE_NAV, QR_NAV, useOnlineMenuStatus, useQrMenuStatus, type QrAdminView } from './pages/qr/api';
import { APPS_NAV, ATLAS_NAV_ITEM, AppsPage, appsNav, asAppKey, type AppKey, type AppsView } from './pages/apps/AppsPage';
import { AppInfoPage } from './pages/apps/AppInfoPage';
import { TillAppPage } from './pages/apps/TillAppPage';
import { AtlasSection, atlasTabs } from './pages/apps/AtlasSection';
import { atlasKey, useAtlasStatus } from './pages/apps/atlas-api';
import { OrdoSection } from './pages/apps/OrdoSection';
import { QueueDisplaySection } from './pages/apps/QueueDisplaySection';
import { ORDO_NAV, useOrdoStatus } from './pages/apps/ordo-api';
import { useQueueDisplayStatus } from './pages/apps/queue-api';
import { WorkspacePending } from './components/WorkspacePending';
import { EduAiPage } from './pages/ai/EduAiPage';
import { useAiStatus } from './pages/ai/ai-api';
import { OnlineMenuSection } from './pages/qr/OnlineMenuSection';
import { QrMenuSection } from './pages/qr/QrMenuSection';
import { WorkspaceHeaderProvider, WorkspaceTitleSlot, WorkspaceActionsSlot } from './pages/WorkspaceHeader';
import { GeneralSettingsPage } from '../settings/GeneralSettingsPage';
import { PaymentSettingsPage } from '../settings/PaymentSettingsPage';
import { OrderSettingsPage } from '../settings/OrderSettingsPage';
import { ReceiptSettingsPage } from '../settings/ReceiptSettingsPage';
import { BillingPage, asBillingTab } from '../settings/billing/BillingPage';
import { WarehouseSettingsPage } from './pages/warehouse/WarehouseSettingsPanels';
import { TaxesPage, TaxReportPage } from '../settings/TaxPages';
import { taxReportKey } from '../settings/taxes-api';
import './pages/warehouse/poster-workspace.css';
import './components/sidebar.css';
import './components/workspace-motion.css';

const UNITS = ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const TEENS = [
  'десять',
  'одиннадцать',
  'двенадцать',
  'тринадцать',
  'четырнадцать',
  'пятнадцать',
  'шестнадцать',
  'семнадцать',
  'восемнадцать',
  'девятнадцать',
];
const TENS = [
  '',
  '',
  'двадцать',
  'тридцать',
  'сорок',
  'пятьдесят',
  'шестьдесят',
  'семьдесят',
  'восемьдесят',
  'девяносто',
];
const HUNDREDS = [
  '',
  'сто',
  'двести',
  'триста',
  'четыреста',
  'пятьсот',
  'шестьсот',
  'семьсот',
  'восемьсот',
  'девятьсот',
];

function numberToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1000) return String(n);
  if (n === 0) return UNITS[0];
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(HUNDREDS[h]);
  if (rest >= 10 && rest < 20) {
    parts.push(TEENS[rest - 10]);
  } else {
    const t = Math.floor(rest / 10);
    const u = rest % 10;
    if (t) parts.push(TENS[t]);
    if (u) parts.push(UNITS[u]);
  }
  return parts.join(' ');
}

function receiptRequestVoice(request: ReceiptPrintRequest): string {
  const documentName = request.type === 'preliminary' ? 'счёта' : 'чека';
  const tableNumber = Number.isInteger(request.tableNumber)
    ? numberToWords(request.tableNumber)
    : String(request.tableNumber);
  const delivery = request.orderSource === 'delivery';
  const place = delivery ? 'Доставка' : `Стол номер ${tableNumber}`;
  return (
    request.voice?.text ??
    `${delivery ? '' : 'Официант '}${request.waiterName} отправил заявку на печать ${documentName}. ${place}.`
  );
}
// Settings follow the Poster sections; title is the page heading when it differs from the menu label.
const SETTINGS_NAV: { key: string; label: string; title?: string }[] = [
  { key: 'general', label: 'Общие', title: 'Настройки компании' },
  // Счета и тариф EDU POS — только владельцу.
  { key: 'billing', label: 'Оплата подписки' },
  { key: 'payments', label: 'Оплата и касса' },
  { key: 'orders', label: 'Заказы' },
  { key: 'receipt', label: 'Чек и ККМ' },
  { key: 'taxes', label: 'Налоги' },
  { key: 'warehouse', label: 'Склад', title: 'Складской учёт' },
];

// «Столы» has two pages, opened from the sidebar like the pages of the warehouse and the finances.
const TABLES_NAV = [
  { key: 'map', label: 'Редактор столов' },
  { key: 'list', label: 'Список столов' },
];

type Section =
  | 'stats'
  | 'orders'
  | 'requests'
  | 'tables'
  | 'menu'
  | 'marketing'
  | 'warehouse'
  | 'finance'
  | 'staff'
  | 'audit'
  | 'apps'
  | 'ai'
  | 'settings';

const NEXT_SIDEBAR_MODE = { expanded: 'compact', compact: 'hidden', hidden: 'expanded' } as const;
type SidebarMode = keyof typeof NEXT_SIDEBAR_MODE;
const SIDEBAR_TOGGLE_LABELS: Record<SidebarMode, string> = {
  expanded: 'Свернуть боковую панель до иконок',
  compact: 'Скрыть боковую панель',
  hidden: 'Развернуть боковую панель',
};

// perm — ключ доступа к разделу.
const SECTIONS: {
  key: Section;
  label: string;
  icon: typeof IconStats;
  perm?: SectionKey;
}[] = [
  { key: 'stats', label: 'Статистика', icon: IconStats, perm: 'statistics' },
  { key: 'orders', label: 'Заказы', icon: IconOrders, perm: 'orders' },
  { key: 'requests', label: 'Заявки', icon: IconJournal },
  { key: 'tables', label: 'Столы', icon: IconTables, perm: 'tables' },
  { key: 'menu', label: 'Меню', icon: IconMenu, perm: 'menu' },
  { key: 'warehouse', label: 'Склад', icon: IconWarehouse, perm: 'warehouse' },
  { key: 'marketing', label: 'Маркетинг', icon: IconMarketing, perm: 'marketing' },
  { key: 'staff', label: 'Персонал', icon: IconStaff, perm: 'staff' },
  { key: 'finance', label: 'Финансы', icon: IconMoney },
  { key: 'audit', label: 'Журнал', icon: IconJournal, perm: 'journal' },
  // «Приложения» с QR-меню внутри открыты тем же правом, что и «Меню».
  { key: 'apps', label: 'Приложения', icon: IconApps, perm: 'menu' },
  // Раздел появляется после подключения приложения EDU AI.
  { key: 'ai', label: 'EDU AI', icon: IconAi },
  { key: 'settings', label: 'Настройки', icon: IconSettings, perm: 'settings' },
];

/** Метка с числом ожидающих заявок у пункта меню; без заявок её нет. */
function NavBadge({ count, label, onPrimary = false, corner = false }: { count: number; label: string; onPrimary?: boolean; corner?: boolean }) {
  if (count <= 0) return null;
  return (
    <span
      className={`workspace-nav-badge grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[11px] font-semibold leading-none tabular-nums ${onPrimary ? 'bg-[#fff] text-[#2664d8]' : 'bg-danger text-white'} ${corner ? 'pointer-events-none absolute -right-1 -top-1' : ''}`}
      aria-label={`${label}: ${count}`}
      title={`${label}: ${count}`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

const MOBILE_NAV_EDGE_ZONE = 68;
const MOBILE_NAV_OPEN_DISTANCE = 72;
const MOBILE_NAV_CLOSE_DISTANCE = 40;
const MOBILE_NAV_VERTICAL_TOLERANCE = 48;

/**
 * The administration panel. With `office` it is the part of it a cashier opens from the terminal (/office): only the
 * sections the position's «Касса» rights name, under a bar of tiles in place of the sidebar.
 */
export function AdminApp({ office = false }: { office?: boolean } = {}) {
  const { user, logout } = useAuth();
  const qc = useQueryClient();
  const pushNotification = useNotifications((state) => state.push);
  const t = useT();
  const permissions = usePermissions();
  const { canSection, can } = permissions;
  const isOwner = permissions.isOwner;
  const isAdmin = permissions.effectiveRole === 'ADMIN';
  const canHandlePrintRequests = canSection('checks') && permissions.canOwnerOperation('printRequests');
  const canManageRefunds = useCanManageOrderRefunds();
  const canManageCancellations = (isAdmin || isOwner) && permissions.canEditSection('orders')
    && permissions.canOwnerOperation('cancelItems');
  const requestsNav = [
    ...(canManageRefunds ? [{ key: 'refunds', label: 'Заявки на возврат' }] : []),
    ...(canManageCancellations ? [{ key: 'cancellations', label: 'Отмены блюд' }] : []),
    ...(canHandlePrintRequests ? [{ key: 'receipts', label: 'Печать чека' }] : []),
  ];
  useRefundUpdates('admin', canManageRefunds);
  useItemCancellationUpdates('admin', canManageCancellations);
  // Счётчики ожидающих заявок у пунктов меню: те же списки, что на страницах, поэтому обновляются вместе с ними.
  const pendingRefunds = usePendingRefunds(canManageRefunds);
  const cancellationQueue = useItemCancellationQueue(canManageCancellations);
  const receiptRequests = useReceiptPrintRequests(canHandlePrintRequests);
  const requestCounts: Record<string, number> = {
    refunds: canManageRefunds ? pendingRefunds.data?.length ?? 0 : 0,
    cancellations: canManageCancellations ? cancellationQueue.data?.length ?? 0 : 0,
    receipts: canHandlePrintRequests
      ? receiptRequests.data?.filter((request) => request.source !== 'order' && request.status === 'pending').length ?? 0 : 0,
  };
  const requestsTotal = requestCounts.refunds + requestCounts.cancellations + requestCounts.receipts;
  // Заявки на начало смены: «Персонал» → «Смены».
  const canManageShifts = (isAdmin || isOwner) && canSection('staff') && can('actions.closeShift');
  const shiftRequests = useWorkShiftRegister(canManageShifts).data?.filter((employee) => employee.request).length ?? 0;
  // Atlas: заказы доставки принимает менеджер с доступом к «Заказам», даже без доступа к «Меню».
  const atlasLink = useAtlasStatus(canSection('menu') || canSection('orders'));
  const atlasConnected = !!atlasLink.data?.connected;
  const atlasInbox = atlasConnected && canSection('orders');
  const navBadges: Partial<Record<Section, Record<string, number>>> = {
    requests: requestCounts,
    staff: { shifts: canManageShifts ? shiftRequests : 0 },
    apps: { atlas: atlasInbox ? atlasLink.data?.newOrders ?? 0 : 0 },
  };
  useSocketEvent<{ kind?: string; number?: string; total?: number }>('atlas:updated', (event) => {
    void qc.invalidateQueries({ queryKey: atlasKey });
    if (event?.kind !== 'new' || !canSection('orders')) return;
    beep('notify');
    pushNotification({
      message: `${t('Новый заказ Atlas')} ${event.number ?? ''}${typeof event.total === 'number' ? ` · ${money(event.total)}` : ''}`,
      type: 'info', at: new Date().toISOString(), durationMs: REQUEST_TOAST_MS,
    });
  }, [canSection('orders'), pushNotification, t]);
  useSocketEvent<{ requestedByName?: string }>('staff:shift_request_updated', (event) => {
    if (!canManageShifts || !event?.requestedByName) return;
    beep('notify');
    pushNotification({
      message: `${t('Заявка на начало смены')} · ${event.requestedByName}`, type: 'info',
      at: new Date().toISOString(), durationMs: REQUEST_TOAST_MS,
    });
  }, [canManageShifts, pushNotification, t]);
  const financeAccess = useFinanceAccess(isAdmin);
  const mayPostFinances = isOwner || financeAccess.data?.allowed === true;
  const mayViewFinances = isOwner || financeAccess.data?.canViewAll === true;
  const mayUseCashShifts = can('actions.financeCashShifts') || mayViewFinances;
  const financeNav = FINANCE_NAV.filter(({ key }) => key === 'cashShifts' ? mayUseCashShifts
    : key === 'profitLoss' ? mayViewFinances && canSection('warehouse') && can('actions.warehouseCosts')
    : key === 'transactions' ? mayPostFinances : mayViewFinances);
  // In the cash desk's back office the shifts right alone opens only «Смены», not the employee list or stations.
  const officeStaffList = !office || !!permissions.permissions?.office?.staff;
  const personnelNav = PERSONNEL_NAV.filter(({ key }) =>
    (key !== 'positions' && key !== 'registers' || isOwner) && (key !== 'shifts' || can('actions.closeShift')) && (key === 'shifts' || officeStaffList));

  // EDU AI — для владельца и администраторов; что именно можно, сервер решает по правам пользователя.
  const aiStatus = useAiStatus(!office && (isOwner || isAdmin));
  const aiOpen = !office && !!aiStatus.data?.enabled && aiStatus.data.connected && aiStatus.data.state !== 'blocked';
  const sections = SECTIONS.filter((s) => {
    if (s.key === 'finance') return financeNav.length > 0;
    if (s.key === 'requests') return requestsNav.length > 0;
    if (s.key === 'apps') return canSection('menu') || atlasInbox;
    if (s.key === 'ai') return aiOpen;
    return !!s.perm && canSection(s.perm);
  });
  const [route, setRoute] = useSearchParams();
  const profileOpen = route.get('section') === 'profile';
  useWorkspaceScroll();
  const legacyStations = route.get('section') === 'menu' && route.get('view') === 'stations'
    && !canSection('menu') && canSection('staff');
  const legacyReceipts = route.get('section') === 'receipts';
  const section = (legacyReceipts ? 'requests' : legacyStations ? 'staff' : route.get('section') || (isOwner ? 'stats' : 'orders')) as Section;
  const requestedView = legacyReceipts ? 'receipts' : route.get('view');
  // ordo + добавляет в «Маркетинг» клиентов и программу лояльности.
  const ordo = useOrdoStatus(canSection('menu') || canSection('marketing'));
  const marketingItems = marketingNav(ordo.data?.connected);
  const requestsView = requestsNav.find(({ key }) => key === requestedView) ?? requestsNav[0];
  const showPrintRequests = section === 'requests' && requestsView?.key === 'receipts';
  const warehousePolicy = useWarehousePolicy(canSection('warehouse'));
  const warehouseLocations = useWarehouseLocations(canSection('warehouse'));
  function setSection(next: Section) {
    const defaults: Partial<Record<Section, string>> = {
      stats: 'overview', tables: 'map', menu: 'goods', apps: 'all', warehouse: 'balances', finance: financeNav[0]?.key, staff: 'employees', settings: 'general',
      requests: requestsNav[0]?.key, marketing: marketingItems[0].key,
    };
    const view = defaults[next];
    setRoute(view ? { section: next, view } : { section: next });
  }
  const [mobileNav, setMobileNav] = useState(false);
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>('expanded');
  const [sidebarFlyout, setSidebarFlyout] = useState<{ section: Section; anchor: HTMLButtonElement; pinned: boolean } | null>(null);
  const flyoutTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(flyoutTimer.current), []);
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);
  const restoreSidebarFocus = useRef(false);
  useEffect(() => {
    if (!restoreSidebarFocus.current) return;
    restoreSidebarFocus.current = false;
    sidebarToggleRef.current?.focus();
  }, [sidebarMode]);

  function scheduleFlyoutClose(section: Section) {
    clearTimeout(flyoutTimer.current);
    flyoutTimer.current = setTimeout(() => {
      setSidebarFlyout((current) => current?.section === section && !current.pinned ? null : current);
    }, 220);
  }
  const [collapsedSection, setCollapsedSection] = useState<Section | null>(null);
  // A closed section whose pages are shown while the sidebar highlight is dragged over it.
  const [previewSection, setPreviewSection] = useState<Section | null>(null);
  // Expenses show the finances: without access to them the page is not in the menu.
  const statsNav = STATISTICS_NAV.filter(({ key }) => key !== 'expenses' || mayViewFinances);
  const requestedStats = statisticsView(section === 'stats' ? route.get('view') : null);
  const statsView = requestedStats === 'expenses' && !mayViewFinances ? 'overview' : requestedStats;
  // «Поставки» alone open the warehouse section for that one page.
  const suppliesOnly = office && !permissions.permissions?.office?.warehouse;
  const warehouseView = (suppliesOnly ? 'supplies'
    : WAREHOUSE_NAV.some((item) => item.key === route.get('view')) ? route.get('view') : 'balances') as WarehouseView;
  const requestedMenuView = route.get('view') === 'ingredientCategories' ? 'categories' : route.get('view');
  const workshopNav = canSection('staff') ? [WORKSHOP_NAV_ITEM] : [];
  const menuNav = [...MENU_NAV, ...workshopNav];
  const menuView = menuNav.find((item) => item.key === requestedMenuView)?.key ?? 'goods';
  const menuCategories = useMenuNavCategories(section === 'menu' && canSection('menu') && !office);
  // Lists of categories opened or closed by hand; otherwise the open page shows its own.
  const [menuLists, setMenuLists] = useState<Partial<Record<MenuListView, boolean>>>({});
  const financeView = financeNav.find(({ key }) => key === route.get('view'))?.key ?? financeNav[0]?.key;
  const staffView = personnelNav.find(({ key }) => key === route.get('view'))?.key ?? personnelNav[0]?.key ?? 'employees';
  const tablesView = route.get('view') === 'list' ? 'list' : 'map';
  const staffTab = route.get('view') === 'waiter-report' ? 'waiter-orders' : 'employees';
  const settingsNav = SETTINGS_NAV.filter(({ key }) => key === 'billing' ? isOwner && !office : key !== 'warehouse'
    || (can('sections.warehouse') && can('actions.warehouseSettings')));
  // The former «ККМ» page is now part of «Чек и ККМ».
  const requestedSettings = route.get('view') === 'fiscal' ? 'receipt' : route.get('view');
  const settingsTab = settingsNav.find(({ key }) => key === requestedSettings) ?? settingsNav[0];
  const settingsView = settingsTab.key;
  // Без доступа к «Меню» в «Приложениях» открыт только кабинет Atlas — его входящие заказы.
  const appsView: AppsView = !canSection('menu') ? 'atlas' : route.get('view') === 'qr' ? 'qr' : route.get('view') === 'online' ? 'online'
    : route.get('view') === 'queue' ? 'queue' : route.get('view') === 'atlas' ? 'atlas' : route.get('view') === 'ordo' ? 'ordo' : 'all';
  // Страница «О приложении» открывается из каталога: ?view=all&app=qr|online|queue.
  const appInfo = section === 'apps' && appsView === 'all' ? asAppKey(route.get('app')) : null;
  const qrTab = QR_NAV.find(({ key }) => key === route.get('tab')) ?? QR_NAV[0];
  const qrView: QrAdminView = qrTab.key;
  const onlineTab = ONLINE_NAV.find(({ key }) => key === route.get('tab')) ?? ONLINE_NAV[0];
  const ordoTab = ORDO_NAV.find(({ key }) => key === route.get('tab')) ?? ORDO_NAV[0];
  const atlasNav = atlasTabs(canSection('menu'), canSection('orders'));
  const atlasTab = atlasNav.find(({ key }) => key === route.get('tab')) ?? atlasNav[0];
  // Онлайн-меню появляется в боковом меню после подключения.
  const onlineMenu = useOnlineMenuStatus(canSection('menu'));
  const qrMenu = useQrMenuStatus(canSection('menu'));
  const queueDisplay = useQueueDisplayStatus(canSection('menu'));
  const appsNavItems = canSection('menu')
    ? appsNav(qrMenu.data?.connected, onlineMenu.data?.connected, queueDisplay.data?.connected, atlasConnected, ordo.data?.connected)
    : atlasInbox ? [ATLAS_NAV_ITEM] : [];
  function openApp(app: AppKey, justConnected = false) {
    if (app === 'ai') return setRoute({ section: 'ai' });
    // Сразу после подключения — туда, где видно результат: ссылка онлайн-меню, отправленное в Atlas меню, страница в ordo +.
    setRoute(app === 'online' && justConnected ? { section: 'apps', view: 'online', tab: 'link' }
      : app === 'ordo' && justConnected ? { section: 'apps', view: 'ordo', tab: 'design' }
      : app === 'atlas' && justConnected ? { section: 'apps', view: 'atlas', tab: 'menu' } : { section: 'apps', view: app });
  }
  const marketingView = marketingItems.find(({ key }) => key === requestedView) ?? marketingItems[0];
  const posterWorkspace = ['stats', 'tables', 'menu', 'marketing', 'apps', 'ai', 'warehouse', 'finance', 'staff', 'settings'].includes(section);
  function setStatsView(view: StatisticsView) {
    const next = new URLSearchParams({ section: 'stats', view });
    if (section === 'stats') {
      for (const key of ['statsPeriod', 'statsFrom', 'statsTo', 'taxPeriod', 'taxFrom', 'taxTo']) {
        const value = route.get(key);
        if (value) next.set(key, value);
      }
    }
    setRoute(next);
  }
  function setWarehouseView(view: WarehouseView) { setRoute({ section: 'warehouse', view }); }
  function setMenuView(view: MenuWorkspaceView) {
    if (view !== menuView) setMenuLists({});
    setRoute({ section: 'menu', view });
  }
  function openMenuCategory(view: MenuListView, categories: string[]) {
    const next = new URLSearchParams({ section: 'menu', view, category: JSON.stringify(categories) });
    if (view === menuView) {
      for (const key of ['nameSort', 'taxSort', 'recipeSort']) {
        const value = route.get(key);
        if (value) next.set(key, value);
      }
    } else setMenuLists({});
    setRoute(next);
  }
  const edgeSwipe = useRef<{ x: number; y: number } | null>(null);
  const drawerPull = useRef<{ x: number; y: number } | null>(null);

  // Если текущий раздел стал недоступен (право отозвали) — уходим на первый доступный.
  useEffect(() => {
    if (profileOpen) return;
    if (section === 'finance' && isAdmin && financeAccess.isPending) return;
    if (section === 'ai' && aiStatus.isPending) return;
    if (sections.length > 0 && !sections.some((s) => s.key === section)) {
      setSection(sections[0].key);
    } else if (legacyStations || legacyReceipts) {
      const next = new URLSearchParams(route);
      next.set('section', section);
      if (legacyReceipts && requestsView) next.set('view', requestsView.key);
      setRoute(next, { replace: true });
    }
  }, [sections, section, isAdmin, financeAccess.isPending, aiStatus.isPending, legacyStations, legacyReceipts, requestsView, profileOpen, route, setRoute]);

  useEffect(() => {
    if (!mobileNav) {
      drawerPull.current = null;
    }
  }, [mobileNav]);
  const invalidateReceipts = () => qc.invalidateQueries({ queryKey: ['admin', 'receipt-prints'] });

  // Живое обновление: при изменении статуса заказа обновляем admin-данные.
  useSocketEvent<Order>('order:status_changed', (order) => {
    void qc.invalidateQueries({ queryKey: financeKey });
    void qc.invalidateQueries({ queryKey: cashShiftKey });
    void qc.invalidateQueries({ queryKey: taxReportKey });
    if (order.status === 'paid' || order.status === 'cancelled') {
      void qc.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'staff', 'shift-report'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'staff', 'waiter-report'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'staff', 'waiter-orders-report'] });
    }
    applyOrderStatusToCache(qc, order);
    qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
    qc.invalidateQueries({ queryKey: ['admin', 'tables'] });
    invalidateReceipts();
  });
  useSocketEvent('fiscal_receipt_updated', () => {
    void qc.invalidateQueries({ queryKey: taxReportKey });
  });
  useSocketEvent('table:status_changed', () => {
    qc.invalidateQueries({ queryKey: ['admin', 'halls'] });
    qc.invalidateQueries({ queryKey: ['admin', 'tables'] });
  });
  useSocketEvent('tables:updated', () => {
    qc.invalidateQueries({ queryKey: ['admin', 'halls'] });
    qc.invalidateQueries({ queryKey: ['admin', 'tables'] });
    qc.invalidateQueries({ queryKey: ['audit'] });
  });
  useSocketEvent('menu:updated', () => {
    qc.invalidateQueries({ queryKey: ['admin', 'menu'] });
    qc.invalidateQueries({ queryKey: ['admin', 'categories'] });
    qc.invalidateQueries({ queryKey: ['admin', 'category-trash'] });
    qc.invalidateQueries({ queryKey: ['admin', 'recipe-trash'] });
    qc.invalidateQueries({ queryKey: ['admin', 'dishes'] });
    qc.invalidateQueries({ queryKey: ['admin', 'sets'] });
    qc.invalidateQueries({ queryKey: ['admin', 'warehouse'] });
    qc.invalidateQueries({ queryKey: ['audit'] });
  });
  useSocketEvent('warehouse:updated', () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'warehouse'] });
  });
  useSocketEvent('settings:updated', () => {
    void invalidateReceipts();
    void qc.invalidateQueries({ queryKey: cashShiftKey });
    qc.invalidateQueries({ queryKey: ['settings'] });
    qc.invalidateQueries({ queryKey: ['admin', 'warehouse', 'locations'] });
    qc.invalidateQueries({ queryKey: ['admin', 'warehouse', 'goods-cost-columns'] });
    qc.invalidateQueries({ queryKey: ['admin', 'stats'] });
    qc.invalidateQueries({ queryKey: ['audit'] });
  });
  // Печать чека: новая заявка / решение по ней — обновляем список без перезагрузки.
  useSocketEvent<ReceiptPrintRequest>('receipt_print_request_created', (request) => {
    if (!canHandlePrintRequests) return;
    invalidateReceipts();
    beep('notify');
    pushNotification({
      message: requestToastMessage(t(request.type === 'preliminary' ? 'Новая заявка на печать счёта' : 'Новая заявка на печать чека'),
        { orderNumber: request.orderNumber, source: request.orderSource, tableNumber: request.tableNumber, requestedByName: request.waiterName }, t),
      type: 'info',
      orderId: request.orderId,
      orderNumber: request.orderNumber,
      at: request.createdAt,
      durationMs: REQUEST_TOAST_MS,
    });
    adminVoice.enqueue(receiptRequestVoice(request));
  });
  useSocketEvent<AdministratorCall>('administrator:called', (call) => {
    beep('notify');
    pushNotification({
      message: call.message,
      type: 'info',
      orderId: call.orderId,
      orderNumber: call.orderNumber,
      at: call.createdAt,
      durationMs: 12_000,
    });
    adminVoice.enqueue(call.voice?.text);
  });
  useSocketEvent('receipt_print_request_approved', invalidateReceipts);
  useSocketEvent('receipt_print_request_printed', invalidateReceipts);
  useSocketEvent('receipt_print_request_rejected', invalidateReceipts);

  function onLogout() {
    disconnectSocket();
    logout();
  }

  function openProfile() {
    if (!profileOpen) setRoute({ section: 'profile' });
    setMobileNav(false);
  }

  function go(s: Section) {
    setCollapsedSection(null);
    if (s !== section || route.has('editor')) setSection(s);
    setMobileNav(false);
  }

  function handleAppTouchStart(event: TouchEvent<HTMLDivElement>) {
    const isDesktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;
    if (mobileNav || isDesktop || (!isAdmin && !isOwner)) return;
    const touch = event.touches[0];
    if (!touch || touch.clientX > MOBILE_NAV_EDGE_ZONE) {
      edgeSwipe.current = null;
      return;
    }
    edgeSwipe.current = { x: touch.clientX, y: touch.clientY };
  }

  function handleAppTouchMove(event: TouchEvent<HTMLDivElement>) {
    const start = edgeSwipe.current;
    if (!start || mobileNav) return;
    const touch = event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dy) > MOBILE_NAV_VERTICAL_TOLERANCE && Math.abs(dy) > dx) {
      edgeSwipe.current = null;
      return;
    }
    if (dx > MOBILE_NAV_OPEN_DISTANCE && Math.abs(dy) < MOBILE_NAV_VERTICAL_TOLERANCE) {
      event.preventDefault();
      edgeSwipe.current = null;
      setMobileNav(true);
    }
  }

  function handleAppTouchEnd() {
    edgeSwipe.current = null;
  }

  function handleDrawerTouchStart(event: TouchEvent<HTMLDivElement>) {
    const touch = event.touches[0];
    if (!touch) return;
    drawerPull.current = { x: touch.clientX, y: touch.clientY };
  }

  function handleDrawerTouchMove(event: TouchEvent<HTMLDivElement>) {
    const start = drawerPull.current;
    const touch = event.touches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (dx < -MOBILE_NAV_CLOSE_DISTANCE && Math.abs(dx) > Math.abs(dy)) {
      drawerPull.current = null;
      setMobileNav(false);
    } else if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
      drawerPull.current = null;
    }
  }

  function handleDrawerTouchEnd() {
    drawerPull.current = null;
  }

  const current = sections.find((s) => s.key === section) ?? sections[0];
  const currentViewLabel = section === 'stats'
    ? statsView === 'sales' ? 'Статистика продаж' : statsView === 'abc' ? 'ABC' : STATISTICS_LABELS[statsView]
    : section === 'warehouse'
      ? WAREHOUSE_NAV.find((item) => item.key === warehouseView)?.label
      : section === 'menu' ? menuNav.find((item) => item.key === menuView)?.label
        : section === 'marketing' ? marketingView.label
        : section === 'finance' ? financeNav.find(({ key }) => key === financeView)?.label
          : section === 'staff' ? personnelNav.find(({ key }) => key === staffView)?.label
            : section === 'requests' ? requestsView?.label
            : section === 'tables' ? TABLES_NAV.find(({ key }) => key === tablesView)?.label
              : section === 'apps'
                ? appsView === 'qr' ? qrTab.title : appsView === 'online' ? onlineTab.title : appsView === 'ordo' ? ordoTab.title : appsView === 'atlas' ? atlasTab?.title ?? 'Atlas'
                  : appInfo === 'till' ? 'Касса для Windows' : appsNav(true, true, true, true, true).find(({ key }) => key === (appsView === 'queue' ? 'queue' : appInfo))?.label ?? APPS_NAV[0].label
              : section === 'ai' ? (route.get('view') === 'usage' ? 'Использование и оплата' : 'EDU AI')
              : section === 'settings' ? settingsTab.title ?? settingsTab.label : undefined;
  const categoryNav = section === 'menu' && menuView === 'categories' ? selectedCategoryNav(route, canSection('warehouse')) : null;
  const pageTitle = profileOpen ? t('Личный кабинет') : current ? t(categoryNav?.label ?? currentViewLabel ?? current.label) : '';
  const scrollOrdersHeader = !profileOpen && section === 'orders' && canSection('orders');
  useEffect(() => {
    const previous = document.title;
    document.title = pageTitle ? `${pageTitle} · EDU POS` : 'EDU POS';
    return () => { document.title = previous; };
  }, [pageTitle]);

  const officeViews: { key: string; label: string }[] = !office ? [] : section === 'warehouse'
    ? WAREHOUSE_NAV.filter((item) => (suppliesOnly ? item.key === 'supplies' : warehouseViewAllowed(item, permissions)
      && warehouseViewInUse(item.key, warehouseLocations.data?.locations.length ?? 0, warehousePolicy.data)))
    : section === 'menu' ? MENU_NAV.filter((item) => !['preparations', 'ingredients', 'packaging'].includes(item.key) || canSection('warehouse'))
      : section === 'stats' ? statsNav
        : section === 'finance' ? financeNav : section === 'staff' ? personnelNav : section === 'tables' ? TABLES_NAV
          : section === 'marketing' ? marketingItems : [];
  const officeView = section === 'warehouse' ? warehouseView : section === 'menu' ? menuView
    : section === 'stats' ? statsView : section === 'finance' ? financeView : section === 'tables' ? tablesView
      : section === 'marketing' ? marketingView.key : staffView;
  function openOfficeView(view: string) {
    if (section === 'warehouse') setWarehouseView(view as WarehouseView);
    else if (section === 'menu') setMenuView(view as MenuWorkspaceView);
    else if (section === 'stats') setStatsView(view as StatisticsView);
    else setRoute({ section, view });
  }

  const sidebarToggleLabel = SIDEBAR_TOGGLE_LABELS[sidebarMode];
  const sidebarToggle = (
    <button
      ref={sidebarToggleRef}
      type="button"
      className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-text-muted hover:bg-background hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
      aria-label={sidebarToggleLabel}
      title={sidebarToggleLabel}
      aria-controls="desktop-sidebar"
      aria-expanded={sidebarMode !== 'hidden'}
      onClick={() => {
        restoreSidebarFocus.current = true;
        setSidebarFlyout(null);
        setSidebarMode((mode) => NEXT_SIDEBAR_MODE[mode]);
      }}
    >
      <svg key={sidebarMode} className="workspace-sidebar-toggle-icon" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <rect x="3" y="4.5" width="18" height="15" rx="3" />
        {sidebarMode !== 'hidden' && <path d={sidebarMode === 'compact' ? 'M7 5v14' : 'M10 5v14'} />}
      </svg>
    </button>
  );

  const renderSidebar = (variant: 'desktop' | 'mobile') => {
    const compact = variant === 'desktop' && sidebarMode !== 'expanded';
    return <aside className={`workspace-sidebar flex h-full shrink-0 flex-col border-r border-border bg-white ${variant === 'desktop' ? 'w-full' : 'w-52'}`}>
      <div className={`workspace-brand workspace-enter flex h-16 shrink-0 items-center gap-2 ${compact ? 'justify-center' : 'justify-between px-5'}`}>
        {!compact && <BrandLogo />}
        {variant === 'desktop' && sidebarMode !== 'hidden' && sidebarToggle}
      </div>
      <nav aria-label={t('Разделы')} className={`workspace-nav workspace-stagger min-h-0 flex-1 space-y-1 overflow-y-auto py-2 ${compact ? 'no-scrollbar px-2' : 'app-scrollbar-subtle px-3'}`}>
        {sections.map((s) => {
          const Icon = s.icon;
          const active = s.key === section;
          const sectionChildren =
            s.key === 'warehouse'
              ? WAREHOUSE_NAV.filter(
                  (item) =>
                    warehouseViewAllowed(item, permissions) &&
                    warehouseViewInUse(item.key, warehouseLocations.data?.locations.length ?? 0, warehousePolicy.data),
                )
              : s.key === 'menu'
                ? MENU_NAV.filter((item) => !['preparations', 'ingredients', 'packaging'].includes(item.key) || canSection('warehouse'))
                : s.key === 'stats' ? statsNav
                  : s.key === 'finance' ? financeNav : s.key === 'staff' ? personnelNav : s.key === 'marketing' ? marketingItems
                    : s.key === 'requests' ? requestsNav : s.key === 'settings' ? settingsNav : s.key === 'apps' ? appsNavItems
                      : s.key === 'tables' ? TABLES_NAV : [];
          const children = s.key === 'menu' ? [...sectionChildren, ...workshopNav] : sectionChildren;
          const currentView = s.key === 'warehouse' ? warehouseView
            : s.key === 'menu' ? categoryNav?.key ?? menuView : s.key === 'stats' ? statsView : s.key === 'marketing' ? marketingView.key
              : s.key === 'finance' ? financeView : s.key === 'settings' ? settingsView : s.key === 'requests' ? requestsView?.key : s.key === 'apps' ? appsView
                : s.key === 'tables' ? tablesView : staffView;
          const hasChildren = children.length > 0;
          const expanded = hasChildren && ((active && collapsedSection !== s.key) || previewSection === s.key);
          const selectedSection = active && !hasChildren;
          const childrenId = `workspace-${variant}-${s.key}-children`;
          const flyout = compact && sidebarFlyout?.section === s.key ? sidebarFlyout : null;
          const childBadge = (view: string) => navBadges[s.key]?.[view] ?? 0;
          const sectionBadge = children.reduce((sum, item) => sum + childBadge(item.key), 0);
          const badgeLabel = t(s.key === 'apps' ? 'Новых заказов Atlas' : 'Ожидающих заявок');
          const navChildren = children.flatMap<{ key: string; label: string }>((item) => {
            if (s.key !== 'menu' || item.key !== 'categories') return [item];
            return canSection('warehouse') ? [productCategoriesNav, ingredientCategoriesNav] : [productCategoriesNav];
          });
          function openView(view: string) {
            if (s.key === 'menu' && view === ingredientCategoriesNav.key) {
              setRoute({ section: 'menu', view: 'categories', categoryType: 'ingredients' });
            } else if (!active || view !== (s.key === 'stats' ? statsView : currentView) || route.has('editor')
              || (hasCategories(view) && route.has('category'))) {
              if (s.key === 'warehouse') setWarehouseView(view as WarehouseView);
              else if (s.key === 'menu') setMenuView(view as MenuWorkspaceView);
              else if (s.key === 'stats') setStatsView(view as StatisticsView);
              else setRoute({ section: s.key, view });
            }
            setMobileNav(false);
            setSidebarFlyout(null);
            flyout?.anchor.focus();
          }
          /** The categories under «Товары» and «Техкарты». */
          const hasCategories = (key: string): key is MenuListView => s.key === 'menu' && isMenuListView(key);
          const categoryList = (key: string, shown: boolean) => {
            if (!active || !hasCategories(key) || !menuCategories[key].length) return null;
            const rows = menuCategories[key];
            const open = shown && (menuLists[key] ?? menuView === key);
            const selected = open && menuView === key ? menuCategoryOf(rows, route.get('category')) : undefined;
            const id = `${childrenId}-${key}`;
            const label = `${t('Категории')}: ${t(children.find((item) => item.key === key)?.label ?? '')}`;
            return {
              selected,
              fold: (onPrimary: boolean) => <MenuNavFold expanded={open} controls={id} label={label} onPrimary={onPrimary}
                tabIndex={shown ? undefined : -1} onToggle={() => setMenuLists((lists) => ({ ...lists, [key]: !open }))} />,
              list: <MenuNavCategories id={id} label={label} rows={rows} expanded={open} selected={selected} flyout={compact}
                onOpen={(row) => {
                  if (row.id !== selected || route.has('editor')) openMenuCategory(key, row.scope);
                  setMobileNav(false);
                  setSidebarFlyout(null);
                  flyout?.anchor.focus();
                }} />,
            };
          };
          if (compact) return (
            <div key={s.key}>
              <button type="button" aria-label={t(s.label)} title={t(s.label)}
                aria-expanded={hasChildren ? !!flyout : undefined}
                aria-controls={flyout ? childrenId : undefined}
                aria-current={active ? 'page' : undefined}
                className={`workspace-nav-section relative grid h-10 w-full place-items-center rounded-xl transition-colors ${active ? 'bg-primary text-white' : 'text-text-secondary hover:bg-background hover:text-text-primary'}`}
                onPointerEnter={(event) => {
                  if (!hasChildren || event.pointerType !== 'mouse') return;
                  clearTimeout(flyoutTimer.current);
                  const anchor = event.currentTarget;
                  setSidebarFlyout((current) => current?.section === s.key ? current : { section: s.key, anchor, pinned: false });
                }}
                onPointerLeave={(event) => {
                  if (event.pointerType === 'mouse' && flyout && !flyout.pinned) scheduleFlyoutClose(s.key);
                }}
                onClick={(event) => {
                  clearTimeout(flyoutTimer.current);
                  if (hasChildren) setSidebarFlyout(flyout?.pinned ? null : { section: s.key, anchor: event.currentTarget, pinned: true });
                  else go(s.key);
                }}>
                <span className="workspace-nav-label"><Icon /></span>
                <NavBadge count={sectionBadge} label={badgeLabel} corner />
              </button>
              {flyout && <SidebarFlyout id={childrenId} label={t(s.label)} anchor={flyout.anchor}
                focusOnOpen={flyout.pinned} onClose={() => setSidebarFlyout(null)}
                onPointerEnter={() => clearTimeout(flyoutTimer.current)}
                onPointerLeave={() => { if (!flyout.pinned) scheduleFlyoutClose(s.key); }}>
                {navChildren.map((item) => {
                  const categories = categoryList(item.key, true);
                  const selected = active && currentView === item.key && !categories?.selected;
                  const row = <button key={item.key} type="button" aria-current={selected ? 'page' : undefined}
                    className={`workspace-nav-child flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm leading-5 ${selected ? 'bg-primary/10 font-medium text-primary' : 'text-text-secondary hover:bg-background hover:text-text-primary'}`}
                    onClick={() => openView(item.key)}>
                    <span className="workspace-nav-label">{t(item.label)}</span>
                    <NavBadge count={childBadge(item.key)} label={badgeLabel} />
                  </button>;
                  return hasCategories(item.key) ? <div key={item.key}><div className="relative">{row}{categories?.fold(false)}</div>{categories?.list}</div> : row;
                })}
              </SidebarFlyout>}
            </div>
          );
          return (
            <div key={s.key}>
              <button
                type="button"
                onClick={() => {
                  if (!hasChildren) {
                    go(s.key);
                  } else if (!active) {
                    setCollapsedSection(null);
                    setSection(s.key);
                  } else {
                    setCollapsedSection(expanded ? s.key : null);
                  }
                }}
                data-nav-section={s.key}
                aria-expanded={hasChildren ? expanded : undefined}
                aria-controls={hasChildren ? childrenId : undefined}
                aria-current={selectedSection ? 'page' : undefined}
                className={`workspace-nav-section flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-[15px] font-medium transition-colors ${selectedSection ? 'bg-primary text-white' : 'text-text-secondary hover:bg-background hover:text-text-primary'}`}
              >
                <span className="workspace-nav-label items-center gap-3">
                  <Icon />
                  {t(s.label)}
                  {s.key === 'ai' && <span className={`ml-1 rounded-md px-1.5 text-[11px] font-semibold leading-[18px] ${selectedSection ? 'bg-white/20 text-white' : 'bg-success/15 text-success'}`}>New</span>}
                </span>
                <NavBadge count={sectionBadge} label={badgeLabel} onPrimary={selectedSection} />
              </button>
              {hasChildren && (
                <div
                  id={childrenId}
                  className="workspace-nav-collapse"
                  data-expanded={expanded}
                  aria-hidden={!expanded}
                >
                  <div className="min-h-0 overflow-hidden">
                    <div className="workspace-nav-children mb-2 mt-1.5 space-y-0.5">
                      {navChildren.map((item) => {
                        const categories = categoryList(item.key, expanded);
                        const selected = active && currentView === item.key && !categories?.selected;
                        const row = (
                          <button
                            key={item.key}
                            type="button"
                            tabIndex={expanded ? undefined : -1}
                            aria-current={selected ? 'page' : undefined}
                            onClick={(event) => {
                              if (active && s.key === 'menu') keepMenuRowInPlace(event.currentTarget);
                              openView(item.key);
                            }}
                            className={`workspace-nav-child flex w-full items-center justify-between gap-2 rounded-lg py-2 pl-[34px] pr-2 text-left text-sm leading-[21px] transition-colors ${selected ? 'bg-primary font-medium text-white' : 'text-text-secondary hover:bg-background hover:text-text-primary'}`}
                          >
                            <span className="workspace-nav-label">{t(item.label)}</span>
                            <NavBadge count={childBadge(item.key)} label={badgeLabel} onPrimary={selected} />
                          </button>
                        );
                        return hasCategories(item.key) ? <div key={item.key}><div className="relative">{row}{categories?.fold(selected)}</div>{categories?.list}</div> : row;
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {!compact && <SidebarPill onPreview={(key) => setPreviewSection(key as Section | null)} />}
      </nav>
      {!compact && <WorkspaceLinks current="admin" />}
      <SidebarProfile key={variant === 'desktop' ? sidebarMode : 'mobile'} name={user?.name}
        onOpenProfile={openProfile} onLogout={onLogout} compact={compact} />
    </aside>;
  };

  const workspaceHeader = (
    <header className={`workspace-header flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-white px-4 py-3 lg:px-6 ${scrollOrdersHeader ? 'sticky left-0' : ''}`}>
      <div className="flex min-w-0 flex-1 items-center gap-3 sm:min-w-40">
        {!office && <button
          className="relative -ml-1 shrink-0 rounded-lg p-1.5 text-text-secondary hover:bg-background lg:hidden"
          onClick={() => setMobileNav(true)}
          aria-label="Меню"
        >
          <NavBadge count={requestsTotal + (canManageShifts ? shiftRequests : 0)} label={t('Ожидающих заявок')} corner />
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>}
        {sidebarMode === 'hidden' && <div className="hidden shrink-0 items-center gap-2 border-r border-border pr-3 lg:flex">
          <BrandLogo />
          {sidebarToggle}
        </div>}
        <WorkspaceTitleSlot><h1 key={pageTitle} className="workspace-enter text-xl font-semibold text-text-primary lg:text-2xl">
          {pageTitle}
        </h1></WorkspaceTitleSlot>
      </div>
      <div className="contents sm:flex sm:min-w-0 sm:max-w-full sm:items-center sm:gap-3">
        <WorkspaceActionsSlot className="order-last basis-full empty:hidden sm:order-none sm:basis-auto" />
        <ConnectionStatus />
      </div>
    </header>
  );

  const mainColumn = (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <OfflineBanner inFlow={office} />
        {!scrollOrdersHeader && workspaceHeader}
        <main
          className={`workspace-main app-scrollbar-subtle flex-1 ${scrollOrdersHeader ? 'orders-workspace overflow-auto' : 'overflow-y-auto overflow-x-hidden p-4 lg:p-6'} ${posterWorkspace ? 'poster-workspace' : ''} ${showPrintRequests || ['tables', 'menu', 'staff'].includes(section) ? 'pt-2 lg:pt-3' : ''}`}
        >
          {scrollOrdersHeader && workspaceHeader}
            {profileOpen ? <AdminProfilePage /> : !current ? (
            <NoAccessScreen />
          ) : (
            <>
              {section === 'stats' && canSection('statistics') && (statsView === 'taxes' ? <TaxReportPage />
                : statsView === 'overview' ? <StatisticsOverviewPage /> : statsView === 'expenses' ? <StatisticsExpensesPage /> : statsView === 'abc' ? <StatisticsAbcPage /> : <StatisticsPage view={statsView} />)}
              {section === 'orders' && canSection('orders') && <OrdersPage />}
              {section === 'requests' && (requestsView?.key === 'refunds' ? <RefundQueuePage />
                : requestsView?.key === 'cancellations' ? <ItemCancellationQueuePage />
                  : showPrintRequests ? <ReceiptPrintsPage /> : <NoAccessScreen />)}
              {section === 'tables' && canSection('tables') && <TablesPage />}
              {section === 'marketing' && canSection('marketing') && (ordo.isLoading ? <WorkspacePending />
                : marketingView.key === 'clients' ? <ClientsPage /> : marketingView.key === 'clientGroups' ? <ClientGroupsPage />
                  : marketingView.key === 'programs' ? <LoyaltyProgramsPage /> : marketingView.key === 'exclusions' ? <LoyaltyExclusionsPage /> : <PromotionsPage />)}
              {section === 'menu' && canSection('menu') && <>
                {menuView === 'categories' ? <MenuCategoryWorkspace /> : <MenuPage view={menuView} />}
              </>}
              {section === 'apps' && appsView === 'atlas' && (canSection('menu') || canSection('orders')) && (
                <AtlasSection
                  view={atlasTab?.key ?? 'orders'}
                  onView={(tab) => setRoute({ section: 'apps', view: 'atlas', tab })}
                  onApps={() => setRoute({ section: 'apps', view: 'all' })}
                  onOpenApp={openApp}
                  onInfo={() => setRoute({ section: 'apps', view: 'all', app: 'atlas' })}
                />
              )}
              {section === 'apps' && appsView !== 'atlas' && canSection('menu') && (appsView === 'qr'
                ? <QrMenuSection
                    view={qrView}
                    onView={(tab) => setRoute({ section: 'apps', view: 'qr', tab })}
                    onApps={() => setRoute({ section: 'apps', view: 'all' })}
                    onOpenApp={openApp}
                  />
                : appsView === 'online'
                  ? <OnlineMenuSection
                      view={onlineTab.key}
                      onView={(tab) => setRoute({ section: 'apps', view: 'online', tab })}
                      onApps={() => setRoute({ section: 'apps', view: 'all' })}
                      onOpenApp={openApp}
                    />
                  : appsView === 'queue'
                    ? <QueueDisplaySection onApps={() => setRoute({ section: 'apps', view: 'all' })} onOpenApp={openApp} />
                  : appsView === 'ordo'
                    ? <OrdoSection
                        view={ordoTab.key}
                        onView={(tab) => setRoute({ section: 'apps', view: 'ordo', tab })}
                        onApps={() => setRoute({ section: 'apps', view: 'all' })}
                        onOpenApp={openApp}
                      />
                  : appInfo
                    ? appInfo === 'till' ? <TillAppPage onBack={() => setRoute({ section: 'apps', view: 'all' })} />
                    : <AppInfoPage key={appInfo} app={appInfo} onBack={() => setRoute({ section: 'apps', view: 'all' })} onOpen={openApp} />
                    : <AppsPage onInfo={(app) => setRoute({ section: 'apps', view: 'all', app })} />)}
              {section === 'ai' && !office && (isOwner || isAdmin) && <EduAiPage onOpenApp={() => setRoute({ section: 'apps', view: 'all', app: 'ai' })} />}
              {section === 'warehouse' && canSection('warehouse') && (
                <WarehouseSection
                  view={warehouseView}
                  onView={setWarehouseView}
                  onMenu={(view) => {
                    setMenuView(view);
                  }}
                />
              )}
              {section === 'finance' && financeView && <FinancePage key={financeView} view={financeView} />}
              {section === 'staff' && canSection('staff') && <>
                {staffView === 'stations' && <StationsPage />}
                {staffView === 'registers' && <CashRegistersPage />}
                {staffView === 'positions' && <PositionsPage />}
                {staffView === 'employees' && <StaffPage key={staffTab} initialTab={staffTab} />}
                {staffView === 'shifts' && <WorkShiftsPage />}
              </>}
              {section === 'audit' && canSection('journal') && <AuditPage />}
              {section === 'settings' && canSection('settings') && <>
                {settingsView === 'general' && <GeneralSettingsPage />}
                {settingsView === 'billing' && (
                  <BillingPage tab={asBillingTab(route.get('tab'))} onTab={(tab) => setRoute({ section: 'settings', view: 'billing', tab })} />
                )}
                {settingsView === 'payments' && <PaymentSettingsPage />}
                {settingsView === 'orders' && <OrderSettingsPage />}
                {settingsView === 'receipt' && <ReceiptSettingsPage />}
                {settingsView === 'taxes' && <TaxesPage />}
                {settingsView === 'warehouse' && <WarehouseSettingsPage />}
              </>}
            </>
          )}
        </main>
      </div>
  );

  if (office) {
    return (
      <WorkspaceHeaderProvider>
        <div className="flex h-full flex-col bg-background">
          <nav className="pos-office-bar" aria-label={t('Разделы')}>
            {/* A full navigation: the terminal starts with its own cache and socket. */}
            <a className="pos-tile pos-tile--fixed" href="/waiter">{t('Назад')}</a>
            <div className="pos-office-nav">
              {sections.map((item) => (
                <button key={item.key} type="button" aria-current={item.key === section ? 'page' : undefined}
                  className={`pos-tile${item.key === section ? ' pos-tile--accent' : ''}`} onClick={() => go(item.key)}>
                  {t(item.key === 'warehouse' && suppliesOnly ? 'Поставки' : item.label)}</button>
              ))}
            </div>
          </nav>
          {officeViews.length > 1 && (
            <nav className="pos-office-bar pos-office-bar--sub" aria-label={current ? t(current.label) : undefined}>
              <div className="pos-office-nav">
                {officeViews.map((item) => (
                  <button key={item.key} type="button" aria-current={item.key === officeView ? 'page' : undefined}
                    className={`pos-tile${item.key === officeView ? ' pos-tile--accent' : ''}`}
                    onClick={() => openOfficeView(item.key)}>{t(item.label)}</button>
                ))}
              </div>
            </nav>
          )}
          {mainColumn}
        </div>
      </WorkspaceHeaderProvider>
    );
  }

  return (
    <WorkspaceHeaderProvider>
    <div
      className={`flex h-full ${isOwner ? 'owner-workspace' : 'bg-background'}`}
      onTouchStart={handleAppTouchStart}
      onTouchMove={handleAppTouchMove}
      onTouchEnd={handleAppTouchEnd}
      onTouchCancel={handleAppTouchEnd}
    >
      {/* Desktop sidebar */}
      <div id="desktop-sidebar" data-mode={sidebarMode} aria-hidden={sidebarMode === 'hidden' || undefined}
        ref={(element) => { if (element) element.inert = sidebarMode === 'hidden'; }}
        className="workspace-desktop-sidebar hidden shrink-0 lg:block">
        {renderSidebar('desktop')}
      </div>

      {/* Mobile drawer */}
      {mobileNav && (
        <div data-radio-blocking className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setMobileNav(false)}
            onTouchMove={(event) => event.preventDefault()}
          />
          <div
            className="absolute inset-y-0 left-0 touch-pan-y"
            onTouchStart={handleDrawerTouchStart}
            onTouchMove={handleDrawerTouchMove}
            onTouchEnd={handleDrawerTouchEnd}
            onTouchCancel={handleDrawerTouchEnd}
          >
            {renderSidebar('mobile')}
          </div>
        </div>
      )}

      {mainColumn}
    </div>
    </WorkspaceHeaderProvider>
  );
}

/** Пустое состояние при отсутствии доступа к разделу. */
function NoAccessScreen() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-background text-text-light">
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      </div>
      <p className="text-base font-medium text-text-primary">У вас нет доступа к этому разделу</p>
      <p className="max-w-xs text-sm text-text-muted">
        Обратитесь к владельцу или администратору, чтобы открыть доступ.
      </p>
    </div>
  );
}
