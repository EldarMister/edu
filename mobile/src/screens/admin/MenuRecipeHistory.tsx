// Port of PWA warehouse/RecipeHistory.tsx: saved versions of a dish composition, inline under it as in Poster.
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { useT } from '@/lib/i18n';
import { api, apiError } from '@/lib/api';
import { colors, radius, spacing } from '@/theme';
import { normalizeUnitLabel } from '@/services/api/warehouseUnits';
import { PROCESSING_METHODS, recipeQuantity, type ProcessingBasis, type ProcessingMethod, type ProcessingStage } from './menuRecipeDraft';

interface HistoricalIngredient { ingredientId: string; name: string | null; unit: string | null; amount: number | null }
interface HistoricalItem extends HistoricalIngredient {
  variantId?: string; variantName?: string | null; netAmount: number | null; measuredNetWeightGrams: number | null; lossPercent: number | null;
  processingMethod: ProcessingMethod | null; processingBasis: ProcessingBasis | null; processingStages: ProcessingStage[];
  variantAmounts: { variantId: string; name: string | null; amount: number }[];
}
interface HistoricalRecipeMetadata { instructions: string | null; output: { amount: number; unit: string | null } | null }
interface RecipeRevision extends HistoricalRecipeMetadata {
  id: string; version: number; savedAt: string | null; savedBy: string | null; replacedAt: string; replacedBy: string | null;
  items: HistoricalItem[]; stockItem: HistoricalIngredient | null;
  variants: { id: string; name: string | null; stockItem: HistoricalIngredient | null; ownRecipe?: HistoricalRecipeMetadata }[];
  components: { id: string; dishId: string; name: string | null; variantId: string | null; variantName: string | null; quantity: number | null }[] | null;
  modifierGroups: { id: string; name: string; options: { id: string; name: string; ingredient: HistoricalIngredient | null }[] }[];
}

const basisLabels = { gross: 'От брутто', net: 'От нетто', manual: 'Вручную' };
const methodLabels = new Map(PROCESSING_METHODS.map(({ value, label }) => [value, label]));
const itemName = ({ name, ingredientId }: HistoricalIngredient) => name ?? 'Ингредиент · ID ' + ingredientId;
const amountLabel = (amount: number | null, unit: string | null) => amount == null ? '—' : recipeQuantity(amount, unit ? normalizeUnitLabel(unit) : 'баз. ед.');

function recalculatedAt(value: string) {
  const date = new Date(value);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString('ru-RU', { timeZone: 'Asia/Bishkek', day: 'numeric', month: 'long', ...(!sameYear && { year: 'numeric' as const }) })
    + ', ' + date.toLocaleTimeString('ru-RU', { timeZone: 'Asia/Bishkek', hour: '2-digit', minute: '2-digit' });
}

export type HistoryRow = { key: string; name: string; gross: string; net: string };

/** Ingredient, gross and net: the composition of one version, as in Poster's history rows. */
export function HistoryCompositionTable({ rows }: { rows: HistoryRow[] }) {
  if (!rows.length) return <Text style={[styles.muted, styles.emptyVersion]} translate>Состав в этой версии не задан.</Text>;
  return <View>
    <View style={[styles.tableRow, styles.tableHead]}>
      <Text style={[styles.label, styles.flex]} translate>Ингредиент</Text>
      <Text style={[styles.label, styles.amount]} translate>Брутто</Text>
      <Text style={[styles.label, styles.amount]} translate>Нетто</Text>
    </View>
    {rows.map((row) => <View key={row.key} style={styles.tableRow}>
      <Text style={[styles.text, styles.flex]}>{row.name}</Text>
      <Text style={[styles.text, styles.amount]}>{row.gross}</Text>
      <Text style={[styles.text, styles.amount]}>{row.net}</Text>
    </View>)}
  </View>;
}

function simpleRevision(revision: RecipeRevision) {
  return !revision.stockItem && !revision.variants.some(({ stockItem, ownRecipe }) => stockItem || ownRecipe)
    && !revision.items.some(({ variantId }) => variantId) && !revision.components?.length && !revision.modifierGroups.length;
}

function revisionRows(revision: RecipeRevision): HistoryRow[] {
  return revision.items.map((item) => ({
    key: item.ingredientId, name: itemName(item), gross: amountLabel(item.amount, item.unit),
    net: item.measuredNetWeightGrams != null ? recipeQuantity(item.measuredNetWeightGrams, 'г') : amountLabel(item.netAmount, item.unit),
  }));
}

/**
 * PWA RecipeHistoryList: recalculation history under a tech card's composition, as in Poster. «Пересчитано с …» opens the
 * current composition, every older version is «Пересчитано по …» (the moment it was replaced), with the employee who saved it.
 */
export function RecipeHistoryList({ dishId, isSet, current }: { dishId: string; isSet: boolean; current: React.ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['admin', 'warehouse', 'recipe-history', dishId],
    queryFn: async () => (await api.get<RecipeRevision[]>(`/admin/warehouse/dishes/${encodeURIComponent(dishId)}/recipe-revisions`,
      { params: { view: 'composition' } })).data,
  });
  if (query.isPending) return <Text style={[styles.muted, styles.historyNote]} translate>Загрузка истории…</Text>;
  if (query.isError) return <Text accessibilityRole="alert" style={[styles.error, styles.historyNote]}>{apiError(query.error)}{' '}
    <Text style={styles.underline} onPress={() => void query.refetch()} translate>Повторить</Text></Text>;
  const [latest] = query.data;
  if (!latest) return null;
  const rows = [
    { key: 'current', label: 'Пересчитано с', at: latest.replacedAt, by: latest.replacedBy, content: current },
    ...query.data.map((revision) => ({ key: revision.id, label: 'Пересчитано по', at: revision.replacedAt, by: revision.savedBy,
      content: simpleRevision(revision) ? <HistoryCompositionTable rows={revisionRows(revision)} />
        : <View style={styles.panelPad}><RevisionComposition revision={revision} isSet={isSet} /></View> })),
  ];
  return <View style={styles.history}>
    {rows.map((row) => {
      const expanded = open === row.key;
      return <View key={row.key}>
        <FastPressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setOpen(expanded ? null : row.key)}
          style={styles.toggle}>
          <View style={styles.toggleText}>
            <Text style={styles.text}>{t(row.label)} <Text style={styles.strong}>{recalculatedAt(row.at)}</Text></Text>
            <Text style={styles.text}>{t('Сотрудник')}: <Text style={styles.strong}>{row.by ?? t('не записан')}</Text></Text>
          </View>
          <View style={expanded ? styles.flipped : undefined}><PwaIcon name="chevronDown" size={16} color={colors.textMuted} /></View>
        </FastPressable>
        {expanded ? <View style={styles.panel}>{row.content}</View> : null}
      </View>;
    })}
  </View>;
}

function HistoryField({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return <View style={styles.field}>
    <Text style={styles.label} translate>{label}</Text>
    <Text style={styles.value}>{value}</Text>
    {note ? <Text style={styles.value}>{note}</Text> : null}
  </View>;
}

function Disclosure({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return <View style={styles.box}>
    <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}>
      <Text style={styles.title} translate>{title}</Text></FastPressable>
    {open ? <View style={styles.stack}>{children}</View> : null}
  </View>;
}

function RevisionComposition({ revision, isSet }: { revision: RecipeRevision; isSet: boolean }) {
  const bindings = revision.variants.filter(({ stockItem }) => stockItem != null);
  const ownVariants = revision.variants.filter(({ id, ownRecipe }) => ownRecipe || revision.items.some(({ variantId }) => variantId === id));
  const ownIds = new Set(ownVariants.map(({ id }) => id));
  const shared = revision.items.filter(({ variantId }) => !variantId || !ownIds.has(variantId));
  return <View style={styles.stackLg}>
    {revision.stockItem || bindings.length > 0 ? <View style={styles.stack}>
      <Text style={styles.title} translate>Прямое списание</Text>
      <View style={styles.list}>
        {revision.stockItem ? <BindingRow item={revision.stockItem} /> : null}
        {bindings.map(({ id, name, stockItem }) => stockItem ? <BindingRow key={id} item={stockItem} variant={name ?? 'ID ' + id} /> : null)}
      </View>
    </View> : null}
    {shared.length > 0 ? <View style={styles.stack}>
      {ownVariants.length > 0 ? <Text style={styles.title} translate>Общий состав</Text> : null}
      <View style={styles.list} accessibilityLabel="Ингредиенты прежнего состава">{shared.map((item) => <IngredientRow key={(item.variantId ?? '') + ':' + item.ingredientId} item={item} />)}</View>
    </View> : null}
    {ownVariants.map(({ id, name, ownRecipe }) => <View key={id} style={styles.stack}>
      <Text style={styles.title}>Состав варианта · {name ?? id}</Text>
      {ownRecipe?.output ? <HistoryField label="Выход" value={amountLabel(ownRecipe.output.amount, ownRecipe.output.unit)} /> : null}
      <View style={styles.list}>{revision.items.filter(({ variantId }) => variantId === id)
        .map((item) => <IngredientRow key={item.ingredientId} item={item} showVariant={false} />)}</View>
      {ownRecipe?.instructions ? <Disclosure title="Процесс приготовления"><Text style={styles.text}>{ownRecipe.instructions}</Text></Disclosure> : null}
    </View>)}
    {revision.components?.length ? <View style={styles.list} accessibilityLabel="Прежний состав сета">{revision.components.map((component) => <View key={component.id} style={styles.binding}>
      <View style={styles.flex}><Text style={styles.text}>{component.name ?? 'Блюдо · ID ' + component.dishId}</Text>
        {component.variantName || component.variantId ? <Text style={styles.muted}>{component.variantName ?? 'ID ' + component.variantId}</Text> : null}</View>
      <Text style={styles.text}>{component.quantity == null ? '—' : recipeQuantity(component.quantity, 'шт')}</Text>
    </View>)}</View> : null}
    {isSet && revision.components === null ? <Text style={styles.muted} translate>Список блюд в этой версии сета не был записан.</Text> : null}
    {!revision.stockItem && !bindings.length && !revision.items.length && !revision.components?.length && (!isSet || revision.components !== null)
      ? <Text style={styles.muted} translate>Состав в этой версии не задан.</Text> : null}
    {revision.modifierGroups.length > 0 ? <Disclosure title="Модификаторы">
      {revision.modifierGroups.map((group) => <View key={group.id} style={styles.stackXs}>
        <Text style={styles.label}>{group.name}</Text>
        {group.options.map((option) => <Text key={option.id} style={styles.text}>{option.name}
          {option.ingredient ? ` · ${itemName(option.ingredient)} · ${amountLabel(option.ingredient.amount, option.ingredient.unit)}` : ''}</Text>)}
      </View>)}
    </Disclosure> : null}
    {revision.instructions ? <Disclosure title="Процесс приготовления"><Text style={styles.text}>{revision.instructions}</Text></Disclosure> : null}
  </View>;
}

function BindingRow({ item, variant }: { item: HistoricalIngredient; variant?: string }) {
  return <View style={styles.binding}>
    <View style={styles.flex}><Text style={styles.text}>{itemName(item)}</Text>{variant ? <Text style={styles.muted}>{variant}</Text> : null}</View>
    <Text style={styles.text}>{amountLabel(item.amount, item.unit)}</Text>
  </View>;
}

function IngredientRow({ item, showVariant = true }: { item: HistoricalItem; showVariant?: boolean }) {
  const stages = item.processingStages.length ? item.processingStages : item.processingMethod
    ? [{ method: item.processingMethod, lossPercent: item.lossPercent }] : [];
  return <View style={styles.row}>
    <Text style={styles.title}>{itemName(item)}</Text>
    {showVariant && item.variantId ? <Text style={styles.muted}>Вариант · {item.variantName ?? item.variantId}</Text> : null}
    <View style={styles.fields}>
      <HistoryField label="Брутто" value={amountLabel(item.amount, item.unit)} />
      <HistoryField label="Нетто" value={amountLabel(item.netAmount, item.unit)} />
      {item.measuredNetWeightGrams != null ? <HistoryField label="Измеренный вес нетто" value={recipeQuantity(item.measuredNetWeightGrams, 'г')} /> : null}
      {item.processingBasis ? <HistoryField label="Основа расчёта" value={basisLabels[item.processingBasis]} /> : null}
    </View>
    {stages.length > 0 ? <Text style={styles.muted}>{stages.map(({ method, lossPercent }) =>
      `${methodLabels.get(method)}${lossPercent == null ? '' : ` (${recipeQuantity(lossPercent, '%')})`}`).join(' → ')}</Text> : null}
    {item.variantAmounts.length > 0 ? <View style={styles.fields}>{item.variantAmounts.map(({ variantId, name, amount }) =>
      <HistoryField key={variantId} label={name ?? 'Вариант · ID ' + variantId} value={`${amountLabel(amount, item.unit)} брутто`} />)}</View> : null}
  </View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  stack: { gap: spacing.sm },
  stackXs: { gap: 2, marginTop: spacing.sm },
  stackLg: { gap: spacing.lg },
  fields: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24, rowGap: 8 },
  field: { minWidth: 100 },
  label: { fontSize: 12, color: colors.textMuted },
  value: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  list: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm },
  binding: { flexDirection: 'row', gap: spacing.md, padding: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  row: { gap: spacing.sm, padding: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  box: { gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: spacing.md },
  title: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  text: { fontSize: 14, color: colors.textPrimary },
  secondary: { fontSize: 14, fontWeight: '500', color: colors.textSecondary },
  muted: { fontSize: 12, color: colors.textMuted },
  error: { fontSize: 14, color: colors.danger },
  underline: { textDecorationLine: 'underline' },
  strong: { fontWeight: '600', color: colors.textPrimary },
  historyNote: { marginTop: spacing.md },
  history: { marginTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  toggleText: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: 2 },
  panel: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, backgroundColor: colors.background },
  panelPad: { padding: spacing.md },
  flipped: { transform: [{ rotate: '180deg' }] },
  tableRow: { flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  tableHead: { paddingVertical: 8 },
  amount: { width: 96, textAlign: 'right' },
  emptyVersion: { paddingHorizontal: spacing.md, paddingVertical: spacing.md },
});
