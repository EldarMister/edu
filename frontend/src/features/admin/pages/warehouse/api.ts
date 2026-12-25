import type { IngredientCategoryIdentity } from './ingredient-category-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { downloadWarehouseWorkbook } from './stock-documents-api';
import { cashShiftKey, financeKey } from '../finance/api';

const get = async <T>(url: string) => (await api.get<T>(url)).data;

// ---------- Типы ----------

import type { UnitCode, UnitType } from './units';

export type ProcessingMethod = 'cleaning' | 'boiling' | 'frying' | 'stewing' | 'baking';
export type ProcessingBasis = 'gross' | 'net' | 'manual';
export type ProcessingStage = { method: ProcessingMethod; lossPercent: number };
export interface RecipeProcessing {
  processingStages?: ProcessingStage[] | null;
  processingBasis?: ProcessingBasis | null;
}
export const PROCESSING_METHODS: { value: ProcessingMethod; label: string }[] = [
  { value: 'cleaning', label: 'Очистка' },
  { value: 'boiling', label: 'Варка' },
  { value: 'frying', label: 'Жарка' },
  { value: 'stewing', label: 'Тушение' },
  { value: 'baking', label: 'Запекание' },
];
export type ItemKind = 'raw' | 'beverage' | 'goods' | 'preparation' | 'prepared_dish' | 'consumable' | 'packaging';
export const ITEM_KINDS: { value: ItemKind; label: string }[] = [
  { value: 'raw', label: 'Сырьё' },
  { value: 'beverage', label: 'Напитки' },
  { value: 'goods', label: 'Готовые товары' },
  { value: 'preparation', label: 'Полуфабрикаты' },
  { value: 'prepared_dish', label: 'Заготовленные блюда' },
  { value: 'consumable', label: 'Расходники' },
  { value: 'packaging', label: 'Упаковки' },
];
export interface Ingredient {
  recipeOutputQuantity?: number | null;
  recipeOutputUnit?: UnitCode | null;
  recipeTotalCost?: number | null;
  knownRecipeTotalCost?: number | null;
  recipeUnitCost?: number | null; // cost per display unit for virtual preparations
  valuationKnown?: boolean;
  processingLosses?: Partial<Record<ProcessingMethod, number>>;
  pieceWeightGrams?: number | null;
  pieceVolumeMl?: number | null;
  roundPieceWriteoff?: boolean;
  leftoverPacking?: boolean;
  orderPacking?: number;
  chargePrice?: number | null;
  kind?: ItemKind;
  category?: string | null;
  categoryId?: string | null;
  supplier?: string | null;
  purchaseUnits?: { name: string; factor: number }[];
  supplierId?: string | null;
  purchaseUnit?: string | null;
  purchaseFactor?: number | null;
  preparationMode?: 'stocked' | 'virtual';
  id: string;
  isPrepared?: boolean;
  name: string;
  unitType: UnitType;
  baseUnit: UnitCode;
  displayUnit: UnitCode;
  unit: string; // кириллица display-единицы
  stock: number; // в display-единице
  avgCost: number | null; // за display-единицу
  lowStockThreshold: number;
  costUnitLabel: string; // «с/кг»
  stockBase: number;
  avgCostBase: number | null;
  stockValue?: number | null;
  stockValueWithVat?: number | null;
  avgCostWithVat?: number | null;
  lastPurchasePrice?: number | null;
  retailValue?: number | null;
  isActive: boolean;
  isLow: boolean;
}

export interface IngredientsOverview {
  totalIngredients: number;
  lowStockCount: number;
  avgCost: number | null;
}

export interface RecipeItem extends RecipeProcessing {
  costKnown?: boolean;
  processingMethod?: ProcessingMethod | null;
  warehouseId?: string | null;
  warehouseName?: string;
  baseAmount?: number;
  netAmount?: number | null;
  measuredNetWeightGrams?: number | null;
  pieceWeightGrams?: number | null;
  pieceVolumeMl?: number | null;
  roundPieceWriteoff?: boolean;
  stockWriteoffAmount?: number;
  netWeightGrams?: number | null;
  lossPercent?: number;
  variantAmounts?: Record<string, number>;
  id: string;
  isPrepared?: boolean;
  fromCommonWarehouse?: boolean;
  ingredientId: string;
  name: string;
  unit: string; // кириллица amountUnit
  amountUnit: UnitCode;
  unitType: UnitType;
  ingredientDisplayUnit: UnitCode;
  amount: number; // в amountUnit
  avgCost: number | null; // за amountUnit
  costUnitLabel: string;
  lineCost: number | null;
  stock: number; // в amountUnit
  isLow: boolean;
  isActive: boolean;
}

export interface RecipeMetadata {
  instructions?: string;
  outputQuantity?: number;
  outputUnit?: string;
  photoUrl?: string;
  recipePortions?: number;
  /** Name of the portion set among the modifiers. */
  variantSetName?: string;
}
export interface Recipe {
  costKnown?: boolean;
  version?: number;
  metadata?: RecipeMetadata | null;
  output?: { amount: number; unit: string } | null;
  stockIngredientId?: string | null;
  stockAmount?: number;
  stockItem?: { id: string; name: string; amount: number; unit: UnitCode | string; warehouseName?: string; kind?: ItemKind } | null;
  variants?: { id: string; name: string }[];
  variantRecipes?: Record<string, { items: RecipeItem[]; metadata: RecipeMetadata }>;
  components?: {
    dishId: string;
    dishName: string;
    variantId?: string;
    variantName?: string | null;
    quantity: number;
    foodCost: number | null;
    accountingConfigured: boolean;
  }[];
  missingCosts?: string[];
  accountingConfigured?: boolean;
  marginAmount?: number | null;
  foodCostPercent?: number | null;
  dishId: string;
  dishName: string;
  price: number;
  foodCost: number | null;
  partialFoodCost?: number | null;
  marginPercent: number | null;
  items: RecipeItem[];
}

export type PurchaseStatus = 'draft' | 'completed' | 'cancelled';
export type PurchasePaymentStatus = 'untracked' | 'unpaid' | 'partly_paid' | 'paid' | 'overpaid';

export interface PurchasePayment {
  id: string;
  accountId: string;
  occurredAt: string;
  accountName: string;
  actorName: string | null;
  amount: number;
  note: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  reversible: boolean;
}

export interface PurchasePaymentInput {
  accountId: string;
  amount: number;
  occurredAt?: string;
  note?: string;
}

export interface PurchaseItem {
  taxId?: string | null;
  taxName?: string | null;
  taxRate?: number | null;
  taxAmount?: number;
  totalWithTax?: number;
  grossTotal?: number;
  packageId?: string | null;
  packageName?: string | null;
  packageQuantity?: number | null;
  packageUnit?: string | null;
  packageFactor?: number | null;
  id: string;
  ingredientId: string;
  ingredientName: string;
  unit: string; // кириллица
  unitCode: UnitCode;
  quantity: number;
  purchasePrice: number;
  total: number;
}

export interface Purchase {
  updatedAt?: string;
  postedAt?: string | null;
  effectiveAt: string | null;
  canCorrectStock?: boolean;
  historicalStockCorrection?: boolean;
  correctionBlockedReason?: string | null;
  returnableItems?: { ingredientId: string; name: string; unit: string; unitCode: UnitCode; receivedQuantity: number; returnedQuantity: number; remainingQuantity: number; receivedQuantityBase: number; returnedQuantityBase: number; remainingQuantityBase: number; remainingBase: number }[];
  corrections?: { id: string; createdAt: string; actorName: string | null; reason: string; before: { totalAmount: number }; after: { totalAmount: number } }[];
  productNames?: string[];
  /** Состояние редактора черновика: все строки формы и сведения о накладной. Есть только у черновика. */
  draft?: { version?: number; rows?: unknown[]; invoice?: unknown; discount?: unknown } | null;
  fundingAccounts?: string[];
  supplierId?: string | null;
  note?: string | null;
  attachments?: string[];
  discount?: number;
  id: string;
  warehouseId?: string | null;
  number: number;
  date: string;
  supplier: string;
  totalAmount: number;
  paymentStatus: PurchasePaymentStatus | null;
  paidAmount: number | null;
  debtAmount: number | null;
  creditAmount: number | null;
  /** Goods sent back to the supplier, at the price of this supply. */
  returnedAmount?: number | null;
  /** Nothing was paid: the whole supply went back. */
  returnedInFull?: boolean;
  payments?: PurchasePayment[];
  reconciliation?: { paidAmount: number; userName: string | null; description: string; createdAt: string } | null;
  status: PurchaseStatus;
  itemsCount: number;
  items?: PurchaseItem[];
  createdAt: string;
}

export interface PurchasesOverview {
  count: number;
  suppliers: number;
  sum: number;
}

export type StockMovementType =
  | 'purchase'
  | 'sale'
  | 'return'
  | 'correction'
  | 'cancel'
  | 'inventory'
  | 'writeoff'
  | 'transfer'
  | 'supplier_return'
  | 'production'
  | 'processing';
export type StockMovementSource =
  | 'purchase'
  | 'order'
  | 'manual'
  | 'inventory'
  | 'writeoff'
  | 'transfer'
  | 'supplier_return'
  | 'production'
  | 'processing';

export interface StockMovement {
  id: string;
  warehouseId?: string | null;
  ingredientId: string;
  orderItemId?: string | null;
  ingredientName: string;
  unit: string;
  type: StockMovementType;
  sourceType: StockMovementSource;
  sourceId: string | null;
  documentLabel: string | null;
  beforeStock: number;
  change: number;
  afterStock: number;
  costAtMoment: number | null;
  comment: string | null;
  createdAt: string;
}

export interface MovementsSummary {
  income: number;
  writeoff: number;
  returns: number;
}

export interface WarehouseOverview {
  itemCount?: number;
  outOfStockCount?: number;
  lossesTotal?: number | null;
  missingRecipeCount?: number;
  unknownCostCount?: number;
  messages?: { code: string; text: string; count: number; section: 'recipes' | 'items' }[];
  stockValue: number | null;
  lowStockCount: number;
  purchasesTotal: number;
  ingredientWriteOffTotal: number | null;
  stockValueTrend: Array<{ date: string; value: number | null }>;
  lowStockItems: Array<{
    id: string;
    name: string;
    unit: string;
    stock: number;
    lowStockThreshold: number;
  }>;
  topConsumedIngredients: Array<{
    ingredientId: string;
    name: string;
    unit: string;
    quantity: number;
    cost: number | null;
  }>;
  recentMovements: Array<{
    id: string;
    createdAt: string;
    type: StockMovementType;
    ingredientName: string;
    unit: string;
    change: number;
    after: number;
    sourceId?: string | null;
    sourceType?: string;
  }>;
  suppliersTop: Array<{ supplier: string; total: number }>;
}

const KEY = ['admin', 'warehouse'] as const;
const warehouseLocationsKey = [...KEY, 'locations'] as const;

export interface WarehouseLocation {
  id: string;
  number?: number;
  name: string;
  address?: string | null;
  isDefault: boolean;
}

export interface WarehouseLocations {
  locations: WarehouseLocation[];
  stationRoutes: { stationId: string; stationName: string; warehouseId: string | null }[];
}

export function useWarehouseLocations(enabled = true) {
  return useQuery({
    enabled,
    queryKey: warehouseLocationsKey,
    queryFn: () => get<WarehouseLocations>('/admin/warehouse/locations'),
  });
}

export function useWarehouseLocationMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: KEY });
  const save = useMutation({
    mutationFn: ({ id, ...body }: { id?: string; name: string; address?: string }) =>
      (id
        ? api.patch<WarehouseLocation>(`/admin/warehouse/locations/${encodeURIComponent(id)}`, body)
        : api.post<WarehouseLocation>('/admin/warehouse/locations', body)
      ).then((r) => r.data),
    onSuccess: invalidate,
  });
  const setRoute = useMutation({
    mutationFn: ({ stationId, warehouseId }: { stationId: string; warehouseId: string | null }) =>
      api.patch(`/admin/warehouse/locations/stations/${encodeURIComponent(stationId)}`, { warehouseId }),
    onSuccess: invalidate,
  });
  const transfer = useMutation({
    mutationFn: (body: {
      ingredientId: string;
      fromWarehouseId: string;
      toWarehouseId: string;
      quantity: number;
      unit: string;
    }) => api.post('/admin/warehouse/locations/transfer', body),
    onSuccess: invalidate,
  });
  return { save, setRoute, transfer };
}

function warehouseQuery(warehouseId?: string) {
  const query = new URLSearchParams();
  if (warehouseId) query.set('warehouseId', warehouseId);
  return query;
}

export function useWarehouseOverview(params: { dateFrom: string; dateTo: string; warehouseId?: string }) {
  const q = warehouseQuery(params.warehouseId);
  q.set('dateFrom', params.dateFrom);
  q.set('dateTo', params.dateTo);
  const qs = q.toString();
  return useQuery({
    queryKey: [...KEY, 'overview', qs],
    queryFn: () => get<WarehouseOverview>(`/admin/warehouse/overview?${qs}`),
  });
}

// ---------- Сырьё ----------

export function useIngredients(search: string, warehouseId?: string, enabled = true) {
  const q = warehouseQuery(warehouseId);
  if (search) q.set('search', search);
  return useQuery({
    queryKey: [...KEY, 'ingredients', { search, warehouseId }],
    queryFn: () => get<Ingredient[]>(`/admin/warehouse/ingredients?${q.toString()}`),
    enabled,
  });
}

export interface BalanceRows {
  rows: Ingredient[];
  totalRows: number;
  page: number;
  pageSize: number;
  categories: string[];
  categoryOptions?: IngredientCategoryIdentity[];
  uncataloguedCategories?: string[];
  stockValue: number | null;
  stockValueWithVat: number | null;
  incompleteStockValue: boolean;
  summary?: { positions: number; low: number; empty: number; enough: number; stockValue: number | null; incompleteStockValue: boolean };
}

export function useBalances(params: URLSearchParams, enabled: boolean) {
  const query = params.toString();
  return useQuery({
    queryKey: [...KEY, 'balances', query],
    queryFn: () => get<BalanceRows>(`/admin/warehouse/ingredients/balances?${query}`),
    enabled,
  });
}

export function useIngredientsOverview(warehouseId?: string) {
  return useQuery({
    queryKey: [...KEY, 'ingredients', 'overview', warehouseId],
    queryFn: () =>
      get<IngredientsOverview>(`/admin/warehouse/ingredients/overview?${warehouseQuery(warehouseId)}`),
  });
}

export interface IngredientDetails extends Ingredient {
  balances: { warehouseId: string; warehouseName: string; stock: number; avgCost: number | null }[];
  usedInDishes: { id: string; name: string }[];
  usage?: IngredientUsage[];
  lastPurchasePrice: number | null;
}
export type IngredientUsage = {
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
};
export function useIngredient(id: string | null) {
  return useQuery({
    queryKey: [...KEY, 'ingredient', id],
    queryFn: () => get<IngredientDetails>(`/admin/warehouse/ingredients/${id}`),
    enabled: !!id,
  });
}
export interface IngredientInput {
  roundPieceWriteoff?: boolean;
  leftoverPacking?: boolean;
  orderPacking?: number;
  chargePrice?: number | null;
  processingLosses?: Partial<Record<ProcessingMethod, number>>;
  pieceWeightGrams?: number | null;
  pieceVolumeMl?: number | null;
  kind?: ItemKind;
  category?: string | null;
  categoryId?: string | null;
  supplier?: string | null;
  purchaseUnits?: { name: string; factor: number }[];
  supplierId?: string | null;
  purchaseUnit?: string | null;
  purchaseFactor?: number | null;
  preparationMode?: 'stocked' | 'virtual';
  name: string;
  warehouseId?: string;
  unit: string;
  stock?: number;
  avgCost?: number;
  initialSupply?: { quantity: number; unitPrice: number; warehouseId: string; requestKey: string };
  lowStockThreshold?: number;
  isActive?: boolean;
}

export function useIngredientMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: KEY });
  const create = useMutation({
    mutationFn: (body: IngredientInput) =>
      api.post<Ingredient>('/admin/warehouse/ingredients', body).then((r) => r.data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: IngredientInput & { id: string }) =>
      api.patch<Ingredient>(`/admin/warehouse/ingredients/${id}`, body).then((r) => r.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/warehouse/ingredients/${id}`, {
      params: { scope: 'ingredients' },
    }).then((r) => r.data),
    onSuccess: invalidate,
  });
  return { create, update, remove };
}

export interface IngredientCategory extends IngredientCategoryIdentity {
  count: number;
  stockByUnit?: { kg: number; l: number; pcs: number };
  stockValue?: number | null;
  stockValueWithVat?: number | null;
}

const ingredientCategoriesUrl = '/admin/warehouse/ingredients/categories';

export function useIngredientCategories(enabled = true, includeStock = false) {
  return useQuery({
    queryKey: [...KEY, 'ingredient-categories', includeStock],
    queryFn: () => get<IngredientCategory[]>(includeStock ? `${ingredientCategoriesUrl}?includeStock=true` : ingredientCategoriesUrl),
    enabled,
  });
}

export function useIngredientCategoryMutations() {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: KEY });
  const save = useMutation({
    mutationFn: async ({ name, from, id }: { name: string; from?: string; id?: string }) => {
      if (id) return (await api.patch<IngredientCategory>(`${ingredientCategoriesUrl}/by-id/${encodeURIComponent(id)}`, { name })).data;
      const response = from === undefined
        ? await api.post<IngredientCategory>(ingredientCategoriesUrl, { name })
        : await api.post<IngredientCategory>(`${ingredientCategoriesUrl}/rename`, { from, to: name });
      return response.data;
    },
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: ({ name, id, removeIngredients }: { name: string; id?: string; removeIngredients: boolean }) =>
      api.delete(`${ingredientCategoriesUrl}/${id ? 'by-id/' + encodeURIComponent(id) : encodeURIComponent(name)}`, { params: { removeIngredients } }),
    onSuccess: invalidate,
  });
  return { save, remove };
}

// ---------- Техкарта ----------

export function useRecipe(dishId: string | null, variantId?: string) {
  return useQuery({
    queryKey: [...KEY, 'recipe', dishId, variantId],
    queryFn: () =>
      get<Recipe>(
        `/admin/warehouse/dishes/${dishId}/recipe${variantId ? `?variantId=${encodeURIComponent(variantId)}` : ''}`,
      ),
    enabled: !!dishId,
  });
}

export interface RecipeRowInput extends RecipeProcessing {
  processingMethod?: ProcessingMethod | null;
  amount: number;
  unit?: string;
  fromCommonWarehouse?: boolean;
  warehouseId?: string | null;
  netAmount?: number;
  measuredNetWeightGrams?: number | null;
  lossPercent?: number;
  variantAmounts?: Record<string, number>;
}
export function useRecipeMutations(dishId: string | null) {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: [...KEY, 'recipe', dishId] });
    qc.invalidateQueries({ queryKey: KEY });
  };
  const addItem = useMutation({
    mutationFn: (body: RecipeRowInput & { ingredientId: string }) =>
      api.post<Recipe>(`/admin/warehouse/dishes/${dishId}/recipe`, body).then((r) => r.data),
    onSuccess: invalidate,
  });
  const updateItem = useMutation({
    mutationFn: ({ id, ...body }: RecipeRowInput & { id: string }) =>
      api.patch<Recipe>(`/admin/warehouse/recipe/${id}`, body).then((r) => r.data),
    onSuccess: invalidate,
  });
  const removeItem = useMutation({
    mutationFn: (id: string) => api.delete<Recipe>(`/admin/warehouse/recipe/${id}`).then((r) => r.data),
    onSuccess: invalidate,
  });
  const settings = useMutation({
    mutationFn: (body: {
      variantId?: string;
      stockIngredientId?: string | null;
      stockAmount?: number;
      stockUnit?: string;
      metadata?: RecipeMetadata;
    }) => api.patch<Recipe>(`/admin/warehouse/dishes/${dishId}/recipe-settings`, body).then((r) => r.data),
    onSuccess: invalidate,
  });
  return { addItem, updateItem, removeItem, settings };
}

// ---------- Полуфабрикаты ----------

interface PreparedIngredient {
  id: string;
  name: string;
  unit: string;
  displayUnit: UnitCode;
  unitType: UnitType;
  stock: number;
  avgCost: number | null;
}

interface PreparationRecipeInput {
  instructions?: string;
  mode?: 'stocked' | 'virtual';
  outputQuantity: number;
  outputUnit: UnitCode;
  items: (RecipeProcessing & {
    ingredientId: string;
    quantity: number;
    unit: UnitCode;
    netAmount?: number | null;
    measuredNetWeightGrams?: number | null;
    lossPercent?: number;
    processingMethod?: ProcessingMethod | null;
  })[];
}

export interface PreparationRecipe extends Omit<PreparationRecipeInput, 'items'> {
  kind?: 'preparation' | 'prepared_dish';
  totalCost?: number | null;
  knownTotalCost?: number | null;
  missingCosts?: string[];
  id: string;
  name: string;
  displayUnit: UnitCode;
  unitType: UnitType;
  items: (PreparationRecipeInput['items'][number] & {
    roundPieceWriteoff?: boolean; stockWriteoffAmount?: number;
    name: string; lineCost?: number | null; knownLineCost?: number | null; costKnown?: boolean; netWeightGrams?: number | null;
  })[];
}

const PREPARATION_URL = '/admin/warehouse/preparation';

export function usePreparedIngredients(warehouseId: string) {
  return useQuery({
    queryKey: [...KEY, 'preparation', warehouseId],
    queryFn: () => get<PreparedIngredient[]>(`${PREPARATION_URL}?${warehouseQuery(warehouseId)}`),
  });
}

export function usePreparationRecipe(id: string, warehouseId?: string) {
  return useQuery({
    queryKey: [...KEY, 'preparation', id, 'recipe', warehouseId],
    queryFn: () => get<PreparationRecipe>(`${PREPARATION_URL}/${id}/recipe?${warehouseQuery(warehouseId)}`),
  });
}

export interface ProductionBatch {
  costKnown?: boolean;
  reversedAt?: string | null;
  reverseReason?: string | null;
  reversalBlockedReason?: string | null;
  id: string;
  batchId: string;
  ingredientName: string;
  kind?: ItemKind;
  warehouseId: string;
  warehouseName?: string | null;
  actorName?: string | null;
  comment?: string | null;
  plannedQuantity: number;
  actualQuantity: number;
  yieldDifference: number;
  unit: UnitCode;
  totalCost: number | null;
  unitCost: number | null;
  producedAt: string;
  expiresAt: string | null;
  batchNumber: string | null;
  items: { actual: { ingredientId: string; name: string; quantity: number; unit: UnitCode; cost: string | null; costKnown?: boolean }[] };
}
type ProductionFilters = { warehouseId?: string; search?: string; from?: string; to?: string; status?: string; sort: 'asc' | 'desc' };
export function useProductionJournal(params: ProductionFilters & { page: number; pageSize: number }) {
  return useQuery({
    queryKey: [...KEY, 'production', 'journal', params],
    queryFn: () => api.get<{ rows: ProductionBatch[]; totalRows: number; page: number }>(`${PREPARATION_URL}/journal`, { params }).then((r) => r.data),
  });
}
export async function downloadProductionRegister(filters: ProductionFilters, columns: string[]) {
  const response = await api.get<Blob>(`${PREPARATION_URL}/journal/export.xlsx`, { params: { ...filters, columns: columns.join(',') }, responseType: 'blob' });
  downloadWarehouseWorkbook(response.data, 'Производства.xlsx');
}
export function useProductionBatches(id: string) {
  return useQuery({
    queryKey: [...KEY, 'production', id],
    queryFn: () => get<ProductionBatch[]>(`${PREPARATION_URL}/${id}/batches`),
  });
}
export function useProductionBatch(id: string) {
  return useQuery({
    queryKey: [...KEY, 'production', 'batch', id],
    queryFn: () => get<ProductionBatch>(`${PREPARATION_URL}/batches/${id}`),
  });
}
export function usePreparationMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: KEY });
  const create = useMutation({
    mutationFn: (body: { name: string; unit: UnitCode }) =>
      api.post<PreparedIngredient>(PREPARATION_URL, body).then((r) => r.data),
    onSuccess: invalidate,
  });
  const saveRecipe = useMutation({
    mutationFn: ({ id, ...body }: PreparationRecipeInput & { id: string }) =>
      api.put<PreparationRecipe>(`${PREPARATION_URL}/${id}/recipe`, body).then((r) => r.data),
    onSuccess: invalidate,
  });
  const produce = useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      warehouseId: string;
      quantity: number;
      unit: UnitCode;
      plannedQuantity?: number;
      requestKey?: string;
      batchNumber?: string;
      comment?: string;
      expiresAt?: string;
      items?: { ingredientId: string; quantity: number; unit: UnitCode }[];
    }) =>
      api
        .post<{
          batchId: string;
          quantity: number;
          unit: string;
          warehouseId: string | null;
          totalCost: number | null;
        }>(`${PREPARATION_URL}/${id}/batches`, body)
        .then((r) => r.data),
    onSuccess: invalidate,
  });
  const reverseBatch = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.post(`${PREPARATION_URL}/batches/${id}/reverse`, { reason }),
    onSuccess: invalidate,
  });
  return { create, saveRecipe, produce, reverseBatch };
}

// ---------- Закупки ----------

type PurchaseListParams = {
  status: string;
  paymentStatus?: string;
  search: string;
  warehouseId?: string;
  suppliers?: string[];
  categories?: string[];
  accounts?: string[];
  from?: string;
  to?: string;
  dateSort?: 'asc' | 'desc';
  enabled?: boolean;
};

export function purchaseListQuery(params: PurchaseListParams) {
  const q = warehouseQuery(params.warehouseId);
  if (params.status) q.set('status', params.status);
  if (params.paymentStatus) q.set('paymentStatus', params.paymentStatus);
  if (params.search) q.set('search', params.search);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  if (params.dateSort) q.set('dateSort', params.dateSort);
  params.suppliers?.forEach((name) => q.append('suppliers', name));
  params.categories?.forEach((name) => q.append('categories', name));
  params.accounts?.forEach((name) => q.append('accounts', name));
  return q;
}

export function usePurchases(params: PurchaseListParams) {
  const q = purchaseListQuery(params);
  return useQuery({
    queryKey: [...KEY, 'purchases', params],
    enabled: params.enabled ?? true,
    queryFn: () => get<Purchase[]>(`/admin/warehouse/purchases?${q.toString()}`),
  });
}

export function usePurchase(id: string | null) {
  return useQuery({
    queryKey: [...KEY, 'purchase', id],
    queryFn: () => get<Purchase>(`/admin/warehouse/purchases/${id}`),
    enabled: !!id,
  });
}

export function usePurchasesOverview(warehouseId?: string) {
  return useQuery({
    queryKey: [...KEY, 'purchases', 'overview', warehouseId],
    queryFn: () =>
      get<PurchasesOverview>(`/admin/warehouse/purchases/overview?${warehouseQuery(warehouseId)}`),
  });
}

export interface CreatePurchaseInput {
  payments?: PurchasePaymentInput[];
  requestKey?: string;
  supplierId?: string;
  note?: string;
  attachments?: string[];
  discount?: number;
  date?: string;
  effectiveAt?: string | null;
  warehouseId?: string;
  supplier: string;
  items: {
    ingredientId: string;
    packageId?: string;
    quantity: number;
    unit?: string;
    purchasePrice?: number;
    total?: number;
  }[];
  complete?: boolean;
}

export interface UpdatePurchaseInput {
  payments?: PurchasePaymentInput[];
  reversePayments?: string[];
  paymentRequestKey?: string;
  expectedUpdatedAt?: string;
  correctionReason?: string;
  warehouseId?: string;
  complete?: boolean;
  supplierId?: string;
  note?: string;
  attachments?: string[];
  discount?: number;
  id: string;
  date?: string;
  effectiveAt?: string | null;
  supplier?: string;
  items?: {
    purchaseItemId?: string;
    ingredientId: string;
    packageId?: string;
    quantity: number;
    unit?: string;
    purchasePrice?: number;
    total?: number;
  }[];
}

export function usePurchaseMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: KEY });
  const invalidatePayment = () => Promise.all([invalidate(), qc.invalidateQueries({ queryKey: financeKey }),
    qc.invalidateQueries({ queryKey: cashShiftKey })]);
  const create = useMutation({
    mutationFn: (body: CreatePurchaseInput) =>
      api.post<Purchase>('/admin/warehouse/purchases', body).then((r) => r.data),
    onSuccess: (_, input) => input.payments?.length ? invalidatePayment() : invalidate(),
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: UpdatePurchaseInput) =>
      api.patch<Purchase>(`/admin/warehouse/purchases/${id}`, body).then((r) => r.data),
    onSuccess: (_, input) => input.payments?.length || input.reversePayments?.length ? invalidatePayment() : invalidate(),
  });
  const complete = useMutation({
    mutationFn: (id: string) =>
      api.post<Purchase>(`/admin/warehouse/purchases/${id}/complete`).then((r) => r.data),
    onSuccess: invalidate,
  });
  const cancel = useMutation({
    mutationFn: (id: string) =>
      api.post<Purchase>(`/admin/warehouse/purchases/${id}/cancel`).then((r) => r.data),
    onSuccess: invalidate,
  });
  return { create, update, complete, cancel };
}

export function usePurchaseTaxOptions(enabled: boolean) {
  return useQuery({ queryKey: [...KEY, 'purchase-tax-options'], enabled,
    queryFn: () => get<{ id: string; name: string; rate: string }[]>('/admin/warehouse/purchases/tax-options') });
}

export function useLastPurchasePrices(ingredientIds: string[], warehouseId?: string, excludePurchaseId?: string, before?: string) {
  const ids = [...new Set(ingredientIds.filter(Boolean))].sort().join(',');
  const query = new URLSearchParams({ ingredientIds: ids });
  if (warehouseId) query.set('warehouseId', warehouseId);
  if (excludePurchaseId) query.set('excludePurchaseId', excludePurchaseId);
  if (before) query.set('before', before);
  return useQuery({
    queryKey: [...KEY, 'last-purchase-prices', ids, warehouseId, excludePurchaseId, before],
    enabled: !!ids,
    queryFn: async () => {
      type LastPrice = { ingredientId: string; unit: string; unitCode: UnitCode; unitPrice: number; date: string; purchaseId: string; supplier: string };
      const selected = ids.split(',');
      const prices: LastPrice[] = [];
      for (let offset = 0; offset < selected.length; offset += 60) {
        const batch = new URLSearchParams(query);
        batch.set('ingredientIds', selected.slice(offset, offset + 60).join(','));
        prices.push(...await get<LastPrice[]>(`/admin/warehouse/purchases/last-prices?${batch}`));
      }
      return prices;
    },
  });
}

// ---------- Движения ----------

export interface MovementsFilter {
  warehouseId?: string;
  from?: string;
  to?: string;
  ingredientId?: string;
  type?: string;
  sourceType?: string;
  search?: string;
}

function movementsQuery(f: MovementsFilter) {
  const q = warehouseQuery(f.warehouseId);
  if (f.from) q.set('from', f.from);
  if (f.to) q.set('to', f.to);
  if (f.ingredientId) q.set('ingredientId', f.ingredientId);
  if (f.type) q.set('type', f.type);
  if (f.sourceType) q.set('sourceType', f.sourceType);
  if (f.search) q.set('search', f.search);
  return q.toString();
}

export function useMovements(filter: MovementsFilter) {
  const qs = movementsQuery(filter);
  return useQuery({
    queryKey: [...KEY, 'movements', qs],
    queryFn: () => get<StockMovement[]>(`/admin/warehouse/movements?${qs}`),
  });
}

export function useMovementsSummary(filter: MovementsFilter) {
  const qs = movementsQuery(filter);
  return useQuery({
    queryKey: [...KEY, 'movements', 'summary', qs],
    queryFn: () => get<MovementsSummary>(`/admin/warehouse/movements/summary?${qs}`),
  });
}

// ---------- Форматирование ----------

/** «ЗКП-000142» из номера закупки. */
export function purchaseNumber(n: number): string {
  return `ЗКП-${String(n).padStart(6, '0')}`;
}

/** Количество с единицей измерения: 0.12 кг, 5 шт. */
export function qty(value: number, unit: string): string {
  const rounded = Math.round(value * 1000) / 1000;
  const str = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
  return `${str} ${unit}`;
}

export function useWarehouseDishes(search: string) {
  return useQuery({
    queryKey: [...KEY, 'recipe-dishes', search],
    queryFn: () =>
      get<
        {
          id: string;
          name: string;
          price: string;
          category?: { name: string };
          isSet?: boolean;
          hasDirectStock?: boolean;
          hasRecipe?: boolean;
          catalogKind?: 'goods' | 'recipe';
          stockIngredientId?: string | null;
        }[]
      >(`/admin/warehouse/dishes?${new URLSearchParams({ search })}`),
  });
}
