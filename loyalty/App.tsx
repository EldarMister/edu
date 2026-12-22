import { useCallback, useEffect, useMemo, useState } from 'react';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { OverMap } from '@/components/Glass.types';
import { QrSheet } from '@/components/QrSheet';
import { useAppFonts } from '@/fonts';
import { QrContext } from '@/navigation/qr';
import { TabBar } from '@/navigation/TabBar';
import type { StackParams, TabParams } from '@/navigation/types';
import { HistoryScreen } from '@/screens/HistoryScreen';
import { HomeScreen } from '@/screens/HomeScreen';
import { DeletedScreen, ProfileScreen } from '@/screens/ProfileScreen';
import { RestaurantsScreen } from '@/screens/RestaurantsScreen';
import { SettingsProvider, useColors } from '@/settings';

void SplashScreen.preventAutoHideAsync();

const Tab = createBottomTabNavigator<TabParams>();
const Stack = createStackNavigator<StackParams>();
const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });

export default function App() {
  if (!useAppFonts()) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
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
  const [overMap, setOverMap] = useState(false);
  const mapState = useMemo(() => ({ overMap, setOverMap }), [overMap]);
  const theme = useMemo(() => {
    const base = colors.dark ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, background: colors.page } };
  }, [colors]);
  useEffect(() => { void SplashScreen.hideAsync(); }, []);

  return (
    <OverMap.Provider value={mapState}>
      <StatusBar style={colors.dark ? 'light' : 'dark'} />
      <QrContext.Provider value={openQr}>
        <NavigationContainer theme={theme} documentTitle={{ formatter: () => 'ordo +' }}>
          <Stack.Navigator screenOptions={{ animation: 'slide_from_right', headerShown: false, gestureEnabled: true, cardStyle: { flex: 1 } }}>
            <Stack.Screen name="Tabs" component={Tabs} />
            <Stack.Screen name="Profile" component={ProfileScreen} />
            <Stack.Screen name="Deleted" component={DeletedScreen} options={{ animation: 'fade', gestureEnabled: false }} />
          </Stack.Navigator>
        </NavigationContainer>
        {qrOpen ? <QrSheet onClose={() => setQrOpen(false)} /> : null}
      </QrContext.Provider>
    </OverMap.Provider>
  );
}

function Tabs() {
  return (
    <Tab.Navigator tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, animation: 'shift', lazy: false }}>
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="History" component={HistoryScreen} />
      <Tab.Screen name="Restaurants" component={RestaurantsScreen} />
    </Tab.Navigator>
  );
}
