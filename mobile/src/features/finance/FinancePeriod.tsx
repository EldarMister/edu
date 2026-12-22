import { ReportPeriodFilter, REPORT_PERIODS, reportPeriodRange, type ReportPeriodPreset } from '@/screens/admin/ReportPeriodFilter';
import { financeDay } from './format';

/** PWA FinancePeriod: the range calendar of the reports. `allFrom` adds «За всё время» from the first financial day. */
export function FinancePeriod({ from, to, allFrom, onApply }: {
  from: string;
  to: string;
  allFrom?: string;
  onApply: (period: { from: string; to: string }) => void;
}) {
  const today = financeDay();
  const rangeOf = (preset: ReportPeriodPreset) => preset === 'all' && allFrom ? { dateFrom: allFrom, dateTo: today }
    : reportPeriodRange(preset, today, from, to);
  const preset = REPORT_PERIODS.find(({ value }) => {
    const { dateFrom, dateTo } = rangeOf(value);
    return dateFrom === from && dateTo === to;
  })?.value ?? 'custom';
  return <ReportPeriodFilter preset={preset} label="Период" today={today} range={rangeOf('custom')} includeAll={!!allFrom}
    allCaption="За всё время" onRange={(start, end) => onApply({ from: start, to: end })}
    onPreset={(selection) => {
      const { dateFrom, dateTo } = rangeOf(selection);
      if (dateFrom && dateTo) onApply({ from: dateFrom, to: dateTo });
    }} />;
}
