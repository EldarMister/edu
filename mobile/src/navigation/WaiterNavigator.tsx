import { View, SafeAreaView } from '@/components/themed';
import { PanelScreenBoundary } from '@/components/bottom-panel/context';
import React from 'react';
import { StatusBar, StyleSheet, useWindowDimensions } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { terminalTabletWidth } from '@/lib/layout';
import { createBottomTabNavigator, type BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fontSize, waiterLayout } from '@/theme';
import { OfflineBanner } from '@/components/ConnectionStatus';
import { WaiterHeader } from '@/components/WaiterHeader';
import { ShiftRequiredScreen } from '@/components/ShiftRequiredScreen';
import { Loading } from '@/components/ui';
import { SplashHold } from '@/features/splash/SplashHold';
import { AnchoredSelectScope } from '@/components/Select';
import { SheetPortalHost, SheetPortalProvider } from '@/components/SheetPortal';
import { TablesScreen } from '@/screens/waiter/TablesScreen';
import { MenuScreen } from '@/screens/waiter/MenuScreen';
import { TerminalFunctions, TerminalFunctionsButton, type CashShiftEditor } from '@/screens/waiter/TerminalFunctions';
import { TerminalReport } from '@/screens/waiter/TerminalReport';
import { PosTerminal, type PosTab, type PosTerminalHandle } from '@/screens/waiter/pos/PosTerminal';
import { useAutoLock } from '@/screens/waiter/pos/useAutoLock';
import { PosTheme, usePosPalette } from '@/theme/pos';
import { useTerminalLock } from '@/store/terminalLock';
import { useOrderReceiptRequest } from '@/screens/waiter/useOrderReceiptRequest';
import { PrintRequestsStrip, PrintRequestsWindow } from '@/screens/waiter/PrintRequests';
import { useWaitingPrintRequests } from '@/screens/waiter/receiptRequests';
import { OrdersNavigator } from './OrdersNavigator';
import { ProfileScreen } from '@/screens/profile/ProfileScreen';
import { useActiveOrders, useCurrentShift } from '@/services/api/waiter';
import { useRadioVisibility } from '@/features/ptt/radioVisibility';
import { useAuth } from '@/store/auth';
import { NEW_DELIVERY_CART, useCart } from '@/store/cart';
import { useTerminalUi } from '@/store/terminal';
import { usePermissions } from '@/hooks/usePermissions';
import { useCanTakePayment, usePlainWaiter } from '@/hooks/useTerminalRoles';
import { CashShiftBanner } from '@/features/cash-shifts/CashShiftControls';
import { useTillRefundQueueUpdates } from '@/features/refunds/useRefundRealtime';
import { WaiterOrderArchive } from '@/features/refunds/WaiterOrderArchive';
import { WaiterTabBar } from './WaiterTabBar';
import { useOrderUpdates, waiterOrdersBadge } from '@/store/orderUpdates';
import { useNotifications } from '@/store/notifications';
import { useT } from '@/lib/i18n';
import type { RootStackParamList, WaiterTabParamList } from './types';

const Tab = createBottomTabNavigator<WaiterTabParamList>();

/** The phone works from the bottom tabs, a wide screen is the cash desk with its own colours (PWA isWideTerminal). */
export function WaiterNavigator() {
  const wide = useWindowDimensions().width >= terminalTabletWidth;
  return wide ? <PosTheme><AnchoredSelectScope><Terminal wide /></AnchoredSelectScope></PosTheme> : <Terminal wide={false} />;
}

function Terminal({ wide }: { wide: boolean }) {
  const insets = useSafeAreaInsets();
  const pos = usePosPalette();
  const lightTheme = useTerminalLock((state) => state.lightTheme);
  const orders = useActiveOrders();
  const trackShift = useAuth((state) => state.user?.permissions?.workShiftRequired !== false);
  const shiftQ = useCurrentShift(trackShift);
  const { canAction, canOwnerOperation } = usePermissions();
  // A plain waiter works from the bottom tabs only. The terminal always runs as WAITER (workspaceRole), so the
  // account role and its cashier rights decide: cashiers, admins and owners keep the «Функции» menu.
  const waiterRole = usePlainWaiter();
  const canTakePayment = useCanTakePayment();
  const unreadOrders = useOrderUpdates((state) => state.unread);
  const ordersCount = waiterOrdersBadge(orders.data ?? [], unreadOrders);

  const shiftActive = shiftQ.data?.status === 'active';
  const shiftResolved = shiftQ.isFetched || shiftQ.data !== undefined;
  // Пока идёт запуск смены, экран удерживается, даже когда смена уже активна.
  const [busy, setBusy] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<keyof WaiterTabParamList>('Tables');
  // «Архив чеков» of the wide till is already on screen: «Функции» do not lead to it again.
  const [posArchive, setPosArchive] = React.useState(false);
  useTillRefundQueueUpdates(wide);
  // The order list on screen is the changes seen.
  React.useEffect(() => {
    useOrderUpdates.getState().setWatching(activeTab === 'Orders');
    return () => useOrderUpdates.getState().setWatching(false);
  }, [activeTab]);
  const setShiftGateOpen = useRadioVisibility((s) => s.setShiftGateOpen);
  const showShiftLoading = trackShift && !shiftResolved;
  const showGate = trackShift && (busy || (shiftResolved && !shiftActive));
  const showGateOverlay = showGate && activeTab !== 'Profile';
  const canWork = !trackShift || shiftActive;
  const tabBarHeight = wide ? 0 : waiterLayout.navBarHeight + insets.bottom;

  // PWA WaiterApp: «Функции», архив, печать чеков и кассовые формы живут над вкладками.
  const tabNavigation = React.useRef<BottomTabNavigationProp<WaiterTabParamList> | null>(null);
  const terminal = React.useRef<PosTerminalHandle>(null);
  const onPosTab = React.useCallback((tab: PosTab, archive: boolean) => {
    setActiveTab(tab === 'profile' ? 'Profile' : 'Orders');
    setPosArchive(archive);
  }, []);
  const autoLockTouches = useAutoLock(wide);
  // The cash desk has no tabs to hand a notification's order to, so it reads it from the route once.
  const navigation = useNavigation<{ setParams: (params: object) => void }>();
  const route = useRoute<RouteProp<RootStackParamList, 'Waiter'>>();
  const requested = wide ? orderTarget(route.params) : null;
  const [functionsOpen, setFunctionsOpen] = React.useState(false);
  const [archiveOpen, setArchiveOpen] = React.useState(false);
  const [printQueueOpen, setPrintQueueOpen] = React.useState(false);
  const [reportOpen, setReportOpen] = React.useState(false);
  const [cashEditor, setCashEditor] = React.useState<CashShiftEditor | null>(null);
  // PWA keeps one banner per terminal visit; here it moves between the phone header and the
  // tablet top bar, so the dismissed entry prompt lives in the navigator.
  const [cashPromptDismissed, setCashPromptDismissed] = React.useState(false);
  const canCreateDelivery = canAction('createDeliveryOrders');
  const canHandlePrintQueue = canAction('printReceipts') && canOwnerOperation('printRequests');
  const printRequests = useWaitingPrintRequests(canHandlePrintQueue);
  const canViewAllOrders = canAction('viewAllOrders');
  const receiptRequest = useOrderReceiptRequest();
  const selectTable = useCart((state) => state.selectTable);
  const setShowAllOrders = useTerminalUi((state) => state.setShowAllOrders);
  const checkoutOpen = useTerminalUi((state) => state.checkoutOpen > 0);
  const t = useT();
  const push = useNotifications((state) => state.push);

  // The table's order closed (paid, cancelled, merged) while its draft is empty: the table is let go, so the menu
  // closes (MenuRoute) instead of staying open on an order that is gone. An order only just created is not in the
  // list yet, so only an order that was seen and then left the list counts.
  const seenOrders = React.useRef<ReadonlySet<string> | null>(null);
  React.useEffect(() => {
    if (!orders.data) return;
    const previous = seenOrders.current;
    const current = new Set(orders.data.map((order) => order.id));
    seenOrders.current = current;
    const { activeOrderId, leaveClosedOrder } = useCart.getState();
    if (previous && activeOrderId && previous.has(activeOrderId) && !current.has(activeOrderId)) leaveClosedOrder(activeOrderId);
  }, [orders.data]);

  React.useEffect(() => {
    setShiftGateOpen(showGateOverlay);
    return () => setShiftGateOpen(false);
  }, [setShiftGateOpen, showGateOverlay]);

  // Everyone at the wide cash desk has «Функции»: a plain waiter finds the profile and the exit there.
  const functions = wide || !waiterRole;
  const openFunctions = functions ? () => setFunctionsOpen(true) : undefined;
  // PWA CashShiftBanner promptOnEntry: offer to open the cash shift when the cashier starts working.
  const cashBanner = <CashShiftBanner bar={!wide} editor={cashEditor} setEditor={setCashEditor}
    dismissed={cashPromptDismissed} onDismiss={() => setCashPromptDismissed(true)}
    promptOnEntry={canWork && !showGate && activeTab !== 'Profile' && !checkoutOpen
      && !functionsOpen && !archiveOpen && !printQueueOpen} />;

  // The waiters' requests that wait for this till, above everything else on it.
  const printStrip = canWork ? <PrintRequestsStrip requests={printRequests} onOpen={() => setPrintQueueOpen(true)} /> : null;

  const goTo = (route: keyof WaiterTabParamList) => tabNavigation.current?.navigate(route as never);

  // Первичная проверка смены — белый экран с лоадером (без шапки/навигации).
  if (showShiftLoading) {
    return (
      <SafeAreaView style={[styles.plainSafe, pos && { backgroundColor: pos.bg }]} edges={['top', 'bottom']}>
        <SplashHold />
        <Loading />
      </SafeAreaView>
    );
  }

  // Обычный рабочий интерфейс. Если смена не начата, PWA показывает gate как
  // overlay поверх рабочих вкладок, но нижняя навигация и профиль остаются доступны.
  return (
    <SheetPortalProvider>
    {wide ? <StatusBar barStyle={lightTheme ? 'dark-content' : 'light-content'} /> : null}
    <View style={styles.tabsHost} {...autoLockTouches}>
    <SafeAreaView style={[styles.workSafe, pos && { backgroundColor: pos.bg }]} edges={wide ? ['top', 'bottom', 'left', 'right'] : ['top']}>
      <PanelScreenBoundary mode="inline" style={{ flex: 1 }}>
      {wide ? <>
        <OfflineBanner inFlow />
        {printStrip}
        {cashBanner}
        <PosTerminal ref={terminal} canWork={canWork} gate={showGate ? <ShiftRequiredScreen onBusyChange={setBusy} bottomSafe={false} /> : undefined}
          functionsOpen={functionsOpen} onFunctions={() => setFunctionsOpen(true)} onCashShift={setCashEditor} onTab={onPosTab}
          target={requested} onTarget={() => navigation.setParams({ screen: undefined, params: undefined })} />
      </> : <>
        <WaiterHeader functionsOpen={functionsOpen} onOpenFunctions={openFunctions} tableActions={activeTab === 'Tables'} />
        {printStrip}
        {cashBanner}
      <View style={styles.tabsHost}>
        <Tab.Navigator
          tabBar={(props) => {
            tabNavigation.current = props.navigation as unknown as BottomTabNavigationProp<WaiterTabParamList>;
            return (
              <WaiterTabBar
                {...props}
                ordersCount={ordersCount}
                onActiveRouteChange={setActiveTab}
              />
            );
          }}
          screenOptions={{
            headerShown: false,
            tabBarActiveTintColor: colors.primary,
            tabBarInactiveTintColor: colors.textMuted,
            tabBarStyle: { height: tabBarHeight },
            tabBarLabelStyle: { fontSize: fontSize.xs, marginTop: 2 },
          }}
        >
          <Tab.Screen name="Tables" component={TablesScreen} options={{ title: 'Столы' }} />
          <Tab.Screen name="Menu" component={MenuRoute} options={{ title: 'Меню' }} listeners={{
            // The menu opens for a chosen table (or a delivery) only.
            tabPress: (event) => {
              if (useCart.getState().tableId) return;
              event.preventDefault();
              push({ message: t('Выберите стол на вкладке «Столы», чтобы открыть меню'), type: 'info', at: new Date().toISOString() });
            },
          }} />
          <Tab.Screen name="Orders" component={OrdersNavigator} options={{ title: 'Заказы' }} />
          <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Профиль' }} />
        </Tab.Navigator>
        {showGateOverlay ? (
          <View style={[styles.shiftGateOverlay, { bottom: tabBarHeight }]}>
            <ShiftRequiredScreen onBusyChange={setBusy} bottomSafe={false} />
          </View>
        ) : null}
      </View>
      </>}
      </PanelScreenBoundary><SheetPortalHost style={{ bottom: tabBarHeight }} />
    </SafeAreaView>

    <WaiterOrderArchive
      visible={archiveOpen && !wide}
      titleActions={<TerminalFunctionsButton open={functionsOpen} onOpen={() => setFunctionsOpen(true)} />}
      onClose={() => setArchiveOpen(false)}
      onNewOrder={() => {
        setArchiveOpen(false);
        goTo('Tables');
      }}
      everyone={canViewAllOrders}
      canStartOrder={canWork}
      onPrint={receiptRequest.available ? (order, type) => void receiptRequest.request(order.id, type) : undefined}
      printing={receiptRequest.pending}
    />

    <TerminalFunctions
      visible={functionsOpen && functions}
      onClose={() => setFunctionsOpen(false)}
      onArchive={wide ? posArchive ? undefined : () => terminal.current?.openBoard('archive') : archiveOpen ? undefined : () => setArchiveOpen(true)}
      onAllOrders={canViewAllOrders ? () => {
        setArchiveOpen(false);
        if (wide) { terminal.current?.openRegister(); return; }
        setShowAllOrders(true);
        tabNavigation.current?.navigate('Orders', { screen: 'OrdersList' });
      } : undefined}
      onPrintQueue={canHandlePrintQueue ? () => setPrintQueueOpen(true) : undefined}
      printRequests={printRequests.length}
      onReport={canViewAllOrders && canTakePayment ? () => setReportOpen(true) : undefined}
      onAutoLock={wide ? () => terminal.current?.openAutoLock() : undefined}
      canWork={canWork}
      onCashShift={(editor) => {
        setArchiveOpen(false);
        setCashEditor(editor);
      }}
      onWarehouse={(view) => {
        const { user, setWorkspace } = useAuth.getState();
        if (!user) return;
        useTerminalUi.setState({ warehouseTarget: { userId: user.id, view } });
        setWorkspace('admin');
      }}
      onDelivery={canCreateDelivery ? () => {
        setArchiveOpen(false);
        if (!canWork) return;
        if (wide) { terminal.current?.startDelivery(); return; }
        selectTable(NEW_DELIVERY_CART);
        goTo('Menu');
      } : undefined}
      onProfile={() => {
        setArchiveOpen(false);
        if (wide) terminal.current?.openProfile();
        else goTo('Profile');
      }}
    />

    {canHandlePrintQueue && canWork && printQueueOpen ? <PrintRequestsWindow onClose={() => setPrintQueueOpen(false)} /> : null}

    {reportOpen ? <TerminalReport onClose={() => setReportOpen(false)} /> : null}
    </View>

    </SheetPortalProvider>
  );
}

/** The order a notification asks for: `Waiter > Orders > OrderDetail` of the phone's tabs. */
function orderTarget(params: RootStackParamList['Waiter']): { orderId?: string } | null {
  const request = params as { screen?: string; params?: { screen?: string; params?: { orderId?: string } } } | undefined;
  return request?.screen === 'Orders' ? { orderId: request.params?.params?.orderId } : null;
}

function MenuRoute() {
  const navigation = useNavigation<BottomTabNavigationProp<WaiterTabParamList>>();
  // No table chosen, or the table let go while the menu is open (cleared, its order closed): back to the tables.
  const tableId = useCart((state) => state.tableId);
  useFocusEffect(React.useCallback(() => {
    if (!tableId) navigation.navigate('Tables');
  }, [navigation, tableId]));
  return <MenuScreen />;
}

const styles = StyleSheet.create({
  plainSafe: { flex: 1, backgroundColor: colors.white },
  workSafe: { flex: 1, backgroundColor: colors.primary },
  tabsHost: { flex: 1, position: 'relative' },
  shiftGateOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    zIndex: 40,
    backgroundColor: colors.white,
  },
});
