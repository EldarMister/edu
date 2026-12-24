import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { API_URL } from '@/config/env';
import type { WaiterOrderPermissions } from '@/lib/order-permissions';
import type { PaymentMethod, ReceiptPrintSettings } from '@/types';

/** «Кто принимает оплату»: официант (по умолчанию) или только касса. */
export type PaymentTaker = 'register' | 'waiter';

export interface PublicSettings {
  receiptAutoPrint?: boolean;
  paymentTaker?: PaymentTaker;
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
  serviceChargeAmount: string;
  /** Costs need the «с НДС / без НДС» split: taxes are on and the cafe has a VAT tax (newer servers). */
  vatEnabled?: boolean;
  useFloorPlan?: boolean;
  roundOrderTotal?: boolean;
  receiptPrintRequestsOnly?: boolean;
  /** The till whose computer prints waiters' requests by itself; null — they wait for a click. Old servers omit it. */
  receiptPrintRegister?: { id: string; number: number; name: string } | null;
  /** Настройки → Заказы → «Гостевая система»: блюда стола записываются на гостей. */
  guestSystem?: boolean;
  /** PWA: the cafe keeps packaging in its warehouse; without it «Упаковать» is not shown. Old servers omit it. */
  hasPackaging?: boolean;
}

export interface Settings extends Partial<ReceiptPrintSettings> {
  receiptAutoPrint?: boolean;
  receiptPrintComment?: boolean;
  receiptPrintTaxTotals?: boolean;
  /** «Кто принимает оплату»; a server older than the setting omits it (the waiters take payment). */
  paymentTaker?: PaymentTaker;
  /** «Гостевая система» на кассе: блюда заказа по гостям стола. */
  guestSystem?: boolean;
  workShiftApprovalRequired?: boolean;
  /** Employees start a shift only within `workShiftGeoRadius` metres of the cafe's coordinates (qrGeoLat / qrGeoLng). Old servers omit both. */
  workShiftGeoEnabled?: boolean;
  workShiftGeoRadius?: number;
  receiptLogoData?: string | null;
  /** The receipt carries a logo: its own one or, without it, the general one. Old servers omit it. */
  receiptPrintLogo?: boolean;
  /** The general logo: for the receipt and every app that has no logo of its own. Old servers omit it. */
  logoData?: string | null;
  receiptPrintRequestsOnly?: boolean;
  /** The till whose computer prints waiters' requests by itself (owner only). Old servers omit it. */
  receiptPrintRegisterId?: string | null;
  roundOrderTotal?: boolean;
  taxesEnabled?: boolean;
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
  serviceChargeAmount: string;
  language: 'ru' | 'ky';
  payQr: boolean;
  payCash: boolean;
  payCard: boolean;
  cardProcessingFeeRate?: number;
  qrProcessingFeeRate?: number;
  cardSettlementAccountId?: string | null;
  qrSettlementAccountId?: string | null;
  cashCollectionAccountId?: string | null;
  qrImageUrl: string | null;
  printerConnected: boolean;
  queueDisplayEnabled: boolean;
  queueDisplayMode: 'table' | 'number';
  queueDisplayCode: string | null;
  qrGeoEnabled: boolean;
  qrGeoLat: number | null;
  qrGeoLng: number | null;
  qrGeoRadius: number;
  fiscalProvider: string | null;
  fiscalEkassaApiKey: string | null;
  fiscalEkassaUrl: string | null;
  fiscalEkassaInn: string | null;
  fiscalYakassaApiKey: string | null;
  fiscalYakassaUrl: string | null;
  updatedAt: string;
}

export type SettingsInput = Partial<
  Omit<Settings, 'id' | 'cafeId' | 'queueDisplayCode' | 'updatedAt' | 'printerConnected' | 'serviceChargeAmount'>
> & {
  serviceChargeAmount?: number;
};

/** QR из настроек → пригодный для <Image source>. */
export function resolveQrSrc(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith('data:') || value.startsWith('http')) return value;
  return `${API_URL}/api${value.startsWith('/') ? value : `/${value}`}`;
}

export function usePublicSettings() {
  return useQuery({
    queryKey: ['settings', 'public'],
    queryFn: async () => (await api.get<PublicSettings>('/settings')).data,
    staleTime: 30_000,
    refetchInterval: 30_000,
  });
}

/** Полные настройки — только владелец. */
export function useAdminSettings() {
  return useQuery({
    queryKey: ['settings', 'admin'],
    queryFn: async () => (await api.get<Settings>('/admin/settings')).data,
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

/** Счета для зачисления безналичных оплат (владелец). */
export function usePaymentSettlementAccounts(enabled: boolean) {
  return useQuery({
    queryKey: ['settings', 'payment-accounts'],
    queryFn: async () => (await api.get<{ id: string; name: string; isDefault: boolean }[]>('/admin/settings/payment-accounts')).data,
    enabled,
  });
}

/** Наличные счета для инкассации кассовой смены. */
export function useCashCollectionAccounts(enabled = true) {
  return useQuery({
    queryKey: ['settings', 'collection-accounts'],
    queryFn: async () => (await api.get<{ id: string; name: string; isCollection: boolean }[]>('/admin/settings/collection-accounts')).data,
    enabled,
  });
}

/** Проверка соединения с ККМ. */
export function useTestFiscalConnection() {
  return useMutation({
    mutationFn: async () => (await api.post<{ ok: boolean }>('/fiscal/test-connection')).data,
  });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    onMutate: async (patch: SettingsInput) => {
      await qc.cancelQueries({ queryKey: ['settings', 'admin'] });
      const previous = qc.getQueryData<Settings>(['settings', 'admin']);
      if (previous) {
        const { serviceChargeAmount, ...restPatch } = patch;
        qc.setQueryData<Settings>(['settings', 'admin'], {
          ...previous,
          ...restPatch,
          ...(serviceChargeAmount !== undefined ? { serviceChargeAmount: String(serviceChargeAmount) } : {}),
          updatedAt: new Date().toISOString(),
        });
      }
      return { previous };
    },
    mutationFn: async (body: SettingsInput) => (await api.patch<Settings>('/admin/settings', body)).data,
    onError: (_error, _patch, context) => {
      if (context?.previous) qc.setQueryData(['settings', 'admin'], context.previous);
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
