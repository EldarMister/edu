import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, isDemo, onSessionEnd, REVIEW } from './client';
import { buyInDemo } from './demo';
import { mustAskNotifications, silencePhone, tellInDemo } from './notifications';
import type { Period } from '@/lib/period';
import type { Lang } from '@/lib/strings';
import { choosePlace, usePlaceId } from '@/place';
import { apple } from '@/apple';
import { google } from '@/google';
import { finishSignIn, forgetSession, startSession } from '@/session';
import type { CustomerName, LoyaltyCard, PurchaseDetails, Restaurant } from './types';

const CARD_KEY = 'card';

/** The card must open at the till without internet too, so the last one is kept on the phone. */
async function loadCard(): Promise<LoyaltyCard> {
  if (isDemo()) return api().getCard();
  try {
    const card = await api().getCard();
    await AsyncStorage.setItem(CARD_KEY, JSON.stringify(card));
    return card;
  } catch (error) {
    const saved = await AsyncStorage.getItem(CARD_KEY);
    if (saved) return JSON.parse(saved) as LoyaltyCard;
    throw error;
  }
}

export const useCard = () => useQuery({ queryKey: ['card'], queryFn: loadCard });

export const useRestaurants = () => useQuery({ queryKey: ['restaurants'], queryFn: () => api().getRestaurants() });

export const useMenu = (id: string) => useQuery({ queryKey: ['menu', id], queryFn: () => api().getMenu(id) });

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
  queryFn: async () => ({ ...(await api().getHistory(from, to)), key: `${from} ${to}` }),
  placeholderData: keepPreviousData,
});

const purchaseQuery = (id: string) => ({ queryKey: ['purchase', id], queryFn: () => api().getPurchase(id) });
export const usePurchase = (id: string) => useQuery(purchaseQuery(id));

/** For a purchase of which only the number is known, as from a notification. */
export function useLoadPurchase() {
  const client = useQueryClient();
  return useCallback((id: string) => client.fetchQuery(purchaseQuery(id)), [client]);
}

const LAST = ['lastPurchase'];
/** How often the server is asked whether the cashier has closed the check. */
const WATCH_MS = 2500;

/** Watches the till while the card is open. null until a purchase comes that was not there when the card was opened. */
export function useNewPurchase(): PurchaseDetails | null {
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey: LAST, queryFn: () => api().getLastPurchase(), refetchInterval: WATCH_MS, staleTime: 0, gcTime: 0, retry: false,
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
export function useDemoPurchase(lang: Lang) {
  const client = useQueryClient();
  return useCallback(() => {
    void tellInDemo(lang, buyInDemo()).catch(() => {});
    void client.invalidateQueries({ queryKey: LAST });
  }, [client, lang]);
}

/** Choosing a restaurant shows at once and is taken back if the server refuses. */
export function useSetJoined() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, joined }: { id: string; joined: boolean }) => api().setJoined(id, joined),
    onMutate: async ({ id, joined }) => {
      await client.cancelQueries({ queryKey: ['restaurants'] });
      const before = client.getQueryData<Restaurant[]>(['restaurants']);
      client.setQueryData<Restaurant[]>(['restaurants'], (list) => list?.map((r) => (r.id === id ? { ...r, joined } : r)));
      return { before };
    },
    onError: (_error, _vars, context) => client.setQueryData(['restaurants'], context?.before),
    // A restaurant may greet a new guest with bonuses: they are on the card too.
    onSettled: () => Promise.all([['restaurants'], ['card']].map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}

/** The name shows everywhere at once and is taken back if the server refuses. */
export function useSetName(lang: Lang) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (name: CustomerName) => {
      await api().setName(name);
      if (isDemo() && name.birthday) await tellInDemo(lang).catch(() => {});
    },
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
      await silencePhone();
      await api().deleteAccount();
      // The account is gone already: without internet the app just stays in the list of the Google account.
      await google.revoke().catch(() => {});
      await forget();
    },
    onSuccess: () => client.clear(),
  });
}

type ReviewPass = { login: string; password: string };

/** Says where to go next: a guest without a name is asked for it first. null — the guest has changed their mind. */
export function useSignIn() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (by: 'google' | 'apple' | ReviewPass): Promise<'Name' | 'Notify' | 'Tabs' | null> => {
      const token = await (typeof by === 'object' ? forReview(by) : by === 'apple' ? withApple() : withGoogle());
      if (!token) return null;
      await startSession(token);
      const card = await client.fetchQuery({ queryKey: ['card'], queryFn: loadCard, staleTime: 0 });
      if (!card.firstName) return 'Name';
      return enter();
    },
  });
}

/** The sign-in is over: into the app, the first time by way of the notifications. */
async function enter() {
  await finishSignIn();
  return await mustAskNotifications() ? 'Notify' as const : 'Tabs' as const;
}

async function withGoogle() {
  // A demo built without the keys of Google lets everyone in.
  const idToken = isDemo() && !google.ready ? 'demo' : await google.ask();
  return idToken && api().signInGoogle(idToken);
}

/** The server only checks the password: a reviewer has no card in it, and what they see is the demo. */
async function forReview({ login, password }: ReviewPass) {
  await api().signInReview(login, password);
  return REVIEW;
}

async function withApple() {
  const proof = await apple.ask();
  return proof && api().signInApple(proof);
}

/** The first name a guest gives; with it the sign-in is over. Says where to go next. */
export function useNameNewcomer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (name: CustomerName) => {
      await api().setName(name);
      return enter();
    },
    onSuccess: (_data, name) => client.setQueryData<LoyaltyCard>(['card'], (card) => card && { ...card, ...name }),
  });
}

/** The account stays, the phone forgets it. */
export function useSignOut() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await silencePhone();
      await forget();
    },
    onSuccess: () => client.clear(),
  });
}

/** The server knows this guest no more, so the phone forgets them too. */
export function useSessionEnd(leave: () => void) {
  const client = useQueryClient();
  useEffect(() => {
    onSessionEnd(() => void forget().then(() => { client.clear(); leave(); }));
    return () => onSessionEnd(() => {});
  }, [client, leave]);
}

async function forget() {
  choosePlace(null);
  await google.leave().catch(() => {});
  await AsyncStorage.removeItem(CARD_KEY);
  await forgetSession();
}

export { isDemo } from './client';
export { answerNotifications, mustAskNotifications, useNotifications, useNotificationSwitch } from './notifications';
export type { CustomerName, Dish, FiscalReceipt, LoyaltyCard, Menu, Promotion, Purchase, PurchaseDetails, Restaurant } from './types';
