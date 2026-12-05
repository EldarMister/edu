import { Linking, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import * as Notifications from 'expo-notifications';
import { ensureAndroidNotificationChannels, registerForPushNotifications } from '@/services/push';
import { fromBatteryReading, fromExpoPermission, type OnboardingStepId, type PermissionState } from './model';

type PowerModule = {
  isIgnoringBatteryOptimizations(): boolean | null;
  openBatteryOptimizationSettings(): 'list' | 'app' | null;
};

// The app's own module (modules/edu-power). Missing in builds made before it was added.
const power = Platform.OS === 'android' ? requireOptionalNativeModule<PowerModule>('EduPower') : null;

async function safely(read: () => Promise<PermissionState>): Promise<PermissionState> {
  try {
    return await read();
  } catch {
    return 'error';
  }
}

/** Reads the real state from the system. Never shows a dialog. */
export function readPermission(step: OnboardingStepId): Promise<PermissionState> {
  return safely(async () => {
    if (Platform.OS === 'web') return 'unsupported';
    if (step === 'notifications') return fromExpoPermission(await Notifications.getPermissionsAsync());
    if (step === 'microphone') return fromExpoPermission(await getRecordingPermissionsAsync());
    if (Platform.OS !== 'android') return 'unsupported';
    return fromBatteryReading(power?.isIgnoringBatteryOptimizations(), !!power);
  });
}

/** Shows the system dialog for notifications or the microphone and returns the state after it. */
export function requestPermission(step: Exclude<OnboardingStepId, 'battery'>): Promise<PermissionState> {
  return safely(async () => {
    if (step === 'microphone') return fromExpoPermission(await requestRecordingPermissionsAsync());
    // Android 13+ only shows the dialog once the app has a notification channel.
    await ensureAndroidNotificationChannels();
    const state = fromExpoPermission(await Notifications.requestPermissionsAsync());
    // Register this device for order notifications right away, instead of on the next app start.
    if (state === 'granted') void registerForPushNotifications().catch(() => undefined);
    return state;
  });
}

/** Opens the settings that change the step. Returns false when nothing could be opened. */
export async function openPermissionSettings(step: OnboardingStepId): Promise<boolean> {
  try {
    if (step === 'battery' && Platform.OS === 'android') {
      if (power) return power.openBatteryOptimizationSettings() !== null;
      await Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
      return true;
    }
    await Linking.openSettings();
    return true;
  } catch {
    return false;
  }
}
