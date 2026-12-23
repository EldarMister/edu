import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { mustAskNotifications, useSessionEnd } from '@/api';
import { OverMap } from '@/components/Glass.types';
import { OverlayHost } from '@/components/Overlay';
import { QrSheet } from '@/components/QrSheet';
import { useAppFonts } from '@/fonts';
import { Notifications } from '@/navigation/Notifications';
import { CardOpen, QrContext } from '@/navigation/qr';
import { screens } from '@/navigation/ref';
import { TabBar } from '@/navigation/TabBar';
import type { StackParams, TabParams } from '@/navigation/types';
import { HistoryScreen } from '@/screens/HistoryScreen';
import { HomeScreen } from '@/screens/HomeScreen';
import { EditNameScreen, NameScreen } from '@/screens/NameScreen';
import { NotifyScreen } from '@/screens/NotifyScreen';
import { PaidScreen } from '@/screens/PaidScreen';
import { DeletedScreen, ProfileScreen } from '@/screens/ProfileScreen';
import { PurchaseScreen } from '@/screens/PurchaseScreen';
import { RestaurantScreen } from '@/screens/RestaurantScreen';
import { RestaurantsScreen } from '@/screens/RestaurantsScreen';
import { SignInScreen } from '@/screens/SignInScreen';
import { sessionStep, type Step } from '@/session';
import { SettingsProvider, useColors } from '@/settings';

void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ fade: true, duration: 250 });

const Tab = createBottomTabNavigator<TabParams>();
const Stack = createStackNavigator<StackParams>();
const queryClient = new QueryClient({ defaultOptions: {
  // One more try: a request may hang for 15 s, and a guest should not wait a minute to be told that the internet is gone.
  queries: { staleTime: 30_000, retry: 1 },
} });

export default function App() {
  if (!useAppFonts()) return null;
  return (
    // Clipped: a screen sliding in from the side makes a phone's browser zoom out, and the page then stays twice as tall.
    <GestureHandlerRootView style={{ flex: 1, overflow: 'hidden' }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <SettingsProvider><Screens /></SettingsProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Screens() {
  const colors = useColors();
  const [qrOpen, setQrOpen] = useState(false);
  const openQr = useCallback(() => setQrOpen(true), []);
  const cardOpen = useRef(false);
  useEffect(() => { cardOpen.current = qrOpen; }, [qrOpen]);
  useSessionEnd(useCallback(() => {
    setQrOpen(false);
    if (screens.isReady()) screens.reset({ index: 0, routes: [{ name: 'SignIn' }] });
  }, []));
  const [overMap, setOverMap] = useState(false);
  const mapState = useMemo(() => ({ overMap, setOverMap }), [overMap]);
  const theme = useMemo(() => {
    const base = colors.dark ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, background: colors.page } };
  }, [colors]);

  const [step, setStep] = useState<Step | 'notify' | null>(null);
  useEffect(() => {
    void sessionStep().then(async (at) => setStep(at === 'in' && await mustAskNotifications() ? 'notify' : at));
  }, []);
  useEffect(() => { if (step) void SplashScreen.hideAsync(); }, [step]);
  if (!step) return null;

  return (
    <OverMap.Provider value={mapState}>
      <StatusBar style={colors.dark ? 'light' : 'dark'} />
      <CardOpen.Provider value={cardOpen}>
        <QrContext.Provider value={openQr}>
          <OverlayHost>
            <NavigationContainer ref={screens} theme={theme} documentTitle={{ formatter: () => 'ordo +' }}>
              <Stack.Navigator
                initialRouteName={({ signIn: 'SignIn', name: 'Name', notify: 'Notify', in: 'Tabs' } as const)[step]}
                screenOptions={{ animation: 'slide_from_right', headerShown: false, gestureEnabled: true, cardStyle: { flex: 1 } }}
              >
                <Stack.Screen name="SignIn" component={SignInScreen} options={{ animation: 'fade', gestureEnabled: false }} />
                <Stack.Screen name="Name" component={NameScreen} options={{ animation: 'fade', gestureEnabled: false }} />
                <Stack.Screen name="Notify" component={NotifyScreen} options={{ animation: 'fade', gestureEnabled: false }} />
                <Stack.Screen name="Tabs" component={Tabs} options={{ animation: 'fade' }} />
                <Stack.Screen name="Profile" component={ProfileScreen} />
                <Stack.Screen name="EditName" component={EditNameScreen} />
                <Stack.Screen name="Purchase" component={PurchaseScreen} />
                <Stack.Screen name="Restaurant" component={RestaurantScreen} />
                <Stack.Screen name="Paid" component={PaidScreen} options={{ animation: 'none', gestureEnabled: false }} />
                <Stack.Screen name="Deleted" component={DeletedScreen} options={{ animation: 'fade', gestureEnabled: false }} />
              </Stack.Navigator>
            </NavigationContainer>
          </OverlayHost>
          {qrOpen ? <QrSheet onClose={() => setQrOpen(false)} /> : null}
        </QrContext.Provider>
      </CardOpen.Provider>
    </OverMap.Provider>
  );
}

function Tabs() {
  return (
    <>
      <Notifications />
      <Tab.Navigator tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, animation: 'shift', lazy: false }}>
        <Tab.Screen name="Home" component={HomeScreen} />
        <Tab.Screen name="History" component={HistoryScreen} />
        <Tab.Screen name="Restaurants" component={RestaurantsScreen} />
      </Tab.Navigator>
    </>
  );
}
