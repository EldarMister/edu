import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { nativePushDeviceRequest, nativeShellAvailable, postToNativeShell, rememberNativePush, requestNativePush, unlinkNativePush } from '@/lib/native-shell';
import { canOpenWorkspace, workspaceForPath, type WorkspaceDestination } from '@/lib/workspaces';
import { useAuth } from '@/store/auth';

export type PushStatus =
  | 'unsupported'
  | 'unavailable'
  | 'default'
  | 'denied'
  | 'checking'
  | 'subscribed'
  | 'error';

function useNativeShell() {
  const [native, setNative] = useState(nativeShellAvailable);
  useEffect(() => {
    const update = () => setNative(nativeShellAvailable());
    window.addEventListener('edu-pos-native-ready', update);
    update();
    return () => window.removeEventListener('edu-pos-native-ready', update);
  }, []);
  return native;
}

let nativePushStatus: PushStatus = 'default';
const nativeStatusListeners = new Set<(status: PushStatus) => void>();
let registration: { userId: string; prompt: boolean; pending: Promise<void> } | undefined;

function setNativePushStatus(status: PushStatus) {
  nativePushStatus = status;
  for (const listen of nativeStatusListeners) listen(status);
}

function syncNativePush(prompt: boolean): Promise<void> {
  const owner = useAuth.getState().user?.id;
  if (!owner || !nativeShellAvailable()) return Promise.resolve();
  if (registration?.userId === owner && (!prompt || registration.prompt)) return registration.pending;
  const pending = (registration?.pending ?? Promise.resolve()).then(async () => {
    if (useAuth.getState().user?.id !== owner) return;
    setNativePushStatus('checking');
    const reply = await requestNativePush(prompt);
    const before = useAuth.getState();
    if (before.user?.id !== owner || !before.accessToken) return;
    const workspace = workspaceForPath(window.location.pathname, before.user);
    if ('error' in reply) {
      if (reply.error === 'denied' || reply.error === 'default') unlinkNativePush(owner, before.accessToken, workspace);
      setNativePushStatus(reply.error);
      return;
    }

    const { device } = reply;
    let token = before.accessToken;
    let response = await nativePushDeviceRequest('POST', device, token, workspace);
    if (response.status === 401) {
      await api.get('/auth/me');
      const refreshed = useAuth.getState();
      if (refreshed.user?.id !== owner || !refreshed.accessToken) return;
      token = refreshed.accessToken;
      response = await nativePushDeviceRequest('POST', device, token, workspace);
    }
    if (!response.ok) throw new Error('Не удалось зарегистрировать устройство.');
    if (useAuth.getState().user?.id !== owner) {
      void nativePushDeviceRequest('DELETE', { pushToken: device.pushToken }, token, workspace).catch(() => undefined);
      return;
    }
    rememberNativePush(owner, device.pushToken);
    setNativePushStatus('subscribed');
  }).catch(() => { if (useAuth.getState().user?.id === owner) setNativePushStatus('error'); })
    .finally(() => { if (registration?.pending === pending) registration = undefined; });
  registration = { userId: owner, prompt, pending };
  return pending;
}

const staffPaths: Record<string, WorkspaceDestination> = {
  waiter: 'terminal', kitchen: 'kitchen', bar: 'bar', admin: 'admin', owner: 'admin', warehouse: 'warehouse',
};

/** Mount once for the signed-in WebView, regardless of which workspace is visible. */
export function useNativePushAppBridge(userId: string | null | undefined, signedIn: boolean) {
  const native = useNativeShell();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  useEffect(() => {
    if (!native) return;
    const openNotification = (event: Event) => {
      const detail = (event as CustomEvent<Record<string, unknown>>).detail;
      const session = useAuth.getState();
      if (!session.user || !session.accessToken || session.user.id !== detail?.recipientUserId || typeof detail.path !== 'string' ||
        !detail.path.startsWith('/') || detail.path.startsWith('//') || detail.path.includes('\\')) return;
      const url = new URL(detail.path, window.location.origin);
      const workspace = staffPaths[url.pathname.split('/')[1]];
      if (url.origin === window.location.origin && workspace && canOpenWorkspace(session.user, workspace)) {
        navigateRef.current(url.pathname + url.search + url.hash);
      }
    };
    const refresh = () => { if (document.visibilityState !== 'hidden') void syncNativePush(false); };
    const onNativeReply = (event: Event) => {
      if ((event as CustomEvent<Record<string, unknown>>).detail?.refresh === true) refresh();
    };
    window.addEventListener('edu-pos-native-notification-open', openNotification);
    window.addEventListener('edu-pos-native-push', onNativeReply);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    // Listeners are mounted first so the shell can immediately deliver a pending tap.
    postToNativeShell({ type: 'EDU_PUSH_READY', userId: signedIn ? userId ?? null : null });
    if (signedIn && userId) void syncNativePush(true);
    else setNativePushStatus('default');
    return () => {
      window.removeEventListener('edu-pos-native-notification-open', openNotification);
      window.removeEventListener('edu-pos-native-push', onNativeReply);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [native, userId, signedIn]);
}

function urlBase64ToUint8Array(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

async function getServiceWorkerRegistration() {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) return existing;
  return navigator.serviceWorker.register('/sw.js');
}

function sameKey(subscription: PushSubscription, publicKey: string) {
  const current = subscription.options?.applicationServerKey;
  if (!current) return false;
  const want = urlBase64ToUint8Array(publicKey);
  const have = new Uint8Array(current);
  if (have.length !== want.length) return false;
  return have.every((b, i) => b === want[i]);
}

async function subscribeBrowser(publicKey: string) {
  const registration = await getServiceWorkerRegistration();
  // Дожидаемся активации SW — без этого pushManager.subscribe иногда падает.
  await navigator.serviceWorker.ready;

  let existing = await registration.pushManager.getSubscription();
  // Если на устройстве осталась подписка со старым VAPID-ключом — пересоздаём,
  // иначе push либо не доходит, либо subscribe бросает InvalidStateError.
  if (existing && !sameKey(existing, publicKey)) {
    await existing.unsubscribe();
    existing = null;
  }

  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));

  const json = subscription.toJSON();
  await api.post('/push/subscribe', {
    endpoint: json.endpoint,
    keys: json.keys,
  });
}

async function syncSubscription(subscription: PushSubscription) {
  const json = subscription.toJSON();
  await api.post('/push/subscribe', {
    endpoint: json.endpoint,
    keys: json.keys,
  });
}

function initialStatus(supported: boolean): PushStatus {
  if (!supported) return 'unsupported';
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'granted') return 'checking';
  if (Notification.permission === 'denied') return 'denied';
  return 'default';
}

export function usePushNotifications(enabled: boolean) {
  const native = useNativeShell();
  const supported = useMemo(
    () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    [],
  );
  const [status, setStatus] = useState<PushStatus>(() => initialStatus(supported));
  const [shellStatus, setShellStatus] = useState(nativePushStatus);

  useEffect(() => {
    if (!native || !enabled) return;
    nativeStatusListeners.add(setShellStatus);
    setShellStatus(nativePushStatus);
    return () => { nativeStatusListeners.delete(setShellStatus); };
  }, [native, enabled]);

  const enable = useCallback(async () => {
    if (nativeShellAvailable() && enabled) {
      await syncNativePush(true);
      return;
    }
    if (!enabled || !supported) {
      setStatus('unsupported');
      return;
    }

    try {
      const { data } = await api.get<{ enabled: boolean; publicKey: string | null }>('/push/public-key');
      if (!data.enabled || !data.publicKey) {
        setStatus('unavailable');
        return;
      }

      const permission =
        Notification.permission === 'default'
          ? await Notification.requestPermission()
          : Notification.permission;

      if (permission === 'denied') {
        setStatus('denied');
        return;
      }
      if (permission !== 'granted') {
        setStatus('default');
        return;
      }

      await subscribeBrowser(data.publicKey);
      setStatus('subscribed');
    } catch (err) {
      // Реальную причину (нет HTTPS, SW не зарегистрировался, неверный VAPID-ключ
      // и т.п.) глушить нельзя — без неё «не работает» невозможно диагностировать.
      console.error('[push] не удалось включить уведомления:', err);
      setStatus('error');
    }
  }, [enabled, supported]);

  useEffect(() => {
    if (native || !enabled || !supported) return;

    if (Notification.permission === 'denied') {
      setStatus('denied');
      return;
    }
    if (Notification.permission !== 'granted') {
      setStatus('default');
      return;
    }

    let cancelled = false;
    setStatus('checking');

    void (async () => {
      try {
        const { data } = await api.get<{ enabled: boolean; publicKey: string | null }>('/push/public-key');
        if (!data.enabled || !data.publicKey) {
          if (!cancelled) setStatus('unavailable');
          return;
        }

        const registration = await getServiceWorkerRegistration();
        await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();

        if (existing && sameKey(existing, data.publicKey)) {
          if (!cancelled) setStatus('subscribed');
          void syncSubscription(existing).catch((err) => {
            console.error('[push] не удалось синхронизировать подписку:', err);
          });
          return;
        }

        if (!cancelled) await enable();
      } catch (err) {
        console.error('[push] не удалось проверить подписку:', err);
        if (!cancelled) setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enable, enabled, native, supported]);

  return { status: native ? (enabled ? shellStatus : 'unsupported') : status, enable };
}

export function useWaiterPushNotifications(enabled: boolean) {
  return usePushNotifications(enabled);
}
