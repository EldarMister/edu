import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { requireNativeModule } from 'expo-modules-core';
import { ensureAndroidNotificationChannels, unregisterPushDevice } from '@/services/push';
import { notificationData } from '@/services/push/events';
import { PushTokenAcquisition } from '@/services/push/token';

export type PwaPushEvent = 'edu-pos-native-push' | 'edu-pos-native-notification-open';
export type SendPwaPushEvent = (event: PwaPushEvent, detail: Record<string, unknown>) => boolean;

const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const userIdPattern = /^[a-zA-Z0-9_:-]{1,128}$/;
const expoTokenPattern = /^(?:ExponentPushToken|ExpoPushToken)\[[\w-]+\]$/;
const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
const installationKey = 'edu-pos-pwa-installation-id';
const legacyRegistrationKey = 'edu-pos-push-registration-v2';

const tokenAcquisition = new PushTokenAcquisition({
  nativeToken: async () => {
    if (Platform.OS === 'android') {
      // The public SDK 52 helper retains a rejected promise. Use the same recoverable bridge as the native client.
      const bridge = requireNativeModule<{ getDevicePushTokenAsync(): Promise<string> }>('ExpoPushTokenManager');
      return { type: 'android', data: await bridge.getDevicePushTokenAsync() };
    }
    const token = await Notifications.getDevicePushTokenAsync();
    if (token.type !== 'ios' || typeof token.data !== 'string') throw new Error('Unsupported push token');
    return { type: token.type, data: token.data };
  },
  expoToken: async (devicePushToken) => (await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken })).data,
});

let installation: Promise<string> | undefined;
function installationId() {
  installation ??= (async () => {
    const saved = await SecureStore.getItemAsync(installationKey);
    if (saved && idPattern.test(saved)) return saved;
    // Preserve the installation identity across upgrades from the previous React Native screens.
    const legacy = await SecureStore.getItemAsync(legacyRegistrationKey);
    let legacyId: unknown;
    try { legacyId = legacy && JSON.parse(legacy).deviceId; } catch { /* Malformed old storage. */ }
    const id = typeof legacyId === 'string' && idPattern.test(legacyId) ? legacyId : `expo-${randomUUID()}`;
    await SecureStore.setItemAsync(installationKey, id);
    return id;
  })().catch((error) => { installation = undefined; throw error; });
  return installation;
}

type PushReply = { error: 'default' | 'denied' | 'unavailable' | 'error' } | {
  device: { pushToken: string; platform: 'android' | 'ios'; provider: 'EXPO'; deviceId: string; appVersion?: string };
};

async function requestDevice(prompt: boolean): Promise<PushReply> {
  const platform = Platform.OS;
  if ((platform !== 'android' && platform !== 'ios') || (platform === 'ios' && !Device.isDevice) ||
    !projectId || Constants.appOwnership === 'expo') return { error: 'unavailable' };
  try {
    await ensureAndroidNotificationChannels();
    let permission = await Notifications.getPermissionsAsync();
    if (prompt && !permission.granted && permission.canAskAgain) permission = await Notifications.requestPermissionsAsync();
    if (!permission.granted && permission.ios?.status !== Notifications.IosAuthorizationStatus.PROVISIONAL) {
      return { error: permission.status === 'denied' ? 'denied' : 'default' };
    }
    const [pushToken, deviceId] = await Promise.all([tokenAcquisition.acquire(), installationId()]);
    if (!expoTokenPattern.test(pushToken)) return { error: 'error' };
    return { device: { pushToken, platform, provider: 'EXPO', deviceId, appVersion: Constants.expoConfig?.version } };
  } catch {
    return { error: 'error' };
  }
}

function staffPath(value: unknown) {
  if (typeof value !== 'string' || value.length > 1024 || /[\\\s\x00-\x1f]|%(?:2f|5c|2e)/i.test(value)) return undefined;
  const path = value.split(/[?#]/, 1)[0];
  return /^\/(?:waiter|kitchen|bar|admin|owner|warehouse)(?:\/|$)/.test(path) &&
    !path.split('/').some((part) => part === '..' || part === '.') ? value : undefined;
}

export function usePwaPush(sendToWeb: SendPwaPushEvent) {
  const dispatch = useRef(sendToWeb);
  dispatch.current = sendToWeb;
  const ready = useRef(false);
  const userId = useRef<string | null>(null);
  const pending = useRef<Record<string, unknown> | null>(null);
  const handled = useRef<string | null>(null);
  const generation = useRef(0);
  const legacyCleanup = useRef<Promise<void> | undefined>(undefined);
  const deviceRequest = useRef<Promise<PushReply> | undefined>(undefined);

  const flushTap = useCallback(() => {
    const tap = pending.current;
    if (!tap || !ready.current || !userId.current) return;
    if (tap.recipientUserId === userId.current && !dispatch.current('edu-pos-native-notification-open', tap)) return;
    pending.current = null;
    void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    // Revoke an old native screen binding before issuing tokens to the Web session. The shell itself remains usable.
    legacyCleanup.current ??= unregisterPushDevice().catch(() => undefined);
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = notificationData(notification.request.content);
        const accepted = !!userId.current && data.recipientUserId === userId.current;
        // While the shell is active, the PWA already presents the event through realtime.
        const backgroundAlert = accepted && AppState.currentState !== 'active';
        return { shouldShowAlert: backgroundAlert, shouldPlaySound: backgroundAlert, shouldSetBadge: false };
      },
    });
    const receiveTap = (response: Notifications.NotificationResponse) => {
      if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const { request } = response.notification;
      if (handled.current === request.identifier) return;
      handled.current = request.identifier;
      const data = notificationData(request.content);
      const path = staffPath(data.url);
      if (!path || typeof data.recipientUserId !== 'string' || !userIdPattern.test(data.recipientUserId)) return;
      pending.current = { path, recipientUserId: data.recipientUserId,
        notificationId: typeof data.notificationId === 'string' ? data.notificationId : request.identifier };
      flushTap();
    };
    const responses = Notifications.addNotificationResponseReceivedListener(receiveTap);
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (active && response && !pending.current) receiveTap(response);
    }).catch(() => undefined);
    const tokens = Notifications.addPushTokenListener((token) => {
      if ((token.type === 'android' || token.type === 'ios') && typeof token.data === 'string' &&
        tokenAcquisition.onNativeToken({ type: token.type, data: token.data }) && ready.current && userId.current) {
        dispatch.current('edu-pos-native-push', { refresh: true });
      }
    });
    return () => { active = false; responses.remove(); tokens.remove(); };
  }, [flushTap]);

  const resetPushPage = useCallback(() => { ready.current = false; generation.current++; }, []);

  const handlePushMessage = useCallback((message: unknown) => {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
    const { type, userId: identity, requestId, prompt } = message as Record<string, unknown>;
    if (type === 'EDU_PUSH_READY') {
      if (identity !== null && (typeof identity !== 'string' || !userIdPattern.test(identity))) return true;
      if (userId.current && identity !== userId.current) void Notifications.dismissAllNotificationsAsync().catch(() => undefined);
      userId.current = identity;
      ready.current = true;
      flushTap();
      return true;
    }
    if (type !== 'EDU_PUSH_REQUEST') return false;
    if (typeof requestId !== 'string' || !idPattern.test(requestId)) return true;
    if (!ready.current || !userId.current) {
      dispatch.current('edu-pos-native-push', { requestId, error: 'unavailable' });
      return true;
    }
    const requestedBy = userId.current;
    const page = generation.current;
    deviceRequest.current ??= (legacyCleanup.current ?? Promise.resolve()).then(() => requestDevice(prompt !== false))
      .finally(() => { deviceRequest.current = undefined; });
    void deviceRequest.current.then((reply) => {
      if (ready.current && requestedBy === userId.current && page === generation.current) {
        dispatch.current('edu-pos-native-push', { requestId, ...reply });
      }
    });
    return true;
  }, [flushTap]);

  return { handlePushMessage, resetPushPage };
}
