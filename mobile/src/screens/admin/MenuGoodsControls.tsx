// Port of PWA features/admin/pages/MenuGoodsControls.tsx: goods columns, list filters, export and «+ Фильтр».
import React, { useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { AnchoredDropdown, type AnchoredDropdownHandle } from '@/components/AnchoredDropdown';
import { FastPressable } from '@/components/FastPressable';
import { FormCheckbox } from '@/components/FormCheckbox';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { shareWorkbook } from '@/services/api/menuWorkspace';
import type { AdminGood } from '@/services/api/admin';
import { effectiveMenuTaxId } from './MenuTaxSelect';
import { ColumnSettingsButton, ToolIconButton, visibleColumns } from './MenuWorkspaceUi';

export const menuGoodsColumns = {
  name: { label: 'Название', width: 250 },
  category: { label: 'Категория', width: 140 },
  foodCostExcludingVat: { label: 'Себестоимость без НДС', width: 170, right: true },
  foodCost: { label: 'Себестоимость', width: 150, right: true },
  price: { label: 'Цена', width: 125, right: true },
  markupPercent: { label: 'Наценка', width: 130, right: true },
  station: { label: 'Цех', width: 140 },
  unit: { label: 'Ед. измерения', width: 130 },
  weighted: { label: 'Весовой товар', width: 140 },
  availability: { label: 'Доступность', width: 150 },
  tax: { label: 'Налог', width: 165 },
};
export type MenuGoodsColumn = keyof typeof menuGoodsColumns;
const goodsColumnOptions = Object.keys(menuGoodsColumns) as MenuGoodsColumn[];
export function isGoodsCostColumn(column: MenuGoodsColumn) {
  return column === 'foodCost' || column === 'foodCostExcludingVat' || column === 'markupPercent';
}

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

/** PWA useMenuGoodsColumns: cost columns for those who see costs, the VAT-free one only when the cafe uses VAT. */
export function useMenuGoodsColumns(canReadCosts: boolean, vat: boolean) {
  const available = goodsColumnOptions.filter((key) => (vat || key !== 'foodCostExcludingVat') && (canReadCosts || !isGoodsCostColumn(key)));
  const defaultColumns: MenuGoodsColumn[] = ['name', 'category', vat ? 'foodCostExcludingVat' : 'foodCost', 'price', 'markupPercent'];
  const defaults = defaultColumns.filter((key) => available.includes(key));
  const [saved, save] = useColumnPreference<MenuGoodsColumn>('menu-goods', []);
  const stored = vat ? saved : [...new Set(saved.map((key) => key === 'foodCostExcludingVat' ? 'foodCost' : key))];
  return { columns: visibleColumns(stored, defaults, available), available, defaults, saveColumns: save };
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

export function MenuGoodsActions({ filters, sort, columns, available, defaults, saveColumns, ready, canExport }: {
  filters: MenuFilters; sort: MenuSort; columns: MenuGoodsColumn[]; available: MenuGoodsColumn[]; defaults: MenuGoodsColumn[];
  saveColumns: (columns: MenuGoodsColumn[]) => void;
  ready: boolean; canExport: boolean;
}) {
  const push = useNotifications((state) => state.push);
  const [exporting, setExporting] = useState(false);
  async function exportGoods() {
    if (!canExport || exporting) return;
    setExporting(true);
    try { await shareWorkbook(goodsWorkbookUrl(columns, filters, sort), 'Товары.xlsx'); }
    catch (failure) { push({ message: apiError(failure), type: 'error', at: new Date().toISOString() }); }
    finally { setExporting(false); }
  }
  return <>
    <ColumnSettingsButton columns={columns} available={available} resetColumns={defaults}
      label={(key) => menuGoodsColumns[key].label}
      onChange={(selected) => saveColumns(selected.join(',') === defaults.join(',') ? [] : selected)} />
    {canExport ? <ToolIconButton icon="export" label={exporting ? 'Выгрузка…' : 'Экспорт'} loading={exporting}
      disabled={!ready} onPress={() => void exportGoods()} /> : null}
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
  const dropdown = useRef<AnchoredDropdownHandle>(null);
  // poster-workspace.css: fields are 36 high, 40 below 640.
  const narrow = useWindowDimensions().width < 640;
  const control = { height: narrow ? 40 : 36 };
  const [field, setField] = useState<AdditionalField | ''>('');
  const allowed: AdditionalField[] = goods ? goodsFields : taxes.length ? ['availability', 'tax'] : ['availability'];
  const options: Partial<Record<AdditionalField, Option[]>> = {
    availability: [{ value: 'visible', label: 'Доступен в меню' }, { value: 'hidden', label: 'Скрыт' }],
    tax: taxes,
    goodsWeighted: [{ value: 'yes', label: 'Да' }, { value: 'no', label: 'Нет' }],
  };
  const caption = (key: AdditionalField) => key === 'goodsUnits' ? filters.goodsUnits.join(', ')
    : options[key]?.find((entry) => entry.value === filters[key])?.label ?? filters[key];
  // PWA: relative flex flex-wrap items-center gap-2 around the chips and «+ Фильтр».
  return <View style={styles.root}>
    {allowed.filter((key) => key === 'goodsUnits' ? filters.goodsUnits.length > 0 : !!filters[key]).map((key) =>
      <View key={key} style={styles.chip}>
        <FastPressable onPress={() => { setField(key); dropdown.current?.open(); }} style={styles.chipLabel}>
          <Text style={styles.chipText} numberOfLines={1}>{fieldLabels[key]}: {caption(key)}</Text>
        </FastPressable>
        <FastPressable accessibilityRole="button" accessibilityLabel={`Очистить фильтр «${fieldLabels[key]}»`}
          onPress={() => update(key === 'goodsUnits' ? { goodsUnits: [] } : { [key]: '' })} hitSlop={8} style={styles.chipClear}>
          <Text style={styles.chipText}>×</Text>
        </FastPressable>
      </View>)}
    {/* absolute right-0 top-full mt-2 w-64 rounded-xl p-3 grid gap-2; below 640 fixed inset-x-4 top-32. */}
    <AnchoredDropdown ref={dropdown} label="+ Фильтр" buttonStyle={styles.add} fit width={256} height={640}
      align="end" offset={8} popupStyle={styles.popup}
      frame={(viewport) => viewport.width < 640 ? { left: 16, top: 128, width: viewport.width - 32 } : undefined}
      trigger={() => <Text style={styles.addText} translate>+ Фильтр</Text>}>
      {() => <ScrollView style={styles.popupScroll} contentContainerStyle={styles.fields} keyboardShouldPersistTaps="handled"
        accessibilityLabel="Дополнительный фильтр">
        <AnchoredSelectScope>
          <Select value={field} onChange={setField} title="Поле фильтра" placeholder="Выберите поле" style={control}
            options={allowed.map((value) => ({ value, label: fieldLabels[value] }))} />
          {field === 'goodsName' ? <TextInput style={[styles.input, control]} value={filters.goodsName} accessibilityLabel="Название"
            placeholder="Название" placeholderTextColor={colors.textLight} onChangeText={(goodsName) => update({ goodsName })} maxLength={160} /> : null}
          {field === 'goodsUnits' ? <MenuGoodsUnitOptions units={units} value={filters.goodsUnits} inputStyle={control}
            onChange={(goodsUnits) => update({ goodsUnits })} /> : null}
          {field === 'availability' || field === 'tax' || field === 'goodsWeighted' ? <Select style={control}
            value={filters[field]} title={fieldLabels[field]} onChange={(value) => update({ [field]: value })}
            options={[{ value: '', label: 'Все' }, ...(options[field] ?? [])]} /> : null}
        </AnchoredSelectScope>
      </ScrollView>}
    </AnchoredDropdown>
  </View>;
}

/** PWA MenuGoodsUnitOptions: «Выбрать все / Очистить», search and a max-h-40 checkbox list. */
function MenuGoodsUnitOptions({ units, value, onChange, inputStyle }: {
  units: Option[]; value: string[]; onChange: (value: string[]) => void; inputStyle: { height: number };
}) {
  const t = useT();
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const visible = units.filter((unit) => unit.label.toLocaleLowerCase().includes(query));
  return <View style={styles.unitGroup}>
    <View style={styles.unitActions}>
      <FastPressable accessibilityRole="button" onPress={() => onChange(units.map((unit) => unit.value))}>
        <Text style={styles.addText} translate>Выбрать все</Text>
      </FastPressable>
      <FastPressable accessibilityRole="button" onPress={() => onChange([])}>
        <Text style={styles.addText} translate>Очистить</Text>
      </FastPressable>
    </View>
    <TextInput style={[styles.input, inputStyle]} value={search} onChangeText={setSearch} placeholder={t('Поиск')}
      placeholderTextColor={colors.textLight} accessibilityLabel="Поиск единицы измерения" autoCorrect={false} />
    <ScrollView style={styles.unitList} nestedScrollEnabled keyboardShouldPersistTaps="handled" accessibilityLabel="Ед. измерения">
      {visible.map((unit) => {
        const checked = value.includes(unit.value);
        return <FormCheckbox key={unit.value} checked={checked} accessibilityLabel={unit.label} style={styles.unitRow}
          onChange={(next) => onChange(next ? [...value, unit.value] : value.filter((item) => item !== unit.value))}>
          <Text style={styles.unitText} translate={unit.translate}>{unit.label}</Text>
        </FormCheckbox>;
      })}
      {!visible.length ? <Text style={styles.empty} translate>Ничего не найдено</Text> : null}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  root: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 },
  popup: { borderRadius: 12, padding: 0, shadowColor: '#0F172A', shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: 4 } },
  popupScroll: { flexGrow: 0, flexShrink: 1 },
  fields: { gap: 8, padding: 12 },
  unitGroup: { gap: 8 },
  unitActions: { flexDirection: 'row', gap: 12 },
  unitList: { maxHeight: 160, flexGrow: 0 },
  unitRow: { minHeight: 32, alignItems: 'center', paddingHorizontal: 8, borderRadius: 4 },
  unitText: { fontSize: 14, color: colors.textPrimary },
  empty: { paddingHorizontal: 8, paddingVertical: 4, fontSize: 14, color: colors.textMuted },
  chip: { minHeight: 32, flexDirection: 'row', alignItems: 'center', flexShrink: 1, borderRadius: 8, borderWidth: 1,
    borderColor: 'rgba(0, 91, 255, 0.2)', backgroundColor: colors.primarySoft },
  chipLabel: { paddingHorizontal: 8, paddingVertical: 4, flexShrink: 1 },
  chipClear: { paddingHorizontal: 8, paddingVertical: 4 },
  chipText: { fontSize: 14, color: colors.primary, maxWidth: 192 },
  add: { minHeight: 32, paddingHorizontal: 8, justifyContent: 'center' },
  addText: { fontSize: 14, color: colors.primary },
  // .input in poster-workspace: px 10, radius 8, 14px.
  input: { paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.white,
    fontSize: 14, color: colors.textPrimary },
});
