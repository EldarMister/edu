// Port of PWA features/admin/pages/MenuEntryPage.tsx: one scrolling page for a product or a tech card
// (main parameters, price & cost, composition, portion variants, modifiers, «Дополнительно»).
import React, { useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { useNavigation } from '@react-navigation/native';
import { confirmEditorNavigation, useEditorDirty } from '@/components/EditorNavigationGuard';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button, Toggle } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, radius, spacing } from '@/theme';
import { money } from '@/utils/format';
import { prepStationOptions, usePrepStations } from '@/services/api/prepStations';
import { useAdminCategories, useCategoryMutations, type AdminDish, type MenuCategoryInput } from '@/services/api/admin';
import { useIngredients, useWarehousePolicy, type Ingredient } from '@/services/api/warehouse';
import { normalizeUnitLabel, unitLabel, unitLabelOptions } from '@/services/api/warehouseUnits';
import { useMenuEntry, useSaveMenuEntry, type MenuEntry } from '@/services/api/menuEntries';
import { useRecipePreview, type RecipeMetadata, type RecipePreview, type RecipePreviewInput } from '@/services/api/menuWorkspace';
import {
  recipeDraftPayload, recipeDraftRows, recipePreviewItems, recipeQuantity, salePrice, scaleRecipeDraftRows, validRecipeRows,
  menuCategoryOptions, type RecipeDraftRow, type SavedRecipeItem,
} from './menuRecipeDraft';
import { dishTaxInput, dishTaxValue, MenuTaxSelect } from './MenuTaxSelect';
import { BatchDialog, RecipeCostSummary, RecipeDraftFields } from './MenuRecipeComposition';
import { ModifierDraftFields, type ModifierDraft } from './MenuModifierFields';
import { MenuEntryPhoto } from './MenuEntryPhoto';
import { MenuCategoryFields, useMenuCategoryDraft } from './MenuCategoriesWorkspace';
import { RadioRow } from './MenuListTools';
import { DialogButtons, ListLoadError, MenuDialog, printTableReport, ToolIconButton } from './MenuWorkspaceUi';
import { WarehouseWorkspace } from './WarehouseWorkspace';

type VariantRecipeDraft = { rows: RecipeDraftRow[]; metadata: RecipeMetadata };
type VariantDraft = { key: string; id?: string; name: string; price: string; unit: string; ownRecipe?: VariantRecipeDraft | null };
type EntryDish = AdminDish & { variants: (AdminDish['variants'][number] & { stockIngredientId?: string | null })[] };

const emptyModifiers: ModifierDraft = { allowIngredientExclusions: false, groups: [] };
const maxRecipePortions = 10_000;
const addCategoryValue = '__new_category__';
const mainScreen = { value: '__main_screen__', label: 'Главный экран' };
const validPortionCount = (count: number) => Number.isSafeInteger(count) && count >= 1 && count <= maxRecipePortions;
const newVariant = (): VariantDraft => ({ key: randomUUID(), name: '', price: '', unit: 'шт' });
const savedRows = (items: unknown[] | undefined, copy = false) => recipeDraftRows((items ?? []) as SavedRecipeItem[], copy);

export function MenuEntryEditor({ id, kind, categoryId, onClose, initialVariantId, openComposition = false, copy = false }: {
  id?: string; kind: 'goods' | 'recipe'; categoryId?: string; onClose: () => void; initialVariantId?: string; openComposition?: boolean; copy?: boolean;
}) {
  const [next, setNext] = useState<{ count: number; categoryId: string }>();
  const query = useMenuEntry(id);
  if (id && query.isPending) return <WarehouseWorkspace title="Загрузка позиции" onClose={onClose} pending />;
  if (id && query.isError) return <WarehouseWorkspace title="Позиция меню" onClose={onClose}>
    <View style={styles.page}><ListLoadError error={query.error} onRetry={() => void query.refetch()} pending={query.isFetching} /></View>
  </WarehouseWorkspace>;
  return <MenuEntryForm key={next?.count ?? `${id ?? 'new'}:${copy}`} incoming={next ? undefined : query.data} kind={kind} copy={copy && !next}
    categoryId={next?.categoryId ?? categoryId} onClose={onClose} initialVariantId={initialVariantId} openComposition={openComposition}
    onCreateAnother={(selected) => setNext((current) => ({ count: (current?.count ?? 0) + 1, categoryId: selected }))} />;
}

function MenuEntryForm({ incoming, kind, categoryId, onClose, initialVariantId, openComposition, copy, onCreateAnother }: {
  incoming?: MenuEntry; kind: 'goods' | 'recipe'; categoryId?: string; onClose: () => void; initialVariantId?: string;
  openComposition: boolean; copy: boolean; onCreateAnother: (categoryId: string) => void;
}) {
  const t = useT();
  const { width } = useWindowDimensions();
  const wide = width >= 640;
  const [initial] = useState(incoming);
  const source = initial?.dish as EntryDish | undefined;
  const dish = copy ? undefined : source;
  const catalogKind = source?.catalogKind ?? kind;
  const isGoods = catalogKind === 'goods';
  const title = copy ? (isGoods ? 'Копирование товара' : 'Копирование техкарты') : dish ? (isGoods ? 'Редактирование товара' : 'Редактирование техкарты')
    : (isGoods ? 'Добавление товара' : 'Добавление техкарты');
  const categories = useAdminCategories().data ?? [];
  const { create: createCategory } = useCategoryMutations();
  const { stations } = usePrepStations();
  const { canAction, canSection, canEditSection } = usePermissions();
  const canEdit = canAction('editMenu');
  const canRecipe = canAction('warehouseRecipes');
  const canCosts = canAction('warehouseCosts');
  const canWarehouse = canSection('warehouse');
  const warehousePolicy = useWarehousePolicy(canWarehouse && !isGoods && canRecipe);
  const productionEnabled = !!(warehousePolicy.data?.warehouseProductionEnabled || warehousePolicy.data?.productionInUse);
  const stockQuery = useIngredients('', undefined, canWarehouse && !isGoods && canRecipe && productionEnabled);
  const stock = stockQuery.data;
  const saveEntry = useSaveMenuEntry();
  const push = useNotifications((state) => state.push);
  const [requestKey] = useState(() => randomUUID());
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const recipeOffset = useRef(0);
  const scrollToInitialRecipe = useRef(openComposition);
  const [tax, setTax] = useState(() => dishTaxValue(source));
  const [form, setForm] = useState(() => ({
    name: source?.name ?? '',
    categoryId: (source?.categoryId ?? categoryId) || mainScreen.value,
    price: source ? String(Number(source.price)) : '0',
    description: source?.description ?? '',
    voiceName: source?.voiceName ?? '',
    prepStation: source ? source.prepStation ?? '' : 'none',
    imageUrl: source?.imageUrl ?? '',
    isAvailable: copy ? false : source?.isAvailable ?? true,
    isWeighted: source?.isWeighted ?? false,
    weightedMeasure: source?.weightedMeasure ?? 'weight' as 'weight' | 'volume',
    weightedPriceBase: source?.weightedPriceBase ?? 100,
    excludeFromDiscounts: source?.excludeFromDiscounts ?? false,
    unit: normalizeUnitLabel(source?.unit),
  }));
  const [variants, setVariants] = useState<VariantDraft[]>(() => (source?.variants ?? []).map((variant) => {
    const ownRecipe = initial?.recipe.variantRecipes?.[variant.id];
    return { key: variant.id, id: copy ? undefined : variant.id, name: variant.name, price: String(Number(variant.price)),
      unit: normalizeUnitLabel(variant.unit), ownRecipe: ownRecipe && { rows: savedRows(ownRecipe.items, copy), metadata: ownRecipe.metadata } };
  }));
  const [withVariants, setWithVariants] = useState(variants.length > 0);
  const activeVariants = !isGoods || withVariants ? variants : [];
  const [costVariantKey, setCostVariantKey] = useState(initialVariantId ??
    (initial?.recipe.items.length === 0 ? (variants.find(({ ownRecipe }) => ownRecipe)?.key ?? '') : ''));
  const costVariant = activeVariants.find((variant) => variant.key === costVariantKey) ?? (isGoods ? activeVariants[0] : undefined);
  const [metadata, setMetadata] = useState<RecipeMetadata>(() => initial?.recipe.metadata ?? {});
  const savedPortions = initial?.recipe.metadata?.recipePortions ?? 1;
  const [recipePortions, setRecipePortions] = useState(validPortionCount(savedPortions) ? savedPortions : 1);
  const [inputPortions, setInputPortions] = useState(1);
  const [rows, setRows] = useState(() => savedRows(initial?.recipe.items, copy));
  const [basisOpen, setBasisOpen] = useState(false);
  const savedStockId = copy ? '' : initial?.recipe.stockIngredientId ?? '';
  const [producedStockId, setProducedStockId] = useState(savedStockId);
  const producedStock = stock?.find((item) => item.id === producedStockId && item.isPrepared);
  const canBindProducedStock = productionEnabled && !isGoods && canWarehouse && canRecipe
    && (!savedStockId || !!stock?.find((item) => item.id === savedStockId && item.isPrepared));
  const [initialModifiers] = useState<ModifierDraft>(() => {
    const { allowIngredientExclusions, excludableIngredientIds, groups } = initial?.modifiers ?? emptyModifiers;
    return { allowIngredientExclusions, excludableIngredientIds, groups: copy ? groups.map(({ id: _id, options, ...group }) => ({
      ...group, options: options.map(({ id: _option, ...option }) => option),
    })) : groups };
  });
  const [modifiers, setModifiers] = useState(initialModifiers);
  const [error, setError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [categoryFormOpen, setCategoryFormOpen] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const [batchOpen, setBatchOpen] = useState(false);
  const [variantEditor, setVariantEditor] = useState<VariantDraft>();
  const [moreOpen, setMoreOpen] = useState(false);
  const submission = useRef(false);
  const categorySaving = createCategory.isPending;
  const pending = saveEntry.isPending;
  const snapshot = JSON.stringify([form, tax, activeVariants, withVariants, scaleRecipeDraftRows(rows, inputPortions, 1), metadata, modifiers,
    recipePortions, producedStockId]);
  const [baseline] = useState(snapshot);
  // PWA MenuEntryPage: useEditorDirty(snapshot !== baseline || pending || categorySaving).
  const { markSaved, confirmClose } = useEditorDirty(snapshot !== baseline || pending || categorySaving);
  const busy = pending || photoBusy;
  const weightedLocked = !!dish && isGoods && (!!dish.stockIngredientId || !!dish.hasDirectStock);
  const smallUnit = form.weightedMeasure === 'weight' ? 'г' : 'мл';
  const largeUnit = form.weightedMeasure === 'weight' ? 'кг' : 'л';
  const weightedPriceUnits = [1, 100, 1000].map((amount) => ({ value: String(amount), label: amount === 1000 ? '1 ' + largeUnit : amount + ' ' + smallUnit }));
  const priceBasis = weightedPriceUnits.find((unit) => unit.value === String(form.weightedPriceBase))?.label;
  const hasStockBinding = !isGoods && !!producedStockId;
  const validRows = validRecipeRows(rows);
  const ownRecipe = costVariant?.ownRecipe ?? null;
  const previewRows = ownRecipe?.rows ?? rows;
  const previewMetadata = ownRecipe?.metadata ?? metadata;
  const previewPortions = ownRecipe ? 1 : inputPortions;
  const hasVariantNorms = !ownRecipe && !!costVariant && rows.some((row) => row.variantAmounts?.[costVariant.id ?? costVariant.key] != null);
  const recipeIngredientIds = new Set([...rows, ...activeVariants.flatMap((variant) => variant.ownRecipe?.rows ?? [])].map(({ ingredientId }) => ingredientId));
  const previewPrice = salePrice(costVariant?.price ?? form.price);
  const goodsBindingPending = isGoods && ((!!costVariant && !costVariant.id) || (!withVariants && !dish?.stockIngredientId));
  const previewContext = canWarehouse && form.categoryId ? {
    dishId: dish?.id, categoryId: form.categoryId,
    prepStation: form.prepStation === (dish?.prepStation ?? '') ? undefined : form.prepStation || null,
    ...dishTaxInput(tax),
  } : null;
  const validPreviewRows = ownRecipe ? validRecipeRows(previewRows) : validRows;
  const preview = useRecipePreview(previewContext && !goodsBindingPending && (dish || previewRows.length || hasStockBinding)
    && (validPreviewRows || hasStockBinding || isGoods) ? {
      ...previewContext,
      variantId: costVariant?.id,
      price: previewPrice ?? 0,
      ...(!isGoods && producedStockId !== savedStockId ? { producedStockIngredientId: producedStockId || null } : {}),
      weightedPriceBase: form.isWeighted ? form.weightedPriceBase : undefined,
      ...(!isGoods && { inputPortions: previewPortions, ...(previewPortions > 1 && !costVariant && { batchPortions: previewPortions }), ownRecipe: !!ownRecipe,
        metadata: { outputQuantity: hasVariantNorms ? undefined : previewMetadata.outputQuantity, outputUnit: previewMetadata.outputUnit } }),
      items: !isGoods && !dish?.isSet && validPreviewRows
        ? recipePreviewItems(previewRows, ownRecipe ? [] : activeVariants.flatMap(({ id }) => id ? [id] : []),
          !ownRecipe && !costVariant?.id ? costVariant?.key : undefined)
        : [],
    } : null);

  const patch = (value: Partial<typeof form>) => setForm((current) => ({ ...current, ...value }));
  const focusMain = () => scroll.current?.scrollTo({ y: 0, animated: true });
  const focusRecipe = () => scroll.current?.scrollTo({ y: recipeOffset.current, animated: true });
  function close() {
    if (busy || categorySaving) return;
    // Closing the editor is a navigation in the PWA: the shared unsaved-changes dialog guards it.
    confirmClose(onClose);
  }
  async function addCategory(fields: MenuCategoryInput) {
    if (!canEdit || categorySaving) return;
    setCategoryError('');
    try {
      const category = await createCategory.mutateAsync(fields);
      patch({ categoryId: category.id });
      setError('');
      setCategoryFormOpen(false);
    } catch (failure) { setCategoryError(apiError(failure)); }
  }
  async function save(createAnother = false, closeAfter = true): Promise<boolean> {
    if (submission.current || photoBusy || categoryFormOpen || !canEdit) return false;
    setError('');
    if (!form.name.trim() || !form.categoryId) { focusMain(); setError('Укажите название и категорию.'); return false; }
    // A copy keeps the original name; it is saved only once the name is changed, so cards are not duplicated.
    if (copy && source && form.name.trim().toLocaleLowerCase('ru') === source.name.trim().toLocaleLowerCase('ru')) {
      focusMain();
      setError(isGoods
        ? `Товар с названием «${source.name}» уже существует. Чтобы товары не дублировались, измените название.`
        : `Тех. карта с названием «${source.name}» уже существует. Чтобы тех. карты не дублировались, измените название.`);
      return false;
    }
    if (isGoods && withVariants && !activeVariants.length) { setError('Добавьте хотя бы один вариант товара или выберите одну позицию.'); return false; }
    const price = salePrice(form.price);
    if (!activeVariants.length && price === null) { setError('Укажите цену продажи с точностью до двух знаков после запятой.'); return false; }
    const pricedVariants = activeVariants.map(({ key, id, name, price: value, unit, ownRecipe: own }) => ({
      id, clientKey: key, name: name.trim(), price: salePrice(value) ?? 0, unit,
      ...(canRecipe && !isGoods && own !== undefined && { ownRecipe: own && { items: recipeDraftPayload(own.rows), metadata: own.metadata } }),
    }));
    if (pricedVariants.some((variant) => !variant.name || variant.name.length > 80 || variant.price <= 0)) {
      setError('Укажите название и цену больше нуля для каждого варианта. В цене допускаются два знака после запятой.');
      return false;
    }
    const invalidVariant = activeVariants.find(({ ownRecipe: own }) => own && (!own.rows.length || !validRecipeRows(own.rows)));
    if (canRecipe && invalidVariant) {
      setVariantEditor(invalidVariant);
      setError('Проверьте состав варианта «' + invalidVariant.name + '».');
      return false;
    }
    if (canRecipe && !isGoods && !validRows) {
      focusRecipe();
      setError('Проверьте количество и этапы обработки. Для расчёта от нетто нужен положительный выход.');
      return false;
    }
    submission.current = true;
    const { excludeFromDiscounts, ...dishFields } = form;
    try {
      const modifiersToSave = { ...modifiers, excludableIngredientIds: modifiers.excludableIngredientIds
        ?.filter((ingredientId) => recipeIngredientIds.has(ingredientId)) ?? modifiers.excludableIngredientIds };
      await saveEntry.mutateAsync({
        id: dish?.id, catalogKind, requestKey, expectedVersion: copy ? undefined : initial?.recipe.version,
        // «Не участвует в скидках» goes to a server that knows it (it sends the flag back) or when it is turned on.
        dish: { ...dishFields, ...(excludeFromDiscounts || source?.excludeFromDiscounts !== undefined ? { excludeFromDiscounts } : {}),
          ...(tax !== dishTaxValue(dish) ? dishTaxInput(tax) : {}), name: form.name.trim(), price: price ?? 0,
          prepStation: form.prepStation || null, variants: pricedVariants },
        ...(canRecipe && !isGoods ? {
          recipe: {
            items: recipeDraftPayload(rows).map((row) => ({ ...row, variantAmounts: Object.fromEntries(Object.entries(row.variantAmounts ?? {})
              .filter(([variantId]) => activeVariants.some((variant) => (variant.id ?? variant.key) === variantId))) })),
            metadata: dish?.isSet ? metadata : { ...metadata, recipePortions },
            ...(!dish?.isSet && { inputPortions }),
            ...(producedStockId !== savedStockId || (producedStock && (form.isWeighted !== dish?.isWeighted ||
              form.weightedMeasure !== dish?.weightedMeasure || form.weightedPriceBase !== dish?.weightedPriceBase))
              ? { producedStockIngredientId: producedStockId || null } : {}),
          },
          ...(JSON.stringify(modifiersToSave) !== JSON.stringify(copy ? emptyModifiers : initialModifiers) ? { modifiers: modifiersToSave } : {}),
        } : {}),
      });
      push({ message: isGoods ? 'Товар сохранён' : 'Блюдо сохранено', type: 'success', at: new Date().toISOString() });
      markSaved();
      if (closeAfter) {
        if (createAnother && !dish) onCreateAnother(form.categoryId);
        else onClose();
      }
      return true;
    } catch (failure) {
      const message = apiError(failure);
      setError(message);
      push({ message, type: 'error', at: new Date().toISOString() });
      return false;
    } finally {
      submission.current = false;
    }
  }
  function addVariant() {
    const variant = newVariant();
    setVariants((current) => [...current, isGoods ? { ...variant, unit: form.unit } : variant]);
  }
  const changeVariant = (key: string, value: Partial<VariantDraft>) =>
    setVariants((current) => current.map((variant) => variant.key === key ? { ...variant, ...value } : variant));
  function moveVariant(from: number, to: number) {
    setVariants((current) => {
      if (to < 0 || to >= current.length || to === from) return current;
      const next = [...current];
      const [variant] = next.splice(from, 1);
      next.splice(to, 0, variant);
      return next;
    });
  }
  function saveRecipeVariant(variant: VariantDraft) {
    setVariants((current) => current.some(({ key }) => key === variant.key)
      ? current.map((value) => value.key === variant.key ? variant : value) : [...current, variant]);
    if (variant.ownRecipe) setCostVariantKey(variant.key);
    setVariantEditor(undefined);
  }
  async function printRecipe() {
    if (!preview.data?.items.length || preview.pending) return;
    const details = preview.data;
    const caption = [costVariant?.name, details.output
      ? 'Выход порции — ' + recipeQuantity(details.output.amount, unitLabel(details.output.unit)) : 'Выход порции не рассчитан']
      .filter(Boolean).join(' · ');
    try {
      await printTableReport(form.name.trim() || 'Техкарта', caption, ['Ингредиент / полуфабрикат', 'Брутто', 'Нетто', 'Склад'],
        details.items.map((item) => [item.name, recipeQuantity(item.amount, unitLabel(item.amountUnit)),
          item.netWeightGrams != null ? recipeQuantity(item.netWeightGrams, 'г')
            : item.netAmount == null ? 'Не рассчитано' : recipeQuantity(item.netAmount, unitLabel(item.amountUnit)),
          item.warehouseName ?? 'По цеху']), { title: 'Технология приготовления', text: previewMetadata.instructions ?? '' });
      setError('');
    } catch (failure) { setError(apiError(failure)); }
  }
  function changeInputPortions(portions: number) {
    setRows((current) => scaleRecipeDraftRows(current, inputPortions, portions));
    setInputPortions(portions);
  }

  const priceLabel = priceBasis && form.isWeighted ? 'Цена за ' + priceBasis : 'Цена продажи';
  const priceInput = <PriceInput label={priceLabel} value={form.price} disabled={!canEdit || busy} onChange={(price) => patch({ price })} />;
  const showPriceMetrics = (!isGoods && activeVariants.length > 0) || (canWarehouse && (canCosts || !!preview.data?.stockItem));
  const priceMetrics = showPriceMetrics ? <View style={styles.stack}>
    {activeVariants.length > 0 ? <View style={styles.costVariant}><Select title={canCosts ? 'Вариант для расчёта себестоимости' : 'Вариант техкарты'}
      value={costVariant?.key ?? ''} onChange={setCostVariantKey}
      options={[...(!isGoods ? [{ value: '', label: 'Базовая норма' }] : []),
        ...activeVariants.map(({ key, name }, index) => ({ value: key, label: name || `Вариант ${index + 1}`, translate: !name }))]} /></View> : null}
    {goodsBindingPending ? <Text style={styles.secondary} translate>Складская привязка появится после сохранения.</Text>
      : <RecipeCostSummary preview={preview} showCosts={canWarehouse && canCosts} showPriceMetrics={previewPrice != null && (!activeVariants.length || !!costVariant)}
        showMissing={isGoods || hasStockBinding || !!dish?.isSet || !canRecipe} showError={isGoods || hasStockBinding || !!dish?.isSet || !canRecipe} />}
  </View> : null;
  const outputDetails = <RecipeOutput preview={preview.data} pending={preview.pending} metadata={previewMetadata} manualApplies={!hasVariantNorms}
    editable={canEdit && !busy && !costVariant} onChange={(outputQuantity, outputUnit) => setMetadata((current) => ({ ...current, outputQuantity, outputUnit }))} />;
  const categoryOptions = [mainScreen, ...menuCategoryOptions(categories).map((option) => ({ ...option, translate: false })),
    ...(canEdit ? [{ value: addCategoryValue, label: 'Добавить новую категорию…' }] : [])];
  const variantCards = <View style={styles.stack}>
    {activeVariants.map((variant, index) => <VariantCard key={variant.key} value={variant} index={index} count={activeVariants.length}
      disabled={!canEdit || busy} unitLocked={isGoods && !!variant.id} onChange={(value) => changeVariant(variant.key, value)}
      onMove={(direction) => moveVariant(index, index + direction)}
      onRemove={() => setVariants((current) => current.filter((item) => item.key !== variant.key))} />)}
    <FastPressable accessibilityRole="button" onPress={addVariant} style={styles.ghost}><Text style={styles.link} translate>+ Добавить вариант</Text></FastPressable>
  </View>;

  return <WarehouseWorkspace title={title} onClose={close} footer={<View style={styles.footer}>
    <View style={styles.wrap}>
      {canEdit ? <Button title="Сохранить" size="md" fontWeight="600" loading={pending} disabled={busy || categoryFormOpen} onPress={() => void save()} style={styles.saveButton} /> : null}
      {canEdit && !dish ? <Button title="Сохранить и создать ещё" variant="secondary" size="md" disabled={busy || categoryFormOpen} onPress={() => void save(true)} /> : null}
      <FastPressable accessibilityRole="button" disabled={busy || categorySaving} onPress={close} style={styles.ghost}>
        <Text style={styles.text} translate>{canEdit ? 'Отмена' : 'Закрыть'}</Text></FastPressable>
    </View>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </View>}>
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}><AnchoredSelectScope>
      {!isGoods && canRecipe ? <View style={styles.headerActions}>
        <ToolIconButton icon="adminPrinter" label="Распечатать" disabled={busy || preview.pending || !preview.data?.items.length} onPress={() => void printRecipe()} />
      </View> : null}
      <View pointerEvents={!canEdit || busy ? 'none' : 'auto'} style={styles.section} accessibilityLabel={t('Основные параметры')}>
        {/* Название и категория, цех и налог — две колонки одной ширины, как в PWA. */}
        <View style={wide ? styles.pairWide : styles.pair}>
        <Labeled label="Название" style={wide ? styles.flex : undefined}>
          <TextInput style={styles.input} value={form.name} maxLength={120} onChangeText={(name) => patch({ name })} accessibilityLabel={t('Название')}
            placeholder={t(isGoods ? 'Например, лимонад 0,5 л' : 'Например, капучино')} placeholderTextColor={colors.textLight} />
        </Labeled>
        <Labeled label="Категория" style={wide ? styles.flex : undefined}>
          <AnchoredSelectScope><Select searchable title="Категория" placeholder="Выберите категорию" disabled={!canEdit || busy || categorySaving}
            value={categoryFormOpen ? addCategoryValue : form.categoryId.startsWith('menu-root:') ? mainScreen.value : form.categoryId}
            onChange={(value) => {
              if (value === addCategoryValue) setCategoryFormOpen(true);
              else { patch({ categoryId: value }); if (categoryFormOpen) { setCategoryFormOpen(false); setCategoryError(''); } }
            }} options={categoryOptions} /></AnchoredSelectScope>
          {categoryFormOpen ? <NewMenuCategoryFields disabled={busy || categorySaving} saving={categorySaving} error={categoryError}
            onSave={(fields) => void addCategory(fields)} onCancel={() => { setCategoryFormOpen(false); setCategoryError(''); }} /> : null}
        </Labeled>
        </View>
        <View style={wide ? styles.pairWide : styles.pair}>
        <Labeled label="Цех приготовления" style={wide ? styles.flex : undefined}>
          <AnchoredSelectScope><Select title="Цех приготовления" value={form.prepStation} disabled={!canEdit || busy}
            onChange={(prepStation) => patch({ prepStation })}
            options={[{ value: '', label: 'По категории' }, ...prepStationOptions(stations, form.prepStation)]} /></AnchoredSelectScope>
        </Labeled>
        <Labeled label="Налог" style={wide ? styles.flex : undefined}>
          <MenuTaxSelect value={tax} onChange={setTax} inherit disabled={!canEdit || busy}
            categoryTaxId={categories.find((category) => category.id === form.categoryId)?.taxId} />
        </Labeled>
        </View>
        <FormRow wide={wide} label="Обложка">
          <MenuEntryPhoto name={form.name} imageUrl={form.imageUrl} loading={photoBusy} onBusy={setPhotoBusy} onImage={(imageUrl) => patch({ imageUrl })}>
            <View style={styles.toggles}>
              {isGoods || dish || copy ? <ToggleRow label="Доступно для заказа" checked={form.isAvailable} onChange={(isAvailable) => patch({ isAvailable })} /> : null}
              <ToggleRow label={isGoods ? 'Весовой товар' : 'Весовое блюдо'} checked={form.isWeighted} onChange={(isWeighted) => patch({ isWeighted })}
                disabled={activeVariants.length > 0 || (isGoods && withVariants) || weightedLocked} />
              <ToggleRow label="Не участвует в скидках" checked={form.excludeFromDiscounts}
                onChange={(excludeFromDiscounts) => patch({ excludeFromDiscounts })} />
            </View>
          </MenuEntryPhoto>
          {form.isWeighted ? <View style={styles.weighted}>
            <Labeled label="Мера весовой позиции" style={styles.flex}>
              <Select title="Мера весовой позиции" value={form.weightedMeasure} disabled={!canEdit || busy || (!!dish && isGoods)}
                onChange={(value) => patch({ weightedMeasure: value })} options={[{ value: 'weight' as const, label: 'г / кг' }, { value: 'volume' as const, label: 'мл / л' }]} />
            </Labeled>
            <Labeled label="Цена указана за" style={styles.flex}>
              <Select title="Количество в цене" value={String(form.weightedPriceBase)} disabled={!canEdit || busy}
                onChange={(value) => patch({ weightedPriceBase: Number(value) })} options={weightedPriceUnits} />
            </Labeled>
          </View> : null}
        </FormRow>
      </View>

      <View pointerEvents={busy || (isGoods && !canEdit) ? 'none' : 'auto'} style={[styles.section, isGoods && styles.bordered]}
        accessibilityLabel={t(isGoods ? 'Цена и варианты' : 'Цена и себестоимость')}>
        {isGoods ? <FormRow wide={wide} label="Цена товара">
          <View style={styles.modeBox} accessibilityLabel={t('Формат товара')}>
            <View style={!withVariants ? styles.modeActive : undefined}>
              <View style={styles.modePad}><RadioRow checked={!withVariants} label="Без вариантов" description="Одна цена и общий остаток" onPress={() => {
                if (!dish?.stockIngredientId && dish?.variants?.length === 1 && dish.variants[0].stockIngredientId) patch({ unit: normalizeUnitLabel(dish.variants[0].unit) });
                setWithVariants(false);
              }} /></View>
              {!withVariants ? <View style={styles.modeBody}>
                <View style={styles.grid2}>
                  <Labeled label={priceLabel} style={styles.flex}>{priceInput}</Labeled>
                  {!form.isWeighted ? <Labeled label="Единица учёта" style={styles.flex}>
                    <Select title="Единица учёта" value={form.unit} disabled={!canEdit || busy || !!dish?.stockIngredientId}
                      onChange={(unit) => patch({ unit })} options={unitLabelOptions(form.unit)} />
                  </Labeled> : null}
                </View>
                {priceMetrics}
              </View> : null}
            </View>
            <View style={[styles.modeDivider, withVariants ? styles.modeActive : undefined]}>
              <View style={styles.modePad}><RadioRow checked={withVariants} label="С вариантами" description="Отдельные цены и остатки" disabled={form.isWeighted}
                onPress={() => { setWithVariants(true); if (!variants.length) addVariant(); }} /></View>
              {withVariants ? <View style={styles.modeBody}>{variantCards}{priceMetrics}</View> : null}
            </View>
          </View>
        </FormRow> : <FormRow wide={wide} label={priceLabel}>
          <View style={styles.priceRow}>
            {!activeVariants.length ? <View style={styles.priceBox}>{priceInput}</View>
              : <Text style={[styles.secondary, styles.priceNote]} translate>У каждого варианта своя цена</Text>}
            {priceMetrics}
          </View>
        </FormRow>}
      </View>

      {!isGoods && canRecipe ? <View onLayout={(event) => {
        recipeOffset.current = event.nativeEvent.layout.y;
        if (scrollToInitialRecipe.current) {
          scrollToInitialRecipe.current = false;
          requestAnimationFrame(() => scroll.current?.scrollTo({ y: recipeOffset.current, animated: false }));
        }
      }}
        pointerEvents={busy ? 'none' : 'auto'} style={styles.section} accessibilityLabel={t('Состав техкарты')}>
        {initial?.recipe.components?.length ? <View style={styles.setBox}>
          <Text style={styles.subheading} translate>Состав сета</Text>
          {initial.recipe.components.map((component) => <Text key={`${component.dishId}:${component.variantId ?? ''}`} style={styles.setLine}>
            {component.dishName} × {component.quantity}</Text>)}
        </View> : null}
        {!hasStockBinding && !dish?.isSet ? <RecipeDraftFields rows={previewRows} onChange={(next) => { if (!ownRecipe) setRows(next); }}
          heading={ownRecipe ? 'Состав · ' + costVariant?.name : undefined} showCosts={canCosts} disabled={!canEdit || busy || !!ownRecipe}
          allowCreate={canEditSection('warehouse') && canAction('warehouseReceive')}
          variants={activeVariants.filter((variant) => !variant.ownRecipe).map((variant) => ({ id: variant.id ?? variant.key, name: variant.name }))}
          preview={preview} previewVariant={ownRecipe ? undefined : costVariant?.key} inputPortions={previewPortions}
          outputDetails={previewRows.length ? outputDetails : undefined} batchAction={<>
            {ownRecipe && canEdit && costVariant ? <FastPressable accessibilityRole="button" style={styles.ghost} onPress={() => setVariantEditor(costVariant)}>
              <Text style={styles.link} translate>Изменить состав варианта</Text></FastPressable> : null}
            {previewRows.length ? <FastPressable accessibilityRole="button" style={styles.ghost} disabled={busy || !preview.data?.items.length || preview.pending}
              onPress={() => setBatchOpen(true)}><Text style={[styles.link, (busy || !preview.data?.items.length || preview.pending) && styles.disabledText]} translate>Рассчитать партию</Text></FastPressable> : null}
            {!ownRecipe && inputPortions > 1 ? <FastPressable accessibilityRole="button" style={styles.ghost} onPress={() => changeInputPortions(1)}>
              <Text style={styles.link} translate>Показать на одну порцию</Text></FastPressable> : null}
          </>} /> : null}
        {canBindProducedStock && hasStockBinding ? <View pointerEvents={canEdit ? 'auto' : 'none'}>
          <ProducedStockField items={stock ?? []} value={producedStockId} onChange={setProducedStockId} savedStockId={savedStockId} />
        </View> : null}
      </View> : null}

      {!isGoods && !form.isWeighted && !dish?.isSet ? <View pointerEvents={!canEdit || busy ? 'none' : 'auto'} style={[styles.section, styles.bordered]}
        accessibilityLabel={t('Варианты порций')}>
        <View style={styles.wrap}>
          <Text style={styles.subheading} translate>Варианты порций</Text>
          <FastPressable accessibilityRole="button" style={styles.ghost} onPress={() => setVariantEditor(newVariant())}>
            <Text style={styles.link} translate>+ Добавить вариант</Text></FastPressable>
        </View>
        {activeVariants.length > 0 ? <View>
          {activeVariants.map((variant, index) => <View key={variant.key} style={styles.variantRow}>
            <Text style={[styles.variantName, styles.flex]}>{variant.name || `Вариант ${index + 1}`}</Text>
            <Text style={styles.muted} translate>{variant.ownRecipe ? 'Своя техкарта' : 'Общий состав'}</Text>
            <Text style={styles.text}>{salePrice(variant.price) == null ? t('Цена не указана') : money(variant.price)}</Text>
            <View style={styles.wrap}>
              <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Поднять')} ${variant.name}`} disabled={index === 0}
                onPress={() => moveVariant(index, index - 1)} style={styles.arrow}><Text style={[styles.text, index === 0 && styles.disabledText]}>↑</Text></FastPressable>
              <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Опустить')} ${variant.name}`} disabled={index === activeVariants.length - 1}
                onPress={() => moveVariant(index, index + 1)} style={styles.arrow}><Text style={[styles.text, index === activeVariants.length - 1 && styles.disabledText]}>↓</Text></FastPressable>
              <FastPressable accessibilityRole="button" onPress={() => setVariantEditor({ ...variant })} style={styles.arrow}><Text style={styles.link} translate>Изменить</Text></FastPressable>
              <FastPressable accessibilityRole="button" onPress={() => setVariants((current) => current.filter(({ key }) => key !== variant.key))} style={styles.arrow}>
                <Text style={styles.danger} translate>Удалить</Text></FastPressable>
            </View>
          </View>)}
        </View> : null}
      </View> : null}

      {!isGoods && canRecipe ? <View style={[styles.section, styles.bordered]}>
        <ModifierDraftFields value={modifiers} onChange={setModifiers} recipeIngredientIds={[...recipeIngredientIds]} disabled={!canEdit || busy} />
      </View> : null}

      <View pointerEvents={!canEdit || busy ? 'none' : 'auto'} style={[styles.section, styles.bordered]}>
        <FastPressable accessibilityRole="button" accessibilityState={{ expanded: moreOpen }} onPress={() => setMoreOpen(!moreOpen)} style={styles.more}>
          <Text style={styles.moreText} translate>Дополнительно</Text>
        </FastPressable>
        {moreOpen ? <View style={styles.stack}>
          <FormRow wide={wide} label="Описание">
            <TextInput style={[styles.input, styles.textarea]} multiline value={form.description} maxLength={300}
              onChangeText={(description) => patch({ description })} accessibilityLabel={t('Описание')} />
          </FormRow>
          <FormRow wide={wide} label="Название для озвучки">
            <TextInput style={styles.input} value={form.voiceName} maxLength={120} placeholder={t('Как произносить вслух')} placeholderTextColor={colors.textLight}
              onChangeText={(voiceName) => patch({ voiceName })} accessibilityLabel={t('Название для озвучки')} />
          </FormRow>
          {!isGoods && canRecipe && !dish?.isSet ? <>
            <FormRow wide={wide} label="Технология приготовления">
              <TextInput style={[styles.input, styles.textareaTall]} multiline value={metadata.instructions ?? ''} maxLength={12_000}
                accessibilityLabel={t('Технология приготовления')} onChangeText={(instructions) => setMetadata((current) => ({ ...current, instructions }))} />
            </FormRow>
            {!hasStockBinding && !ownRecipe && rows.length === 0 ? outputDetails : null}
            {!hasStockBinding ? <FormRow wide={wide} label="Нормы рецепта">
              <Button title="Ввести нормы на партию" variant="secondary" size="md" onPress={() => setBasisOpen(true)} style={styles.selfStart} />
            </FormRow> : null}
          </> : null}
          {canBindProducedStock && !hasStockBinding && !activeVariants.some((variant) => variant.ownRecipe)
            ? <ProducedStockField items={stock ?? []} value={producedStockId} onChange={setProducedStockId} savedStockId={savedStockId} /> : null}
        </View> : null}
      </View>
    </AnchoredSelectScope></ScrollView>
    {batchOpen ? <BatchDialog preview={preview.data} pending={preview.pending} input={preview.input} showCosts={canCosts} onClose={() => setBatchOpen(false)} /> : null}
    {basisOpen ? <RecipeBasisDialog initial={recipePortions} onClose={() => setBasisOpen(false)} onApply={(portions) => {
      changeInputPortions(portions);
      setRecipePortions(portions);
      setBasisOpen(false);
      focusRecipe();
    }} /> : null}
    {variantEditor ? <RecipeVariantDialog initial={variantEditor} editing={variants.some(({ key }) => key === variantEditor.key)}
      allowOwnRecipe={canRecipe && !hasStockBinding && !source?.variants.find(({ id }) => id === variantEditor.id)?.stockIngredientId}
      allowCreateIngredient={canEditSection('warehouse') && canAction('warehouseReceive')} showCosts={canCosts} previewContext={previewContext}
      copyBaseRecipe={rows.length ? () => ({ rows: scaleRecipeDraftRows(rows, inputPortions, 1).map((row) => ({ ...row, variantAmounts: undefined })),
        metadata: { ...metadata, recipePortions: undefined } }) : undefined}
      onSave={saveRecipeVariant} onClose={() => setVariantEditor(undefined)} /> : null}
  </WarehouseWorkspace>;
}

function RecipeBasisDialog({ initial, onApply, onClose }: { initial: number; onApply: (portions: number) => void; onClose: () => void }) {
  const [value, setValue] = useState(String(initial));
  const portions = Number(value);
  const valid = validPortionCount(portions);
  return <MenuDialog title="Нормы на партию" onClose={onClose} footer={<DialogButtons>
    <Button title="Отмена" variant="secondary" size="md" onPress={onClose} style={styles.flex} />
    <Button title="Применить" size="md" disabled={!valid} onPress={() => { if (valid) onApply(portions); }} style={styles.flex} />
  </DialogButtons>}>
    <Text style={styles.secondary} translate>Укажите, на сколько порций вы отмерили ингредиенты. EDU POS пересчитает введённые количества на одну порцию.</Text>
    <Labeled label="Количество порций">
      <TextInput style={[styles.input, styles.narrow, !valid && styles.invalid]} keyboardType="number-pad" autoFocus value={value} onChangeText={setValue} />
    </Labeled>
    {!valid ? <Text style={styles.error} translate>Введите целое число от 1 до 10 000.</Text> : null}
  </MenuDialog>;
}

function RecipeVariantDialog({ initial, editing, allowOwnRecipe, allowCreateIngredient, showCosts, previewContext, copyBaseRecipe, onSave, onClose }: {
  initial: VariantDraft; editing: boolean; allowOwnRecipe: boolean; allowCreateIngredient: boolean; showCosts: boolean;
  previewContext: Pick<RecipePreviewInput, 'dishId' | 'categoryId' | 'prepStation' | 'taxId' | 'taxExempt'> | null;
  copyBaseRecipe?: () => VariantRecipeDraft; onSave: (variant: VariantDraft) => void; onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [useOwnRecipe, setUseOwnRecipe] = useState(!!initial.ownRecipe);
  const [recipe, setRecipe] = useState<VariantRecipeDraft>(initial.ownRecipe ?? { rows: [], metadata: {} });
  const separate = allowOwnRecipe && useOwnRecipe;
  const price = salePrice(value.price) ?? 0;
  const validRecipe = recipe.rows.length > 0 && validRecipeRows(recipe.rows);
  const canSave = !!value.name.trim() && price > 0 && (!separate || validRecipe);
  const preview = useRecipePreview(separate && validRecipe && previewContext ? {
    ...previewContext, variantId: initial.id, price, ownRecipe: true,
    metadata: { outputQuantity: recipe.metadata.outputQuantity, outputUnit: recipe.metadata.outputUnit }, items: recipeDraftPayload(recipe.rows),
  } : null);
  const save = () => onSave({ ...value, ...(allowOwnRecipe && { ownRecipe: separate ? recipe : initial.ownRecipe === undefined ? undefined : null }) });
  return <MenuDialog title={editing ? 'Вариант порции' : 'Добавление варианта порции'} tall onClose={onClose} footer={<DialogButtons>
    <Button title="Отмена" variant="secondary" size="md" onPress={onClose} style={styles.flex} />
    <Button title="Применить" size="md" disabled={!canSave} onPress={save} style={styles.flex} />
  </DialogButtons>}>
    <Labeled label="Название варианта">
      <TextInput style={styles.input} autoFocus maxLength={80} value={value.name} onChangeText={(name) => setValue({ ...value, name })} />
    </Labeled>
    <View style={styles.grid2}>
      <Labeled label="Цена продажи" style={styles.flex}><PriceInput label="Цена варианта" value={value.price} onChange={(next) => setValue({ ...value, price: next })} /></Labeled>
      <Labeled label="Единица учёта" style={styles.flex}><Select title="Единица учёта варианта" value={value.unit}
        onChange={(unit) => setValue({ ...value, unit })} options={unitLabelOptions(value.unit)} /></Labeled>
    </View>
    {allowOwnRecipe ? <View style={styles.modeBox} accessibilityLabel="Техкарта варианта">
      <View style={styles.modePad}><RadioRow checked={!useOwnRecipe} label="Общая техкарта" description="Использует состав блюда." onPress={() => setUseOwnRecipe(false)} /></View>
      <View style={[styles.modePad, styles.modeDivider]}><RadioRow checked={useOwnRecipe} label="Своя техкарта" description="У этой порции свои продукты, нормы и выход."
        onPress={() => setUseOwnRecipe(true)} /></View>
    </View> : null}
    {separate ? <>
      {showCosts && validRecipe ? <RecipeCostSummary preview={preview} showCosts showMissing={false} showError={false} /> : null}
      {!recipe.rows.length && copyBaseRecipe ? <Button title="Скопировать общий состав" variant="secondary" size="md" onPress={() => setRecipe(copyBaseRecipe())} /> : null}
      <RecipeDraftFields rows={recipe.rows} onChange={(rows) => setRecipe((current) => ({ ...current, rows }))} preview={preview} showCosts={showCosts}
        allowCreate={allowCreateIngredient} outputDetails={recipe.rows.length ? <RecipeOutput preview={preview.data} pending={preview.pending}
          metadata={recipe.metadata} manualApplies editable onChange={(outputQuantity, outputUnit) =>
            setRecipe((current) => ({ ...current, metadata: { ...current.metadata, outputQuantity, outputUnit } }))} /> : undefined} />
      <Labeled label="Технология приготовления варианта">
        <TextInput style={[styles.input, styles.textarea]} multiline maxLength={12000} value={recipe.metadata.instructions ?? ''}
          onChangeText={(instructions) => setRecipe((current) => ({ ...current, metadata: { ...current.metadata, instructions } }))} />
      </Labeled>
    </> : null}
  </MenuDialog>;
}

function RecipeOutput({ preview, pending, metadata, manualApplies, editable, onChange }: {
  preview?: RecipePreview; pending: boolean; metadata: RecipeMetadata; manualApplies: boolean; editable: boolean;
  onChange: (amount?: number, unit?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [unit, setUnit] = useState('г');
  const manual = manualApplies && metadata.outputQuantity != null && !!metadata.outputUnit;
  const calculated = preview?.compositionOutput ?? (!manual ? preview?.output : null);
  const output = manual ? { amount: metadata.outputQuantity!, unit: normalizeUnitLabel(metadata.outputUnit ?? calculated?.unit ?? 'г') } : preview?.output;
  const amount = Number(input.trim().replace(',', '.'));
  const valid = Number.isFinite(amount) && amount >= 0.001;
  return <View style={styles.output}>
    <Text style={styles.text}>Выход порции <Text style={styles.strong}>{output ? recipeQuantity(output.amount, normalizeUnitLabel(output.unit))
      : preview?.approximateOutput ? '≈ ' + recipeQuantity(preview.approximateOutput.amount, normalizeUnitLabel(preview.approximateOutput.unit))
      : pending ? 'Расчёт…' : 'Не рассчитан'}</Text></Text>
    {!output && preview?.approximateOutput ? <Text style={styles.muted} translate>1 мл считается как 1 г — уточните выход для точности</Text> : null}
    {manual ? <Text style={styles.muted}>Указан вручную{calculated ? ` · По составу ${recipeQuantity(calculated.amount, unitLabel(calculated.unit))}` : ''}</Text> : null}
    {editable ? <FastPressable accessibilityRole="button" onPress={() => {
      setInput(output ? String(output.amount) : '');
      setUnit(normalizeUnitLabel(output?.unit ?? calculated?.unit ?? 'г'));
      setOpen(true);
    }}><Text style={styles.link} translate>Уточнить выход</Text></FastPressable> : null}
    {open ? <MenuDialog title="Выход порции" onClose={() => setOpen(false)} footer={<DialogButtons>
      {manual ? <Button title="Считать по составу" variant="secondary" size="md" onPress={() => { onChange(); setOpen(false); }} style={styles.flex} /> : null}
      <Button title="Применить" size="md" disabled={!valid} onPress={() => { onChange(amount, unit); setOpen(false); }} style={styles.flex} />
    </DialogButtons>}>
      <Text style={styles.text} translate>Фактический выход одной порции</Text>
      <View style={styles.inline}>
        <TextInput style={[styles.input, styles.flex]} autoFocus keyboardType="decimal-pad" value={input} onChangeText={setInput} />
        <View style={styles.unitSelect}><Select title="Ед. измерения выхода" value={unit} onChange={setUnit} options={unitLabelOptions(unit)} /></View>
      </View>
      {calculated ? <Text style={styles.muted}>По составу {recipeQuantity(calculated.amount, unitLabel(calculated.unit))}</Text> : null}
    </MenuDialog> : null}
  </View>;
}

function ProducedStockField({ items, value, onChange, savedStockId }: {
  items: Ingredient[]; value: string; onChange: (id: string) => void; savedStockId: string;
}) {
  const { canAction } = usePermissions();
  const navigation = useNavigation<{ navigate: (screen: 'Admin', params: object) => void }>();
  const options = items.filter((item) => item.isPrepared && item.preparationMode === 'stocked' && (item.recipeOutputQuantity != null || item.id === savedStockId));
  // PWA ProducedStockField: ?section=warehouse&view=production&editor=preparation&action=recipe|produce&id=…
  const openProduction = (action: 'recipe' | 'produce') => confirmEditorNavigation(() => navigation.navigate('Admin',
    { section: 'warehouse', view: 'production', editor: 'preparation', action, id: value }));
  return <View style={styles.stockBox}>
    <Labeled label="Складской учёт блюда">
      <AnchoredSelectScope><Select title="Складской учёт блюда" value={value} onChange={onChange} searchable
        options={[{ value: '', label: 'Списывать ингредиенты по техкарте' }, ...options.map((item) => ({ value: item.id, label: item.name, translate: false }))]} /></AnchoredSelectScope>
    </Labeled>
    {value ? <Text style={styles.secondary} translate>При продаже списывается готовая продукция со склада.</Text> : null}
    {value && value === savedStockId ? <View style={styles.stockLinks}>
      <FastPressable accessibilityRole="link" onPress={() => openProduction('recipe')}>
        <Text style={styles.stockLink} translate>Рецептура выпуска</Text>
      </FastPressable>
      {canAction('warehouseProduce') ? <FastPressable accessibilityRole="link" onPress={() => openProduction('produce')}>
        <Text style={styles.stockLink} translate>Провести производство</Text>
      </FastPressable> : null}
    </View> : null}
  </View>;
}

function NewMenuCategoryFields({ disabled, saving, error, onSave, onCancel }: {
  disabled: boolean; saving: boolean; error: string; onSave: (fields: MenuCategoryInput) => void; onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const draft = useMenuCategoryDraft();
  const trimmed = name.trim();
  const submit = () => { if (!disabled && trimmed) onSave({ name: trimmed, ...draft.input() }); };
  return <View style={styles.newCategory} accessibilityLabel="Новая категория">
    <Labeled label="Название новой категории">
      <TextInput style={styles.input} autoFocus value={name} maxLength={60} editable={!disabled} onChangeText={setName} onSubmitEditing={submit} />
    </Labeled>
    <MenuCategoryFields draft={draft} disabled={disabled} />
    <View style={[styles.wrap, styles.newCategoryActions]}>
      <Button title={saving ? 'Добавление…' : 'Добавить'} size="md" disabled={!trimmed || disabled} onPress={submit} />
      <FastPressable accessibilityRole="button" onPress={onCancel} style={styles.ghost}><Text style={styles.text} translate>Отмена</Text></FastPressable>
    </View>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </View>;
}

function FormRow({ label, children, wide }: { label: string; children: React.ReactNode; wide: boolean }) {
  return <View style={[styles.formRow, wide && styles.formRowWide]}>
    <Text style={[styles.label, wide && styles.labelWide]} translate>{label}</Text>
    <View style={styles.flex}>{children}</View>
  </View>;
}

function Labeled({ label, children, style }: { label: string; children: React.ReactNode; style?: object }) {
  return <View style={[styles.field, style]}><Text style={styles.label} translate>{label}</Text>{children}</View>;
}

function ToggleRow({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <View style={styles.toggleRow}>
    <Text style={[styles.text, styles.flex]} translate>{label}</Text>
    <Toggle accessibilityLabel={label} checked={checked} onChange={onChange} disabled={disabled} />
  </View>;
}

function PriceInput({ label, value, onChange, disabled }: { label: string; value: string; onChange: (price: string) => void; disabled?: boolean }) {
  return <View style={styles.priceInput}>
    <TextInput accessibilityLabel={label} keyboardType="decimal-pad" style={[styles.input, styles.pricePad]} value={value} editable={!disabled} onChangeText={onChange} />
    <View pointerEvents="none" style={styles.currency}><Text style={styles.currencyText}>с</Text></View>
  </View>;
}

function VariantCard({ value, index, count, disabled, unitLocked, onChange, onMove, onRemove }: {
  value: VariantDraft; index: number; count: number; disabled: boolean; unitLocked: boolean;
  onChange: (value: Partial<VariantDraft>) => void; onMove: (direction: -1 | 1) => void; onRemove: () => void;
}) {
  const t = useT();
  const caption = value.name || t('Вариант') + ' ' + (index + 1);
  return <View style={styles.variantCard}>
    <View style={styles.variantHead}>
      <Text style={[styles.subheadingSm, styles.flex]}>{caption}</Text>
      <FastPressable accessibilityRole="button" accessibilityLabel={t('Поднять') + ' ' + caption} disabled={index === 0} onPress={() => onMove(-1)} style={styles.arrow}>
        <Text style={[styles.text, index === 0 && styles.disabledText]}>↑</Text></FastPressable>
      <FastPressable accessibilityRole="button" accessibilityLabel={t('Опустить') + ' ' + caption} disabled={index === count - 1} onPress={() => onMove(1)} style={styles.arrow}>
        <Text style={[styles.text, index === count - 1 && styles.disabledText]}>↓</Text></FastPressable>
      <FastPressable accessibilityRole="button" accessibilityLabel={t('Удалить') + ' ' + caption} onPress={onRemove} style={styles.arrow}>
        <Text style={styles.danger} translate>Удалить</Text></FastPressable>
    </View>
    <Labeled label="Название варианта">
      <TextInput style={styles.input} accessibilityLabel={t('Название варианта')} placeholder={t('Например, 250 мл')} placeholderTextColor={colors.textLight}
        value={value.name} maxLength={80} onChangeText={(name) => onChange({ name })} />
    </Labeled>
    <View style={styles.grid2}>
      <Labeled label="Цена продажи" style={styles.flex}><PriceInput label={t('Цена') + ' ' + caption} value={value.price} onChange={(price) => onChange({ price })} /></Labeled>
      <Labeled label="Единица учёта" style={styles.flex}><Select title={t('Единица учёта') + ' ' + caption} value={value.unit}
        disabled={disabled || unitLocked} onChange={(unit) => onChange({ unit })} options={unitLabelOptions(value.unit)} /></Labeled>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  selfStart: { alignSelf: 'flex-start' },
  page: { padding: spacing.lg, gap: spacing.xl, paddingBottom: 64 },
  headerActions: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: -spacing.md },
  section: { gap: spacing.md },
  bordered: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.lg },
  stack: { gap: spacing.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  inline: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grid2: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  formRow: { gap: 6 },
  formRowWide: { flexDirection: 'row', gap: 20 },
  pair: { gap: spacing.md },
  pairWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  label: { fontSize: 14, fontWeight: '500', color: colors.textSecondary },
  labelWide: { width: 160, paddingTop: 12 },
  field: { gap: 6, minWidth: 140 },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md,
    fontSize: fontSize.base, color: colors.textPrimary, backgroundColor: colors.white },
  invalid: { borderColor: colors.danger },
  narrow: { width: 128 },
  textarea: { minHeight: 80, paddingTop: 10, textAlignVertical: 'top' },
  textareaTall: { minHeight: 96, paddingTop: 10, textAlignVertical: 'top' },
  priceInput: { justifyContent: 'center' },
  pricePad: { paddingRight: 32 },
  currency: { position: 'absolute', right: 12 },
  currencyText: { fontSize: 14, color: colors.textMuted },
  priceRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 24, rowGap: 12 },
  priceBox: { width: 160 },
  priceNote: { paddingVertical: 10 },
  costVariant: { maxWidth: 384 },
  toggles: { minWidth: 200, flexGrow: 1, gap: spacing.sm },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  weighted: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.sm, borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: spacing.md },
  modeBox: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  modeActive: { backgroundColor: 'rgba(248, 250, 252, 0.5)' },
  modeDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  modePad: { paddingHorizontal: spacing.lg, paddingVertical: 4 },
  modeBody: { gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  variantCard: { gap: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: 'rgba(248, 250, 252, 0.5)', padding: spacing.md },
  variantHead: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  variantRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg, rowGap: 4, paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  variantName: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  arrow: { minHeight: 32, paddingHorizontal: 8, justifyContent: 'center' },
  subheading: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  subheadingSm: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  setBox: { gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.lg },
  setLine: { fontSize: 14, color: colors.textPrimary, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  stockBox: { gap: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.lg },
  stockLinks: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stockLink: { fontSize: fontSize.sm, color: colors.primary },
  newCategory: { marginTop: spacing.md, gap: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm,
    backgroundColor: colors.background, padding: spacing.lg },
  newCategoryActions: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  output: { gap: 4 },
  unitSelect: { width: 96 },
  more: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  moreText: { fontSize: 14, fontWeight: '600', color: colors.primary },
  ghost: { minHeight: 40, paddingHorizontal: 8, justifyContent: 'center' },
  footer: { gap: spacing.sm },
  saveButton: { minWidth: 128 },
  text: { fontSize: 14, color: colors.textPrimary },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  muted: { fontSize: 12, color: colors.textMuted },
  link: { fontSize: 14, color: colors.primary },
  danger: { fontSize: 14, color: colors.danger },
  error: { fontSize: 14, color: colors.danger },
  disabledText: { opacity: 0.4 },
});
