import { WorkspaceSwitcher } from '@/components/WorkspaceSwitcher';
import { ScrollView, View, SafeAreaView } from '@/components/themed';
import React from 'react';
import { AppState, BackHandler, StyleSheet, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, Easing, LinearTransition, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming,
} from 'react-native-reanimated';
import { sheetTiming } from '@/components/motion';
import { NavPillView, useNavPill, type NavPillRow } from './AdminNavPill';
import { isMenuListView, MenuNavFold, useMenuNavCategories, type MenuListView } from './MenuNavCategories';
import { menuCategoryOf, type MenuCategoryRow } from '@/screens/admin/menuRecipeDraft';
import Constants from 'expo-constants';
import { Text } from '@/components/typography';
import { useNavigation, useRoute, type NavigationProp, type RouteProp } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';

import Svg, { Path, Rect } from 'react-native-svg';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { ConnectionStatus, OfflineBanner } from '@/components/ConnectionStatus';
import { BrandLogo } from '@/components/BrandLogo';
import { colors, fontSize, radius, spacing, useThemedStyle } from '@/theme';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { disconnectSocket, useSocketEvent } from '@/services/socket';
import { isRemotePushRegistered, notificationDeduper, unregisterPushDevice } from '@/services/push';
import { beep } from '@/lib/sound';
import { announceAdministratorCall, announceReceiptRequest, type AdministratorVoiceCall } from '@/services/adminVoice';
import { isPttBackgroundRuntimeActive } from '@/features/ptt/backgroundFlag';
import { useRadioOverlayBlocker } from '@/features/ptt/radioVisibility';
import { RefundQueuePage } from '@/features/refunds/OrderRefunds';
import { useCanManageOrderRefunds, usePendingRefunds } from '@/features/refunds/api';
import { useItemCancellationQueue } from '@/features/requests/itemCancellations';
import { REQUEST_TOAST_MS, requestToastMessage } from '@/features/requests/requestToast';
import { ItemCancellationQueuePage } from '@/features/requests/ItemCancellationQueuePage';
import { useNotifications } from '@/store/notifications';
import { ScreenTransition } from '@/components/ScreenTransition';
import { confirmEditorNavigation } from '@/components/EditorNavigationGuard';
import { StatisticsScreen } from '@/screens/admin/StatisticsScreen';
import { StatisticsAbcScreen } from '@/screens/admin/StatisticsAbcScreen';
import { StatisticsPeriodProvider } from '@/screens/admin/StatisticsPeriodContext';
import { AdminLoadingSkeleton } from '@/screens/admin/AdminLoadingSkeleton';
import { OrdersScreen } from '@/screens/admin/OrdersScreen';
import { TablesScreen, type TablesView } from '@/screens/admin/TablesScreen';
import { MenuScreen } from '@/screens/admin/MenuScreen';
import { StaffScreen } from '@/screens/admin/StaffScreen';
import { useWorkShiftRegister, WorkShiftsScreen } from '@/screens/admin/WorkShiftsScreen';
import { useReceiptPrintRequests } from '@/services/api/admin';
import { PositionsPanel } from '@/screens/admin/PositionsPanel';
import { PrepStationsPage } from '@/screens/admin/PrepStationsPage';
import { AuditScreen } from '@/screens/admin/AuditScreen';
import { AppsScreen } from '@/screens/admin/apps/AppsScreen';
import { AppInfoPage } from '@/screens/admin/apps/AppInfoPage';
import { QueueDisplaySection } from '@/screens/admin/apps/QueueDisplaySection';
import { OnlineMenuSection } from '@/screens/admin/qr/OnlineMenuSection';
import { QrMenuSection } from '@/screens/admin/qr/QrMenuSection';
import { AtlasSection } from '@/screens/admin/apps/AtlasSection';
import { OrdoSection } from '@/screens/admin/apps/OrdoSection';
import { ORDO_NAV, useOrdoStatus, type OrdoAdminView } from '@/services/api/ordo';
import { atlasKey, atlasTabs, useAtlasStatus, type AtlasView } from '@/services/api/atlas';
import { money } from '@/utils/format';
import {
  asAppKey, ONLINE_NAV, QR_NAV, useOnlineMenuStatus, useQrMenuStatus, type AppKey, type AppsView, type OnlineAdminView, type QrAdminView,
} from '@/services/api/qrMenu';
import { useQueueDisplayStatus } from '@/services/api/queueDisplay';
import { SettingsScreen, type SettingsNavigationGuard } from '@/screens/admin/SettingsScreen';
import { WarehouseScreen } from '@/screens/admin/WarehouseScreen';
import { TaxReportScreen } from '@/screens/admin/TaxReportScreen';
import { AdminProfileScreen } from '@/screens/admin/AdminProfileScreen';
import { useFinanceAccess } from '@/features/finance/api';
import { FinanceScreen } from '@/screens/admin/FinanceScreen';
import { CashRegistersPage } from '@/screens/admin/CashRegistersPage';
import { ClientGroupsPage } from '@/features/marketing/ClientGroupsPage';
import { ClientsPage } from '@/features/marketing/ClientsPage';
import { LoyaltyExclusionsPage } from '@/features/marketing/LoyaltyExclusionsPage';
import { LoyaltyProgramsPage } from '@/features/marketing/LoyaltyProgramsPage';
import { PromotionsPage } from '@/features/marketing/PromotionsPage';
import { ReceiptPrintsScreen } from '@/screens/admin/ReceiptPrintsScreen';
import { AdminIcon } from '@/screens/admin/adminIcons';
import { ToolButton, WorkspaceActionsSlot, WorkspaceHeaderProvider, useWorkspaceHeaderCount, useWorkspaceHeaderOneRow, useWorkspaceHeaderTabs, useWorkspaceHeaderTitle } from '@/screens/admin/WorkspaceHeader';
import { EduAiScreen } from '@/screens/admin/ai/EduAiScreen';
import { useAiStatus } from '@/services/api/ai';
import { useWarehouseLocations, useWarehousePolicy } from '@/services/api/warehouse';
import type { ReceiptPrintRequest, SectionKey } from '@/types';
import type { RootStackParamList, WarehouseEditorTarget } from './types';
import {
  ATLAS_NAV_ITEM, appsNav, financeNavigation, menuNavigation, requestsNavigation, resolveAdminSection, resolveSettingsView, settingsEntries, staffNavigation,
  statisticsNavigation, statisticsTitle, STATISTICS_LABELS, warehouseNavigation, type FinanceView, type SettingsView, type AdminSection as Section,
  type MenuView, type RequestView, type StaffView, type StatisticsView, type WarehouseView, type WorkspaceEntry,
} from './adminWorkspaceNavigation';
import { marketingNavigation, type MarketingView } from './adminWorkspaceNavigation';
import { tablesNavigation } from './adminWorkspaceNavigation';
import { officeViews } from './adminWorkspaceNavigation';
import { OfficeBars } from './OfficeBars';
import { Loading } from '@/components/ui';

type Group = WorkspaceEntry['section'];
type SectionIcon = { pwa: PwaIconName } | { admin: 'money' | 'ai' };
const NEXT_SIDEBAR = { expanded: 'compact', compact: 'hidden', hidden: 'expanded' } as const;
/** PWA SidebarFlyout w-56 and its px-3 py-2.5 / leading-5 rows. */
const FLYOUT_WIDTH = 224;
const FLYOUT_ITEM = 40;
/** The flyout is as high as its rows; the screen is the real limit, and a longer list scrolls. */
const FLYOUT_MAX_HEIGHT = 4000;
type SidebarMode = keyof typeof NEXT_SIDEBAR;
type MenuLists = Partial<Record<MenuListView, boolean>>;
/** PWA MenuNavCategories rows: py-1.5 on a wide screen, py-2 in the phone's drawer. */
const CATEGORY_ITEM = 30;
const SIDEBAR_LABEL: Record<SidebarMode, string> = {
  expanded: 'Свернуть боковую панель до иконок', compact: 'Скрыть боковую панель', hidden: 'Развернуть боковую панель',
};
const submenuLayout = LinearTransition.duration(180);

// PWA AdminApp SECTIONS: order and icons; finance and requests show up when they have entries.
const SECTIONS: {
  key: Section;
  label: string;
  icon: SectionIcon;
  perm?: SectionKey;
}[] = [
  { key: 'stats', label: 'Статистика', icon: { pwa: 'adminStats' }, perm: 'statistics' },
  { key: 'orders', label: 'Заказы', icon: { pwa: 'adminOrders' }, perm: 'orders' },
  { key: 'requests', label: 'Заявки', icon: { pwa: 'adminJournal' } },
  { key: 'tables', label: 'Столы', icon: { pwa: 'grid' }, perm: 'tables' },
  { key: 'menu', label: 'Меню', icon: { pwa: 'menu' }, perm: 'menu' },
  { key: 'warehouse', label: 'Склад', icon: { pwa: 'adminWarehouse' }, perm: 'warehouse' },
  { key: 'marketing', label: 'Маркетинг', icon: { pwa: 'adminMarketing' }, perm: 'marketing' },
  { key: 'staff', label: 'Персонал', icon: { pwa: 'adminStaff' }, perm: 'staff' },
  { key: 'finance', label: 'Финансы', icon: { admin: 'money' } },
  { key: 'audit', label: 'Журнал', icon: { pwa: 'adminJournal' }, perm: 'journal' },
  // PWA: «Приложения» с QR-меню внутри открыты тем же правом, что и «Меню».
  { key: 'apps', label: 'Приложения', icon: { pwa: 'adminApps' }, perm: 'menu' },
  // PWA: раздел появляется после подключения приложения EDU AI.
  { key: 'ai', label: 'EDU AI', icon: { admin: 'ai' } },
  { key: 'settings', label: 'Настройки', icon: { pwa: 'adminSettings' }, perm: 'settings' },
];

function SectionGlyph({ icon, color }: { icon: SectionIcon; color: string }) {
  return 'pwa' in icon ? <PwaIcon name={icon.pwa} size={20} color={color} /> : <AdminIcon name={icon.admin} size={20} color={color} />;
}

/**
 * Админ/владелец — порт PWA AdminApp (сайдбар → выезжающий drawer на мобиле). With `office` it is the part of the panel
 * a cashier opens from the cash desk (PWA /office): only the granted sections, under bars of tiles, with a way back.
 */
export function AdminNavigator({ office = false }: { office?: boolean } = {}) {
  return <WorkspaceHeaderProvider><AdminWorkspace office={office} /></WorkspaceHeaderProvider>;
}

function AdminWorkspace({ office }: { office: boolean }) {
  const t = useT();
  const { width, height } = useWindowDimensions();
  const [sidebarMode, setSidebarMode] = React.useState<SidebarMode>('expanded');
  const permanentMenu = !office && width >= 1024 && width > height;
  // The office has no sidebar, so its header follows the width alone (PWA lg:).
  const wideHeader = office ? width >= 1024 : permanentMenu;
  const sidebarWidth = !permanentMenu || sidebarMode === 'hidden' ? 0 : sidebarMode === 'compact' ? 56 : 208;
  const sidebarToggle = <SidebarToggle mode={sidebarMode} onPress={() => setSidebarMode(NEXT_SIDEBAR[sidebarMode])} />;
  // PWA .workspace-header:has(.ai-usage-pill): EDU AI keeps its header in one row on a phone.
  const oneRow = useWorkspaceHeaderOneRow() && width < 640;
  const inlineActions = oneRow || width >= 640;
  const route = useRoute<RouteProp<RootStackParamList, 'Admin'>>();
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const qc = useQueryClient();
  const push = useNotifications((s) => s.push);
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const { canAction, canSection, canEditSection, canOwnerOperation, effectiveRole, permissions: rights } = usePermissions();
  const isOwner = effectiveRole === 'OWNER';
  const isAdmin = effectiveRole === 'ADMIN' || isOwner;
  const canHandlePrintRequests = canSection('checks') && canOwnerOperation('printRequests');
  const canManageRefunds = useCanManageOrderRefunds();
  const canManageCancellations = isAdmin && canEditSection('orders') && canOwnerOperation('cancelItems');
  const requestEntries = React.useMemo(() => requestsNavigation.filter(({ key }) =>
    key === 'refunds' ? canManageRefunds : key === 'cancellations' ? canManageCancellations : canHandlePrintRequests),
  [canManageRefunds, canManageCancellations, canHandlePrintRequests]);

  const financeAccess = useFinanceAccess(isAdmin);
  const financeEntries = React.useMemo(() => financeNavigation.filter(({ key }) => (
    // PWA AdminApp: only the server's finance access opens these pages (the owner always).
    key === 'cashShifts' ? canAction('financeCashShifts') || isOwner || financeAccess.data?.canViewAll
      : key === 'transactions' ? isOwner || financeAccess.data?.allowed
      : key === 'profitLoss' ? (isOwner || financeAccess.data?.canViewAll)
        && canSection('warehouse') && canAction('warehouseCosts')
      : isOwner || financeAccess.data?.canViewAll
  )), [canAction, canSection, financeAccess.data, isOwner]);
  // PWA: EDU AI — для владельца и администраторов; что именно можно, сервер решает по правам пользователя.
  const aiStatus = useAiStatus(!office && isAdmin);
  const aiOpen = !office && isAdmin && !!aiStatus.data?.enabled && aiStatus.data.connected && aiStatus.data.state !== 'blocked';
  // PWA AdminApp: заказы доставки Atlas принимает менеджер с доступом к «Заказам», даже без доступа к «Меню».
  const atlasLink = useAtlasStatus(canSection('menu') || canSection('orders'));
  const atlasConnected = !!atlasLink.data?.connected;
  const atlasInbox = atlasConnected && canSection('orders');
  const sections = React.useMemo(
    () => SECTIONS.filter((s) => {
      if (s.key === 'finance') return financeEntries.length > 0;
      if (s.key === 'requests') return requestEntries.length > 0;
      if (s.key === 'ai') return aiOpen;
      if (s.key === 'apps') return canSection('menu') || atlasInbox;
      return !!s.perm && canSection(s.perm);
    }),
    [canSection, financeEntries.length, requestEntries.length, aiOpen, atlasInbox],
  );
  const [section, setSection] = React.useState<Section>(office ? route.params?.section ?? sections[0]?.key ?? 'stats' : isOwner ? 'stats' : 'orders');
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [collapsedGroup, setCollapsedGroup] = React.useState<Group | null>(null);
  const [statisticsView, setStatisticsView] = React.useState<StatisticsView>('overview');
  const [requestView, setRequestView] = React.useState<RequestView>('refunds');
  const [staffView, setStaffView] = React.useState<StaffView>('employees');
  // PWA ?section=menu&view=…&category=…; `lists`: categories opened or closed by hand, otherwise the open page shows its own.
  const [menu, setMenu] = React.useState<{ view: MenuView; categories: string[]; pick: number; lists: MenuLists }>(
    { view: 'goods', categories: [], pick: 0, lists: {} });
  const menuView = menu.view;
  const openMenu = React.useCallback((next: MenuView, categories: string[] = []) => setMenu((current) => ({
    view: next, categories, pick: current.pick + 1, lists: current.view === next ? current.lists : {},
  })), []);
  /** For a link: the page that is already open keeps its categories (the link is read again when access rights load). */
  const showMenu = React.useCallback((next: MenuView) => setMenu((current) => current.view === next ? current
    : { view: next, categories: [], pick: current.pick + 1, lists: {} }), []);
  const setMenuCategories = React.useCallback((categories: string[]) => setMenu((current) => ({ ...current, categories })), []);
  const menuChoice = React.useMemo(() => ({ categories: menu.categories, pick: menu.pick, onCategories: setMenuCategories }),
    [menu.categories, menu.pick, setMenuCategories]);
  const menuCategories = useMenuNavCategories(section === 'menu' && canSection('menu') && !office);
  const [tablesView, setTablesView] = React.useState<TablesView>('map');
  const [financeView, setFinanceView] = React.useState<FinanceView>('transactions');
  const [cashHandover, setCashHandover] = React.useState<{ date: string; employeeId: string }>();
  const [settingsView, setSettingsView] = React.useState<SettingsView>('general');
  const [appsView, setAppsView] = React.useState<AppsView>('all');
  const [qrView, setQrView] = React.useState<QrAdminView>('stats');
  /** PWA ?section=ai&view=usage: «Использование и оплата». */
  const [aiUsage, setAiUsage] = React.useState(false);
  const [atlasView, setAtlasView] = React.useState<AtlasView>('orders');
  const [onlineView, setOnlineView] = React.useState<OnlineAdminView>('stats');
  const [ordoView, setOrdoView] = React.useState<OrdoAdminView>('stats');
  const [marketing, setMarketing] = React.useState<{ view?: MarketingView; newGroup?: boolean }>({});
  const setMarketingView = (view?: MarketingView) => setMarketing({ view });
  // PWA ?view=all&app=…: the page «О приложении» opened from «Все приложения».
  const [appInfo, setAppInfo] = React.useState<AppKey | null>(null);
  const [focusCashShiftSettings, setFocusCashShiftSettings] = React.useState(false);
  const [warehouseView, setWarehouseView] = React.useState<WarehouseView>('balances');
  const [initialPurchaseId, setInitialPurchaseId] = React.useState<string>();
  const [warehouseEditor, setWarehouseEditor] = React.useState<WarehouseEditorTarget>();
  const [initialAccountId, setInitialAccountId] = React.useState<string>();
  const clearWorkspaceTarget = React.useCallback(() => {
    setFocusCashShiftSettings(false);
    setInitialPurchaseId(undefined);
    setWarehouseEditor(undefined);
    setInitialAccountId(undefined);
  }, []);
  const warehouseAccess = canSection('warehouse');
  const locations = useWarehouseLocations(warehouseAccess);
  const policy = useWarehousePolicy(warehouseAccess);
  const staffAccess = canSection('staff');
  const menuEntries = React.useMemo(() => menuNavigation(warehouseAccess, staffAccess), [warehouseAccess, staffAccess]);
  // PWA suppliesOnly: without «Склад целиком» the office opens only the supplies of the warehouse.
  const suppliesOnly = office && !rights?.office?.warehouse;
  const warehouseEntries = React.useMemo(() => warehouseAccess
    ? warehouseNavigation(canAction, locations.data?.locations.length ?? 0, policy.data, !canEditSection('warehouse'))
      .filter(({ key }) => !suppliesOnly || key === 'supplies') : [],
  [canAction, canEditSection, locations.data?.locations.length, policy.data, warehouseAccess, suppliesOnly]);
  const currentMenu = menuEntries.find((entry) => entry.key === menuView) ?? menuEntries[0];
  const menuScreenView = currentMenu?.key;
  const currentWarehouse = warehouseEntries.find((entry) => entry.key === warehouseView) ?? warehouseEntries[0];
  // PWA PERSONNEL_NAV: positions for the owner, shifts for whoever may close shifts.
  // PWA officeStaffList: in the office the shifts right alone opens only «Смены», not the employee list or stations.
  const staffList = !office || !!rights?.office?.staff;
  const staffEntries = React.useMemo(() => canSection('staff')
    ? staffNavigation(isOwner, canAction('closeShift')).filter(({ key }) => staffList || key === 'shifts') : [],
    [canAction, canSection, isOwner, staffList]);
  const currentStaff = staffEntries.find((entry) => entry.key === staffView) ?? staffEntries[0];
  // PWA: ordo + adds the clients and the loyalty programme to «Маркетинг».
  const ordo = useOrdoStatus(canSection('menu') || canSection('marketing'));
  const ordoConnected = !!ordo.data?.connected;
  const marketingEntries = React.useMemo(() => canSection('marketing') ? marketingNavigation(ordoConnected) : [], [canSection, ordoConnected]);
  const currentMarketing = marketingEntries.find(({ key }) => key === marketing.view) ?? marketingEntries[0];
  // PWA appsNav: the connected apps show up under «Приложения».
  const appsAccess = canSection('menu');
  const qrMenuStatus = useQrMenuStatus(appsAccess);
  const onlineMenuStatus = useOnlineMenuStatus(appsAccess);
  const queueDisplayStatus = useQueueDisplayStatus(appsAccess);
  const appsEntries = React.useMemo(() => appsAccess ? appsNav(qrMenuStatus.data?.connected, onlineMenuStatus.data?.connected,
    queueDisplayStatus.data?.connected, atlasConnected, ordoConnected) : atlasInbox ? [ATLAS_NAV_ITEM] : [],
  [appsAccess, qrMenuStatus.data?.connected, onlineMenuStatus.data?.connected, queueDisplayStatus.data?.connected, atlasConnected, ordoConnected, atlasInbox]);
  const workspaces = React.useMemo(() => ({
    stats: statisticsNavigation,
    finance: financeEntries,
    requests: requestEntries,
    settings: canSection('settings') ? settingsEntries(canSection('warehouse') && canAction('warehouseSettings'), isOwner) : [],
    menu: menuEntries,
    warehouse: warehouseEntries,
    staff: staffEntries,
    apps: appsEntries,
    marketing: marketingEntries,
    tables: canSection('tables') ? tablesNavigation : [],
  }), [canAction, canSection, financeEntries, requestEntries, menuEntries, warehouseEntries, staffEntries, isOwner, appsEntries, marketingEntries]);
  // PWA: без доступа к «Меню» в «Приложениях» открыт только кабинет Atlas — его входящие заказы.
  const currentAppsView: AppsView = canSection('menu') ? appsView : 'atlas';
  const atlasEntries = atlasTabs(canSection('menu'), canSection('orders'));
  const currentAtlas = atlasEntries.find(({ key }) => key === atlasView) ?? atlasEntries[0];
  const currentRequest = requestEntries.find((entry) => entry.key === requestView) ?? requestEntries[0];
  // PWA settingsTab: a page that is not available (the warehouse without its permission) falls back to «Общие».
  const currentSettings = workspaces.settings.find((entry) => entry.key === settingsView) ?? workspaces.settings[0];
  const currentSettingsView = currentSettings?.key ?? 'general';
  const currentFinanceView = financeEntries.find(({ key }) => key === financeView)?.key ?? financeEntries[0]?.key;
  const view = section === 'stats' ? statisticsView : section === 'finance' ? currentFinanceView
    : section === 'requests' ? currentRequest?.key : section === 'settings' ? currentSettingsView
    : section === 'warehouse' ? currentWarehouse?.key : section === 'staff' ? currentStaff?.key
    : section === 'apps' ? currentAppsView : section === 'marketing' ? currentMarketing?.key : section === 'tables' ? tablesView : currentMenu?.key;
  const activeWorkspace = workspaces[section as Group]?.find((entry) => entry.key === view);

  const current = sections.find((s) => s.key === section) ?? sections[0];
  React.useEffect(() => {
    const legacyReceipts = route.params?.section === 'receipts';
    const requested = resolveAdminSection(route.params?.section, route.params?.view);
    const requestedView = legacyReceipts ? 'receipts' : requested === 'settings' ? resolveSettingsView(route.params?.view) : route.params?.view;
    if (!requested || (requested !== 'profile' && !sections.some((s) => s.key === requested))) return;
    setSection(requested);
    clearWorkspaceTarget();
    setCollapsedGroup(null);
    const entry = workspaces[requested as Group]?.find(({ key }) => key === requestedView);
    if (requested === 'menu' && requestedView === 'ingredientCategories') showMenu('ingredientCategories');
    else if (entry?.section === 'menu') showMenu(entry.key);
    if (entry?.section === 'requests') setRequestView(entry.key);
    if (requested === 'staff') setStaffView(entry?.section === 'staff' ? entry.key : 'employees');
    if (entry?.section === 'warehouse') setWarehouseView(entry.key);
    const { editor, action, id } = route.params ?? {};
    if (requested === 'warehouse' && editor === 'preparation' && (action === 'recipe' || action === 'produce') && id) {
      setWarehouseEditor({ editor, action, id });
    } else if (requested === 'warehouse' && editor === 'purchase' && action === 'import') {
      setWarehouseEditor({ editor, action });
    }
    if (entry?.section === 'settings') setSettingsView(entry.key);
    if (entry?.section === 'finance') setFinanceView(entry.key);
    if (entry?.section === 'tables') setTablesView(entry.key);
    if (requested === 'apps') {
      // PWA: an app's cabinet opens by its view even before it is connected (it shows the app's page then).
      const appsTarget = (['all', 'qr', 'online', 'queue', 'atlas', 'ordo'] as const).find((key) => key === requestedView) ?? 'all';
      setAppsView(appsTarget);
      setAppInfo(appsTarget === 'all' ? asAppKey(route.params?.app) : null);
    }
    if (requested === 'marketing') setMarketingView(entry?.section === 'marketing' ? entry.key : undefined);
    if (requested === 'ai') setAiUsage((requestedView as string | undefined) === 'usage');
    if (requested === 'stats') {
      const report = Object.keys(STATISTICS_LABELS).find((key): key is StatisticsView => key === requestedView);
      setStatisticsView(report ?? 'overview');
    }
  }, [route.params?.section, route.params?.view, route.params?.orderId, route.params?.ordersFilter, route.params?.editor, route.params?.action,
    route.params?.id, route.params?.app, sections, workspaces, clearWorkspaceTarget, showMenu]);

  // PWA AdminApp: счётчики ожидающих заявок у пунктов меню — те же списки, что на страницах.
  const pendingRefunds = usePendingRefunds(canManageRefunds);
  const cancellationQueue = useItemCancellationQueue(canManageCancellations);
  const receiptRequests = useReceiptPrintRequests(canHandlePrintRequests);
  const canManageShifts = isAdmin && canSection('staff') && canAction('closeShift');
  const shiftRegister = useWorkShiftRegister(canManageShifts, 60_000);
  const navBadges = React.useMemo<NavBadges>(() => ({
    requests: {
      refunds: canManageRefunds ? pendingRefunds.data?.length ?? 0 : 0,
      cancellations: canManageCancellations ? cancellationQueue.data?.length ?? 0 : 0,
      receipts: canHandlePrintRequests
        ? receiptRequests.data?.filter((request) => request.source !== 'order' && request.status === 'pending').length ?? 0 : 0,
    },
    staff: { shifts: canManageShifts ? shiftRegister.data?.filter((employee) => employee.request).length ?? 0 : 0 },
  }), [canManageRefunds, pendingRefunds.data, canManageCancellations, cancellationQueue.data, canHandlePrintRequests,
    receiptRequests.data, canManageShifts, shiftRegister.data]);
  const badgeTotal = Object.values(navBadges).reduce((sum, group) => sum + Object.values(group ?? {}).reduce((a, b) => a + b, 0), 0);
  // PWA navBadges.apps: new Atlas orders at «Atlas» in the menu; the burger badge counts requests only.
  const drawerBadges = React.useMemo<NavBadges>(() => ({ ...navBadges, apps: { atlas: atlasInbox ? atlasLink.data?.newOrders ?? 0 : 0 } }),
    [navBadges, atlasInbox, atlasLink.data?.newOrders]);
  useSocketEvent<{ kind?: string; number?: string; total?: number }>('atlas:updated', (event) => {
    void qc.invalidateQueries({ queryKey: atlasKey });
    if (event?.kind !== 'new' || !canSection('orders')) return;
    push({ message: `${t('Новый заказ Atlas')} ${event.number ?? ''}${typeof event.total === 'number' ? ` · ${money(event.total)}` : ''}`,
      type: 'info', at: new Date().toISOString(), durationMs: REQUEST_TOAST_MS });
    void beep('notify');
  }, [qc, canSection, push, t]);
  useSocketEvent<{ requestedByName?: string }>('staff:shift_request_updated', (event) => {
    if (!canManageShifts || !event?.requestedByName) return;
    // With push registered the server's push about the same request becomes this toast (services/push); the event
    // carries no request id to dedupe the two, so the socket speaks only when there is no push.
    if (isRemotePushRegistered() || (AppState.currentState !== 'active' && isPttBackgroundRuntimeActive())) return;
    push({ message: `${t('Заявка на начало смены')} · ${event.requestedByName}`, type: 'info', at: new Date().toISOString(), durationMs: REQUEST_TOAST_MS });
    void beep('notify');
  }, [canManageShifts, push, t]);

  // PWA AdminApp: a paid or changed order refreshes the money pages that are open (the orders themselves are in useRealtimeSync).
  useSocketEvent<{ status?: string }>('order:status_changed', (order) => {
    const closed = order?.status === 'paid' || order?.status === 'cancelled';
    for (const queryKey of [['admin', 'finance'], ['cash-shifts'], ['admin', 'stats', 'taxes'],
      ...(closed ? [['admin', 'stats'], ['admin', 'staff', 'shift-report'], ['admin', 'staff', 'waiter-orders-report']] : [])]) {
      void qc.invalidateQueries({ queryKey });
    }
  }, [qc]);
  useSocketEvent('fiscal_receipt_updated', () => { void qc.invalidateQueries({ queryKey: ['admin', 'stats', 'taxes'] }); }, [qc]);
  useSocketEvent('settings:updated', () => { void qc.invalidateQueries({ queryKey: ['cash-shifts'] }); }, [qc]);

  const invalidateReceipts = () => { void qc.invalidateQueries({ queryKey: ['admin', 'receipt-prints'] }); };
  useSocketEvent<ReceiptPrintRequest>('receipt_print_request_created', (request) => {
    if (!canHandlePrintRequests) return;
    invalidateReceipts();
    if (AppState.currentState !== 'active' && (isRemotePushRegistered() || isPttBackgroundRuntimeActive())) return;
    const message = requestToastMessage(t(request.type === 'preliminary' ? 'Новая заявка на печать счёта' : 'Новая заявка на печать чека'),
      { orderNumber: request.orderNumber, source: request.orderSource, tableNumber: request.tableNumber, requestedByName: request.waiterName }, t);
    if (notificationDeduper.claim({ notificationId: `receipt:${request.id}:created`, type: 'info', orderId: request.orderId }, message)) {
      push({ message, type: 'info', orderId: request.orderId, at: request.createdAt, durationMs: REQUEST_TOAST_MS });
      void beep('notify');
    }
    announceReceiptRequest(request);
  }, [qc, push, canHandlePrintRequests, t]);
  useSocketEvent('receipt_print_request_approved', invalidateReceipts, [qc]);
  useSocketEvent('receipt_print_request_printed', invalidateReceipts, [qc]);
  useSocketEvent('receipt_print_request_rejected', invalidateReceipts, [qc]);
  useSocketEvent<AdministratorVoiceCall>('administrator:called', (call) => {
    if (AppState.currentState !== 'active' && (isRemotePushRegistered() || isPttBackgroundRuntimeActive())) return;
    if (notificationDeduper.claim({ type: 'info', orderId: call.orderId }, call.message)) {
      push({ message: call.message, type: 'info', orderId: call.orderId, orderNumber: call.orderNumber, at: call.createdAt, durationMs: 12_000 });
      void beep('notify');
    }
    announceAdministratorCall(call);
  }, [push]);

  // Если текущий раздел стал недоступен (право отозвали) — уходим на первый доступный.
  React.useEffect(() => {
    if (section === 'finance' && effectiveRole === 'ADMIN' && financeAccess.isPending) return;
    if (section === 'ai' && aiStatus.isPending) return;
    // The office has no cabinet to fall back to: with nothing granted it says so.
    if (office && !sections.length) return;
    if (section !== 'profile' && !sections.some((s) => s.key === section)) {
      setSection(sections[0]?.key ?? 'profile');
    }
  }, [section, sections, effectiveRole, financeAccess.isPending, aiStatus.isPending, office]);

  // PWA EditorNavigationGuard: every editor (settings included) registers through useEditorDirty.
  const guardNavigation = (next: () => void) => confirmEditorNavigation(next);

  // PWA EditorNavigationGuard never blocks the way to /login: logout leaves without the dialog.
  const onLogout = () => {
    void unregisterPushDevice();
    disconnectSocket();
    logout();
  };

  const go = (s: Section) => {
    const group = s as Group;
    const hasChildren = !!workspaces[group]?.length;
    if (group && hasChildren && s === section) {
      setCollapsedGroup((current) => current === group ? null : group);
      return;
    }
    guardNavigation(() => {
      navigation.setParams({ section: undefined, view: undefined, orderId: undefined, ordersFilter: undefined, editor: undefined, action: undefined, id: undefined });
      setSection(s);
      clearWorkspaceTarget();
      setCollapsedGroup(null);
      // PWA setSection: a section always opens on its first page, not on the one left last time.
      if (s === 'stats') setStatisticsView('overview');
      if (s === 'tables') setTablesView('map');
      if (s === 'menu') openMenu('goods');
      if (s === 'warehouse') setWarehouseView('balances');
      if (s === 'finance') {
        setCashHandover(undefined);
        setFinanceView(financeEntries[0]?.key ?? 'transactions');
      }
      if (s === 'staff') setStaffView('employees');
      if (s === 'settings') setSettingsView('general');
      if (s === 'requests' && requestEntries[0]) setRequestView(requestEntries[0].key);
      if (s === 'apps') {
        setAppsView('all');
        setAppInfo(null);
      }
      if (s === 'marketing') setMarketingView(marketingEntries[0]?.key);
      if (s === 'ai') setAiUsage(false);
      if (!hasChildren) setDrawerOpen(false);
    });
  };
  function selectStatistics(next: StatisticsView) {
    if (next === statisticsView) return;
    navigation.setParams({ section: undefined, view: undefined, orderId: undefined, ordersFilter: undefined, editor: undefined, action: undefined, id: undefined });
    setStatisticsView(next);
  }
  function goToWorkspace(entry: WorkspaceEntry, categories: string[] = []) {
    const change = () => {
      navigation.setParams({ section: undefined, view: undefined, orderId: undefined, ordersFilter: undefined, editor: undefined, action: undefined, id: undefined });
      setSection(entry.section);
      clearWorkspaceTarget();
      if (entry.section === 'menu') openMenu(entry.key, categories);
      if (entry.section === 'staff') setStaffView(entry.key);
      if (entry.section === 'stats') setStatisticsView(entry.key);
      if (entry.section === 'requests') setRequestView(entry.key);
      if (entry.section === 'warehouse') setWarehouseView(entry.key);
      if (entry.section === 'finance') {
        setCashHandover(undefined);
        setFinanceView(entry.key);
      }
      if (entry.section === 'settings') setSettingsView(entry.key);
      if (entry.section === 'tables') setTablesView(entry.key);
      if (entry.section === 'marketing') setMarketingView(entry.key);
      if (entry.section === 'apps') {
        setAppsView(entry.key);
        setAppInfo(null);
        if (entry.key === 'atlas') setAtlasView('orders');
        if (entry.key === 'qr') setQrView(QR_NAV[0].key);
        if (entry.key === 'online') setOnlineView(ONLINE_NAV[0].key);
        if (entry.key === 'ordo') setOrdoView(ORDO_NAV[0].key);
      }
      setCollapsedGroup(null);
      setDrawerOpen(false);
    };
    const same = entry.section === section && (entry.section === 'stats' ? entry.key === statisticsView : entry.key === view)
      // «Все приложения» leaves an app's page for the catalog.
      && !(entry.section === 'apps' && appInfo)
      // «Товары» and «Техкарты» leave a category for the whole list.
      && !(entry.section === 'menu' && isMenuListView(entry.key) && (categories.length || menu.categories.length));
    if (same) setDrawerOpen(false);
    else guardNavigation(change);
  }
  const openDrawer = React.useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = React.useCallback(() => setDrawerOpen(false), []);
  const edgeSwipe = React.useMemo(() => Gesture.Pan().enabled(!office && !drawerOpen && !permanentMenu).maxPointers(1)
    .activeOffsetX(16).failOffsetY([-16, 16])
    .onTouchesDown((event, manager) => {
      if ((event.allTouches[0]?.absoluteX ?? 999) > 24) manager.fail();
    })
    .onStart(() => { runOnJS(openDrawer)(); }), [drawerOpen, office, openDrawer, permanentMenu]);

  const openCashHandover = React.useCallback((date: string, employeeId: string) => {
    navigation.setParams({ section: undefined, view: undefined, orderId: undefined, ordersFilter: undefined, editor: undefined, action: undefined, id: undefined });
    clearWorkspaceTarget();
    setCashHandover({ date, employeeId });
    setSection('finance');
    setFinanceView('cashHandover');
    setCollapsedGroup(null);
  }, [clearWorkspaceTarget, navigation]);
  const canOpenPurchase = warehouseEntries.some(({ key }) => key === 'supplies') && canAction('warehouseCosts');
  const canOpenAccountCashFlow = financeEntries.some(({ key }) => key === 'cashFlow');
  const openPurchase = React.useCallback((id: string) => {
    navigation.setParams({ section: undefined, view: undefined, orderId: undefined, ordersFilter: undefined, editor: undefined, action: undefined, id: undefined });
    clearWorkspaceTarget();
    setSection('warehouse');
    setWarehouseView('supplies');
    setInitialPurchaseId(id);
    setCollapsedGroup(null);
  }, [clearWorkspaceTarget, navigation]);
  const openAccountCashFlow = React.useCallback((id: string) => {
    navigation.setParams({ section: undefined, view: undefined, orderId: undefined, ordersFilter: undefined, editor: undefined, action: undefined, id: undefined });
    clearWorkspaceTarget();
    setSection('finance');
    setFinanceView('cashFlow');
    setInitialAccountId(id);
    setCollapsedGroup(null);
  }, [clearWorkspaceTarget, navigation]);
  const openCashShiftSettings = React.useCallback(() => {
    navigation.setParams({ section: undefined, view: undefined, orderId: undefined, ordersFilter: undefined, editor: undefined, action: undefined, id: undefined });
    clearWorkspaceTarget();
    setSection('settings');
    // PWA CashShiftsPage link: «Оплата и касса» scrolled to the cash shift settings (#cash-shift-settings).
    setSettingsView('payments');
    setFocusCashShiftSettings(true);
    setCollapsedGroup(null);
  }, [clearWorkspaceTarget, navigation]);
  // PWA openApp: EDU AI opens its own section; right after connecting — where the result is seen.
  const appsRoute = React.useCallback((next: AppsView, info: AppKey | null = null) => {
    navigation.setParams({ section: undefined, view: undefined, app: undefined });
    setAppsView(next);
    setAppInfo(info);
  }, [navigation]);
  const openApp = React.useCallback((app: AppKey, justConnected = false) => {
    if (app === 'ai') {
      navigation.setParams({ section: undefined, view: undefined, app: undefined });
      setSection('ai');
      setAiUsage(false);
      setCollapsedGroup(null);
      return;
    }
    appsRoute(app);
    if (app === 'qr') setQrView(QR_NAV[0].key);
    if (app === 'online') setOnlineView(justConnected ? 'link' : ONLINE_NAV[0].key);
    if (app === 'atlas') setAtlasView(justConnected ? 'menu' : 'orders');
    if (app === 'ordo') setOrdoView(justConnected ? 'design' : ORDO_NAV[0].key);
  }, [appsRoute, navigation]);
  // PWA EduAiPage onOpenApp: the page «О приложении» of EDU AI.
  const openAiApp = React.useCallback(() => {
    navigation.setParams({ section: undefined, view: undefined, orderId: undefined, ordersFilter: undefined, editor: undefined, action: undefined, id: undefined, app: undefined });
    clearWorkspaceTarget();
    setSection('apps');
    setAppsView('all');
    setAppInfo('ai');
    setCollapsedGroup(null);
  }, [clearWorkspaceTarget, navigation]);
  const hasSection = !!current && current.key === section;
  const orderId = route.params?.orderId;
  const ordersFilter = route.params?.ordersFilter;
  const staffTab = route.params?.view === 'waiter-report' ? 'waiter' : 'current';
  const statisticsReport = statisticsView;
  const sectionContent = React.useMemo(() => (
    section === 'profile' ? <AdminProfileScreen /> : !hasSection ? <NoAccessScreen /> : section === 'stats' ? (
      <StatisticsPeriodProvider view={statisticsReport} onView={selectStatistics}><View style={styles.flex}>
        {statisticsReport === 'taxes' ? <TaxReportScreen /> : statisticsReport === 'abc' ? <StatisticsAbcScreen />
          : <StatisticsScreen view={statisticsReport} />}
      </View></StatisticsPeriodProvider>
    ) : section === 'orders' ? (
      <OrdersScreen initialOrderId={orderId} initialFilter={ordersFilter} />
    ) : section === 'requests' ? (
      currentRequest?.key === 'refunds' ? <RefundQueuePage />
        : currentRequest?.key === 'cancellations' ? <ItemCancellationQueuePage />
          : currentRequest?.key === 'receipts' ? <ReceiptPrintsScreen initialOrderId={orderId} /> : <NoAccessScreen />
    ) : section === 'tables' ? (
      <TablesScreen view={tablesView} />
    ) : section === 'menu' ? (
      <MenuScreen view={menuScreenView ?? 'goods'} choice={menuChoice} />
    ) : section === 'warehouse' ? (
      <WarehouseScreen view={currentWarehouse?.key ?? 'balances'} initialPurchaseId={initialPurchaseId}
        initialEditor={warehouseEditor} />
    ) : section === 'staff' ? (
      currentStaff?.key === 'positions' && isOwner ? (
        <ScrollView contentContainerStyle={styles.staffPage} keyboardShouldPersistTaps="handled">
          <PositionsPanel />
        </ScrollView>
      ) : currentStaff?.key === 'registers' && isOwner ? <CashRegistersPage />
        : currentStaff?.key === 'stations' ? <PrepStationsPage /> : currentStaff?.key === 'shifts' ? <WorkShiftsScreen />
        : <StaffScreen key={staffTab} initialTab={staffTab} onOpenCashHandover={openCashHandover} />
    ) : section === 'marketing' ? (
      ordo.isLoading ? <AdminLoadingSkeleton /> : currentMarketing?.key === 'clients' ? <ClientsPage />
        : currentMarketing?.key === 'clientGroups' ? <ClientGroupsPage create={marketing.newGroup} />
        : currentMarketing?.key === 'programs' ? <LoyaltyProgramsPage onOpenGroups={(newGroup) => setMarketing({ view: 'clientGroups', newGroup })} />
          : currentMarketing?.key === 'exclusions' ? <LoyaltyExclusionsPage /> : <PromotionsPage />
    ) : section === 'audit' ? (
      <AuditScreen />
    ) : section === 'apps' ? (
      currentAppsView === 'atlas' ? <AtlasSection view={currentAtlas?.key ?? 'orders'} onView={(tab) => confirmEditorNavigation(() => setAtlasView(tab))}
        onInfo={() => confirmEditorNavigation(() => appsRoute('all', 'atlas'))}
        infoPage={<AppInfoPage app="atlas" onBack={() => appsRoute('all')} onOpen={openApp} />} />
      : !canSection('menu') ? <NoAccessScreen /> : appsView === 'qr'
        ? <QrMenuSection view={qrView} onView={(tab) => confirmEditorNavigation(() => setQrView(tab))} onApps={() => appsRoute('all')} onOpenApp={openApp} />
        : appsView === 'online'
          ? <OnlineMenuSection view={onlineView} onView={(tab) => confirmEditorNavigation(() => setOnlineView(tab))} onApps={() => appsRoute('all')}
            onOpenApp={openApp} />
          : appsView === 'queue' ? <QueueDisplaySection onApps={() => appsRoute('all')} onOpenApp={openApp} />
          : appsView === 'ordo' ? <OrdoSection view={ordoView} onView={(tab) => confirmEditorNavigation(() => setOrdoView(tab))}
            onApps={() => appsRoute('all')} onOpenApp={openApp} />
            : appInfo ? <AppInfoPage key={appInfo} app={appInfo} onBack={() => appsRoute('all')} onOpen={openApp} />
              : <AppsScreen onInfo={(app) => appsRoute('all', app)} />
    ) : section === 'ai' ? (
      isAdmin ? <EduAiScreen usage={aiUsage} onUsage={setAiUsage} onOpenApp={openAiApp} onOpenPurchase={canOpenPurchase ? openPurchase : undefined} /> : <NoAccessScreen />
    ) : section === 'finance' ? (
      currentFinanceView ? <FinanceScreen view={currentFinanceView} handover={cashHandover} initialAccountId={initialAccountId}
        onOpenPurchase={canOpenPurchase ? openPurchase : undefined}
        onOpenAccountCashFlow={canOpenAccountCashFlow ? openAccountCashFlow : undefined}
        onOpenCashShiftSettings={isOwner && canSection('settings') ? openCashShiftSettings : undefined} /> : null
    ) : section === 'settings' ? (
      <SettingsScreen key={currentSettingsView} view={currentSettingsView} onOpenView={setSettingsView}
        focusCashShifts={focusCashShiftSettings} />
    ) : null
  // selectStatistics only reads state that is already a dependency.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [menuScreenView, menuChoice, currentWarehouse?.key, currentStaff?.key, staffTab, isOwner, hasSection, orderId, section, statisticsReport,
    currentFinanceView, currentRequest?.key, currentSettingsView, canSection, cashHandover, openCashHandover, tablesView, ordersFilter,
    initialPurchaseId, warehouseEditor, initialAccountId, canOpenPurchase, openPurchase, canOpenAccountCashFlow, openAccountCashFlow,
    openCashShiftSettings, focusCashShiftSettings, appsView, qrView, isAdmin, aiUsage, openAiApp, currentAppsView, currentAtlas?.key,
    onlineView, ordoView, appInfo, appsRoute, openApp, ordo.isLoading, currentMarketing?.key, marketing.newGroup]);

  // PWA currentViewLabel: the open workspace names the page.
  const viewLabel = section === 'stats' ? statisticsTitle(statisticsView)
    : section === 'settings' ? currentSettings?.title ?? currentSettings?.label
    : section === 'apps' && currentAppsView === 'atlas' ? currentAtlas?.title ?? 'Atlas'
    // PWA: the open QR tab names the page.
    : section === 'apps' && appsView === 'qr' ? QR_NAV.find(({ key }) => key === qrView)?.title
    : section === 'ai' ? aiUsage ? 'Использование и оплата' : undefined
    : section === 'apps' && appsView === 'online' ? ONLINE_NAV.find(({ key }) => key === onlineView)?.title
    : section === 'apps' && appsView === 'ordo' ? ORDO_NAV.find(({ key }) => key === ordoView)?.title
    : section === 'apps' ? appsNav(true, true, true, true, true).find(({ key }) => key === (appsView === 'all' ? appInfo : appsView))?.label ?? 'Все приложения'
    : activeWorkspace?.label;
  const pageTitle = section === 'profile' ? 'Личный кабинет' : current ? viewLabel ?? current.label : '';
  const actions = <WorkspaceActionsSlot style={oneRow ? styles.headerActionsTight : inlineActions ? styles.headerActions : styles.headerActionsRow} />;
  const officePages = office ? officeViews(section, workspaces[section as Group]) : [];
  // The server says whether the transactions are open; until then the office waits instead of claiming there is no access.
  const officeOpening = office && section === 'finance' && financeAccess.isPending && financeView === 'transactions';

  return (
    <GestureDetector gesture={edgeSwipe}>
    <SafeAreaView style={[styles.safe, isOwner && styles.ownerSurface]} edges={office ? ['bottom'] : ['top', 'bottom']}>
      {office ? <OfficeBars section={section}
        sections={sections.map(({ key, label }) => ({ key, label: key === 'warehouse' && suppliesOnly ? 'Поставки' : label }))}
        onSection={(key) => go(key as Section)}
        views={officePages} view={view === 'ingredientCategories' ? 'categories' : view}
        viewsLabel={current?.label}
        onView={(key) => { const page = officePages.find((entry) => entry.key === key); if (page) goToWorkspace(page); }}
        onBack={() => guardNavigation(() => useAuth.getState().setWorkspace('terminal'))} /> : null}
      <OfflineBanner inFlow={office} />
      <View style={[styles.header, oneRow && styles.headerOneRow, wideHeader && { marginLeft: sidebarWidth, paddingHorizontal: spacing.xl }]}>
        <View style={styles.headerLeft}>
          {permanentMenu && sidebarMode === 'hidden' ? sidebarToggle : null}
          {office ? null : <FastPressable onPress={() => setDrawerOpen(true)} hitSlop={8} style={[styles.burger, permanentMenu && { display: 'none' }]} accessibilityLabel="Меню">
            <PwaIcon name="menu" size={22} color={colors.textSecondary} strokeWidth={2} />
            <NavBadge count={badgeTotal} corner />
          </FastPressable>}
          <HeaderTitle title={t(pageTitle)} large={wideHeader} />
        </View>
        {inlineActions ? actions : null}
        <ConnectionStatus />
        {inlineActions ? null : actions}
      </View>

      <ScreenTransition style={[styles.body, permanentMenu && { marginLeft: sidebarWidth }]} transitionKey={section}>
        {officeOpening ? <Loading text="Загрузка…" /> : sectionContent}
      </ScreenTransition>

      {!office && (!permanentMenu || sidebarWidth > 0) ? <AdminDrawer
        key={permanentMenu ? 'desktop' : 'mobile'}
        visible={permanentMenu || drawerOpen}
        sidebarWidth={sidebarWidth}
        toggle={permanentMenu ? sidebarToggle : undefined}
        permanent={permanentMenu}
        sections={sections}
        current={section}
        activeWorkspace={activeWorkspace}
        collapsedGroup={collapsedGroup}
        workspaces={workspaces}
        badges={drawerBadges}
        onSwitchWorkspace={guardNavigation}
        profileName={user?.name}
        onSelect={go}
        onSelectWorkspace={goToWorkspace}
        menuCategories={menuCategories}
        menuFilter={menu.categories}
        menuLists={menu.lists}
        onMenuList={(key, open) => setMenu((current) => ({ ...current, lists: { ...current.lists, [key]: open } }))}
        onClose={closeDrawer}
        onLogout={onLogout}
      /> : null}
    </SafeAreaView>
    </GestureDetector>
  );
}

function HeaderTitle({ title, large }: { title: string; large: boolean }) {
  const count = useWorkspaceHeaderCount();
  // PWA WorkspaceHeaderTitle: a page (an app's page) names itself, with a back button.
  const page = useWorkspaceHeaderTitle();
  const tabs = useWorkspaceHeaderTabs();
  const single = !!page?.onBack || !!page?.leading || !!tabs;
  return <View style={[styles.titleRow, single && styles.titleRowBack]}>
    {page?.leading ? <View style={styles.headerLeading}>{page.leading}</View> : null}
    {page?.onBack ? <FastPressable onPress={page.onBack} accessibilityRole="button" accessibilityLabel={page.backLabel} accessibilityHint={page.backHint}
      style={styles.headerBack}>
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={colors.primary} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="m15 5-7 7 7 7" />
      </Svg>
    </FastPressable> : null}
    <Text style={[styles.headerTitle, large && !page?.leading && styles.headerTitleLarge, page?.compact && styles.headerTitleCompact, !!tabs && styles.headerTitleTabs]} numberOfLines={single ? 1 : 2}>{page?.title ?? title}</Text>
    {count != null ? <Text style={styles.headerCount} accessibilityLabel={`Записей: ${count}`}>{count}</Text> : null}
    {tabs ? <View style={styles.headerTabs}>{tabs}</View> : null}
  </View>;
}

/** Пустое состояние при отсутствии доступа к разделу (PWA NoAccessScreen). */
function NoAccessScreen() {
  return <View style={styles.noAccess}>
    <View style={styles.noAccessIcon}><AdminIcon name="lock" size={28} color={colors.textLight} /></View>
    <Text style={styles.noAccessTitle} translate>У вас нет доступа к этому разделу</Text>
    <Text style={styles.noAccessText} translate>Обратитесь к владельцу или администратору, чтобы открыть доступ.</Text>
  </View>;
}

type NavBadges = Partial<Record<Group, Record<string, number>>>;

/** PWA NavBadge: метка с числом ожидающих заявок у пункта меню; без заявок её нет. */
function NavBadge({ count, onPrimary = false, corner = false, label = 'Ожидающих заявок' }: { count: number; onPrimary?: boolean; corner?: boolean; label?: string }) {
  const t = useT();
  if (count <= 0) return null;
  return <View pointerEvents="none" style={[styles.badge, onPrimary && styles.badgeOnPrimary, corner && styles.badgeCorner]}
    accessibilityLabel={`${t(label)}: ${count}`}>
    <Text style={[styles.badgeText, onPrimary && styles.badgeTextOnPrimary]}>{count > 99 ? '99+' : count}</Text>
  </View>;
}

const DRAWER_WIDTH = 208;
const DRAWER_TIMING = { duration: 160, easing: Easing.out(Easing.cubic) };

/** PWA sidebar.css: the selected item's icon and label slide right with a springy bounce; the icon wiggles. */
function NavLabel({ selected, icon, children }: { selected: boolean; icon?: React.ReactNode; children: React.ReactNode }) {
  const reduceMotion = useReducedMotion();
  const shift = useSharedValue(selected ? 6 : 0);
  const scale = useSharedValue(1);
  const rotate = useSharedValue(0);
  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current) { first.current = false; return; }
    cancelAnimation(shift);
    if (!selected) { shift.value = withTiming(0, { duration: 300, easing: Easing.bezier(0.3, 1.4, 0.5, 1) }); return; }
    if (reduceMotion) { shift.value = 6; return; }
    const ease = Easing.bezier(0.24, 0.74, 0.4, 1);
    shift.value = withSequence(withTiming(10, { duration: 207, easing: ease }), withTiming(4, { duration: 124, easing: ease }),
      withTiming(6, { duration: 129, easing: ease }));
    scale.value = withSequence(withTiming(0.96, { duration: 0 }), withTiming(1.05, { duration: 207, easing: ease }),
      withTiming(0.99, { duration: 124, easing: ease }), withTiming(1, { duration: 129, easing: ease }));
    const wiggle = Easing.bezier(0.3, 0.7, 0.4, 1);
    rotate.value = withSequence(withTiming(-14, { duration: 182, easing: wiggle }), withTiming(7, { duration: 156, easing: wiggle }),
      withTiming(0, { duration: 182, easing: wiggle }));
  }, [reduceMotion, rotate, scale, selected, shift]);
  const labelStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shift.value }, { scale: scale.value }] }));
  const iconStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotate.value}deg` }] }));
  return <Animated.View style={[styles.navLabelRow, labelStyle]}>
    {icon ? <Animated.View style={iconStyle}>{icon}</Animated.View> : null}
    {children}
  </Animated.View>;
}

/** PWA: every level below the first is 12 px further in, three levels at most. */
const categoryIndent = (start: number, row: MenuCategoryRow) => start + Math.min(row.depth, 3) * 12;

function SidebarToggle({ mode, onPress }: { mode: SidebarMode; onPress: () => void }) {
  return <ToolButton label={SIDEBAR_LABEL[mode]} onPress={onPress} expanded={mode !== 'hidden'} icon={
    <Svg width={19} height={19} viewBox="0 0 24 24" stroke={colors.textSecondary} fill="none" strokeWidth={1.6}>
      <Rect x={3} y={5} width={18} height={14} rx={2} />
      {mode !== 'hidden' ? <Path d={mode === 'compact' ? 'M7 5v14' : 'M10 5v14'} /> : null}
    </Svg>
  } />;
}

function AdminDrawer({
  visible,
  permanent = false,
  sidebarWidth,
  toggle,
  sections,
  current,
  activeWorkspace,
  collapsedGroup,
  workspaces,
  badges,
  onSwitchWorkspace,
  profileName,
  onSelect,
  onSelectWorkspace,
  menuCategories,
  menuFilter,
  menuLists,
  onMenuList,
  onClose,
  onLogout,
}: {
  visible: boolean;
  permanent?: boolean;
  sidebarWidth: number;
  toggle?: React.ReactNode;
  sections: { key: Section; label: string; icon: SectionIcon }[];
  current: Section;
  activeWorkspace?: WorkspaceEntry;
  collapsedGroup: Group | null;
  workspaces: Record<Group, WorkspaceEntry[]>;
  badges: NavBadges;
  onSwitchWorkspace: SettingsNavigationGuard;
  profileName?: string;
  onSelect: (s: Section) => void;
  /** `categories`: the page «Товары» or «Техкарты» opens showing only these. */
  onSelectWorkspace: (entry: WorkspaceEntry, categories?: string[]) => void;
  menuCategories: Record<MenuListView, MenuCategoryRow[]>;
  /** The categories the open list is filtered by. */
  menuFilter: string[];
  menuLists: MenuLists;
  onMenuList: (key: MenuListView, open: boolean) => void;
  onClose: () => void;
  onLogout: () => void;
}) {
  const [render, setRender] = React.useState(visible);
  const compact = permanent && sidebarWidth === 56;
  const width = permanent ? sidebarWidth : DRAWER_WIDTH;
  const t = useT();
  useRadioOverlayBlocker(!permanent && (visible || render));
  const offset = useSharedValue(permanent ? 0 : -DRAWER_WIDTH);
  const startX = useSharedValue(0);
  const activeDrag = useSharedValue(false);
  const drawerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: permanent ? 0 : offset.value }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: 1 + offset.value / DRAWER_WIDTH,
  }));
  const drawerGesture = React.useMemo(() => Gesture.Pan().enabled(visible && !permanent)
    .maxPointers(1).activeOffsetX(-10).failOffsetY([-10, 10])
    .onStart(event => {
      cancelAnimation(offset);
      startX.value = offset.value - event.absoluteX;
      activeDrag.value = true;
    })
    .onUpdate(event => {
      offset.value = Math.min(0, Math.max(-DRAWER_WIDTH, startX.value + event.absoluteX));
    })
    .onEnd((event, success) => {
      if (!success) return;
      activeDrag.value = false;
      if (offset.value < -DRAWER_WIDTH * 0.35 || (event.velocityX < -550 && event.translationX < -12)) {
        runOnJS(onClose)();
      } else {
        offset.value = withTiming(0, DRAWER_TIMING);
      }
    })
    .onFinalize(() => {
      if (!activeDrag.value) return;
      activeDrag.value = false;
      offset.value = withTiming(0, DRAWER_TIMING);
    }), [activeDrag, offset, onClose, permanent, startX, visible]);

  React.useEffect(() => {
    if (!visible || permanent) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => subscription.remove();
  }, [visible, onClose, permanent]);

  React.useLayoutEffect(() => {
    cancelAnimation(offset);
    if (permanent) {
      setRender(false);
      offset.value = 0;
    } else if (visible) {
      setRender(true);
      offset.value = withTiming(0, { duration: sheetTiming.enterMs, easing: sheetTiming.easing });
    } else {
      offset.value = withTiming(-DRAWER_WIDTH, DRAWER_TIMING, finished => {
        if (finished) runOnJS(setRender)(false);
      });
    }
  }, [offset, permanent, visible]);

  const drawerSurface = useThemedStyle(styles.drawer);
  // A closed section whose pages are shown while the highlight is dragged over it.
  const [preview, setPreview] = React.useState<Group | null>(null);
  const isOpen = (key: Section, active: boolean, pages: number) => !!pages && ((active && collapsedGroup !== key) || preview === key);
  /** The categories under «Товары» and «Техкарты»; shown while the menu section is the open one. */
  const categoryList = (entry: WorkspaceEntry) => {
    if (entry.section !== 'menu' || current !== 'menu' || !isMenuListView(entry.key) || !menuCategories[entry.key].length) return null;
    const key = entry.key;
    const page = activeWorkspace?.section === 'menu' && activeWorkspace.key === key;
    const open = menuLists[key] ?? page;
    const rows = open ? menuCategories[key] : [];
    return {
      open, rows, selected: page ? menuCategoryOf(rows, menuFilter) : undefined,
      label: `${t('Категории')}: ${t(entry.label)}`, toggle: () => onMenuList(key, !open),
      id: (row: MenuCategoryRow) => `m:${key}:${row.id}`,
    };
  };
  // The rows the highlight can be dragged over: section headings and the pages of every open submenu.
  const pillRows: NavPillRow[] = [];
  const pillActions = new Map<string, () => void>();
  let pillActive: string | null = null;
  if (!compact) for (const s of sections) {
    const entries = workspaces[s.key as Group] ?? [];
    const active = s.key === current;
    const open = isOpen(s.key, active, entries.length);
    const headId = `s:${s.key}`;
    // A tap on the open section's own heading only folds its submenu, so a drop there does nothing.
    pillRows.push({ id: headId, section: s.key, radius: radius.md, fold: active && !!entries.length, expandable: !active && !!entries.length && !open });
    pillActions.set(headId, () => onSelect(s.key));
    if (active && !entries.length) pillActive = headId;
    if (open) for (const entry of entries) {
      const id = `c:${s.key}:${entry.key}`;
      pillRows.push({ id, section: s.key, child: true, radius: radius.sm });
      pillActions.set(id, () => onSelectWorkspace(entry));
      if (activeWorkspace?.section === entry.section && activeWorkspace.key === entry.key) pillActive = id;
      const list = categoryList(entry);
      for (const row of list?.rows ?? []) {
        const rowId = list!.id(row);
        pillRows.push({ id: rowId, section: s.key, child: true, radius: radius.sm });
        pillActions.set(rowId, () => onSelectWorkspace(entry, row.scope));
        if (row.id === list!.selected) pillActive = rowId;
      }
    }
  }
  const pill = useNavPill({
    rows: pillRows, activeId: pillActive, onCommit: (id) => pillActions.get(id)?.(),
    onPreview: (key) => setPreview(key as Group | null),
  });
  if (!visible && !render) return null;

  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, permanent && { width, zIndex: 50 }]}>
      {!permanent && <Animated.View style={[styles.backdrop, backdropStyle]}>
        <FastPressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>}
      <GestureDetector gesture={drawerGesture}>
      <Animated.View style={[drawerSurface, { width }, drawerStyle]}>
        <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom', 'left']}>
          <View style={[styles.drawerLogo, compact && styles.compactLogo]}>
            {!compact ? <BrandLogo /> : null}
            {toggle}
          </View>
          <ScrollView style={styles.drawerNav} contentContainerStyle={[styles.drawerNavContent, compact && styles.compactNav]}
            {...pill.scroll} accessibilityLabel="Разделы">
            <GestureDetector gesture={pill.gesture}>
            <View style={styles.navList}>
            {!compact ? <NavPillView pill={pill} /> : null}
            {sections.map((s) => {
              const active = s.key === current;
              const entries = workspaces[s.key as Group] ?? [];
              const expanded = isOpen(s.key, active, entries.length);
              const childBadge = (view: string) => badges[s.key as Group]?.[view] ?? 0;
              const badgeLabel = s.key === 'apps' ? 'Новых заказов Atlas' : undefined;
              const sectionBadge = entries.reduce((sum, entry) => sum + childBadge(entry.key), 0);
              if (compact) {
                const icon = <>
                  <SectionGlyph icon={s.icon} color={active ? colors.white : colors.textSecondary} />
                  <NavBadge count={sectionBadge} corner label={badgeLabel} />
                </>;
                const buttonStyle = [styles.compactItem, active && styles.navItemActive];
                // PWA SidebarFlyout: w-56 p-1.5 with the section's pages only (the icon's label names the section).
                return entries.length ? <AnchoredDropdown key={s.key} label={t(s.label)} placement="right"
                  width={FLYOUT_WIDTH} height={FLYOUT_MAX_HEIGHT} fit buttonStyle={buttonStyle} trigger={() => icon}>
                  {(close) => <ScrollView bounces={false} style={styles.flyout}>
                    {entries.map((entry) => {
                      const list = categoryList(entry);
                      const selected = activeWorkspace?.section === entry.section && activeWorkspace.key === entry.key && !list?.selected;
                      const page = <FastPressable key={entry.key} accessibilityRole="button" accessibilityState={{ selected }}
                        style={[styles.flyoutItem, selected && styles.flyoutItemActive]}
                        onPress={() => { close(); onSelectWorkspace(entry); }}>
                        <View style={styles.badgedLabel}><NavLabel selected={selected}>
                          <Text style={[styles.flyoutLabel, selected && styles.flyoutLabelActive]} translate>{entry.label}</Text>
                        </NavLabel></View>
                        <NavBadge count={childBadge(entry.key)} label={badgeLabel} />
                      </FastPressable>;
                      if (!list) return page;
                      return <View key={entry.key}>
                        <View>{page}<MenuNavFold expanded={list.open} label={list.label} onPrimary={false} onPress={list.toggle} /></View>
                        {list.rows.map((row) => {
                          const chosen = row.id === list.selected;
                          return <FastPressable key={row.id} accessibilityRole="button" accessibilityState={{ selected: chosen }}
                            style={[styles.navCategory, styles.flyoutCategory, { paddingLeft: categoryIndent(24, row) }, chosen && styles.flyoutItemActive]}
                            onPress={() => { close(); if (!chosen) onSelectWorkspace(entry, row.scope); }}>
                            <NavLabel selected={chosen}><Text style={[styles.navCategoryLabel, chosen && styles.flyoutLabelActive]}>{row.name}</Text></NavLabel>
                          </FastPressable>;
                        })}
                      </View>;
                    })}
                  </ScrollView>}
                </AnchoredDropdown> : <FastPressable key={s.key} style={buttonStyle} accessibilityRole="button"
                  accessibilityLabel={t(s.label)} accessibilityState={{ selected: active }} onPress={() => onSelect(s.key)}>{icon}</FastPressable>;
              }
              const selected = active && !entries.length;
              // While the highlight is dragged, the row under it is the one drawn as chosen.
              const rowId = `s:${s.key}`;
              const lit = pill.over ? pill.over === rowId : selected;
              const tint = lit ? colors.white : colors.textSecondary;
              return (
                <Animated.View key={s.key} layout={submenuLayout} onLayout={pill.onWrap(s.key)}>
                  <FastPressable
                    accessibilityRole="button"
                    accessibilityState={entries.length ? { expanded } : { selected }}
                    onLayout={pill.onHead(s.key)}
                    {...pill.press(() => onSelect(s.key))}
                    style={[styles.navItem, selected && pill.pillId !== rowId && styles.navItemActive]}
                  >
                    <NavLabel selected={lit} icon={<SectionGlyph icon={s.icon} color={tint} />}>
                      <Text style={[styles.navLabel, lit && styles.navLabelActive]} translate>{s.label}</Text>
                      {s.key === 'ai' ? <View style={[styles.newBadge, lit && styles.newBadgeOnPrimary]}>
                        <Text style={[styles.newBadgeText, lit && styles.newBadgeTextOnPrimary]}>New</Text>
                      </View> : null}
                    </NavLabel>
                    <NavBadge count={sectionBadge} onPrimary={lit} label={badgeLabel} />
                  </FastPressable>
                  {expanded && <View style={styles.navChildren} onLayout={pill.onKids(s.key)}>
                    {entries.map((entry) => {
                      const list = categoryList(entry);
                      const currentPage = activeWorkspace?.section === entry.section && activeWorkspace.key === entry.key && !list?.selected;
                      const childId = `c:${s.key}:${entry.key}`;
                      const litChild = pill.over ? pill.over === childId : currentPage;
                      const page = <FastPressable key={entry.key} accessibilityRole="button" accessibilityState={{ selected: currentPage }}
                        onLayout={entry.section === 'menu' ? undefined : pill.onKid(childId)}
                        {...pill.press(() => { if (entry.section === 'menu') pill.keep(childId); onSelectWorkspace(entry); })}
                        style={[styles.navChild, currentPage && pill.pillId !== childId && styles.navItemActive]}>
                        <NavLabel selected={litChild}>
                          <Text style={[styles.navChildLabel, litChild && styles.navChildLabelActive]} translate>{entry.label}</Text>
                        </NavLabel>
                        <NavBadge count={childBadge(entry.key)} onPrimary={litChild} label={badgeLabel} />
                      </FastPressable>;
                      if (entry.section !== 'menu') return page;
                      // The rows of a list stand beside its page, not inside it: the highlight measures them all against one box.
                      return <React.Fragment key={entry.key}>
                        <View onLayout={pill.onKid(childId)}>
                          {page}
                          {list ? <MenuNavFold expanded={list.open} label={list.label} onPrimary={litChild} {...pill.press(list.toggle)} /> : null}
                        </View>
                        {list?.rows.map((row) => {
                          const rowId = list.id(row);
                          const chosen = row.id === list.selected;
                          const litRow = pill.over ? pill.over === rowId : chosen;
                          return <FastPressable key={row.id} accessibilityRole="button" accessibilityState={{ selected: chosen }}
                            onLayout={pill.onKid(rowId)}
                            {...pill.press(() => {
                              pill.keep(rowId);
                              if (chosen) onClose(); else onSelectWorkspace(entry, row.scope);
                            })}
                            style={[styles.navCategory, !permanent && styles.navCategoryPhone, { paddingLeft: categoryIndent(46, row) },
                              chosen && pill.pillId !== rowId && styles.navItemActive]}>
                            <NavLabel selected={litRow}>
                              <Text style={[styles.navCategoryLabel, litRow && styles.navChildLabelActive]}>{row.name}</Text>
                            </NavLabel>
                          </FastPressable>;
                        })}
                      </React.Fragment>;
                    })}
                  </View>}
                </Animated.View>
              );
            })}
            </View>
            </GestureDetector>
          </ScrollView>
          {!compact ? <View style={styles.links}><WorkspaceSwitcher beforeSwitch={onSwitchWorkspace} /></View> : null}
          <SidebarProfile key={compact ? 'compact' : 'expanded'} name={profileName} compact={compact}
            onOpenProfile={() => onSelect('profile')} onLogout={onLogout} onSwitchWorkspace={onSwitchWorkspace} />
        </SafeAreaView>
      </Animated.View>
      </GestureDetector>
    </View>
  );
}

/** PWA SidebarProfile: avatar + name; the menu above holds the theme, the personal account and logout. */
function SidebarProfile({ name, compact, onOpenProfile, onLogout, onSwitchWorkspace }: {
  name?: string; compact: boolean; onOpenProfile: () => void; onLogout: () => void; onSwitchWorkspace: SettingsNavigationGuard;
}) {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  const menuSurface = useThemedStyle(styles.profileMenu);
  const caption = name?.trim() || t('Профиль');
  const avatar = <View style={styles.avatar}><Text style={styles.avatarText}>{Array.from(caption)[0]?.toLocaleUpperCase()}</Text></View>;
  const items = (close: () => void) => <>
    <View style={styles.profileTheme}><ThemeSwitch compact /></View>
    <FastPressable style={styles.profileAction} accessibilityRole="button" onPress={() => { close(); onOpenProfile(); }}>
      <PwaIcon name="adminStaff" size={20} color={colors.textSecondary} />
      <Text style={styles.profileActionText} translate>Личный кабинет</Text>
    </FastPressable>
    {/* PWA: the compact rail has no room for WorkspaceLinks, so they move into this flyout (px-3 py-3). */}
    {compact ? <WorkspaceSwitcher style={styles.flyoutLinks} beforeSwitch={(next) => { close(); onSwitchWorkspace(next); }} /> : null}
    <View style={styles.profileDivider} />
    <FastPressable style={styles.profileAction} accessibilityRole="button" onPress={() => { close(); onLogout(); }}>
      <PwaIcon name="logout" size={20} color={colors.textSecondary} />
      <Text style={styles.profileActionText} translate>Выйти</Text>
    </FastPressable>
  </>;
  // PWA compact SidebarProfile: px-2 py-3 around a rounded-xl py-2 avatar button; the flyout (align end) ends with
  // the version.
  if (compact) return <View style={styles.compactProfile}>
    <AnchoredDropdown label={caption} width={FLYOUT_WIDTH} height={420} fit placement="right" align="end"
      buttonStyle={styles.compactProfileButton} trigger={() => avatar}>{(close) => <ScrollView bounces={false}
        style={styles.profileScroll} contentContainerStyle={styles.profileFlyout}>
        {/* PWA SidebarFlyout scrolls its content when a short landscape screen cannot fit it. */}
        {items(close)}
        <Text style={styles.compactVersion}>v{Constants.expoConfig?.version ?? '0.2.1'}</Text>
      </ScrollView>}</AnchoredDropdown>
  </View>;
  return <View style={styles.profile}>
    {open ? <View style={menuSurface} accessibilityLabel={t('Профиль')}>
      {items(() => setOpen(false))}
    </View> : null}
    <FastPressable accessibilityRole="button" accessibilityLabel="Профиль" accessibilityState={{ expanded: open }}
      onPress={() => setOpen((value) => !value)} style={[styles.profileButton, open && styles.profileButtonOpen]}>
      {avatar}
      <Text style={styles.profileName} numberOfLines={1}>{caption}</Text>
      <View style={open ? styles.chevronOpen : undefined}><PwaIcon name="chevronDown" size={15} color={colors.textMuted} strokeWidth={1.5} /></View>
    </FastPressable>
    <Text style={styles.version}>v{Constants.expoConfig?.version ?? '0.2.1'}</Text>
  </View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1, backgroundColor: colors.background },
  ownerSurface: { backgroundColor: colors.card },
  staffPage: { padding: spacing.lg, paddingBottom: spacing.xxl },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'center',
    justifyContent: 'space-between',
    columnGap: spacing.md,
    rowGap: spacing.md,
    minHeight: 64,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minWidth: 0, flex: 1 },
  headerActions: { flexShrink: 1, justifyContent: 'flex-end' },
  headerActionsRow: { width: '100%' },
  headerActionsTight: { flexShrink: 0, flexWrap: 'nowrap' },
  headerOneRow: { flexWrap: 'nowrap', columnGap: 8 },
  burger: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginLeft: -4, borderRadius: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md, minWidth: 0, flexShrink: 1 },
  titleRowBack: { alignItems: 'center', gap: 6 },
  headerBack: { width: 36, height: 36, marginLeft: -8, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  headerTitle: { fontSize: fontSize.xl, lineHeight: 28, fontWeight: '600', color: colors.textPrimary, flexShrink: 1 },
  headerTitleLarge: { fontSize: fontSize.xxl, lineHeight: 32 },
  headerTitleCompact: { fontSize: 17, lineHeight: 24 },
  headerTitleTabs: { fontSize: 20, lineHeight: 28, flexShrink: 0 },
  headerTabs: { flexShrink: 1, minWidth: 0, marginLeft: 12 },
  headerLeading: { flexShrink: 0, marginRight: 6 },
  headerCount: { fontSize: 13, color: colors.textLight },
  body: { flex: 1 },

  noAccess: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingVertical: 96, paddingHorizontal: spacing.lg },
  noAccessIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  noAccessTitle: { fontSize: 16, fontWeight: '500', color: colors.textPrimary, textAlign: 'center' },
  noAccessText: { maxWidth: 320, fontSize: 14, color: colors.textMuted, textAlign: 'center' },

  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: DRAWER_WIDTH,
    backgroundColor: colors.white,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  drawerLogo: { height: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  compactLogo: { justifyContent: 'center', paddingHorizontal: 0 },
  compactNav: { paddingHorizontal: 8 },
  // grid h-10 w-full place-items-center rounded-xl.
  compactItem: { height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  compactProfile: { paddingHorizontal: 8, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border },
  compactProfileButton: { height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  compactVersion: { marginVertical: 4, fontSize: 12, lineHeight: 16, textAlign: 'center', color: colors.textLight },
  // The dropdown pads 4; p-1.5 needs 2 more. Items: rounded-lg px-3 py-2.5 text-sm leading-5.
  flyout: { flexGrow: 0, flexShrink: 1, padding: 2 },
  profileFlyout: { padding: 2 },
  profileScroll: { flexGrow: 0, flexShrink: 1 },
  flyoutLinks: { paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  flyoutItem: { minHeight: FLYOUT_ITEM, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10 },
  flyoutItemActive: { backgroundColor: colors.primarySoft },
  flyoutLabel: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary, flexShrink: 1 },
  flyoutCategory: { marginTop: 2 },
  flyoutLabelActive: { color: colors.primary, fontWeight: '500' },
  drawerNav: { flex: 1 },
  drawerNavContent: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  // The rows and, under them, the highlight pill that is positioned against this box.
  navList: { gap: 4 },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  navLabelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexShrink: 1 },
  badgedLabel: { flex: 1 },
  badge: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.danger },
  // Not #FFFFFF: the dark theme turns white surfaces into cards, and the pill must stay white on the blue item.
  badgeOnPrimary: { backgroundColor: '#FFFFFE' },
  badgeCorner: { position: 'absolute', top: -4, right: -4 },
  badgeText: { fontSize: 11, lineHeight: 14, fontWeight: '600', color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  badgeTextOnPrimary: { color: '#2664D8' },
  navItemActive: { backgroundColor: colors.primary },
  navLabel: { fontSize: fontSize.base, fontWeight: '500', color: colors.textSecondary, flexShrink: 1 },
  navChildren: { gap: 2, marginTop: 6, marginBottom: 8 },
  navChild: { borderRadius: radius.sm, minHeight: 37, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingLeft: 34, paddingRight: spacing.sm, paddingVertical: spacing.sm },
  navChildLabel: { fontSize: fontSize.sm, lineHeight: 21, color: colors.textSecondary, flexShrink: 1 },
  navChildLabelActive: { color: colors.white, fontWeight: '500' },
  navLabelActive: { color: colors.white },
  navCategory: { borderRadius: radius.sm, minHeight: CATEGORY_ITEM, flexDirection: 'row', alignItems: 'center', paddingRight: spacing.sm, paddingVertical: 6 },
  navCategoryPhone: { paddingVertical: spacing.sm },
  navCategoryLabel: { fontSize: 13, lineHeight: 18, color: colors.textSecondary, flexShrink: 1 },
  // PWA: ml-1 rounded-md px-1.5 text-[11px] font-semibold leading-[18px] bg-success/15 text-success (bg-white/20 text-white when chosen).
  newBadge: { marginLeft: 4, borderRadius: 6, paddingHorizontal: 6, backgroundColor: 'rgba(22, 163, 74, 0.15)' },
  newBadgeOnPrimary: { backgroundColor: 'rgba(255, 255, 255, 0.2)' },
  newBadgeText: { fontSize: 11, lineHeight: 18, fontWeight: '600', color: colors.success },
  newBadgeTextOnPrimary: { color: '#FFFFFF' },
  links: { paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  profile: { borderTopWidth: 1, borderTopColor: colors.border, padding: spacing.md },
  profileMenu: { position: 'absolute', left: spacing.md, right: spacing.md, bottom: '100%', marginBottom: spacing.sm, zIndex: 30,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card, padding: spacing.sm,
    shadowColor: '#0F172A', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  profileTheme: { paddingHorizontal: spacing.sm },
  profileAction: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  profileActionText: { fontSize: fontSize.sm, color: colors.textSecondary },
  profileDivider: { height: 1, backgroundColor: colors.border, marginVertical: 4 },
  profileButton: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  profileButtonOpen: { backgroundColor: colors.background },
  avatar: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  avatarText: { fontSize: 15, fontWeight: '600', color: colors.white },
  profileName: { flex: 1, minWidth: 0, fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  version: { fontSize: 12, lineHeight: 16, textAlign: 'center', color: colors.textLight, marginTop: 8 },
});
