import type { History, LoyaltyApi, LoyaltyCard, PurchaseDetails, Restaurant } from './types';

const TIMEOUT_MS = 15_000;

/** EDU POS over HTTP: `baseUrl` is the address of its backend, without `/api`. */
export function httpApi(baseUrl: string, getToken: () => string | null): LoyaltyApi {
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
      if (!response.ok) throw new Error(`EDU POS: ${response.status} ${path}`);
      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  const get = async <T>(path: string) => (await (await request(path)).json()) as T;

  return {
    signIn: async (idToken) => {
      const response = await request('/auth/google', { method: 'POST', body: { idToken } });
      return ((await response.json()) as { token: string }).token;
    },
    getCard: () => get<LoyaltyCard>('/card'),
    getRestaurants: () => get<Restaurant[]>('/restaurants'),
    getHistory: (from, to) => get<History>(from && to ? `/history?from=${from}&to=${to}` : '/history'),
    getPurchase: (id) => get<PurchaseDetails>(`/history/${encodeURIComponent(id)}`),
    getLastPurchase: async () => (await get<{ purchase: PurchaseDetails | null }>('/last-purchase')).purchase,
    setJoined: async (id, joined) => {
      await request(`/restaurants/${encodeURIComponent(id)}/membership`, { method: 'PUT', body: { joined } });
    },
    setName: async ({ firstName, lastName }) => { await request('/profile', { method: 'PUT', body: { firstName, lastName } }); },
    deleteAccount: async () => { await request('/profile', { method: 'DELETE' }); },
  };
}

