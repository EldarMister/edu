// Port of PWA warehouse/ModifierDraftFields.tsx PortionRows: the portions of a tech card («Только один» set).
// On the phone every portion is a block (no drag handle, the composition choice takes the whole row), as the PWA phone layout.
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
import { colors, fontSize, radius, spacing } from '@/theme';

export type PortionRecipeMode = 'common' | 'own' | 'stock';
export type PortionDraft = { key: string; name: string; price: string; unit: string };
export const DEFAULT_PORTION_SET_NAME = 'Варианты порций';

export interface PortionSet {
  name: string;
  rows: readonly PortionDraft[];
  /** No new portions: weighted tech cards, sets. */
  canAdd: boolean;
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
  /** Where an unfolded own tech card sits inside the section, to scroll it into view. */
  onPanelLayout?: (key: string, y: number) => void;
}

function Chevron({ open }: { open: boolean }) {
  return <Svg width={12} height={12} viewBox="0 0 12 12" style={open ? styles.chevronOpen : undefined}>
    <Path d="m2.5 4.5 3.5 3.5 3.5-3.5" fill="none" stroke={colors.primary} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>;
}

export function PortionRows({ set, disabled }: { set: PortionSet; disabled: boolean }) {
  const t = useT();
  const name = set.name || DEFAULT_PORTION_SET_NAME;
  if (!set.rows.length) return set.canAdd ? <View style={styles.section}>
    <Text style={styles.title} translate>{DEFAULT_PORTION_SET_NAME}</Text>
    <Text style={styles.muted} translate>Только один вариант. Цена указана за порцию целиком.</Text>
    <FastPressable accessibilityRole="button" disabled={disabled} onPress={() => set.onAdd(2)} style={styles.addRow}>
      <Text style={styles.link} translate>+ Добавить варианты порций</Text>
    </FastPressable>
  </View> : null;
  return <View style={styles.section} accessibilityLabel={`${t('Варианты порций')} «${name}»`}>
    <View style={styles.header}>
      <View style={styles.flex}>
        <Text style={styles.title}>{name}</Text>
        <Text style={styles.muted} translate>Выбор одного вида из нескольких</Text>
      </View>
      {!disabled ? <FastPressable accessibilityRole="button" onPress={set.onRemoveAll} hitSlop={4} style={styles.headerAction}>
        <Text style={styles.danger} translate>Удалить набор из тех. карты</Text>
      </FastPressable> : null}
    </View>
    {set.rows.map((row, index) => {
      const label = row.name || t('вариант') + ' ' + (index + 1);
      const price = row.price.trim() === '' ? undefined : Number(row.price.replace(',', '.'));
      const mode = set.recipeMode(row.key);
      const status = mode === 'own' ? 'Своя техкарта' : mode === 'stock' ? 'Складская привязка' : 'Общий состав';
      const action = mode === 'own' ? 'Изменить техкарту' : mode === 'stock' ? 'Изменить параметры' : 'Настроить порцию';
      const open = mode === 'own' && !!set.recipeOpen?.(row.key);
      return <View key={row.key} style={styles.block}>
        <View style={styles.blockHead}>
          <Text style={[styles.label, styles.flex]} translate>Наименование</Text>
          {set.rows.length > 1 ? <>
            <FastPressable accessibilityRole="button" accessibilityLabel={t('Поднять') + ' ' + label} disabled={disabled || index === 0}
              onPress={() => set.onMove(index, index - 1)} style={styles.iconButton}>
              <Text style={[styles.text, (disabled || index === 0) && styles.disabledText]}>↑</Text></FastPressable>
            <FastPressable accessibilityRole="button" accessibilityLabel={t('Опустить') + ' ' + label} disabled={disabled || index === set.rows.length - 1}
              onPress={() => set.onMove(index, index + 1)} style={styles.iconButton}>
              <Text style={[styles.text, (disabled || index === set.rows.length - 1) && styles.disabledText]}>↓</Text></FastPressable>
          </> : null}
          <FastPressable accessibilityRole="button" accessibilityLabel={t('Удалить') + ' ' + label} accessibilityHint={t('Удалить вариант')}
            disabled={disabled} onPress={() => set.onRemove(row.key)} style={styles.iconButton}>
            <Text style={styles.remove}>×</Text></FastPressable>
        </View>
        <TextInput accessibilityLabel={t('Наименование варианта') + ' ' + (index + 1)} style={styles.input} maxLength={80} editable={!disabled}
          placeholder={t('Например, 0,3 л')} placeholderTextColor={colors.textLight} value={row.name}
          onChangeText={(value) => set.onChange(row.key, { name: value })} />
        <View style={styles.grid}>
          <View style={styles.cell}>
            <Text style={styles.label} translate>Цена порции</Text>
            <View style={styles.priceBox}>
              <TextInput accessibilityLabel={t('Цена') + ': ' + label} keyboardType="decimal-pad" editable={!disabled}
                style={[styles.input, styles.pricePad, !(Number(price) > 0) && styles.invalid]} value={row.price}
                onChangeText={(value) => { if (/^\d{0,8}(?:[,.]\d{0,2})?$/.test(value)) set.onChange(row.key, { price: value }); }} />
              <View pointerEvents="none" style={styles.currency}><Text style={styles.muted}>с</Text></View>
            </View>
          </View>
          <View style={styles.cell}>
            <Text style={styles.label} translate>Ед. учёта</Text>
            <AnchoredSelectScope><Select title={t('Единица учёта') + ': ' + label} value={row.unit} disabled={disabled}
              onChange={(unit) => set.onChange(row.key, { unit })} options={unitLabelOptions(row.unit)} /></AnchoredSelectScope>
          </View>
        </View>
        <View style={styles.recipe}>
          <Text style={styles.label} translate>Состав порции</Text>
          {mode === 'stock' || !set.onRecipeMode
            ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t(status)}: ${t(action)} «${label}»`} disabled={disabled}
              onPress={() => set.onRecipe(row.key)} style={styles.statusLink}>
              <Text style={styles.link} translate>{status}</Text>
            </FastPressable>
            : <View style={styles.recipeRow}>
              <View style={styles.flex}><AnchoredSelectScope><Select title={t('Состав порции') + ': ' + label} value={mode} disabled={disabled}
                onChange={(next) => set.onRecipeMode?.(row.key, next === 'own' ? 'own' : 'common')}
                options={[{ value: 'common', label: 'Общий состав' }, { value: 'own', label: 'Своя техкарта' }]} /></AnchoredSelectScope></View>
              {mode === 'own' ? <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} disabled={disabled}
                accessibilityLabel={`${t('Состав порции')} «${label}»: ${t(open ? 'скрыть' : 'показать')}`}
                onPress={() => set.onRecipeToggle?.(row.key)} style={styles.toggle}>
                <Text style={styles.link} translate>Состав</Text><Chevron open={open} />
              </FastPressable> : null}
            </View>}
        </View>
      </View>;
    })}
    {set.canAdd ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Добавить вариант в набор')} «${name}»`} disabled={disabled}
      onPress={() => set.onAdd()} style={styles.addRow}>
      <Text style={styles.link} translate>+ Добавить порцию</Text>
    </FastPressable> : null}
    {set.rows.map((row) => set.recipeMode(row.key) === 'own' && set.recipeOpen?.(row.key)
      ? <View key={row.key} style={styles.panel} onLayout={(event) => set.onPanelLayout?.(row.key, event.nativeEvent.layout.y)}>
        {set.recipePanel?.(row.key)}
      </View> : null)}
  </View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  section: { gap: spacing.md },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: spacing.sm },
  headerAction: { minHeight: 32, justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  block: { gap: spacing.sm, borderRadius: radius.md, backgroundColor: colors.background, padding: 10 },
  blockHead: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 28 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cell: { flexBasis: '44%', flexGrow: 1, gap: 4, minWidth: 120 },
  recipe: { gap: 4 },
  recipeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40, paddingHorizontal: 4 },
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  statusLink: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' },
  label: { fontSize: 12, color: colors.textMuted },
  input: { minHeight: 40, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md,
    fontSize: fontSize.base, color: colors.textPrimary, backgroundColor: colors.white },
  priceBox: { justifyContent: 'center' },
  pricePad: { paddingRight: 28 },
  currency: { position: 'absolute', right: 10 },
  invalid: { borderColor: colors.danger },
  iconButton: { minWidth: 30, minHeight: 30, alignItems: 'center', justifyContent: 'center' },
  remove: { fontSize: 18, color: colors.textMuted },
  addRow: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' },
  panel: { gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  text: { fontSize: 14, color: colors.textPrimary },
  muted: { fontSize: 12, color: colors.textMuted },
  link: { fontSize: 14, color: colors.primary },
  danger: { fontSize: 13, color: colors.danger },
  disabledText: { opacity: 0.4 },
});
