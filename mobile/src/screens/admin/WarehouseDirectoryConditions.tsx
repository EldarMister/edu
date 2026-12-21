import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing } from '@/theme';
import {
  directoryAccepts, directoryConditionSummary, directoryOperators, directoryValueless,
  type DirectoryCondition, type DirectoryField, type DirectoryFieldKind,
} from '@/utils/warehouseDirectoryConditions';
import type { WarehouseVisibilityFilter } from './WarehouseFilters';
import { WarehouseToolButton } from './WarehouseUiKit';
import { WarehouseWorkbook } from './WarehouseWorkbook';

export type { DirectoryField } from '@/utils/warehouseDirectoryConditions';

/** PWA ConditionFilter: an operator list (radio) and, for operators that need one, a value field. */
function ConditionFilter({ label, kind, condition, onChange }: {
  label: string; kind: DirectoryFieldKind; condition?: DirectoryCondition; onChange: (next: DirectoryCondition | undefined) => void;
}) {
  const t = useT();
  const operators = directoryOperators[kind];
  const chosen = operators.find((option) => option.value === condition?.op);
  const needsValue = !!chosen && !directoryValueless.includes(chosen.value);
  const summary = directoryConditionSummary(kind, condition, t);
  return <AnchoredDropdown label={label} buttonStyle={[styles.control, chosen && styles.active]} width={260}
    height={Math.min(420, 92 + operators.length * 36)} fit
    trigger={(isOpen) => <>
      <Text style={styles.title} numberOfLines={1}>{t(label)}{summary ? ': ' + summary : ''}</Text>
      {chosen ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Очистить')}: ${t(label)}`} hitSlop={8}
        onPress={() => onChange(undefined)}><PwaIcon name="close" size={12} color={colors.textMuted} /></FastPressable>
        : <View style={isOpen && styles.flipped}><PwaIcon name="chevronDown" size={13} color={colors.textMuted} /></View>}
    </>}>
    {(close) => <View>
      <View style={styles.commands}>
        <FastPressable accessibilityRole="button" style={styles.command} onPress={() => { onChange(undefined); close(); }}>
          <Text style={styles.link} translate>Очистить</Text>
        </FastPressable>
      </View>
      {operators.map((option) => {
        const selected = option.value === condition?.op;
        return <FastPressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked: selected }}
          style={[styles.option, selected && styles.selected]} onPress={() => {
            const keepsValue = !directoryValueless.includes(option.value);
            onChange({ op: option.value, value: keepsValue ? condition?.value ?? '' : '' });
            if (!keepsValue) close();
          }}>
          <View style={[styles.radio, selected && styles.radioOn]} />
          <Text style={styles.optionLabel} translate>{option.label}</Text>
        </FastPressable>;
      })}
      {needsValue ? <TextInput key={condition?.op} autoFocus accessibilityLabel={`${t(label)}, ${t('значение')}`} placeholder={t(label)}
        maxLength={160} keyboardType={kind === 'number' ? 'decimal-pad' : 'default'} value={condition?.value ?? ''} style={styles.input}
        onChangeText={(value) => onChange({ op: condition!.op, value })} onSubmitEditing={close} returnKeyType="done" /> : null}
    </View>}
  </AnchoredDropdown>;
}

/** PWA useDirectoryConditions: one condition filter per field; the result plugs into WarehouseFilters. */
export function useDirectoryConditions<Row>(fields: DirectoryField<Row>[]) {
  const [conditions, setConditions] = useState<Record<string, DirectoryCondition>>({});
  const activeKeys = fields.filter(({ key, kind }) => directoryOperators[kind].some(({ value }) => value === conditions[key]?.op)).map(({ key }) => key);
  const change = (key: string) => (next: DirectoryCondition | undefined) => setConditions((current) => {
    const copy = { ...current };
    if (next) copy[key] = next; else delete copy[key];
    return copy;
  });
  const filters: WarehouseVisibilityFilter[] = fields.map(({ key, label, kind }) => ({
    key, label, defaultVisible: true, clear: activeKeys.includes(key) ? () => change(key)(undefined) : undefined,
    control: <ConditionFilter label={label} kind={kind} condition={conditions[key]} onChange={change(key)} />,
  }));
  return {
    active: activeKeys.length > 0, activeKeys, filters,
    accepts: (row: Row) => directoryAccepts(row, fields, conditions),
    reset: () => setConditions({}),
  };
}

export type DirectoryRegisterField = { key: string; label: string; extra?: boolean; cost?: boolean };
const titles = { suppliers: 'Поставщики', locations: 'Склады', packages: 'Фасовки' } as const;

/**
 * PWA DirectoryRegisterTable: «Столбцы» (checkboxes, «Сбросить по умолчанию», «Применить»; extra columns off by default)
 * and «Экспорт» of the shown rows and columns to xlsx.
 */
export function useDirectoryColumns(view: keyof typeof titles, fields: DirectoryRegisterField[], ids: string[]) {
  const { canAction } = usePermissions();
  const available = fields.filter((field) => !field.cost || canAction('warehouseCosts'));
  const defaults = available.filter((field) => !field.extra).map((field) => field.key);
  const [preference, save] = useColumnPreference<string>('warehouse-directory-' + view, []);
  const chosen = preference.length ? preference : defaults;
  const selected = available.filter((field) => chosen.includes(field.key)).map((field) => field.key);
  const [draft, setDraft] = useState<string[] | null>(null);
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
  const tools = <>
    <WarehouseToolButton icon="columns" label="Отображать столбцы" active={!!draft} onPress={() => setDraft(selected)} />
    {canAction('exportReports') ? <WarehouseWorkbook iconOnly url={`/admin/warehouse/directories/${view}/export.xlsx`}
      filename={titles[view] + '.xlsx'} body={{ ids, columns: selected }} disabled={!ids.length} /> : null}
    {draft ? <BottomSheet visible title={t('Столбцы')} presentation={wide ? 'dialog' : 'bottom'} centerInViewport={wide} hideHandle={wide}
      onClose={() => setDraft(null)} footer={<View style={styles.footer}>
        <Button title="Сбросить по умолчанию" size="md" variant="secondary" onPress={() => setDraft(defaults)} />
        <Button title="Применить" size="md" onPress={() => {
          const keys = available.filter((field) => draft.includes(field.key)).map((field) => field.key);
          save(keys.join(',') === defaults.join(',') ? [] : keys.length ? keys : ['none']);
          setDraft(null);
        }} />
      </View>}>
      <SheetScrollView contentContainerStyle={styles.columns}>
        {available.map((field) => {
          const checked = draft.includes(field.key);
          return <FastPressable key={field.key} accessibilityRole="checkbox" accessibilityState={{ checked }} style={styles.option}
            onPress={() => setDraft(checked ? draft.filter((key) => key !== field.key) : [...draft, field.key])}>
            <View style={[styles.checkbox, checked && styles.checked]}>{checked ? <PwaIcon name="check" size={12} color={colors.white} /> : null}</View>
            <Text style={styles.optionLabel} translate>{field.label}</Text>
          </FastPressable>;
        })}
      </SheetScrollView>
    </BottomSheet> : null}
  </>;
  return { selected, tools };
}

const styles = StyleSheet.create({
  control: { height: 36, maxWidth: 280, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.card,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 9, gap: 6 },
  active: { borderColor: colors.primary },
  title: { flexShrink: 1, fontSize: 14, color: colors.textPrimary },
  flipped: { transform: [{ rotate: '180deg' }] },
  commands: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 5 },
  command: { minHeight: 33, justifyContent: 'center' },
  link: { fontSize: 13, color: colors.primary },
  option: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 7, borderRadius: radius.sm },
  selected: { backgroundColor: colors.primarySoft },
  optionLabel: { flexShrink: 1, color: colors.textPrimary, fontSize: 14 },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: colors.textMuted },
  radioOn: { borderWidth: 5, borderColor: colors.primary },
  input: { height: 36, margin: 5, paddingHorizontal: 9, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    color: colors.textPrimary, fontSize: 14 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  columns: { gap: 2, paddingBottom: spacing.sm },
  checkbox: { width: 16, height: 16, borderRadius: 3, borderWidth: 1, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  checked: { borderColor: colors.primary, backgroundColor: colors.primary },
});
