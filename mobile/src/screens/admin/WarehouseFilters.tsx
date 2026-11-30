import React, { Fragment, type ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { colors, radius } from '@/theme';
import { useThemeColor } from '@/theme/runtime';

export type WarehouseFilterPatch = () => void;
export type WarehouseVisibilityFilter = {
  key: string;
  label: string;
  control: ReactNode;
  defaultVisible?: boolean;
  /** Set when the filter narrows the list; hiding it then clears the condition. */
  clear?: WarehouseFilterPatch;
};

function SlidersIcon() {
  const color = useThemeColor()(colors.textPrimary);
  return <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
    <Path d="M3 6h18M3 12h18M3 18h18M8 3v6M16 9v6M10 15v6" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
  </Svg>;
}

function CheckRow({ label, checked, disabled, onToggle }: { label: string; checked: boolean; disabled?: boolean; onToggle: () => void }) {
  return <FastPressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked, disabled }}
    disabled={disabled} onPress={onToggle} style={[styles.option, disabled && styles.disabled]}>
    <View style={[styles.checkbox, checked && styles.checked]}>{checked ? <PwaIcon name="check" size={12} color={colors.white} /> : null}</View>
    <Text style={styles.optionLabel} numberOfLines={1} translate>{label}</Text>
  </FastPressable>;
}

/** The popover shared by column and filter visibility controls (PWA ColumnPopover). */
function CheckPopover({ title, children, onReset }: { title: string; children: ReactNode; onReset: () => void }) {
  return <>
    <Text style={styles.title} translate>{title}</Text>
    <ScrollView style={styles.options} keyboardShouldPersistTaps="handled">{children}</ScrollView>
    <FastPressable accessibilityRole="button" style={styles.reset} onPress={onReset}>
      <PwaIcon name="rotateCcw" size={16} color={colors.textSecondary} />
      <Text style={styles.resetText} translate>Сбросить</Text>
    </FastPressable>
  </>;
}

/** PWA FilterVisibility: a sliders button chooses which filters show; active filters always show. */
export function WarehouseFilters({ view, filters }: { view: string; filters: WarehouseVisibilityFilter[] }) {
  const defaults = filters.filter(({ defaultVisible }) => defaultVisible).map(({ key }) => key);
  const [preferred, save] = useColumnPreference<string>('filters:warehouse-' + view, defaults);
  const visible = filters.filter(({ key, clear }) => clear !== undefined || preferred.includes(key));
  function toggle(filter: WarehouseVisibilityFilter, checked: boolean) {
    save(filters.filter(({ key }) => key === filter.key ? checked : preferred.includes(key)).map(({ key }) => key));
    if (!checked) filter.clear?.();
  }
  function reset() {
    save(defaults);
    filters.forEach(({ defaultVisible, clear }) => { if (!defaultVisible) clear?.(); });
  }
  return <>
    <AnchoredDropdown label="Отображать фильтры" buttonStyle={styles.trigger} width={270} height={Math.min(360, 96 + filters.length * 36)}
      trigger={() => <SlidersIcon />}>
      {() => <CheckPopover title="Отображать фильтры" onReset={reset}>
        {filters.map((filter) => <CheckRow key={filter.key} label={filter.label} checked={visible.includes(filter)}
          onToggle={() => toggle(filter, !visible.includes(filter))} />)}
      </CheckPopover>}
    </AnchoredDropdown>
    {visible.map(({ key, control }) => <Fragment key={key}>{control}</Fragment>)}
  </>;
}

/** PWA ColumnButton + WarehouseColumnSettings: the first column is required. */
export function WarehouseColumnButton<Key extends string>({ columns, available, resetColumns, label, onChange, onReset }: {
  columns: Key[]; available: Key[]; resetColumns: Key[]; label: (key: Key) => string; onChange: (columns: Key[]) => void; onReset?: () => void;
}) {
  const [required] = available;
  return <AnchoredDropdown label="Отображать столбцы" buttonStyle={styles.trigger} width={270} height={Math.min(420, 96 + available.length * 36)}
    trigger={() => <PwaIcon name="columns" size={18} color={colors.textPrimary} />}>
    {() => <CheckPopover title="Отображать столбцы" onReset={() => { onChange(resetColumns); onReset?.(); }}>
      {available.map((key) => <CheckRow key={key} label={label(key)} checked={columns.includes(key)} disabled={key === required}
        onToggle={() => onChange(available.filter((column) => column === key ? !columns.includes(key) : columns.includes(column)))} />)}
    </CheckPopover>}
  </AnchoredDropdown>;
}

/** Saved column order/visibility restricted to what the viewer may see. */
export function visibleWarehouseColumns<Key extends string>(saved: Key[] | undefined, defaults: Key[], available = defaults) {
  if (!saved?.length) return defaults;
  const [required] = available;
  return [required, ...saved.filter((key) => key !== required && available.includes(key))];
}

const styles = StyleSheet.create({
  trigger: { width: 36, height: 36, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card,
    alignItems: 'center', justifyContent: 'center' },
  title: { paddingHorizontal: 10, paddingTop: 8, paddingBottom: 6, fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  options: { flexGrow: 0 },
  option: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 10, borderRadius: radius.sm },
  optionLabel: { flexShrink: 1, color: colors.textPrimary, fontSize: 14 },
  checkbox: { width: 16, height: 16, borderRadius: 3, borderWidth: 1, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  checked: { borderColor: colors.primary, backgroundColor: colors.primary },
  disabled: { opacity: 0.55 },
  reset: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border, marginTop: 4 },
  resetText: { fontSize: 13, color: colors.textSecondary },
});
