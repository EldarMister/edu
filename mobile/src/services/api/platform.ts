import axios from 'axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_URL } from '@/config/env';
import { usePlatformAuth } from '@/store/platformAuth';
import type { BillingInvoice, BillingOverview, BillingPayment, Ownership, PlanState } from './billing';

/** Отдельный axios для платформы — со своим токеном супер-админа. */
export const platformApi = axios.create({ baseURL: `${API_URL}/api`, headers: { 'Content-Type': 'application/json' }, timeout: 20000 });

platformApi.interceptors.request.use((config) => {
  const token = usePlatformAuth.getState().token;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

platformApi.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err?.response?.status === 401 && err.config?.headers?.Authorization === `Bearer ${usePlatformAuth.getState().token}`) usePlatformAuth.getState().logout();
    return Promise.reject(err);
  },
);

export type CafeStatus = 'active' | 'suspended';

export interface PlatformCafe {
  id: string;
  name: string;
  status: CafeStatus;
  paidUntil: string | null;
  suspendedAt: string | null;
  suspendedReason: string | null;
  createdAt: string;
  staffCount: number;
  ordersCount: number;
  /** The tariff and unpaid invoices; a server without the billing module does not send them. */
  ownership?: Ownership;
  planName?: string;
  planPrice?: string;
  planState?: PlanState;
  trialEndsAt?: string | null;
  pendingInvoices?: { count: number; total: string };
}

export interface AppHealth {
  status: 'ok' | 'warning' | 'degraded';
  env: string;
  commit: string | null;
  time: string;
  database: 'ok' | 'error';
  migrations: { localCount: number; appliedCount: number; behind: boolean; failed: string[]; latestApplied: string | null };
  error?: string;
}

export interface AppMemory {
  uptimeSec: number;
  rssMb: number;
  heapUsedMb: number;
  heapTotalMb: number;
}

const cafesKey = ['platform', 'cafes'] as const;

export function usePlatformLogin() {
  return useMutation({
    mutationFn: async (body: { login: string; password: string }) =>
      (await platformApi.post<{ accessToken: string; admin: { id: string; login: string; name: string } }>(
        '/platform/auth/login',
        body,
      )).data,
  });
}

export function useCafes() {
  return useQuery({
    queryKey: cafesKey,
    queryFn: async () => (await platformApi.get<PlatformCafe[]>('/platform/cafes')).data,
    refetchInterval: 30_000,
  });
}

export function useCreateCafe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { cafeName: string; ownerName: string; ownerPhone: string; ownerPassword: string }) =>
      (await platformApi.post('/platform/cafes', body)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: cafesKey }),
  });
}

export function useSuspendCafe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason?: string }) =>
      (await platformApi.post(`/platform/cafes/${id}/suspend`, { reason })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: cafesKey }),
  });
}

export function useResumeCafe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await platformApi.post(`/platform/cafes/${id}/resume`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: cafesKey }),
  });
}

export function useUpdateSubscription() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, paidUntil }: { id: string; paidUntil: string | null }) =>
      (await platformApi.patch(`/platform/cafes/${id}/subscription`, { paidUntil })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: cafesKey }),
  });
}

export type CleanupScope = 'orders' | 'menu' | 'warehouse';

export interface CafeStaff {
  id: string;
  name: string;
  phone: string;
  role: string;
  isActive: boolean;
}

export function useCleanupCafe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, scopes }: { id: string; scopes: CleanupScope[] }) =>
      (await platformApi.post(`/platform/cafes/${id}/cleanup`, { scopes })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: cafesKey }),
  });
}

export function useDeleteCafe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, confirmName }: { id: string; confirmName: string }) =>
      (await platformApi.delete(`/platform/cafes/${id}`, { data: { confirmName } })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: cafesKey }),
  });
}

export function useCafeStaff(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['platform', 'staff', id],
    queryFn: async () => (await platformApi.get<CafeStaff[]>(`/platform/cafes/${id}/staff`)).data,
    enabled,
  });
}

export function useSetStaffActive(cafeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, isActive }: { userId: string; isActive: boolean }) =>
      (await platformApi.patch(`/platform/cafes/${cafeId}/staff/${userId}`, { isActive })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform', 'staff', cafeId] }),
  });
}

export function useDeleteStaff(cafeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      (await platformApi.delete(`/platform/cafes/${cafeId}/staff/${userId}`)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['platform', 'staff', cafeId] });
      qc.invalidateQueries({ queryKey: cafesKey });
    },
  });
}

export function useHealth() {
  return useQuery({
    queryKey: ['platform', 'health'],
    queryFn: async () => (await platformApi.get<AppHealth>('/health')).data,
    refetchInterval: 15_000,
  });
}

export function useMemory() {
  return useQuery({
    queryKey: ['platform', 'memory'],
    queryFn: async () => (await platformApi.get<AppMemory>('/health/memory')).data,
    refetchInterval: 15_000,
  });
}

export type AppPlatform = 'ios' | 'android';
export interface AppRelease {
  platform: AppPlatform;
  latestVersion: string | null;
  minVersion: string | null;
  storeUrl: string | null;
  notes: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
  defaultStoreUrl: string;
  store: { version: string; url: string | null; checkedAt: string } | null;
}
export type AppReleaseForm = { latestVersion: string; minVersion: string; storeUrl: string; notes: string };

const appReleasesKey = ['platform', 'app-releases'] as const;

/** Версии мобильного приложения: по ним приложение предлагает обновиться или не пускает работать на старой версии. */
export function useAppReleases() {
  return useQuery({
    queryKey: appReleasesKey,
    queryFn: async () => (await platformApi.get<AppRelease[]>('/platform/app-releases')).data,
  });
}

export function useSaveAppRelease(platform: AppPlatform) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (form: AppReleaseForm) => (await platformApi.put<AppRelease>(`/platform/app-releases/${platform}`, form)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: appReleasesKey }),
  });
}

// ---------- Оплата подписки ----------

export interface PlatformCafeBilling extends BillingOverview {
  /** Все счета кафе, включая отменённые. */
  invoices: BillingInvoice[];
}

export interface PlatformBillingProduct {
  id: string;
  code: string;
  name: string;
  description: string | null;
  appKey: string | null;
  priceMonthly: string;
  trialDays: number;
  isAvailable: boolean;
  sortOrder: number;
  cafesWithSettings: number;
}

export type PlatformBillingSettings = BillingPayment;

const billingKey = (cafeId: string) => ['platform', 'billing', cafeId] as const;
const catalogKey = ['platform', 'billing', 'catalog'] as const;
const billingSettingsKey = ['platform', 'billing', 'settings'] as const;

export function useCafeBilling(cafeId: string) {
  return useQuery({
    queryKey: billingKey(cafeId),
    queryFn: async () => (await platformApi.get<PlatformCafeBilling>(`/platform/cafes/${cafeId}/billing`)).data,
  });
}

/** Действия с тарифом, продуктами и счетами кафе; после каждого перечитываются карточка и список кафе. */
export function useCafeBillingActions(cafeId: string) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: billingKey(cafeId) });
    void qc.invalidateQueries({ queryKey: cafesKey });
  };
  const setBilling = (data: PlatformCafeBilling) => {
    qc.setQueryData(billingKey(cafeId), data);
    void qc.invalidateQueries({ queryKey: cafesKey });
  };
  return {
    plan: useMutation({
      mutationFn: async (body: { ownership?: Ownership; planName?: string; planPrice?: number; trialEndsAt?: string | null }) =>
        (await platformApi.patch<PlatformCafeBilling>(`/platform/cafes/${cafeId}/billing/plan`, body)).data,
      onSuccess: setBilling,
    }),
    product: useMutation({
      mutationFn: async ({ productId, ...body }: { productId: string; status?: 'trial' | 'active' | 'disabled'; priceMonthly?: number | null; trialEndsAt?: string | null }) =>
        (await platformApi.put<PlatformCafeBilling>(`/platform/cafes/${cafeId}/billing/products/${productId}`, body)).data,
      onSuccess: setBilling,
    }),
    resetProduct: useMutation({
      mutationFn: async (productId: string) =>
        (await platformApi.delete<PlatformCafeBilling>(`/platform/cafes/${cafeId}/billing/products/${productId}`)).data,
      onSuccess: setBilling,
    }),
    createInvoice: useMutation({
      mutationFn: async (body: { months: number; dueDate?: string; comment?: string; customTitle?: string; customAmount?: number }) =>
        (await platformApi.post<BillingInvoice>(`/platform/cafes/${cafeId}/billing/invoices`, body)).data,
      onSuccess: refresh,
    }),
    pay: useMutation({
      mutationFn: async ({ invoiceId, ...body }: { invoiceId: string; paidAt?: string; note?: string }) =>
        (await platformApi.post<BillingInvoice>(`/platform/billing/invoices/${invoiceId}/pay`, body)).data,
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: async (invoiceId: string) =>
        (await platformApi.post<BillingInvoice>(`/platform/billing/invoices/${invoiceId}/cancel`)).data,
      onSuccess: refresh,
    }),
  };
}

export function useBillingCatalog() {
  return useQuery({
    queryKey: catalogKey,
    queryFn: async () => (await platformApi.get<PlatformBillingProduct[]>('/platform/billing/products')).data,
  });
}

export function useBillingCatalogActions() {
  const qc = useQueryClient();
  const onSuccess = (data: PlatformBillingProduct[]) => {
    qc.setQueryData(catalogKey, data);
    void qc.invalidateQueries({ queryKey: ['platform', 'billing'] });
  };
  return {
    create: useMutation({
      mutationFn: async (body: { code: string; name: string; description?: string; priceMonthly?: number; trialDays?: number; isAvailable?: boolean }) =>
        (await platformApi.post<PlatformBillingProduct[]>('/platform/billing/products', body)).data,
      onSuccess,
    }),
    update: useMutation({
      mutationFn: async ({ id, ...body }: { id: string; name?: string; description?: string | null; priceMonthly?: number; trialDays?: number; isAvailable?: boolean }) =>
        (await platformApi.patch<PlatformBillingProduct[]>(`/platform/billing/products/${id}`, body)).data,
      onSuccess,
    }),
  };
}

export function usePlatformBillingSettings() {
  return useQuery({
    queryKey: billingSettingsKey,
    queryFn: async () => (await platformApi.get<PlatformBillingSettings>('/platform/billing/settings')).data,
  });
}

export function useUpdatePlatformBillingSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Partial<PlatformBillingSettings>) =>
      (await platformApi.put<PlatformBillingSettings>('/platform/billing/settings', body)).data,
    onSuccess: (data) => qc.setQueryData(billingSettingsKey, data),
  });
}

// ---------- EDU AI ----------

export interface AiModelPrice { input: number; cachedInput: number; cacheWrite?: number; output: number }
export interface AiTariff {
  modelPrices: Record<string, AiModelPrice>;
  usdRate: number;
  marginPercent: number;
  actionsPerMonth: number;
  trialActions: number;
  actionCostUsd: number;
  autoPrice: boolean;
  proActionsPerMonth?: number;
  proPriceMonthly?: number | null;
}
export interface AiOverview {
  tariff: AiTariff;
  rates?: { auto: boolean; rateAt: string | null; pricesAt: string | null; rateDate: string | null; errors: string[] };
  models: { main: string; invoiceFallback: string; keyConfigured?: boolean };
  product: { id: string; isAvailable: boolean; trialDays: number; price: string };
  pro?: { actionsPerMonth: number; price: number; recommendedPrice: number; monthlyCostUsd: number; spendCapUsd: number };
  last30Days: {
    actions: number;
    costUsd: number;
    averageActionCostUsd: number | null;
    models: { model: string; purpose: string; calls: number; inputTokens: number; cachedInputTokens: number; outputTokens: number; costUsd: number }[];
    cafes: { cafeId: string; name: string; actions: number; modelCalls: number; costUsd: number; costSom: number }[];
  };
}
export type AiTariffUpdate = Partial<AiTariff> & { autoRates?: boolean };

const aiKey = ['platform', 'ai'] as const;

export function usePlatformAi() {
  return useQuery({ queryKey: aiKey, queryFn: async () => (await platformApi.get<AiOverview>('/platform/ai')).data });
}

/** Saving the tariff and refreshing the rates may change the price of EDU AI in the catalogue. */
export function usePlatformAiActions() {
  const qc = useQueryClient();
  const onSuccess = (data: AiOverview) => {
    qc.setQueryData(aiKey, data);
    void qc.invalidateQueries({ queryKey: ['platform', 'billing'] });
  };
  return {
    save: useMutation({
      mutationFn: async (body: AiTariffUpdate) => (await platformApi.put<AiOverview>('/platform/ai/tariff', body)).data,
      onSuccess,
    }),
    refresh: useMutation({
      mutationFn: async () => (await platformApi.post<AiOverview>('/platform/ai/rates/refresh')).data,
      onSuccess,
    }),
  };
}
