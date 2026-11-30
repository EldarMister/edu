import React from 'react';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import type { KitchenHistoryRange } from '@/services/api/kitchen';
import { ReportPeriodFilter, reportPeriodRange, type PresetOption, type ReportPeriodPreset } from '@/screens/admin/ReportPeriodFilter';

export { REPORT_PERIODS } from '@/screens/admin/ReportPeriodFilter';
export type PeriodPreset = ReportPeriodPreset;
export type PeriodOption = PresetOption;

export function presetRange(preset: PeriodPreset, today: Date, custom: { from: string; to: string }): { from?: string; to?: string } {
  const { dateFrom, dateTo } = reportPeriodRange(preset, warehouseLocalTime(today).date, custom.from, custom.to);
  return { from: dateFrom, to: dateTo };
}

/**
 * Период истории кухни («Завершённые»/«Отказанные») — PWA useListPeriod('kitchenHistory', 'today').
 */
export function useKitchenHistoryPeriod() {
  const [preset, setPreset] = React.useState<PeriodPreset>('today');
  const [custom, setCustom] = React.useState({ from: '', to: '' });
  const today = new Date();
  const range = presetRange(preset, today, custom);
  const historyRange: KitchenHistoryRange = { from: range.from ?? '2000-01-01', to: range.to ?? warehouseLocalTime(today).date };
  const filter = <PeriodFilter preset={preset} range={range} label="Период" allCaption="За всё время"
    onPreset={(value) => { setPreset(value); setCustom({ from: '', to: '' }); }}
    onRange={(from, to) => { setPreset('custom'); setCustom({ from, to }); }} />;
  return { range: historyRange, filter };
}

export function PeriodFilter({ preset, range, presets, label, allCaption, onPreset, onRange }: {
  preset: PeriodPreset;
  range: { from?: string; to?: string };
  presets?: readonly PeriodOption[];
  label?: string;
  allCaption?: string;
  onPreset: (preset: Exclude<PeriodPreset, 'custom'>) => void;
  onRange: (from: string, to: string) => void;
}) {
  return <ReportPeriodFilter preset={preset} today={warehouseLocalTime().date}
    range={{ dateFrom: range.from, dateTo: range.to }} presets={presets}
    label={label} allCaption={allCaption} onPreset={onPreset} onRange={onRange} />;
}
