import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Select } from '@/components/Select';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { Switch } from '@/components/Switch';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { api, apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { printReport } from '@/lib/report-output';
import { usePermissions } from '@/hooks/usePermissions';
import { useNotifications } from '@/store/notifications';
import { routingOptions, usePreparationStations } from '@/features/kitchen/stations';
import { useAdminCategories, useCategoryMutations, type AdminDish, type MenuCategoryInput } from '../api';
import { IconPrinter } from '../components/icons';
import { dishTaxInput, dishTaxValue, effectiveMenuTaxId, MenuTaxSelect } from '../../settings/MenuTaxSelect';
import { useMenuTaxOptions } from '../../settings/taxes-api';
import { useVatEnabled } from '../../settings/api';
import { useIngredients, type Ingredient, type Recipe, type RecipeMetadata } from './warehouse/api';
import { EditorPage } from './warehouse/EditorPage';
import { RecipeDraftFields } from './warehouse/RecipeDraftFields';
import {
  recipeDraftPayload, recipeDraftRows, recipePreviewItems, recipeQuantity, scaleRecipeDraftRows, validRecipeRows, type RecipeDraftRow,
} from './warehouse/recipe-draft-values';
import { RecipeCostSummary } from './warehouse/RecipeCostSummary';
import { RecipeBatchPanel } from './warehouse/RecipeBatchPreview';
import { useRecipePreview, type RecipePreview, type RecipePreviewInput } from './warehouse/recipe-preview-api';
import { DEFAULT_PORTION_SET_NAME, ModifierDraftFields, modifierDraftError, modifierPayload, portionRecipeId,
  type ModifierDraft, type PortionRecipeMode } from './warehouse/ModifierDraftFields';
import { normalizeUnitLabel, unitLabel, unitLabelOptions } from './warehouse/units';
import { useWarehousePolicy } from './warehouse/settings-api';
import { MenuOrderSourceFields } from './MenuOrderSourceFields';
import { changedSourcePrices, changedSourceRules, priceDrafts, ruleDrafts, validSourcePrice, type PriceDrafts, type StoredSourcePrice, type StoredSourceRule } from './menu-order-source-prices';
import { salePrice } from './menu-sale-price';
import { WorkspaceHeaderActions } from './WorkspaceHeader';
import { MenuEntryPhoto } from './MenuEntryPhoto';
import { ProductFormatOption, ProductPriceDetails } from './MenuProductPrice';
import { MenuCategoryFields, useMenuCategoryDraft } from './MenuCategoryFields';
import { menuCategoryOptions } from '@/lib/menu-category-scope';
import { scrollToStart } from '@/lib/scroll';
import { returningVariantId, stockHeirKey } from './menu-goods-stock';
import './recipe-poster-form.css';
import './menu-goods-poster.css';

type MenuEntry = {
  dish: Omit<AdminDish, 'variants'> & {
    sourceRules?: StoredSourceRule[];
    variants: (AdminDish['variants'][number] & { stockIngredientId?: string | null; sourcePrices?: StoredSourcePrice[] })[];
  };
  recipe: Recipe;
  modifiers: ModifierDraft;
};

type VariantDraft = {
  key: string;
  id?: string;
  name: string;
  price: string;
  unit: string;
  ownRecipe?: VariantRecipeDraft | null;
  sourcePrices?: PriceDrafts;
};

type VariantRecipeDraft = { rows: RecipeDraftRow[]; metadata: RecipeMetadata };

const emptyModifiers: ModifierDraft = { allowIngredientExclusions: false, groups: [] };
const maxRecipePortions = 10_000;
const addCategoryOption = { value: '__new_category__', label: 'Добавить новую категорию…', alwaysVisible: true };
const mainScreen = { value: '__main_screen__', label: 'Главный экран' };

function validPortionCount(count: number) {
  return Number.isSafeInteger(count) && count >= 1 && count <= maxRecipePortions;
}

function newVariant(): VariantDraft {
  return { key: crypto.randomUUID(), name: '', price: '', unit: 'шт' };
}

export function MenuEntryPage({ id, kind, categoryId, onClose, initialTab = 'main', initialVariantId, copy = false }: {
  id?: string;
  kind: 'goods' | 'recipe';
  categoryId?: string;
  onClose: () => void;
  initialTab?: 'main' | 'recipe';
  initialVariantId?: string;
  copy?: boolean;
}) {
  const [next, setNext] = useState<{ count: number; categoryId: string }>();
  const query = useQuery({
    queryKey: ['admin', 'menu-entry', id],
    enabled: !!id,
    queryFn: () => api.get<MenuEntry>('/admin/menu/entries/' + id).then((response) => response.data),
  });
  if (id && query.isPending) {
    return <EditorPage title="Загрузка позиции" onClose={onClose}><Spinner /></EditorPage>;
  }
  if (id && query.isError) {
    return <EditorPage title="Позиция меню" onClose={onClose}>
      <p role="alert" className="text-danger">{apiError(query.error)}</p>
      <button type="button" className="btn-secondary btn-md mt-4" onClick={() => query.refetch()}>Повторить</button>
    </EditorPage>;
  }
  return <MenuEntryForm key={next?.count ?? `${id ?? 'new'}:${copy}`} incoming={next ? undefined : query.data} kind={kind}
    copy={copy && !next}
    categoryId={next?.categoryId ?? categoryId} onClose={onClose} initialTab={initialTab} initialVariantId={initialVariantId}
    onCreateAnother={(selectedCategory) => setNext((current) => ({ count: (current?.count ?? 0) + 1, categoryId: selectedCategory }))} />;
}

function MenuEntryForm({ incoming, kind, categoryId, onClose, initialTab, initialVariantId, copy, onCreateAnother }: {
  incoming?: MenuEntry;
  kind: 'goods' | 'recipe';
  categoryId?: string;
  onClose: () => void;
  initialTab: 'main' | 'recipe';
  initialVariantId?: string;
  copy: boolean;
  onCreateAnother: (categoryId: string) => void;
}) {
  // The loaded version belongs to the current draft even if the query refreshes in the background.
  const [initial] = useState(incoming);
  const source = initial?.dish;
  const dish = copy ? undefined : source;
  const catalogKind = source?.catalogKind ?? kind;
  const isGoods = catalogKind === 'goods';
  const title = copy ? (isGoods ? 'Копирование товара' : 'Копирование тех. карты') : dish ? (isGoods ? 'Редактирование товара' : 'Редактирование тех. карты')
    : (isGoods ? 'Добавление товара' : 'Добавление тех. карты');
  const categories = useAdminCategories().data ?? [];
  const menuTaxes = useMenuTaxOptions();
  const vatEnabled = useVatEnabled();
  const { create: createCategory } = useCategoryMutations();
  const stations = usePreparationStations().data ?? [];
  const { can, canEditSection } = usePermissions();
  const canEdit = can('actions.editMenu');
  const canRecipe = can('actions.warehouseRecipes');
  const canCosts = can('actions.warehouseCosts');
  const canWarehouse = can('sections.warehouse');
  const warehousePolicy = useWarehousePolicy(canWarehouse && !isGoods && canRecipe);
  const productionEnabled = warehousePolicy.data?.warehouseProductionEnabled || warehousePolicy.data?.productionInUse;
  const stockQuery = useIngredients('', undefined, canWarehouse && !isGoods && canRecipe && !!productionEnabled);
  const stock = stockQuery.data;
  const qc = useQueryClient();
  const push = useNotifications((state) => state.push);
  const [requestKey] = useState(() => crypto.randomUUID());
  const formId = useId();
  const startRef = useRef<HTMLFieldSetElement>(null);
  const recipeRef = useRef<HTMLFieldSetElement>(null);
  const recipeScopePickerRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDetailsElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const draggedVariant = useRef<number | null>(null);
  const [tax, setTax] = useState(() => dishTaxValue(source));
  const [minutes, setMinutes] = useState(() => source?.cookingTime == null ? '' : String(source.cookingTime));
  const [seconds, setSeconds] = useState(() => source?.cookingTimeSeconds ? String(source.cookingTimeSeconds) : '');
  const [form, setForm] = useState(() => ({
    name: source?.name ?? '',
    categoryId: (source?.categoryId ?? categoryId) || mainScreen.value,
    price: source ? String(Number(source.price)) : '0',
    description: source?.description ?? '',
    sourceRules: ruleDrafts(source?.sourceRules),
    voiceName: source?.voiceName ?? '',
    prepStation: source ? source.prepStation ?? '' : 'none',
    imageUrl: source?.imageUrl ?? '',
    isAvailable: copy ? false : source?.isAvailable ?? true,
    isWeighted: source?.isWeighted ?? false,
    excludeFromDiscounts: source?.excludeFromDiscounts ?? false,
    weightedMeasure: source?.weightedMeasure ?? 'weight',
    weightedPriceBase: source?.weightedPriceBase ?? 100,
    unit: normalizeUnitLabel(source?.unit),
  }));
  const { sourceRules } = form;
  const [variants, setVariants] = useState<VariantDraft[]>(() => (source?.variants ?? []).map((variant) => {
    const ownRecipe = initial?.recipe.variantRecipes?.[variant.id];
    return {
      key: variant.id, id: copy ? undefined : variant.id, name: variant.name,
      sourcePrices: priceDrafts(variant.sourcePrices),
      price: String(Number(variant.price)), unit: normalizeUnitLabel(variant.unit),
      ownRecipe: ownRecipe && { rows: recipeDraftRows(ownRecipe.items, copy), metadata: ownRecipe.metadata },
    };
  }));
  const [withVariants, setWithVariants] = useState(variants.length > 0);
  const activeVariants = !isGoods || withVariants ? variants : [];
  const [costVariantKey, setCostVariantKey] = useState<string | null>(() => initialVariantId ??
    (initial?.recipe.items.length === 0 ? variants.find(({ ownRecipe }) => ownRecipe)?.key ?? null : null));
  const [metadata, setMetadata] = useState<RecipeMetadata>(() => initial?.recipe.metadata ?? {});
  const savedPortions = initial?.recipe.metadata?.recipePortions ?? 1;
  const [recipePortions, setRecipePortions] = useState(validPortionCount(savedPortions) ? savedPortions : 1);
  const [inputPortions, setInputPortions] = useState(1);
  const [rows, setRows] = useState(() => recipeDraftRows(initial?.recipe.items ?? [], copy));
  const [basisOpen, setBasisOpen] = useState(false);
  const savedStockId = copy ? '' : initial?.recipe.stockIngredientId ?? '';
  const [producedStockId, setProducedStockId] = useState(savedStockId);
  const producedStock = stock?.find((item) => item.id === producedStockId && item.isPrepared);
  const canBindProducedStock = !!productionEnabled && !isGoods && canWarehouse && canRecipe
    && (!savedStockId || !!stock?.find((item) => item.id === savedStockId && item.isPrepared));
  const [initialModifiers] = useState<ModifierDraft>(() => {
    const { allowIngredientExclusions, excludableIngredientIds, groups } = initial?.modifiers ?? emptyModifiers;
    return { allowIngredientExclusions, excludableIngredientIds, groups: copy ? groups.map(({ id: _id, version: _version, usedBy: _usedBy, attach: _attach, options, ...group }) => ({
      ...group, options: options.map(({ id: _id, ...option }) => option),
    })) : groups };
  });
  const [modifiers, setModifiers] = useState(initialModifiers);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [categoryFormOpen, setCategoryFormOpen] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const categoryPickerRef = useRef<HTMLDivElement>(null);
  const categorySubmission = useRef(false);
  const categorySaving = createCategory.isPending;
  const [batchOpen, setBatchOpen] = useState(false);
  const [variantEditor, setVariantEditor] = useState<VariantDraft>();
  // Own tech cards of portions are edited on the page, under the list of portions; saved ones start folded.
  const [openPortionRecipes, setOpenPortionRecipes] = useState<readonly string[]>([]);
  const [savedOwnRecipes] = useState(() => new Set(variants.flatMap(({ key, ownRecipe }) => ownRecipe ? [key] : [])));
  const shelvedRecipes = useRef(new Map<string, VariantRecipeDraft>());
  const submission = useRef(false);
  const snapshot = JSON.stringify([
    form, minutes, seconds, tax, activeVariants, withVariants, scaleRecipeDraftRows(rows, inputPortions, 1), metadata, modifiers, recipePortions, producedStockId,
  ]);
  const [baseline] = useState(snapshot);
  const { markSaved } = useEditorDirty(snapshot !== baseline || pending || categorySaving);
  const busy = pending || photoBusy;
  const weightedLocked = !!dish && isGoods && (!!dish.stockIngredientId || !!dish.hasDirectStock);
  const smallUnit = form.weightedMeasure === 'weight' ? 'г' : 'мл';
  const largeUnit = form.weightedMeasure === 'weight' ? 'кг' : 'л';
  const weightedPriceUnits = [1, 100, 1000].map((amount) => ({
    value: String(amount), label: amount === 1000 ? '1 ' + largeUnit : amount + ' ' + smallUnit,
  }));
  const priceBasis = weightedPriceUnits.find((unit) => unit.value === String(form.weightedPriceBase))?.label;
  const hasStockBinding = !isGoods && !!producedStockId;
  const canChooseRecipeScope = !isGoods && canRecipe && !hasStockBinding && !dish?.isSet && activeVariants.length > 0;
  const boundVariantIds = new Set(initial?.dish.variants.flatMap(({ id, stockIngredientId }) => stockIngredientId ? [id] : []));
  const variantScopes = activeVariants.map((variant, index) => {
    const name = variant.name.trim() || `Вариант ${index + 1}`;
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
  const recipeIngredientIds = new Set([...rows, ...activeVariants.flatMap((variant) => variant.ownRecipe?.rows ?? [])]
    .map(({ ingredientId }) => ingredientId));
  const previewPrice = salePrice(costVariant?.price ?? form.price);
  const heirKey = isGoods && withVariants ? stockHeirKey(dish, activeVariants) : undefined;
  const returningId = isGoods && !withVariants ? returningVariantId(dish) : undefined;
  const goodsBindingPending = isGoods && (!!costVariant && !costVariant.id && costVariant.key !== heirKey
    || !withVariants && !dish?.stockIngredientId && !returningId);
  const previewContext = canWarehouse && form.categoryId ? {
      dishId: dish?.id,
      categoryId: form.categoryId,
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

  useLayoutEffect(() => {
    if (initialTab === 'recipe' && canRecipe && !isGoods) {
      scrollToStart(recipeRef.current);
      return;
    }
    scrollToStart(startRef.current);
    if (canEdit) nameRef.current?.focus({ preventScroll: true });
  }, [initialTab, canEdit, canRecipe, isGoods]);

  function patch(value: Partial<typeof form>) {
    setForm((current) => ({ ...current, ...value }));
  }

  function focusMain() {
    scrollToStart(startRef.current);
  }

  function closeCategoryForm() {
    setCategoryFormOpen(false);
    setCategoryError('');
    requestAnimationFrame(() => categoryPickerRef.current?.querySelector('button')?.focus({ preventScroll: true }));
  }

  async function addCategory(fields: MenuCategoryInput) {
    if (!canEdit || categorySubmission.current) return;
    categorySubmission.current = true;
    setCategoryError('');
    try {
      const category = await createCategory.mutateAsync(fields);
      patch({ categoryId: category.id });
      setError('');
      closeCategoryForm();
    } catch (failure) {
      setCategoryError(apiError(failure));
    } finally {
      categorySubmission.current = false;
    }
  }

  async function save(createAnother = false) {
    if (submission.current || photoBusy || categoryFormOpen || !canEdit) return;
    setError('');
    if (!form.name.trim() || !form.categoryId) {
      focusMain();
      setError(!form.name.trim() ? 'Поле «Название» обязательно для заполнения.' : 'Выберите категорию.');
      return;
    }
    // A copy keeps the original name; it is saved only once the name is changed, so cards are not duplicated.
    if (copy && source && form.name.trim().toLocaleLowerCase('ru') === source.name.trim().toLocaleLowerCase('ru')) {
      focusMain();
      nameRef.current?.focus();
      setError(isGoods
        ? `Товар с названием «${source.name}» уже существует. Чтобы товары не дублировались, измените название.`
        : `Тех. карта с названием «${source.name}» уже существует. Чтобы тех. карты не дублировались, измените название.`);
      return;
    }
    if (isGoods && withVariants && !activeVariants.length) {
      setError('Добавьте хотя бы один вариант товара или выберите одну позицию.');
      return;
    }
    const durationMinutes = Number(minutes);
    const durationSeconds = Number(seconds);
    const invalidMinutes = !Number.isInteger(durationMinutes) || durationMinutes < 0 || durationMinutes > 32767;
    const invalidSeconds = !Number.isInteger(durationSeconds) || durationSeconds < 0 || durationSeconds > 59;
    if (!isGoods && (invalidMinutes || invalidSeconds)) {
      if (moreRef.current) moreRef.current.open = true;
      document.getElementById(formId + (invalidMinutes ? '-cook-min' : '-cook-sec'))?.focus();
      setError(invalidMinutes ? 'Введите целое количество минут от 0 до 32 767.' : 'Введите целое количество секунд от 0 до 59.');
      return;
    }
    const modifierError = canRecipe && !isGoods ? modifierDraftError(modifiers) : '';
    if (modifierError) {
      setError(modifierError);
      return;
    }
    // Rows added to the portion set and left empty are dropped, as Poster drops empty modifier rows.
    const filledVariants = activeVariants.filter((variant) => variant.id || variant.name.trim() || variant.price.trim() || variant.ownRecipe);
    const price = salePrice(form.price);
    if (!filledVariants.length && price === null) {
      setError('Укажите цену продажи с точностью до двух знаков после запятой.');
      return;
    }
    if (Object.values(sourceRules).some((rule) => !validSourcePrice(rule.price))
      || filledVariants.some((variant) => Object.values(variant.sourcePrices ?? {}).some((price) => !validSourcePrice(price)))) {
      setError('Укажите цену источника с точностью до двух знаков после запятой.');
      return;
    }
    const pricedVariants = filledVariants.map(({ key, id, name, price, unit, ownRecipe, sourcePrices }) => ({
      sourcePrices: changedSourcePrices(sourcePrices ?? {}, priceDrafts(dish?.variants.find((variant) => variant.id === id)?.sourcePrices)),
      id, clientKey: key, name: name.trim(), price: salePrice(price) ?? 0, unit,
      ...(canRecipe && !isGoods && ownRecipe !== undefined && { ownRecipe: ownRecipe && {
        items: recipeDraftPayload(ownRecipe.rows), metadata: ownRecipe.metadata,
      } }),
    }));
    if (pricedVariants.some((variant) => !variant.name || variant.name.length > 80 || variant.price <= 0)) {
      setError('Укажите название и цену больше нуля для каждого варианта. В цене допускаются два знака после запятой.');
      return;
    }
    const invalidVariant = filledVariants.find(({ ownRecipe }) => ownRecipe &&
      (!ownRecipe.rows.length || !validRecipeRows(ownRecipe.rows)));
    if (canRecipe && invalidVariant) {
      showPortionRecipe(invalidVariant.key);
      setError('Проверьте состав варианта «' + invalidVariant.name + '».');
      return;
    }
    if (canRecipe && !isGoods && !validRows) {
      scrollToStart(recipeRef.current);
      setError('Проверьте количество и этапы обработки. Для расчёта от нетто нужен положительный выход.');
      return;
    }
    submission.current = true;
    setPending(true);
    try {
      const payload = modifierPayload(modifiers);
      const modifiersToSave = { ...payload, excludableIngredientIds: payload.excludableIngredientIds
        ?.filter((ingredientId) => recipeIngredientIds.has(ingredientId)) ?? payload.excludableIngredientIds };
      const body = {
        catalogKind, requestKey, expectedVersion: copy ? undefined : initial?.recipe.version,
        dish: {
          ...form,
          ...(!isGoods && { cookingTime: minutes ? durationMinutes : null, cookingTimeSeconds: durationSeconds }),
          ...(tax !== dishTaxValue(dish) ? dishTaxInput(tax) : {}),
          sourceRules: changedSourceRules(sourceRules, ruleDrafts(dish?.sourceRules)),
          name: form.name.trim(),
          price: price ?? 0,
          prepStation: form.prepStation || null,
          variants: pricedVariants,
        },
        ...(canRecipe && !isGoods ? {
          recipe: {
            items: recipeDraftPayload(rows).map((row) => ({
              ...row,
              variantAmounts: Object.fromEntries(Object.entries(row.variantAmounts ?? {})
                .filter(([id]) => filledVariants.some((variant) => (variant.id ?? variant.key) === id))),
            })),
            metadata: dish?.isSet ? metadata : { ...metadata, recipePortions },
            ...(!dish?.isSet && { inputPortions }),
            ...(producedStockId !== savedStockId || (producedStock && (form.isWeighted !== dish?.isWeighted ||
              form.weightedMeasure !== dish?.weightedMeasure || form.weightedPriceBase !== dish?.weightedPriceBase))
              ? { producedStockIngredientId: producedStockId || null } : {}),
          },
          ...(JSON.stringify(modifiersToSave) !== JSON.stringify(modifierPayload(copy ? emptyModifiers : initialModifiers))
            ? { modifiers: modifiersToSave } : {}),
        } : {}),
      };
      if (dish) await api.put('/admin/menu/entries/' + dish.id, body);
      else await api.post('/admin/menu/entries', body);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin'] }),
        qc.invalidateQueries({ queryKey: ['menu'] }),
      ]);
      push({ message: isGoods ? 'Товар сохранён' : 'Блюдо сохранено', type: 'success', at: new Date().toISOString() });
      markSaved();
      if (createAnother && !dish) onCreateAnother(form.categoryId);
      else onClose();
    } catch (failure) {
      const message = apiError(failure);
      setError(message);
      push({ message, type: 'error', at: new Date().toISOString() });
    } finally {
      submission.current = false;
      setPending(false);
    }
  }

  function addVariant(price = '') {
    const variant = { ...newVariant(), price };
    setVariants((current) => [...current, isGoods ? { ...variant, unit: form.unit } : variant]);
  }

  function changeVariant(key: string, value: Partial<VariantDraft>) {
    setVariants((current) => current.map((variant) => variant.key === key ? { ...variant, ...value } : variant));
  }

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
    requestAnimationFrame(() => scrollToStart(document.getElementById(portionRecipeId(key))));
  }

  function printRecipe() {
    if (!preview.data?.items.length || preview.pending) return;
    const details = preview.data;
    const duration = [Number(minutes) ? `${Number(minutes)} мин` : '', Number(seconds) ? `${Number(seconds)} сек` : ''].filter(Boolean).join(' ');
    const time = duration ? `Время приготовления — ${duration}` : '';
    const caption = [costVariant?.name ?? (canChooseRecipeScope ? 'Общий состав' : ''), time, details.output
      ? 'Выход порции — ' + recipeQuantity(details.output.amount, unitLabel(details.output.unit)) : 'Выход порции не рассчитан']
      .filter(Boolean).join(' · ');
    const printed = printReport(form.name.trim() || 'Техкарта', caption, ['Ингредиент / полуфабрикат', 'Брутто', 'Нетто', 'Склад'],
      details.items.map((item) => [item.name, recipeQuantity(item.amount, unitLabel(item.amountUnit)),
        item.netWeightGrams != null ? recipeQuantity(item.netWeightGrams, 'г')
          : item.netAmount == null ? 'Не рассчитано' : recipeQuantity(item.netAmount, unitLabel(item.amountUnit)),
        item.warehouseName ?? 'По цеху']), { title: 'Процесс приготовления', text: previewMetadata.instructions ?? '' });
    setError(printed ? '' : 'Разрешите открытие окна печати в браузере.');
  }

  const priceLabel = priceBasis && form.isWeighted ? 'Цена за ' + priceBasis : 'Цена';
  const priceInput = <PriceInput label={priceLabel} value={form.price} disabled={!canEdit || busy} segmented
    onChange={(price) => patch({ price })} />;
  const costSummary = goodsBindingPending
    ? <p className="text-sm text-text-secondary">Складская привязка появится после сохранения.</p>
    : <RecipeCostSummary preview={preview} showCosts={canWarehouse && canCosts} showPriceMetrics={previewPrice != null && (!activeVariants.length || !!costVariant)}
      showError={isGoods || hasStockBinding || stockVariantView || !!dish?.isSet || !canRecipe} />;
  const priceMetrics = !isGoods && !canChooseRecipeScope && (activeVariants.length > 0 || canWarehouse && (canCosts || preview.data?.stockItem))
    && <div className="min-w-0 space-y-3">
    {activeVariants.length > 0 && <div className="max-w-sm">
      <Select ariaLabel={canCosts ? 'Вариант для расчёта себестоимости' : 'Вариант техкарты'}
        className="h-10 w-full" value={costVariant?.key ?? ''} onChange={setCostVariantKey}
        options={[{ value: '', label: 'Вся техкарта' },
          ...variantScopes.map(({ variant, name }) => ({ value: variant.key, label: name }))]} />
    </div>}
    {costSummary}
  </div>;
  const recipeScopeControls = canChooseRecipeScope && <div className="mt-3 min-w-0 space-y-2 text-sm">
    <div ref={recipeScopePickerRef} className="max-w-sm">
      <Select ariaLabel="Состав для просмотра" className="h-9 w-full" value={costVariant?.key ?? ''} onChange={setCostVariantKey}
        options={[{ value: '', label: 'Общий состав' }, ...variantScopes.map(({ variant, name, mode }) => ({
          value: variant.key, label: `${name} · ${mode === 'own' ? 'своя техкарта' : mode === 'stock' ? 'складская привязка' : 'общий состав'}`,
        }))]} />
    </div>
    <p className="break-words text-text-secondary" aria-live="polite">
      {selectedScope?.mode === 'own'
        ? `Это отдельный состав порции «${selectedScope.name}».`
        : selectedScope?.mode === 'stock'
          ? `Для порции «${selectedScope.name}» списывается привязанный складской остаток.`
          : selectedScope
            ? `Порция «${selectedScope.name}» использует общий состав. Здесь показан расчёт для этой порции.`
            : commonScopes.length > 0
              ? <>Используют общий состав: {commonScopes.map(({ name }) => `«${name}»`).join(', ')}.
                {variantScopes.length > commonScopes.length && ' Изменения затронут только эти порции.'}</>
              : 'Сейчас ни одна порция не использует общий состав.'}
    </p>
    {selectedScope && selectedScope.mode !== 'stock' && canEdit && <div className="flex flex-wrap items-center gap-x-4">
      {selectedScope.mode === 'common' && <button type="button" className="recipe-link min-h-8"
        onClick={() => {
          setCostVariantKey('');
          recipeScopePickerRef.current?.querySelector('button')?.focus({ preventScroll: true });
        }}>Перейти к общему составу</button>}
      <button type="button" className="recipe-link min-h-8"
        onClick={() => showPortionRecipe(selectedScope.variant.key)}>
        {selectedScope.mode === 'own' ? 'Изменить' : 'Настроить'} техкарту порции «{selectedScope.name}»
      </button>
    </div>}
    {(selectedScope?.mode === 'stock' && preview.data?.stockItem || canWarehouse && canCosts) && <div className="space-y-1">
      {selectedScope && <p className="font-medium">Расчёт для порции «{selectedScope.name}»{previewPrice != null && <> · {money(previewPrice)}</>}</p>}
      {!selectedScope && <p className="font-medium">Расчёт по общему составу</p>}
      {costSummary}
    </div>}
  </div>;
  const outputDetails = <RecipeOutput preview={preview.data} pending={preview.pending} metadata={previewMetadata}
    manualApplies={!hasVariantNorms} editable={canEdit && !busy && !costVariant}
    onChange={(outputQuantity, outputUnit) => setMetadata((current) => ({ ...current, outputQuantity, outputUnit }))} />;
  const descriptionField = <FormRow label="Описание" htmlFor={formId + '-description'}>
    <textarea id={formId + '-description'} className={'input py-2 ' + (isGoods ? 'min-h-20' : 'min-h-14')}
      value={form.description} maxLength={300}
      onChange={(event) => patch({ description: event.target.value })} />
  </FormRow>;
  const categoryTaxId = categories.find((category) => category.id === form.categoryId)?.taxId;
  const currentTaxId = effectiveMenuTaxId({ ...dishTaxInput(tax), category: { taxId: categoryTaxId } });
  const vatRate = vatEnabled ? menuTaxes.data?.find((tax) => tax.id === currentTaxId && tax.type === 'vat')?.rate : undefined;
  const productVariants = isGoods && withVariants && <div className="space-y-3">
    {activeVariants.map((variant, index) => <VariantCard key={variant.key} value={variant} index={index}
      count={activeVariants.length} disabled={!canEdit || busy} unitLocked={!!variant.id || variant.key === heirKey && variant.unit === form.unit}
      priceDetails={canWarehouse && previewContext ? (total) => <GoodsVariantPrice context={previewContext} variant={variant} takesProductStock={variant.key === heirKey}
        weightedPriceBase={form.isWeighted ? form.weightedPriceBase : undefined}
        showCosts={canCosts} vatEnabled={vatEnabled} editable={canEdit && !busy} total={total}
        onPriceChange={(price) => changeVariant(variant.key, { price })} /> : undefined}
      onChange={(value) => changeVariant(variant.key, value)}
      onMove={(direction) => moveVariant(index, index + direction)}
      onDragStart={canEdit && !busy ? () => { draggedVariant.current = index; } : undefined}
      onDragEnd={() => { draggedVariant.current = null; }}
      onDrop={() => {
        if (draggedVariant.current !== null) moveVariant(draggedVariant.current, index);
        draggedVariant.current = null;
      }}
      onRemove={() => setVariants((current) => current.filter((item) => item.key !== variant.key))} />)}
    <button type="button" className="recipe-link min-h-8" onClick={() => addVariant()}>+ Добавить модификацию</button>
  </div>;
  const taxField = <FormRow label="Налог">
    <MenuTaxSelect value={tax} onChange={setTax} inherit parentCategory={isGoods} disabled={!canEdit || busy}
      categoryTaxId={categoryTaxId} />
  </FormRow>;
  const showTaxWithMainFields = isGoods || !!source?.taxId || source?.taxExempt === true || !!menuTaxes.data?.length;
  const availabilityOption = (isGoods || dish || copy) && <Switch checked={form.isAvailable} onChange={(isAvailable) => patch({ isAvailable })}>
    Доступно для заказа
  </Switch>;
  const batchButton = !hasStockBinding && !dish?.isSet && <button type="button" className="btn-secondary btn-md"
    onClick={() => setBatchOpen(true)} disabled={busy || preview.pending || !preview.data?.items.length}>
    Рассчитать партию
  </button>;
  const sourceFields = <MenuOrderSourceFields rules={sourceRules} basePrice={form.price} priceBasis={form.isWeighted ? priceBasis : undefined}
    disabled={!canEdit || busy} variants={activeVariants} className="poster-techcard-source-fields"
    changeRule={(sourceId, update) => setForm((current) => ({ ...current, sourceRules: {
      ...current.sourceRules, [sourceId]: { ...(current.sourceRules[sourceId] ?? { visible: true, price: null }), ...update },
    } }))}
    changeVariantPrice={(key, sourceId, price) => setVariants((current) => current.map((variant) =>
      variant.key === key ? { ...variant, sourcePrices: { ...variant.sourcePrices, [sourceId]: price } } : variant))} />;

  function changeInputPortions(portions: number) {
    setRows((current) => scaleRecipeDraftRows(current, inputPortions, portions));
    setInputPortions(portions);
  }

  return (
    <EditorPage title={title} className={isGoods ? 'poster-techcard poster-goods-editor' : 'poster-techcard'}
      onClose={() => !busy && !categorySaving && onClose()} footer={
      <div className="poster-techcard-footer flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="poster-techcard-footer-actions flex flex-wrap gap-2">
          {canEdit && <button type="submit" form={formId} className="btn-primary btn-md min-w-32 font-semibold" disabled={busy || categoryFormOpen}>
            {pending ? <Spinner /> : 'Сохранить'}
          </button>}
          {canEdit && !dish && <button type="button" className="btn-secondary btn-md" onClick={() => void save(true)} disabled={busy || categoryFormOpen}>
            Сохранить и создать ещё
          </button>}
          <button type="button" className="btn-ghost btn-md" onClick={onClose} disabled={busy || categorySaving}>{canEdit ? 'Отмена' : 'Закрыть'}</button>
        </div>
        {error && <p role="alert" className="min-w-0 grow text-sm text-danger">{error}</p>}
      </div>
    }>
      {!isGoods && canRecipe && <WorkspaceHeaderActions>
        {!canEdit && batchButton}
        <button type="button" className="poster-techcard-print" onClick={printRecipe}
          disabled={busy || preview.pending || !preview.data?.items.length}>
          <IconPrinter aria-hidden="true" /> Распечатать
        </button>
      </WorkspaceHeaderActions>}
      <form id={formId} className="recipe-editor min-w-0 space-y-5 pt-1 sm:space-y-6 sm:pt-2" noValidate
        onSubmit={(event) => {
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          void save();
        }} data-catalogue-goods-form={isGoods || undefined}>
        <fieldset ref={startRef} disabled={!canEdit || busy} aria-label="Основные параметры"
          className="poster-techcard-top menu-entry-fields grid min-w-0 max-w-[40rem] scroll-mt-4 gap-4">
          {/* Как в Poster: одна колонка, подпись слева. */}
          <FormRow label="Название" htmlFor={formId + '-name'}>
            <input id={formId + '-name'} ref={nameRef} className="input" value={form.name} maxLength={120}
              onChange={(event) => patch({ name: event.target.value })}
              placeholder={isGoods ? undefined : 'Например, капучино'} required />
          </FormRow>
          <FormRow label="Категория">
            <div ref={categoryPickerRef}>
              <Select searchable ariaLabel="Категория" placeholder="Выберите категорию" className="h-11 w-full"
                value={categoryFormOpen ? addCategoryOption.value : form.categoryId.startsWith('menu-root:') ? mainScreen.value : form.categoryId} disabled={!canEdit || busy || categorySaving}
                onChange={(value) => {
                  if (value === addCategoryOption.value) setCategoryFormOpen(true);
                  else {
                    patch({ categoryId: value });
                    if (categoryFormOpen) closeCategoryForm();
                  }
                }}
                options={[mainScreen, ...menuCategoryOptions(categories), ...(canEdit ? [addCategoryOption] : [])]} />
            </div>
            {categoryFormOpen && <NewMenuCategoryFields disabled={busy || categorySaving} saving={categorySaving}
              error={categoryError} onSave={addCategory} onCancel={closeCategoryForm} />}
          </FormRow>
          <FormRow label="Цех приготовления" className="poster-techcard-station">
            <Select ariaLabel="Цех приготовления" className="h-11 w-full" value={form.prepStation} disabled={!canEdit || busy}
              onChange={(value) => patch({ prepStation: value })}
              options={[{ value: '', label: 'По категории' }, ...routingOptions(stations, form.prepStation)]} />
            {!isGoods && <p className="menu-entry-hint mt-1.5 text-[13px] leading-snug text-text-muted">
              Цех определяет, в какой очереди кухни появится заказ и с какого склада будут списаны ингредиенты.
            </p>}
          </FormRow>
          {showTaxWithMainFields && taxField}
          <FormRow label="Обложка" className="poster-techcard-photo">
            <MenuEntryPhoto name={form.name} imageUrl={form.imageUrl} loading={photoBusy} onBusy={setPhotoBusy}
              cover disabled={!canEdit || busy} onImage={(imageUrl) => patch({ imageUrl })} />
          </FormRow>
          <FormRow label="Опции">
            <div className="poster-techcard-options grid justify-items-start gap-2 text-sm sm:pt-2.5">
              <Switch className="has-[:disabled]:text-text-muted" checked={form.isWeighted}
                onChange={(isWeighted) => patch({ isWeighted })}
                disabled={activeVariants.length > 0 || (isGoods && withVariants) || weightedLocked}>
                {isGoods ? `Весовой товар${priceBasis ? `: цена за ${priceBasis}` : ''}` : 'Весовая тех. карта'}
              </Switch>
              <Switch checked={form.excludeFromDiscounts}
                onChange={(excludeFromDiscounts) => patch({ excludeFromDiscounts })}>
                Не участвует в скидках
              </Switch>
              {availabilityOption}
            </div>
            {form.isWeighted && <div className="mt-3 grid gap-3 border-l-2 border-border pl-3 min-[430px]:grid-cols-2">
              <Field label="Мера весовой позиции">
                <Select ariaLabel="Мера весовой позиции" className="h-11 w-full" value={form.weightedMeasure}
                  disabled={!canEdit || busy || (!!dish && isGoods)}
                  onChange={(value) => patch({ weightedMeasure: value as 'weight' | 'volume' })}
                  options={[{ value: 'weight', label: 'г / кг' }, { value: 'volume', label: 'мл / л' }]} />
              </Field>
              <Field label="Цена указана за">
                <Select ariaLabel="Количество в цене" className="h-11 w-full" value={String(form.weightedPriceBase)}
                  disabled={!canEdit || busy} onChange={(value) => patch({ weightedPriceBase: Number(value) })}
                  options={weightedPriceUnits} />
              </Field>
            </div>}
          </FormRow>
        </fieldset>

        <fieldset disabled={busy || (isGoods && !canEdit)} aria-label={isGoods ? 'Цена и варианты' : 'Цена и себестоимость'}
          className="poster-techcard-price min-w-0 max-w-3xl">
          {isGoods ? <FormRow label="Цена">
            <div role="group" aria-label="Формат товара" className="poster-goods-pricing">
              <div className="poster-goods-mode">
                <ProductFormatOption name={formId + '-mode'} checked={!withVariants} label="Без модификаций"
                  description="один вид товара" onSelect={() => {
                    if (!dish?.stockIngredientId && dish?.variants?.length === 1 && dish.variants[0].stockIngredientId) {
                      patch({ unit: normalizeUnitLabel(dish.variants[0].unit) });
                    }
                    setWithVariants(false);
                  }} />
                {!withVariants && <div className="poster-goods-mode-body">
                  {!form.isWeighted && <div className="poster-goods-unit"><Field label="Единица учёта">
                      <Select ariaLabel="Единица учёта" className="h-11 w-full" value={form.unit}
                        disabled={!canEdit || busy || !!dish?.stockIngredientId}
                        onChange={(unit) => patch({ unit })} options={unitLabelOptions(form.unit)} />
                  </Field></div>}
                  <ProductPriceDetails preview={preview} showCosts={canWarehouse && canCosts} bindingPending={goodsBindingPending}
                    vatEnabled={vatEnabled} editable={canEdit && !busy} total={priceInput}
                    onPriceChange={(price) => patch({ price })} displayLabel={form.isWeighted ? priceLabel : 'Итого'} />
                </div>}
              </div>
              <div className="poster-goods-mode">
                <ProductFormatOption name={formId + '-mode'} checked={withVariants} label="С модификациями"
                  description="несколько видов товара" disabled={form.isWeighted} onSelect={() => {
                    setWithVariants(true);
                    // The product itself becomes the first modification, so it keeps the price.
                    if (!variants.length) addVariant(form.price);
                  }} />
                {withVariants && <div className="poster-goods-mode-body">{productVariants}</div>}
              </div>
            </div>
          </FormRow> : <FormRow label={priceLabel}>
            <div className="poster-techcard-price-content flex flex-wrap items-start gap-x-6 gap-y-3">
              {!activeVariants.length ? <div className="poster-techcard-price-input w-40 max-w-full">{priceInput}</div>
                : <p className="py-2.5 text-sm text-text-secondary">Цены указаны в таблице вариантов порций.</p>}
              {priceMetrics}
            </div>
          </FormRow>}
        </fieldset>

        {sourceFields}

        {!isGoods && <fieldset disabled={!canEdit || busy} className="poster-techcard-description menu-entry-fields min-w-0 max-w-[40rem]">
          {descriptionField}
        </fieldset>}
        <fieldset disabled={!canEdit || busy} className="min-w-0">
          <details ref={moreRef} className="recipe-more max-w-[40rem]">
            <summary>Дополнительно</summary>
            <div className="poster-techcard-additional-fields mt-3 grid gap-3">
              {isGoods && descriptionField}
              {!isGoods && canRecipe && !dish?.isSet && <FormRow label="Процесс приготовления" htmlFor={formId + '-instructions'}>
                <textarea id={formId + '-instructions'} className="input min-h-14 py-2" value={metadata.instructions ?? ''} maxLength={12_000}
                  onChange={(event) => setMetadata((current) => ({ ...current, instructions: event.target.value }))} />
              </FormRow>}
              {!isGoods && <FormRow label="Время приготовления" htmlFor={formId + '-cook-min'}>
                <div className="poster-techcard-duration grid max-w-64 grid-cols-2 gap-2">
                  <div className="poster-number-unit">
                    <input id={formId + '-cook-min'} aria-label="Минуты приготовления" type="number" min={0} max={32767} step={1}
                      className="input min-w-0" value={minutes} onChange={(event) => setMinutes(event.target.value)} />
                    <span aria-hidden="true">мин</span>
                  </div>
                  <div className="poster-number-unit">
                    <input aria-label="Секунды приготовления" id={formId + '-cook-sec'} type="number" min={0} max={59} step={1}
                      className="input min-w-0" value={seconds} onChange={(event) => setSeconds(event.target.value)} />
                    <span aria-hidden="true">с</span>
                  </div>
                </div>
              </FormRow>}
              {!showTaxWithMainFields && taxField}
              <FormRow label="Название для озвучки" htmlFor={formId + '-voice-name'}>
                <input id={formId + '-voice-name'} className="input" value={form.voiceName} maxLength={120}
                  placeholder="Как произносить вслух" onChange={(event) => patch({ voiceName: event.target.value })} />
              </FormRow>
              {!isGoods && canRecipe && !dish?.isSet && !hasStockBinding && <FormRow label={canChooseRecipeScope ? 'Нормы общего состава' : 'Нормы рецепта'}>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary btn-md" onClick={() => setBasisOpen(true)}>Ввести нормы на партию</button>
                  {!canChooseRecipeScope && batchButton}
                </div>
              </FormRow>}
              {canBindProducedStock && !hasStockBinding && !activeVariants.some((variant) => variant.ownRecipe) &&
                <ProducedStockField items={stock ?? []} value={producedStockId}
                onChange={setProducedStockId} savedStockId={savedStockId} canProduce={can('actions.warehouseProduce')} />}
            </div>
          </details>
        </fieldset>
        {!isGoods && canRecipe && <fieldset ref={recipeRef} aria-label="Состав техкарты" disabled={busy}
          className="min-w-0 scroll-mt-4 space-y-5">
          {!!initial?.recipe.components?.length && <section>
            <h3 className="recipe-section-title">Состав сета</h3>
            <p className="recipe-section-subtitle">Позиции меню, которые входят в сет</p>
            <ul className="recipe-panel recipe-panel-divided text-[13px]">
              {initial.recipe.components.map((component) => <li key={`${component.dishId}:${component.variantId ?? ''}`} className="py-2">
                {component.dishName} × {component.quantity}
              </li>)}
            </ul>
          </section>}
          {!hasStockBinding && !dish?.isSet && (stockVariantView ? <section>
            <h3 className="recipe-section-title">Состав</h3>
            {recipeScopeControls}
          </section> : <RecipeDraftFields posterLayout rows={previewRows} onChange={(next) => { if (!costVariant) setRows(next); }}
            scopeControls={recipeScopeControls} showCosts={canCosts} disabled={!canEdit || busy || !!costVariant}
            allowCreate={canEditSection('warehouse') && can('actions.warehouseReceive')}
            variants={commonScopes.map(({ variant }) => ({ id: variant.id ?? variant.key, name: variant.name }))}
            preview={preview} previewVariant={ownRecipe ? undefined : costVariant?.key} inputPortions={previewPortions}
            outputDetails={outputDetails} showBatchPreview={false} batchAction={<>
              {canChooseRecipeScope && canEdit && batchButton}
              {!costVariant && inputPortions > 1 && <button type="button" className="recipe-link min-h-9"
                onClick={() => changeInputPortions(1)}>Показать на одну порцию</button>}
            </>} />)}
          {canBindProducedStock && hasStockBinding && <fieldset disabled={!canEdit}>
            <ProducedStockField items={stock ?? []} value={producedStockId}
              onChange={setProducedStockId} savedStockId={savedStockId} canProduce={can('actions.warehouseProduce')} />
          </fieldset>}
        </fieldset>}
        {!isGoods && (canRecipe || (canEdit && !dish?.isSet)) && <fieldset disabled={!canEdit || busy} className="min-w-0">
          <ModifierDraftFields dishId={dish?.id} vatRate={vatRate == null ? undefined : Number(vatRate)} value={modifiers} onChange={setModifiers} recipeIngredientIds={[...recipeIngredientIds]}
            canEditGroups={canRecipe} showCosts={canWarehouse && canCosts} disabled={!canEdit || busy}
            newGroupsBlocked={form.isWeighted ? 'Новые наборы недоступны для весовой техкарты.'
              : hasStockBinding && (stock?.find(({ id }) => id === producedStockId)?.isPrepared ?? true)
                ? 'Новые наборы недоступны для техкарты с готовым блюдом.' : undefined}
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
              recipePanel: (key) => {
                const scope = variantScopes.find(({ variant }) => variant.key === key);
                const recipe = scope?.variant.ownRecipe;
                return scope && recipe ? <PortionRecipePanel variant={scope.variant} name={scope.name} recipe={recipe}
                  disabled={!canEdit || busy} allowCreateIngredient={canEditSection('warehouse') && can('actions.warehouseReceive')}
                  showCosts={canCosts} previewContext={previewContext}
                  copyBaseRecipe={rows.length ? () => ({
                    rows: scaleRecipeDraftRows(rows, inputPortions, 1).map((row) => ({ ...row, variantAmounts: undefined })),
                    metadata: { ...metadata, recipePortions: undefined },
                  }) : undefined}
                  onRecipe={(update) => changePortionRecipe(key, update)} /> : null;
              },
            }} />
        </fieldset>}
      </form>
      {batchOpen && createPortal(<Modal open kind="screen" manageFocus title="Расчёт партии" onClose={() => setBatchOpen(false)} panelClassName="max-w-xl">
        <RecipeBatchPanel preview={preview.data} pending={preview.pending} input={preview.input} showCosts={canCosts} />
      </Modal>, document.body)}
      {basisOpen && <RecipeBasisDialog initial={recipePortions} onClose={() => setBasisOpen(false)}
        onApply={(portions) => {
          changeInputPortions(portions);
          setRecipePortions(portions);
          if (canChooseRecipeScope) setCostVariantKey('');
          setBasisOpen(false);
          scrollToStart(recipeRef.current);
        }} />}
      {variantEditor && <VariantSettingsDialog initial={variantEditor}
        onSave={saveVariantSettings} onClose={() => setVariantEditor(undefined)} />}
    </EditorPage>
  );
}

function RecipeBasisDialog({ initial, onApply, onClose }: {
  initial: number; onApply: (portions: number) => void; onClose: () => void;
}) {
  const formId = useId();
  const [value, setValue] = useState(String(initial));
  const portions = Number(value);
  const valid = validPortionCount(portions);
  return createPortal(<Modal open kind="screen" manageFocus title="Нормы на партию" onClose={onClose} panelClassName="max-w-md"
    footer={<div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary btn-md" onClick={onClose}>Отмена</button>
      <button type="submit" form={formId} className="btn-primary btn-md" disabled={!valid}>Применить</button>
    </div>}>
    <form id={formId} noValidate className="space-y-3" onSubmit={(event) => {
      event.preventDefault();
      if (valid) onApply(portions);
    }}>
      <p className="text-sm text-text-secondary">Укажите, на сколько порций вы отмерили ингредиенты. EDU POS пересчитает введённые количества на одну порцию.</p>
      <label className="grid w-fit gap-1 text-sm">
        Количество порций
        <input data-dialog-initial-focus type="number" min={1} max={maxRecipePortions} step={1} inputMode="numeric"
          className="input w-32 tabular-nums" value={value} aria-invalid={!valid || undefined}
          aria-describedby={!valid ? formId + '-error' : undefined}
          onChange={(event) => setValue(event.target.value)} />
      </label>
      {!valid && <p id={formId + '-error'} className="text-sm text-danger">Введите целое число от 1 до 10 000.</p>}
    </form>
  </Modal>, document.body);
}

/** Name, price and unit of a portion whose composition is not edited here: it is bound to a stock item. */
function VariantSettingsDialog({ initial, onSave, onClose }: {
  initial: VariantDraft;
  onSave: (variant: VariantDraft) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const canSave = !!value.name.trim() && (salePrice(value.price) ?? 0) > 0;
  return createPortal(<Modal open kind="screen" manageFocus title="Вариант порции" onClose={onClose} panelClassName="max-w-lg"
    footer={<div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary btn-md" onClick={onClose}>Отмена</button>
      <button type="button" className="btn-primary btn-md" disabled={!canSave} onClick={() => onSave(value)}>Применить</button>
    </div>}>
    <div className="grid gap-3">
      <label className="grid gap-1.5 text-sm font-medium text-text-secondary">Название варианта
        <input className="input" data-dialog-initial-focus maxLength={80} value={value.name}
          onChange={(event) => setValue({ ...value, name: event.target.value })} />
      </label>
      <Field label="Цена продажи"><PriceInput label="Цена варианта" value={value.price}
        onChange={(price) => setValue({ ...value, price })} /></Field>
      <Field label="Единица учёта"><Select ariaLabel="Единица учёта варианта" className="h-11 w-full" value={value.unit}
        onChange={(unit) => setValue({ ...value, unit })} options={unitLabelOptions(value.unit)} /></Field>
    </div>
  </Modal>, document.body);
}

/** The own tech card of a portion, edited under the list of portions instead of a separate window. */
function PortionRecipePanel({ variant, name, recipe, disabled, allowCreateIngredient, showCosts, previewContext, copyBaseRecipe,
  onRecipe }: {
  variant: VariantDraft;
  name: string;
  recipe: VariantRecipeDraft;
  disabled: boolean;
  allowCreateIngredient: boolean;
  showCosts: boolean;
  previewContext: Pick<RecipePreviewInput, 'dishId' | 'categoryId' | 'prepStation' | 'taxId' | 'taxExempt'> | null;
  copyBaseRecipe?: () => VariantRecipeDraft;
  onRecipe: (update: (recipe: VariantRecipeDraft) => VariantRecipeDraft) => void;
}) {
  const validRecipe = recipe.rows.length > 0 && validRecipeRows(recipe.rows);
  const preview = useRecipePreview(validRecipe && previewContext ? {
    ...previewContext, variantId: variant.id, price: salePrice(variant.price) ?? 0, ownRecipe: true,
    metadata: { outputQuantity: recipe.metadata.outputQuantity, outputUnit: recipe.metadata.outputUnit },
    items: recipeDraftPayload(recipe.rows),
  } : null);
  const [processOpen, setProcessOpen] = useState(!!recipe.metadata.instructions);
  const summary = showCosts && validRecipe && <RecipeCostSummary preview={preview} showCosts showError={false} />;
  const copy = !recipe.rows.length && copyBaseRecipe && <button type="button" className="recipe-link" disabled={disabled}
    onClick={() => onRecipe(() => copyBaseRecipe())}>Скопировать общий состав</button>;
  return <>
    <RecipeDraftFields compact showBatchPreview={false} heading={`Состав порции «${name}»`}
      rows={recipe.rows} onChange={(rows) => onRecipe((current) => ({ ...current, rows }))}
      scopeControls={copy}
      preview={preview} showCosts={showCosts} allowCreate={allowCreateIngredient} disabled={disabled}
      outputDetails={recipe.rows.length ? <RecipeOutput preview={preview.data} pending={preview.pending} metadata={recipe.metadata}
        manualApplies editable={!disabled} onChange={(outputQuantity, outputUnit) => onRecipe((current) => ({
          ...current, metadata: { ...current.metadata, outputQuantity, outputUnit },
        }))} /> : undefined} />
    {summary && <div className="portion-recipe-summary">{summary}</div>}
    {processOpen || recipe.metadata.instructions ? <label className="portion-recipe-process">
      Процесс приготовления порции
      <textarea className="input" maxLength={12000} rows={2} value={recipe.metadata.instructions ?? ''} disabled={disabled}
        autoFocus={processOpen && !recipe.metadata.instructions}
        onChange={(event) => {
          const instructions = event.target.value;
          onRecipe((current) => ({ ...current, metadata: { ...current.metadata, instructions } }));
        }} />
    </label> : !disabled && <button type="button" className="recipe-link portion-recipe-process-add" onClick={() => setProcessOpen(true)}>
      <span aria-hidden="true">+</span> Процесс приготовления порции
    </button>}
  </>;
}

function RecipeOutput({ preview, pending, metadata, manualApplies, editable, onChange }: {
  preview?: RecipePreview; pending: boolean; metadata: RecipeMetadata; manualApplies: boolean; editable: boolean;
  onChange: (amount?: number, unit?: string) => void;
}) {
  const amountId = useId();
  const [open, setOpen] = useState(false);
  const [manualDraft, setManualDraft] = useState(false);
  const [input, setInput] = useState('');
  const [unit, setUnit] = useState('г');
  const manual = manualApplies && metadata.outputQuantity != null && !!metadata.outputUnit;
  const calculated = preview?.compositionOutput ?? (!manual ? preview?.output : null);
  const output = manual ? { amount: metadata.outputQuantity!, unit: normalizeUnitLabel(metadata.outputUnit ?? calculated?.unit ?? 'г') }
    : preview?.output;
  const amount = Number(input.trim().replace(',', '.'));
  const valid = Number.isFinite(amount) && amount >= 0.001;
  const close = () => setOpen(false);
  const approximate = output ? undefined : preview?.approximateOutput;
  const value = output ? recipeQuantity(output.amount, normalizeUnitLabel(output.unit))
    : approximate ? '≈ ' + recipeQuantity(approximate.amount, normalizeUnitLabel(approximate.unit))
    : pending ? 'Расчёт…' : '—';

  return <>
    <div className="leading-snug">
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        <span>Выход:</span>
        {editable ? <button type="button" className="recipe-output-value tabular-nums"
          aria-haspopup="dialog" aria-label={manual ? 'Изменить выход, заданный вручную' : 'Изменить выход по составу'} onClick={() => {
            const suggestion = output ?? approximate;
            setManualDraft(manual);
            setInput(suggestion ? String(suggestion.amount) : '');
            setUnit(normalizeUnitLabel(suggestion?.unit ?? 'г'));
            setOpen(true);
          }}>{value}</button> : <span className="tabular-nums">{value}</span>}
      </div>
      {manual && <span className="block text-xs font-normal text-text-muted">вручную</span>}
      {manual && calculated && <span className="block text-[11px] font-normal text-text-muted">
        По составу {recipeQuantity(calculated.amount, unitLabel(calculated.unit))}
      </span>}
    </div>
    {open && createPortal(<Modal open kind="sheet" manageFocus title="Выход порции" onClose={close} footer={
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-secondary btn-md" onClick={close}>Отмена</button>
        <button type="button" className="btn-primary btn-md" disabled={manualDraft && !valid} onClick={() => {
          if (manualDraft) onChange(amount, unit);
          else if (manual) onChange();
          close();
        }}>Применить</button>
      </div>}>
      <fieldset className="divide-y divide-border rounded-lg border border-border">
        <legend className="sr-only">Режим расчёта выхода</legend>
        <ModeOption name={amountId + '-mode'} checked={!manualDraft} label="По составу"
          description={calculated ? recipeQuantity(calculated.amount, unitLabel(calculated.unit))
            : approximate ? '≈ ' + recipeQuantity(approximate.amount, unitLabel(approximate.unit)) : 'По нетто ингредиентов'}
          onSelect={() => setManualDraft(false)} />
        <ModeOption name={amountId + '-mode'} checked={manualDraft} label="Указать вручную"
          description="Фактический выход одной порции" onSelect={() => setManualDraft(true)} />
      </fieldset>
      {manualDraft && <div className="mt-4">
        <label className="mb-1 block text-sm" htmlFor={amountId}>Фактический выход одной порции</label>
        <div className="flex items-center gap-2">
          <input id={amountId} className="input min-w-0 flex-1" inputMode="decimal"
            value={input} onChange={(event) => setInput(event.target.value)} />
          <Select ariaLabel="Ед. измерения выхода" value={unit} onChange={setUnit} options={unitLabelOptions(unit)} />
        </div>
      </div>}
      {approximate && <p className="mt-2 text-sm text-text-muted">Сейчас 1 мл считается как 1 г — укажите фактический выход для точности.</p>}
    </Modal>, document.body)}
  </>;
}

function ProducedStockField({ items, value, onChange, savedStockId, canProduce }: {
  items: Ingredient[];
  value: string;
  onChange: (id: string) => void;
  savedStockId: string;
  canProduce: boolean;
}) {
  const options = items.filter((item) => item.isPrepared && item.preparationMode === 'stocked' &&
    (item.recipeOutputQuantity != null || item.id === savedStockId));
  const target = (action: 'recipe' | 'produce') => ({ search: new URLSearchParams({
    section: 'warehouse', view: 'production', editor: 'preparation', action, id: value,
  }).toString() });
  return <div className="space-y-3 rounded-xl border border-border p-4">
    <Field label="Складской учёт блюда">
      <Select ariaLabel="Складской учёт блюда" value={value} onChange={onChange} options={[
        { value: '', label: 'Списывать ингредиенты по техкарте' },
        ...options.map((item) => ({ value: item.id, label: item.name })),
      ]} />
    </Field>
    {value && <p className="text-sm text-text-secondary">При продаже списывается готовая продукция со склада.</p>}
    {value && value === savedStockId && <div className="flex flex-wrap gap-3">
      <Link className="text-sm text-primary" to={target('recipe')}>Рецептура выпуска</Link>
      {canProduce && <Link className="text-sm text-primary" to={target('produce')}>Провести производство</Link>}
    </div>}
  </div>;
}

function NewMenuCategoryFields({ disabled, saving, error, onSave, onCancel }: {
  disabled: boolean; saving: boolean; error: string; onSave: (fields: MenuCategoryInput) => void; onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const draft = useMenuCategoryDraft();
  const trimmedName = name.trim();

  function submit() {
    if (!disabled && trimmedName) onSave({ name: trimmedName, ...draft.input() });
  }

  return <fieldset aria-label="Новая категория" disabled={disabled}
    className="mt-3 min-w-0 space-y-3 rounded-lg border border-border bg-background p-4"
    onKeyDown={(event) => {
      if (event.key !== 'Escape' || disabled) return;
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }}>
    <label className="grid gap-1.5 text-sm font-medium text-text-secondary">
      Название новой категории
      <input autoFocus className="input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          submit();
        }} />
    </label>
    <MenuCategoryFields draft={draft} disabled={disabled} />
    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
      <button type="button" className="btn-primary btn-md" disabled={!trimmedName || disabled} onClick={submit}>
        {saving ? 'Добавление…' : 'Добавить'}
      </button>
      <button type="button" className="btn-ghost btn-md" onClick={onCancel}>Отмена</button>
    </div>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
  </fieldset>;
}

function FormRow({ label, htmlFor, children, className = '' }: { label: string; htmlFor?: string; children: ReactNode; className?: string }) {
  const labelClass = 'menu-entry-label text-sm font-medium text-text-secondary sm:pt-2.5';
  return <div className={`menu-entry-row grid min-w-0 gap-1.5 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-x-5 ${className}`}>
    {htmlFor ? <label htmlFor={htmlFor} className={labelClass}>{label}</label> : <div className={labelClass}>{label}</div>}
    <div className="min-w-0">{children}</div>
  </div>;
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  const labelClass = 'mb-1.5 block text-sm font-medium text-text-secondary';
  return <div className="min-w-0">
    {htmlFor ? <label htmlFor={htmlFor} className={labelClass}>{label}</label> : <p className={labelClass}>{label}</p>}
    {children}
  </div>;
}

function ModeOption({ name, checked, label, description, onSelect, disabled }: {
  name: string; checked: boolean; label: string; description: string; onSelect: () => void; disabled?: boolean;
}) {
  return <label className="flex min-h-12 cursor-pointer items-start gap-3 px-4 py-3 has-[:disabled]:cursor-default">
    <input className="mt-1 shrink-0" type="radio" name={name} checked={checked} onChange={onSelect} disabled={disabled} />
    <span className="min-w-0"><span className={'block text-sm font-semibold ' + (checked ? 'text-primary' : 'text-text-primary')}>{label}</span>
      <span className="block text-xs text-text-muted">{description}</span></span>
  </label>;
}

function PriceInput({ label, value, onChange, disabled, segmented = false }: {
  label: string; value: string; onChange: (price: string) => void; disabled?: boolean; segmented?: boolean;
}) {
  return <div className={segmented ? 'poster-number-unit' : 'relative'}>
    <input aria-label={label} type="text" inputMode="decimal" className={segmented ? 'input min-w-0' : 'input !pr-9'}
      value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    <span aria-hidden="true" className={segmented ? undefined : 'pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-text-muted'}>с</span>
  </div>;
}

function VariantCard({ value, index, count, disabled, unitLocked, priceDetails, onChange, onMove, onRemove, onDragStart, onDragEnd, onDrop }: {
  value: VariantDraft; index: number; count: number; disabled: boolean; unitLocked: boolean;
  priceDetails?: (total: ReactNode) => ReactNode;
  onChange: (value: Partial<VariantDraft>) => void;
  onMove: (direction: -1 | 1) => void; onRemove: () => void;
  onDragStart?: () => void; onDragEnd: () => void; onDrop: () => void;
}) {
  const caption = value.name || 'Вариант ' + (index + 1);
  const total = <PriceInput label={'Цена ' + caption} value={value.price} disabled={disabled} segmented
    onChange={(price) => onChange({ price })} />;
  return <div className="poster-goods-variant min-w-0"
    draggable={!!onDragStart} onDragStart={onDragStart} onDragEnd={onDragEnd}
    onDragOver={(event) => { if (onDragStart) event.preventDefault(); }}
    onDrop={(event) => { if (onDragStart) { event.preventDefault(); onDrop(); } }}>
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      <label className="text-sm text-text-secondary" htmlFor={`product-variant-${value.key}`}>Название</label>
      <div className="poster-goods-variant-actions flex items-center gap-1">
        <button type="button" aria-label={'Поднять ' + caption} className="btn-ghost h-8 px-2"
          disabled={disabled || index === 0} onClick={() => onMove(-1)}>↑</button>
        <button type="button" aria-label={'Опустить ' + caption} className="btn-ghost h-8 px-2"
          disabled={disabled || index === count - 1} onClick={() => onMove(1)}>↓</button>
        <button type="button" aria-label={'Удалить модификацию «' + caption + '»'} className="min-h-8 px-2 text-xs text-danger"
          disabled={disabled} onClick={onRemove}>Удалить модификацию</button>
      </div>
    </div>
    <input id={`product-variant-${value.key}`} aria-label="Название варианта" className="input" value={value.name}
      disabled={disabled} maxLength={80} onChange={(event) => onChange({ name: event.target.value })} />
    <div className="poster-goods-variant-fields">
      {!priceDetails && <Field label="Итого">{total}</Field>}
      <Field label="Единица учёта">
        <Select ariaLabel={'Единица учёта ' + caption} className="h-11 w-full" value={value.unit}
          disabled={disabled || unitLocked} onChange={(unit) => onChange({ unit })} options={unitLabelOptions(value.unit)} />
      </Field>
    </div>
    {priceDetails && <div className="mt-3 grid gap-2">{priceDetails(total)}</div>}
  </div>;
}

/**
 * Cost, markup and margin of one product modification: each one is priced from its own stock item.
 * The one that takes the product's stock item is priced from it right away, before it is saved.
 */
function GoodsVariantPrice({ context, variant, takesProductStock, weightedPriceBase, showCosts, vatEnabled, editable, total, onPriceChange }: {
  context: Omit<RecipePreviewInput, 'price' | 'items'>;
  variant: VariantDraft;
  takesProductStock: boolean;
  weightedPriceBase?: number;
  showCosts: boolean;
  vatEnabled: boolean;
  editable: boolean;
  total: ReactNode;
  onPriceChange: (price: string) => void;
}) {
  const pending = !variant.id && !takesProductStock;
  const preview = useRecipePreview(pending ? null : {
    ...context, variantId: variant.id, price: salePrice(variant.price) ?? 0, weightedPriceBase, items: [],
  });
  return <ProductPriceDetails preview={preview} showCosts={showCosts} bindingPending={pending} vatEnabled={vatEnabled}
    editable={editable} total={total} displayLabel="Итого" onPriceChange={onPriceChange} />;
}
