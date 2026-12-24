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
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Switch } from '@/components/Switch';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, radius, spacing } from '@/theme';
import { money } from '@/utils/format';
import { prepStationOptions, usePrepStations } from '@/services/api/prepStations';
import { useMenuTaxOptions } from '@/services/api/taxes';
import { useAdminCategories, useCategoryMutations, type AdminDish, type MenuCategoryInput } from '@/services/api/admin';
import { useIngredients, useWarehousePolicy, type Ingredient } from '@/services/api/warehouse';
import { normalizeUnitLabel, unitLabel, unitLabelOptions } from '@/services/api/warehouseUnits';
import { useMenuEntry, useSaveMenuEntry, type MenuEntry } from '@/services/api/menuEntries';
import { useRecipePreview, type RecipeMetadata, type RecipePreview, type RecipePreviewInput } from '@/services/api/menuWorkspace';
import {
  changedSourcePrices, changedSourceRules, cookingTimeError, priceDrafts, recipeDraftPayload, recipeDraftRows, recipePreviewItems, recipeQuantity,
  ruleDrafts, salePrice, scaleRecipeDraftRows, validRecipeRows, validSourcePrice, menuCategoryOptions, type PriceDrafts, type RecipeDraftRow,
  type SavedRecipeItem,
} from './menuRecipeDraft';
import { MenuOrderSourceFields } from './MenuOrderSourceFields';
import { dishTaxInput, dishTaxValue, effectiveMenuTaxId, MenuTaxSelect } from './MenuTaxSelect';
import { BatchDialog, RecipeCostSummary, RecipeDraftFields, useVatEnabled } from './MenuRecipeComposition';
import { ProductPriceDetails } from './MenuProductPrice';
import { returningVariantId, stockHeirKey } from './menuGoodsStock';
import { DEFAULT_PORTION_SET_NAME, type PortionRecipeMode } from './MenuPortionRows';
import { ModifierDraftFields, modifierDraftError, modifierPayload, type ModifierDraft } from './MenuModifierFields';
import { MenuEntryPhoto } from './MenuEntryPhoto';
import { MenuCategoryFields, useMenuCategoryDraft } from './MenuCategoriesWorkspace';
import { RadioRow } from './MenuListTools';
import { DialogButtons, ListLoadError, MenuDialog, printTableReport, ToolTextButton } from './MenuWorkspaceUi';
import { UnitInput } from './UnitInput';
import { WarehouseWorkspace } from './WarehouseWorkspace';

type VariantRecipeDraft = { rows: RecipeDraftRow[]; metadata: RecipeMetadata };
type VariantDraft = { key: string; id?: string; name: string; price: string; unit: string; ownRecipe?: VariantRecipeDraft | null;
  sourcePrices?: PriceDrafts };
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
  const title = copy ? (isGoods ? 'Копирование товара' : 'Копирование тех. карты') : dish ? (isGoods ? 'Редактирование товара' : 'Редактирование тех. карты')
    : (isGoods ? 'Добавление товара' : 'Добавление тех. карты');
  const categories = useAdminCategories().data ?? [];
  const { create: createCategory } = useCategoryMutations();
  const { stations } = usePrepStations();
  const menuTaxes = useMenuTaxOptions();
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
    sourceRules: ruleDrafts(source?.sourceRules),
  }));
  // «Время приготовления» of a tech card, minutes and seconds as in Poster.
  const [minutes, setMinutes] = useState(() => source?.cookingTime == null ? '' : String(source.cookingTime));
  const [seconds, setSeconds] = useState(() => source?.cookingTimeSeconds ? String(source.cookingTimeSeconds) : '');
  const [variants, setVariants] = useState<VariantDraft[]>(() => (source?.variants ?? []).map((variant) => {
    const ownRecipe = initial?.recipe.variantRecipes?.[variant.id];
    return { key: variant.id, id: copy ? undefined : variant.id, name: variant.name, price: String(Number(variant.price)),
      sourcePrices: priceDrafts(variant.sourcePrices), unit: normalizeUnitLabel(variant.unit), ownRecipe: ownRecipe && { rows: savedRows(ownRecipe.items, copy), metadata: ownRecipe.metadata } };
  }));
  const [withVariants, setWithVariants] = useState(variants.length > 0);
  const activeVariants = !isGoods || withVariants ? variants : [];
  const [costVariantKey, setCostVariantKey] = useState(initialVariantId ??
    (initial?.recipe.items.length === 0 ? (variants.find(({ ownRecipe }) => ownRecipe)?.key ?? '') : ''));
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
    return { allowIngredientExclusions, excludableIngredientIds, groups: copy ? groups.map(({ id: _id, version: _version, usedBy: _usedBy, attach: _attach, options, ...group }) => ({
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
  // Own tech cards of portions are edited on the page, under the list of portions; saved ones start folded.
  const [openPortionRecipes, setOpenPortionRecipes] = useState<readonly string[]>([]);
  const [savedOwnRecipes] = useState(() => new Set(variants.flatMap(({ key, ownRecipe }) => ownRecipe ? [key] : [])));
  const shelvedRecipes = useRef(new Map<string, VariantRecipeDraft>());
  // The modifiers block in the page and the portion set inside it: a portion's own tech card is scrolled into view by them.
  const modifiersOffset = useRef(0);
  const portionsOffset = useRef(0);
  const portionPanelOffsets = useRef(new Map<string, number>());
  const scrollToPortion = useRef<string | undefined>(undefined);
  const vatEnabled = useVatEnabled();
  const [moreOpen, setMoreOpen] = useState(false);
  const submission = useRef(false);
  const categorySaving = createCategory.isPending;
  const pending = saveEntry.isPending;
  const snapshot = JSON.stringify([form, minutes, seconds, tax, activeVariants, withVariants, scaleRecipeDraftRows(rows, inputPortions, 1), metadata, modifiers,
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
  const canChooseRecipeScope = !isGoods && canRecipe && !hasStockBinding && !dish?.isSet && activeVariants.length > 0;
  const boundVariantIds = new Set(source?.variants.flatMap(({ id, stockIngredientId }) => stockIngredientId ? [id] : []));
  const variantScopes = activeVariants.map((variant, index) => {
    const name = variant.name.trim() || t('Вариант') + ' ' + (index + 1);
    const stockBinding = !!variant.id && boundVariantIds.has(variant.id);
    const mode: PortionRecipeMode = hasStockBinding || stockBinding ? 'stock' : variant.ownRecipe ? 'own' : 'common';
    return { variant, name, mode };
  });
  const commonScopes = variantScopes.filter(({ mode }) => mode === 'common');
  const selectedScope = variantScopes.find(({ variant }) => variant.key === costVariantKey)
    ?? (isGoods ? variantScopes[0] : canChooseRecipeScope && costVariantKey !== '' && !commonScopes.length
      ? variantScopes.find(({ mode }) => mode === 'own') ?? variantScopes[0] : undefined);
  const costVariant = selectedScope?.variant;
  const stockVariantView = canChooseRecipeScope && selectedScope?.mode === 'stock';
  const validRows = validRecipeRows(rows);
  const ownRecipe = stockVariantView ? null : costVariant?.ownRecipe ?? null;
  const previewRows = stockVariantView ? [] : ownRecipe?.rows ?? rows;
  const previewMetadata = ownRecipe?.metadata ?? metadata;
  const previewPortions = ownRecipe ? 1 : inputPortions;
  const hasVariantNorms = !ownRecipe && !!costVariant && rows.some((row) => row.variantAmounts?.[costVariant.id ?? costVariant.key] != null);
  const recipeIngredientIds = new Set([...rows, ...activeVariants.flatMap((variant) => variant.ownRecipe?.rows ?? [])].map(({ ingredientId }) => ingredientId));
  const previewPrice = salePrice(costVariant?.price ?? form.price);
  const heirKey = isGoods && withVariants ? stockHeirKey(dish, activeVariants) : undefined;
  const returningId = isGoods && !withVariants ? returningVariantId(dish) : undefined;
  const goodsBindingPending = isGoods && ((!!costVariant && !costVariant.id && costVariant.key !== heirKey)
    || (!withVariants && !dish?.stockIngredientId && !returningId));
  const previewContext = canWarehouse && form.categoryId ? {
    dishId: dish?.id, categoryId: form.categoryId,
    prepStation: form.prepStation === (dish?.prepStation ?? '') ? undefined : form.prepStation || null,
    ...dishTaxInput(tax),
  } : null;
  const validPreviewRows = stockVariantView || (ownRecipe ? validRecipeRows(previewRows) : validRows);
  const preview = useRecipePreview(previewContext && !goodsBindingPending && (dish || previewRows.length || hasStockBinding)
    && (validPreviewRows || hasStockBinding || isGoods) ? {
      ...previewContext,
      variantId: costVariant?.id ?? returningId,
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
    if (!form.name.trim() || !form.categoryId) {
      focusMain();
      setError(!form.name.trim() ? 'Поле «Название» обязательно для заполнения.' : 'Выберите категорию.');
      return false;
    }
    // A copy keeps the original name; it is saved only once the name is changed, so cards are not duplicated.
    if (copy && source && form.name.trim().toLocaleLowerCase('ru') === source.name.trim().toLocaleLowerCase('ru')) {
      focusMain();
      setError(isGoods
        ? `Товар с названием «${source.name}» уже существует. Чтобы товары не дублировались, измените название.`
        : `Тех. карта с названием «${source.name}» уже существует. Чтобы тех. карты не дублировались, измените название.`);
      return false;
    }
    if (isGoods && withVariants && !activeVariants.length) { setError('Добавьте хотя бы один вариант товара или выберите одну позицию.'); return false; }
    const timeError = isGoods ? '' : cookingTimeError(minutes, seconds);
    if (timeError) { setMoreOpen(true); setError(timeError); return false; }
    const modifierError = canRecipe && !isGoods ? modifierDraftError(modifiers) : '';
    if (modifierError) { setError(modifierError); return false; }
    // Rows added to the portion set and left empty are dropped, as Poster drops empty modifier rows.
    const filledVariants = activeVariants.filter((variant) => variant.id || variant.name.trim() || variant.price.trim() || variant.ownRecipe);
    const price = salePrice(form.price);
    if (!filledVariants.length && price === null) { setError('Укажите цену продажи с точностью до двух знаков после запятой.'); return false; }
    if (Object.values(form.sourceRules).some(({ price: value }) => !validSourcePrice(value))
      || filledVariants.some(({ sourcePrices }) => Object.values(sourcePrices ?? {}).some((value) => !validSourcePrice(value)))) {
      setError('Укажите цену источника с точностью до двух знаков после запятой.');
      return false;
    }
    const pricedVariants = filledVariants.map(({ key, id, name, price: value, unit, ownRecipe: own, sourcePrices }) => {
      // Only changed source prices go out, so a server without order sources never sees the field.
      const changed = changedSourcePrices(sourcePrices ?? {}, priceDrafts(source?.variants.find((variant) => variant.id === id)?.sourcePrices));
      return { id, clientKey: key, name: name.trim(), price: salePrice(value) ?? 0, unit, ...(changed.length ? { sourcePrices: changed } : {}),
      ...(canRecipe && !isGoods && own !== undefined && { ownRecipe: own && { items: recipeDraftPayload(own.rows), metadata: own.metadata } }),
      };
    });
    if (pricedVariants.some((variant) => !variant.name || variant.name.length > 80 || variant.price <= 0)) {
      setError('Укажите название и цену больше нуля для каждого варианта. В цене допускаются два знака после запятой.');
      return false;
    }
    const invalidVariant = filledVariants.find(({ ownRecipe: own }) => own && (!own.rows.length || !validRecipeRows(own.rows)));
    if (canRecipe && invalidVariant) {
      showPortionRecipe(invalidVariant.key);
      setError('Проверьте состав варианта «' + invalidVariant.name + '».');
      return false;
    }
    if (canRecipe && !isGoods && !validRows) {
      focusRecipe();
      setError('Проверьте количество и этапы обработки. Для расчёта от нетто нужен положительный выход.');
      return false;
    }
    submission.current = true;
    const { excludeFromDiscounts, sourceRules: ruleDraft, ...dishFields } = form;
    const sourceRules = changedSourceRules(ruleDraft, ruleDrafts(dish?.sourceRules));
    try {
      const payload = modifierPayload(modifiers);
      const modifiersToSave = { ...payload, excludableIngredientIds: payload.excludableIngredientIds
        ?.filter((ingredientId) => recipeIngredientIds.has(ingredientId)) ?? payload.excludableIngredientIds };
      await saveEntry.mutateAsync({
        id: dish?.id, catalogKind, requestKey, expectedVersion: copy ? undefined : initial?.recipe.version,
        // «Не участвует в скидках» goes to a server that knows it (it sends the flag back) or when it is turned on.
        dish: { ...dishFields, ...(excludeFromDiscounts || source?.excludeFromDiscounts !== undefined ? { excludeFromDiscounts } : {}),
          ...(!isGoods && { cookingTime: minutes.trim() ? Number(minutes) : null, cookingTimeSeconds: Number(seconds) || 0 }),
          ...(sourceRules.length ? { sourceRules } : {}),
          ...(tax !== dishTaxValue(dish) ? dishTaxInput(tax) : {}), name: form.name.trim(), price: price ?? 0,
          prepStation: form.prepStation || null, variants: pricedVariants },
        ...(canRecipe && !isGoods ? {
          recipe: {
            items: recipeDraftPayload(rows).map((row) => ({ ...row, variantAmounts: Object.fromEntries(Object.entries(row.variantAmounts ?? {})
              .filter(([variantId]) => filledVariants.some((variant) => (variant.id ?? variant.key) === variantId))) })),
            metadata: dish?.isSet ? metadata : { ...metadata, recipePortions },
            ...(!dish?.isSet && { inputPortions }),
            ...(producedStockId !== savedStockId || (producedStock && (form.isWeighted !== dish?.isWeighted ||
              form.weightedMeasure !== dish?.weightedMeasure || form.weightedPriceBase !== dish?.weightedPriceBase))
              ? { producedStockIngredientId: producedStockId || null } : {}),
          },
          ...(JSON.stringify(modifiersToSave) !== JSON.stringify(modifierPayload(copy ? emptyModifiers : initialModifiers))
            ? { modifiers: modifiersToSave } : {}),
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
  function addVariant(price = '') {
    const variant = { ...newVariant(), price };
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
  function saveVariantSettings(variant: VariantDraft) {
    changeVariant(variant.key, { name: variant.name, price: variant.price, unit: variant.unit });
    setVariantEditor(undefined);
  }
  /** «Общий состав» ⇄ «Своя техкарта». The rows typed for a portion come back if the choice is switched again. */
  function setPortionRecipeMode(key: string, mode: 'common' | 'own') {
    const variant = variants.find((item) => item.key === key);
    if (!variant || !!variant.ownRecipe === (mode === 'own')) return;
    if (mode === 'own') {
      changeVariant(key, { ownRecipe: shelvedRecipes.current.get(key) ?? { rows: [], metadata: {} } });
      setOpenPortionRecipes((current) => current.includes(key) ? current : [...current, key]);
    } else {
      if (variant.ownRecipe) shelvedRecipes.current.set(key, variant.ownRecipe);
      // null deletes the saved tech card of the portion; a portion that never had one sends nothing.
      changeVariant(key, { ownRecipe: savedOwnRecipes.has(key) ? null : undefined });
    }
  }
  function changePortionRecipe(key: string, update: (recipe: VariantRecipeDraft) => VariantRecipeDraft) {
    setVariants((current) => current.map((variant) => variant.key === key && variant.ownRecipe
      ? { ...variant, ownRecipe: update(variant.ownRecipe) } : variant));
  }
  /** Unfolds the own tech card of a portion under the list of portions and brings it into view. */
  function showPortionRecipe(key: string) {
    setPortionRecipeMode(key, 'own');
    setOpenPortionRecipes((current) => current.includes(key) ? current : [...current, key]);
    const y = portionPanelOffsets.current.get(key);
    if (y == null) scrollToPortion.current = key;
    else scroll.current?.scrollTo({ y: modifiersOffset.current + portionsOffset.current + y, animated: true });
  }
  async function printRecipe() {
    if (!preview.data?.items.length || preview.pending) return;
    const details = preview.data;
    const duration = [Number(minutes) ? `${Number(minutes)} ${t('мин')}` : '', Number(seconds) ? `${Number(seconds)} ${t('сек')}` : ''].filter(Boolean).join(' ');
    const caption = [costVariant?.name ?? (canChooseRecipeScope ? t('Общий состав') : ''), duration ? t('Время приготовления') + ' — ' + duration : '', details.output
      ? 'Выход порции — ' + recipeQuantity(details.output.amount, unitLabel(details.output.unit)) : 'Выход порции не рассчитан']
      .filter(Boolean).join(' · ');
    try {
      await printTableReport(form.name.trim() || 'Техкарта', caption, ['Ингредиент / полуфабрикат', 'Брутто', 'Нетто', 'Склад'],
        details.items.map((item) => [item.name, recipeQuantity(item.amount, unitLabel(item.amountUnit)),
          item.netWeightGrams != null ? recipeQuantity(item.netWeightGrams, 'г')
            : item.netAmount == null ? 'Не рассчитано' : recipeQuantity(item.netAmount, unitLabel(item.amountUnit)),
          item.warehouseName ?? 'По цеху']), { title: 'Процесс приготовления', text: previewMetadata.instructions ?? '' });
      setError('');
    } catch (failure) { setError(apiError(failure)); }
  }
  function changeInputPortions(portions: number) {
    setRows((current) => scaleRecipeDraftRows(current, inputPortions, portions));
    setInputPortions(portions);
  }

  const categoryTaxId = categories.find((category) => category.id === form.categoryId)?.taxId;
  const currentTaxId = effectiveMenuTaxId({ ...dishTaxInput(tax), category: { taxId: categoryTaxId } });
  const vatRate = vatEnabled ? menuTaxes.data?.find((item) => item.id === currentTaxId && item.type === 'vat')?.rate : undefined;
  const priceLabel = priceBasis && form.isWeighted ? 'Цена за ' + priceBasis : 'Цена';
  const priceInput = <PriceInput label={priceLabel} value={form.price} disabled={!canEdit || busy} onChange={(price) => patch({ price })} />;
  // PWA .poster-techcard-price-content: beside the price the markup comes first and the values are bold.
  const costSummary = goodsBindingPending ? <Text style={styles.secondary} translate>Складская привязка появится после сохранения.</Text>
    : <RecipeCostSummary beside={!isGoods && !canChooseRecipeScope} preview={preview} showCosts={canWarehouse && canCosts} showPriceMetrics={previewPrice != null && (!activeVariants.length || !!costVariant)}
      showError={isGoods || hasStockBinding || stockVariantView || !!dish?.isSet || !canRecipe} />;
  const showPriceMetrics = !isGoods && !canChooseRecipeScope && (activeVariants.length > 0 || (canWarehouse && (canCosts || !!preview.data?.stockItem)));
  const priceMetrics = showPriceMetrics ? <View style={styles.stack}>
    {activeVariants.length > 0 ? <View style={styles.costVariant}><Select title={canCosts ? 'Вариант для расчёта себестоимости' : 'Вариант техкарты'}
      value={costVariant?.key ?? ''} onChange={setCostVariantKey}
      options={[{ value: '', label: 'Вся техкарта' }, ...variantScopes.map(({ variant, name }) => ({ value: variant.key, label: name, translate: false }))]} /></View> : null}
    {costSummary}
  </View> : null;
  const recipeScopeControls = canChooseRecipeScope ? <View style={styles.scope}>
    <View style={styles.costVariant}><Select title="Состав для просмотра" value={costVariant?.key ?? ''} onChange={setCostVariantKey}
      options={[{ value: '', label: 'Общий состав' }, ...variantScopes.map(({ variant, name, mode }) => ({ value: variant.key, translate: false,
        label: `${name} · ${t(mode === 'own' ? 'своя техкарта' : mode === 'stock' ? 'складская привязка' : 'общий состав')}` }))]} /></View>
    <Text style={styles.secondary}>{selectedScope?.mode === 'own'
      ? named(t('Это отдельный состав порции «{name}».'), selectedScope.name)
      : selectedScope?.mode === 'stock'
        ? named(t('Для порции «{name}» списывается привязанный складской остаток.'), selectedScope.name)
        : selectedScope
          ? named(t('Порция «{name}» использует общий состав. Здесь показан расчёт для этой порции.'), selectedScope.name)
          : commonScopes.length > 0
            ? `${t('Используют общий состав:')} ${commonScopes.map(({ name }) => `«${name}»`).join(', ')}.`
              + (variantScopes.length > commonScopes.length ? ' ' + t('Изменения затронут только эти порции.') : '')
            : t('Сейчас ни одна порция не использует общий состав.')}</Text>
    {selectedScope && selectedScope.mode !== 'stock' && canEdit ? <View style={styles.wrap}>
      {selectedScope.mode === 'common' ? <FastPressable accessibilityRole="button" style={styles.ghostTight} onPress={() => setCostVariantKey('')}>
        <Text style={styles.link} translate>Перейти к общему составу</Text></FastPressable> : null}
      <FastPressable accessibilityRole="button" style={styles.ghostTight} onPress={() => showPortionRecipe(selectedScope.variant.key)}>
        <Text style={styles.link}>{named(t(selectedScope.mode === 'own' ? 'Изменить техкарту порции «{name}»' : 'Настроить техкарту порции «{name}»'), selectedScope.name)}</Text>
      </FastPressable>
    </View> : null}
    {(selectedScope?.mode === 'stock' && preview.data?.stockItem) || (canWarehouse && canCosts) ? <View style={styles.stackSm}>
      <Text style={styles.strong}>{selectedScope ? named(t('Расчёт для порции «{name}»'), selectedScope.name) + (previewPrice != null ? ' · ' + money(previewPrice) : '')
        : t('Расчёт по общему составу')}</Text>
      {costSummary}
    </View> : null}
  </View> : null;
  const outputDetails = <RecipeOutput preview={preview.data} pending={preview.pending} metadata={previewMetadata} manualApplies={!hasVariantNorms}
    editable={canEdit && !busy && !costVariant} onChange={(outputQuantity, outputUnit) => setMetadata((current) => ({ ...current, outputQuantity, outputUnit }))} />;
  const batchButton = !hasStockBinding && !dish?.isSet ? <Button title="Рассчитать партию" variant="secondary" size="md"
    disabled={busy || preview.pending || !preview.data?.items.length} onPress={() => setBatchOpen(true)} /> : null;
  const descriptionField = <FormRow wide={wide} label="Описание">
    <TextInput style={[styles.input, isGoods ? styles.textarea : styles.textareaShort]} multiline value={form.description} maxLength={300}
      onChangeText={(description) => patch({ description })} accessibilityLabel={t('Описание')} />
  </FormRow>;
  const taxField = <FormRow wide={wide} label="Налог">
    <MenuTaxSelect value={tax} onChange={setTax} inherit parentCategory={isGoods} disabled={!canEdit || busy} categoryTaxId={categoryTaxId} />
  </FormRow>;
  // PWA: the tax sits with the main fields unless the cafe has no taxes and the card none of its own.
  const showTaxWithMainFields = isGoods || !!source?.taxId || source?.taxExempt === true || !!menuTaxes.data?.length;
  const sourceFields = <MenuOrderSourceFields rules={form.sourceRules} basePrice={form.price} priceBasis={form.isWeighted ? priceBasis : undefined}
    disabled={!canEdit || busy} variants={activeVariants}
    changeRule={(sourceId, update) => setForm((current) => ({ ...current, sourceRules: {
      ...current.sourceRules, [sourceId]: { ...(current.sourceRules[sourceId] ?? { visible: true, price: null }), ...update },
    } }))}
    changeVariantPrice={(key, sourceId, price) => setVariants((current) => current.map((variant) =>
      variant.key === key ? { ...variant, sourcePrices: { ...variant.sourcePrices, [sourceId]: price } } : variant))} />;
  const categoryOptions = [mainScreen, ...menuCategoryOptions(categories).map((option) => ({ ...option, translate: false })),
    ...(canEdit ? [{ value: addCategoryValue, label: 'Добавить новую категорию…' }] : [])];
  const variantCards = <View style={styles.stack}>
    {activeVariants.map((variant, index) => <VariantCard key={variant.key} value={variant} index={index} count={activeVariants.length}
      disabled={!canEdit || busy} unitLocked={isGoods && (!!variant.id || (variant.key === heirKey && variant.unit === form.unit))} onChange={(value) => changeVariant(variant.key, value)}
      priceDetails={canWarehouse && previewContext ? (total) => <GoodsVariantPrice context={previewContext} variant={variant} takesProductStock={variant.key === heirKey}
        weightedPriceBase={form.isWeighted ? form.weightedPriceBase : undefined} showCosts={canCosts} vatEnabled={vatEnabled}
        editable={canEdit && !busy} total={total} onPriceChange={(price) => changeVariant(variant.key, { price })} /> : undefined}
      onMove={(direction) => moveVariant(index, index + direction)}
      onRemove={() => setVariants((current) => current.filter((item) => item.key !== variant.key))} />)}
    <FastPressable accessibilityRole="button" onPress={() => addVariant()} style={styles.ghost}><Text style={styles.link} translate>+ Добавить модификацию</Text></FastPressable>
  </View>;

  return <WarehouseWorkspace title={title} onClose={close} headerActions={!isGoods && canRecipe ? <View style={styles.headerActions}>
    {!canEdit && !hasStockBinding && !dish?.isSet ? <ToolTextButton label="Рассчитать партию" disabled={busy || preview.pending || !preview.data?.items.length}
      onPress={() => setBatchOpen(true)} /> : null}
    <FastPressable accessibilityRole="button" disabled={busy || preview.pending || !preview.data?.items.length} onPress={() => void printRecipe()}
      style={[styles.print, (busy || preview.pending || !preview.data?.items.length) && styles.printOff]}>
      <PwaIcon name="adminPrinter" size={15} color={colors.primary} />
      <Text style={styles.link} translate>Распечатать</Text>
    </FastPressable>
  </View> : undefined} footer={<View style={styles.footer}>
    <View style={styles.wrap}>
      {canEdit ? <Button title="Сохранить" size="md" fontWeight="600" loading={pending} disabled={busy || categoryFormOpen} onPress={() => void save()} style={styles.saveButton} /> : null}
      {canEdit && !dish ? <Button title="Сохранить и создать ещё" variant="secondary" size="md" disabled={busy || categoryFormOpen} onPress={() => void save(true)} /> : null}
      <FastPressable accessibilityRole="button" disabled={busy || categorySaving} onPress={close} style={styles.ghost}>
        <Text style={styles.text} translate>{canEdit ? 'Отмена' : 'Закрыть'}</Text></FastPressable>
    </View>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </View>}>
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}><AnchoredSelectScope>
      <View pointerEvents={!canEdit || busy ? 'none' : 'auto'} style={styles.section} accessibilityLabel={t('Основные параметры')}>
        {/* Как в Poster и PWA: одна колонка, подпись слева. */}
        <FormRow wide={wide} label="Название">
          <TextInput style={styles.input} value={form.name} maxLength={120} onChangeText={(name) => patch({ name })} accessibilityLabel={t('Название')}
            placeholder={isGoods ? undefined : t('Например, капучино')} placeholderTextColor={colors.textLight} />
        </FormRow>
        <FormRow wide={wide} label="Категория">
          <AnchoredSelectScope><Select searchable title="Категория" placeholder="Выберите категорию" disabled={!canEdit || busy || categorySaving}
            value={categoryFormOpen ? addCategoryValue : form.categoryId.startsWith('menu-root:') ? mainScreen.value : form.categoryId}
            onChange={(value) => {
              if (value === addCategoryValue) setCategoryFormOpen(true);
              else { patch({ categoryId: value }); if (categoryFormOpen) { setCategoryFormOpen(false); setCategoryError(''); } }
            }} options={categoryOptions} /></AnchoredSelectScope>
          {categoryFormOpen ? <NewMenuCategoryFields disabled={busy || categorySaving} saving={categorySaving} error={categoryError}
            onSave={(fields) => void addCategory(fields)} onCancel={() => { setCategoryFormOpen(false); setCategoryError(''); }} /> : null}
        </FormRow>
        <FormRow wide={wide} label="Цех приготовления">
          <AnchoredSelectScope><Select title="Цех приготовления" value={form.prepStation} disabled={!canEdit || busy}
            onChange={(prepStation) => patch({ prepStation })}
            options={[{ value: '', label: 'По категории' }, ...prepStationOptions(stations, form.prepStation)]} /></AnchoredSelectScope>
          {!isGoods ? <Text style={styles.hint} translate>Цех определяет, в какой очереди кухни появится заказ и с какого склада будут списаны ингредиенты.</Text> : null}
        </FormRow>
        {showTaxWithMainFields ? taxField : null}
        <FormRow wide={wide} label="Обложка">
          <MenuEntryPhoto cover disabled={!canEdit || busy} name={form.name} imageUrl={form.imageUrl} loading={photoBusy} onBusy={setPhotoBusy} onImage={(imageUrl) => patch({ imageUrl })} />
        </FormRow>
        <FormRow wide={wide} label="Опции">
          <View style={styles.toggles}>
            <ToggleRow label={isGoods ? `${t('Весовой товар')}${priceBasis ? `: ${t('цена за')} ${priceBasis}` : ''}` : t('Весовая тех. карта')}
              checked={form.isWeighted} onChange={(isWeighted) => patch({ isWeighted })}
              disabled={activeVariants.length > 0 || (isGoods && withVariants) || weightedLocked} />
            <ToggleRow label={t('Не участвует в скидках')} checked={form.excludeFromDiscounts}
              onChange={(excludeFromDiscounts) => patch({ excludeFromDiscounts })} />
            {isGoods || dish || copy ? <ToggleRow label={t('Доступно для заказа')} checked={form.isAvailable} onChange={(isAvailable) => patch({ isAvailable })} /> : null}
          </View>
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
        {isGoods ? <FormRow wide={wide} label="Цена">
          <View style={styles.modes} accessibilityLabel={t('Формат товара')}>
            <View style={styles.mode}>
              <FormatOption checked={!withVariants} label="Без модификаций" description="один вид товара" onPress={() => {
                if (!dish?.stockIngredientId && dish?.variants?.length === 1 && dish.variants[0].stockIngredientId) patch({ unit: normalizeUnitLabel(dish.variants[0].unit) });
                setWithVariants(false);
              }} />
              {!withVariants ? <View style={[styles.goodsBody, !wide && styles.goodsBodyPhone]}>
                {!form.isWeighted ? <Labeled label="Единица учёта" style={styles.goodsUnit}>
                  <Select title="Единица учёта" value={form.unit} disabled={!canEdit || busy || !!dish?.stockIngredientId}
                    onChange={(unit) => patch({ unit })} options={unitLabelOptions(form.unit)} />
                </Labeled> : null}
                <ProductPriceDetails preview={preview} showCosts={canWarehouse && canCosts} bindingPending={goodsBindingPending}
                  vatEnabled={vatEnabled} editable={canEdit && !busy} total={priceInput}
                  onPriceChange={(price) => patch({ price })} displayLabel={form.isWeighted ? priceLabel : 'Итого'} />
              </View> : null}
            </View>
            <View style={styles.mode}>
              <FormatOption checked={withVariants} label="С модификациями" description="несколько видов товара" disabled={form.isWeighted}
                // The product itself becomes the first modification, so it keeps the price.
                onPress={() => { setWithVariants(true); if (!variants.length) addVariant(form.price); }} />
              {withVariants ? <View style={[styles.goodsBody, !wide && styles.goodsBodyPhone]}>{variantCards}</View> : null}
            </View>
          </View>
        </FormRow> : <FormRow wide={wide} label={priceLabel}>
          <View style={styles.priceRow}>
            {!activeVariants.length ? <View style={styles.priceBox}>{priceInput}</View>
              : <Text style={[styles.secondary, styles.priceNote]} translate>Цены указаны в таблице вариантов порций.</Text>}
            {priceMetrics}
          </View>
        </FormRow>}
      </View>

      {/* PWA MenuEntryPage: order source prices, the description of a tech card, then «Дополнительно», above the composition. */}
      {sourceFields}
      {!isGoods ? <View pointerEvents={!canEdit || busy ? 'none' : 'auto'} style={styles.section}>{descriptionField}</View> : null}
      <View pointerEvents={!canEdit || busy ? 'none' : 'auto'} style={[styles.section, styles.bordered]}>
        <FastPressable accessibilityRole="button" accessibilityState={{ expanded: moreOpen }} onPress={() => setMoreOpen(!moreOpen)} style={styles.more}>
          <PwaIcon name={moreOpen ? 'chevronDown' : 'chevronRight'} size={14} color={colors.primary} />
          <Text style={styles.moreText} translate>Дополнительно</Text>
        </FastPressable>
        {moreOpen ? <View style={styles.stack}>
          {isGoods ? descriptionField : null}
          {!isGoods && canRecipe && !dish?.isSet ? <FormRow wide={wide} label="Процесс приготовления">
            <TextInput style={[styles.input, styles.textarea]} multiline value={metadata.instructions ?? ''} maxLength={12_000}
              accessibilityLabel={t('Процесс приготовления')} onChangeText={(instructions) => setMetadata((current) => ({ ...current, instructions }))} />
          </FormRow> : null}
          {!isGoods ? <FormRow wide={wide} label="Время приготовления">
            <View style={styles.duration}>
              <UnitInput unit="мин" unitWidth={49} style={styles.flex} keyboardType="number-pad" value={minutes} maxLength={5}
                accessibilityLabel={t('Минуты приготовления')} onChangeText={setMinutes} />
              <UnitInput unit="с" style={styles.flex} keyboardType="number-pad" value={seconds} maxLength={2}
                accessibilityLabel={t('Секунды приготовления')} onChangeText={setSeconds} />
            </View>
          </FormRow> : null}
          {!showTaxWithMainFields ? taxField : null}
          <FormRow wide={wide} label="Название для озвучки">
            <TextInput style={styles.input} value={form.voiceName} maxLength={120} placeholder={t('Как произносить вслух')} placeholderTextColor={colors.textLight}
              onChangeText={(voiceName) => patch({ voiceName })} accessibilityLabel={t('Название для озвучки')} />
          </FormRow>
          {!isGoods && canRecipe && !dish?.isSet && !hasStockBinding ? <FormRow wide={wide} label={canChooseRecipeScope ? 'Нормы общего состава' : 'Нормы рецепта'}>
            <View style={styles.wrap}>
              <Button title="Ввести нормы на партию" variant="secondary" size="md" onPress={() => setBasisOpen(true)} />
              {!canChooseRecipeScope ? batchButton : null}
            </View>
          </FormRow> : null}
          {canBindProducedStock && !hasStockBinding && !activeVariants.some((variant) => variant.ownRecipe)
            ? <ProducedStockField items={stock ?? []} value={producedStockId} onChange={setProducedStockId} savedStockId={savedStockId} /> : null}
        </View> : null}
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
          <Text style={styles.secondary} translate>Позиции меню, которые входят в сет</Text>
          {initial.recipe.components.map((component) => <Text key={`${component.dishId}:${component.variantId ?? ''}`} style={styles.setLine}>
            {component.dishName} × {component.quantity}</Text>)}
        </View> : null}
        {!hasStockBinding && !dish?.isSet ? stockVariantView ? <View style={styles.stack}>
          <Text style={styles.subheading} translate>Состав</Text>
          {recipeScopeControls}
        </View> : <RecipeDraftFields posterLayout showBatchPreview={false} rows={previewRows} onChange={(next) => { if (!costVariant) setRows(next); }}
          scopeControls={recipeScopeControls} showCosts={canCosts} disabled={!canEdit || busy || !!costVariant}
          allowCreate={canEditSection('warehouse') && canAction('warehouseReceive')}
          variants={commonScopes.map(({ variant }) => ({ id: variant.id ?? variant.key, name: variant.name }))}
          preview={preview} previewVariant={ownRecipe ? undefined : costVariant?.key} inputPortions={previewPortions}
          outputDetails={outputDetails} batchAction={<>
            {canChooseRecipeScope && canEdit ? batchButton : null}
            {!costVariant && inputPortions > 1 ? <FastPressable accessibilityRole="button" style={styles.ghost} onPress={() => changeInputPortions(1)}>
              <Text style={styles.link} translate>Показать на одну порцию</Text></FastPressable> : null}
          </>} /> : null}
        {canBindProducedStock && hasStockBinding ? <View pointerEvents={canEdit ? 'auto' : 'none'}>
          <ProducedStockField items={stock ?? []} value={producedStockId} onChange={setProducedStockId} savedStockId={savedStockId} />
        </View> : null}
      </View> : null}

      {/* As in the PWA, the portion set is the first set of the modifier panel; a new one comes from «Добавить набор модификаторов…». */}
      {!isGoods && (canRecipe || (canEdit && !dish?.isSet)) ? <View pointerEvents={busy ? 'none' : 'auto'} style={[styles.section, styles.bordered]}
        onLayout={(event) => { modifiersOffset.current = event.nativeEvent.layout.y; }}>
        <ModifierDraftFields dishId={dish?.id} vatRate={vatRate == null ? undefined : Number(vatRate)} value={modifiers} onChange={setModifiers}
          recipeIngredientIds={[...recipeIngredientIds]} canEditGroups={canRecipe} showCosts={canWarehouse && canCosts} disabled={!canEdit || busy}
          newGroupsBlocked={form.isWeighted ? 'Новые наборы недоступны для весовой техкарты.'
            : hasStockBinding && (stock?.find(({ id }) => id === producedStockId)?.isPrepared ?? true)
              ? 'Новые наборы недоступны для техкарты с готовым блюдом.' : undefined}
          onPortionsLayout={(y) => { portionsOffset.current = y; }}
          portions={dish?.isSet ? undefined : {
          name: metadata.variantSetName ?? '',
          rows: activeVariants,
          canAdd: !form.isWeighted,
          onName: (variantSetName) => setMetadata((current) => ({ ...current,
            variantSetName: variantSetName === DEFAULT_PORTION_SET_NAME ? undefined : variantSetName })),
          onAdd: (count = 1) => setVariants((current) => [...current, ...Array.from({ length: count }, newVariant)]),
          onChange: (key, value) => changeVariant(key, value),
          onRemove: (key) => setVariants((current) => current.filter((variant) => variant.key !== key)),
          onRemoveAll: () => { setVariants([]); setCostVariantKey(''); },
          onMove: moveVariant,
          recipeMode: (key) => variantScopes.find(({ variant }) => variant.key === key)?.mode ?? 'common',
          onRecipe: (key) => {
            const variant = activeVariants.find((item) => item.key === key);
            if (variant) setVariantEditor({ ...variant });
          },
          onRecipeMode: canRecipe ? setPortionRecipeMode : undefined,
          recipeOpen: (key) => openPortionRecipes.includes(key),
          onRecipeToggle: (key) => setOpenPortionRecipes((current) => current.includes(key)
            ? current.filter((item) => item !== key) : [...current, key]),
          onPanelLayout: (key, y) => {
            portionPanelOffsets.current.set(key, y);
            if (scrollToPortion.current !== key) return;
            scrollToPortion.current = undefined;
            requestAnimationFrame(() => scroll.current?.scrollTo({ y: modifiersOffset.current + portionsOffset.current + y, animated: true }));
          },
          recipePanel: (key) => {
            const scope = variantScopes.find(({ variant }) => variant.key === key);
            const recipe = scope?.variant.ownRecipe;
            return scope && recipe ? <PortionRecipePanel variant={scope.variant} name={scope.name} recipe={recipe}
              disabled={!canEdit || busy} allowCreateIngredient={canEditSection('warehouse') && canAction('warehouseReceive')}
              showCosts={canCosts} previewContext={previewContext}
              copyBaseRecipe={rows.length ? () => ({
                rows: scaleRecipeDraftRows(rows, inputPortions, 1).map((row) => ({ ...row, variantAmounts: undefined })),
                metadata: { ...metadata, recipePortions: undefined },
              }) : undefined}
              onRecipe={(update) => changePortionRecipe(key, update)} /> : null;
          },
        }} />
      </View> : null}

    </AnchoredSelectScope></ScrollView>
    {batchOpen ? <BatchDialog preview={preview.data} pending={preview.pending} input={preview.input} showCosts={canCosts} onClose={() => setBatchOpen(false)} /> : null}
    {basisOpen ? <RecipeBasisDialog initial={recipePortions} onClose={() => setBasisOpen(false)} onApply={(portions) => {
      changeInputPortions(portions);
      setRecipePortions(portions);
      if (canChooseRecipeScope) setCostVariantKey('');
      setBasisOpen(false);
      focusRecipe();
    }} /> : null}
    {variantEditor ? <VariantSettingsDialog initial={variantEditor} onSave={saveVariantSettings} onClose={() => setVariantEditor(undefined)} /> : null}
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

/** Puts a portion name into a translated sentence: «{name}» keeps its place in both languages. */
function named(text: string, name: string) {
  return text.replace('{name}', name);
}

function VariantSettingsDialog({ initial, onSave, onClose }: { initial: VariantDraft; onSave: (variant: VariantDraft) => void; onClose: () => void }) {
  const [value, setValue] = useState(initial);
  const canSave = !!value.name.trim() && (salePrice(value.price) ?? 0) > 0;
  return <MenuDialog title="Вариант порции" onClose={onClose} footer={<DialogButtons>
    <Button title="Отмена" variant="secondary" size="md" onPress={onClose} style={styles.flex} />
    <Button title="Применить" size="md" disabled={!canSave} onPress={() => onSave(value)} style={styles.flex} />
  </DialogButtons>}>
    <Labeled label="Название варианта">
      <TextInput style={styles.input} autoFocus maxLength={80} value={value.name} onChangeText={(name) => setValue({ ...value, name })} />
    </Labeled>
    <Labeled label="Цена продажи"><PriceInput label="Цена варианта" value={value.price} onChange={(price) => setValue({ ...value, price })} /></Labeled>
    <Labeled label="Единица учёта"><Select title="Единица учёта варианта" value={value.unit}
      onChange={(unit) => setValue({ ...value, unit })} options={unitLabelOptions(value.unit)} /></Labeled>
  </MenuDialog>;
}

/** The own tech card of a portion, edited under the list of portions instead of a separate window. */
function PortionRecipePanel({ variant, name, recipe, disabled, allowCreateIngredient, showCosts, previewContext, copyBaseRecipe, onRecipe }: {
  variant: VariantDraft; name: string; recipe: VariantRecipeDraft; disabled: boolean; allowCreateIngredient: boolean; showCosts: boolean;
  previewContext: Pick<RecipePreviewInput, 'dishId' | 'categoryId' | 'prepStation' | 'taxId' | 'taxExempt'> | null;
  copyBaseRecipe?: () => VariantRecipeDraft;
  onRecipe: (update: (recipe: VariantRecipeDraft) => VariantRecipeDraft) => void;
}) {
  const t = useT();
  const validRecipe = recipe.rows.length > 0 && validRecipeRows(recipe.rows);
  const preview = useRecipePreview(validRecipe && previewContext ? {
    ...previewContext, variantId: variant.id, price: salePrice(variant.price) ?? 0, ownRecipe: true,
    metadata: { outputQuantity: recipe.metadata.outputQuantity, outputUnit: recipe.metadata.outputUnit },
    items: recipeDraftPayload(recipe.rows),
  } : null);
  const [processOpen, setProcessOpen] = useState(!!recipe.metadata.instructions);
  const copy = !recipe.rows.length && copyBaseRecipe ? <FastPressable accessibilityRole="button" disabled={disabled}
    onPress={() => onRecipe(() => copyBaseRecipe())}><Text style={styles.link} translate>Скопировать общий состав</Text></FastPressable> : null;
  return <>
    <RecipeDraftFields compact showBatchPreview={false} heading={named(t('Состав порции «{name}»'), name)} rows={recipe.rows}
      onChange={(rows) => onRecipe((current) => ({ ...current, rows }))} scopeControls={copy}
      preview={preview} showCosts={showCosts} allowCreate={allowCreateIngredient} disabled={disabled}
      outputDetails={recipe.rows.length ? <RecipeOutput preview={preview.data} pending={preview.pending} metadata={recipe.metadata}
        manualApplies editable={!disabled} onChange={(outputQuantity, outputUnit) => onRecipe((current) => ({
          ...current, metadata: { ...current.metadata, outputQuantity, outputUnit },
        }))} /> : undefined} />
    {showCosts && validRecipe ? <RecipeCostSummary preview={preview} showCosts showError={false} /> : null}
    {processOpen || recipe.metadata.instructions ? <Labeled label="Процесс приготовления порции">
      <TextInput style={[styles.input, styles.textarea]} multiline maxLength={12000} editable={!disabled} value={recipe.metadata.instructions ?? ''}
        autoFocus={processOpen && !recipe.metadata.instructions} accessibilityLabel={t('Процесс приготовления порции')}
        onChangeText={(instructions) => onRecipe((current) => ({ ...current, metadata: { ...current.metadata, instructions } }))} />
    </Labeled> : !disabled ? <FastPressable accessibilityRole="button" onPress={() => setProcessOpen(true)} style={styles.ghostTight}>
      <Text style={styles.link} translate>+ Процесс приготовления порции</Text>
    </FastPressable> : null}
  </>;
}

function RecipeOutput({ preview, pending, metadata, manualApplies, editable, onChange }: {
  preview?: RecipePreview; pending: boolean; metadata: RecipeMetadata; manualApplies: boolean; editable: boolean;
  onChange: (amount?: number, unit?: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [manualDraft, setManualDraft] = useState(false);
  const [input, setInput] = useState('');
  const [unit, setUnit] = useState('г');
  const manual = manualApplies && metadata.outputQuantity != null && !!metadata.outputUnit;
  const calculated = preview?.compositionOutput ?? (!manual ? preview?.output : null);
  const output = manual ? { amount: metadata.outputQuantity!, unit: normalizeUnitLabel(metadata.outputUnit ?? calculated?.unit ?? 'г') } : preview?.output;
  const amount = Number(input.trim().replace(',', '.'));
  const valid = Number.isFinite(amount) && amount >= 0.001;
  const close = () => setOpen(false);
  const approximate = output ? undefined : preview?.approximateOutput;
  const value = output ? recipeQuantity(output.amount, normalizeUnitLabel(output.unit))
    : approximate ? '≈ ' + recipeQuantity(approximate.amount, normalizeUnitLabel(approximate.unit))
    : pending ? t('Расчёт…') : '—';
  return <View style={styles.output}>
    <View style={styles.wrapTight}>
      <Text style={styles.strong} translate>Выход:</Text>
      {editable ? <FastPressable accessibilityRole="button" accessibilityLabel={t(manual ? 'Изменить выход, заданный вручную' : 'Изменить выход по составу')}
        onPress={() => {
          const suggestion = output ?? approximate;
          setManualDraft(manual);
          setInput(suggestion ? String(suggestion.amount) : '');
          setUnit(normalizeUnitLabel(suggestion?.unit ?? 'г'));
          setOpen(true);
        }}><Text style={[styles.strong, styles.outputValue]}>{value}</Text></FastPressable> : <Text style={styles.strong}>{value}</Text>}
    </View>
    {manual ? <Text style={styles.muted} translate>вручную</Text> : null}
    {manual && calculated ? <Text style={styles.muted}>{t('По составу')} {recipeQuantity(calculated.amount, unitLabel(calculated.unit))}</Text> : null}
    {open ? <MenuDialog title="Выход порции" onClose={close} footer={<DialogButtons>
      <Button title="Отмена" variant="secondary" size="md" onPress={close} style={styles.flex} />
      <Button title="Применить" size="md" disabled={manualDraft && !valid} style={styles.flex} onPress={() => {
        if (manualDraft) onChange(amount, unit);
        else if (manual) onChange();
        close();
      }} />
    </DialogButtons>}>
      <View style={styles.modeBox} accessibilityLabel={t('Режим расчёта выхода')}>
        <View style={styles.modePad}><RadioRow checked={!manualDraft} label="По составу" onPress={() => setManualDraft(false)}
          description={calculated ? recipeQuantity(calculated.amount, unitLabel(calculated.unit))
            : approximate ? '≈ ' + recipeQuantity(approximate.amount, unitLabel(approximate.unit)) : 'По нетто ингредиентов'} /></View>
        <View style={[styles.modePad, styles.modeDivider]}><RadioRow checked={manualDraft} label="Указать вручную"
          description="Фактический выход одной порции" onPress={() => setManualDraft(true)} /></View>
      </View>
      {manualDraft ? <Labeled label="Фактический выход одной порции">
        <View style={styles.inline}>
          <TextInput style={[styles.input, styles.flex]} autoFocus keyboardType="decimal-pad" value={input} onChangeText={setInput} />
          <View style={styles.unitSelect}><Select title="Ед. измерения выхода" value={unit} onChange={setUnit} options={unitLabelOptions(unit)} /></View>
        </View>
      </Labeled> : null}
      {approximate ? <Text style={styles.secondary} translate>Сейчас 1 мл считается как 1 г — укажите фактический выход для точности.</Text> : null}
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
  // PWA 11f21340: a Switch with its label on the right, the label muted while it cannot be changed.
  return <Switch accessibilityLabel={label} checked={checked} onChange={onChange} disabled={disabled}>
    <Text style={[styles.text, disabled && { color: colors.textMuted }]} translate>{label}</Text>
  </Switch>;
}

function PriceInput({ label, value, onChange, disabled }: { label: string; value: string; onChange: (price: string) => void; disabled?: boolean }) {
  return <UnitInput unit="с" accessibilityLabel={label} value={value} editable={!disabled} onChangeText={onChange} />;
}

/** PWA ProductFormatOption: «Без модификаций (один вид товара)» on one line. */
function FormatOption({ checked, label, description, disabled, onPress }: {
  checked: boolean; label: string; description: string; disabled?: boolean; onPress: () => void;
}) {
  const t = useT();
  return <FastPressable accessibilityRole="radio" accessibilityLabel={t(label)} accessibilityHint={t(description)} accessibilityState={{ checked, disabled: !!disabled }}
    disabled={disabled} onPress={onPress} style={[styles.formatOption, disabled && styles.formatOff]}>
    <View style={[styles.radio, checked && styles.radioOn]}>{checked ? <View style={styles.radioDot} /> : null}</View>
    <Text style={[styles.text, styles.flex]}>{t(label)} <Text style={styles.formatHint}>({t(description)})</Text></Text>
  </FastPressable>;
}

function VariantCard({ value, index, count, disabled, unitLocked, priceDetails, onChange, onMove, onRemove }: {
  value: VariantDraft; index: number; count: number; disabled: boolean; unitLocked: boolean;
  priceDetails?: (total: React.ReactNode) => React.ReactNode;
  onChange: (value: Partial<VariantDraft>) => void; onMove: (direction: -1 | 1) => void; onRemove: () => void;
}) {
  const t = useT();
  const caption = value.name || t('Вариант') + ' ' + (index + 1);
  const total = <PriceInput label={t('Цена') + ' ' + caption} value={value.price} disabled={disabled} onChange={(price) => onChange({ price })} />;
  return <View style={styles.variantCard}>
    <View style={styles.variantHead}>
      <Text style={[styles.label, styles.flex]} translate>Название</Text>
      <FastPressable accessibilityRole="button" accessibilityLabel={t('Поднять') + ' ' + caption} disabled={disabled || index === 0} onPress={() => onMove(-1)} style={styles.arrow}>
        <Text style={[styles.text, (disabled || index === 0) && styles.disabledText]}>↑</Text></FastPressable>
      <FastPressable accessibilityRole="button" accessibilityLabel={t('Опустить') + ' ' + caption} disabled={disabled || index === count - 1} onPress={() => onMove(1)} style={styles.arrow}>
        <Text style={[styles.text, (disabled || index === count - 1) && styles.disabledText]}>↓</Text></FastPressable>
      <FastPressable accessibilityRole="button" accessibilityLabel={t('Удалить модификацию') + ' «' + caption + '»'} disabled={disabled} onPress={onRemove} style={styles.arrow}>
        <Text style={styles.dangerSm} translate>Удалить модификацию</Text></FastPressable>
    </View>
    <TextInput style={styles.input} accessibilityLabel={t('Название варианта')} value={value.name} maxLength={80} editable={!disabled} onChangeText={(name) => onChange({ name })} />
    <View style={styles.variantFields}>
      {!priceDetails ? <Labeled label="Итого" style={styles.variantTotal}>{total}</Labeled> : null}
      <Labeled label="Единица учёта" style={styles.variantUnit}><Select title={t('Единица учёта') + ' ' + caption} value={value.unit}
        disabled={disabled || unitLocked} onChange={(unit) => onChange({ unit })} options={unitLabelOptions(value.unit)} /></Labeled>
    </View>
    {priceDetails ? priceDetails(total) : null}
  </View>;
}

/**
 * Cost, markup and margin of one product modification: each one is priced from its own stock item.
 * The one that takes the product's stock item is priced from it right away, before it is saved.
 */
function GoodsVariantPrice({ context, variant, takesProductStock, weightedPriceBase, showCosts, vatEnabled, editable, total, onPriceChange }: {
  context: Omit<RecipePreviewInput, 'price' | 'items'>; variant: VariantDraft; takesProductStock: boolean; weightedPriceBase?: number;
  showCosts: boolean; vatEnabled: boolean; editable: boolean; total: React.ReactNode; onPriceChange: (price: string) => void;
}) {
  const pending = !variant.id && !takesProductStock;
  const preview = useRecipePreview(pending ? null : {
    ...context, variantId: variant.id, price: salePrice(variant.price) ?? 0, weightedPriceBase, items: [],
  });
  return <ProductPriceDetails preview={preview} showCosts={showCosts} bindingPending={pending} vatEnabled={vatEnabled}
    editable={editable} total={total} displayLabel="Итого" onPriceChange={onPriceChange} />;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  page: { padding: spacing.lg, gap: spacing.xl, paddingBottom: 64 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  section: { gap: spacing.md },
  bordered: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.lg },
  stack: { gap: spacing.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  wrapTight: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6 },
  stackSm: { gap: spacing.sm },
  scope: { gap: spacing.sm, marginTop: spacing.xs },
  goodsUnit: { maxWidth: 168 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  // PWA .poster-goods-variant-fields: 114 px for the total, up to 168 px for the unit.
  variantFields: { flexDirection: 'row', gap: 12 },
  variantTotal: { width: 114, minWidth: 0 },
  variantUnit: { flex: 1, minWidth: 0, maxWidth: 168 },
  print: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1,
    borderColor: colors.border, borderRadius: 5 },
  printOff: { opacity: 0.55 },
  formRow: { gap: 6 },
  formRowWide: { flexDirection: 'row', gap: 20 },
  label: { fontSize: 14, color: colors.textPrimary },
  labelWide: { width: 146, paddingTop: 10 },
  field: { gap: 6, minWidth: 140 },
  input: { minHeight: 40, borderWidth: 1, borderColor: colors.border, borderRadius: 4, paddingHorizontal: 11,
    fontSize: fontSize.sm, color: colors.textPrimary, backgroundColor: colors.white },
  invalid: { borderColor: colors.danger },
  narrow: { width: 128 },
  textarea: { minHeight: 80, paddingTop: 10, textAlignVertical: 'top' },
  priceRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 31, rowGap: 8 },
  priceBox: { width: 137 },
  priceNote: { paddingVertical: 10 },
  costVariant: { maxWidth: 384 },
  toggles: { minWidth: 200, flexGrow: 1, gap: 10, paddingTop: 4 },
  hint: { marginTop: 6, fontSize: 13, lineHeight: 18, color: colors.textMuted },
  textareaShort: { minHeight: 56, paddingTop: 10, textAlignVertical: 'top' },
  duration: { flexDirection: 'row', columnGap: 24, width: '100%', maxWidth: 304 },
  weighted: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.sm, borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: spacing.md },
  modeBox: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  modeDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  modePad: { paddingHorizontal: spacing.lg, paddingVertical: 4 },
  // PWA .poster-goods-mode: a plain grey panel for each format, without an outer border.
  modes: { gap: spacing.sm },
  mode: { borderRadius: 4, backgroundColor: colors.background },
  goodsBody: { gap: 12, paddingTop: 4, paddingHorizontal: 12, paddingBottom: 14 },
  goodsBodyPhone: { paddingHorizontal: 10, paddingBottom: 12 },
  formatOption: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6 },
  formatOff: { opacity: 0.58 },
  formatHint: { fontSize: 12, color: colors.textMuted },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.white },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  variantCard: { gap: spacing.sm, paddingTop: 4, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  variantHead: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  arrow: { minHeight: 32, paddingHorizontal: 8, justifyContent: 'center' },
  subheading: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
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
  more: { alignSelf: 'flex-start', minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 4 },
  moreText: { fontSize: 14, fontWeight: '700', color: colors.primary },
  ghost: { minHeight: 40, paddingHorizontal: 8, justifyContent: 'center' },
  ghostTight: { minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start' },
  outputValue: { color: colors.primary, textDecorationLine: 'underline' },
  footer: { gap: spacing.sm },
  saveButton: { minWidth: 128 },
  text: { fontSize: 14, color: colors.textPrimary },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  muted: { fontSize: 12, color: colors.textMuted },
  link: { fontSize: 14, color: colors.primary },
  dangerSm: { fontSize: 12, color: colors.danger },
  error: { fontSize: 14, color: colors.danger },
  disabledText: { opacity: 0.4 },
});
