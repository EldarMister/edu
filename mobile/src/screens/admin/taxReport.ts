import type { TaxReportRow } from '@/services/api/taxes';
import { TAX_REPORT_LABELS, TAX_TYPE_LABELS } from '@/services/api/taxes';
import { balanceMoney } from '@/utils/warehouseBalance';
import { mediumDay } from './statisticsAbc';

/** Pure parts of PWA settings/TaxPages TaxReportPage: the row texts, the totals and the print caption. */
export const TAX_ALL_OPERATIONS = 'Все операции';
export const TAX_TOTAL_LABEL = 'Итого по строкам отчёта';

/** PWA lib/format taxRateLabel: «12%», «0,5%». */
export const taxRate = (rate: number | string) => `${Number(rate).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;

/** Name, rate, type, operation, sales and tax; the «без налога» line has no rate or type, the summary line covers every operation. */
export function taxReportCells(row: TaxReportRow) {
  return [row.name, row.rate == null ? '—' : taxRate(row.rate), row.type == null ? '—' : TAX_TYPE_LABELS[row.type],
    row.kind === 'all' ? TAX_ALL_OPERATIONS : TAX_REPORT_LABELS[row.operation ?? row.kind],
    balanceMoney(Number(row.salesAmount)), balanceMoney(Number(row.amount))];
}

/** Sums the decimal strings in tiyin so the totals do not drift (the PWA uses Decimal). */
const tiyin = (value: string) => Math.round(Number(value) * 100);

export function taxReportTotals(rows: readonly TaxReportRow[]) {
  if (!rows.length) return undefined;
  const sales = rows.reduce((sum, row) => sum + tiyin(row.salesAmount), 0);
  const tax = rows.reduce((sum, row) => sum + tiyin(row.amount), 0);
  return [balanceMoney(sales / 100), balanceMoney(tax / 100)];
}

/** PWA taxReportPeriod: «За всё время», one day or a range of days. */
export function taxReportPeriod(from?: string, to?: string) {
  if (!from || !to) return 'За всё время';
  return from === to ? mediumDay(from) : `${mediumDay(from)} — ${mediumDay(to)}`;
}

/** The printed caption: the period, the operation and the search. */
export function taxReportCaption(from: string | undefined, to: string | undefined, kind: string, search: string) {
  const operation = TAX_REPORT_LABELS[kind as keyof typeof TAX_REPORT_LABELS] ?? TAX_ALL_OPERATIONS;
  return [taxReportPeriod(from, to), operation, search && `Поиск «${search}»`].filter(Boolean).join(' · ');
}
