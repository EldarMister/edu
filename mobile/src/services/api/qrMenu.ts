// Port of PWA features/admin/pages/qr/api.ts: the «QR-меню» cabinet of the «Приложения» section.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { WEB_URL } from '@/config/env';
import type { AdminTableItem } from './admin';
import type { QrDish } from './qr';

export type AppsView = 'all' | 'qr' | 'atlas';
export type QrAdminView = 'stats' | 'menu' | 'design' | 'codes' | 'reviews' | 'settings';

/** Вкладки раздела — как в кабинете Poster QR. */
export const QR_NAV: { key: QrAdminView; label: string; title: string }[] = [
  { key: 'stats', label: 'Статистика', title: 'Статистика QR-меню' },
  { key: 'menu', label: 'Меню', title: 'Меню для гостей' },
  { key: 'design', label: 'Дизайн', title: 'Дизайн QR-меню' },
  { key: 'codes', label: 'QR-код', title: 'QR-коды столов' },
  { key: 'reviews', label: 'Отзывы', title: 'Отзывы гостей' },
  { key: 'settings', label: 'Настройки', title: 'Настройки QR-меню' },
];

export type QrLanguage = 'ru' | 'ky' | 'en';

/** PWA features/qr/i18n QR_LANGUAGES. */
export const QR_LANGUAGES: { value: QrLanguage; label: string }[] = [
  { value: 'ru', label: 'Русский' },
  { value: 'ky', label: 'Кыргызча' },
  { value: 'en', label: 'English' },
];

export type QrSocialKey = 'instagram' | 'facebook' | 'tiktok' | 'telegram' | 'twitter' | 'youtube';

/** PWA features/qr/InfoSheet QR_SOCIALS. */
export const QR_SOCIALS: { key: QrSocialKey; label: string }[] = [
  { key: 'instagram', label: 'Instagram' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'telegram', label: 'Telegram' },
  { key: 'twitter', label: 'X (Twitter)' },
  { key: 'youtube', label: 'YouTube' },
];

/** Акцент по умолчанию — основной синий EDU POS (PWA features/qr/theme). */
export const DEFAULT_QR_ACCENT = '#2664d8';
export const QR_ACCENT_PRESETS = ['#2664d8', '#16a34a', '#e11d48', '#f59e0b', '#7c3aed', '#0f766e', '#111827'];
export const QR_HEX_RE = /^#[0-9a-f]{6}$/i;

export function normalizeAccent(value: string | null | undefined): string {
  return value && QR_HEX_RE.test(value.trim()) ? value.trim().toLowerCase() : DEFAULT_QR_ACCENT;
}

/** Цвет текста на акцентной кнопке: белый на тёмных акцентах, тёмный на светлых. */
export function accentInk(accent: string): string {
  const hex = normalizeAccent(accent).slice(1);
  const channel = (index: number) => {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  return 1.05 / (luminance + 0.05) < 3 ? '#1c1c1e' : '#ffffff';
}

/** Текстовые поля настроек QR-меню: контакты, Wi-Fi и соцсети. */
export const QR_TEXT_FIELDS = [
  'phone', 'email', 'address', 'city', 'postalCode', 'country', 'wifiName', 'wifiPassword',
  'instagram', 'facebook', 'tiktok', 'telegram', 'twitter', 'youtube',
] as const;
export type QrTextField = (typeof QR_TEXT_FIELDS)[number];

export interface QrAdminSlide {
  id: string;
  imageUrl: string;
}

export interface QrAdminSettings extends Record<QrTextField, string> {
  /** Название из общих настроек — подставляется, если своё не задано. */
  cafeName: string;
  displayName: string;
  logoUrl: string | null;
  accentColor: string;
  language: QrLanguage;
  reviewsEnabled: boolean;
  slides: QrAdminSlide[];
}

export type QrSettingsInput = Partial<
  Pick<QrAdminSettings, 'displayName' | 'accentColor' | 'language' | 'reviewsEnabled' | QrTextField>
> & {
  /** Новый логотип (data URL) или null, чтобы убрать. */
  logo?: string | null;
};

export interface QrStatsPoint {
  /** Дата по времени заведения, YYYY-MM-DD. */
  date: string;
  guests: number;
  views: number;
}

export interface QrStats {
  days: number;
  guests: number;
  views: number;
  previousGuests: number;
  previousViews: number;
  series: QrStatsPoint[];
}

export interface QrAdminCategory {
  id: string;
  name: string;
  pathLabel?: string;
  parentId?: string | null;
  qrVisible: boolean;
}

export interface QrAdminDish extends QrDish {
  qrVisible: boolean;
  discountType?: 'none' | 'percent' | 'fixed';
  discountValue?: string | number;
}

export interface QrMenuContent {
  /** Категории и блюда уже в порядке показа гостю. */
  categories: QrAdminCategory[];
  dishes: QrAdminDish[];
}

export interface QrReview {
  id: string;
  rating: number;
  text: string | null;
  authorName: string | null;
  tableNumber: number | null;
  createdAt: string;
}

export interface QrReviews {
  total: number;
  average: number;
  /** Сколько отзывов с оценкой 1…5 (индекс 0 — одна звезда). */
  counts: number[];
  items: QrReview[];
}

export interface QrCodeHall {
  id: string;
  name: string;
  tables: AdminTableItem[];
}

const BASE = '/admin/qr-menu';
const settingsKey = ['admin', 'qr-menu', 'settings'] as const;
const contentKey = ['admin', 'qr-menu', 'content'] as const;
/** Ключ списка «Меню для гостей» — редакторы блюда и категории обновляют его после сохранения. */
export const QR_CONTENT_KEY = contentKey;
const reviewsKey = ['admin', 'qr-menu', 'reviews'] as const;

export function useQrAdminSettings() {
  return useQuery({ queryKey: settingsKey, queryFn: async () => (await api.get<QrAdminSettings>(`${BASE}/settings`)).data });
}

export function useUpdateQrSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: QrSettingsInput) => (await api.patch<QrAdminSettings>(`${BASE}/settings`, body)).data,
    onSuccess: (data) => qc.setQueryData(settingsKey, data),
  });
}

export function useQrSlideMutations() {
  const qc = useQueryClient();
  const onSuccess = (data: QrAdminSettings) => qc.setQueryData(settingsKey, data);
  return {
    add: useMutation({
      mutationFn: async (image: string) => (await api.post<QrAdminSettings>(`${BASE}/slides`, { image })).data,
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => (await api.delete<QrAdminSettings>(`${BASE}/slides/${id}`)).data,
      onSuccess,
    }),
    reorder: useMutation({
      mutationFn: async (ids: string[]) => (await api.patch<QrAdminSettings>(`${BASE}/slides/order`, { ids })).data,
      onSuccess,
    }),
  };
}

export function useQrStats(days: number) {
  return useQuery({
    queryKey: ['admin', 'qr-menu', 'stats', days],
    queryFn: async () => (await api.get<QrStats>(`${BASE}/stats`, { params: { days } })).data,
  });
}

export function useQrMenuContent() {
  return useQuery({ queryKey: contentKey, queryFn: async () => (await api.get<QrMenuContent>(`${BASE}/menu`)).data });
}

function move<T extends { id: string }>(list: T[], ids: string[]): T[] {
  const order = new Map(ids.map((id, index) => [id, index]));
  // Переставляем только перечисленные элементы, остальные остаются на своих местах.
  const moved = list.filter((item) => order.has(item.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  let next = 0;
  return list.map((item) => (order.has(item.id) ? moved[next++] : item));
}

/** Видимость и порядок сохраняются сразу; экран обновляется, не дожидаясь ответа. */
export function useQrMenuContentMutations() {
  const qc = useQueryClient();
  const optimistic = async (change: (current: QrMenuContent) => QrMenuContent) => {
    await qc.cancelQueries({ queryKey: contentKey });
    const previous = qc.getQueryData<QrMenuContent>(contentKey);
    if (previous) qc.setQueryData(contentKey, change(previous));
    return { previous };
  };
  const rollback = (_error: unknown, _input: unknown, context?: { previous?: QrMenuContent }) => {
    if (context?.previous) qc.setQueryData(contentKey, context.previous);
  };
  const onSettled = () => qc.invalidateQueries({ queryKey: contentKey });
  return {
    showCategory: useMutation({
      mutationFn: async ({ id, visible }: { id: string; visible: boolean }) =>
        (await api.patch(`${BASE}/menu/categories/${id}`, { visible })).data,
      onMutate: ({ id, visible }) =>
        optimistic((current) => ({
          ...current,
          categories: current.categories.map((item) => (item.id === id ? { ...item, qrVisible: visible } : item)),
        })),
      onError: rollback,
      onSettled,
    }),
    showDish: useMutation({
      mutationFn: async ({ id, visible }: { id: string; visible: boolean }) =>
        (await api.patch(`${BASE}/menu/dishes/${id}`, { visible })).data,
      onMutate: ({ id, visible }) =>
        optimistic((current) => ({
          ...current,
          dishes: current.dishes.map((item) => (item.id === id ? { ...item, qrVisible: visible } : item)),
        })),
      onError: rollback,
      onSettled,
    }),
    orderCategories: useMutation({
      mutationFn: async (categoryIds: string[]) => (await api.patch(`${BASE}/menu/order`, { categoryIds })).data,
      onMutate: (ids) => optimistic((current) => ({ ...current, categories: move(current.categories, ids) })),
      onError: rollback,
      onSettled,
    }),
    orderDishes: useMutation({
      mutationFn: async (dishIds: string[]) => (await api.patch(`${BASE}/menu/order`, { dishIds })).data,
      onMutate: (ids) => optimistic((current) => ({ ...current, dishes: move(current.dishes, ids) })),
      onError: rollback,
      onSettled,
    }),
  };
}

export function useQrReviews() {
  return useQuery({ queryKey: reviewsKey, queryFn: async () => (await api.get<QrReviews>(`${BASE}/reviews`)).data });
}

export function useDeleteQrReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.delete(`${BASE}/reviews/${id}`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: reviewsKey }),
  });
}

/** What the guest sees, built from the cabinet's data (PWA qrPreviewMenu): the «Дизайн» preview and the phone on «Все приложения». */
export interface QrPreviewMenu {
  name: string;
  logoUrl: string | null;
  accentColor: string;
  slides: QrAdminSlide[];
  reviewsEnabled: boolean;
  categories: QrAdminCategory[];
  dishes: QrAdminDish[];
}

export function qrPreviewMenu(
  settings: QrAdminSettings,
  content: QrMenuContent | undefined,
  design: { name: string; logoUrl: string | null; accentColor: string } = {
    name: settings.displayName,
    logoUrl: settings.logoUrl,
    accentColor: settings.accentColor,
  },
): QrPreviewMenu {
  const categories = (content?.categories ?? []).filter((category) => category.qrVisible);
  const shown = new Set(categories.map((category) => category.id));
  return {
    name: design.name.trim() || settings.cafeName,
    logoUrl: design.logoUrl,
    accentColor: design.accentColor,
    slides: settings.slides,
    reviewsEnabled: settings.reviewsEnabled,
    categories,
    dishes: (content?.dishes ?? []).filter((dish) => dish.qrVisible && shown.has(dish.categoryId)),
  };
}

export const tableMenuUrl = (table: Pick<AdminTableItem, 'qrToken'>) => `${WEB_URL}/menu/${table.qrToken ?? ''}`;

/** Ссылка на меню первого стола с кодом — для «Моё меню» и картинки в «Приложениях». */
export function firstMenuLink(halls: QrCodeHall[] | undefined): string | null {
  for (const hall of halls ?? []) {
    const table = hall.tables.find((item) => item.qrToken);
    if (table) return tableMenuUrl(table);
  }
  return null;
}

export function useQrCodeTables() {
  return useQuery({
    queryKey: ['admin', 'qr-menu', 'tables'],
    queryFn: async () => (await api.get<QrCodeHall[]>(`${BASE}/tables`)).data,
  });
}
