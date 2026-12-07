import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { PeriodPreset } from './warehouse/ReportPeriodFilter';
import { warehouseDay, warehousePeriodRange } from './warehouse/warehouse-period';

export type OverviewQuery = { from?: string; to?: string };

export type OverviewAmount = {
  value: number;
  partial: boolean;
};

export type OverviewTotals = {
  revenue: {
    receipts: number;
    products: number;
    delivery: number;
    service: number;
    otherIncome: number | null;
    income: number | null;
  };
  checks: number;
  avgCheck: number;
  itemsSold: number;
  discounts: number;
  refunds: { amount: number; checks: number };
  salesCost: OverviewAmount | null;
  salesTax: number;
  salesProfit: OverviewAmount | null;
  stockLosses: (OverviewAmount & { inventory: number; writeoffs: number }) | null;
  expenses: OverviewAmount | null;
  netProfit: OverviewAmount | null;
};

export type OverviewDayPoint = ({ date: string } | { week: string }) & {
  revenue: number;
  checks: number;
  avgCheck: number;
  salesProfit: number | null;
};

export type OverviewWeekdayPoint = {
  weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  days: number;
  revenue: number;
  checks: number;
};

export type OverviewHourPoint = {
  hour: number;
  revenue: number;
  checks: number;
};

export type OverviewSeries = {
  days: OverviewDayPoint[];
  weekdays: OverviewWeekdayPoint[];
  hours: OverviewHourPoint[];
};

export type OverviewPayment = {
  method: 'cash' | 'card' | 'qr' | 'other';
  amount: number;
  checks: number;
};

export type OverviewTopProduct = {
  key: string;
  dishId: string | null;
  variantId: string | null;
  name: string;
  category: string;
  quantity: number;
  revenue: number;
  cost: OverviewAmount | null;
  profit: OverviewAmount | null;
};

export type OverviewUnsoldItem = {
  dishId: string;
  name: string;
  category: string;
  kind: 'recipe' | 'goods' | 'set';
};

type OverviewDateRange = { from: string; to: string; days: number };

export type StatisticsOverview = {
  range: OverviewDateRange & { allTime: boolean };
  previousRange: (OverviewDateRange & { cutAt: string | null }) | null;
  access: { costs: boolean; profitLoss: boolean };
  totals: OverviewTotals;
  previous: OverviewTotals | null;
  series: OverviewSeries;
  payments: OverviewPayment[];
  topProducts: OverviewTopProduct[];
  unsold: { count: number; items: OverviewUnsoldItem[] };
};

export function overviewPeriodQuery(preset: PeriodPreset, today: Date, customFrom: string, customTo: string): OverviewQuery {
  const { dateFrom, dateTo } = warehousePeriodRange(preset, warehouseDay(today), customFrom, customTo);
  return { ...(dateFrom !== undefined && { from: dateFrom }), ...(dateTo !== undefined && { to: dateTo }) };
}

export function overviewDelta(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (current == null || previous == null || previous === 0) return null;
  // Use the magnitude of the baseline so that a shrinking loss is an improvement.
  return (current - previous) / Math.abs(previous) * 100;
}

export function useStatisticsOverview(query: OverviewQuery, enabled = true) {
  return useQuery({
    queryKey: ['admin', 'stats', 'overview', query],
    queryFn: async ({ signal }) => (await api.get<StatisticsOverview>('/admin/statistics/overview', { params: query, signal })).data,
    enabled,
  });
}
