import { useState } from 'react';
import { Select } from '@/components/Select';
import { View } from '@/components/themed';
import { DateRange, financeStyles } from './components';
import { financeDay } from './format';
import { FINANCE_PRESETS, financePresetFor, financePresetRange, financeRangeCaption, type FinancePreset } from './period';

/**
 * PWA FinancePeriod: period presets + произвольный диапазон.
 * `allFrom` adds «За всё время» from the first financial day; `includeAll` adds it as an empty range.
 */
export function FinancePeriod({ from, to, allFrom, includeAll, onApply, label = 'Период' }: {
  from: string;
  to: string;
  allFrom?: string;
  includeAll?: boolean;
  label?: string;
  onApply: (period: { from: string; to: string }) => void;
}) {
  const today = financeDay();
  const all = allFrom ? { from: allFrom, to: today } : includeAll ? { from: '', to: '' } : undefined;
  const preset = financePresetFor(from, to, today, all);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ from, to });
  const custom = editing || preset === 'custom';
  const options: { value: FinancePreset; label: string; translate?: boolean }[] = [
    ...FINANCE_PRESETS,
    ...(all ? [{ value: 'all' as const, label: 'За всё время' }] : []),
    preset === 'custom' && !editing
      ? { value: 'custom', label: financeRangeCaption(from, to), translate: false }
      : { value: 'custom', label: 'Выбрать период' },
  ];

  function choose(value: FinancePreset) {
    if (value === 'custom') {
      const start = from && to ? { from, to } : financePresetRange('currentMonth', today);
      setDraft(start);
      setEditing(true);
      return;
    }
    setEditing(false);
    onApply(value === 'all' ? all! : financePresetRange(value, today));
  }

  function change(next: { from: string; to: string }) {
    setDraft(next);
    setEditing(true);
    if (next.from && next.to && next.from <= next.to && next.to <= today) onApply(next);
  }

  const range = editing ? draft : { from, to };
  return (
    <View style={financeStyles.stack}>
      <Select title={label} value={custom ? 'custom' : preset} options={options} onChange={choose} />
      {editing ? <DateRange from={range.from} to={range.to} onFrom={(value) => change({ ...range, from: value })}
        onTo={(value) => change({ ...range, to: value })} /> : null}
    </View>
  );
}
