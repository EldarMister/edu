// Port of PWA features/settings/billing/billing-api.ts: «Настройки → Оплата подписки» (только владелец).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** subscription — платит каждый месяц за тариф и платные доп. продукты; lifetime — только за платные доп. продукты. */
export type Ownership = 'subscription' | 'lifetime';
export type PlanState = 'lifetime' | 'trial' | 'trial_ended' | 'active' | 'expired' | 'suspended';
export type ProductState = 'trial' | 'trial_ended' | 'active' | 'disabled' | 'not_connected' | 'soon';
export type InvoiceStatus = 'pending' | 'paid' | 'cancelled';

export interface BillingInvoiceLine {
  id: string;
  kind: 'plan' | 'product' | 'custom';
  title: string;
  months: number;
  unitPrice: string;
  amount: string;
}

export interface BillingInvoice {
  id: string;
  number: number;
  status: InvoiceStatus;
  overdue: boolean;
  issuedAt: string;
  dueDate: string;
  periodStart: string;
  periodEnd: string;
  total: string;
  comment: string | null;
  paidAt: string | null;
  paymentNote: string | null;
  cancelledAt: string | null;
  lines: BillingInvoiceLine[];
}

export interface BillingProduct {
  id: string;
  code: string;
  name: string;
  description: string | null;
  appKey: string | null;
  isAvailable: boolean;
  trialDays: number;
  catalogPrice: string;
  customPrice: string | null;
  /** Цена для этого кафе в месяц: своя или из каталога. */
  price: string;
  free: boolean;
  state: ProductState;
  connected: boolean;
  billable: boolean;
  trialEndsAt: string | null;
  paidUntil: string | null;
  overridden: boolean;
}

/** Реквизиты для оплаты счетов — заполняет супер-админ. */
export interface BillingPayment {
  recipientName: string | null;
  recipientInn: string | null;
  bankName: string | null;
  bankBik: string | null;
  bankAccount: string | null;
  qrImage: string | null;
  managerName: string | null;
  managerPhone: string | null;
  paymentNote: string | null;
  dueDays: number;
}

/** Плательщик в счетах — заполняет владелец на вкладке «Настройки». */
export interface BillingPayer {
  name: string | null;
  inn: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
}

export interface BillingOverview {
  cafe: { id: string; name: string; status: 'active' | 'suspended'; suspendedReason: string | null };
  ownership: Ownership;
  plan: {
    product: string;
    name: string;
    /** null у лицензии навсегда: основной тариф не оплачивается. */
    price: string | null;
    state: PlanState;
    trialEndsAt: string | null;
    paidUntil: string | null;
  };
  products: BillingProduct[];
  monthlyTotal: string;
  nextInvoice: { periodStart: string; periodEnd: string; total: string; lines: Omit<BillingInvoiceLine, 'id'>[] };
  currentInvoice: BillingInvoice | null;
  pendingCount: number;
  pendingTotal: string;
  payer: BillingPayer;
  payment: BillingPayment;
}

const overviewKey = ['billing', 'overview'] as const;
const invoicesKey = ['billing', 'invoices'] as const;

/** A server older than the billing module answers 404: the page shows the PWA load error instead of crashing. */
export function useBillingOverview(enabled = true) {
  return useQuery({
    queryKey: overviewKey,
    enabled,
    queryFn: async () => (await api.get<BillingOverview>('/billing/overview')).data,
  });
}

export function useBillingInvoices(enabled = true) {
  return useQuery({
    queryKey: invoicesKey,
    enabled,
    queryFn: async () => (await api.get<BillingInvoice[]>('/billing/invoices')).data,
  });
}

export function useUpdateBillingPayer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payer: BillingPayer) => (await api.patch<BillingPayer>('/billing/payer', payer)).data,
    onSuccess: (payer) => {
      qc.setQueryData<BillingOverview>(overviewKey, (current) => (current ? { ...current, payer } : current));
    },
  });
}
