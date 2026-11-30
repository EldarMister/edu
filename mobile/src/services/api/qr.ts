import axios from 'axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_URL } from '@/config/env';
import { getGuestKey } from './guest';
export { getGuestPosition } from './guest';

/** Публичный клиент QR-меню — без JWT и без auth-перехватчиков. */
export const publicApi = axios.create({
  baseURL: `${API_URL}/api/public`,
  headers: { 'Content-Type': 'application/json' }, timeout: 20000,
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
  variants: QrDishVariant[];
}

export interface QrCategory {
  id: string;
  name: string;
  /** Полный путь вложенной категории («Напитки / Холодные»). */
  pathLabel?: string;
  imageUrl?: string | null;
  /** Цепочка предков: выбор родителя показывает блюда всех подкатегорий. */
  ancestorIds?: string[];
  sortOrder: number;
}

/** Выбранная категория вместе со всеми вложенными (как PWA lib/menu-category-scope). */
export function menuCategoryScope(categories: { id: string; ancestorIds?: string[] }[], selected: string) {
  return new Set([selected, ...categories.filter((category) => category.ancestorIds?.includes(selected)).map(({ id }) => id)]);
}

export interface QrMenu {
  cafe: { name: string; address: string; phone: string };
  table: { id: string; number: number; hall: string | null };
  /** Нужна ли отправка координат гостя (включена владельцем гео-проверка). */
  geo: { required: boolean; radius: number };
  categories: QrCategory[];
  dishes: QrDish[];
}

export interface GuestCoords {
  lat: number;
  lng: number;
}

/** Координаты гостя для гео-проверки. Отказ/недоступность → null (мягкий пропуск). */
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
  /** Есть, если кафе округляет сумму заказа: сколько списано округлением. */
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

export function useQrSession(token: string, enabled: boolean) {
  return useQuery({
    queryKey: qrSessionKey(token),
    queryFn: async () => (await publicApi.get<QrSession>(`/qr-session/${token}`)).data,
    enabled, refetchInterval: 10000,
  });
}

export function useQrSubmittedOrder(token: string, orderId: string | null, enabled = true) {
  return useQuery({
    queryKey: qrSubmittedOrderKey(token, orderId),
    queryFn: async () => (await publicApi.get<QrSubmittedOrder>(`/qr-session/${token}/orders/${orderId}`)).data,
    enabled: enabled && !!orderId, refetchInterval: 5000,
  });
}

/** Вход гостя (создаёт/возвращает guestId, guestLabel).
 *  reopen=true — явно начать новый визит после того, как стол был закрыт официантом. */
export async function joinSession(token: string, reopen = false): Promise<QrJoinResult> {
  const guestKey = (await getGuestKey());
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
      (await publicApi.post<QrSession>(`/qr-session/${token}/items`, { guestKey: (await getGuestKey()), ...body })).data,
    onSuccess: (session) => qc.setQueryData(qrSessionKey(token), session),
  });
}

export function useUpdateItem(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ itemId, quantity }: { itemId: string; quantity: number }) =>
      (await publicApi.patch<QrSession>(`/qr-session/${token}/items/${itemId}`, { guestKey: (await getGuestKey()), quantity })).data,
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
      (await publicApi.delete<QrSession>(`/qr-session/${token}/items/${itemId}`, { params: { guestKey: (await getGuestKey()) } })).data,
    onSuccess: (session) => qc.setQueryData(qrSessionKey(token), session),
  });
}

export function useSubmitOrder(token: string) {
  return useMutation({
    mutationFn: async (coords?: GuestCoords | null) =>
      (await publicApi.post<QrSubmitResult>(`/qr-session/${token}/submit`, {
        guestKey: (await getGuestKey()),
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
      })).data,
  });
}

function recalcSessionTotals(session: QrSession): QrSession {
  const rounding = session.rounding;
  let itemCount = 0;
  let totalAmount = 0;
  const items = session.items.map((item) => {
    const line = Number(item.price) * item.quantity;
    const lineTotal = round2(line);
    itemCount += item.quantity;
    totalAmount += rounding ? lineTotal : line;
    return { ...item, lineTotal: String(lineTotal) };
  });
  const activeGuestCount = Math.max(session.activeGuestCount, new Set(items.map((item) => item.guestId)).size);
  const beforeRounding = round2(totalAmount);
  // Кафе с округлением заказа: к оплате — целые сомы вниз (PWA lib/format roundOrderAmount).
  const payable = rounding ? Math.floor(beforeRounding) : beforeRounding;
  return {
    ...session, items, itemCount, activeGuestCount, totalAmount: String(payable),
    ...(rounding && { rounding: { amount: round2(beforeRounding - payable) } }),
  };
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}
