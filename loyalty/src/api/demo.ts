import AsyncStorage from '@react-native-async-storage/async-storage';
import { dayKey } from '../lib/period';
import { MAANAI_LOGO } from './demo-logos';
import type { CustomerName, LoyaltyApi, Purchase, PurchaseDetails, Restaurant } from './types';

/**
 * Invented restaurants and checks: the app shows them until EXPO_PUBLIC_API_URL points to an EDU POS server. Маанай Mood is
 * a real place, but its dishes, prices, per cent and point on the map are invented too.
 */
const JOINED_KEY = 'demo.chosen';
const NAME_KEY = 'demo.name';

const PLACES: (Omit<Restaurant, 'joined' | 'balance' | 'logo' | 'discountPercent'> & { logo?: string })[] = [
  {
    id: 'maanai', name: 'Маанай Mood', logo: MAANAI_LOGO, address: 'Адрес уточняется', lat: 42.8794, lng: 74.6128, cashbackPercent: 5,
  },
  { id: 'chaykhana', name: 'Чайхана «Тандыр»', address: 'ул. Киевская, 95', lat: 42.8757, lng: 74.6021, cashbackPercent: 5 },
  { id: 'lagman', name: 'Лагман-хаус', address: 'пр. Чүй, 147', lat: 42.8768, lng: 74.5889, cashbackPercent: 7 },
  { id: 'piala', name: 'Кофейня «Пиала»', address: 'бул. Эркиндик, 35', lat: 42.8702, lng: 74.6052, cashbackPercent: 10 },
  { id: 'plov', name: 'Ошский плов', address: 'ул. Токтогула, 112', lat: 42.8722, lng: 74.5975, cashbackPercent: 3 },
  { id: 'burger', name: 'Бургерная «Угли»', address: 'ул. Исы Ахунбаева, 119', lat: 42.8434, lng: 74.5863, cashbackPercent: 5 },
  { id: 'pekarnya', name: 'Пекарня «Токоч»', address: 'ул. Боконбаева, 70', lat: 42.8663, lng: 74.6118, cashbackPercent: 8 },
];

const MENU: Record<string, Record<string, [name: string, price: number]>> = {
  maanai: {
    steak: ['Стейк из говядины', 690], pasta: ['Паста с курицей', 420], caesar: ['Салат «Цезарь»', 380], fries: ['Картофель фри', 180],
    latte: ['Латте', 190], raf: ['Раф ванильный', 230], lemonade: ['Лимонад домашний', 220], cheesecake: ['Чизкейк', 260],
  },
  chaykhana: {
    plov: ['Плов праздничный', 320], shashlyk: ['Шашлык из баранины', 280], manty: ['Манты', 260], achik: ['Салат «Ачик-чучук»', 140],
    tea: ['Чай зелёный, чайник', 100], bread: ['Лепёшка тандырная', 40],
  },
  lagman: {
    guiru: ['Гюро-лагман', 330], boso: ['Босо-лагман', 350], ganfan: ['Ганфан', 340], dumplings: ['Пельмени домашние', 290],
    ashlyan: ['Ашлян-фу', 180], tea: ['Чай чёрный, чайник', 80],
  },
  piala: {
    cappuccino: ['Капучино', 180], flat: ['Флэт уайт', 210], cheesecake: ['Чизкейк', 240], croissant: ['Круассан', 160], syrup: ['Сироп', 40],
  },
};

type Extra = PurchaseDetails['extras'][number];
type Check = [days: number, time: string, place: string, dishes: string, more?: { spent?: number; extras?: Extra[]; paidBy?: PurchaseDetails['paidBy'] }];

const CHECKS: Check[] = [
  [1, '19:46', 'maanai', 'steak 2, caesar, fries, lemonade 2'], [4, '11:05', 'maanai', 'latte 2, cheesecake', { paidBy: 'qr' }],
  [10, '20:12', 'maanai', 'pasta 2, caesar, raf 2', { spent: 50 }], [27, '18:55', 'maanai', 'steak 3, fries 2, lemonade 3, cheesecake 2'],
  [52, '12:30', 'maanai', 'pasta, latte', { paidBy: 'cash' }],
  [0, '13:24', 'chaykhana', 'plov 2, manty 3, shashlyk, achik'], [0, '09:10', 'piala', 'cappuccino, cheesecake', { paidBy: 'qr' }],
  [2, '20:05', 'lagman', 'guiru 3, boso, ganfan, dumplings 2'], [2, '13:40', 'chaykhana', 'shashlyk 2, manty, achik', { paidBy: 'cash' }],
  [5, '19:32', 'lagman', 'boso 3, guiru 2, ganfan 2, dumplings 2, ashlyan', { spent: 300 }],
  [9, '10:15', 'piala', 'cheesecake 2, croissant, syrup'],
  [12, '21:02', 'chaykhana', 'plov 4, shashlyk 4, manty 3, achik 3, tea 4', {
    extras: [{ kind: 'service', amount: 400 }, { kind: 'discount', amount: -200 }], paidBy: 'mixed',
  }],
  [16, '14:48', 'lagman', 'boso, ganfan, dumplings 2, ashlyan'], [21, '09:35', 'piala', 'cappuccino, flat'],
  [24, '18:20', 'chaykhana', 'plov 3, shashlyk 3, manty 2, achik 2, tea'], [33, '13:05', 'lagman', 'guiru 2, ganfan 2, boso, dumplings'],
  [38, '20:44', 'chaykhana', 'shashlyk 4, manty 4, plov 3, achik, tea'], [45, '11:20', 'piala', 'flat 2, cappuccino, cheesecake'],
  [68, '19:15', 'chaykhana', 'shashlyk 3, manty 3, plov 2, achik', { spent: 200 }],
  [75, '13:50', 'lagman', 'dumplings 2, ganfan, tea', { spent: 210 }], [90, '08:55', 'piala', 'cappuccino, syrup 3', { spent: 80 }],
  [110, '20:30', 'chaykhana', 'plov 2, shashlyk 2, manty, achik'], [140, '14:10', 'lagman', 'boso 2, ganfan 2, guiru, dumplings'],
  [200, '10:05', 'piala', 'croissant 2, cappuccino'], [340, '18:40', 'chaykhana', 'shashlyk 2, achik, tea', { spent: 100 }],
  [372, '19:20', 'chaykhana', 'plov 2, manty 2, bread'],
];

function momentOf(days: number, time: string): Date {
  const at = new Date();
  at.setDate(at.getDate() - days);
  const [h, m] = time.split(':').map(Number);
  at.setHours(h!, m!, 0, 0);
  if (at > new Date()) at.setDate(at.getDate() - 1);
  return at;
}

function makeCheck([days, time, id, dishes, more = {}]: Check, i: number, at = momentOf(days, time)) {
  const { spent = 0, extras = [], paidBy = 'card' } = more;
  const place = PLACES.find((p) => p.id === id)!;
  const items = dishes.split(', ').map((dish) => {
    const [key, quantity = '1'] = dish.split(' ');
    const [name, price] = MENU[id]![key!]!;
    return { name, price, quantity: Number(quantity) };
  });
  const total = [...items.map((item) => item.price * item.quantity), ...extras.map((extra) => extra.amount)].reduce((a, b) => a + b);
  const purchase: Purchase = {
    id: `demo-${i}`,
    restaurantId: place.id,
    restaurantName: place.name,
    restaurantLogo: place.logo ?? null,
    createdAt: at.toISOString(),
    total,
    earned: Math.round((total * place.cashbackPercent) / 100),
    spent,
  };
  const details: PurchaseDetails = {
    ...purchase,
    restaurantAddress: place.address,
    orderNumber: String(((i * 37) % 90) + 4),
    items,
    extras,
    paidBy,
    // The coffee shop has no till connected, so both looks of the screen can be seen. Nothing here can pass for a real receipt.
    receipt: id === 'piala' ? null : {
      number: `DEMO-${String(i + 1).padStart(4, '0')}`, sign: '0000000000', inn: '00000000000000', qr: `ordo + demo ${i + 1}`, issuedAt: at.toISOString(),
    },
  };
  return { placeId: id, day: dayKey(at), purchase, details };
}

const checks = CHECKS.map((check, i) => makeCheck(check, i)).sort((a, b) => b.purchase.createdAt.localeCompare(a.purchase.createdAt));

/** What the button «Пробная покупка» buys, in turn. Forgotten when the app is closed. */
const TRIALS: Check[] = [
  [0, '', 'maanai', 'steak, caesar, fries, latte 2'],
  [0, '', 'maanai', 'pasta 2, raf, lemonade, cheesecake', { spent: 100, paidBy: 'qr' }],
  [0, '', 'maanai', 'latte 2, cheesecake 2', { paidBy: 'cash' }],
];

/** Stands in for the cashier: the card has been read and the check is closed. */
export function buyInDemo() {
  const check = makeCheck(TRIALS[(checks.length - CHECKS.length) % TRIALS.length]!, checks.length, new Date());
  checks.unshift(check);
  return check.details;
}

const balanceOf = (id: string) => checks.reduce((sum, c) => (c.placeId === id ? sum + c.purchase.earned - c.purchase.spent : sum), 0);

async function joinedIds(): Promise<string[]> {
  const saved = await AsyncStorage.getItem(JOINED_KEY);
  return saved ? (JSON.parse(saved) as string[]) : ['maanai', 'chaykhana', 'lagman', 'piala'];
}

export const demoApi: LoyaltyApi = {
  /** Nobody checks the guest here, and nobody sends notifications: see demo-news.ts. */
  signInGoogle: () => Promise.resolve('demo'),
  signInApple: () => Promise.resolve('demo'),
  setDevice: () => Promise.resolve(),
  forgetDevice: () => Promise.resolve(),
  async getCard() {
    const name = await AsyncStorage.getItem(NAME_KEY);
    return {
      ...(name ? (JSON.parse(name) as CustomerName) : { firstName: '', lastName: '' }),
      number: '4182 0937',
      qr: '41820937',
      balance: PLACES.reduce((sum, p) => sum + balanceOf(p.id), 0),
    };
  },
  async getRestaurants() {
    const joined = await joinedIds();
    return PLACES.map((p) => ({ ...p, logo: p.logo ?? null, discountPercent: 0, joined: joined.includes(p.id), balance: balanceOf(p.id) }));
  },
  async getHistory(from, to) {
    return {
      items: checks.filter((c) => (!from || c.day >= from) && (!to || c.day <= to)).map((c) => c.purchase),
      hasEarlier: from !== null && checks.some((c) => c.day < from),
    };
  },
  async getPurchase(id) {
    const check = checks.find((c) => c.purchase.id === id);
    if (!check) throw new Error(`No purchase ${id}`);
    return check.details;
  },
  async getLastPurchase() {
    return checks[0]!.details;
  },
  async setJoined(id, joined) {
    const rest = (await joinedIds()).filter((x) => x !== id);
    await AsyncStorage.setItem(JOINED_KEY, JSON.stringify(joined ? [...rest, id] : rest));
  },
  async setName(name) {
    const saved = await AsyncStorage.getItem(NAME_KEY);
    await AsyncStorage.setItem(NAME_KEY, JSON.stringify({ ...(saved ? (JSON.parse(saved) as CustomerName) : null), ...name }));
  },
  /** Forgets what was changed: the next sign-in starts from the beginning. */
  async deleteAccount() {
    await AsyncStorage.multiRemove([JOINED_KEY, NAME_KEY]);
  },
};
