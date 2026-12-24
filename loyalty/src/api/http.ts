import type { History, LoyaltyApi, LoyaltyCard, Menu, PurchaseDetails, Restaurant } from './types';

const TIMEOUT_MS = 15_000;

/** EDU POS over HTTP: `baseUrl` is the address of its backend, without `/api`. `onDenied` — the token works no more. */
export function httpApi(baseUrl: string, getToken: () => string | null, onDenied = () => {}): LoyaltyApi {
  const root = `${baseUrl.replace(/\/+$/, '')}/api/loyalty`;

  async function request(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    const token = getToken();
    try {
      const response = await fetch(root + path, {
        method: init.method ?? 'GET',
        headers: {
          Accept: 'application/json',
          ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: abort.signal,
      });
      // Not the answer to a sign-in, and not to a request of the guest before.
      if (response.status === 401 && token && token === getToken() && !path.startsWith('/auth/')) onDenied();
      if (!response.ok) throw new Error(`EDU POS: ${response.status} ${path}`);
      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  const get = async <T>(path: string) => (await (await request(path)).json()) as T;

  const signIn = async (path: string, body: unknown) =>
    ((await (await request(path, { method: 'POST', body })).json()) as { token: string }).token;

  return {
    signInGoogle: (idToken) => signIn('/auth/google', { idToken }),
    signInApple: (proof) => signIn('/auth/apple', proof),
    signInReview: async (login, password) => { await request('/auth/review', { method: 'POST', body: { login, password } }); },
    setDevice: async (device) => { await request('/device', { method: 'PUT', body: device }); },
    forgetDevice: async (token) => { await request('/device/forget', { method: 'POST', body: { token } }); },
    getCard: () => get<LoyaltyCard>('/card'),
    getRestaurants: () => get<Restaurant[]>('/restaurants'),
    getMenu: (id) => get<Menu>(`/restaurants/${encodeURIComponent(id)}/menu`),
    getHistory: (from, to) => get<History>(from && to ? `/history?from=${from}&to=${to}` : '/history'),
    getPurchase: (id) => get<PurchaseDetails>(`/history/${encodeURIComponent(id)}`),
    getLastPurchase: async () => (await get<{ purchase: PurchaseDetails | null }>('/last-purchase')).purchase,
    setJoined: async (id, joined) => {
      await request(`/restaurants/${encodeURIComponent(id)}/membership`, { method: 'PUT', body: { joined } });
    },
    setName: async ({ firstName, lastName, birthday }) => {
      await request('/profile', { method: 'PUT', body: { firstName, lastName, ...(birthday ? { birthday } : null) } });
    },
    deleteAccount: async () => { await request('/profile', { method: 'DELETE' }); },
  };
}

