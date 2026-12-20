import { View, SafeAreaView } from '@/components/themed';
import { Text } from '@/components/typography';
import { PanelScreenBoundary } from '@/components/bottom-panel/context';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { SlidingTabs } from '@/components/SlidingTabs';
import { terminalColumns, terminalTabletWidth } from '@/lib/layout';
import { createBottomTabNavigator, type BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fontSize, waiterLayout } from '@/theme';
import { WaiterHeader } from '@/components/WaiterHeader';
import { ShiftRequiredScreen } from '@/components/ShiftRequiredScreen';
import { BottomSheet } from '@/components/BottomSheet';
import { Loading } from '@/components/ui';
import { SplashHold } from '@/features/splash/SplashHold';
import { SheetPortalHost, SheetPortalProvider } from '@/components/SheetPortal';
import { TablesScreen } from '@/screens/waiter/TablesScreen';
import { MenuScreen } from '@/screens/waiter/MenuScreen';
import { TerminalFunctions, TerminalFunctionsButton, type CashShiftEditor } from '@/screens/waiter/TerminalFunctions';
import { TerminalReport } from '@/screens/waiter/TerminalReport';
import { useOrderReceiptRequest } from '@/screens/waiter/useOrderReceiptRequest';
import { ReceiptPrintsScreen } from '@/screens/admin/ReceiptPrintsScreen';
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
import { WaiterOrderArchive } from '@/features/refunds/WaiterOrderArchive';
import { WaiterTabBar } from './WaiterTabBar';
import { useOrderUpdates, waiterOrdersBadge } from '@/store/orderUpdates';
import { useNotifications } from '@/store/notifications';
import { useT } from '@/lib/i18n';
import type { WaiterTabParamList } from './types';

const Tab = createBottomTabNavigator<WaiterTabParamList>();

export function WaiterNavigator() {
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= terminalTabletWidth;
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
  const [topBarHeight, setTopBarHeight] = React.useState(0);
  const [activeTab, setActiveTab] = React.useState<keyof WaiterTabParamList>('Tables');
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

  const openFunctions = waiterRole ? undefined : () => setFunctionsOpen(true);
  // PWA CashShiftBanner promptOnEntry: offer to open the cash shift when the cashier starts working.
  const cashBanner = <CashShiftBanner editor={cashEditor} setEditor={setCashEditor}
    dismissed={cashPromptDismissed} onDismiss={() => setCashPromptDismissed(true)}
    promptOnEntry={canWork && !showGate && activeTab !== 'Profile' && !checkoutOpen
      && !functionsOpen && !archiveOpen && !printQueueOpen} />;

  const goTo = (route: keyof WaiterTabParamList) => tabNavigation.current?.navigate((wide && route === 'Menu' ? 'Tables' : route) as never);

  // Первичная проверка смены — белый экран с лоадером (без шапки/навигации).
  if (showShiftLoading) {
    return (
      <SafeAreaView style={styles.plainSafe} edges={['top', 'bottom']}>
        <SplashHold />
        <Loading />
      </SafeAreaView>
    );
  }

  // Обычный рабочий интерфейс. Если смена не начата, PWA показывает gate как
  // overlay поверх рабочих вкладок, но нижняя навигация и профиль остаются доступны.
  return (
    <SheetPortalProvider>
    <SafeAreaView style={styles.workSafe} edges={wide ? ['top', 'bottom', 'left', 'right'] : ['top']}>
      <PanelScreenBoundary mode="inline" style={{ flex: 1 }}>
      {!wide ? <>
        <WaiterHeader functionsOpen={functionsOpen} onOpenFunctions={openFunctions} tableActions={activeTab === 'Tables'} />
        {cashBanner}
      </> : null}
      <View style={styles.tabsHost}>
        <Tab.Navigator
          tabBar={(props) => {
            tabNavigation.current = props.navigation as unknown as BottomTabNavigationProp<WaiterTabParamList>;
            if (wide) return <View onLayout={(event) => setTopBarHeight(event.nativeEvent.layout.height)}>
              <WaiterHeader functionsOpen={functionsOpen} onOpenFunctions={openFunctions}
                navigationTabs={<TerminalTopTabs {...props} ordersCount={ordersCount} onActiveRouteChange={setActiveTab} />} />
              {cashBanner}
            </View>;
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
            tabBarPosition: wide ? 'top' : 'bottom',
            tabBarActiveTintColor: colors.primary,
            tabBarInactiveTintColor: colors.textMuted,
            tabBarStyle: { height: tabBarHeight },
            tabBarLabelStyle: { fontSize: fontSize.xs, marginTop: 2 },
          }}
        >
          <Tab.Screen name="Tables" component={TablesRoute} options={{ title: 'Столы' }} />
          <Tab.Screen name="Menu" component={MenuRoute} options={{ title: 'Меню' }} listeners={{
            // The menu opens for a chosen table (or a delivery) only.
            tabPress: (event) => {
              if (wide || useCart.getState().tableId) return;
              event.preventDefault();
              push({ message: t('Выберите стол на вкладке «Столы», чтобы открыть меню'), type: 'info', at: new Date().toISOString() });
            },
          }} />
          <Tab.Screen name="Orders" component={OrdersNavigator} options={{ title: 'Заказы' }} />
          <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Профиль' }} />
        </Tab.Navigator>
        {showGateOverlay ? (
          <View style={[styles.shiftGateOverlay, { bottom: tabBarHeight, top: wide ? topBarHeight : 0 }]}>
            <ShiftRequiredScreen onBusyChange={setBusy} bottomSafe={false} />
          </View>
        ) : null}
      </View>
      </PanelScreenBoundary><SheetPortalHost style={{ bottom: tabBarHeight }} />
    </SafeAreaView>

    <WaiterOrderArchive
      visible={archiveOpen}
      titleActions={<TerminalFunctionsButton open={functionsOpen} onOpen={() => setFunctionsOpen(true)} />}
      onClose={() => setArchiveOpen(false)}
      onNewOrder={() => {
        setArchiveOpen(false);
        goTo('Tables');
      }}
      canStartOrder={canWork}
      onPrint={receiptRequest.available ? (order) => void receiptRequest.request(order.id, 'receipt') : undefined}
      printing={receiptRequest.pending}
    />

    <TerminalFunctions
      visible={functionsOpen && !waiterRole}
      onClose={() => setFunctionsOpen(false)}
      onArchive={archiveOpen ? undefined : () => setArchiveOpen(true)}
      onAllOrders={canViewAllOrders ? () => {
        setArchiveOpen(false);
        setShowAllOrders(true);
        tabNavigation.current?.navigate('Orders', { screen: 'OrdersList' });
      } : undefined}
      onPrintQueue={canHandlePrintQueue ? () => setPrintQueueOpen(true) : undefined}
      onReport={canViewAllOrders && canTakePayment ? () => setReportOpen(true) : undefined}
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
        selectTable(NEW_DELIVERY_CART);
        useRadioVisibility.setState({ tabletMenuOpen: true });
        goTo('Menu');
      } : undefined}
      onProfile={() => {
        setArchiveOpen(false);
        goTo('Profile');
      }}
    />

    {canHandlePrintQueue && canWork && printQueueOpen ? (
      <BottomSheet modal={1024} visible title="Печать чека" expanded onClose={() => setPrintQueueOpen(false)}>
        <ReceiptPrintsScreen terminal />
      </BottomSheet>
    ) : null}

    {reportOpen ? <TerminalReport onClose={() => setReportOpen(false)} /> : null}

    </SheetPortalProvider>
  );
}

function TablesRoute() {
  const { width } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  return width >= terminalTabletWidth
    ? <MenuScreen tablet={{ columns: terminalColumns(width - left - right), tables: <TablesScreen embedded /> }} />
    : <TablesScreen />;
}

function MenuRoute() {
  const { width } = useWindowDimensions();
  const navigation = useNavigation<BottomTabNavigationProp<WaiterTabParamList>>();
  const wide = width >= terminalTabletWidth;
  // No table chosen, or the table let go while the menu is open (cleared, its order closed): back to the tables.
  const tableId = useCart((state) => state.tableId);
  useFocusEffect(React.useCallback(() => {
    if (wide || !tableId) navigation.navigate('Tables');
  }, [navigation, tableId, wide]));
  return wide ? null : <MenuScreen />;
}

const terminalTopItems = [
  { key: 'Tables', label: 'Столы / Заказ' },
  { key: 'Orders', label: 'Заказы' },
  { key: 'Profile', label: 'Профиль' },
] as const;

function TerminalTopTabs({ state, navigation, onActiveRouteChange, ordersCount }: Pick<Parameters<typeof WaiterTabBar>[0], 'state' | 'navigation' | 'onActiveRouteChange' | 'ordersCount'>) {
  const route = state.routes[state.index].name as keyof WaiterTabParamList;
  React.useEffect(() => onActiveRouteChange(route), [onActiveRouteChange, route]);
  const items = React.useMemo(() => terminalTopItems.map((item) => item.key === 'Orders' && ordersCount > 0
    ? { ...item, accessory: <View style={styles.topBadge}><Text style={styles.topBadgeText}>{ordersCount > 99 ? '99+' : ordersCount}</Text></View> }
    : item), [ordersCount]);
  return <SlidingTabs label="Разделы" items={items} value={route === 'Menu' ? 'Tables' : route}
    onChange={(name) => {
      // PWA WaiterApp changeTab: «Столы / Заказ» (even when active) shows the tables again with the radio.
      useRadioVisibility.setState({ tabletMenuOpen: false });
      navigation.navigate(name);
    }} draggable gap={4} pillStyle={styles.topPill}
    itemStyle={() => styles.topTab} textStyle={(active) => [styles.topText, active && styles.topTextActive]} />;
}

const styles = StyleSheet.create({
  topPill: { backgroundColor: '#EDF4FF', borderRadius: 8 },
  topTab: { paddingVertical: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center' },
  topText: { color: colors.textSecondary, fontSize: fontSize.sm },
  topTextActive: { color: colors.primary },
  topBadge: {
    minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, marginLeft: 6,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary,
  },
  topBadgeText: { color: colors.white, fontSize: 12, fontWeight: '700', lineHeight: 15, includeFontPadding: false },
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
