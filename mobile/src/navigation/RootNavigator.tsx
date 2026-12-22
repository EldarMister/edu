import { View } from '@/components/themed';
import { PanelScreenBoundary } from '@/components/bottom-panel/context';
import React from 'react';
import { AppState, StatusBar, useWindowDimensions } from 'react-native';
import { terminalTabletWidth } from '@/lib/layout';
import { NavigationContainer, createNavigationContainerRef, DarkTheme, DefaultTheme, type LinkingOptions } from '@react-navigation/native';
import * as SystemUI from 'expo-system-ui';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StaffShiftGate } from '@/components/StaffShiftGate';
import { Loading } from '@/components/ui';
import { Toaster } from '@/components/Toaster';
import { SplashHold, useLaunchSplashVisible } from '@/features/splash/SplashHold';
import { confirmEditorNavigation, EditorNavigationGuard } from '@/components/EditorNavigationGuard';
import { ReceiptPrintSheet } from '@/components/ReceiptPrintSheet';
import { colors, ThemeScope } from '@/theme';
import { useTheme } from '@/store/theme';
import { darkPalette, tillPalette } from '@/theme/palette';
import { PosTheme } from '@/theme/pos';
import { useAuth } from '@/store/auth';
import { useTerminalUi } from '@/store/terminal';
import { useTerminalLock } from '@/store/terminalLock';
import { accessForUser, canOpenWorkspace, workspaceRole } from '@/lib/workspaces';
import { useRefundRealtime } from '@/features/refunds/useRefundRealtime';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { usePushNotificationLifecycle, useNotificationNavigation, type NotificationTarget } from '@/services/push';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { WEB_URL } from '@/config/env';
import type { AuthUser } from '@/types';
import { useSocketLifecycle } from '@/services/socket';
import { PttOverlay } from '@/features/ptt/PttOverlay';
import { AppUpdateGate } from '@/features/appUpdate/AppUpdateGate';
import { PermissionOnboarding } from '@/features/onboarding/PermissionOnboarding';
import { usePermissionOnboarding } from '@/store/permissionOnboarding';
import { LoginScreen } from '@/screens/auth/LoginScreen';
import { WaiterNavigator } from './WaiterNavigator';
import { KitchenNavigator, BarNavigator } from './KitchenNavigator';
import { AdminNavigator } from './AdminNavigator';
import { StaffScreen } from '@/screens/staff/StaffScreen';
import { openOffice } from '@/screens/waiter/officeActions';
import { PublicHomeScreen } from '@/screens/public/PublicHomeScreen';
import { QrMenuScreen } from '@/screens/public/QrMenuScreen';
import { OnlineMenuScreen } from '@/screens/public/OnlineMenuScreen';
import { QueueScreen } from '@/screens/public/QueueScreen';
import { PlatformScreen } from '@/screens/public/PlatformScreen';
import type { RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();
const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['edupos://', WEB_URL],
  config: { screens: { Login: 'login', PublicHome: 'public', QrMenu: 'menu/:tableToken', OnlineMenu: 'm/:slug', Queue: { path: 'q/:code?', alias: ['queue'] }, Platform: { path: 'platform' }, Waiter: { path: 'waiter', screens: { Tables: 'tables', Menu: 'menu', Orders: { path: 'orders', screens: { OrdersList: '', OrderDetail: ':orderId' } }, Profile: 'profile' } }, Kitchen: { path: 'kitchen', screens: { Board: '', Profile: 'profile' } }, Bar: { path: 'bar', screens: { Board: '', Profile: 'profile' } }, Admin: { path: 'admin', alias: ['owner'] } } },
};

/** The cash desk's «Заказы», or one order over it: where an order's notification leads. */
function waiterOrders(orderId?: string): RootStackParamList['Waiter'] {
  return { screen: 'Orders', params: orderId ? { screen: 'OrderDetail', params: { orderId }, initial: false } : { screen: 'OrdersList' } };
}

/** Подключает глобальную realtime-синхронизацию в авторизованной зоне. */
function AuthRuntime() {
  const accessToken = useAuth((state) => state.accessToken);
  useSocketLifecycle();
  useRealtimeSync();
  const workspace = useAuth((state) => state.workspace);
  useRefundRealtime(workspace === 'production' ? null : workspace === 'office' ? 'admin' : workspace);
  React.useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      const userId = useAuth.getState().user?.id;
      if (!userId) return;
      try {
        const { data } = await api.get<AuthUser>('/auth/me');
        if (!cancelled && useAuth.getState().user?.id === userId) useAuth.getState().updateUser(data);
      } catch { /* Existing screens retain the last known permissions while offline. */ }
    };
    void refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') { void refresh(); void queryClient.invalidateQueries(); }
    });
    return () => { cancelled = true; subscription.remove(); };
  }, [accessToken]);
  return null;
}

export function RootNavigator() {
  const authHydrated = useAuth((s) => s.hydrated);
  // The till of this device is read before any request, so its payments go to its own drawer from the first one.
  const lockHydrated = useTerminalLock((s) => s.hydrated);
  const hydrated = authHydrated && lockHydrated;
  const user = useAuth((s) => s.user);
  const token = useAuth((s) => s.accessToken);
  const workspace = useAuth((s) => s.workspace);
  const warehouseTarget = useTerminalUi((state) => state.warehouseTarget);
  const requestedWarehouse = warehouseTarget?.userId === user?.id ? warehouseTarget : undefined;
  React.useEffect(() => {
    if (warehouseTarget && (workspace === 'admin' || warehouseTarget.userId !== user?.id)) {
      useTerminalUi.setState({ warehouseTarget: null });
    }
  }, [user?.id, warehouseTarget, workspace]);
  const officeTarget = useTerminalUi((state) => state.officeTarget);
  const requestedOffice = officeTarget?.userId === user?.id ? officeTarget : undefined;
  const orderTarget = useTerminalUi((state) => state.orderTarget);
  const requestedOrder = orderTarget?.userId === user?.id ? orderTarget : undefined;
  React.useEffect(() => {
    if (officeTarget && (workspace === 'office' || officeTarget.userId !== user?.id)) useTerminalUi.setState({ officeTarget: null });
    if (orderTarget && (workspace === 'terminal' || orderTarget.userId !== user?.id)) useTerminalUi.setState({ orderTarget: null });
  }, [user?.id, officeTarget, orderTarget, workspace]);
  const production = user ? accessForUser(user).production : null;
  const role = user && workspace ? workspaceRole(user, workspace) : undefined;
  const canOpenProduction = !!user && workspace === 'admin' && canOpenWorkspace(user, 'kitchen');
  const [navigationReady, setNavigationReady] = React.useState(false);
  const [navigationState, setNavigationState] = React.useState<unknown>();
  const [activeRoot, setActiveRoot] = React.useState('');
  const selectedTheme = useTheme((state) => state.theme);
  const launching = useLaunchSplashVisible();
  // PWA App data-pos: the wide cash desk and its back office have a theme of their own — black unless the till was
  // switched to light — and with it everything shown over them.
  const lightTill = useTerminalLock((state) => state.lightTheme);
  const wideScreen = useWindowDimensions().width >= terminalTabletWidth;
  const publicPage = ['PublicHome', 'QrMenu', 'OnlineMenu', 'Queue'].includes(activeRoot);
  const till = !!user && !publicPage && (workspace === 'office' || activeRoot === 'Waiter' && wideScreen);
  const dark = (till ? !lightTill : selectedTheme === 'dark') && !publicPage;
  const palette = till ? tillPalette : darkPalette;
  const navigationTheme = React.useMemo(() => dark ? {
    ...DarkTheme, colors: { ...DarkTheme.colors, primary: palette.primary, background: palette.background, card: palette.card, text: palette.textPrimary, border: palette.border, notification: palette.danger },
  } : { ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: colors.primary, background: colors.background, card: colors.card, text: colors.textPrimary, border: colors.border, notification: colors.danger } }, [dark, palette]);
  React.useEffect(() => {
    void SystemUI.setBackgroundColorAsync(navigationTheme.colors.background).catch(() => undefined);
  }, [navigationTheme.colors.background]);
  usePushNotificationLifecycle();
  const onboardingDone = usePermissionOnboarding((state) => !!state.completedAt);
  const completeOnboarding = usePermissionOnboarding((state) => state.complete);
  const onNotification = React.useCallback((target: NotificationTarget) => {
    if (!navigationRef.isReady()) return;
    const session = useAuth.getState();
    if (target.kind === 'waiter-order') {
      const { user: cashier } = session;
      if (session.workspace === 'office' && cashier) confirmEditorNavigation(() => {
        useTerminalUi.setState({ orderTarget: { userId: cashier.id, orderId: target.orderId } });
        useAuth.getState().setWorkspace('terminal');
      });
      else navigationRef.navigate('Waiter', waiterOrders(target.orderId));
    }
    else if (target.kind === 'work-shifts') {
      if (session.workspace === 'terminal') openOffice('shifts');
      else confirmEditorNavigation(() => navigationRef.navigate('Admin', { section: 'staff', view: 'shifts' }));
    }
    else if (target.kind === 'kitchen' || target.kind === 'bar') {
      if (target.kind === 'kitchen') navigationRef.navigate('Kitchen', { screen: 'Board' });
      else navigationRef.navigate('Bar', { screen: 'Board' });
    }
    else navigationRef.navigate('Admin', { section: target.kind === 'admin-receipts' ? 'receipts' : 'orders', orderId: target.orderId });
  }, []);
  useNotificationNavigation({ ready: hydrated && !!user && !!token && navigationReady, userId: user?.id,
    role: workspace === 'office' ? 'OFFICE' : role, onNavigate: onNotification });

  if (!hydrated) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <Loading text="Загрузка…" />
      </View>
    );
  }

  const isAuthed = !!user && !!token;
  // Once per device, right after the first sign-in: before the workspace, so no shift dialog or radio covers it.
  if (isAuthed && !onboardingDone) return <PermissionOnboarding onFinish={completeOnboarding} />;

  return (
    <ThemeScope mode={dark ? 'dark' : 'light'}><PosTheme active={till}><NavigationContainer theme={navigationTheme} ref={navigationRef} linking={linking} fallback={<SplashHold />} onReady={() => { setNavigationReady(true); const state = navigationRef.getRootState(); if (state) { setNavigationState(state); setActiveRoot(state.routes[state.index].name); } }} onStateChange={state => { if (state) { setNavigationState(state); setActiveRoot(state.routes[state.index].name); } }}>
      <View style={{ flex: 1 }}>
      {/* Dark with light icons while the (always dark) launch animation covers the app. */}
      <StatusBar animated barStyle={launching || dark || activeRoot === 'Waiter' ? 'light-content' : 'dark-content'} />
      {isAuthed ? <AuthRuntime key={user.id} /> : null}
      <PanelScreenBoundary style={{ flex: 1 }}><Stack.Navigator screenOptions={{ headerShown: false, animation: 'none' }}>
        <Stack.Group navigationKey={isAuthed ? `${user.id}:${workspace ?? 'none'}` : 'guest'}>
        {!isAuthed ? (
          <Stack.Screen name="Login" component={LoginScreen} />
        ) : workspace === 'terminal' ? (
          <Stack.Screen name="Waiter" component={WaiterNavigator} initialParams={requestedOrder ? waiterOrders(requestedOrder.orderId) : undefined} />
        ) : workspace === 'office' ? (
          // The same route as the panel, so the links between its pages work here too. No shift gate, as in the PWA.
          <Stack.Screen name="Admin" initialParams={requestedOffice ? { section: requestedOffice.section, view: requestedOffice.view } : undefined}>
            {() => <AdminNavigator office />}
          </Stack.Screen>
        ) : workspace === 'production' && production === 'kitchen' ? (
          <Stack.Screen name="Kitchen" component={KitchenNavigator} />
        ) : workspace === 'production' && production === 'bar' ? (
          <Stack.Screen name="Bar" component={BarNavigator} />
        ) : workspace === 'admin' ? (
          <Stack.Screen name="Admin" initialParams={requestedWarehouse ? { section: 'warehouse', view: requestedWarehouse.view,
            ...(requestedWarehouse.importInvoice ? { editor: 'purchase', action: 'import' } as const : {}) } : undefined}>
            {() => <StaffShiftGate><AdminNavigator /></StaffShiftGate>}
          </Stack.Screen>
        ) : (
          <Stack.Screen name="Staff" component={StaffScreen} />
        )}
        {canOpenProduction ? <>
          <Stack.Screen name="Kitchen" component={KitchenNavigator} />
          <Stack.Screen name="Bar" component={BarNavigator} />
        </> : null}
        </Stack.Group>
        <Stack.Screen name="PublicHome" component={PublicHomeScreen} />
        <Stack.Screen name="QrMenu" component={QrMenuScreen} />
        <Stack.Screen name="OnlineMenu" component={OnlineMenuScreen} />
        <Stack.Screen name="Queue" component={QueueScreen} />
        <Stack.Screen name="Platform" component={PlatformScreen} />
      </Stack.Navigator></PanelScreenBoundary>
      {isAuthed && (!activeRoot || ['Waiter', 'Kitchen', 'Bar', 'Admin', 'Staff'].includes(activeRoot)) ? <>{workspace === 'office' ? null : <PttOverlay navigationState={navigationState} />}<ReceiptPrintSheet /></> : null}
      {/* PWA main.tsx mounts the unsaved-changes guard once for every workspace. */}
      <EditorNavigationGuard />
      {/* PWA App renders the toast stack everywhere, including the platform panel. */}
      <Toaster />
      {/* New store version: a sheet to update, or a screen over everything below the minimum version. */}
      <AppUpdateGate />
      </View>
    </NavigationContainer></PosTheme></ThemeScope>
  );
}
