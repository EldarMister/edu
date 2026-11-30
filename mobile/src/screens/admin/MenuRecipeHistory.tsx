// Port of PWA warehouse/RecipeHistoryDrawer.tsx: saved versions of a dish composition.
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { api, apiError } from '@/lib/api';
import { colors, radius, spacing } from '@/theme';
import { normalizeUnitLabel } from '@/services/api/warehouseUnits';
import { PROCESSING_METHODS, recipeQuantity, type ProcessingBasis, type ProcessingMethod, type ProcessingStage } from './menuRecipeDraft';
import { MenuDialog } from './MenuWorkspaceUi';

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
const dateTime = (value: string) => new Date(value).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek', day: '2-digit', month: '2-digit',
  year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function RecipeHistoryDialog({ dishId, name, isSet, onClose }: { dishId: string; name: string; isSet: boolean; onClose: () => void }) {
  const [selectedId, setSelectedId] = useState('');
  const query = useQuery({
    queryKey: ['admin', 'warehouse', 'recipe-history', dishId],
    queryFn: async () => (await api.get<RecipeRevision[]>(`/admin/warehouse/dishes/${encodeURIComponent(dishId)}/recipe-revisions`,
      { params: { view: 'composition' } })).data,
  });
  const selected = query.data?.find(({ id }) => id === selectedId) ?? query.data?.[0];
  return <MenuDialog title="История состава" tall onClose={onClose}>
    <Text style={styles.secondary}>{name}</Text>
    {query.isPending ? <ActivityIndicator color={colors.primary} /> : query.isError ? <View style={styles.stack}>
      <Text accessibilityRole="alert" style={styles.error}>{apiError(query.error)}</Text>
      <Button title="Повторить загрузку" variant="secondary" size="md" onPress={() => void query.refetch()} />
    </View> : selected ? <>
      <AnchoredSelectScope><Select title="Версия состава" value={selected.id} onChange={setSelectedId}
        options={(query.data ?? []).map((row) => ({ value: row.id, label: `Версия ${row.version} · ${dateTime(row.replacedAt)}`, translate: false }))} /></AnchoredSelectScope>
      <View style={styles.fields}>
        {selected.savedAt ? <HistoryField label="Сохранена" value={dateTime(selected.savedAt)} note={selected.savedBy} /> : null}
        <HistoryField label="Заменена" value={dateTime(selected.replacedAt)} note={selected.replacedBy ?? 'Автор не записан'} />
        {selected.output ? <HistoryField label="Выход" value={recipeQuantity(selected.output.amount, selected.output.unit ? normalizeUnitLabel(selected.output.unit) : '')} /> : null}
      </View>
      <RevisionComposition revision={selected} isSet={isSet} />
    </> : <Text style={styles.muted} translate>Сохранённых версий пока нет.</Text>}
  </MenuDialog>;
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
      {ownRecipe?.instructions ? <Disclosure title="Технология приготовления"><Text style={styles.text}>{ownRecipe.instructions}</Text></Disclosure> : null}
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
    {revision.instructions ? <Disclosure title="Технология приготовления"><Text style={styles.text}>{revision.instructions}</Text></Disclosure> : null}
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
});
