// Port of PWA features/admin/pages/apps/ordo-api.ts: the «ordo +» cabinet (the guests' loyalty app) of the «Приложения» section.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { loyaltyKey } from './loyalty';

export interface OrdoStatus { connected: boolean; connectedAt: string | null }

export type OrdoAdminView = 'stats' | 'menu' | 'design' | 'settings';

/** Вкладки кабинета — те же, что у QR-меню. Кодов столов и отзывов в приложении нет. */
export const ORDO_NAV: { key: OrdoAdminView; label: string; title: string }[] = [
  { key: 'stats', label: 'Статистика', title: 'Статистика ordo +' },
  { key: 'menu', label: 'Меню', title: 'Меню для гостей' },
  { key: 'design', label: 'Дизайн', title: 'Дизайн страницы в ordo +' },
  { key: 'settings', label: 'Настройки', title: 'Настройки ordo +' },
];

export const ORDO_CONTACTS = ['phone', 'email', 'instagram', 'facebook', 'tiktok', 'telegram', 'twitter', 'youtube'] as const;
export type OrdoContact = (typeof ORDO_CONTACTS)[number];

interface OrdoPlace { address: string | null; lat: number | null; lng: number | null }

/** Только изменённые поля; null — убрать своё значение. */
export type OrdoCafeInput = Partial<OrdoPlace & Record<OrdoContact | 'displayName', string | null> & {
  /** data URL. */
  logoData: string | null;
  coverData: string | null;
}>;

/** Акция, которую видит гость. Задано одно из percent и amount. */
export interface OrdoPromotion {
  id: string;
  name: string;
  birthday: boolean;
  percent: number | null;
  amount: number | null;
  /** Последний день, «2026-12-31». */
  until: string | null;
  /** 1 — понедельник; пусто — каждый день. */
  weekdays: number[];
  hours: { from: string; to: string } | null;
  minAmount: number;
  minQuantity: number;
  /** Названия категорий и блюд; пусто — всё меню. */
  only: string[];
  except: string[];
}

export interface OrdoCabinet {
  /** Что заведение указало для приложения. Логотип и шапка (фотография вверху страницы) — data URL. */
  cafe: OrdoPlace & Record<OrdoContact | 'displayName' | 'logo' | 'cover', string | null>;
  /** Что гость видит там, где своё не заполнено. */
  defaults: OrdoPlace & { name: string; phone: string | null; instagram: string | null; logo: string | null };
  promotions: OrdoPromotion[];
  group: { name: string; program: 'bonus' | 'discount'; percent: number };
  totals: { clients: number; fromApp: number; balance: number; earned: number; spent: number };
}

const BASE = '/admin/loyalty/app';
const statusKey = [...loyaltyKey, 'app', 'status'] as const;
const cabinetKey = [...loyaltyKey, 'app', 'cabinet'] as const;

export function useOrdoStatus(enabled = true) {
  return useQuery({ queryKey: statusKey, enabled, queryFn: async () => (await api.get<OrdoStatus>(BASE + '/status')).data });
}

export function useOrdoCabinet(enabled = true) {
  return useQuery({ queryKey: cabinetKey, enabled, queryFn: async () => (await api.get<OrdoCabinet>(BASE)).data });
}

/** Подключение открывает разделы «Маркетинга», поэтому всё о клиентах перечитывается. */
export function useOrdoMutations() {
  const client = useQueryClient();
  const onSuccess = (data: OrdoStatus) => {
    client.setQueryData(statusKey, data);
    void client.invalidateQueries({ queryKey: loyaltyKey });
  };
  return {
    connect: useMutation({ mutationFn: async () => (await api.post<OrdoStatus>(BASE + '/connect')).data, onSuccess }),
    disconnect: useMutation({ mutationFn: async () => (await api.post<OrdoStatus>(BASE + '/disconnect')).data, onSuccess }),
    saveCafe: useMutation({
      mutationFn: async (input: OrdoCafeInput) => (await api.put<OrdoCabinet>(BASE + '/cafe', input)).data,
      onSuccess: (data: OrdoCabinet) => client.setQueryData(cabinetKey, data),
    }),
  };
}
