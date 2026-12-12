import axios from 'axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_URL } from '@/lib/api';
import { roundOrderAmount } from '@/lib/format';
import { getGuestKey } from './guest';

/** Публичный клиент QR-меню — без JWT и без auth-перехватчиков. */
export const publicApi = axios.create({
  baseURL: `${API_URL}/api/public`,
  headers: { 'Content-Type': 'application/json' },
});

// ---------- Типы ----------

export interface QrDishVariant {
  id: string;
  name: string;
  price: string;
  sortOrder: number;
}

export interface QrDish {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: string;
  imageUrl: string | null;
  isAvailable: boolean;
  isSet: boolean;
  discountType?: 'none' | 'percent' | 'fixed';
  discountValue?: string | number;
  variants: QrDishVariant[];
}

/** Цена единицы с учётом скидки блюда — так же считает сервер при создании заказа. */
export function dishUnitPrice(dish: Pick<QrDish, 'discountType' | 'discountValue'>, price: string | number) {
  const unit = Number(price);
  const value = Number(dish.discountValue ?? 0);
  const discount = dish.discountType === 'percent' ? (unit * value) / 100 : dish.discountType === 'fixed' ? value : 0;
  const final = Math.max(0, unit - Math.max(0, Math.min(discount, unit)));
  return { unit, final: round2(final), percent: unit > 0 && final < unit ? Math.round((1 - final / unit) * 100) : 0 };
}

/** Минимальная цена блюда (по вариантам) — для карточки «от 120 с». */
export function dishFromPrice(dish: QrDish) {
  const base = dish.variants.length > 0 ? Math.min(...dish.variants.map((variant) => Number(variant.price))) : Number(dish.price);
  return dishUnitPrice(dish, base);
}

export type QrSocialKey = 'instagram' | 'facebook' | 'tiktok' | 'telegram' | 'twitter' | 'youtube';

/** Оформление гостевой страницы из кабинета «QR-меню». */
export interface QrDesign {
  name: string;
  logoUrl: string | null;
  accentColor: string;
  language: string;
  slides: { id: string; imageUrl: string }[];
}

/** Контакты, Wi-Fi и соцсети заведения; пустые поля не приходят. */
export interface QrInfo {
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  postalCode?: string | null;
  country?: string | null;
  wifiName?: string | null;
  wifiPassword?: string | null;
  socials?: Partial<Record<QrSocialKey, string | null>>;
}

export interface QrCategory {
  id: string;
  name: string;
  pathLabel?: string;
  imageUrl?: string | null;
  ancestorIds?: string[];
  sortOrder: number;
}

export interface QrMenu {
  cafe: { name: string; address: string; phone: string };
  /** Стол из QR-кода. У онлайн-меню (ссылка для соцсетей) стола нет — null: только просмотр. */
  table: { id: string; number: number; hall: string | null } | null;
  /** Нужна ли отправка координат гостя (включена владельцем гео-проверка). */
  geo: { required: boolean; radius: number };
  categories: QrCategory[];
  dishes: QrDish[];
  design?: QrDesign;
  info?: QrInfo;
  /** Можно ли оставить отзыв: только в меню стола. */
  reviewsEnabled?: boolean;
  /** Оценка заведения для шапки меню; null — заведение не показывает отзывы. */
  reviews?: { average: number; ratings: number } | null;
}

/** Оформление с запасными значениями: меню работает и без настроек дизайна. */
export function menuDesign(menu: QrMenu): QrDesign {
  return {
    name: menu.design?.name?.trim() || menu.cafe.name,
    logoUrl: menu.design?.logoUrl ?? null,
    accentColor: menu.design?.accentColor ?? '',
    language: menu.design?.language ?? 'ru',
    slides: menu.design?.slides ?? [],
  };
}

/** Контакты для гостя: настройки QR-меню, иначе реквизиты заведения. */
export function menuInfo(menu: QrMenu): QrInfo {
  return {
    ...menu.info,
    phone: menu.info?.phone || menu.cafe.phone || null,
    address: menu.info?.address || menu.cafe.address || null,
  };
}

export interface GuestCoords {
  lat: number;
  lng: number;
}

const POSITION_TTL_MS = 2 * 60_000;
let lastPosition: { at: number; coords: GuestCoords } | null = null;

/** Координаты гостя для гео-проверки. Отказ/недоступность → null (мягкий пропуск).
 *  Свежие координаты переиспользуются, чтобы «+» на карточке не ждал GPS каждый раз. */
export function getGuestPosition(): Promise<GuestCoords | null> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return Promise.resolve(null);
  }
  if (lastPosition && Date.now() - lastPosition.at < POSITION_TTL_MS) {
    return Promise.resolve(lastPosition.coords);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        lastPosition = { at: Date.now(), coords: { lat: pos.coords.latitude, lng: pos.coords.longitude } };
        resolve(lastPosition.coords);
      },
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}

export interface QrSessionItem {
  id: string;
  guestId: string;
  guestLabel: string;
  dishId: string | null;
  variantId: string | null;
  name: string;
  variantName: string | null;
  quantity: number;
  price: string;
  lineTotal: string;
  comment: string | null;
}

export type QrOrderItemStatus = 'new' | 'accepted' | 'cooking' | 'ready' | 'served' | 'rejected' | 'cancelled';

export interface QrSubmittedOrderItem extends Omit<QrSessionItem, 'guestId' | 'guestLabel' | 'comment'> {
  status: QrOrderItemStatus;
}

export interface QrSubmittedOrder {
  orderId: string;
  orderNumber: string;
  status: string;
  totalAmount: string;
  itemCount: number;
  items: QrSubmittedOrderItem[];
}

export interface QrGuest {
  id: string;
  guestLabel: string;
  isOnline: boolean;
}

export interface QrSession {
  sessionId: string | null;
  status: string;
  table: { id: string; number: number; hall: string | null };
  guests: QrGuest[];
  items: QrSessionItem[];
  itemCount: number;
  activeGuestCount: number;
  totalAmount: string;
  rounding?: { amount: number };
  submittedOrderId: string | null;
}

export interface QrJoinResult {
  status: 'draft' | 'closed';
  sessionId?: string;
  guestId?: string;
  guestKey?: string;
  guestLabel?: string;
  tableId: string;
}

export interface QrSubmitResult {
  orderId: string;
  orderNumber: string;
  status: string;
  tableNumber: number;
}

// ---------- Хуки ----------

export const qrMenuKey = (token: string) => ['qr', 'menu', token] as const;
export const qrSessionKey = (token: string) => ['qr', 'session', token] as const;
export const qrSubmittedOrderKey = (token: string, orderId: string | null) => ['qr', 'submitted-order', token, orderId] as const;

export function useQrMenu(token: string) {
  return useQuery({
    queryKey: qrMenuKey(token),
    queryFn: async () => (await publicApi.get<QrMenu>(`/menu/${token}`)).data,
    staleTime: 60_000,
    retry: 1,
  });
}

/** Онлайн-меню по адресу страницы /m/<slug>: то же меню без стола и заказа. */
export function useOnlineMenu(slug: string) {
  return useQuery({
    queryKey: ['online-menu', slug] as const,
    queryFn: async () => (await publicApi.get<QrMenu>(`/online-menu/${encodeURIComponent(slug)}`)).data,
    staleTime: 60_000,
    retry: 1,
  });
}

/** Открытие онлайн-меню — для статистики в кабинете. Сбой не мешает гостю. */
export function trackOnlineMenuVisit(slug: string) {
  void publicApi.post(`/online-menu/${encodeURIComponent(slug)}/visit`, { guestKey: getGuestKey() }).catch(() => undefined);
}

export function useQrSession(token: string, enabled: boolean) {
  return useQuery({
    queryKey: qrSessionKey(token),
    queryFn: async () => (await publicApi.get<QrSession>(`/qr-session/${token}`)).data,
    enabled,
  });
}

export function useQrSubmittedOrder(token: string, orderId: string | null, enabled = true) {
  return useQuery({
    queryKey: qrSubmittedOrderKey(token, orderId),
    queryFn: async () => (await publicApi.get<QrSubmittedOrder>(`/qr-session/${token}/orders/${orderId}`)).data,
    enabled: enabled && !!orderId,
  });
}

/** Вход гостя (создаёт/возвращает guestId, guestLabel).
 *  reopen=true — явно начать новый визит после того, как стол был закрыт официантом. */
export async function joinSession(token: string, reopen = false): Promise<QrJoinResult> {
  const guestKey = getGuestKey();
  const { data } = await publicApi.post<QrJoinResult>(`/qr-session/${token}/join`, { guestKey, reopen });
  return data;
}

export interface AddItemBody {
  dishId: string;
  variantId?: string;
  quantity: number;
  comment?: string;
  lat?: number;
  lng?: number;
}

export function useAddItem(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: AddItemBody) =>
      (await publicApi.post<QrSession>(`/qr-session/${token}/items`, { guestKey: getGuestKey(), ...body })).data,
    onSuccess: (session) => qc.setQueryData(qrSessionKey(token), session),
  });
}

/** Просмотр меню — для статистики «гостей» и «просмотров» в кабинете. Сбой не мешает гостю. */
export function trackMenuVisit(token: string) {
  void publicApi.post(`/menu/${token}/visit`, { guestKey: getGuestKey() }).catch(() => undefined);
}

export interface ReviewBody {
  rating: number;
  text?: string;
  authorName?: string;
}

export function useSendReview(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: ReviewBody) =>
      (await publicApi.post<{ ok: true }>(`/menu/${token}/reviews`, { guestKey: getGuestKey(), ...body })).data,
    // Новый отзыв меняет оценку в шапке меню и список на экране «Отзывы».
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['qr', 'reviews'] });
      void qc.invalidateQueries({ queryKey: qrMenuKey(token) });
    },
  });
}

/** Чьи отзывы читаем: меню стола (токен из QR-кода) или онлайн-меню (адрес страницы). */
export type ReviewsSource = { token: string } | { slug: string };

export interface GuestReview {
  id: string;
  rating: number;
  text: string;
  authorName: string | null;
  createdAt: string;
}

export interface GuestReviews {
  average: number;
  /** Сколько всего оценок; отзывов с текстом — items.length. */
  ratings: number;
  items: GuestReview[];
}

/** Экран «Отзывы» гостя. Запрос идёт, только пока экран открыт. */
export function useGuestReviews(source: ReviewsSource, enabled: boolean) {
  const path = 'token' in source ? `/menu/${source.token}/reviews` : `/online-menu/${encodeURIComponent(source.slug)}/reviews`;
  return useQuery({
    queryKey: ['qr', 'reviews', path] as const,
    enabled,
    queryFn: async () => (await publicApi.get<GuestReviews>(path)).data,
    staleTime: 30_000,
    retry: 1,
  });
}

export function useUpdateItem(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ itemId, quantity }: { itemId: string; quantity: number }) =>
      (await publicApi.patch<QrSession>(`/qr-session/${token}/items/${itemId}`, { guestKey: getGuestKey(), quantity })).data,
    onMutate: async ({ itemId, quantity }) => {
      const key = qrSessionKey(token);
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<QrSession>(key);
      qc.setQueryData<QrSession>(key, (current) => (current ? recalcSessionTotals({
        ...current,
        items: current.items.map((item) => (item.id === itemId ? { ...item, quantity } : item)),
      }) : current));
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(qrSessionKey(token), ctx.previous);
    },
    onSuccess: (session) => qc.setQueryData(qrSessionKey(token), session),
  });
}

export function useRemoveItem(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (itemId: string) =>
      (await publicApi.delete<QrSession>(`/qr-session/${token}/items/${itemId}`, { params: { guestKey: getGuestKey() } })).data,
    onSuccess: (session) => qc.setQueryData(qrSessionKey(token), session),
  });
}

export function useSubmitOrder(token: string) {
  return useMutation({
    mutationFn: async ({ coords, comment }: { coords?: GuestCoords | null; comment?: string }) =>
      (await publicApi.post<QrSubmitResult>(`/qr-session/${token}/submit`, {
        guestKey: getGuestKey(),
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        ...(comment?.trim() ? { comment: comment.trim() } : {}),
      })).data,
  });
}

function recalcSessionTotals(session: QrSession): QrSession {
  const rounding = session.rounding;
  let itemCount = 0;
  let totalAmount = 0;
  const items = session.items.map((item) => {
    // Как на сервере: строка округляется до копеек, итог — сумма строк.
    const lineTotal = round2(Number(item.price) * item.quantity);
    itemCount += item.quantity;
    totalAmount += lineTotal;
    return { ...item, lineTotal: String(lineTotal) };
  });
  const activeGuestCount = Math.max(session.activeGuestCount, new Set(items.map((item) => item.guestId)).size);
  const beforeRounding = round2(totalAmount);
  const payable = rounding ? roundOrderAmount(beforeRounding) : beforeRounding;
  return {
    ...session, items, itemCount, activeGuestCount, totalAmount: String(payable),
    ...(rounding && { rounding: { amount: round2(beforeRounding - payable) } }),
  };
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}
