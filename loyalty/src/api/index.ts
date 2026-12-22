import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { buyInDemo, demoApi } from './demo';
import { httpApi } from './http';
import type { Period } from '@/lib/period';
import { choosePlace, usePlaceId } from '@/place';
import { google } from '@/google';
import { finishSignIn, forgetSession, sessionToken, startSession } from '@/session';
import type { CustomerName, LoyaltyCard, PurchaseDetails, Restaurant } from './types';

const baseUrl = process.env.EXPO_PUBLIC_API_URL;

/** No server address — invented data. The screens say so. */
export const isDemo = !baseUrl;

const api = baseUrl ? httpApi(baseUrl, sessionToken) : demoApi;

const CARD_KEY = 'card';

/** The card must open at the till without internet too, so the last one is kept on the phone. */
async function loadCard(): Promise<LoyaltyCard> {
  if (isDemo) return api.getCard();
  try {
    const card = await api.getCard();
    await AsyncStorage.setItem(CARD_KEY, JSON.stringify(card));
    return card;
  } catch (error) {
    const saved = await AsyncStorage.getItem(CARD_KEY);
    if (saved) return JSON.parse(saved) as LoyaltyCard;
    throw error;
  }
}

export const useCard = () => useQuery({ queryKey: ['card'], queryFn: loadCard });

export const useRestaurants = () => useQuery({ queryKey: ['restaurants'], queryFn: () => api.getRestaurants() });

/** The restaurants the guest has chosen, and the one being looked at; null — all of them together. */
export function usePlace() {
  const { data } = useRestaurants();
  const id = usePlaceId();
  const mine = data?.filter((r) => r.joined);
  // With one restaurant there is nothing to switch between.
  const place = (mine && mine.length > 1 && mine.find((r) => r.id === id)) || null;
  return { mine, place };
}

/** Until a new period arrives the last one stays: `key` says which period the data is of. */
export const useHistory = ({ from, to }: Period) => useQuery({
  queryKey: ['history', from, to],
  queryFn: async () => ({ ...(await api.getHistory(from, to)), key: `${from} ${to}` }),
  placeholderData: keepPreviousData,
});

export const usePurchase = (id: string) => useQuery({ queryKey: ['purchase', id], queryFn: () => api.getPurchase(id) });

const LAST = ['lastPurchase'];
/** How often the server is asked whether the cashier has closed the check. */
const WATCH_MS = 2500;

/** Watches the till while the card is open. null until a purchase comes that was not there when the card was opened. */
export function useNewPurchase(): PurchaseDetails | null {
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey: LAST, queryFn: () => api.getLastPurchase(), refetchInterval: WATCH_MS, staleTime: 0, gcTime: 0, retry: false,
  });
  const [known, setKnown] = useState<string | null>();
  if (known === undefined && data !== undefined) setKnown(data?.id ?? null);
  const fresh = known !== undefined && data && data.id !== known ? data : null;
  // The balance, the history and the sums of the restaurants have all changed with it.
  useEffect(() => {
    if (fresh) void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== LAST[0] });
  }, [client, fresh]);
  return fresh;
}

/** Only for the demo: there is no cashier in it. */
export function useDemoPurchase() {
  const client = useQueryClient();
  return useCallback(() => {
    buyInDemo();
    void client.invalidateQueries({ queryKey: LAST });
  }, [client]);
}

/** Choosing a restaurant shows at once and is taken back if the server refuses. */
export function useSetJoined() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, joined }: { id: string; joined: boolean }) => api.setJoined(id, joined),
    onMutate: async ({ id, joined }) => {
      await client.cancelQueries({ queryKey: ['restaurants'] });
      const before = client.getQueryData<Restaurant[]>(['restaurants']);
      client.setQueryData<Restaurant[]>(['restaurants'], (list) => list?.map((r) => (r.id === id ? { ...r, joined } : r)));
      return { before };
    },
    onError: (_error, _vars, context) => client.setQueryData(['restaurants'], context?.before),
    onSettled: () => client.invalidateQueries({ queryKey: ['restaurants'] }),
  });
}

/** The name shows everywhere at once and is taken back if the server refuses. */
export function useSetName() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (name: CustomerName) => api.setName(name),
    onMutate: async (name) => {
      await client.cancelQueries({ queryKey: ['card'] });
      const before = client.getQueryData<LoyaltyCard>(['card']);
      client.setQueryData<LoyaltyCard>(['card'], (card) => card && { ...card, ...name });
      return { before };
    },
    onError: (_error, _vars, context) => client.setQueryData(['card'], context?.before),
    onSettled: () => client.invalidateQueries({ queryKey: ['card'] }),
  });
}

/** Also forgets what the phone keeps about the customer. */
export function useDeleteAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await api.deleteAccount();
      // The account is gone already: without internet the app just stays in the list of the Google account.
      await google.revoke().catch(() => {});
      await forget();
    },
    onSuccess: () => client.clear(),
  });
}

/** Says where to go next: a guest without a name is asked for it first. null — the guest has changed their mind. */
export function useSignIn() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<'Name' | 'Tabs' | null> => {
      // A demo built without the keys of Google lets everyone in.
      const idToken = isDemo && !google.ready ? 'demo' : await google.ask();
      if (!idToken) return null;
      await startSession(await api.signIn(idToken));
      const card = await client.fetchQuery({ queryKey: ['card'], queryFn: loadCard, staleTime: 0 });
      if (!card.firstName) return 'Name';
      await finishSignIn();
      return 'Tabs';
    },
  });
}

/** The first name a guest gives; with it the sign-in is over. */
export function useNameNewcomer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (name: CustomerName) => {
      await api.setName(name);
      await finishSignIn();
    },
    onSuccess: (_data, name) => client.setQueryData<LoyaltyCard>(['card'], (card) => card && { ...card, ...name }),
  });
}

/** The account stays, the phone forgets it. */
export function useSignOut() {
  const client = useQueryClient();
  return useMutation({ mutationFn: forget, onSuccess: () => client.clear() });
}

async function forget() {
  choosePlace(null);
  await google.leave().catch(() => {});
  await AsyncStorage.removeItem(CARD_KEY);
  await forgetSession();
}

export type { CustomerName, FiscalReceipt, LoyaltyCard, Purchase, PurchaseDetails, Restaurant } from './types';
