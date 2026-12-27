// Port of PWA features/admin/pages/qr/api.ts: the «QR-меню», «Онлайн-меню» and «ordo +» cabinets of the «Приложения» section.
import { createContext, useContext } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { WEB_URL } from '@/config/env';
import type { AdminTableItem } from './admin';
import type { QrDish } from './qr';

/** PWA apps/AppsPage AppsView: «Все приложения» and the cabinets of the connected apps. */
export type AppsView = 'all' | 'qr' | 'online' | 'queue' | 'atlas' | 'ordo';
/** Приложения со своей страницей «О приложении»; у всех, кроме кассы для Windows, есть и кабинет. */
export type AppKey = 'qr' | 'online' | 'queue' | 'atlas' | 'ordo' | 'ai' | 'till';

export function asAppKey(value: string | null | undefined): AppKey | null {
  return value === 'qr' || value === 'online' || value === 'queue' || value === 'atlas' || value === 'ordo' || value === 'ai' || value === 'till'
    ? value : null;
}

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

export type OnlineAdminView = 'stats' | 'menu' | 'design' | 'link' | 'settings';

/** Вкладки приложения «Онлайн-меню»: те же, что у QR-меню, но вместо кодов столов — одна ссылка. */
export const ONLINE_NAV: { key: OnlineAdminView; label: string; title: string }[] = [
  { key: 'stats', label: 'Статистика', title: 'Статистика онлайн-меню' },
  { key: 'menu', label: 'Меню', title: 'Меню для гостей' },
  { key: 'design', label: 'Дизайн', title: 'Дизайн онлайн-меню' },
  { key: 'link', label: 'Ссылка', title: 'Ссылка на онлайн-меню' },
  { key: 'settings', label: 'Настройки', title: 'Настройки онлайн-меню' },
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

/** Примеры в пустых полях соцсетей. */
export const SOCIAL_PLACEHOLDERS: Record<QrSocialKey, string> = {
  instagram: '@edu_cafe',
  facebook: 'facebook.com/educafe',
  tiktok: '@edu_cafe',
  telegram: '@edu_cafe',
  twitter: '@edu_cafe',
  youtube: '@educafe',
};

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
  /** Общие настройки: гость видит их там, где своё не заполнено. Старый сервер их не присылает. */
  defaults?: Record<'name' | 'phone' | 'address' | 'instagram' | 'logoUrl', string | null>;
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
  /** Продаётся на вес или объём: цена — за столько граммов или миллилитров. Старый сервер полей ниже не присылает. */
  isWeighted?: boolean;
  weightedMeasure?: 'weight' | 'volume';
  weightedPriceBase?: number;
  /** Сколько порций осталось; null — остаток не ведётся. */
  stock?: number | null;
  variants: (QrDish['variants'][number] & { stock?: number | null })[];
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

/**
 * Канал гостевого меню: qr — меню стола по QR-коду, online — онлайн-меню по ссылке для соцсетей,
 * ordo — страница заведения в приложении ordo +. «Статистика» и «Меню» кабинета общие; канал задаёт
 * раздел-обёртка, а хуки ходят в свой адрес API.
 */
export type MenuChannel = 'qr' | 'online' | 'ordo';

const MenuChannelContext = createContext<MenuChannel>('qr');
export const MenuChannelProvider = MenuChannelContext.Provider;

export function useMenuChannel(): MenuChannel {
  return useContext(MenuChannelContext);
}

const API_NAME: Record<MenuChannel, string> = { qr: 'qr-menu', online: 'online-menu', ordo: 'loyalty/app' };
const QR_BASE = '/admin/qr-menu';
const ONLINE_BASE = '/admin/online-menu';

function useChannelApi() {
  const name = API_NAME[useMenuChannel()];
  return {
    BASE: `/admin/${name}`,
    settingsKey: ['admin', name, 'settings'] as const,
    contentKey: ['admin', name, 'content'] as const,
    statsKey: ['admin', name, 'stats'] as const,
  };
}

/** Фото, название и описание блюда общие для всех меню — после правки обновляются все списки. */
export function useRefreshMenuContent() {
  const qc = useQueryClient();
  return () => Promise.all(
    Object.values(API_NAME).map((name) => qc.invalidateQueries({ queryKey: ['admin', name, 'content'] })),
  );
}

const BASE = QR_BASE;
const reviewsKey = ['admin', 'qr-menu', 'reviews'] as const;

export function useQrAdminSettings(enabled = true) {
  const { BASE, settingsKey } = useChannelApi();
  return useQuery({ queryKey: settingsKey, enabled, queryFn: async () => (await api.get<QrAdminSettings>(`${BASE}/settings`)).data });
}

export function useUpdateQrSettings() {
  const qc = useQueryClient();
  const { BASE, settingsKey } = useChannelApi();
  return useMutation({
    mutationFn: async (body: QrSettingsInput) => (await api.patch<QrAdminSettings>(`${BASE}/settings`, body)).data,
    onSuccess: (data) => qc.setQueryData(settingsKey, data),
  });
}

export function useQrSlideMutations() {
  const qc = useQueryClient();
  const { BASE, settingsKey } = useChannelApi();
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
  const { BASE, statsKey } = useChannelApi();
  return useQuery({
    queryKey: [...statsKey, days],
    queryFn: async () => (await api.get<QrStats>(`${BASE}/stats`, { params: { days } })).data,
  });
}

export function useQrMenuContent(enabled = true) {
  const { BASE, contentKey } = useChannelApi();
  return useQuery({ queryKey: contentKey, enabled, queryFn: async () => (await api.get<QrMenuContent>(`${BASE}/menu`)).data });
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
  const { BASE, contentKey } = useChannelApi();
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
  /** PWA menu.reviews: the «Отзывы» cell; the preview has no rating yet. */
  reviews: { average: number; ratings: number } | null;
  /** PWA menu.table: the QR menu has a table; the online menu has none and is view-only. */
  table: boolean;
  /** Адрес и телефон заведения — у онлайн-меню под названием. */
  info: { address: string; phone: string };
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
  channel: MenuChannel = 'qr',
): QrPreviewMenu {
  const categories = (content?.categories ?? []).filter((category) => category.qrVisible);
  const shown = new Set(categories.map((category) => category.id));
  return {
    name: design.name.trim() || settings.cafeName,
    logoUrl: design.logoUrl ?? settings.defaults?.logoUrl ?? null,
    accentColor: design.accentColor,
    slides: settings.slides,
    reviewsEnabled: channel === 'qr' && settings.reviewsEnabled,
    // В предпросмотре оценки нет — показывается сама ячейка «Отзывы».
    reviews: channel !== 'qr' || settings.reviewsEnabled ? { average: 0, ratings: 0 } : null,
    // У онлайн-меню стола нет: гость только смотрит.
    table: channel !== 'online',
    info: { address: settings.address || settings.defaults?.address || '', phone: settings.phone || settings.defaults?.phone || '' },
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

// ---------- QR-меню: подключение ----------

export interface QrMenuStatus {
  connected: boolean;
}

const qrStatusKey = ['admin', 'qr-menu', 'status'] as const;

export function useQrMenuStatus(enabled = true) {
  return useQuery({
    queryKey: qrStatusKey,
    enabled,
    queryFn: async () => (await api.get<QrMenuStatus>(`${BASE}/status`)).data,
  });
}

/** Подключить и отключить QR-меню. */
export function useQrMenuMutations() {
  const qc = useQueryClient();
  const onSuccess = (data: QrMenuStatus) => qc.setQueryData(qrStatusKey, data);
  return {
    connect: useMutation({
      mutationFn: async () => (await api.post<QrMenuStatus>(`${BASE}/connect`)).data,
      onSuccess,
    }),
    disconnect: useMutation({
      mutationFn: async () => (await api.post<QrMenuStatus>(`${BASE}/disconnect`)).data,
      onSuccess,
    }),
  };
}

// ---------- Онлайн-меню: подключение и ссылка ----------

export interface OnlineMenuStatus {
  connected: boolean;
  /** Адрес страницы: /m/<slug>. Сохраняется и после отключения. */
  slug: string | null;
}

const onlineStatusKey = ['admin', 'online-menu', 'status'] as const;

export function useOnlineMenuStatus(enabled = true) {
  return useQuery({
    queryKey: onlineStatusKey,
    enabled,
    queryFn: async () => (await api.get<OnlineMenuStatus>(`${ONLINE_BASE}/status`)).data,
  });
}

/** Подключить, отключить онлайн-меню и сменить адрес страницы. */
export function useOnlineMenuMutations() {
  const qc = useQueryClient();
  const onSuccess = (data: OnlineMenuStatus) => {
    qc.setQueryData(onlineStatusKey, data);
    // При первом подключении настройки копируются из QR-меню — кабинет онлайн-меню читает их заново.
    void qc.invalidateQueries({ queryKey: ['admin', 'online-menu'], predicate: (query) => query.queryKey[2] !== 'status' });
  };
  return {
    connect: useMutation({
      mutationFn: async () => (await api.post<OnlineMenuStatus>(`${ONLINE_BASE}/connect`)).data,
      onSuccess,
    }),
    disconnect: useMutation({
      mutationFn: async () => (await api.post<OnlineMenuStatus>(`${ONLINE_BASE}/disconnect`)).data,
      onSuccess,
    }),
    setSlug: useMutation({
      mutationFn: async (slug: string) => (await api.patch<OnlineMenuStatus>(`${ONLINE_BASE}/link`, { slug })).data,
      onSuccess: (data: OnlineMenuStatus) => qc.setQueryData(onlineStatusKey, data),
    }),
  };
}

/** Публичная ссылка онлайн-меню — её ставят в профиль соцсети. */
export function onlineMenuLink(slug: string | null | undefined): string | null {
  return slug ? `${WEB_URL}/m/${slug}` : null;
}
