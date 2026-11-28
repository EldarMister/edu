export type NativePushDevice = {
  pushToken: string;
  platform: 'android' | 'ios';
  provider: 'EXPO';
  deviceId: string;
  appVersion?: string;
};

type Failure = 'default' | 'denied' | 'unavailable' | 'error';
type NativePushReply = { device: NativePushDevice } | { error: Failure };
type NativeShellWindow = Window & {
  __EDU_POS_NATIVE__?: boolean;
  __EDU_POS_POST_TO_NATIVE__?: (message: Record<string, unknown>) => void;
};

const expoTokenPattern = /^(?:ExponentPushToken|ExpoPushToken)\[[\w-]+\]$/;
const installationPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const bindingKey = 'edu-pos-native-push-binding';
const apiUrl = (import.meta.env.VITE_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
let deviceRequests: Promise<unknown> = Promise.resolve();

export function nativeShellAvailable() {
  const shell = typeof window === 'undefined' ? undefined : window as NativeShellWindow;
  return shell?.__EDU_POS_NATIVE__ === true && typeof shell.__EDU_POS_POST_TO_NATIVE__ === 'function';
}

export function postToNativeShell(message: Record<string, unknown>) {
  if (!nativeShellAvailable()) return false;
  try { (window as NativeShellWindow).__EDU_POS_POST_TO_NATIVE__!(message); return true; }
  catch { return false; }
}

function parseDevice(value: unknown): NativePushDevice | undefined {
  if (!value || typeof value !== 'object') return;
  const { pushToken, platform, provider, deviceId, appVersion } = value as Record<string, unknown>;
  if (typeof pushToken !== 'string' || !expoTokenPattern.test(pushToken) || (platform !== 'ios' && platform !== 'android') ||
    provider !== 'EXPO' || typeof deviceId !== 'string' || !installationPattern.test(deviceId)) return;
  return { pushToken, platform, provider, deviceId, ...(typeof appVersion === 'string' && appVersion.length < 32 && { appVersion }) };
}

export function requestNativePush(prompt: boolean): Promise<NativePushReply> {
  if (!nativeShellAvailable()) return Promise.resolve({ error: 'unavailable' });
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const finish = (reply: NativePushReply) => {
      window.clearTimeout(timeout);
      window.removeEventListener('edu-pos-native-push', receive);
      resolve(reply);
    };
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<Record<string, unknown>>).detail;
      if (detail?.requestId !== requestId) return;
      const device = parseDevice(detail.device);
      const error = detail.error;
      finish(device ? { device } : error === 'denied' || error === 'default' || error === 'unavailable' ? { error } : { error: 'error' });
    };
    const timeout = window.setTimeout(() => finish({ error: 'error' }), 45_000);
    window.addEventListener('edu-pos-native-push', receive);
    if (!postToNativeShell({ type: 'EDU_PUSH_REQUEST', requestId, prompt })) finish({ error: 'unavailable' });
  });
}

export function nativePushDeviceRequest(method: 'POST' | 'DELETE', body: { pushToken: string },
  accessToken: string, workspace: string) {
  const response = deviceRequests.then(async () => {
    const cancellation = new AbortController();
    const timeout = window.setTimeout(() => cancellation.abort(), 15_000);
    try {
      return await fetch(`${apiUrl}/api/push/devices`, {
        method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}`, 'X-EDU-Workspace': workspace },
        body: JSON.stringify(body), keepalive: method === 'DELETE', signal: cancellation.signal,
      });
    } finally { window.clearTimeout(timeout); }
  });
  deviceRequests = response.catch(() => undefined);
  return response;
}

export function rememberNativePush(userId: string, pushToken: string) {
  try { localStorage.setItem(bindingKey, JSON.stringify({ userId, pushToken })); }
  catch { /* Browser storage can be disabled. */ }
}

export function unlinkNativePush(userId: string, accessToken: string, workspace: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(bindingKey) ?? 'null') as { userId?: string; pushToken?: string } | null;
    if (saved?.userId !== userId || !saved.pushToken || !expoTokenPattern.test(saved.pushToken)) return;
    const { pushToken } = saved;
    void nativePushDeviceRequest('DELETE', { pushToken }, accessToken, workspace).then((response) => {
      if (response.ok && JSON.stringify(saved) === localStorage.getItem(bindingKey)) localStorage.removeItem(bindingKey);
    }).catch(() => undefined);
  } catch { /* Browser storage can be disabled. */ }
}
