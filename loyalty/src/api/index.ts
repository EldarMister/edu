import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { demoApi } from './demo';
import { httpApi } from './http';
import type { CustomerName, LoyaltyCard, Restaurant } from './types';

const baseUrl = process.env.EXPO_PUBLIC_API_URL;

/** No server address — invented data. The screens say so. */
export const isDemo = !baseUrl;

// Customers cannot sign in yet, so there is no token to send. Sign-in will fill this in.
const api = baseUrl ? httpApi(baseUrl, () => null) : demoApi;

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

/** One calendar month; `month` is a key from `monthKey`. */
export const useHistory = (month: string) => useQuery({ queryKey: ['history', month], queryFn: () => api.getHistory(month) });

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
      await AsyncStorage.removeItem(CARD_KEY);
    },
    onSuccess: () => client.clear(),
  });
}

export type { CashbackEntry, LoyaltyCard, Restaurant } from './types';
