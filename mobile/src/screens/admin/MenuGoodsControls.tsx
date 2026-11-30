// Port of PWA features/admin/pages/MenuGoodsControls.tsx: goods columns, list filters, export and «+ Фильтр».
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { colors, spacing } from '@/theme';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { shareWorkbook } from '@/services/api/menuWorkspace';
import type { AdminGood } from '@/services/api/admin';
import { effectiveMenuTaxId } from './MenuTaxSelect';
import { WarehouseMultiSelect } from './WarehouseMultiSelect';
import { ColumnSettingsSheet, ToolIconButton, visibleColumns } from './MenuWorkspaceUi';

export const menuGoodsColumns = {
  name: { label: 'Название', width: 250 },
  category: { label: 'Категория', width: 140 },
  price: { label: 'Цена', width: 125, right: true },
  station: { label: 'Цех', width: 140 },
  unit: { label: 'Ед. измерения', width: 130 },
  weighted: { label: 'Весовой товар', width: 140 },
  availability: { label: 'Доступность', width: 150 },
  tax: { label: 'Налог', width: 165 },
};
export type MenuGoodsColumn = keyof typeof menuGoodsColumns;
const goodsColumnOptions = Object.keys(menuGoodsColumns) as MenuGoodsColumn[];
const goodsDefaults: MenuGoodsColumn[] = ['name', 'category', 'price'];

export const initialMenuFilters = {
  search: '', categories: [] as string[], stations: [] as string[], availability: '',
  goodsName: '', goodsUnits: [] as string[], goodsWeighted: '', tax: '',
};
export type MenuFilters = typeof initialMenuFilters;
export type MenuSort = { nameSort: 'asc' | 'desc'; taxSort: '' | 'asc' | 'desc' };

export function filterMenuGoods(items: AdminGood[], filters: MenuFilters) {
  const search = filters.search.trim().toLocaleLowerCase();
  const name = filters.goodsName.trim().toLocaleLowerCase();
  return items.filter((item) => {
    const itemName = item.name.toLocaleLowerCase();
    return (!search || itemName.includes(search)) && (!name || itemName.includes(name))
      && (!filters.categories.length || filters.categories.includes(item.categoryId))
      && (!filters.stations.length || filters.stations.includes(item.goodsStation))
      && (!filters.goodsUnits.length || item.goodsUnits.some((unit) => filters.goodsUnits.includes(unit)))
      && (!filters.tax || (effectiveMenuTaxId(item) ?? 'none') === filters.tax)
      && (!filters.goodsWeighted || !!item.isWeighted === (filters.goodsWeighted === 'yes'))
      && (!filters.availability || (item.isAvailable && item.isActive) === (filters.availability === 'visible'));
  });
}

export function useMenuGoodsColumns() {
  const [saved, save] = useColumnPreference<MenuGoodsColumn>('menu-goods', []);
  return { columns: visibleColumns(saved, goodsDefaults, goodsColumnOptions), saveColumns: save };
}

export function goodsWorkbookUrl(columns: MenuGoodsColumn[], filters: MenuFilters, sort: MenuSort) {
  const params = new URLSearchParams({ columns: columns.join(','), sort: sort.nameSort });
  if (sort.taxSort) params.set('taxSort', sort.taxSort);
  const values = { search: filters.search, name: filters.goodsName, weighted: filters.goodsWeighted,
    availability: filters.availability, tax: filters.tax };
  for (const [key, value] of Object.entries(values)) if (value.trim()) params.set(key, value.trim());
  filters.categories.forEach((value) => params.append('categories', value));
  filters.stations.forEach((value) => params.append('stations', value));
  filters.goodsUnits.forEach((value) => params.append('units', value));
  return '/admin/menu/goods/export.xlsx?' + params.toString();
}

export function MenuGoodsActions({ filters, sort, columns, saveColumns, ready, canExport }: {
  filters: MenuFilters; sort: MenuSort; columns: MenuGoodsColumn[]; saveColumns: (columns: MenuGoodsColumn[]) => void;
  ready: boolean; canExport: boolean;
}) {
  const push = useNotifications((state) => state.push);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  async function exportGoods() {
    if (!canExport || exporting) return;
    setExporting(true);
    try { await shareWorkbook(goodsWorkbookUrl(columns, filters, sort), 'Товары.xlsx'); }
    catch (failure) { push({ message: apiError(failure), type: 'error', at: new Date().toISOString() }); }
    finally { setExporting(false); }
  }
  return <>
    <ToolIconButton icon="columns" label="Столбцы" active={columnsOpen} onPress={() => setColumnsOpen(true)} />
    {canExport ? <ToolIconButton icon="export" label={exporting ? 'Выгрузка…' : 'Экспорт'} loading={exporting}
      disabled={!ready} onPress={() => void exportGoods()} /> : null}
    {columnsOpen ? <ColumnSettingsSheet columns={columns} available={goodsColumnOptions} resetColumns={goodsDefaults}
      label={(key) => menuGoodsColumns[key].label} onClose={() => setColumnsOpen(false)}
      onChange={(selected) => saveColumns(selected)} /> : null}
  </>;
}

type AdditionalField = 'goodsName' | 'goodsWeighted' | 'goodsUnits' | 'availability' | 'tax';
const fieldLabels: Record<AdditionalField, string> = {
  goodsName: 'Название', goodsWeighted: 'Весовой товар', goodsUnits: 'Ед. измерения', availability: 'Доступность', tax: 'Налог',
};
const goodsFields: AdditionalField[] = ['goodsName', 'goodsWeighted', 'goodsUnits', 'availability', 'tax'];
type Option = { value: string; label: string; translate?: boolean };

export function MenuAdditionalFilters({ filters, update, goods, units, taxes }: {
  filters: MenuFilters; update: (patch: Partial<MenuFilters>) => void; goods: boolean; units: Option[]; taxes: Option[];
}) {
  const [editing, setEditing] = useState(false);
  const [field, setField] = useState<AdditionalField | ''>('');
  const allowed: AdditionalField[] = goods ? goodsFields : taxes.length ? ['availability', 'tax'] : ['availability'];
  const options: Partial<Record<AdditionalField, Option[]>> = {
    availability: [{ value: 'visible', label: 'Доступен в меню' }, { value: 'hidden', label: 'Скрыт' }],
    tax: taxes,
    goodsWeighted: [{ value: 'yes', label: 'Да' }, { value: 'no', label: 'Нет' }],
  };
  const caption = (key: AdditionalField) => key === 'goodsUnits' ? filters.goodsUnits.join(', ')
    : options[key]?.find((entry) => entry.value === filters[key])?.label ?? filters[key];
  return <>
    {allowed.filter((key) => key === 'goodsUnits' ? filters.goodsUnits.length > 0 : !!filters[key]).map((key) =>
      <View key={key} style={styles.chip}>
        <FastPressable onPress={() => { setField(key); setEditing(true); }} style={styles.chipLabel}>
          <Text style={styles.chipText} numberOfLines={1}>{fieldLabels[key]}: {caption(key)}</Text>
        </FastPressable>
        <FastPressable accessibilityRole="button" accessibilityLabel={`Очистить фильтр «${fieldLabels[key]}»`}
          onPress={() => update(key === 'goodsUnits' ? { goodsUnits: [] } : { [key]: '' })} hitSlop={8} style={styles.chipClear}>
          <Text style={styles.chipText}>×</Text>
        </FastPressable>
      </View>)}
    <FastPressable accessibilityRole="button" accessibilityState={{ expanded: editing }} style={styles.add}
      onPress={() => { setField(''); setEditing(true); }}>
      <Text style={styles.addText} translate>+ Фильтр</Text>
    </FastPressable>
    {editing ? <BottomSheet visible title="Дополнительный фильтр" onClose={() => setEditing(false)}
      footer={<Button title="Готово" size="md" onPress={() => setEditing(false)} />}>
      <View style={styles.fields}>
        <AnchoredSelectScope>
          <Select value={field} onChange={setField} title="Поле фильтра" placeholder="Выберите поле"
            options={allowed.map((value) => ({ value, label: fieldLabels[value] }))} />
          {field === 'goodsName' ? <TextInput style={styles.input} value={filters.goodsName} accessibilityLabel="Название"
            placeholder="Название" onChangeText={(goodsName) => update({ goodsName })} maxLength={160} /> : null}
          {field === 'goodsUnits' ? <WarehouseMultiSelect label="Ед. измерения" options={units} value={filters.goodsUnits}
            onChange={(selected) => update({ goodsUnits: selected })} /> : null}
          {field === 'availability' || field === 'tax' || field === 'goodsWeighted' ? <Select
            value={filters[field]} title={fieldLabels[field]} onChange={(value) => update({ [field]: value })}
            options={[{ value: '', label: 'Все' }, ...(options[field] ?? [])]} /> : null}
        </AnchoredSelectScope>
      </View>
    </BottomSheet> : null}
  </>;
}

const styles = StyleSheet.create({
  fields: { gap: spacing.md },
  chip: { minHeight: 32, flexDirection: 'row', alignItems: 'center', flexShrink: 1, borderRadius: 8, borderWidth: 1,
    borderColor: 'rgba(0, 91, 255, 0.2)', backgroundColor: colors.primarySoft },
  chipLabel: { paddingHorizontal: 8, paddingVertical: 4, flexShrink: 1 },
  chipClear: { paddingHorizontal: 8, paddingVertical: 4 },
  chipText: { fontSize: 14, color: colors.primary, maxWidth: 192 },
  add: { minHeight: 32, paddingHorizontal: 8, justifyContent: 'center' },
  addText: { fontSize: 14, color: colors.primary },
  input: { minHeight: 42, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 8, color: colors.textPrimary },
});
