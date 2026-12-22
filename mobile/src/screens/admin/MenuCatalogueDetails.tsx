// Port of PWA warehouse/CatalogueDetails.tsx: «Состав» of a dish, usage of an ingredient, preparation composition.
import React, { useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { Select } from '@/components/Select';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { colors, spacing } from '@/theme';
import { RecordCard, RecordMetric, useRecordCards } from './RecordCards';
import { balanceMoney as money, balanceQuantity as qty, stockQuantity } from '@/utils/warehouseBalance';
import { normalizeUnitLabel, unitLabel } from '@/services/api/warehouseUnits';
import { usePreparationRecipe, type PreparationRecipe } from '@/services/api/warehouse';
import { useIngredientDetails, useMenuRecipe, type IngredientDetails, type IngredientUsage, type MenuRecipe } from '@/services/api/menuWorkspace';
import type { AdminDish } from '@/services/api/admin';
import { recipeProcessingLabel, recipeQuantity } from './menuRecipeDraft';
import { PartialCostText, printTableReport, ToolTextButton } from './MenuWorkspaceUi';
import { HistoryCompositionTable, RecipeHistoryList } from './MenuRecipeHistory';

function CatalogueState({ pending, error, onRetry, children }: { pending: boolean; error: unknown; onRetry: () => void; children: ReactNode }) {
  if (pending) return <ActivityIndicator color={colors.primary} style={styles.loading} />;
  if (error) return <View style={styles.stack}>
    <Text accessibilityRole="alert" style={styles.error}>{apiError(error)}</Text>
    <FastPressable accessibilityRole="button" onPress={onRetry}><Text style={styles.link} translate>Повторить загрузку</Text></FastPressable>
  </View>;
  return <>{children}</>;
}

type Column = { label: string; width: number; right?: boolean };
function Table({ columns, rows, footer }: { columns: Column[]; rows: ReactNode[][]; footer?: ReactNode[] }) {
  const width = columns.reduce((sum, column) => sum + column.width, 0);
  // Phones: blocks instead of the table scrolled sideways.
  const cards = useRecordCards();
  const cell = (content: ReactNode, column: Column, key: number, strong = false) => <View key={key} style={[styles.cell, { width: column.width }]}>
    {typeof content === 'string' || typeof content === 'number'
      ? <Text style={[styles.cellText, column.right && styles.right, strong && styles.strong]}>{content}</Text> : content}
  </View>;
  const value = (content: ReactNode, strong = false) => typeof content === 'string' || typeof content === 'number'
    ? <Text style={[styles.cellText, strong && styles.strong]}>{content}</Text> : content;
  if (cards && columns.length > 1) return <View>
    {rows.map((row, index) => <RecordCard key={index} first={index === 0} title={value(row[0], true)}>
      {row.slice(1).map((content, position) => <RecordMetric key={position} label={columns[position + 1].label}>{value(content)}</RecordMetric>)}
    </RecordCard>)}
    {footer ? <RecordCard title={value(footer[0], true)}>
      {footer.slice(1).map((content, position) => content === '' || content == null ? null
        : <RecordMetric key={position} label={columns[position + 1].label}>{value(content, true)}</RecordMetric>)}
    </RecordCard> : null}
  </View>;
  return <ScrollView horizontal showsHorizontalScrollIndicator={false}>
    <View style={{ width: Math.max(width, 280) }}>
      <View style={[styles.row, styles.head]}>{columns.map((column, index) => <View key={index} style={[styles.cell, { width: column.width }]}>
        <Text style={[styles.headText, column.right && styles.right]} translate>{column.label}</Text></View>)}</View>
      {rows.map((row, index) => <View key={index} style={styles.row}>{row.map((content, position) => cell(content, columns[position], position))}</View>)}
      {footer ? <View style={[styles.row, styles.foot]}>{footer.map((content, position) => cell(content, columns[position], position, true))}</View> : null}
    </View>
  </ScrollView>;
}

/** PWA MenuUsageLink: the name of a dish, set or preparation opens its card; plain text without the menu section. */
function MenuUsageLink({ target, onOpen, children }: { target: UsageTarget; onOpen?: (target: UsageTarget) => void; children: string }) {
  const canMenu = usePermissions().canSection('menu');
  return onOpen && canMenu
    ? <FastPressable accessibilityRole="link" onPress={() => onOpen(target)}><Text style={styles.link}>{children}</Text></FastPressable>
    : <Text style={styles.cellText}>{children}</Text>;
}

export function DishComposition({ dish, onOpen }: { dish: AdminDish; onOpen?: (target: UsageTarget) => void }) {
  const [variantId, setVariantId] = useState(dish.variants[0]?.id ?? '');
  const query = useMenuRecipe(dish.id, variantId || undefined);
  const { canAction, canSection } = usePermissions();
  const costs = canAction('warehouseCosts');
  const canReadHistory = canSection('warehouse');
  return <View style={styles.stack} accessibilityLabel={`Состав: ${dish.name}`}>
    <View style={styles.headerRow}>
      <Text style={styles.title} translate>{canReadHistory ? 'Состав и история редактирования' : 'Состав'}</Text>
      {dish.variants.length > 0 ? <View style={styles.variantSelect}>
        <Select title="Вариант техкарты" value={variantId} onChange={setVariantId}
          options={[{ value: '', label: 'Общий состав' }, ...dish.variants.map((variant) => ({ value: variant.id, label: variant.name, translate: false }))]} />
      </View> : null}
    </View>
    <CatalogueState pending={query.isPending} error={query.error} onRetry={() => void query.refetch()}>
      {query.data ? <DishRecipeDetails recipe={query.data} costs={costs} onOpen={onOpen} /> : null}
    </CatalogueState>
    {/* PWA: the recalculation history follows the composition, the first row opening the current one. */}
    {canReadHistory && query.data ? <RecipeHistoryList dishId={dish.id} isSet={dish.isSet === true}
      current={<HistoryCompositionTable rows={query.data.items.map((item) => ({
        key: item.id, name: item.name, gross: recipeQuantity(item.amount, item.unit),
        net: item.netWeightGrams != null ? recipeQuantity(item.netWeightGrams, 'г')
          : recipeQuantity(item.netAmount ?? item.amount * (1 - (item.lossPercent ?? 0) / 100), item.unit),
      }))} />} /> : null}
  </View>;
}

function DishRecipeDetails({ recipe, costs, onOpen }: { recipe: MenuRecipe; costs: boolean; onOpen?: (target: UsageTarget) => void }) {
  const { items, stockItem, components, foodCost } = recipe;
  const knownCost = (cost: number | null) => cost == null ? 'Не рассчитана' : money(cost);
  const partial = foodCost == null ? recipe.partialFoodCost ?? null : null;
  const totalCost = partial != null ? <PartialCostText style={styles.cellText} missing={recipe.missingCosts ?? []}>{money(partial)}</PartialCostText>
    : knownCost(foodCost);
  return <>
    {stockItem ? <View style={styles.facts}>
      <Fact label="Списывается при продаже" value={stockItem.kind === 'preparation' || stockItem.kind === 'prepared_dish'
        ? <MenuUsageLink target={{ kind: 'preparation', id: stockItem.id }} onOpen={onOpen}>{stockItem.name}</MenuUsageLink> : stockItem.name} />
      <Fact label="Склад" value={stockItem.warehouseName ?? 'По маршруту блюда'} />
      <Fact label="Количество" value={recipeQuantity(stockItem.amount, normalizeUnitLabel(stockItem.unit))} />
      {costs ? <Fact label="Себестоимость" value={totalCost} /> : null}
    </View> : components?.length ? <Table
      columns={[{ label: 'Блюдо в сете', width: 200 }, { label: 'Количество', width: 100, right: true },
        ...(costs ? [{ label: 'Себестоимость строки', width: 160, right: true }] : [])]}
      rows={components.map((item) => [
        <View key="name"><MenuUsageLink target={{ kind: 'recipe', id: item.dishId, variantId: item.variantId }} onOpen={onOpen}>{item.dishName}</MenuUsageLink>
          {item.variantName ? <Text style={styles.muted}>{item.variantName}</Text> : null}
          {!item.accountingConfigured ? <Text style={styles.muted} translate>Складской учёт не настроен</Text> : null}</View>,
        String(item.quantity), ...(costs ? [knownCost(item.foodCost)] : [])])}
      footer={costs ? ['Итого', '', totalCost] : undefined} />
    : items.length ? <Table
      // PWA DishRecipeDetails: ingredient, gross, net and cost; an unknown cost is «Не рассчитана» in the warning colour.
      columns={[{ label: 'Ингредиент', width: 200 }, { label: 'Брутто', width: 110, right: true }, { label: 'Нетто', width: 110, right: true },
        ...(costs ? [{ label: 'Себестоимость', width: 130, right: true }] : [])]}
      rows={items.map((item) => {
        const net = item.netAmount ?? item.amount * (1 - (item.lossPercent ?? 0) / 100);
        return [item.name, recipeQuantity(item.amount, item.unit),
          item.netWeightGrams == null ? recipeQuantity(net, item.unit) : recipeQuantity(item.netWeightGrams, 'г'),
          ...(costs ? [item.lineCost == null ? <Text key="cost" style={[styles.cellText, styles.right, styles.warning]} translate>Не рассчитана</Text>
            : money(item.lineCost)] : [])];
      })} />
    : <Text style={styles.muted} translate>Состав пока не задан.</Text>}
  </>;
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return <View style={styles.fact}>
    <Text style={styles.muted} translate>{label}</Text>
    {typeof value === 'string' ? <Text style={styles.factValue}>{value}</Text> : value}
  </View>;
}

const usageGroups: { title: string; kinds: IngredientUsage['kind'][]; composition?: boolean }[] = [
  { title: 'Используется в полуфабрикатах', kinds: ['preparation'], composition: true },
  { title: 'Используется в техкартах', kinds: ['recipe'], composition: true },
  { title: 'Прямая продажа', kinds: ['stock', 'variant'] },
  { title: 'Используется в модификаторах', kinds: ['modifier'] },
];

export type UsageTarget = { id: string; kind: 'recipe' | 'goods' | 'set' | 'preparation'; variantId?: string | null };

export function CatalogueUsage({ id, prepared, onOpen }: { id: string; prepared: boolean; onOpen?: (target: UsageTarget) => void }) {
  const query = useIngredientDetails(id);
  const { canAction } = usePermissions();
  const costs = canAction('warehouseCosts');
  const [balancesOpen, setBalancesOpen] = useState(false);
  const item = query.data;
  return <CatalogueState pending={query.isPending} error={query.error} onRetry={() => void query.refetch()}>
    {item ? <View style={styles.stack}>
      <IngredientUsageTable item={item} costs={costs} onOpen={onOpen} />
      {!prepared ? <>
        <FastPressable accessibilityRole="button" accessibilityState={{ expanded: balancesOpen }} onPress={() => setBalancesOpen(!balancesOpen)}>
          <Text style={styles.link} translate>Остатки на складах</Text>
        </FastPressable>
        {balancesOpen ? <Table columns={[{ label: 'Склад', width: 170 }, { label: 'Остатки', width: 120, right: true },
          ...(costs ? [{ label: 'Себестоимость', width: 130, right: true }] : [])]}
          rows={item.balances.length ? item.balances.map((balance) => [balance.warehouseName, stockQuantity(balance.stock, item),
            ...(costs ? [balance.avgCost == null ? '—' : money(balance.avgCost)] : [])]) : [['Остатков по складам пока нет.', '', ...(costs ? [''] : [])]]} /> : null}
      </> : null}
    </View> : null}
  </CatalogueState>;
}

export function IngredientUsageTable({ item, costs, onOpen }: { item: IngredientDetails; costs: boolean; onOpen?: (target: UsageTarget) => void }) {
  const link = (name: string, target: UsageTarget) => <MenuUsageLink target={target} onOpen={onOpen}>{name}</MenuUsageLink>;
  const rows = item.usage;
  if (!rows && item.usedInDishes?.length) return <View style={styles.stack}>
    <Text style={styles.title} translate>Где используется</Text>
    {item.usedInDishes.map((dish) => <View key={dish.id}>{link(dish.name, { id: dish.id, kind: 'recipe' })}</View>)}
  </View>;
  if (!rows?.length) return <Text style={styles.muted} translate>Пока нигде не используется.</Text>;
  return <View style={styles.groups}>{usageGroups.map((group) => {
    const entries = rows.filter((row) => group.kinds.includes(row.kind));
    if (!entries.length) return null;
    return <View key={group.title} style={styles.stack}>
      <Text style={styles.title} translate>{group.title}</Text>
      <Table columns={[{ label: 'Название', width: 200 }, { label: group.composition ? 'Брутто' : 'Количество', width: 110, right: true },
        ...(group.composition ? [{ label: 'Нетто', width: 110, right: true }] : []),
        ...(group.composition && costs ? [{ label: 'Цена, с', width: 110, right: true }] : [])]}
        rows={entries.map((row) => [
          <View key="name">{link(row.name, { id: row.targetId, variantId: row.variantId,
            kind: row.kind === 'preparation' ? 'preparation' : row.isSet ? 'set' : row.catalogKind === 'goods' ? 'goods' : 'recipe' })}
            {row.label || !row.active ? <Text style={styles.muted}>{[row.label, !row.active ? 'Неактивно' : ''].filter(Boolean).join(' · ')}</Text> : null}</View>,
          row.quantity == null || !row.unit ? '—' : recipeQuantity(row.quantity, row.unit),
          ...(group.composition ? [row.netQuantity == null || !row.netUnit ? '—' : recipeQuantity(row.netQuantity, row.netUnit)] : []),
          ...(group.composition && costs ? [row.lineCost == null ? '—' : money(row.lineCost)] : []),
        ])} />
    </View>;
  })}</View>;
}

export function PreparationCost({ value, known, style }: { value: number | null | undefined; known?: number | null; style?: object }) {
  if (value != null) return <Text style={style}>{money(value)}</Text>;
  return <PartialCostText style={style} hint="Неполная себестоимость. Оформите поставку для ингредиентов без закупочной цены.">
    {money(known ?? 0)}</PartialCostText>;
}

/** PWA PreparationPrintButton: the saved recipe of a preparation with its process, as one printed sheet. */
export async function printPreparationRecipe(recipe: PreparationRecipe, showCosts: boolean, t: (value: string) => string) {
  const costLabel = (cost: number | null | undefined) => cost == null ? t('Неизвестно') : money(cost);
  const caption = [t('Выход') + ' ' + recipeQuantity(recipe.outputQuantity, unitLabel(recipe.outputUnit)),
    ...(showCosts ? [t('Себестоимость') + ': ' + costLabel(recipe.totalCost)] : [])].join(' · ');
  const headings = ['Продукты', 'Обработка', 'Брутто', 'Нетто', ...(showCosts ? ['Себестоимость'] : [])].map(t);
  const lines = recipe.items.map((item) => {
    const unit = unitLabel(item.unit);
    const net = item.netWeightGrams == null
      ? recipeQuantity(item.netAmount ?? item.quantity * (1 - (item.lossPercent ?? 0) / 100), unit)
      : recipeQuantity(item.netWeightGrams, 'г');
    return [item.name, recipeProcessingLabel(item) || '—', recipeQuantity(item.quantity, unit), net, ...(showCosts ? [costLabel(item.lineCost)] : [])];
  });
  await printTableReport(recipe.name, caption, headings, lines, { title: t('Технология приготовления'), text: recipe.instructions ?? '' });
}

export function PreparationComposition({ id, warehouseId }: { id: string; warehouseId?: string }) {
  const t = useT();
  const notify = useNotifications((state) => state.push);
  const query = usePreparationRecipe(id, warehouseId);
  const costs = usePermissions().canAction('warehouseCosts');
  const recipe = query.data;
  return <CatalogueState pending={query.isPending} error={query.error} onRetry={() => void query.refetch()}>
    {recipe ? <View style={styles.stack}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, styles.grow]} translate>Состав</Text>
        <ToolTextButton icon="adminPrinter" label="Распечатать" hint="Печать сохранённой рецептуры" disabled={!recipe.items.length}
          onPress={() => void printPreparationRecipe(recipe, costs, t).catch((failure: unknown) =>
            notify({ message: apiError(failure), type: 'error', at: new Date().toISOString() }))} />
      </View>
      <Table columns={[{ label: 'Ингредиент', width: 200 }, { label: 'Брутто', width: 100, right: true }, { label: 'Нетто', width: 130, right: true },
        ...(costs ? [{ label: 'Себестоимость', width: 120, right: true }] : [])]}
        rows={recipe.items.length ? recipe.items.map((item) => {
          const unit = unitLabel(item.unit);
          const net = item.netAmount ?? item.quantity * (1 - (item.lossPercent ?? 0) / 100);
          const processing = recipeProcessingLabel(item);
          return [<View key="name"><Text style={styles.cellText}>{item.name}</Text>{processing ? <Text style={styles.muted}>{processing}</Text> : null}</View>,
            qty(item.quantity, unit), item.netWeightGrams == null ? qty(net, unit) : recipeQuantity(item.netWeightGrams, 'г'),
            ...(costs ? [<PreparationCost key="cost" value={item.lineCost} known={item.knownLineCost} style={[styles.cellText, styles.right]} />] : [])];
        }) : [['Состав пока не задан.', '', '', ...(costs ? [''] : [])]]}
        footer={['', '', `Выход: ${qty(recipe.outputQuantity, unitLabel(recipe.outputUnit))}`,
          ...(costs ? [<PreparationCost key="total" value={recipe.totalCost} known={recipe.knownTotalCost} style={[styles.cellText, styles.right, styles.strong]} />] : [])]} />
      {costs && !!recipe.missingCosts?.length ? <Text style={styles.muted}>Нет закупочной цены: {recipe.missingCosts.join(', ')}.</Text> : null}
    </View> : null}
  </CatalogueState>;
}

const styles = StyleSheet.create({
  loading: { paddingVertical: spacing.md },
  stack: { gap: spacing.sm },
  groups: { gap: spacing.lg },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md },
  variantSelect: { width: 224 },
  grow: { flex: 1 },
  warning: { color: colors.warning },
  title: { fontSize: 15, fontWeight: '500', color: colors.textPrimary },
  row: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  head: { borderBottomWidth: 1 },
  foot: { borderBottomWidth: 0 },
  cell: { paddingHorizontal: 8, paddingVertical: 8, justifyContent: 'center' },
  cellText: { fontSize: 13, color: colors.textPrimary },
  headText: { fontSize: 12, color: colors.textMuted },
  right: { textAlign: 'right' },
  strong: { fontWeight: '600' },
  muted: { fontSize: 12, color: colors.textMuted },
  error: { fontSize: 14, color: colors.danger },
  link: { fontSize: 14, color: colors.primary },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  fact: { minWidth: 140, gap: 2 },
  factValue: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
});
