// Menu section hooks that the PWA keeps in features/admin/api.ts, menu-cost-api.ts,
// warehouse/recipe-preview-api.ts and the ingredient-category part of warehouse/api.ts.
import { useEffect, useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { api } from '@/lib/api';
import type { Ingredient } from './warehouse';
import type { UnitCode, UnitType } from './warehouseUnits';
import { costChunks, type ProcessingBasis, type ProcessingMethod, type ProcessingStage, type RecipeRowInput } from '@/screens/admin/menuRecipeDraft';

const get = async <T,>(url: string, params?: Record<string, unknown>) => (await api.get<T>(url, { params })).data;

// ---------- Себестоимость техкарт (menu-cost-api.ts) ----------
export interface MenuCostRow {
  dishId: string;
  dishName: string;
  categoryId: string;
  categoryName: string;
  isSet: boolean;
  catalogKind: 'goods' | 'recipe';
  variantId: string | null;
  variantName: string | null;
  price: number;
  foodCost: number | null;
  foodCostExcludingVat?: number | null;
  partialFoodCost?: number | null;
  foodCostPercent: number | null;
  profit?: number | null;
  markupPercent: number | null;
  marginAmount: number | null;
  marginPercent: number | null;
  missingCosts: string[];
  costKnown: boolean;
  accountingConfigured?: boolean;
  output: { amount: number; unit: string } | null;
  approximateOutput?: { amount: number; unit: string } | null;
}

export function useMenuCosts(params: { dishIds?: string; limit?: number }, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'warehouse', 'recipe-costs', params],
    enabled,
    queryFn: ({ signal }) => api.get<{ rows: MenuCostRow[]; total: number }>('/admin/warehouse/recipe-costs', { params, signal })
      .then((response) => response.data),
  });
}

/** Costs of the given dishes, loaded 30 at a time (the endpoint limit), so the whole list can be sorted by them (PWA useMenuCostRows). */
export function useMenuCostRows(dishIds: string[], enabled: boolean) {
  return useQueries({
    queries: costChunks(dishIds).map((ids) => {
      const params = { dishIds: ids, limit: 30 };
      return {
        queryKey: ['admin', 'warehouse', 'recipe-costs', params], enabled: enabled && !!ids,
        queryFn: async ({ signal }: { signal: AbortSignal }) =>
          (await api.get<{ rows: MenuCostRow[] }>('/admin/warehouse/recipe-costs', { params, signal })).data,
      };
    }),
    combine: (results) => ({
      rows: results.flatMap((result) => result.data?.rows ?? []),
      isPending: !results.length || results.some((result) => result.isPending),
      isError: results.some((result) => result.isError),
      error: results.find((result) => result.error)?.error ?? null,
      isFetching: results.some((result) => result.isFetching),
      refetch: () => Promise.all(results.map((result) => result.refetch())),
    }),
  });
}

// ---------- Корзины ----------
export interface RecipeTrashRow { id: string; name: string; archivedAt: string; prepStation: string; category: { id: string; name: string } }
export function useRecipeTrash() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admin', 'recipe-trash'], queryFn: () => get<RecipeTrashRow[]>('/admin/menu/recipes/trash') });
  const restore = useMutation({
    mutationFn: (id: string) => api.post(`/admin/menu/recipes/${encodeURIComponent(id)}/restore`),
    onSuccess: () => Promise.all([['admin', 'recipe-trash'], ['admin', 'dishes'], ['admin', 'warehouse'], ['admin', 'categories'],
      ['admin', 'menu'], ['dishes'], ['categories']].map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
  return { list, restore };
}

export interface CategoryTrashRow { id: string; name: string; archivedAt: string; itemCount: number; parentInTrash: string | null }
export function useCategoryTrash() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admin', 'category-trash'], queryFn: () => get<CategoryTrashRow[]>('/admin/categories/trash') });
  const restore = useMutation({
    mutationFn: (id: string) => api.post(`/admin/categories/${encodeURIComponent(id)}/restore`),
    onSuccess: () => Promise.all([['admin', 'categories'], ['admin', 'menu'], ['admin', 'dishes'], ['admin', 'sets'], ['admin', 'category-trash'],
      ['admin', 'recipe-trash'], ['admin', 'warehouse'], ['categories'], ['dishes']].map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
  return { list, restore };
}

// ---------- Техкарта блюда ----------
export interface RecipeMetadata {
  instructions?: string;
  outputQuantity?: number;
  outputUnit?: string;
  photoUrl?: string;
  recipePortions?: number;
  /** Name of the portion set («Варианты порций» when empty). */
  variantSetName?: string;
}
export interface MenuRecipeItem {
  id: string;
  ingredientId: string;
  name: string;
  unit: string;
  amountUnit: UnitCode;
  unitType: UnitType;
  amount: number;
  avgCost: number | null;
  lineCost: number | null;
  isActive: boolean;
  fromCommonWarehouse?: boolean;
  warehouseId?: string | null;
  warehouseName?: string;
  netAmount?: number | null;
  measuredNetWeightGrams?: number | null;
  netWeightGrams?: number | null;
  lossPercent?: number;
  processingMethod?: ProcessingMethod | null;
  processingStages?: ProcessingStage[] | null;
  processingBasis?: ProcessingBasis | null;
  variantAmounts?: Record<string, number>;
}
export interface MenuRecipe {
  version?: number;
  metadata?: RecipeMetadata | null;
  output?: { amount: number; unit: string } | null;
  stockIngredientId?: string | null;
  stockItem?: { id: string; name: string; amount: number; unit: string; warehouseName?: string; kind?: string } | null;
  variantRecipes?: Record<string, { items: MenuRecipeItem[]; metadata: RecipeMetadata }>;
  components?: { dishId: string; dishName: string; variantId?: string; variantName?: string | null; quantity: number;
    foodCost: number | null; accountingConfigured: boolean }[];
  missingCosts?: string[];
  dishId: string;
  dishName: string;
  price: number;
  foodCost: number | null;
  partialFoodCost?: number | null;
  items: MenuRecipeItem[];
}
export function useMenuRecipe(dishId: string | null, variantId?: string) {
  return useQuery({
    queryKey: ['admin', 'warehouse', 'recipe', dishId, variantId],
    enabled: !!dishId,
    queryFn: () => get<MenuRecipe>(`/admin/warehouse/dishes/${dishId}/recipe${variantId ? `?variantId=${encodeURIComponent(variantId)}` : ''}`),
  });
}

// ---------- Предпросмотр расчёта (recipe-preview-api.ts) ----------
export interface RecipePreviewInput {
  dishId?: string;
  categoryId?: string;
  prepStation?: string | null;
  variantId?: string;
  ownRecipe?: boolean;
  price?: number;
  taxId?: string | null;
  taxExempt?: boolean;
  producedStockIngredientId?: string | null;
  weightedPriceBase?: number;
  inputPortions?: number;
  batchPortions?: number;
  metadata?: Pick<RecipeMetadata, 'outputQuantity' | 'outputUnit'>;
  items: (Omit<RecipeRowInput, 'netAmount'> & { ingredientId: string; netAmount?: number | null })[];
}
export interface RecipePreview {
  items: {
    ingredientId: string;
    name: string;
    warehouseName: string | null;
    amount: number;
    stockWriteoffAmount?: number;
    netAmount: number | null;
    measuredNetWeightGrams?: number | null;
    pieceWeightGrams?: number | null;
    pieceVolumeMl?: number | null;
    netWeightGrams?: number | null;
    amountUnit: UnitCode;
    avgCost: number | null;
    lineCost: number | null;
    lineCostExcludingVat?: number | null;
    knownLineCost?: number | null;
    lineCostForScaling?: number | null;
  }[];
  batch?: {
    items: { ingredientId: string; stockWriteoffAmount: number; lineCost: number | null; lineCostExcludingVat?: number | null }[];
    compositionCost: number | null;
    compositionPartialCost?: number | null;
  };
  stockItem: { id: string; name: string; unit: UnitCode; amount: number; warehouseName: string; kind: string } | null;
  output: { amount: number; unit: UnitCode } | null;
  compositionOutput?: { amount: number; unit: UnitCode } | null;
  approximateOutput?: { amount: number; unit: UnitCode } | null;
  accountingConfigured: boolean;
  foodCost: number | null;
  /** Без входного НДС; only when the cafe has a VAT tax. */
  foodCostExcludingVat?: number | null;
  taxAmount?: number | null;
  partialFoodCost?: number | null;
  compositionFoodCost: number | null;
  compositionPartialCost?: number | null;
  compositionCostForScaling: number | null;
  compositionMissingCosts: string[];
  missingCosts: string[];
  productionMissingCosts?: string[];
  price: number | null;
  foodCostPercent: number | null;
  markupPercent: number | null;
  marginPercent: number | null;
  marginAmount: number | null;
}
export type RecipePreviewState = ReturnType<typeof useRecipePreview>;

export function useRecipePreview(input: RecipePreviewInput | null) {
  return { input, ...useDraftCostPreview<RecipePreview>('recipe-preview', '/admin/warehouse/recipe-preview', input) };
}

/** PWA useDraftCostPreview: the draft is sent 250 ms after the last change; older answers are not shown. */
function useDraftCostPreview<T>(key: 'recipe-preview' | 'set-preview', endpoint: string, input: object | null) {
  const payload = input ? JSON.stringify(input) : null;
  const [readyPayload, setReadyPayload] = useState(payload);
  useEffect(() => {
    const timeout = setTimeout(() => setReadyPayload(payload), 250);
    return () => clearTimeout(timeout);
  }, [payload]);
  const ready = !!payload && readyPayload === payload;
  const query = useQuery({
    queryKey: ['admin', 'warehouse', key, readyPayload],
    enabled: ready,
    retry: false,
    queryFn: async ({ signal }) => (await api.post<T>(endpoint, readyPayload, {
      signal, headers: { 'Content-Type': 'application/json' },
    })).data,
  });
  return {
    data: ready ? query.data : undefined,
    pending: !!payload && (!ready || query.isPending),
    error: ready ? query.error : null,
    retry: query.refetch,
  };
}

/** PWA set-preview-api.ts: the cost of a set draft from its components (or the set's own stock or tech card). */
export interface SetCostInput {
  dishId?: string; price?: number | null; taxId?: string | null; taxExempt?: boolean; prepStation?: string | null;
  components: { dishId: string; dishVariantId?: string; quantity?: number }[];
}
export type SetCostEstimate = RecipePreview & {
  costBasis: 'components' | 'stock' | 'recipe';
  components: { dishId: string; dishName: string; variantId: string | null; variantName: string | null; quantity: number;
    foodCost: number | null; foodCostExcludingVat: number | null; accountingConfigured: boolean }[];
};
export function useSetCostPreview(input: SetCostInput | null) {
  return { input: null, ...useDraftCostPreview<SetCostEstimate>('set-preview', '/admin/sets/preview', input) };
}

// ---------- Ингредиенты: карточка, категории ----------
export interface IngredientUsage {
  sourceId: string;
  targetId: string;
  variantId?: string;
  name: string;
  kind: 'recipe' | 'stock' | 'variant' | 'preparation' | 'modifier';
  label: string | null;
  active: boolean;
  catalogKind: string | null;
  isSet: boolean;
  quantity?: number;
  unit?: string;
  netQuantity?: number;
  netUnit?: string;
  lineCost?: number | null;
}
export interface IngredientDetails extends Ingredient {
  balances: { warehouseId: string; warehouseName: string; stock: number; avgCost: number | null }[];
  usedInDishes: { id: string; name: string }[];
  usage?: IngredientUsage[];
  lastPurchasePrice?: number | null;
}
export function useIngredientDetails(id: string | null) {
  return useQuery({
    queryKey: ['admin', 'warehouse', 'ingredient', id],
    enabled: !!id,
    queryFn: () => get<IngredientDetails>(`/admin/warehouse/ingredients/${id}`),
  });
}

export interface IngredientCategory {
  /** Older servers have neither: their categories are told apart by the name. */
  id?: string;
  number?: number;
  name: string;
  count: number;
  stockByUnit?: { kg: number; l: number; pcs: number };
  stockValue?: number | null;
  /** Stock value with input VAT (dev servers); null means «Требует сверки». */
  stockValueWithVat?: number | null;
}
const ingredientCategoriesUrl = '/admin/warehouse/ingredients/categories';
export function useIngredientCategories(enabled = true, includeStock = false) {
  return useQuery({
    queryKey: ['admin', 'warehouse', 'ingredient-categories', includeStock],
    enabled,
    queryFn: () => get<IngredientCategory[]>(includeStock ? `${ingredientCategoriesUrl}?includeStock=true` : ingredientCategoriesUrl),
  });
}
export function useIngredientCategoryMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: ['admin', 'warehouse'] });
  const save = useMutation({
    mutationFn: async ({ name, from, id }: { name: string; from?: string; id?: string }) => (id
      ? await api.patch<IngredientCategory>(`${ingredientCategoriesUrl}/by-id/${encodeURIComponent(id)}`, { name })
      : from === undefined ? await api.post<IngredientCategory>(ingredientCategoriesUrl, { name })
        : await api.post<IngredientCategory>(`${ingredientCategoriesUrl}/rename`, { from, to: name })).data,
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: ({ name, id, removeIngredients }: { name: string; id?: string; removeIngredients: boolean }) =>
      api.delete(`${ingredientCategoriesUrl}/${id ? `by-id/${encodeURIComponent(id)}` : encodeURIComponent(name)}`, { params: { removeIngredients } }),
    onSuccess: invalidate,
  });
  return { save, remove };
}

// ---------- Импорт меню и экспорт техкарт ----------
export type MenuImportKind = 'goods' | 'recipe';
export interface MenuImportPreview {
  count: number;
  rows: { row: number; name: string; category: string; price: number; components: number; exists: boolean }[];
  errors: { row: number; message: string }[];
}
export async function submitMenuImport(kind: MenuImportKind, file: { uri: string; name: string; mimeType?: string | null }, apply: boolean) {
  const form = new FormData();
  form.append('file', { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' } as unknown as Blob);
  return (await api.post<MenuImportPreview>(`/admin/menu/import/${kind}?apply=${apply}`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })).data;
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64(data: ArrayBuffer) {
  const bytes = new Uint8Array(data);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const value = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += alphabet[value >>> 18] + alphabet[(value >>> 12) & 63]
      + (i + 1 < bytes.length ? alphabet[(value >>> 6) & 63] : '=') + (i + 2 < bytes.length ? alphabet[value & 63] : '=');
  }
  return out;
}

async function shareWorkbookData(data: ArrayBuffer, filename: string) {
  const directory = FileSystem.cacheDirectory;
  if (!directory || !(await Sharing.isAvailableAsync())) throw new Error('Экспорт файлов недоступен на этом устройстве');
  const path = directory + filename;
  await FileSystem.writeAsStringAsync(path, base64(data), { encoding: FileSystem.EncodingType.Base64 });
  await Sharing.shareAsync(path, {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    UTI: 'org.openxmlformats.spreadsheetml.sheet', dialogTitle: 'Экспорт отчёта',
  });
}

/** GET an .xlsx export and hand it to the share sheet. */
export async function shareWorkbook(url: string, filename: string) {
  const { data } = await api.get<ArrayBuffer>(url, { responseType: 'arraybuffer' });
  await shareWorkbookData(data, filename);
}

/** POST /recipe-export.xlsx → share sheet (the PWA downloads the same workbook). */
export async function shareRecipeExport(kind: 'recipes' | 'preparations', ids: string[], includeComposition: boolean) {
  const { data } = await api.post<ArrayBuffer>('/admin/warehouse/recipe-export.xlsx', { kind, ids, includeComposition },
    { responseType: 'arraybuffer' });
  await shareWorkbookData(data, kind === 'recipes' ? 'Техкарты.xlsx' : 'Полуфабрикаты.xlsx');
}
