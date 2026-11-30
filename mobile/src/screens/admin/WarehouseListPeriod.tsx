import React, { useState } from 'react';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { ReportPeriodFilter, reportPeriodRange, type ReportPeriodPreset } from './ReportPeriodFilter';

/** PWA useListPeriod: a list period with presets and a range calendar, compared by the Bishkek calendar day. */
export function useWarehouseListPeriod(defaultPeriod: ReportPeriodPreset = 'all', label = 'Период', onChange?: () => void,
  initial?: { preset: ReportPeriodPreset; from?: string; to?: string }) {
  const [state, setState] = useState(() => ({ preset: initial?.preset ?? defaultPeriod, from: initial?.from ?? '', to: initial?.to ?? '' }));
  const today = warehouseLocalTime().date;
  const range = reportPeriodRange(state.preset, today, state.from, state.to);
  function set(next: typeof state) {
    setState(next);
    onChange?.();
  }
  return {
    preset: state.preset,
    active: state.preset !== 'all',
    changed: state.preset !== defaultPeriod,
    range,
    includes(value: string | null | undefined) {
      if (state.preset === 'all') return true;
      if (!value) return false;
      const day = warehouseLocalTime(value).date;
      if (!day) return false;
      return (!range.dateFrom || day >= range.dateFrom) && (!range.dateTo || day <= range.dateTo);
    },
    reset: () => set({ preset: defaultPeriod, from: '', to: '' }),
    select: (preset: ReportPeriodPreset, from = '', to = '') => set({ preset, from, to }),
    filter: <ReportPeriodFilter preset={state.preset} today={today} range={range} label={label} allCaption="За всё время"
      onPreset={(preset) => set({ preset, from: '', to: '' })}
      onRange={(from, to) => set({ preset: 'custom', from, to })} />,
  };
}
