import 'react-native-gesture-handler';
import React from 'react';
import { StatusBar } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { queryClient } from '@/lib/queryClient';
import { RootNavigator } from '@/navigation/RootNavigator';
import { IntroSplash } from '@/components/IntroSplash';
import { LaunchSplash } from '@/features/splash/LaunchSplash';
import { useLaunchSplashVisible } from '@/features/splash/SplashHold';
import { useAuth } from '@/store/auth';
import { useThemeColors } from '@/theme';
import { useTheme } from '@/store/theme';
import { usePermissionOnboarding } from '@/store/permissionOnboarding';

export default function App() {
  const hydrated = useAuth((state) => state.hydrated);
  const themeHydrated = useTheme((state) => state.hydrated);
  const onboardingHydrated = usePermissionOnboarding((state) => state.hydrated);
  const theme = useTheme((state) => state.theme);
  const palette = useThemeColors();
  const launching = useLaunchSplashVisible();
  const [fontsLoaded, fontError] = useFonts({ Inter: require('./assets/fonts/Inter-Regular.ttf'), 'Inter-Medium': require('./assets/fonts/Inter-Medium.ttf'), 'Inter-SemiBold': require('./assets/fonts/Inter-SemiBold.ttf'), 'Inter-Bold': require('@expo-google-fonts/inter/Inter_700Bold.ttf') });
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: palette.background }}>
      {/* Under the launch animation the app keeps loading, hidden from accessibility. */}
      <SafeAreaProvider importantForAccessibility={launching ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={launching}>
        <StatusBar barStyle={theme === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={palette.background} translucent={false} />
        {!hydrated || !themeHydrated || !onboardingHydrated || (!fontsLoaded && !fontError) ? (
          <IntroSplash />
        ) : (
          <QueryClientProvider client={queryClient}>
            <RootNavigator />
          </QueryClientProvider>
        )}
      </SafeAreaProvider>
      <LaunchSplash onRetry={retryLaunch} />
    </GestureHandlerRootView>
  );
}

/** Retry on the launch timeout screen: what still holds the first screen is a request, so ask again. */
function retryLaunch() {
  void queryClient.refetchQueries({ type: 'active' });
}
