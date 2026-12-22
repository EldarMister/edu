import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing } from '@/theme';
import {
  directoryAccepts, directoryOperators, directoryValueless, type DirectoryCondition, type DirectoryField,
} from '@/utils/warehouseDirectoryConditions';
import { ConditionFilter } from './FilterDropdown';
import { WarehouseToolButton } from './WarehouseUiKit';
import { WarehouseWorkbook } from './WarehouseWorkbook';

export type { DirectoryField } from '@/utils/warehouseDirectoryConditions';

/** PWA useDirectoryConditions: a condition filter per field; `controls` is the row of filter buttons. */
export function useDirectoryConditions<Row>(fields: DirectoryField<Row>[]) {
  const [conditions, setConditions] = useState<Record<string, DirectoryCondition>>({});
  const activeKeys = fields.filter(({ key, kind }) => directoryOperators[kind].some(({ value }) => value === conditions[key]?.op)).map(({ key }) => key);
  const controls = fields.map(({ key, label, kind }) => <ConditionFilter key={key} label={label} numeric={kind === 'number'}
    operator={conditions[key]?.op ?? ''} value={conditions[key]?.value ?? ''} operators={directoryOperators[kind]} valueless={directoryValueless}
    onChange={(op, value) => setConditions((current) => ({ ...current, [key]: { op, value } }))} />);
  return { active: activeKeys.length > 0, activeKeys, controls, accepts: (row: Row) => directoryAccepts(row, fields, conditions) };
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
  option: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 7, borderRadius: radius.sm },
  optionLabel: { flexShrink: 1, color: colors.textPrimary, fontSize: 14 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  columns: { gap: 2, paddingBottom: spacing.sm },
  checkbox: { width: 16, height: 16, borderRadius: 3, borderWidth: 1, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  checked: { borderColor: colors.primary, backgroundColor: colors.primary },
});
