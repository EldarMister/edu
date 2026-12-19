import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, API_URL } from '@/lib/api';
import type { WaiterOrderPermissions } from '@/lib/order-permissions';
import type { PaymentMethod, ReceiptPrintSettings } from '@/types';

/** Преобразует значение QR из настроек в пригодный для <img src> адрес.
 *  Публичные настройки отдают лёгкую ссылку (/settings/qr?v=…), админские — data URL. */
export function resolveQrSrc(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith('data:') || value.startsWith('http')) return value;
  return `${API_URL}/api${value.startsWith('/') ? value : `/${value}`}`;
}

/** «Кто принимает оплату»: the till (the default) or the waiters themselves. */
export type PaymentTaker = 'register' | 'waiter';

export interface Settings extends Partial<ReceiptPrintSettings> {
  receiptAutoPrint?: boolean;
  paymentTaker: PaymentTaker;
  receiptPrintComment?: boolean;
  receiptPrintTaxTotals?: boolean;
  workShiftApprovalRequired?: boolean;
  /** Employees start a shift only within `workShiftGeoRadius` metres of the cafe's coordinates (qrGeoLat / qrGeoLng). */
  workShiftGeoEnabled?: boolean;
  workShiftGeoRadius?: number;
  taxesEnabled?: boolean;
  /** «Гостевая система» на кассе: блюда заказа по гостям стола. */
  guestSystem?: boolean;
  roundOrderTotal?: boolean;
  telegramStockAlertsEnabled?: boolean;
  telegramStockChatId?: string | null;
  telegramStockBotConfigured?: boolean;
  receiptLogoData?: string | null;
  /** The receipt carries a logo: its own one or, without it, the general one. */
  receiptPrintLogo?: boolean;
  /** The general logo: for the receipt and every app that has no logo of its own. */
  logoData?: string | null;
  receiptPrintRequestsOnly: boolean;
  /** The till whose computer prints waiters' requests by itself. */
  receiptPrintRegisterId?: string | null;
  waiterOrderPermissions: WaiterOrderPermissions;
  id: string;
  cafeId: string | null;
  cafeName: string;
  address: string;
  phone: string;
  phone2: string;
  instagram: string | null;
  website: string | null;
  receiptText: string;
  language: 'ru' | 'ky';
  payQr: boolean;
  payCash: boolean;
  payCard: boolean;
  cardProcessingFeeRate: number;
  qrProcessingFeeRate: number;
  cardSettlementAccountId: string | null;
  qrSettlementAccountId: string | null;
  cashCollectionAccountId: string | null;
  qrImageUrl: string | null;
  printerConnected: boolean;
  // Интеграция сайта/приложения доставки
  // Экран очереди заказов (табло в зале)
  queueDisplayEnabled: boolean;
  queueDisplayMode: 'table' | 'number';
  queueDisplayCode: string | null;
  // QR-меню: гео-проверка присутствия
  qrGeoEnabled: boolean;
  qrGeoLat: number | null;
  qrGeoLng: number | null;
  qrGeoRadius: number;
  // ККМ / фискализация
  fiscalProvider: string | null; // mock или сохранённый ранее провайдер.
  fiscalEkassaApiKey: string | null;
  fiscalEkassaUrl: string | null;
  fiscalEkassaInn: string | null;
  fiscalYakassaApiKey: string | null;
  fiscalYakassaUrl: string | null;
  updatedAt: string;
}

export interface PublicSettings {
  receiptAutoPrint?: boolean;
  paymentTaker?: PaymentTaker;
  roundOrderTotal?: boolean;
  useFloorPlan?: boolean;
  /** «Гостевая система» на кассе: блюда заказа по гостям стола. */
  guestSystem?: boolean;
  /** The cafe keeps packaging in its warehouse: without it «Упаковать» is not shown. Old servers omit it. */
  hasPackaging?: boolean;
  receiptPrintRequestsOnly: boolean;
  /** The till whose computer prints waiters' requests by itself; null — they wait for a click. */
  receiptPrintRegister?: { id: string; number: number; name: string } | null;
  waiterOrderPermissions: WaiterOrderPermissions;
  cafeName: string;
  address: string;
  phone: string;
  phone2: string;
  instagram: string | null;
  website: string | null;
  receiptText: string;
  language: 'ru' | 'ky';
  paymentMethods: PaymentMethod[];
  qrImageUrl: string | null;
  printerConnected: boolean;
  fiscalEnabled: boolean;
  /** VAT is set up or already on purchases: only then are «с НДС / без НДС» costs worth telling apart. */
  vatEnabled?: boolean;
}

/** Публичные настройки (реквизиты + включённые способы оплаты) — для всех ролей. */
export function usePublicSettings() {
  return useQuery({
    queryKey: ['settings', 'public'],
    queryFn: async () => (await api.get<PublicSettings>('/settings')).data,
    staleTime: 30_000,
    refetchInterval: 30_000,
  });
}

/** Whether costs need the «с НДС / без НДС» split. Hidden until the settings say so. */
export function useVatEnabled() {
  return usePublicSettings().data?.vatEnabled === true;
}

/** Полные настройки — только владелец. */
export function useAdminSettings() {
  return useQuery({
    queryKey: ['settings', 'admin'],
    queryFn: async () => (await api.get<Settings>('/admin/settings')).data,
  });
}

export function usePaymentSettlementAccounts(enabled: boolean) {
  return useQuery({
    queryKey: ['settings', 'payment-accounts'],
    queryFn: async () => (await api.get<{ id: string; name: string; isDefault: boolean }[]>('/admin/settings/payment-accounts')).data,
    enabled,
  });
}

export function useCashCollectionAccounts() {
  return useQuery({
    queryKey: ['settings', 'collection-accounts'],
    queryFn: async () => (await api.get<{ id: string; name: string; isCollection: boolean }[]>('/admin/settings/collection-accounts')).data,
  });
}

export type SettingsInput = Partial<Omit<Settings, 'id' | 'cafeId' | 'queueDisplayCode' | 'updatedAt' | 'printerConnected' | 'telegramStockBotConfigured'>>;

/** Проверка соединения с ККМ (кнопка в блоке настроек). */
export function useTestFiscalConnection() {
  return useMutation({
    mutationFn: async () => (await api.post<{ ok: boolean }>('/fiscal/test-connection')).data,
  });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: ['settings', 'admin'] });
      const previous = qc.getQueryData<Settings>(['settings', 'admin']);
      if (previous) {
        qc.setQueryData<Settings>(['settings', 'admin'], {
          ...previous,
          ...patch,
          updatedAt: new Date().toISOString(),
        });
      }
      return { previous };
    },
    mutationFn: async (body: SettingsInput) =>
      (await api.patch<Settings>('/admin/settings', body)).data,
    onError: (_error, _patch, context) => {
      if (context?.previous) {
        qc.setQueryData(['settings', 'admin'], context.previous);
      }
    },
    onSuccess: (data) => {
      qc.setQueryData(['settings', 'admin'], data);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['settings'] });
      qc.invalidateQueries({ queryKey: ['admin', 'stats'] });
    },
  });
}
