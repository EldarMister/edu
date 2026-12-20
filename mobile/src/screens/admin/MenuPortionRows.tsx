// Port of PWA warehouse/ModifierDraftFields.tsx PortionRows: the portions of a tech card, the first «Только один» set
// of the modifier panel. On a tablet a table with the modifier sets' metrics; on a phone every portion is a block
// (no drag handle, the composition choice takes the whole row), as the PWA phone layout.
// A portion's own tech card is edited under the list, not in a window; a stock-bound portion opens its settings.
import React, { type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { useT } from '@/lib/i18n';
import { unitLabelOptions } from '@/services/api/warehouseUnits';
import { colors, spacing } from '@/theme';
import {
  ModifierBlock, ModifierBlockCell, ModifierBlockGrid, ModifierCell, ModifierTable, ModifierTableRow, modifierControls, NumberCell,
  RowButtons, SetHeader, useWideModifiers, type ModifierColumn,
} from './MenuModifierTable';
import { selectionLabel } from './modifierDraft';

export type PortionRecipeMode = 'common' | 'own' | 'stock';
export type PortionDraft = { key: string; name: string; price: string; unit: string };
export const DEFAULT_PORTION_SET_NAME = 'Варианты порций';

export interface PortionSet {
  name: string;
  rows: readonly PortionDraft[];
  /** No new portions: weighted tech cards, sets. */
  canAdd: boolean;
  onName: (name: string) => void;
  onAdd: (count?: number) => void;
  onChange: (key: string, value: Partial<Pick<PortionDraft, 'name' | 'price' | 'unit'>>) => void;
  onRemove: (key: string) => void;
  onRemoveAll: () => void;
  onMove: (from: number, to: number) => void;
  recipeMode: (key: string) => PortionRecipeMode;
  /** Opens the settings of a portion whose composition is not edited on the page: a stock binding. */
  onRecipe: (key: string) => void;
  /** Switches a portion between the common composition and its own tech card, right in the row. */
  onRecipeMode?: (key: string, mode: 'common' | 'own') => void;
  recipeOpen?: (key: string) => boolean;
  onRecipeToggle?: (key: string) => void;
  /** The own tech card of a portion; it is shown under the list while the portion is unfolded. */
  recipePanel?: (key: string) => ReactNode;
  /** Where an unfolded own tech card sits inside the portion set, to scroll it into view. */
  onPanelLayout?: (key: string, y: number) => void;
}

const COLUMNS: ModifierColumn[] = [
  { key: 'name', label: 'Наименование' },
  { key: 'price', label: 'Цена порции', width: '13%' },
  { key: 'unit', label: 'Ед. учёта', width: 96 },
  { key: 'recipe', label: 'Состав порции', width: 248 },
  { key: 'actions', label: 'Действия', hidden: true, width: 108 },
];
const column = (key: string) => COLUMNS.find((item) => item.key === key)!;

function Chevron({ open }: { open: boolean }) {
  return <Svg width={12} height={12} viewBox="0 0 12 12" style={open ? styles.chevronOpen : undefined}>
    <Path d="m2.5 4.5 3.5 3.5 3.5-3.5" fill="none" stroke={colors.primary} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>;
}

export function PortionRows({ set, disabled, onEdit }: { set: PortionSet; disabled: boolean; onEdit: () => void }) {
  const t = useT();
  const wide = useWideModifiers();
  const name = set.name || DEFAULT_PORTION_SET_NAME;
  const rows = set.rows.map((row, index) => {
    const label = row.name || t('вариант') + ' ' + (index + 1);
    const price = row.price.trim() === '' ? undefined : Number(row.price.replace(',', '.'));
    const mode = set.recipeMode(row.key);
    const status = mode === 'own' ? 'Своя техкарта' : mode === 'stock' ? 'Складская привязка' : 'Общий состав';
    const action = mode === 'own' ? 'Изменить техкарту' : mode === 'stock' ? 'Изменить параметры' : 'Настроить порцию';
    const open = mode === 'own' && !!set.recipeOpen?.(row.key);
    const nameInput = <TextInput accessibilityLabel={t('Наименование варианта') + ' ' + (index + 1)} style={modifierControls.control} maxLength={80}
      editable={!disabled} placeholder="Например, 0,3 л" placeholderTextColor={colors.textLight} value={row.name}
      onChangeText={(value) => set.onChange(row.key, { name: value })} />;
    const priceInput = <NumberCell label={t('Цена') + ': ' + label} value={price} disabled={disabled} suffix="с" invalid={!(Number(price) > 0)}
      onChange={(value) => set.onChange(row.key, { price: value == null ? '' : String(value) })} />;
    const unitInput = <AnchoredSelectScope><Select title={t('Единица учёта') + ': ' + label} value={row.unit} disabled={disabled}
      style={modifierControls.select} textStyle={modifierControls.selectText}
      onChange={(unit) => set.onChange(row.key, { unit })} options={unitLabelOptions(row.unit)} /></AnchoredSelectScope>;
    const recipe = mode === 'stock' || !set.onRecipeMode
      ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t(status)}: ${t(action)} «${label}»`} disabled={disabled}
        onPress={() => set.onRecipe(row.key)} style={styles.statusLink}>
        <Text style={modifierControls.link} translate>{status}</Text>
      </FastPressable>
      : <View style={styles.recipeCell}>
        <View style={wide ? styles.recipeSelect : styles.flex}><AnchoredSelectScope><Select title={t('Состав порции') + ': ' + label} value={mode}
          disabled={disabled} style={modifierControls.select} textStyle={modifierControls.selectText}
          onChange={(next) => set.onRecipeMode?.(row.key, next === 'own' ? 'own' : 'common')}
          options={[{ value: 'common', label: 'Общий состав' }, { value: 'own', label: 'Своя техкарта' }]} /></AnchoredSelectScope></View>
        {mode === 'own' ? <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} disabled={disabled}
          accessibilityLabel={`${t('Состав порции')} «${label}»: ${t(open ? 'скрыть' : 'показать')}`}
          onPress={() => set.onRecipeToggle?.(row.key)} style={styles.toggle}>
          <Text style={modifierControls.link} translate>Состав</Text><Chevron open={open} />
        </FastPressable> : null}
      </View>;
    const actions = <RowButtons index={index} count={set.rows.length} label={label} disabled={disabled} onMove={set.onMove}
      removeHint="Удалить вариант" onRemove={() => set.onRemove(row.key)} />;
    return wide ? <ModifierTableRow key={row.key}>
      <ModifierCell column={column('name')}>{nameInput}</ModifierCell>
      <ModifierCell column={column('price')}>{priceInput}</ModifierCell>
      <ModifierCell column={column('unit')}>{unitInput}</ModifierCell>
      <ModifierCell column={column('recipe')}>{recipe}</ModifierCell>
      <ModifierCell column={column('actions')}>{actions}</ModifierCell>
    </ModifierTableRow> : <ModifierBlock key={row.key} label="Наименование" actions={actions}>
      {nameInput}
      <ModifierBlockGrid>
        <ModifierBlockCell label="Цена порции">{priceInput}</ModifierBlockCell>
        <ModifierBlockCell label="Ед. учёта">{unitInput}</ModifierBlockCell>
        <ModifierBlockCell label="Состав порции" wide>{recipe}</ModifierBlockCell>
      </ModifierBlockGrid>
    </ModifierBlock>;
  });
  return <View style={styles.set}>
    <SetHeader name={name} label={t(selectionLabel({ name, minSelections: 1, maxSelections: 1 }))} onEdit={onEdit} disabled={disabled} />
    {wide ? <ModifierTable label={`${t('Варианты порций')} «${name}»`} columns={COLUMNS} minWidth={700}>{rows}</ModifierTable>
      : <View style={styles.blocks} accessibilityLabel={`${t('Варианты порций')} «${name}»`}>{rows}</View>}
    {set.canAdd ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Добавить вариант в набор')} «${name}»`} disabled={disabled}
      onPress={() => set.onAdd()} style={[styles.addRow, disabled && styles.dimmed]}>
      <Text style={modifierControls.link} translate>+ Добавить порцию</Text>
    </FastPressable> : null}
    {set.rows.map((row) => set.recipeMode(row.key) === 'own' && set.recipeOpen?.(row.key)
      ? <View key={row.key} style={[styles.panel, !wide && styles.panelPhone]}
        onLayout={(event) => set.onPanelLayout?.(row.key, event.nativeEvent.layout.y)}>
        {set.recipePanel?.(row.key)}
      </View> : null)}
  </View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  // PWA .poster-modifier-set: 14px above, 10px below.
  set: { paddingTop: 14, paddingBottom: 10, gap: 6 },
  blocks: { gap: spacing.sm, marginTop: 4 },
  recipeCell: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  recipeSelect: { width: 164 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 30 },
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  statusLink: { minHeight: 38, justifyContent: 'center', alignSelf: 'flex-start' },
  addRow: { minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 6, marginBottom: 1 },
  dimmed: { opacity: 0.56 },
  // PWA .poster-portion-recipe: a card under the list of portions, inside the same panel.
  panel: { gap: spacing.md, marginTop: 6, marginBottom: 8, paddingTop: 10, paddingBottom: 12, paddingHorizontal: 16, borderWidth: 1,
    borderColor: colors.border, borderRadius: 8, backgroundColor: colors.white },
  panelPhone: { paddingHorizontal: 12 },
});
