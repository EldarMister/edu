import React, { useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ConnectionStatus } from '@/components/ConnectionStatus';
import { WorkShiftBanner } from '@/components/WorkShiftBanner';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { ActivityIndicator, SafeAreaView, ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { confirmEditorNavigation, useEditorDirty } from '@/components/EditorNavigationGuard';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { api, apiError } from '@/lib/api';
import { warehouseNavigation, type WarehouseView } from '@/navigation/adminWorkspaceNavigation';
import { useRecipePreview, type RecipePreview } from '@/services/api/menuWorkspace';
import { qty, useWarehouseLocations, useWarehousePolicy } from '@/services/api/warehouse';
import { unitLabel } from '@/services/api/warehouseUnits';
import { useNotifications } from '@/store/notifications';
import { colors, spacing } from '@/theme';
import { balanceMoney } from '@/utils/warehouseBalance';
import { MenuStockCatalogue } from './MenuStockCatalogue';
import { QuantityInput, RecipeCostSummary, RecipeDraftFields } from './MenuRecipeComposition';
import {
  recipeDraftPayload, recipeDraftRows, recipePreviewItems, recipeProcessingLabel, recipeQuantity, validRecipeRows,
  type SavedRecipeItem,
} from './menuRecipeDraft';
import { WarehouseScreen } from './WarehouseScreen';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { WorkspaceActionsSlot, WorkspaceHeaderProvider, useWorkspaceHeaderCount, useWorkspaceHeaderTitle } from './WorkspaceHeader';

type Section = 'recipes' | 'preparations' | 'warehouse';
const SECTIONS: { key: Section; label: string }[] = [
  { key: 'recipes', label: 'Техкарты меню' }, { key: 'preparations', label: 'Полуфабрикаты' }, { key: 'warehouse', label: 'Склад' },
];

type RecipeDish = { id: string; name: string; category?: { name: string }; isSet?: boolean; hasDirectStock?: boolean; catalogKind?: 'goods' | 'recipe' };
type StaffRecipeItem = SavedRecipeItem & { id: string; unit: string; netWeightGrams?: number | null };
type StaffRecipe = {
  dishId: string; dishName: string; isSet: boolean; catalogKind: 'goods' | 'recipe'; version?: number;
  stockIngredientId?: string | null; stockItem?: { name: string; amount: number; unit: string } | null;
  items: StaffRecipeItem[];
  metadata?: { outputQuantity?: number; outputUnit?: string; instructions?: string } | null;
  variants?: { id: string; name: string }[];
  variantRecipes?: Record<string, { items: StaffRecipeItem[]; metadata: StaffRecipe['metadata'] }>;
  components?: { dishId: string; dishName: string; variantId?: string; quantity: number; foodCost: number | null }[];
};
type StaffRecipeData = { recipe: StaffRecipe; modifiers: { groups: { id?: string; name: string; options: { name: string; isActive?: boolean }[] }[] } };

/** PWA WarehouseStaffApp: the stock-keeper workplace for kitchen and bar staff with warehouse access. */
export function WarehouseStaffScreen(props: { onBack: () => void }) {
  return <WorkspaceHeaderProvider><StaffWorkplace {...props} /></WorkspaceHeaderProvider>;
}

/** PWA workspace-header of the staff app: «← Назад», the title with the count, the page's tools (their own line on phones). */
function StaffHeader({ title, onBack }: { title: string; onBack: () => void }) {
  const count = useWorkspaceHeaderCount();
  const page = useWorkspaceHeaderTitle();
  const phone = useWindowDimensions().width < 640;
  const actions = <WorkspaceActionsSlot style={phone ? styles.headerActionsRow : undefined} />;
  return <View style={styles.header}>
    <View style={styles.headerStart}>
      <Button title="← Назад" size="md" variant="secondary" onPress={() => page?.onBack ? page.onBack() : confirmEditorNavigation(onBack)} />
      <Text accessibilityRole="header" style={styles.title} numberOfLines={1} translate>{page?.title ?? title}</Text>
      {count != null ? <Text style={styles.count} accessibilityLabel={`Записей: ${count}`}>{count}</Text> : null}
    </View>
    {phone ? null : actions}
    <ConnectionStatus />
    {phone ? actions : null}
  </View>;
}

function StaffWorkplace({ onBack }: { onBack: () => void }) {
  const [section, setSection] = useState<Section>('recipes');
  const [view, setView] = useState<WarehouseView>('balances');
  const { canAction, canEditSection } = usePermissions();
  const locations = useWarehouseLocations();
  const policy = useWarehousePolicy();
  const views = warehouseNavigation(canAction, locations.data?.locations.length ?? 0, policy.data, !canEditSection('warehouse'), true);
  const current = views.find((entry) => entry.key === view) ?? views[0];
  const title = section === 'recipes' ? 'Техкарты меню' : section === 'preparations' ? 'Полуфабрикаты' : current?.label ?? 'Склад';
  // PWA: the lists on a sheet stand on the grey page, the tech cards on the white one.
  return <SafeAreaView style={[styles.page, section !== 'recipes' && styles.pageGrey]} edges={['top', 'bottom']}>
    <StaffHeader title={title} onBack={onBack} />
    <WorkShiftBanner />
    <View style={styles.nav} accessibilityLabel="Разделы склада">
      {SECTIONS.map((item) => <Button key={item.key} title={item.label} size="md" variant={section === item.key ? 'primary' : 'secondary'}
        onPress={() => { if (item.key !== section) confirmEditorNavigation(() => setSection(item.key)); }} />)}
    </View>
    <View style={styles.body}>
      {section === 'recipes' ? <StaffRecipes /> : null}
      {section === 'preparations' ? <MenuStockCatalogue view="preparations" /> : null}
      {section === 'warehouse' ? <>
        {views.length ? <View style={styles.viewSelect}><AnchoredSelectScope>
          <Select title="Раздел склада" value={current?.key ?? 'balances'} onChange={(next) => { if (next !== current?.key) confirmEditorNavigation(() => setView(next as WarehouseView)); }}
            options={views.map((entry) => ({ value: entry.key, label: entry.label }))} />
        </AnchoredSelectScope></View> : null}
        {current ? <WarehouseScreen key={current.key} view={current.key} /> : <Text style={styles.empty} translate>Нет доступа к этому разделу.</Text>}
      </> : null}
    </View>
  </SafeAreaView>;
}

function StaffRecipes() {
  const { canAction } = usePermissions();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const dishes = useQuery({
    queryKey: ['admin', 'warehouse', 'recipe-dishes', search],
    queryFn: async () => (await api.get<RecipeDish[]>('/admin/warehouse/dishes', { params: { search } })).data,
  });
  const rows = (dishes.data ?? []).filter((dish) => dish.catalogKind ? dish.catalogKind === 'recipe' : !dish.hasDirectStock);
  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.card}>
      <View style={styles.searchRow}>
        <PwaIcon name="search" size={15} color={colors.textMuted} />
        <TextInput accessibilityLabel="Поиск техкарты" placeholder="Блюдо, напиток или заготовка" value={search}
          onChangeText={setSearch} style={styles.searchInput} />
      </View>
      {dishes.isPending ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : null}
      {dishes.isError ? <Text accessibilityRole="alert" style={[styles.error, styles.padded]}>{apiError(dishes.error)}</Text> : null}
      {rows.map((dish) => <FastPressable key={dish.id} accessibilityRole="button" style={styles.dish} onPress={() => setOpen(dish.id)}>
        <View style={styles.flex}>
          <Text style={styles.strong}>{dish.name}</Text>
          <Text style={styles.muted}>{dish.category?.name ?? (dish.isSet ? 'Сет' : 'Блюдо')} · меню</Text>
        </View>
        <Text style={styles.link} translate>{canAction('warehouseCosts') ? 'Состав и себестоимость →' : 'Состав →'}</Text>
      </FastPressable>)}
      {dishes.isSuccess && !dishes.data.length ? <Text style={[styles.muted, styles.padded]} translate>Здесь появятся техкарты, добавленные в меню.</Text> : null}
    </View>
    {open ? <StaffRecipePage key={open} dishId={open} onClose={() => setOpen(null)} onOpenDish={setOpen} /> : null}
  </ScrollView>;
}

function StaffRecipePage({ dishId, onClose, onOpenDish }: { dishId: string; onClose: () => void; onOpenDish: (id: string) => void }) {
  const query = useQuery({
    queryKey: ['admin', 'warehouse', 'recipe-draft', dishId],
    queryFn: async () => (await api.get<StaffRecipeData>(`/admin/warehouse/dishes/${encodeURIComponent(dishId)}/recipe-draft`)).data,
  });
  if (!query.data) return <WarehouseWorkspace title="Техкарта" onClose={onClose} pending={query.isPending}>
    {query.isError ? <View style={styles.content}>
      <Text accessibilityRole="alert" style={styles.error}>{apiError(query.error)}</Text>
      <Button title="Повторить" size="md" variant="secondary" onPress={() => void query.refetch()} />
    </View> : null}
  </WarehouseWorkspace>;
  return <StaffRecipeForm initial={query.data} onClose={onClose} onOpenDish={onOpenDish} />;
}

function StaffRecipeForm({ initial, onClose, onOpenDish }: { initial: StaffRecipeData; onClose: () => void; onOpenDish: (id: string) => void }) {
  const recipe = initial.recipe;
  const { canAction } = usePermissions();
  const editable = canAction('warehouseRecipes') && !recipe.isSet && recipe.catalogKind === 'recipe' && !recipe.stockIngredientId;
  const costs = canAction('warehouseCosts');
  const queryClient = useQueryClient();
  const notify = useNotifications((state) => state.push);
  const [rows, setRows] = useState(() => recipeDraftRows(recipe.items));
  const [metadata, setMetadata] = useState(() => recipe.metadata ?? {});
  const [initialValues] = useState(() => JSON.stringify([rows, metadata]));
  const { markSaved, confirmClose } = useEditorDirty(editable && initialValues !== JSON.stringify([rows, metadata]));
  const [variantId, setVariantId] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const variants = recipe.variants ?? [];
  const ownRecipe = recipe.variantRecipes?.[variantId];
  const displayed = ownRecipe ? { ...recipe, ...ownRecipe, variants: [] } : recipe;
  const displayedMetadata = ownRecipe?.metadata ?? metadata;
  const editingBase = editable && !ownRecipe;
  const validRows = validRecipeRows(rows);
  const preview = useRecipePreview(!editingBase || validRows ? {
    dishId: recipe.dishId, variantId: variantId || undefined, ownRecipe: !!ownRecipe,
    metadata: { outputQuantity: displayedMetadata?.outputQuantity, outputUnit: displayedMetadata?.outputUnit },
    items: !recipe.stockIngredientId && !recipe.isSet && recipe.catalogKind === 'recipe'
      ? ownRecipe ? recipeDraftPayload(recipeDraftRows(ownRecipe.items)) : recipePreviewItems(rows, variants.map(({ id }) => id))
      : [],
  } as Parameters<typeof useRecipePreview>[0] : null);
  function close() {
    if (submitting.current) return;
    confirmClose(onClose);
  }

  async function save(closeAfterSave = true) {
    if (!editable || submitting.current) return false;
    if (!validRows) { setError('Проверьте количество и этапы обработки. Для расчёта от нетто нужен положительный выход.'); return false; }
    if (metadata.outputQuantity !== undefined && metadata.outputQuantity < 0.001) {
      setError('Укажите выход блюда не меньше 0,001.');
      return false;
    }
    setError('');
    submitting.current = true;
    setPending(true);
    try {
      await api.put(`/admin/warehouse/dishes/${encodeURIComponent(recipe.dishId)}/recipe-draft`, {
        expectedVersion: recipe.version, items: recipeDraftPayload(rows), metadata,
      });
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      notify({ message: 'Техкарта сохранена', type: 'success', at: new Date().toISOString() });
      markSaved();
      if (closeAfterSave) onClose();
      return true;
    } catch (failure) {
      const message = apiError(failure);
      setError(message);
      notify({ message, type: 'error', at: new Date().toISOString() });
      return false;
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }
  const footer = editingBase ? <View style={styles.actions}>
    <Button title={pending ? 'Сохранение…' : 'Сохранить'} size="md" disabled={pending} onPress={() => void save()} />
    <Button title="Отмена" size="md" variant="secondary" disabled={pending} onPress={close} />
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </View> : undefined;
  return <WarehouseWorkspace title={recipe.dishName} onClose={close} footer={footer}>
    <AnchoredSelectScope>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {costs || preview.data?.stockItem || variants.length > 0 ? <View style={styles.card}>
        <View style={styles.padded}>
          {variants.length > 0 ? <Select title="Вариант техкарты" value={variantId} onChange={setVariantId}
            options={[{ value: '', label: 'Базовая норма' }, ...variants.map(({ id, name }) => ({ value: id, label: name, translate: false }))]} /> : null}
          <RecipeCostSummary preview={preview} showCosts={costs} showError={!editingBase} showMissing={!editingBase}
            showPriceMetrics={!variants.length || !!variantId} />
        </View>
      </View> : null}
      {recipe.components?.length ? <View style={styles.section}>
        <Text style={styles.sectionTitle} translate>Состав сета</Text>
        <Text style={styles.muted} translate>Расход сырья определяется техкартами блюд в составе сета.</Text>
        {recipe.components.map((component) => <FastPressable key={`${component.dishId}:${component.variantId ?? ''}`} accessibilityRole="button"
          style={styles.dish} onPress={() => onOpenDish(component.dishId)}>
          <Text style={styles.link}>{component.dishName} × {component.quantity}</Text>
          <Text style={styles.value}>{costs ? component.foodCost == null ? 'Неизвестно' : balanceMoney(component.foodCost) : 'Открыть состав'} →</Text>
        </FastPressable>)}
      </View> : null}
      {editingBase ? <View style={styles.section}>
        <RecipeDraftFields rows={rows} onChange={setRows} variants={variants.filter(({ id }) => !recipe.variantRecipes?.[id])}
          showCosts={costs} disabled={pending} allowCreate={false} preview={preview} previewVariant={variantId || undefined} />
        <Text style={styles.label} translate>Выход готового блюда</Text>
        <View style={styles.actions}>
          <QuantityInput label="Выход готового блюда" style={styles.short} disabled={pending} placeholder=""
            value={metadata.outputQuantity ?? null}
            onChange={(outputQuantity) => setMetadata((value) => ({ ...value, outputQuantity: outputQuantity ?? undefined }))} />
          <TextInput accessibilityLabel="Единица выхода" placeholder="г" style={[styles.input, styles.short]} value={metadata.outputUnit ?? ''}
            editable={!pending} onChangeText={(outputUnit) => setMetadata((value) => ({ ...value, outputUnit }))} />
        </View>
        <Text style={styles.label} translate>Способ приготовления</Text>
        <TextInput accessibilityLabel="Способ приготовления" multiline style={[styles.input, styles.instructions]} value={metadata.instructions ?? ''} editable={!pending}
          onChangeText={(instructions) => setMetadata((value) => ({ ...value, instructions }))} />
      </View> : <>
        {displayed.items.length && !preview.data?.stockItem ? <RecipeReadOnly items={displayed.items} variants={displayed.variants ?? []}
          costs={costs} preview={preview.data} /> : null}
        {displayed.metadata?.outputQuantity != null ? <Text style={styles.value}>Выход: <Text style={styles.strong}>
          {qty(displayed.metadata.outputQuantity, displayed.metadata.outputUnit ?? '')}</Text></Text> : null}
        {displayed.metadata?.instructions ? <View style={styles.section}>
          <Text style={styles.sectionTitle} translate>Способ приготовления</Text>
          <Text style={styles.value}>{displayed.metadata.instructions}</Text>
        </View> : null}
        {!displayed.items.length && !recipe.components?.length && !recipe.stockItem && !preview.data?.stockItem
          ? <Text style={styles.muted} translate>Состав этой техкарты ещё не заполнен.</Text> : null}
      </>}
      {initial.modifiers.groups.length ? <View style={styles.section}>
        <Text style={styles.sectionTitle} translate>Модификаторы</Text>
        {initial.modifiers.groups.map((group, index) => <View key={group.id ?? index}>
          <Text style={styles.strong}>{group.name}</Text>
          <Text style={styles.muted}>{group.options.filter((option) => option.isActive !== false).map((option) => option.name).join(', ')}</Text>
        </View>)}
      </View> : null}
    </ScrollView>
    </AnchoredSelectScope>
  </WarehouseWorkspace>;
}

function RecipeReadOnly({ items, variants, costs, preview }: {
  items: StaffRecipeItem[]; variants: { id: string; name: string }[]; costs: boolean; preview?: RecipePreview;
}) {
  const calculated = new Map(preview?.items.map((row) => [row.ingredientId, row]));
  // PWA StaffRecipePage: a table from 768 px (Ингредиент | Склад | Обработка | Брутто | Нетто | Себестоимость), blocks on phones.
  const table = useWindowDimensions().width >= 768;
  const values = (row: StaffRecipeItem) => {
    const source = calculated.get(row.ingredientId);
    const unit = source ? unitLabel(source.amountUnit) : row.unit;
    const net = source ? source.netAmount : row.netAmount;
    const netWeight = source ? source.netWeightGrams : row.netWeightGrams;
    return { source, unit, gross: qty(source?.amount ?? row.amount, unit),
      net: netWeight == null ? net == null ? '—' : qty(net, unit) : recipeQuantity(netWeight, 'г') + (net != null ? ` · ${recipeQuantity(net, unit)}` : ''),
      cost: source?.lineCost == null ? 'Неизвестно' : balanceMoney(source.lineCost) };
  };
  if (table) return <View style={styles.section}>
    <Text style={styles.sectionTitle} translate>Состав техкарты</Text>
    <View style={styles.tableRow}>
      {['Ингредиент', 'Склад', 'Обработка', 'Брутто', 'Нетто', ...(costs ? ['Себестоимость'] : [])].map((label, index) =>
        <Text key={label} style={[styles.muted, styles.tableCell, index === 0 && styles.tableName, index > 2 && styles.right]} translate>{label}</Text>)}
    </View>
    {items.map((row) => {
      const value = values(row);
      return <View key={row.id} style={styles.tableRow}>
        <View style={[styles.tableCell, styles.tableName]}>
          <Text style={styles.value}>{row.name}</Text>
          {variants.map((variant) => row.variantAmounts?.[variant.id] != null
            ? <Text key={variant.id} style={styles.muted}>{variant.name}: {qty(row.variantAmounts[variant.id], row.unit)}</Text> : null)}
        </View>
        <Text style={[styles.value, styles.tableCell]}>{value.source?.warehouseName ?? '—'}</Text>
        <Text style={[styles.value, styles.tableCell]} translate>{recipeProcessingLabel(row) || 'Без обработки'}</Text>
        <Text style={[styles.value, styles.tableCell, styles.right]}>{value.gross}</Text>
        <Text style={[styles.value, styles.tableCell, styles.right]}>{value.net}</Text>
        {costs ? <Text style={[styles.value, styles.tableCell, styles.right]} translate={value.cost === 'Неизвестно'}>{value.cost}</Text> : null}
      </View>;
    })}
  </View>;
  return <View style={styles.section}>
    <Text style={styles.sectionTitle} translate>Состав техкарты</Text>
    {items.map((row) => {
      const { source, unit, net: netLabel, cost } = values(row);
      return <View key={row.id} style={styles.item}>
        <Text style={styles.strong}>{row.name}</Text>
        {variants.map((variant) => row.variantAmounts?.[variant.id] != null
          ? <Text key={variant.id} style={styles.muted}>{variant.name}: {qty(row.variantAmounts[variant.id], row.unit)}</Text> : null)}
        <View style={styles.grid}>
          <Cell label="Склад" value={source?.warehouseName ?? '—'} />
          <Cell label="Обработка" value={recipeProcessingLabel(row) || 'Без обработки'} />
          <Cell label="Брутто" value={qty(source?.amount ?? row.amount, unit)} />
          <Cell label="Нетто" value={netLabel} />
          {costs ? <Cell label="Себестоимость" value={cost} /> : null}
        </View>
      </View>;
    })}
  </View>;
}

function Cell({ label, value }: { label: string; value: string }) {
  return <View style={styles.cell}><Text style={styles.muted} translate>{label}</Text><Text style={styles.value} translate={value === 'Неизвестно'}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  tableRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  tableCell: { flex: 1, minWidth: 0 },
  tableName: { flex: 2 },
  right: { textAlign: 'right' },
  page: { flex: 1, backgroundColor: colors.card },
  pageGrey: { backgroundColor: colors.background },
  headerActionsRow: { width: '100%', paddingBottom: spacing.sm },
  count: { fontSize: 13, color: colors.textLight },
  header: { minHeight: 64, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm,
    paddingHorizontal: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerStart: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
  title: { flexShrink: 1, fontSize: 20, fontWeight: '600', color: colors.textPrimary },
  nav: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, padding: spacing.md, paddingBottom: 0 },
  body: { flex: 1, minHeight: 0 },
  viewSelect: { paddingHorizontal: spacing.md, paddingTop: spacing.md },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.card, overflow: 'hidden' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 6, margin: spacing.md, minHeight: 40, paddingHorizontal: 10,
    borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  searchInput: { flex: 1, fontSize: 14, color: colors.textPrimary, paddingVertical: 4 },
  dish: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, padding: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  flex: { flex: 1, minWidth: 0 },
  section: { gap: spacing.sm },
  sectionTitle: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  item: { gap: 6, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 },
  cell: { width: '50%', paddingRight: 8, gap: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  label: { fontSize: 13, color: colors.textSecondary },
  input: { minHeight: 40, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, fontSize: 14, color: colors.textPrimary },
  short: { width: 110 },
  instructions: { minHeight: 112, textAlignVertical: 'top', paddingTop: 8 },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  value: { fontSize: 14, color: colors.textPrimary },
  muted: { fontSize: 12, color: colors.textMuted },
  link: { fontSize: 14, color: colors.primary },
  error: { fontSize: 14, color: colors.danger },
  padded: { padding: spacing.md, gap: spacing.sm },
  loading: { padding: spacing.lg },
  empty: { padding: spacing.lg, textAlign: 'center', color: colors.textMuted },
});
