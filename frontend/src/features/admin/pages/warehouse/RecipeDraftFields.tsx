import { useVatEnabled } from '@/features/settings/api';
import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '@/components/Modal';
import { apiError } from '@/lib/api';
import { money, taxRateLabel } from '@/lib/format';
import { IconEllipsis, IconMenu } from '../../components/icons';
import { ItemCard } from './ItemCard';
import { DocumentProductPicker, type ProductChoice } from './DocumentProductPicker';
import { PROCESSING_METHODS, useIngredients, useWarehouseLocations, type Ingredient, type ProcessingStage } from './api';
import type { RecipePreview, RecipePreviewInput } from './recipe-preview-api';
import { displayedProcessingStages, lossFromAmounts, netFromLoss, pieceGrossGrams, pieceNetWeight, piecesFromGrams, processingQuantities,
  PIECE_ROUNDING_HINT, processingRetention, recipeQuantity, supportsProcessing, type RecipeDraftRow } from './recipe-draft-values';
import { RecipeProcessingChoices, RecipeProcessingFields } from './RecipeProcessingFields';
import { QuantityInput, RecipeWeightLinkIcon } from './RecipeQuantityInput';
import { RecipeBatchPreview } from './RecipeBatchPreview';
import { PartialCost } from './PartialCost';
import { ALL_UNITS, unitLabel, unitsForType, type UnitCode } from './units';
import './recipe-poster-layout.css';

type NamedVariant = { id: string; name: string };
type PreviewRow = RecipePreview['items'][number];
type WarehouseOptions = { id: string; name: string }[];
type RowDialog = 'processing';
/** Costs of the draft: the server preview of a tech card, or the same shape computed in place. */
export type CompositionPreview = {
  input: RecipePreviewInput | null;
  data?: RecipePreview;
  pending: boolean;
  error: unknown;
  retry: () => unknown;
};
/** The words of the section when the composition is not a dish's tech card. */
export type CompositionTexts = { label: string; subtitle: string; emptyTitle: string; emptyHint: string };
const TECH_CARD_TEXTS: CompositionTexts = {
  label: 'Состав техкарты',
  subtitle: 'Ингредиенты и полуфабрикаты, из которых состоит техкарта',
  emptyTitle: 'Заполните составляющие тех. карты для расчёта её себестоимости',
  emptyHint: 'Выберите ингредиенты и полуфабрикаты для рецепта. Упаковку и расходные материалы можно добавить в состав.',
};

const compositionRowClass = 'relative max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-2 max-md:rounded-lg max-md:!border-0 max-md:bg-background max-md:p-2.5';

// Half a row leaves the gross input two digits wide on the narrowest phones, so there each weight takes the whole row.
const narrowWeightCell = 'max-[379px]:col-span-2';

function unitFactor(unit: UnitCode) {
  return ALL_UNITS.find((value) => value.code === unit)!.factor;
}

function ingredientOption(item: Ingredient): ProductChoice {
  return { id: item.id, name: item.name, unit: unitLabel(item.baseUnit ?? item.displayUnit) };
}

function newRow(item: Ingredient): RecipeDraftRow {
  return { ingredientId: item.id, name: item.name, unitType: item.unitType,
    amount: 0, unit: item.baseUnit ?? item.displayUnit, followWeightInput: supportsProcessing(item.unitType) };
}

function replacementRow(row: RecipeDraftRow, item: Ingredient): RecipeDraftRow {
  const replacement = { ...newRow(item), warehouseId: row.warehouseId, fromCommonWarehouse: row.fromCommonWarehouse };
  return item.unitType === row.unitType ? { ...replacement, unit: row.unit, amount: row.amount,
    ...(row.variantAmounts && { variantAmounts: row.variantAmounts }) } : replacement;
}

function DraftCell({ label, children, className = '', mobileActions }: {
  label: string; children: ReactNode; className?: string; mobileActions?: ReactNode;
}) {
  return <td className={'min-w-0 max-md:!p-0 ' + className}>
    <div className="mb-1 flex items-center justify-between gap-2 text-xs text-text-muted md:hidden">
      <span>{label}</span>
      {mobileActions}
    </div>
    {children}
  </td>;
}

function inlineAmount(quantity: number | null, unit: UnitCode) {
  return quantity == null ? 'Не рассчитано' : recipeQuantity(quantity, unitLabel(unit));
}

function lossLabel(loss: number) {
  return taxRateLabel(Number(loss.toFixed(2)));
}

function processingSummary(stages: readonly ProcessingStage[], appliedLoss: number | null) {
  if (!stages.length) return appliedLoss
    ? 'По брутто и нетто · ' + lossLabel(appliedLoss)
    : 'Без обработки';
  if (stages.length === 1) {
    const stage = stages[0];
    const method = PROCESSING_METHODS.find(({ value }) => value === stage.method)?.label ?? stage.method;
    return method + ' · ' + lossLabel(appliedLoss ?? stage.lossPercent);
  }
  return 'Несколько этапов' + (appliedLoss == null ? '' : ' · ' + lossLabel(appliedLoss));
}

function scaleAmount(amount: number | null | undefined, factor: number) {
  return amount == null ? null : Number((amount * factor).toFixed(6));
}

export function RecipeDraftFields({ rows, onChange, variants = [], showCosts = true, allowCreate = true,
  disabled = false, preview, previewVariant, outputDetails, showBatchPreview = true, batchAction, inputPortions = 1,
  heading = 'Состав', posterLayout = false, compact = false, scopeControls, texts = TECH_CARD_TEXTS, warehouseId, excludeIngredientId,
  wideOutput = false }: {
  rows: RecipeDraftRow[];
  onChange: (rows: RecipeDraftRow[]) => void;
  variants?: { id?: string; name: string }[];
  showCosts?: boolean;
  allowCreate?: boolean;
  disabled?: boolean;
  preview: CompositionPreview;
  previewVariant?: string;
  outputDetails?: ReactNode;
  showBatchPreview?: boolean;
  batchAction?: ReactNode;
  inputPortions?: number;
  heading?: string;
  posterLayout?: boolean;
  /** A composition nested in another block (a portion's own tech card): one heading line, no subtitle. */
  compact?: boolean;
  scopeControls?: ReactNode;
  texts?: CompositionTexts;
  /** Warehouse whose ingredient list (and average costs) the caller already works with. */
  warehouseId?: string;
  /** The item being edited: a preparation cannot contain itself. */
  excludeIngredientId?: string;
  /** Give «Выход» two columns when it holds an input instead of a number. */
  wideOutput?: boolean;
}) {
  const costLabel = useVatEnabled() ? 'Учётная себестоимость' : 'Себестоимость';
  const ingredients = useIngredients('', warehouseId);
  const warehouses = useWarehouseLocations(rows.length > 0);
  const [addingProduct, setAddingProduct] = useState(false);
  const [newIngredientName, setNewIngredientName] = useState<string>();
  const [focusGrossId, setFocusGrossId] = useState<string>();
  const addProductButton = useRef<HTMLButtonElement>(null);
  const existing = new Set(rows.map((row) => row.ingredientId));
  const options = (ingredients.data ?? []).filter((item) => item.isActive && item.id !== excludeIngredientId)
    .map((item) => ({ ...ingredientOption(item), disabled: existing.has(item.id) }));
  const hasAvailable = options.some((option) => !option.disabled);
  const ingredientsById = new Map(ingredients.data?.map((item) => [item.id, item]));
  const calculatedById = new Map(preview.data?.items.map((item) => [item.ingredientId, item]));
  const batchById = new Map(preview.data?.batch?.items.map((item) => [item.ingredientId, item]));
  const namedVariants = variants.filter((variant): variant is NamedVariant => !!variant.id);

  function add(item: Ingredient) {
    if (existing.has(item.id)) return;
    setAddingProduct(false);
    setFocusGrossId(item.id);
    onChange([...rows, newRow(item)]);
  }

  function cancelAdd() {
    setAddingProduct(false);
    requestAnimationFrame(() => addProductButton.current?.focus({ preventScroll: true }));
  }

  const calculatedOutput = preview.data?.output;
  const missingCosts = preview.data?.compositionMissingCosts ?? [];
  const output = calculatedOutput ? recipeQuantity(calculatedOutput.amount, unitLabel(calculatedOutput.unit)) : null;
  const scaleCostToBatch = inputPortions > 1 && !previewVariant;
  const footerCost = scaleCostToBatch ? preview.data?.batch?.compositionCost : preview.data?.compositionFoodCost;
  const footerPartial = scaleCostToBatch ? preview.data?.batch?.compositionPartialCost : preview.data?.compositionPartialCost;
  const totalLabel = scaleCostToBatch ? 'Итого на партию' : inputPortions > 1 ? 'Итого на порцию' : 'Итого';
  const showAddRow = addingProduct && !disabled;
  const emptySheet = posterLayout && rows.length === 0 && !showAddRow;
  const addProduct = !disabled && !showAddRow && <button type="button" ref={addProductButton}
    className={emptySheet ? 'recipe-empty-add' : 'recipe-link inline-flex min-h-9 items-center gap-1'}
    disabled={!allowCreate && !hasAvailable && !ingredients.isPending && !ingredients.isError}
    onClick={() => setAddingProduct(true)}>
    <span aria-hidden="true">+</span> {emptySheet ? 'Добавить продукт' : 'Добавить ингредиент'}
  </button>;
  const cancelProduct = <button type="button" className="recipe-remove"
    aria-label="Отменить добавление продукта" title="Отменить добавление продукта" disabled={disabled} onClick={cancelAdd}>×</button>;
  return <section className="recipe-composition-section w-full min-w-0" aria-label={texts.label}>
    {compact ? <div className="recipe-compact-heading"><h4>{heading}</h4>{scopeControls}</div> : <>
      <h3 className="recipe-section-title">{heading}</h3>
      <p className="recipe-section-subtitle">{texts.subtitle}
        {inputPortions > 1 && ` · нормы на ${inputPortions.toLocaleString('ru-RU')} порций`}</p>
      {scopeControls}
    </>}
    {emptySheet ? <div className="recipe-panel recipe-editor-panel recipe-composition-empty">
      <IconMenu aria-hidden="true" className="recipe-empty-art" />
      <div>
        <p className="font-semibold">{texts.emptyTitle}</p>
        <p>{texts.emptyHint}</p>
        {(addProduct || batchAction) && <div className="mt-2 flex flex-wrap items-center gap-3">{addProduct}{batchAction}</div>}
      </div>
    </div> : <div className="recipe-panel recipe-editor-panel recipe-composition-panel">
      <div className="min-w-0 md:overflow-x-auto" role="region" aria-label="Таблица состава" tabIndex={0}>
        <table className="recipe-composition w-full text-sm max-md:block md:min-w-[660px] md:table-fixed">
          <thead className="max-md:sr-only">
            <tr>
              <th scope="col">Продукты</th>
              <th scope="col" className="recipe-col-method w-[17%]">Метод приготовления</th>
              <th scope="col" className="recipe-col-gross w-48">Брутто</th>
              <th scope="col" className="recipe-col-net w-36">Нетто</th>
              {showCosts && <th scope="col" className="recipe-col-cost w-28 !text-right">{costLabel}</th>}
              <th scope="col" className="recipe-col-remove w-10"><span className="sr-only">Убрать</span></th>
            </tr>
          </thead>
          <tbody className="max-md:grid max-md:gap-2 max-md:py-2">
            {rows.map((row, index) => <CompositionRow key={row.ingredientId} row={row} showCosts={showCosts} disabled={disabled}
              ingredient={ingredientsById.get(row.ingredientId)} options={options}
              autoFocusGross={focusGrossId === row.ingredientId} canReplace={hasAvailable}
              calculated={calculatedById.get(row.ingredientId)} batch={batchById.get(row.ingredientId)} pending={preview.pending}
              previewVariant={previewVariant} inputPortions={inputPortions}
              variants={namedVariants} locations={warehouses.data?.locations ?? []}
              onChange={(next) => onChange(rows.map((item, position) => position === index ? next : item))}
              onReplace={(id) => {
                const item = ingredientsById.get(id);
                if (item?.isActive && !existing.has(id)) {
                  onChange(rows.map((previous, position) => position === index ? replacementRow(previous, item) : previous));
                }
              }}
              onRemove={() => onChange(rows.filter((_, position) => position !== index))} />)}
            {showAddRow && <tr className={compositionRowClass}>
              <DraftCell label="Продукт" className="max-md:col-span-2" mobileActions={cancelProduct}>
                <DocumentProductPicker value="" label="Продукт для состава" placeholder="Найдите продукт…" options={options}
                  autoFocus disabled={disabled} loading={ingredients.isPending}
                  loadError={ingredients.isError ? apiError(ingredients.error) : undefined} onRetry={() => void ingredients.refetch()}
                  onCreate={allowCreate ? setNewIngredientName : undefined}
                  createLabel={(name) => {
                    if (!name) return '+ Создать ингредиент';
                    if (options.some((option) => option.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return;
                    return `+ Создать ингредиент «${name}»`;
                  }}
                  onChange={(id) => {
                    const selected = ingredientsById.get(id);
                    if (selected?.isActive) add(selected);
                  }} />
              </DraftCell>
              <DraftCell label="Метод приготовления" className="max-md:hidden"><span className="text-text-muted">—</span></DraftCell>
              <DraftCell label="Брутто"><span className="text-text-muted">—</span></DraftCell>
              <DraftCell label="Нетто"><span className="text-text-muted">—</span></DraftCell>
              {showCosts && <DraftCell label={costLabel} className="max-md:hidden md:text-right">
                <span className="text-text-muted">—</span>
              </DraftCell>}
              <td className="hidden md:table-cell">{cancelProduct}</td>
            </tr>}
          </tbody>
          <tfoot className="max-md:block">
            <tr className="max-md:flex max-md:flex-wrap max-md:items-baseline max-md:justify-between max-md:gap-x-4 max-md:gap-y-1 max-md:pb-2">
              <td colSpan={wideOutput ? 2 : 3} className="max-md:w-full max-md:!p-0">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {addProduct || (!rows.length && !showAddRow && <span className="text-sm text-text-muted">Состав не задан</span>)}{batchAction}
                </div>
              </td>
              <td colSpan={wideOutput ? 2 : 1} className="whitespace-nowrap font-semibold max-md:!p-0">
                {outputDetails ?? <>Выход: <span className="tabular-nums">{output ?? '—'}</span></>}
              </td>
              {showCosts && <td className="whitespace-nowrap font-semibold max-md:!p-0 md:text-right">
                {totalLabel}: <span className="tabular-nums">{footerCost == null
                  ? preview.pending ? 'Расчёт…' : footerPartial != null ? <PartialCost value={footerPartial} missing={missingCosts} format={money} />
                  : '—' : money(footerCost)}</span>
              </td>}
              <td className="max-md:hidden" />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>}
    {rows.length > 0 && showBatchPreview && <div className="mt-3">
      <RecipeBatchPreview preview={preview.data} input={preview.input} pending={preview.pending} showCosts={showCosts} />
    </div>}
    {!showAddRow && ingredients.error && <p role="alert" className="mt-2 text-sm text-danger">{apiError(ingredients.error)}{' '}
      <button type="button" className="underline" onClick={() => void ingredients.refetch()}>Повторить</button></p>}
    {!!preview.error && <p role="alert" className="mt-2 text-sm text-danger">{apiError(preview.error)}{' '}
      <button type="button" className="underline" onClick={() => void preview.retry()}>Повторить расчёт</button></p>}
    {newIngredientName !== undefined && <ItemCard compact defaultKind="raw" initialName={newIngredientName}
      onClose={() => setNewIngredientName(undefined)} onSaved={add} />}
  </section>;
}

function CompositionRow({ row, ingredient, options, canReplace, autoFocusGross, calculated, batch, pending, showCosts, disabled, previewVariant, inputPortions,
  variants, locations, onChange, onReplace, onRemove }: {
  row: RecipeDraftRow;
  ingredient?: Ingredient;
  options: ProductChoice[];
  canReplace: boolean;
  autoFocusGross: boolean;
  calculated?: PreviewRow;
  batch?: NonNullable<RecipePreview['batch']>['items'][number];
  pending: boolean;
  showCosts: boolean;
  disabled: boolean;
  previewVariant?: string;
  inputPortions: number;
  variants: NamedVariant[];
  locations: WarehouseOptions;
  onChange: (row: RecipeDraftRow) => void;
  onReplace: (ingredientId: string) => void;
  onRemove: () => void;
}) {
  const vat = useVatEnabled();
  const costLabel = vat ? 'Учётная себестоимость' : 'Себестоимость';
  const [dialog, setDialog] = useState<RowDialog>();
  const [replacing, setReplacing] = useState(false);
  // Grams and millilitres are only a way to type a piece's gross: the row keeps, costs and writes off the pieces.
  const [grossMeasure, setGrossMeasure] = useState<'g' | 'ml'>();
  const productButton = useRef<HTMLButtonElement>(null);
  const processing = supportsProcessing(row.unitType);
  const volume = row.unitType === 'volume';
  const pieces = row.unitType === 'count';
  const unit = unitLabel(row.unit);
  const displayedCost = inputPortions > 1 && !previewVariant ? batch : calculated;
  const stockWriteoff = displayedCost?.stockWriteoffAmount;
  const grossForComparison = previewVariant ? calculated?.amount : row.amount;
  const fallbackLoss = row.lossPercent ?? 0;
  const stages = displayedProcessingStages(row);
  const basis = row.processingBasis ?? 'gross';
  // Liquids and pieces have no processing basis: the row remembers that manual net was switched on.
  const [netOpen, setNetOpen] = useState(() => row.measuredNetWeightGrams != null
    || (row.unitType === 'volume' && row.netAmount != null && row.netAmount !== row.amount));
  const manualNet = processing ? basis === 'manual' : netOpen;
  // A liquid's net is typed in its own unit or, for the dish output, as a weight in grams.
  const [netInGrams, setNetInGrams] = useState(false);
  const retention = processingRetention(stages, fallbackLoss);
  const calculatedBaseNet = previewVariant ? null : scaleAmount(calculated?.netAmount, inputPortions);
  const calculatedBaseWeight = previewVariant ? null : scaleAmount(calculated?.netWeightGrams, inputPortions);
  const netAmount = processing && row.processingBasis === 'gross' ? processingQuantities(row.amount, 0, basis, retention).netAmount
    : (row.processingBasis === 'manual' || row.processingBasis === 'net') && row.netAmount == null
      ? null : row.netAmount ?? calculatedBaseNet ?? netFromLoss(row.amount, fallbackLoss);
  const pieceGrams = ingredient ? ingredient.pieceWeightGrams : calculated?.pieceWeightGrams;
  const gramsPerPiece = pieces && pieceGrams != null && pieceGrams > 0 ? pieceGrams : null;
  const pieceMl = ingredient ? ingredient.pieceVolumeMl : calculated?.pieceVolumeMl;
  const mlPerPiece = pieces && pieceMl != null && pieceMl > 0 ? pieceMl : null;
  // What one piece holds in the measure the gross is typed in; null while the gross is typed in pieces.
  const perPiece = grossMeasure === 'g' ? gramsPerPiece : grossMeasure === 'ml' ? mlPerPiece : null;
  const measureLabel = grossMeasure === 'ml' ? 'мл' : 'г';
  const netMl = pieces ? pieceNetWeight(netAmount, mlPerPiece) : null;
  const measuredGrams = row.measuredNetWeightGrams ?? null;
  const netGrams = measuredGrams ?? calculatedBaseWeight ?? (pieces ? pieceNetWeight(netAmount, pieceGrams) : null);
  const invalidNet = processing ? (basis === 'net' ? retention <= 0 || !netAmount : netAmount == null || netAmount < 0)
    : netAmount != null && (netAmount < 0 || netAmount > row.amount || (fallbackLoss === 100 && netAmount > 0));
  const effectiveLoss = row.amount > 0 && netAmount != null ? (1 - netAmount / row.amount) * 100 : null;
  const configuredLoss = (1 - retention) * 100;
  const appliedProcessingLoss = stages.length ? configuredLoss : effectiveLoss;
  const methodOptions = PROCESSING_METHODS.filter(({ value }) =>
    ingredient?.processingLosses?.[value] != null || stages.some(({ method }) => method === value)).slice(0, 3);
  const missingDefaults = ingredient && stages.some(({ method, lossPercent }) =>
    lossPercent === 0 && ingredient.processingLosses?.[method] == null);
  const explicitWarehouse = locations.find((location) => location.id === row.warehouseId);
  const warehouseOverride = row.warehouseId ? explicitWarehouse?.name ?? calculated?.warehouseName ?? 'Сохранённый склад'
    : row.fromCommonWarehouse ? 'Общий склад' : null;
  const visibleWarehouse = warehouseOverride ?? (disabled ? calculated?.warehouseName : null);
  // Variant norms are now entered as the variant's own tech card; older ones stay visible until cleared.
  const variantNorms = variants.flatMap(({ id, name }) => row.variantAmounts?.[id] == null ? []
    : [(name || 'Новый вариант') + ' — ' + recipeQuantity(row.variantAmounts[id], unit)]);
  const netCost = vat ? displayedCost?.lineCostExcludingVat : null;
  const bookCost = displayedCost?.lineCost;
  const selectedOption = ingredient ? ingredientOption(ingredient) : { id: row.ingredientId, name: row.name };
  const productUnit = ingredient ? unitLabel(ingredient.baseUnit ?? ingredient.displayUnit) : unit;
  const grossLabel = 'Брутто ' + row.name;
  const netLabel = 'Нетто ' + row.name;
  const pieceWeightLabel = [pieceGrams != null && 'Вес одной штуки: ' + recipeQuantity(pieceGrams, 'г'),
    mlPerPiece != null && 'Объём одной штуки: ' + recipeQuantity(mlPerPiece, 'мл')].filter(Boolean).join(' · ')
    || 'Вес штуки не задан в карточке ингредиента';

  function patch(next: Partial<RecipeDraftRow>) {
    onChange({ ...row, ...next });
  }

  function stopReplacing() {
    setReplacing(false);
    requestAnimationFrame(() => productButton.current?.focus({ preventScroll: true }));
  }

  function changeUnit(nextUnit: UnitCode) {
    const factor = unitFactor(row.unit) / unitFactor(nextUnit);
    patch({ unit: nextUnit, amount: scaleAmount(row.amount, factor) ?? 0,
      netAmount: row.netAmount == null ? row.netAmount : scaleAmount(row.netAmount, factor),
      ...(row.variantAmounts && { variantAmounts: Object.fromEntries(
        Object.entries(row.variantAmounts).map(([id, quantity]) => [id, scaleAmount(quantity, factor) ?? 0])) }),
    });
  }

  function changeGross(value: number | null) {
    const amount = value ?? 0;
    if (processing) {
      patch({ amount, processingBasis: manualNet ? 'manual' : 'gross', netAmount: manualNet ? netAmount : undefined });
    } else {
      const nextNet = pieces || row.netAmount === row.amount ? undefined : row.netAmount;
      patch({ amount, netAmount: nextNet, ...(volume && nextNet != null && { lossPercent: lossFromAmounts(amount, nextNet) }) });
    }
  }

  function updateStages(nextStages: ProcessingStage[]) {
    const selectedBasis = manualNet ? 'manual' : 'gross';
    const quantities = processingQuantities(row.amount, netAmount ?? 0, selectedBasis, processingRetention(nextStages));
    patch({ amount: quantities.amount, processingBasis: selectedBasis, netAmount: quantities.netAmount,
      processingStages: nextStages, processingMethod: null, lossPercent: 0 });
  }

  const processingFields = processing && <>
    <RecipeProcessingFields label={'Метод приготовления: ' + row.name} basis={basis} stages={stages}
      gross={row.amount} unit={unit} defaults={ingredient?.processingLosses} disabled={disabled}
      onStages={updateStages} />
    {basis === 'manual' && stages.length > 0 && effectiveLoss != null && Math.abs(effectiveLoss - configuredLoss) >= 0.01 &&
      <p className="text-xs text-text-muted">По брутто и нетто: {lossLabel(effectiveLoss)}</p>}
  </>;
  const weightModeLabel = manualNet ? 'Выключить ручной ввод нетто' : 'Указать нетто вручную';
  const weightMode = processing ? <button type="button" disabled={disabled} aria-pressed={manualNet}
    aria-label={'Указать нетто вручную: ' + row.name} title={weightModeLabel} className="recipe-weight-mode"
    onClick={() => patch(manualNet ? { processingBasis: 'gross', netAmount: undefined } : { processingBasis: 'manual', netAmount })}>
    <span aria-hidden="true" className="recipe-weight-mode-icon"><RecipeWeightLinkIcon /></span>
  </button> : <button type="button" disabled={disabled} aria-pressed={manualNet} title={weightModeLabel}
    aria-label={'Указать нетто вручную: ' + row.name} className="recipe-weight-mode"
    onClick={() => {
      // Switching off returns the automatic net: the typed weight and volume are dropped.
      if (manualNet) patch({ measuredNetWeightGrams: null, ...(volume && { netAmount: undefined, lossPercent: 0 }) });
      setNetOpen(!manualNet);
    }}>
    <span aria-hidden="true" className="recipe-weight-mode-icon"><RecipeWeightLinkIcon /></span>
  </button>;
  const automaticNet = netGrams != null ? recipeQuantity(netGrams, 'г') : netMl != null ? recipeQuantity(Number(netMl.toFixed(3)), 'мл')
    : inlineAmount(netAmount, row.unit);
  const removeButton = <button type="button" aria-label={'Убрать ' + row.name} title="Убрать из состава"
    className="recipe-remove" disabled={disabled} onClick={onRemove}>×</button>;
  return <tr className={compositionRowClass}>
    <DraftCell label="Продукт" className="max-md:col-span-2" mobileActions={removeButton}>
      {replacing && !disabled ? <div className="flex items-center gap-1" onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        stopReplacing();
      }}>
        <div className="min-w-0 flex-1">
          <DocumentProductPicker label={'Заменить ' + row.name} value={row.ingredientId} autoFocus disabled={disabled}
            onChange={(id) => { setReplacing(false); onReplace(id); }}
            options={[selectedOption, ...options.filter((option) => option.id !== row.ingredientId)]} />
        </div>
        <button type="button" className="recipe-remove shrink-0" aria-label="Не заменять" title="Не заменять" onClick={stopReplacing}>×</button>
      </div> : <button type="button" ref={productButton}
        className="recipe-product-control"
        title={canReplace && !disabled ? 'Заменить продукт' : undefined} disabled={disabled || !canReplace}
        onClick={() => setReplacing(true)}>
        <span className="min-w-0 break-words">{row.name}<span className="text-text-muted">, {productUnit}</span></span>
        {canReplace && !disabled && <span aria-hidden="true" className="recipe-product-chevron" />}
      </button>}
      {ingredient?.isActive === false && <p className="text-xs text-warning">Архивная складская позиция</p>}
      {previewVariant && calculated && <p className="mt-1 text-xs text-text-muted">
        Вариант: {recipeQuantity(calculated.amount, unitLabel(calculated.amountUnit))} брутто
        {calculated.netWeightGrams != null ? ' · ' + recipeQuantity(calculated.netWeightGrams, 'г') + ' нетто'
          : calculated.netAmount != null && ' · ' + recipeQuantity(calculated.netAmount, unitLabel(calculated.amountUnit)) + ' нетто'}
      </p>}
      {visibleWarehouse && <p className="mt-1 break-words text-xs text-text-muted">
        Склад: {visibleWarehouse}
        {warehouseOverride && !disabled && <>{' · '}<button type="button" className="text-primary hover:underline"
          title="Списывать со склада цеха" onClick={() => patch({ warehouseId: null, fromCommonWarehouse: false })}>по цеху</button></>}
      </p>}
      {variantNorms.length > 0 && <p className="mt-1 break-words text-xs text-text-muted">
        По вариантам: {variantNorms.join(', ')}
        {!disabled && <>{' · '}<button type="button" className="text-primary hover:underline"
          title="Варианты будут списывать базовую норму" onClick={() => patch({ variantAmounts: undefined })}>сбросить</button></>}
      </p>}
    </DraftCell>
    <DraftCell label="Метод приготовления" className={processing || stages.length ? 'max-md:col-span-2' : 'max-md:hidden'}>
      {processing ? <div className="recipe-inline-methods flex min-h-9 flex-wrap items-center gap-x-2 gap-y-1">
        <RecipeProcessingChoices methods={methodOptions} rowName={row.name} stages={stages}
          defaults={ingredient?.processingLosses} disabled={disabled} onChange={updateStages} />
        {!disabled && <button type="button" className="recipe-link text-left"
          aria-label={'Метод приготовления: ' + row.name} title="Настроить этапы и потери" onClick={() => setDialog('processing')}>
          {methodOptions.length ? <IconEllipsis className="recipe-method-more h-5 w-6" aria-hidden="true" />
            : stages.length || appliedProcessingLoss ? processingSummary(stages, appliedProcessingLoss) : 'Выбрать'}
        </button>}
        {disabled && !methodOptions.length && <span className="text-text-muted">—</span>}
      </div> : <span className="text-text-muted">{stages.length ? processingSummary(stages, fallbackLoss) : '—'}</span>}
      {missingDefaults && <p className="text-xs text-warning">Потери не настроены в карточке</p>}
    </DraftCell>
    <DraftCell label="Брутто" className={narrowWeightCell}>
      <div className="recipe-gross-cell flex min-w-0 items-center gap-1.5">
        <div className="recipe-weight-input flex min-w-0 flex-1 items-center gap-1.5 md:max-w-[8.5rem]">
        {perPiece != null ? <QuantityInput key={grossMeasure} label={grossLabel + ', ' + measureLabel}
          value={pieceGrossGrams(row.amount, perPiece) || null}
          invalid={row.amount <= 0} disabled={disabled} precision={3}
          onChange={(value) => changeGross(piecesFromGrams(value, perPiece))} />
          : <QuantityInput key="amount" label={grossLabel} value={row.amount || null} invalid={row.amount <= 0} disabled={disabled}
            autoFocus={autoFocusGross} onChange={changeGross} />}
        {gramsPerPiece != null || mlPerPiece != null ? <select aria-label={'Единица ' + row.name}
          className="w-11 shrink-0 cursor-pointer border-0 bg-transparent p-0 text-[13px] text-text-secondary"
          value={perPiece != null ? grossMeasure : row.unit} disabled={disabled}
          onChange={({ target: { value } }) => setGrossMeasure(value === 'g' || value === 'ml' ? value : undefined)}>
          <option value={row.unit}>{unit}</option>
          {gramsPerPiece != null && <option value="g">г</option>}
          {mlPerPiece != null && <option value="ml">мл</option>}
        </select> : unitsForType(row.unitType).length > 1 ? <select aria-label={'Единица ' + row.name}
          className="w-11 shrink-0 cursor-pointer border-0 bg-transparent p-0 text-[13px] text-text-secondary" value={row.unit} disabled={disabled}
          onChange={(event) => changeUnit(event.target.value as UnitCode)}>
          {unitsForType(row.unitType).map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select> : <span className="w-11 shrink-0 text-[13px] text-text-secondary"
          title={pieces ? 'Чтобы вводить брутто в граммах или миллилитрах, укажите вес или объём одной штуки в карточке ингредиента' : undefined}>{unit}</span>}
        </div>
        {weightMode}
      </div>
      {perPiece != null && row.amount > 0 && <p className="mt-1 text-xs text-text-muted">= {recipeQuantity(row.amount, unit)}</p>}
      {pieces && stockWriteoff != null && grossForComparison != null && stockWriteoff !== grossForComparison &&
        <p className="mt-1 text-xs text-text-muted" title={PIECE_ROUNDING_HINT}>Спишется {recipeQuantity(stockWriteoff, unit)} — округление в карточке</p>}
    </DraftCell>
    <DraftCell label="Нетто" className={narrowWeightCell}>
      {!manualNet ? <span className={'inline-flex min-h-9 items-center ' + (invalidNet ? 'text-danger' : 'text-text-secondary')}
        title={pieces ? pieceWeightLabel : 'Нетто рассчитывается автоматически. Для ручного ввода нажмите на скрепку.'}>
        {processing ? inlineAmount(netAmount, row.unit) : automaticNet}
      </span> : processing ? <div className="recipe-weight-input flex min-w-0 items-center gap-1.5 md:max-w-[7.5rem]">
        <QuantityInput label={netLabel} value={netAmount} invalid={invalidNet} disabled={disabled}
          onChange={(value) => patch({ netAmount: value })} />
        <span className="w-6 shrink-0 text-[13px] text-text-secondary">{unit}</span>
      </div> : volume ? <div className="recipe-weight-input flex min-w-0 items-center gap-1.5 md:max-w-[8.5rem]">
        {netInGrams ? <QuantityInput key="grams" label={netLabel + ', г'} value={measuredGrams} precision={3} disabled={disabled}
          onChange={(measuredNetWeightGrams) => patch({ measuredNetWeightGrams })} />
          : <QuantityInput key="volume" label={netLabel + ', ' + unit} value={netAmount} invalid={invalidNet} disabled={disabled}
            onChange={(value) => {
              const amount = row.amount || value || 0;
              const net = value ?? amount;
              patch({ amount, netAmount: net, lossPercent: lossFromAmounts(amount, net) });
            }} />}
        <select aria-label={'Единица нетто ' + row.name} value={netInGrams ? 'g' : 'volume'} disabled={disabled}
          className="w-11 shrink-0 cursor-pointer border-0 bg-transparent p-0 text-[13px] text-text-secondary"
          onChange={({ target: { value } }) => setNetInGrams(value === 'g')}>
          <option value="volume">{unit}</option>
          <option value="g">г</option>
        </select>
      </div> : <div className="recipe-weight-input flex min-w-0 items-center gap-1.5 md:max-w-[7.5rem]" title={pieceWeightLabel}>
        <QuantityInput label={netLabel + ', г'} value={measuredGrams} precision={3} disabled={disabled}
          placeholder={netGrams == null ? 'вес' : String(netGrams)} onChange={(measuredNetWeightGrams) => patch({ measuredNetWeightGrams })} />
        <span className="w-6 shrink-0 text-[13px] text-text-secondary">г</span>
      </div>}
    </DraftCell>
    {showCosts && <DraftCell label={costLabel} className="max-md:col-span-2 max-md:flex max-md:items-baseline max-md:justify-between md:text-right">
      <span className="whitespace-nowrap text-[15px] tabular-nums">
        {bookCost == null ? <span className="text-xs text-text-muted">{pending ? 'Расчёт…' : '—'}</span> : money(bookCost)}
        {netCost != null && netCost !== bookCost && <small className="block text-text-muted">Без НДС {money(netCost)}</small>}
      </span>
    </DraftCell>}
    <td className="hidden md:table-cell">{removeButton}</td>
    {dialog && createPortal(
      <Modal open kind="sheet" manageFocus title={'Метод приготовления: ' + row.name}
        onClose={() => setDialog(undefined)} panelClassName="max-w-md"
        footer={<div className="flex justify-end"><button type="button" className="btn-primary btn-md"
          onClick={() => setDialog(undefined)}>Готово</button></div>}>
        <div className="space-y-4">
          {processingFields}
        </div>
      </Modal>, document.body)}
  </tr>;
}
