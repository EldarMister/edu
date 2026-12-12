import { Fragment, useId, useState, type ReactNode } from 'react';
import { Select } from '@/components/Select';
import { usePermissions } from '@/hooks/usePermissions';
import { api, apiError } from '@/lib/api';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { useAuth } from '@/store/auth';
import { PROCESSING_METHODS, qty, useBalances, useIngredientCategories, useIngredientMutations, useIngredients, type Ingredient } from './api';
import { QueryState } from './WarehouseUi';
import { usePageFilter, usePageFilters } from './workspace-route';
import { useWarehousePolicy } from './settings-api';
import { UNIT_OPTIONS, unitConversionFactor } from './units';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from '../WorkspaceHeader';
import { WorkspaceSearch } from '../WorkspaceSearch';
import { BalanceSupplies } from './BalanceSupplies';
import './balance-workspace.css';
import './preparation-poster.css';
import { balanceMoney, balanceQuantity, balanceValue, stockQuantity } from './balance-format';
import { CatalogueUsage, PreparationComposition } from './CatalogueDetails';
import { ChoiceFilter, MultiChoiceFilter, multiFilterValues } from '../../components/FilterDropdown';
import { visibleWarehouseColumns, WarehouseColumnSettings } from './WarehouseColumnSettings';
import { useVatEnabled } from '@/features/settings/api';
import { RecipeExportButton } from './RecipeExportButton';
import { printReport, exportCsv } from '@/lib/report-output';
import { IngredientImportButton } from './IngredientImportButton';
import { PreparationCost } from './PreparationCost';
import { IconExport, IconPrinter } from '../../components/icons';
import { ToolButton } from '@/features/admin/components/ToolButton';
import { ColumnButton } from '../../components/ColumnControl';
import { RowIconButton } from '../../components/RowIconButton';
import { RowActionMenu } from '../../components/RowActionMenu';
import { balanceCategoryKey, ingredientCategoryOptions, unpackBalanceCategoryKeys } from './ingredient-category-options';
import { NewIngredientCategory } from './NewIngredientCategory';
import { RemoveDirectoryEntry } from './RemoveDirectoryEntry';

const balanceColumns = {
  name: { label: 'Название', width: 210 },
  warehouse: { label: 'Склад', width: 155, optional: true },
  kind: { label: 'Тип', width: 130 },
  category: { label: 'Категория', width: 130 },
  stock: { label: 'Остатки', width: 125, numeric: true },
  unit: { label: 'Ед. измерения', width: 130, optional: true },
  cost: { label: 'Учётная себестоимость', width: 150, numeric: true, costs: true, optional: true },
  costWithVat: { label: 'Себестоимость с НДС', width: 160, numeric: true, costs: true },
  totalWithVat: { label: 'Сумма с НДС', width: 120, numeric: true, costs: true },
  lastPurchasePrice: { label: 'Себестоимость последней поставки', width: 180, numeric: true, costs: true, optional: true },
  retailValue: { label: 'Сумма по ценам реализации', width: 175, numeric: true, costs: true, optional: true },
  total: { label: 'Учётная сумма', width: 120, numeric: true, costs: true, optional: true },
  limit: { label: 'Лимит', width: 125, numeric: true },
} satisfies Record<string, { label: string; width: number; numeric?: boolean; costs?: boolean; optional?: boolean }>;
type BalanceColumn = keyof typeof balanceColumns;

const vatColumns = new Set<BalanceColumn>(['costWithVat', 'totalWithVat']);
/** Without VAT the «с НДС» pair repeats the book values: show those as plain «Себестоимость» and «Сумма». */
function columnSpec(key: BalanceColumn, vat: boolean): { label: string; width: number; numeric?: boolean; costs?: boolean; optional?: boolean } {
  if (vat) return balanceColumns[key];
  if (key === 'cost') return { ...balanceColumns.cost, label: 'Себестоимость', optional: false };
  if (key === 'total') return { ...balanceColumns.total, label: 'Сумма', optional: false };
  return balanceColumns[key];
}

const ingredientColumns = {
  name: { label: 'Название', width: 160 },
  category: { label: 'Категория', width: 110 },
  unit: { label: 'Ед. измерения', width: 105 },
  pieceWeight: { label: 'Вес / объём штуки', width: 140, numeric: true, optional: true },
  losses: { label: 'Потери', width: 145 },
  stock: { label: 'Остатки на складах', width: 150, numeric: true },
  cost: { label: 'Себестоимость', width: 115, numeric: true, costs: true },
  total: { label: 'Сумма остатков', width: 115, numeric: true, costs: true },
} satisfies Record<string, { label: string; width: number; numeric?: boolean; costs?: boolean; optional?: boolean }>;
type IngredientColumn = keyof typeof ingredientColumns;

function ingredientColumnSpec(key: IngredientColumn): { label: string; width: number; numeric?: boolean; costs?: boolean; optional?: boolean } {
  return ingredientColumns[key];
}

export type StockFilter = '' | 'low' | 'empty';
export function IngredientsTab({
  warehouseId,
  warehouseIds,
  warehouseName,
  filter,
  onFilter,
  onOpen,
  onCreate,
  onHistory,
  onProduce,
  onCopyPreparation,
  catalogue = false,
  filters,
  warehouseFiltered = false,
}: {
  warehouseId?: string;
  warehouseIds?: string;
  warehouseFiltered?: boolean;
  warehouseName?: string;
  filter: StockFilter;
  onFilter: (value: StockFilter) => void;
  onOpen: (item: Ingredient) => void;
  onCreate: () => void;
  onHistory: (id: string) => void;
  onProduce: (item: Ingredient) => void;
  onCopyPreparation?: (item: Ingredient) => void;
  catalogue?: false | 'ingredients' | 'packaging' | 'preparations';
  filters?: ReactNode;
}) {
  const { can, canEditSection, effectiveRole } = usePermissions();
  const userId = useAuth((state) => state.user?.id);
  const costs = can('actions.warehouseCosts');
  const canExport = (effectiveRole === 'OWNER' || effectiveRole === 'ADMIN') && costs && can('actions.exportReports');
  const columnStorageKey = `edu-pos-balance-columns:${userId ?? ''}`;
  const [columnFilter, setColumnFilter] = useState(() => {
    if (catalogue || !userId) return '';
    try { return localStorage.getItem(columnStorageKey) ?? ''; }
    catch { return ''; }
  });
  const [columnsOpen, setColumnsOpen] = useState<HTMLButtonElement | null>(null);
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [removing, setRemoving] = useState<Ingredient | null>(null);
  const { remove } = useIngredientMutations();
  // «Упаковки» устроены как «Ингредиенты»: тот же справочник, категории, поставки и техкарты.
  const ingredientCatalogue = catalogue === 'ingredients' || catalogue === 'packaging';
  const categoryQuery = useIngredientCategories(ingredientCatalogue);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const vat = useVatEnabled();
  const balanceSpec = (key: BalanceColumn) => columnSpec(key, vat);
  const columnOptions = (Object.keys(balanceColumns) as BalanceColumn[])
    .filter((key) => (costs || !balanceSpec(key).costs) && (vat || !vatColumns.has(key)));
  const defaultColumns = columnOptions.filter((key) => !balanceSpec(key).optional);
  // A saved «с НДС» choice maps onto the plain columns when the cafe has no VAT.
  const savedColumns = vat ? columnFilter : columnFilter.replace(/\bcostWithVat\b/, 'cost').replace(/\btotalWithVat\b/, 'total');
  const columns = savedColumns ? visibleWarehouseColumns(savedColumns, columnOptions) : defaultColumns;
  const dataColumns = columns.slice(1);
  const suppliesVisible = can('actions.warehouseReports') && costs;
  const preparedCatalogue = catalogue === 'preparations';
  const prepLabels: Record<string, string> = { name: 'Название', output: 'Выход', cost: 'Себестоимость' };
  const prepAvailable = costs ? ['name', 'output', 'cost'] : ['name', 'output'];
  const [prepPreference, savePrepColumns] = useColumnPreference('menu-preparations');
  const prepColumns = visibleWarehouseColumns(prepPreference, prepAvailable);
  const canExportPreparations = preparedCatalogue && can('sections.menu') && can('actions.exportReports');
  const [ingredientColumnPreference, saveIngredientColumns] = useColumnPreference('menu-ingredients');
  const [ingredientColumnsOpen, setIngredientColumnsOpen] = useState<HTMLButtonElement | null>(null);
  const ingredientOptions = (Object.keys(ingredientColumns) as IngredientColumn[]).filter((key) => costs || !ingredientColumnSpec(key).costs);
  const ingredientDefaults = ingredientOptions.filter((key) => !ingredientColumnSpec(key).optional);
  const selectedIngredientColumns = ingredientColumnPreference
    ? visibleWarehouseColumns(ingredientColumnPreference, ingredientOptions) : ingredientDefaults;
  const ingredientDataColumns = selectedIngredientColumns.slice(1);
  const catalogueColumnCount = (preparedCatalogue ? prepColumns.length : selectedIngredientColumns.length) + 1;
  const [balanceFilters, updateBalanceFilters] = usePageFilters({ search: '', kind: '', category: '', categoryId: '', uncataloguedCategory: '', unit: '', stockFilter: '',
    warehouse: '', balanceWarehouses: '', balancePage: '1', balanceExpanded: '', balanceSort: 'asc' });
  const { search, kind, category, unit, balanceExpanded: expanded, balanceSort: sort } = balanceFilters;
  function setBalanceFilter(patch: Partial<typeof balanceFilters>) {
    updateBalanceFilters({ ...patch, balancePage: '1', balanceExpanded: '' });
  }
  const setExpanded = (value: string) => updateBalanceFilters({ balanceExpanded: value });
  const [catalogueExpanded, setCatalogueExpanded] = usePageFilter('catalogueExpanded');
  const catalogueDetailsOpen = new Map(catalogueExpanded.split(',').flatMap((entry) => {
    const divider = entry.indexOf(':');
    const kind = entry.slice(0, divider), id = entry.slice(divider + 1);
    return id && (kind === 'composition' || kind === 'usage') ? [[id, kind] as const] : [];
  }));
  const detailId = useId();
  const [catalogueSort, setCatalogueSort] = usePageFilter('nameSort', 'asc');
  const balanceKinds = multiFilterValues(kind);
  const balanceCategories = multiFilterValues(category);
  const categoryIds = multiFilterValues(balanceFilters.categoryId);
  const categoryTexts = multiFilterValues(balanceFilters.uncataloguedCategory);
  const chosenCategories = [...categoryIds.map((id) => balanceCategoryKey('id', id)),
    ...categoryTexts.map((name) => balanceCategoryKey('text', name)),
    ...balanceCategories.map((name) => balanceCategoryKey('legacy', name))];
  const policy = useWarehousePolicy();
  const production = policy.data?.warehouseProductionEnabled || policy.data?.productionInUse;
  const searchText = search.trim().toLocaleLowerCase();
  const params = new URLSearchParams({ columns: columns.join(','), sort: sort === 'desc' ? 'desc' : 'asc' });
  if (warehouseId) params.set('warehouseId', warehouseId);
  if (warehouseIds) params.set('warehouseIds', warehouseIds);
  if (searchText) params.set('search', search.trim().slice(0, 160));
  if (unit) params.set('unit', unit);
  if (filter === 'low' || filter === 'empty') params.set('stockFilter', filter);
  balanceKinds.forEach((value) => params.append('kinds', value));
  balanceCategories.forEach((value) => params.append('categories', value));
  categoryIds.forEach((id) => params.append('categoryIds', id));
  categoryTexts.forEach((name) => params.append('uncataloguedCategories', name));
  const pageSize = 50;
  const requestedPage = Number(balanceFilters.balancePage);
  const balances = useBalances(new URLSearchParams([...params, ['page', String(
    Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 1000000) : 1)], ['pageSize', String(pageSize)]]), !catalogue);
  const catalogueQuery = useIngredients('', warehouseId, !!catalogue);
  const query = catalogue ? catalogueQuery : balances;
  const catalogueRows = (catalogueQuery.data ?? []).filter((item) =>
    preparedCatalogue
      ? item.isPrepared
      : catalogue === 'ingredients'
        ? !item.isPrepared && item.kind !== 'goods' && item.kind !== 'beverage' && item.kind !== 'packaging'
        : catalogue === 'packaging'
          ? item.kind === 'packaging'
          : true,
  );
  const rows = catalogue ? catalogueRows.filter(
    (item) =>
      (!searchText ||
        [item.name, item.category].some((value) =>
          value?.toLocaleLowerCase().includes(searchText),
        )) &&
      (!category || item.category === category) && (!balanceFilters.categoryId || item.categoryId === balanceFilters.categoryId) &&
      (!unit || item.displayUnit === unit) &&
      (preparedCatalogue || !filter || (filter === 'empty' ? item.stock <= 0 : item.isLow && item.stock > 0)),
  ).sort((a, b) => a.name.localeCompare(b.name, 'ru') * (catalogueSort === 'desc' ? -1 : 1)) : balances.data?.rows ?? [];
  const categories = catalogue ? [...new Set([
    ...(categoryQuery.data ?? []).map(({ name }) => name),
    ...catalogueRows.flatMap((item) => item.category ? [item.category] : []),
  ])].sort((a, b) => a.localeCompare(b, 'ru'))
    : balances.data?.categories ?? [];
  const categoryRecords = ingredientCategoryOptions(catalogue ? categoryQuery.data ?? [] : balances.data?.categoryOptions ?? []);
  const labelById = new Map(categoryRecords.map((option) => [option.value, option.label]));
  const ingredientOptionsForFilter = [
    ...categoryRecords.map((option) => ({ value: option.id ? balanceCategoryKey('id', option.id) : balanceCategoryKey('legacy', option.name), label: option.label })),
    ...categories.filter((name) => !categoryRecords.some((row) => row.name === name) || name === category)
      .map((name) => ({ value: balanceCategoryKey('legacy', name), label: name })),
  ].filter((option, index, all) => all.findIndex(({ value }) => value === option.value) === index);
  const balanceOptionsForFilter = balances.data?.categoryOptions ? [
    { value: balanceCategoryKey('text', ''), label: 'Без категории' },
    ...categoryRecords.flatMap((option) => option.id ? [{ value: balanceCategoryKey('id', option.id), label: option.label }] : []),
    ...(balances.data.uncataloguedCategories ?? []).map((name) => ({ value: balanceCategoryKey('text', name),
      label: categoryRecords.some((option) => option.name === name) ? name + ' · складские позиции' : name })),
    ...balanceCategories.map((name) => ({ value: balanceCategoryKey('legacy', name), label: name || 'Без категории' })),
  ] : [{ value: balanceCategoryKey('legacy', ''), label: 'Без категории' },
    ...categories.map((name) => ({ value: balanceCategoryKey('legacy', name), label: name }))];
  const categoryLabel = (item: Ingredient) => item.categoryId ? labelById.get(item.categoryId) ?? item.category : item.category;
  const totalRows = balances.data?.totalRows ?? 0;
  const page = balances.data?.page ?? 1;
  const lastPage = Math.ceil(totalRows / pageSize);
  const virtual = (item: Ingredient) => !!item.isPrepared && item.preparationMode === 'virtual';
  const unitCost = (item: Ingredient) => (virtual(item) ? (item.recipeUnitCost ?? null) : item.avgCost);
  // Like Poster, a never-priced position with nothing in stock shows 0,00 rather than an unknown cost.
  const balanceCost = (item: Ingredient) => unitCost(item) ?? (!virtual(item) && item.stock === 0 ? 0 : null);
  const listCost = (item: Ingredient) =>
    preparedCatalogue ? (item.recipeTotalCost ?? null) : unitCost(item);
  const amount = balanceMoney;
  const stock = (item: Ingredient) => (virtual(item) ? 'По рецепту' : stockQuantity(item.stock, item));
  const kindLabel = (item: Ingredient) =>
    item.kind === 'prepared_dish' ? 'Готовое блюдо' : item.isPrepared ? 'Полуфабрикат' : ['goods', 'beverage'].includes(item.kind ?? '') ? 'Товар' : item.kind === 'packaging' ? 'Упаковка' : item.kind === 'consumable' ? 'Расходник' : 'Ингредиент';
  const includeUnit = !columns.includes('unit');
  const threshold = (item: Ingredient) => virtual(item) ? '—'
    : item.lowStockThreshold.toLocaleString('ru-RU', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
      + (includeUnit ? ` ${item.unit}` : '');
  const output = (item: Ingredient) =>
    item.recipeOutputQuantity != null && item.recipeOutputUnit
      ? balanceQuantity(item.recipeOutputQuantity * (unitConversionFactor(item.recipeOutputUnit, item.displayUnit) ?? 1), item.unit, item.unitType)
      : 'Не задан';
  const valuedRows = rows.filter((item) => !virtual(item));
  const total = catalogue ? valuedRows.reduce((sum, item) => sum + (balanceValue(item) ?? 0), 0) : balances.data?.stockValue ?? 0;
  const unknown = catalogue ? valuedRows.some((item) => item.avgCost == null && item.stockBase !== 0) : !!balances.data?.incompleteStockValue;
  const toggleCatalogue = (id: string, kind: 'usage' | 'composition') => {
    const next = new Map(catalogueDetailsOpen);
    if (next.get(id) === kind) next.delete(id); else next.set(id, kind);
    setCatalogueExpanded([...next].map(([id, kind]) => `${kind}:${id}`).join(','));
  };
  const catalogueDetails = (item: Ingredient) => (
    <div className="poster-catalogue-detail" role="region" aria-label={`${catalogueDetailsOpen.get(item.id) === 'composition' ? 'Состав' : 'Использование'}: ${item.name}`}>
      {catalogueDetailsOpen.get(item.id) === 'composition'
        ? <PreparationComposition id={item.id} warehouseId={warehouseId} />
        : <CatalogueUsage id={item.id} prepared={preparedCatalogue} />}
    </div>
  );
  const canEditItem = can(preparedCatalogue ? 'actions.warehouseRecipes' : 'actions.warehouseSettings');
  const canCreate = (!catalogue || canEditSection('menu')) && canEditSection('warehouse') &&
    (preparedCatalogue ? can('actions.warehouseRecipes') : can('actions.warehouseReceive'));
  const manageIngredients = ingredientCatalogue && canEditItem && canEditSection('warehouse') && canEditSection('menu');
  const actions = (item: Ingredient) => {
    const canProduce = production && item.isPrepared && item.preparationMode !== 'virtual' && can('actions.warehouseProduce');
    if (preparedCatalogue) {
      const menu = [
        ...(canCreate && onCopyPreparation ? [{ label: 'Копировать', onAction: () => onCopyPreparation(item) }] : []),
        ...(canProduce ? [{ label: 'Приготовить', onAction: () => onProduce(item) }] : []),
      ];
      return <div className="poster-row-actions poster-preparation-row-actions">
        <button type="button" aria-label={`Состав: ${item.name}`}
          aria-expanded={catalogueDetailsOpen.get(item.id) === 'composition'}
          onClick={() => toggleCatalogue(item.id, 'composition')}>Состав</button>
        <button type="button" aria-label={`${canEditItem ? 'Редактировать' : 'Открыть'}: ${item.name}`}
          onClick={() => onOpen(item)}>{canEditItem ? 'Ред.' : 'Открыть'}</button>
        {menu.length > 0 && <RowActionMenu label={item.name} actions={menu} />}
      </div>;
    }
    return (
    <div className={`poster-row-actions ${catalogue ? 'justify-end' : 'poster-balance-actions'}`}>
      {catalogue && (
        <RowIconButton icon="details" label={`Детали: ${item.name}`}
          expanded={catalogueDetailsOpen.get(item.id) === 'usage'} onClick={() => toggleCatalogue(item.id, 'usage')} />
      )}
      {!catalogue && can('actions.warehouseReports') && costs && (
        <button type="button" onClick={() => onHistory(item.id)}>
          История
        </button>
      )}
      {catalogue && canEditItem ? (
        <RowIconButton icon="edit" label={`Редактировать: ${item.name}`} onClick={() => onOpen(item)} />
      ) : (
        <button type="button" onClick={() => onOpen(item)}>{canEditItem ? 'Изменить' : 'Открыть'}</button>
      )}
      {manageIngredients && <RowActionMenu label={item.name} action="Удалить"
        onAction={() => { remove.reset(); setRemoving(item); }} />}
      {canProduce && (
          <button type="button" onClick={() => onProduce(item)}>
            Приготовить
          </button>
        )}
    </div>
    );
  };
  const details = (item: Ingredient, id: string) => (
    <div id={id} className="poster-balance-detail" aria-label={`Поставки: ${item.name}`}>
      {suppliesVisible && (
        <>
          <div className="poster-balance-detail-heading"><h3>Поставки</h3>{actions(item)}</div>
          <BalanceSupplies
            key={`${warehouseId ?? warehouseIds ?? 'all'}:${item.id}`}
            ingredientId={item.id}
            warehouseId={warehouseId}
            warehouseIds={warehouseIds}
            unitType={item.unitType}
          />
        </>
      )}
      {!suppliesVisible && actions(item)}
    </div>
  );
  const toggle = (item: Ingredient, id: string) => (
    <button
      type="button"
      className="poster-balance-toggle flex min-w-0 w-full items-center gap-3 text-left"
      aria-expanded={expanded === item.id}
      aria-controls={expanded === item.id ? id : undefined}
      onClick={() => setExpanded(expanded === item.id ? '' : item.id)}
      title={item.name}
    >
      <svg aria-hidden viewBox="0 0 16 16" fill="none" stroke="currentColor"
        className={`shrink-0 transition-transform ${expanded === item.id ? 'rotate-90' : ''}`}>
        <path d="m6 3 5 5-5 5" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="truncate">{item.name}</span>
    </button>
  );
  const stockOptions = [{ value: 'low', label: 'Ниже лимита' }, { value: 'empty', label: 'Закончилось' }];
  const unitFilter = <Select ariaLabel="Единица измерения" className="poster-filter max-w-52" value={unit}
    onChange={(value) => setBalanceFilter({ unit: value })}
    options={[{ value: '', label: 'Ед. измерения' }, ...UNIT_OPTIONS]} />;
  // The catalogue keeps its own filter menu; the balance register uses the shared dropdown filters.
  const stockSelect = <Select ariaLabel="Остатки" className="w-full" value={filter}
    onChange={(value) => onFilter(value as StockFilter)}
    options={[{ value: '', label: 'Все остатки' }, ...stockOptions]} />;
  const filtered = !!(
    searchText ||
    chosenCategories.length ||
    unit ||
    (!catalogue && kind) ||
    (!preparedCatalogue && filter)
  );
  const guideKey = 'edu-preparation-guide:' + (userId ?? '');
  const [hiddenGuide, setHiddenGuide] = useState(() => {
    try { return localStorage.getItem(guideKey) === 'hidden' ? guideKey : ''; } catch { return ''; }
  });
  const showGuide = preparedCatalogue && catalogueQuery.isSuccess && catalogueRows.length === 0 && hiddenGuide !== guideKey;
  function hideGuide() {
    setHiddenGuide(guideKey);
    try { localStorage.setItem(guideKey, 'hidden'); } catch { /* Keep hidden in this session. */ }
  }
  const totalColumns = columns.filter((key) => key === 'total' || key === 'totalWithVat');
  const totals = {
    total: amount(total),
    totalWithVat: balances.data?.stockValueWithVat == null ? 'Требует сверки' : amount(balances.data.stockValueWithVat),
  };
  const showTotal = !preparedCatalogue && costs && rows.length > 0 &&
    (catalogue ? selectedIngredientColumns.includes('total') : totalColumns.length > 0);
  const totalLabel = unknown ? 'Известная стоимость' : catalogue ? 'Итого' : 'Всего';
  function ingredientCell(item: Ingredient, key: IngredientColumn): ReactNode {
    switch (key) {
      case 'name': return item.name;
      case 'category': return categoryLabel(item) || 'Без категории';
      case 'unit': return item.unit;
      case 'pieceWeight': return item.unitType !== 'count' ? '—' : [item.pieceWeightGrams != null && qty(item.pieceWeightGrams, 'г'),
        item.pieceVolumeMl != null && qty(item.pieceVolumeMl, 'мл')].filter(Boolean).join(' · ') || '—';
      case 'losses': {
        // Only the methods that lose weight, named: four bare «0%» said nothing about which loss is which.
        const text = lossText(item);
        return text ? <span className="text-sm">{text}</span> : <span className="block md:text-center">—</span>;
      }
      case 'stock': return stock(item);
      case 'cost': {
        const value = listCost(item);
        return value == null ? '—' : amount(value);
      }
      case 'total': {
        const value = balanceValue(item);
        return value == null ? '—' : amount(value);
      }
    }
  }
  function balanceCell(item: Ingredient, key: BalanceColumn) {
    switch (key) {
      case 'warehouse': return warehouseName || 'Все склады';
      case 'kind': return kindLabel(item);
      case 'category': return categoryLabel(item) || '—';
      case 'stock': return virtual(item) ? 'По рецепту' : stockQuantity(item.stock, item, includeUnit);
      case 'unit': return item.unit;
      case 'cost': {
        const cost = balanceCost(item);
        return cost == null ? 'Не рассчитана' : amount(cost);
      }
      case 'costWithVat': return virtual(item) ? '—' : item.avgCostWithVat == null ? 'Требует сверки' : amount(item.avgCostWithVat);
      case 'totalWithVat': return virtual(item) ? '—' : item.stockValueWithVat == null ? 'Требует сверки' : amount(item.stockValueWithVat);
      case 'lastPurchasePrice': return item.lastPurchasePrice == null ? '—' : amount(item.lastPurchasePrice);
      case 'retailValue': return item.retailValue == null ? '—' : amount(item.retailValue);
      case 'total': return virtual(item) ? '—' : item.stockValue == null ? 'Не рассчитана' : amount(item.stockValue);
      case 'limit': return threshold(item);
      default: return item.name;
    }
  }

  async function exportBalances() {
    if (!canExport || exporting) return;
    setExporting(true);
    setExportError('');
    try {
      const response = await api.get<Blob>(`/admin/warehouse/ingredients/export.xlsx?${params}`, { responseType: 'blob' });
      const downloadUrl = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = 'Остатки.xlsx';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    } catch (error) {
      setExportError(apiError(error));
    } finally {
      setExporting(false);
    }
  }

  function reportCatalogue(print: boolean) {
    const title = preparedCatalogue ? 'Полуфабрикаты' : catalogue === 'packaging' ? 'Упаковки' : 'Ингредиенты';
    const headings = preparedCatalogue ? prepColumns.map((key) => prepLabels[key]) : selectedIngredientColumns.map((key) => ingredientColumnSpec(key).label);
    const data = rows.map((item) => preparedCatalogue ? prepColumns.map((key) => key === 'name' ? item.name : key === 'output' ? output(item)
      : listCost(item) == null ? '—' : amount(listCost(item)!)) : selectedIngredientColumns.map((key) => key === 'losses'
        ? lossText(item) || '—'
        : key === 'category' && !print ? categoryLabel(item) ?? '' : String(ingredientCell(item, key))));
    if (print) {
      if (!printReport(title, '', headings, data)) setExportError('Разрешите открытие окна печати в браузере.');
    } else exportCsv(title, headings, data);
  }

  const packagingCatalogue = catalogue === 'packaging';
  const emptyState = (
    <div className="py-6 text-center">
      <p className="font-medium text-text-primary">
        {filtered
          ? 'Ничего не найдено'
          : preparedCatalogue
            ? 'Здесь будут ваши полуфабрикаты'
            : catalogue
              ? packagingCatalogue ? 'Здесь будут ваши упаковки' : 'Здесь будут ваши ингредиенты'
              : 'Здесь будут остатки на складе'}
      </p>
      <p className="mt-2 text-sm text-text-muted">
        {filtered
          ? 'Измените поиск или выбранные фильтры.'
          : preparedCatalogue
            ? 'Полуфабрикаты объединяют ингредиенты в заготовки для блюд.'
            : catalogue
              ? canCreate
                ? packagingCatalogue ? 'Нажмите «Добавить», чтобы создать первую упаковку: контейнер, пакет или коробку.' : 'Нажмите «Добавить», чтобы создать первый ингредиент.'
                : packagingCatalogue ? 'Упаковки появятся здесь после добавления в каталог.' : 'Ингредиенты появятся здесь после добавления в каталог.'
              : 'Добавьте позиции в каталог и оформите поставку.'}
      </p>
    </div>
  );
  return (
    <div className={preparedCatalogue ? 'poster-directory-surface poster-preparation-catalogue' : catalogue ? 'poster-directory-surface' : 'poster-balance-surface'}>
      <WorkspaceHeaderCount count={catalogue ? (query.data ? catalogueRows.length : undefined) : (balances.isSuccess ? totalRows : undefined)} />
      {catalogue && <WorkspaceHeaderActions>
        <div className="catalogue-header-actions">
          <ColumnButton expanded={!!ingredientColumnsOpen} onClick={(event) => setIngredientColumnsOpen(ingredientColumnsOpen ? null : event.currentTarget)} />
          {canExportPreparations && <RecipeExportButton kind="preparations" ids={rows.map(({ id }) => id)} pending={!catalogueQuery.isSuccess} />}
          {!preparedCatalogue && can('actions.exportReports') && <ToolButton icon={<IconExport aria-hidden="true" />} label="Экспорт CSV" disabled={!query.isSuccess}
            onClick={() => reportCatalogue(false)} />}
          {catalogue === 'ingredients' && canCreate && <IngredientImportButton />}
          <ToolButton icon={<IconPrinter aria-hidden="true" />} label="Печать" disabled={!query.isSuccess} onClick={() => reportCatalogue(true)} />
          {manageIngredients && <button type="button" className="workspace-tool"
            onClick={() => setCreatingCategory(true)}>Добавить категорию</button>}
          {canCreate && <button type="button" className="catalogue-add" onClick={onCreate}>Добавить</button>}
        </div>
      </WorkspaceHeaderActions>}
      {creatingCategory && <NewIngredientCategory onClose={() => setCreatingCategory(false)} />}
      {removing && <RemoveDirectoryEntry title={packagingCatalogue ? 'Удалить упаковку?' : 'Удалить ингредиент?'} pending={remove.isPending} error={remove.error}
        onClose={() => setRemoving(null)} onRemove={() => remove.mutate(removing.id, {
          onSuccess: () => setRemoving(null),
        })}>
        {packagingCatalogue ? 'Упаковка' : 'Ингредиент'} «{removing.name}» исчезнет из справочника. Существующие техкарты и складская история сохранятся.
      </RemoveDirectoryEntry>}
      {showGuide && <aside className="preparation-guide" aria-label="О полуфабрикатах">
        <span className="preparation-guide-symbol" aria-hidden="true">🥟</span>
        <div>
          <h2>{canCreate ? <button type="button" onClick={onCreate}>Добавьте полуфабрикат</button> : 'Полуфабрикаты'}</h2>
          <p>Объедините ингредиенты в заготовку и добавляйте её в состав блюд. Например, один раз укажите состав теста и используйте его в техкартах булочек и круассанов.</p>
        </div>
        <button type="button" className="preparation-guide-close" aria-label="Скрыть подсказку о полуфабрикатах" title="Скрыть подсказку"
          onClick={hideGuide}>×</button>
      </aside>}
      {catalogue && exportError && <p role="alert" className="py-2 text-sm text-danger">{exportError}</p>}
      {preparedCatalogue && ingredientColumnsOpen && <WarehouseColumnSettings anchor={ingredientColumnsOpen} columns={prepColumns} defaults={prepAvailable}
        label={(key) => prepLabels[key]} onClose={() => setIngredientColumnsOpen(null)}
        onChange={(selection) => { savePrepColumns(selection.join(',')); }} />}
      {ingredientCatalogue && ingredientColumnsOpen && <WarehouseColumnSettings anchor={ingredientColumnsOpen} columns={selectedIngredientColumns} defaults={ingredientOptions}
        resetColumns={ingredientDefaults} label={(key) => ingredientColumnSpec(key).label}
        onClose={() => setIngredientColumnsOpen(null)} onChange={(selection) => {
          const value = selection.join(',');
          saveIngredientColumns(value === ingredientDefaults.join(',') ? '' : value);
        }} />}
      {!catalogue && <>
        <WorkspaceHeaderActions>
          <ColumnButton expanded={!!columnsOpen} onClick={(event) => setColumnsOpen(columnsOpen ? null : event.currentTarget)} />
          {canExport && <ToolButton icon={<IconExport aria-hidden="true" />} label={exporting ? 'Выгрузка…' : 'Экспорт'} disabled={exporting || !query.isSuccess}
            onClick={() => void exportBalances()} />}
        </WorkspaceHeaderActions>
        {columnsOpen && <WarehouseColumnSettings anchor={columnsOpen} columns={columns} defaults={columnOptions} resetColumns={defaultColumns}
          label={(key) => balanceSpec(key).label} onClose={() => setColumnsOpen(null)}
          onChange={(selection) => {
            const selected = selection.join(',');
            const value = selected === defaultColumns.join(',') ? '' : selected;
            setColumnFilter(value);
            if (userId) {
              try { localStorage.setItem(columnStorageKey, value); }
              catch { /* The selection remains available in the open table. */ }
            }
          }} />}
        {exportError && <p role="alert" className="py-2 text-sm text-danger">{exportError}</p>}
      </>}
      <div className="poster-toolbar">
        <WorkspaceSearch label="Поиск позиции" placeholder="Быстрый поиск" value={search} onChange={(value) => setBalanceFilter({ search: value })} />
        {!catalogue && <>
          {filters}
          <MultiChoiceFilter label="Тип" value={kind} onChange={(value) => setBalanceFilter({ kind: value })}
            options={[
              { value: 'ingredient', label: 'Ингредиент' },
              { value: 'goods', label: 'Товар' },
              { value: 'preparation', label: 'Полуфабрикат' },
              { value: 'prepared_dish', label: 'Готовое блюдо' },
            ]} />
          <MultiChoiceFilter label="Категория" value={JSON.stringify(chosenCategories)}
            onChange={(value) => setBalanceFilter(unpackBalanceCategoryKeys(multiFilterValues(value)))}
            options={balanceOptionsForFilter} />
          <ChoiceFilter label="Единица измерения" value={unit} onChange={(value) => setBalanceFilter({ unit: value })} options={UNIT_OPTIONS} />
          <ChoiceFilter label="Остаток" value={filter} onChange={(value) => setBalanceFilter({ stockFilter: value })} options={stockOptions} />
        </>}
        {catalogue && !preparedCatalogue && <>
          <Select ariaLabel="Категория" className="poster-filter max-w-52" value={chosenCategories[0] ?? ''}
            onChange={(value) => {
              const chosen = ingredientOptionsForFilter.find((option) => option.value === value);
              const [type, key] = chosen ? JSON.parse(chosen.value) as [string, string] : ['', ''];
              setBalanceFilter({ categoryId: type === 'id' ? key : '', category: type === 'legacy' ? key : '' });
            }}
            options={[{ value: '', label: 'Категория' }, ...ingredientOptionsForFilter]} />
          {unitFilter}
        </>}
        {catalogue && <details className="relative">
          <summary className="cursor-pointer list-none text-sm text-primary">
            + Фильтр{filter || (preparedCatalogue && category) ? ' •' : ''}
          </summary>
          <div className="absolute left-0 top-full z-30 mt-2 w-60 space-y-3 border border-border bg-white p-3 shadow-md">
            {preparedCatalogue ? <Select ariaLabel="Категория" className="w-full" value={category}
              onChange={(value) => setBalanceFilter({ category: value })}
              options={[{ value: '', label: 'Все категории' }, ...categories.map((value) => ({ value, label: value }))]} />
              : stockSelect}
          </div>
        </details>}
        {!catalogue && (filtered || warehouseFiltered) && <button type="button" className="poster-balance-reset"
          onClick={() => setBalanceFilter({ search: '', kind: '', category: '', categoryId: '', uncataloguedCategory: '', unit: '', stockFilter: '', warehouse: '', balanceWarehouses: '' })}>
          Сбросить всё
        </button>}
      </div>
      <QueryState pending={query.isPending} error={query.error}>
        <div className="hidden overflow-x-auto md:block">
          <table className={`poster-table w-full ${catalogue ? `poster-catalogue-table ${preparedCatalogue ? 'poster-preparation-list min-w-[680px]' : ''}` : 'poster-balance-table table-fixed'}`}
            style={preparedCatalogue ? undefined : { minWidth: ingredientCatalogue
              ? selectedIngredientColumns.reduce((width, key) => width + ingredientColumnSpec(key).width, manageIngredients ? 140 : 100)
              : columns.reduce((width, key) => width + balanceSpec(key).width, 0) }}>
            {!catalogue && (
              <colgroup>
                {columns.map((key) => <col key={key} style={{ width: balanceSpec(key).width }} />)}
              </colgroup>
            )}
            {preparedCatalogue && <colgroup>
              {prepColumns.map((key) => <col key={key} className={`poster-preparation-col-${key}`} />)}
              <col className="poster-preparation-col-actions" />
            </colgroup>}
            <thead>
              <tr>
                <th aria-sort={(catalogue ? catalogueSort : sort) === 'desc' ? 'descending' : 'ascending'}>
                  {catalogue ? (
                    <button type="button" className="flex items-center gap-2"
                      onClick={() => setCatalogueSort(catalogueSort === 'desc' ? 'asc' : 'desc')}>
                      Название {preparedCatalogue
                        ? <span aria-hidden className="poster-preparation-sort" data-descending={catalogueSort === 'desc' || undefined} />
                        : <span aria-hidden>{catalogueSort === 'desc' ? '↓' : '↑'}</span>}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="flex items-center gap-2"
                      onClick={() => setBalanceFilter({ balanceSort: sort === 'desc' ? 'asc' : 'desc' })}
                    >
                      Название <span aria-hidden>{sort === 'desc' ? '↓' : '↑'}</span>
                    </button>
                  )}
                </th>
                {catalogue ? <>
                  {preparedCatalogue ? <>
                    {prepColumns.slice(1).map((key) => <th key={key} className="text-right">{prepLabels[key]}</th>)}
                  </> : ingredientDataColumns.map((key) => <th key={key} scope="col" data-column={key}
                    className={ingredientColumnSpec(key).numeric ? 'text-right' : key === 'losses' ? 'text-center' : undefined}>
                    {ingredientColumnSpec(key).label}
                  </th>)}
                  <th><span className="sr-only">Действия</span></th>
                </> : dataColumns.map((key) => <th key={key} scope="col" data-column={key} className={balanceSpec(key).numeric ? 'text-right' : undefined}>
                  {balanceSpec(key).label}
                </th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <Fragment key={item.id}>
                <tr data-expanded={(catalogue ? catalogueDetailsOpen.has(item.id) : expanded === item.id) ? 'true' : undefined}>
                  <td>
                    {catalogue ? <button
                      type="button"
                      className={`text-left ${preparedCatalogue ? 'text-primary' : 'text-text-primary'}`}
                      title={preparedCatalogue ? 'Где используется полуфабрикат' : packagingCatalogue ? 'Остатки и использование упаковки' : 'Остатки и использование ингредиента'}
                      aria-expanded={catalogueDetailsOpen.get(item.id) === 'usage'}
                      onClick={() => toggleCatalogue(item.id, 'usage')}
                    >
                      {item.name}
                    </button> : toggle(item, `${detailId}-desktop-${item.id}`)}
                  </td>
                  {catalogue ? <>
                    {preparedCatalogue ? <>
                      {prepColumns.slice(1).map((key) => <td key={key} data-column={key} className="text-right whitespace-nowrap">
                        {key === 'output' ? output(item) : <PreparationCost value={listCost(item)} known={item.knownRecipeTotalCost} />}
                      </td>)}
                    </> : ingredientDataColumns.map((key) => <td key={key} data-column={key}
                      className={ingredientColumnSpec(key).numeric ? 'text-right whitespace-nowrap tabular-nums' : undefined}>
                      {ingredientCell(item, key)}
                    </td>)}
                    <td>{actions(item)}</td>
                  </> : dataColumns.map((key) => {
                    const value = balanceCell(item, key);
                    return <td key={key} className={balanceSpec(key).numeric ? 'text-right whitespace-nowrap' : 'truncate'}
                      data-column={key} title={value}>{value}</td>;
                  })}
                </tr>
                {catalogue && catalogueDetailsOpen.has(item.id) && (
                  <tr className="poster-catalogue-detail-row">
                    <td colSpan={catalogueColumnCount}>
                      {catalogueDetails(item)}
                    </td>
                  </tr>
                )}
                {!catalogue && expanded === item.id && (
                  <tr className="poster-balance-detail-row">
                    <td colSpan={columns.length}>
                      {details(item, `${detailId}-desktop-${item.id}`)}
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
              {!rows.length && (
                <tr>
                  <td
                    colSpan={catalogue ? catalogueColumnCount : columns.length}
                    className="py-12 text-center text-text-muted"
                  >
                    {emptyState}
                  </td>
                </tr>
              )}
            </tbody>
            {showTotal && (
              <tfoot>
                {catalogue ? <tr>
                  <td>{totalLabel}</td>
                  {ingredientDataColumns.map((key) => <td key={key} className="whitespace-nowrap text-right tabular-nums">
                    {key === 'total' ? amount(total) : null}
                  </td>)}
                  <td />
                </tr> : <tr>
                  <td>{totalLabel}</td>
                  {dataColumns.map((key) => <td key={key} className="whitespace-nowrap text-right tabular-nums">
                    {key === 'total' || key === 'totalWithVat' ? totals[key] : null}
                  </td>)}
                </tr>}
              </tfoot>
            )}
          </table>
        </div>
        <div className="divide-y divide-border md:hidden">
          {rows.map((item) => (
            <article key={item.id} className="py-3">
              {catalogue ? <>
              <div className="flex items-start justify-between gap-3">
                <button type="button" className="text-left text-sm text-primary"
                  aria-expanded={catalogueDetailsOpen.get(item.id) === 'usage'}
                  onClick={() => toggleCatalogue(item.id, 'usage')}>
                  {item.name}
                </button>
                {preparedCatalogue && prepColumns.includes('cost') && (
                  <span className="shrink-0 text-sm">
                    <PreparationCost value={listCost(item)} known={item.knownRecipeTotalCost} />
                  </span>
                )}
              </div>
              {preparedCatalogue ? prepColumns.includes('output') && <div className="mt-1 flex justify-between gap-3 text-xs text-text-muted">
                <span>Выход</span><span>{output(item)}</span>
              </div> : ingredientDataColumns.length > 0 && <dl className="poster-balance-mobile-values mt-2">
                {ingredientDataColumns.map((key) => <div key={key}>
                  <dt>{ingredientColumnSpec(key).label}</dt><dd>{ingredientCell(item, key)}</dd>
                </div>)}
              </dl>}
              </> : <>
                {toggle(item, `${detailId}-mobile-${item.id}`)}
                {dataColumns.length > 0 && <dl className="poster-balance-mobile-values mt-2">
                  {dataColumns.map((key) => <div key={key}><dt>{balanceSpec(key).label}</dt><dd>{balanceCell(item, key)}</dd></div>)}
                </dl>}
              </>}
              {catalogue ? <div className="mt-2">{actions(item)}</div> : expanded === item.id && details(item, `${detailId}-mobile-${item.id}`)}
              {catalogue && catalogueDetailsOpen.has(item.id) && catalogueDetails(item)}
            </article>
          ))}
          {!rows.length && emptyState}
          {showTotal && (catalogue ? (
            <p className="flex justify-between py-3 text-sm font-medium">
              <span>{totalLabel}</span><span>{totals.total}</span>
            </p>
          ) : (
            <div className="py-3 text-sm">
              <p className="font-medium">{totalLabel}</p>
              <dl className="mt-1 space-y-1">
                {totalColumns.map((key) => <div key={key} className="flex justify-between gap-4">
                  <dt>{balanceSpec(key).label}</dt>
                  <dd className="text-right tabular-nums">{totals[key]}</dd>
                </div>)}
              </dl>
            </div>
          ))}
        </div>
        {unknown && showTotal && (
          <p className="mt-2 text-xs text-text-muted">Стоимость части остатков неизвестна. Итог неполный.</p>
        )}
        {!catalogue && lastPage > 1 && <nav aria-label="Страницы остатков" className="poster-balance-pagination">
          <button type="button" disabled={page <= 1} onClick={() => updateBalanceFilters({ balancePage: String(page - 1), balanceExpanded: '' })}>Назад</button>
          <span>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, totalRows)} из {totalRows}</span>
          <button type="button" disabled={page >= lastPage} onClick={() => updateBalanceFilters({ balancePage: String(page + 1), balanceExpanded: '' })}>Вперёд</button>
        </nav>}
      </QueryState>
    </div>
  );
}

function lossText(item: Ingredient) {
  if (item.unitType !== 'mass') return '';
  return PROCESSING_METHODS.filter(({ value }) => (item.processingLosses?.[value] ?? 0) > 0)
    .map(({ value, label }) => `${label} ${item.processingLosses![value]}%`).join(', ');
}
