import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { Workspace } from './workspaces';
import { useAuth } from '@/store/auth';
import { useTerminalLock } from '@/store/terminalLock';
import { API_BASE, API_URL } from '@/config/env';

export const api = axios.create({
  baseURL: API_BASE,
  headers: { 'Content-Type': 'application/json' },
  timeout: 20_000,
});
type SessionRequest = InternalAxiosRequestConfig & { _retry?: boolean; _sessionUserId?: string; _sessionWorkspace?: Workspace | null };

// Подставляем access token в каждый запрос.
api.interceptors.request.use((config) => {
  const { user, accessToken: token, workspace } = useAuth.getState();
  const request = config as SessionRequest;
  request._sessionUserId = user?.id;
  request._sessionWorkspace = workspace;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
    if (workspace && !config.headers.has('X-EDU-Workspace')) config.headers.set('X-EDU-Workspace', workspace);
    // A device that picked a till takes payments and keeps the cash shift of that till.
    const register = useTerminalLock.getState().register;
    if (register) config.headers.set('X-EDU-Register', register.id);
  }
  return config;
});

// При 401 — один раз пробуем обновить токены через refresh.
let refreshing: Promise<string | null> | null = null;

async function refreshTokens(): Promise<string | null> {
  const { refreshToken, setTokens, logout } = useAuth.getState();
  const userId = useAuth.getState().user?.id;
  if (!refreshToken) {
    logout();
    return null;
  }
  try {
    const res = await axios.post(`${API_URL}/api/auth/refresh`, { refreshToken }, { timeout: 20_000 });
    if (useAuth.getState().refreshToken !== refreshToken || useAuth.getState().user?.id !== userId) return null;
    setTokens(res.data.accessToken, res.data.refreshToken);
    return res.data.accessToken as string;
  } catch (error) {
    // A temporary connection failure is not an expired session. Keep its tokens
    // and push binding so the next online request can retry the refresh.
    const rejected = axios.isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0);
    if (rejected && useAuth.getState().refreshToken === refreshToken && useAuth.getState().user?.id === userId) logout();
    return null;
  }
}

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const original = error.config as SessionRequest;
    if (error.response?.status === 401 && original && !original._retry) {
      // Sent without a session (sign-in, the PIN screen): the 401 is the answer, there is nothing
      // to refresh and no session to end (PWA api.ts does the same).
      if (!original.headers.Authorization) return Promise.reject(error);
      const current = useAuth.getState();
      if (original._sessionUserId !== current.user?.id || original._sessionWorkspace !== current.workspace) return Promise.reject(error);
      original._retry = true;
      // A concurrent request may already have completed refresh for this session.
      if (current.accessToken && original.headers.Authorization !== `Bearer ${current.accessToken}`) {
        original.headers.Authorization = `Bearer ${current.accessToken}`;
        return api(original);
      }
      refreshing = refreshing ?? refreshTokens();
      const newToken = await refreshing;
      refreshing = null;
      if (newToken && original._sessionWorkspace === useAuth.getState().workspace) {
        original.headers.Authorization = `Bearer ${newToken}`;
        return api(original);
      }
    }
    return Promise.reject(error);
  },
);

/**
 * Политика повторов мутаций: повторяем только сетевые сбои, но не 4xx/5xx.
 * До 2 попыток — помогает на нестабильной мобильной сети.
 */
export function networkRetry(failureCount: number, err: unknown): boolean {
  if (failureCount >= 2) return false;
  if (axios.isAxiosError(err)) {
    return !err.response && (err.code === 'ERR_NETWORK' || err.code === 'ECONNABORTED');
  }
  return false;
}

/** A failure the person can act on, told in their words (for example, no access to the device's location). */
export class UserFacingError extends Error {}

/** Человекочитаемое сообщение об ошибке из ответа API. */
export function apiError(err: unknown): string {
  if (err instanceof UserFacingError) return err.message;
  if (axios.isAxiosError(err)) {
    const msg = (err.response?.data as { message?: string | string[] })?.message;
    if (Array.isArray(msg)) return msg[0];
    if (typeof msg === 'string') return msg;
    if (err.code === 'ERR_NETWORK' || err.code === 'ECONNABORTED') {
      return 'Нет соединения с сервером';
    }
  }
  return 'Произошла ошибка. Попробуйте ещё раз.';
}
