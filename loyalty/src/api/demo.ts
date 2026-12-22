import AsyncStorage from '@react-native-async-storage/async-storage';
import { monthKey } from '../lib/format';
import type { CashbackEntry, CustomerName, LoyaltyApi, Restaurant } from './types';

/** Invented restaurants and checks: the app shows them until EXPO_PUBLIC_API_URL points to an EDU POS server. */
const JOINED_KEY = 'demo.joined';
const NAME_KEY = 'demo.name';

const PLACES: Omit<Restaurant, 'joined' | 'balance' | 'logo'>[] = [
  { id: 'chaykhana', name: 'Чайхана «Тандыр»', address: 'ул. Киевская, 95', lat: 42.8757, lng: 74.6021, cashbackPercent: 5 },
  { id: 'lagman', name: 'Лагман-хаус', address: 'пр. Чүй, 147', lat: 42.8768, lng: 74.5889, cashbackPercent: 7 },
  { id: 'piala', name: 'Кофейня «Пиала»', address: 'бул. Эркиндик, 35', lat: 42.8702, lng: 74.6052, cashbackPercent: 10 },
  { id: 'plov', name: 'Ошский плов', address: 'ул. Токтогула, 112', lat: 42.8722, lng: 74.5975, cashbackPercent: 3 },
  { id: 'burger', name: 'Бургерная «Угли»', address: 'ул. Исы Ахунбаева, 119', lat: 42.8434, lng: 74.5863, cashbackPercent: 5 },
  { id: 'pekarnya', name: 'Пекарня «Токоч»', address: 'ул. Боконбаева, 70', lat: 42.8663, lng: 74.6118, cashbackPercent: 8 },
];

/** Days ago, time, restaurant, check total; a negative total is cashback spent. */
const CHECKS: [number, string, string, number][] = [
  [0, '13:24', 'chaykhana', 1840], [0, '09:10', 'piala', 420], [2, '20:05', 'lagman', 2260], [2, '13:40', 'chaykhana', 960],
  [5, '19:32', 'lagman', 3150], [5, '19:30', 'lagman', -300], [9, '10:15', 'piala', 680], [12, '21:02', 'chaykhana', 4200],
  [16, '14:48', 'lagman', 1450], [21, '09:35', 'piala', 390], [24, '18:20', 'chaykhana', 2700], [33, '13:05', 'lagman', 1980],
  [38, '20:44', 'chaykhana', 3360], [45, '11:20', 'piala', 840],
];

const checks = CHECKS.map(([days, time, id, total], i) => {
  const place = PLACES.find((p) => p.id === id)!;
  const at = new Date();
  at.setDate(at.getDate() - days);
  const [h, m] = time.split(':').map(Number);
  at.setHours(h!, m!, 0, 0);
  const entry: CashbackEntry = {
    id: `demo-${i}`,
    restaurantName: place.name,
    restaurantLogo: null,
    amount: total < 0 ? total : Math.round((total * place.cashbackPercent) / 100),
    checkTotal: Math.abs(total),
    createdAt: at.toISOString(),
  };
  return { placeId: id, entry };
}).sort((a, b) => b.entry.createdAt.localeCompare(a.entry.createdAt));

const balanceOf = (id: string) => checks.reduce((sum, c) => (c.placeId === id ? sum + c.entry.amount : sum), 0);

async function joinedIds(): Promise<string[]> {
  const saved = await AsyncStorage.getItem(JOINED_KEY);
  return saved ? (JSON.parse(saved) as string[]) : ['chaykhana', 'lagman', 'piala'];
}

export const demoApi: LoyaltyApi = {
  async getCard() {
    const name = await AsyncStorage.getItem(NAME_KEY);
    return {
      ...(name ? (JSON.parse(name) as CustomerName) : { firstName: 'Айбек', lastName: 'Асанов' }),
      number: '7700 4182 0936 5517',
      qr: '7700418209365517',
      balance: PLACES.reduce((sum, p) => sum + balanceOf(p.id), 0),
    };
  },
  async getRestaurants() {
    const joined = await joinedIds();
    return PLACES.map((p) => ({ ...p, logo: null, joined: joined.includes(p.id), balance: balanceOf(p.id) }));
  },
  async getHistory(month) {
    const items = checks.map((c) => c.entry).filter((e) => monthKey(new Date(e.createdAt)) === month);
    const sum = (sign: number) => items.reduce((all, e) => all + Math.max(e.amount * sign, 0), 0);
    return {
      items,
      earned: sum(1),
      spent: sum(-1),
      hasEarlier: checks.some((c) => monthKey(new Date(c.entry.createdAt)) < month),
    };
  },
  async setJoined(id, joined) {
    const rest = (await joinedIds()).filter((x) => x !== id);
    await AsyncStorage.setItem(JOINED_KEY, JSON.stringify(joined ? [...rest, id] : rest));
  },
  async setName(name) {
    await AsyncStorage.setItem(NAME_KEY, JSON.stringify(name));
  },
  /** Forgets what was changed: the next start shows the invented customer from the beginning. */
  async deleteAccount() {
    await AsyncStorage.multiRemove([JOINED_KEY, NAME_KEY]);
  },
};
