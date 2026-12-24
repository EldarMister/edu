// Port of PWA features/admin/pages/apps/atlas-api.ts: the «Atlas» cabinet (food delivery) of the «Приложения» section.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { api } from '@/lib/api';

/** Статусы заказа в Atlas. */
export type AtlasOrderStatus = 'PLACED' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'DELIVERING' | 'COMPLETED' | 'CANCELLED';
export type AtlasPeriod = 'day' | 'week' | 'month' | 'all';
export type AtlasView = 'orders' | 'menu' | 'analytics' | 'settings';

export const ATLAS_NAV: { key: AtlasView; label: string; title: string }[] = [
  { key: 'orders', label: 'Заказы', title: 'Atlas — заказы' },
  { key: 'menu', label: 'Меню', title: 'Atlas — меню' },
  { key: 'analytics', label: 'Аналитика', title: 'Atlas — аналитика' },
  { key: 'settings', label: 'Настройки', title: 'Atlas — настройки' },
];

/** Вкладки кабинета, доступные сотруднику: заказы — по праву «Заказы», остальное — по праву «Меню». */
export function atlasTabs(canMenu: boolean, canOrders: boolean) {
  return ATLAS_NAV.filter(({ key }) => (key === 'orders' ? canOrders : canMenu));
}

export interface AtlasMenuStats {
  categories: number;
  dishes: number;
  variants: number;
  modifiers: number;
  photos: number;
  discounts: number;
  unavailable: number;
  warnings?: string[];
}

export interface AtlasStatus {
  connected: boolean;
  /** Заказы, которые ждут решения менеджера. */
  newOrders: number;
  restaurant?: { id: string; name: string };
  keyPrefix?: string;
  autoAccept?: boolean;
  defaultPrepMinutes?: number;
  menu?: { syncedAt: string | null; error: string | null; stats: AtlasMenuStats | null };
  orders?: { syncedAt: string | null; error: string | null };
  connectedAt?: string;
}

export type AtlasHoursDay = { day: number; closed: true } | { day: number; closed: false; open: string; close: string };

/** Живые данные кафе из Atlas. */
export interface AtlasRestaurant {
  id: string;
  name: string;
  address: string;
  phone: string | null;
  isOpen: boolean;
  /** Кафе показано клиентам в приложении Atlas — включает оператор Atlas. */
  published: boolean;
  courierDispatch: 'MANUAL' | 'ON_READY' | 'BEFORE_READY';
  prepMinutes: number;
  paymentQr: boolean;
  /** Способы оплаты, которые кафе включило в кабинете Atlas. Прежние серверы Atlas поля не присылают. */
  payments?: { cash: boolean; qr: boolean };
  /**
   * Время работы кафе в Atlas (время Бишкека, дни 1–7 с понедельника). Вне его заказы не приходят,
   * даже когда приём включён. days = null — расписания нет. Прежние серверы Atlas поля не присылают.
   */
  hours?: {
    days: AtlasHoursDay[] | null;
    openNow: boolean;
    opensAt: string | null;
  };
}

export interface AtlasOrderItem {
  name: string;
  portion: string;
  quantity: number;
  lineTotal: number;
  options: string[];
  mapped: boolean;
}

export interface AtlasOrder {
  id: string;
  number: string;
  status: AtlasOrderStatus;
  fulfillment: 'DELIVERY' | 'PICKUP';
  paymentMethod: 'CASH' | 'CARD' | 'ONLINE';
  /** Клиент нажал «Я оплатил», кафе ещё не подтвердило перевод. */
  paymentClaimed: boolean;
  paymentConfirmed: boolean;
  subtotal: number;
  deliveryFee: number;
  total: number;
  customerName: string | null;
  customerPhone: string | null;
  address: string | null;
  comment: string | null;
  items: AtlasOrderItem[];
  courier: { name: string | null; phone: string | null; status: string | null } | null;
  deliveryMethod: string | null;
  estimatedReadyAt: string | null;
  /** Заказ EDU POS на кухне. */
  kitchen: { orderNumber: string; status: string } | null;
  kitchenError: string | null;
  acceptedByName: string | null;
  placedAt: string;
  acceptedAt: string | null;
  readyAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}

interface Share { orders: number; revenue: number }
export interface AtlasAnalytics {
  period: AtlasPeriod;
  totals: { orders: number; completed: number; cancelled: number; inProgress: number; revenue: number; averageCheck: number; deliveryFees: number };
  timing: { acceptMinutes: number | null; cookMinutes: number | null; totalMinutes: number | null };
  fulfillment: { delivery: Share; pickup: Share };
  payment: { cash: Share; qr: Share };
  byDay: { date: string; orders: number; completed: number; revenue: number }[];
  byHour: { hour: number; orders: number }[];
  topDishes: { name: string; quantity: number; revenue: number }[];
  cancelReasons: { reason: string; count: number }[];
}

const BASE = '/admin/atlas';
export const atlasKey = ['admin', 'atlas'] as const;
const statusKey = [...atlasKey, 'status'] as const;
const restaurantKey = [...atlasKey, 'restaurant'] as const;

/** Состояние связи. Опрашивается и без открытого кабинета: по нему в меню виден счётчик новых заказов. */
export function useAtlasStatus(enabled = true) {
  return useQuery({
    queryKey: statusKey,
    enabled,
    refetchInterval: (query) => (query.state.data?.connected ? 30_000 : false),
    queryFn: async () => (await api.get<AtlasStatus>(`${BASE}/status`)).data,
  });
}

export function useAtlasRestaurant(enabled = true) {
  return useQuery({
    queryKey: restaurantKey,
    enabled,
    retry: false,
    // Открыто ли кафе по времени работы, меняется само — без действий в кассе.
    refetchInterval: 60_000,
    queryFn: async () => (await api.get<AtlasRestaurant>(`${BASE}/restaurant`)).data,
  });
}

/** Лента заказов. Сервер сам сообщает об изменениях, опрос — запасной путь. */
export function useAtlasOrders(period: AtlasPeriod, enabled = true) {
  return useQuery({
    queryKey: [...atlasKey, 'orders', period],
    enabled,
    refetchInterval: 15_000,
    queryFn: async () => (await api.get<{ orders: AtlasOrder[] }>(`${BASE}/orders`, { params: { period } })).data.orders,
  });
}

export function useAtlasAnalytics(period: AtlasPeriod) {
  return useQuery({
    queryKey: [...atlasKey, 'analytics', period],
    queryFn: async () => (await api.get<AtlasAnalytics>(`${BASE}/analytics`, { params: { period } })).data,
  });
}

/** Подключение, настройки и трансляция меню. */
export function useAtlasMutations() {
  const qc = useQueryClient();
  const onStatus = (data: AtlasStatus) => {
    qc.setQueryData(statusKey, data);
    void qc.invalidateQueries({ queryKey: atlasKey });
  };
  return {
    connect: useMutation({
      mutationFn: async (key: string) => (await api.post<AtlasStatus>(`${BASE}/connect`, { key })).data,
      onSuccess: onStatus,
    }),
    disconnect: useMutation({
      mutationFn: async () => (await api.post<AtlasStatus>(`${BASE}/disconnect`)).data,
      onSuccess: onStatus,
    }),
    settings: useMutation({
      mutationFn: async (patch: { autoAccept?: boolean; defaultPrepMinutes?: number }) => (await api.patch<AtlasStatus>(`${BASE}/settings`, patch)).data,
      onSuccess: onStatus,
    }),
    syncMenu: useMutation({
      mutationFn: async () => (await api.post<AtlasStatus>(`${BASE}/menu/sync`)).data,
      onSuccess: onStatus,
      // Ошибка трансляции записана на сервере — её покажет состояние связи.
      onError: () => void qc.invalidateQueries({ queryKey: statusKey }),
    }),
    setOpen: useMutation({
      mutationFn: async (isOpen: boolean) => (await api.patch<AtlasRestaurant>(`${BASE}/restaurant`, { isOpen })).data,
      onSuccess: (data) => qc.setQueryData(restaurantKey, data),
    }),
    /** Данные кафе в Atlas заменить на общие настройки. */
    takeProfile: useMutation({
      mutationFn: async () => (await api.post<AtlasRestaurant>(`${BASE}/restaurant/profile`)).data,
      onSuccess: (data) => qc.setQueryData(restaurantKey, data),
    }),
  };
}

export type AtlasOrderAction =
  | { action: 'accept'; prepMinutes?: number; paymentReceived?: boolean }
  | { action: 'cancel'; reason: string }
  | { action: 'ready' | 'complete' | 'courier' };

/** Действие менеджера с заказом доставки. */
export function useAtlasOrderAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: AtlasOrderAction & { id: string }) => {
      const { action, ...payload } = body;
      return (await api.post<AtlasOrder>(`${BASE}/orders/${id}/${action}`, payload)).data;
    },
    // И после ошибки: заказ мог быть принят в Atlas, но не дойти до кухни.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: [...atlasKey, 'orders'] });
      void qc.invalidateQueries({ queryKey: statusKey });
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
    },
  });
}

/**
 * Меню в формате импорта Atlas — то же, что уходит в Atlas при трансляции.
 * PWA скачивает файл; в телефоне тот же файл открывается в окне «Поделиться» — сохранить или отправить.
 */
export async function downloadAtlasMenu(dialogTitle = 'Скачать меню файлом') {
  const { data } = await api.get(`${BASE}/menu/export`);
  const directory = FileSystem.cacheDirectory;
  if (!directory) throw new Error('Не удалось создать файл');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Экспорт файлов недоступен на этом устройстве');
  const path = `${directory}${atlasMenuFileName()}`;
  await FileSystem.writeAsStringAsync(path, JSON.stringify(data, null, 2), { encoding: FileSystem.EncodingType.UTF8 });
  await Sharing.shareAsync(path, { mimeType: 'application/json', UTI: 'public.json', dialogTitle });
}

/** Имя файла меню, как у PWA: edu-pos-menu-2026-12-21.json. */
export function atlasMenuFileName(now = new Date()) {
  return `edu-pos-menu-${now.toISOString().slice(0, 10)}.json`;
}

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

/** Когда закрытое по времени работы кафе откроется: «сегодня в 09:00», «завтра в 09:00», «в Пн в 09:00». */
export function atlasOpensLabel(opensAt: string, t: (text: string) => string, now = new Date()) {
  // Время работы задано по Бишкеку (UTC+6) — так же его видит клиент Atlas.
  const local = (date: Date) => new Date(date.getTime() + 6 * 3_600_000);
  const at = local(new Date(opensAt));
  const days = Math.round((Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate())
    - Date.UTC(local(now).getUTCFullYear(), local(now).getUTCMonth(), local(now).getUTCDate())) / 86_400_000);
  const time = `${String(at.getUTCHours()).padStart(2, '0')}:${String(at.getUTCMinutes()).padStart(2, '0')}`;
  // «в Пн» — одной строкой: в киргизском переводе предлог перед днём недели не нужен, а перед временем это «саат».
  const day = days <= 0 ? t('сегодня') : days === 1 ? t('завтра') : t(`в ${WEEKDAYS[(at.getUTCDay() + 6) % 7]}`);
  return `${day} ${t('в')} ${time}`;
}

/** Время работы строками: соседние дни с одинаковыми часами — одной строкой, «Пн–Пт 09:00–22:00». */
export function atlasHoursLines(days: AtlasHoursDay[], t: (text: string) => string) {
  const text = (day: number) => {
    const entry = days.find((item) => item.day === day);
    return !entry || entry.closed ? t('выходной') : `${entry.open}–${entry.close}`;
  };
  const lines: { from: number; to: number; text: string }[] = [];
  for (let day = 1; day <= 7; day += 1) {
    const last = lines[lines.length - 1];
    if (last && last.text === text(day)) last.to = day; else lines.push({ from: day, to: day, text: text(day) });
  }
  return lines.map((line) => `${t(WEEKDAYS[line.from - 1])}${line.to > line.from ? `–${t(WEEKDAYS[line.to - 1])}` : ''} ${line.text}`);
}

/** Что кафе принимает в Atlas. Прежний сервер Atlas способов не присылает: наличные и QR, если он загружен. */
export function atlasPaymentsLabel(restaurant: Pick<AtlasRestaurant, 'payments' | 'paymentQr'>) {
  const { cash, qr } = restaurant.payments ?? { cash: true, qr: restaurant.paymentQr };
  if (cash && qr) return 'Наличные и перевод по QR';
  if (qr) return 'Только перевод по QR';
  return restaurant.paymentQr ? 'Только наличные, перевод по QR выключен' : 'Только наличные, QR-код не загружен';
}

/** Как клиент платит за заказ — строкой для карточки заказа. */
export function atlasPaymentText(order: Pick<AtlasOrder, 'paymentMethod' | 'fulfillment' | 'paymentConfirmed' | 'paymentClaimed'>) {
  if (order.paymentMethod !== 'ONLINE') return order.fulfillment === 'DELIVERY' ? 'Оплата курьеру при получении' : 'Оплата при получении';
  if (order.paymentConfirmed) return 'Перевод по QR — оплата подтверждена';
  return order.paymentClaimed ? 'Перевод по QR — клиент отметил оплату' : 'Перевод по QR — клиент ещё не оплатил';
}

/** «5 мин назад», «1 ч 20 мин назад». */
export function atlasAgo(iso: string, now: number, t: (text: string) => string) {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return t('только что');
  if (minutes < 60) return `${minutes} ${t('мин назад')}`;
  return `${Math.floor(minutes / 60)} ${t('ч')} ${minutes % 60} ${t('мин назад')}`;
}

/** Верх шкалы столбиков: круглое число не меньше наибольшего значения. */
export function atlasNiceMax(value: number) {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 5, 10].find((candidate) => candidate * power >= value) ?? 10;
  return step * power;
}

/** Среднее время в минутах; меньше минуты — так и пишем, а не «0 мин». */
export function atlasMinutes(value: number | null, unit: string) {
  return value === null ? '—' : value < 1 ? `< 1 ${unit}` : `${value.toLocaleString('ru-RU')} ${unit}`;
}

export function atlasPercent(part: number, whole: number) {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—';
}
