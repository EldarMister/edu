// Port of PWA warehouse/RecipeDraftFields.tsx, RecipeProcessingFields.tsx, RecipeQuantityInput.tsx,
// RecipeCostSummary.tsx and RecipeBatchPreview.tsx. Table rows become blocks on the phone (as max-md in the PWA).
import React, { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing } from '@/theme';
import { money } from '@/utils/format';
import { usePublicSettings } from '@/services/api/settings';
import { useIngredients, useWarehouseLocations, type Ingredient, type WarehouseLocation } from '@/services/api/warehouse';
import { ALL_UNITS, unitLabel, unitsForType, type UnitCode } from '@/services/api/warehouseUnits';
import { useRecipePreview, type RecipePreview, type RecipePreviewInput } from '@/services/api/menuWorkspace';
import {
  displayedProcessingStages, lossFromAmounts, MAX_PROCESSING_STAGES, MIN_STAGE_LOSS, netFromLoss, pieceGrossGrams, pieceNetWeight, piecesFromGrams,
  PIECE_ROUNDING_HINT, PROCESSING_METHODS, processingQuantities, processingRetention, recipeQuantity, supportsProcessing,
  type ProcessingBasis, type ProcessingMethod, type ProcessingStage, type RecipeDraftRow,
} from './menuRecipeDraft';
import { CatalogueIngredientEditor } from './CatalogueIngredientEditor';
import { DialogButtons, MenuDialog, PartialCostText } from './MenuWorkspaceUi';
import { taxRateLabel } from './MenuTaxSelect';

type NamedVariant = { id: string; name: string };
type PreviewRow = RecipePreview['items'][number];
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

const unitFactor = (unit: UnitCode) => ALL_UNITS.find((value) => value.code === unit)?.factor ?? 1;
const scaleAmount = (amount: number | null | undefined, factor: number) => amount == null ? null : Number((amount * factor).toFixed(6));
const lossLabel = (loss: number) => taxRateLabel(Number(loss.toFixed(2)));
const inlineAmount = (quantity: number | null, unit: UnitCode) => quantity == null ? 'Не рассчитано' : recipeQuantity(quantity, unitLabel(unit));

/** Whether costs need the «с НДС / без НДС» split (PWA useVatEnabled). Hidden until the settings say so. */
export function useVatEnabled() {
  return usePublicSettings().data?.vatEnabled === true;
}

function newRow(item: Ingredient): RecipeDraftRow {
  return { ingredientId: item.id, name: item.name, unitType: item.unitType, amount: 0, unit: item.baseUnit ?? item.displayUnit,
    followWeightInput: supportsProcessing(item.unitType) };
}
function replacementRow(row: RecipeDraftRow, item: Ingredient): RecipeDraftRow {
  const replacement = { ...newRow(item), warehouseId: row.warehouseId, fromCommonWarehouse: row.fromCommonWarehouse };
  return item.unitType === row.unitType ? { ...replacement, unit: row.unit, amount: row.amount,
    ...(row.variantAmounts && { variantAmounts: row.variantAmounts }) } : replacement;
}
function processingSummary(stages: readonly ProcessingStage[], appliedLoss: number | null) {
  if (!stages.length) return appliedLoss ? 'По брутто и нетто · ' + lossLabel(appliedLoss) : 'Без обработки';
  if (stages.length === 1) {
    const method = PROCESSING_METHODS.find(({ value }) => value === stages[0].method)?.label ?? stages[0].method;
    return method + ' · ' + lossLabel(appliedLoss ?? stages[0].lossPercent);
  }
  return 'Несколько этапов' + (appliedLoss == null ? '' : ' · ' + lossLabel(appliedLoss));
}

export function QuantityInput({ label, value, onChange, invalid = false, readOnly = false, disabled, precision = 6, placeholder = '0', autoFocus, style }: {
  label: string; value: number | null; onChange: (value: number | null) => void; invalid?: boolean; readOnly?: boolean;
  disabled?: boolean; precision?: 3 | 6; placeholder?: string; autoFocus?: boolean; style?: object;
}) {
  const [draft, setDraft] = useState<string>();
  const pattern = precision === 3 ? /^\d{0,11}(?:[,.]\d{0,3})?$/ : /^\d{0,11}(?:[,.]\d{0,6})?$/;
  return <TextInput accessibilityLabel={label} keyboardType="decimal-pad" autoFocus={autoFocus} editable={!readOnly && !disabled}
    value={draft ?? (value == null ? '' : String(value).replace('.', ','))} placeholder={placeholder} placeholderTextColor={colors.textLight}
    onBlur={() => setDraft(undefined)} style={[styles.quantity, invalid && styles.invalid, (readOnly || disabled) && styles.readOnly, style]}
    onChangeText={(text) => {
      if (!pattern.test(text)) return;
      setDraft(text);
      const normalized = text.replace(',', '.');
      if (normalized === '') onChange(null);
      else if (Number.isFinite(Number(normalized))) onChange(Number(normalized));
    }} />;
}

/** The paperclip of PWA RecipeQuantityInput: the net is typed by hand instead of computed. */
function RecipeWeightLinkIcon({ color }: { color: string }) {
  return <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round">
    <Path d="M20.5 11.5 12.4 19.6a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />
  </Svg>;
}

function StagePercent({ stage, label, disabled, onChange }: { stage: ProcessingStage; label: string; disabled?: boolean; onChange: (loss: number) => void }) {
  const [draft, setDraft] = useState<string>();
  const invalid = stage.lossPercent < MIN_STAGE_LOSS || stage.lossPercent > 100;
  return <TextInput accessibilityLabel={label} editable={!disabled} keyboardType="numbers-and-punctuation"
    style={[styles.quantity, styles.stagePercent, invalid && styles.invalid]} value={draft ?? String(stage.lossPercent)}
    onBlur={() => setDraft(undefined)} onChangeText={(text) => {
      if (!/^-?\d{0,3}([,.]\d{0,2})?$/.test(text)) return;
      setDraft(text);
      if (text === '' || text === '-') onChange(0);
      else if (Number.isFinite(Number(text.replace(',', '.')))) onChange(Number(text.replace(',', '.')));
    }} />;
}

const methodOptions = PROCESSING_METHODS.map(({ value, label }) => ({ value, label }));
const basisOptions: { value: ProcessingBasis; label: string }[] = [
  { value: 'gross', label: 'Расчёт от брутто' }, { value: 'net', label: 'Расчёт от нетто' }, { value: 'manual', label: 'Брутто и нетто вручную' },
];

/** The methods whose losses the ingredient card knows, ticked in the row itself (PWA RecipeProcessingChoices). */
export function RecipeProcessingChoices({ methods, rowName, stages, defaults, disabled, onChange }: {
  methods: typeof PROCESSING_METHODS; rowName: string; stages: readonly ProcessingStage[];
  defaults?: Ingredient['processingLosses'] | null; disabled?: boolean; onChange: (stages: ProcessingStage[]) => void;
}) {
  return <>{methods.map(({ value, label }) => {
    const active = stages.filter(({ method }) => method === value);
    const lossPercent = defaults?.[value];
    const canToggle = active.length === 1 || (!active.length && lossPercent != null && stages.length < MAX_PROCESSING_STAGES);
    const checked = active.length > 0;
    return <FastPressable key={value} accessibilityRole="checkbox" accessibilityLabel={label + ': ' + rowName}
      accessibilityState={{ checked, disabled: disabled || !canToggle }} disabled={disabled || !canToggle} hitSlop={4}
      onPress={() => onChange(checked ? stages.filter(({ method }) => method !== value) : [...stages, { method: value, lossPercent: lossPercent ?? 0 }])}
      style={[styles.methodChoice, (disabled || !canToggle) && styles.dimmed]}>
      <View style={[styles.box, checked && styles.boxOn]}>{checked ? <PwaIcon name="check" size={11} color={colors.white} /> : null}</View>
      <Text style={styles.methodText} translate>{label}</Text>
    </FastPressable>;
  })}</>;
}

export function RecipeProcessingFields({ label, basis, automatic, stages, gross, unit, defaults, disabled, onBasis, onStages }: {
  label: string; basis: ProcessingBasis; automatic?: boolean; stages: readonly ProcessingStage[]; gross: number; unit: string;
  defaults?: Ingredient['processingLosses'] | null; disabled?: boolean;
  onBasis?: (basis: ProcessingBasis) => void; onStages: (stages: ProcessingStage[]) => void;
}) {
  const selectStage = (method: ProcessingMethod): ProcessingStage => ({ method, lossPercent: defaults?.[method] ?? 0 });
  let input = gross;
  return <AnchoredSelectScope><View style={styles.stackSm}>
    {stages.map((stage, index) => {
      const output = input * (1 - stage.lossPercent / 100);
      const previous = input;
      input = output;
      return <View key={index} style={styles.stackXs}>
        <View style={styles.inline}>
          <View style={styles.flex}><Select title={`${label}, этап ${index + 1}`} value={stage.method} disabled={disabled} options={methodOptions}
            onChange={(value) => onStages(stages.map((item, position) => position === index ? selectStage(value) : item))} /></View>
          <StagePercent stage={stage} label={`${label}, потери этапа ${index + 1}, %`} disabled={disabled}
            onChange={(lossPercent) => onStages(stages.map((item, position) => position === index ? { ...item, lossPercent } : item))} />
          <FastPressable accessibilityRole="button" accessibilityLabel={`${label}, удалить этап ${index + 1}`} disabled={disabled} hitSlop={6}
            onPress={() => onStages(stages.filter((_, position) => position !== index))} style={styles.iconBtn}>
            <Text style={styles.danger}>×</Text>
          </FastPressable>
        </View>
        {previous > 0 && output >= 0 ? <Text style={styles.muted}>{recipeQuantity(previous, unit)} → {recipeQuantity(output, unit)}</Text> : null}
      </View>;
    })}
    {stages.length < MAX_PROCESSING_STAGES ? <Select title={stages.length ? `${label}, добавить этап` : label} value={'' as ProcessingMethod | ''}
      placeholder={stages.length ? 'Добавить этап…' : 'Без обработки'} disabled={disabled} options={methodOptions}
      onChange={(value) => { if (value) onStages([...stages, selectStage(value)]); }} /> : null}
    {stages.length > 0 ? <Text style={styles.muted} translate>Потери, %. Отрицательное значение увеличивает вес.</Text> : null}
    {onBasis ? <Select title={`Основа расчёта: ${label}`} value={(automatic ? '' : basis) as ProcessingBasis | ''} placeholder="По введённому весу"
      disabled={disabled} options={basisOptions} onChange={(value) => { if (value) onBasis(value); }} /> : null}
  </View></AnchoredSelectScope>;
}

export function RecipeDraftFields({ rows, onChange, variants = [], showCosts = true, allowCreate = true, disabled = false, preview,
  previewVariant, outputDetails, batchAction, inputPortions = 1, heading = 'Состав', compact = false, scopeControls,
  texts = TECH_CARD_TEXTS, warehouseId, excludeIngredientId, posterLayout = false, showBatchPreview = true, wideOutput = false }: {
  rows: RecipeDraftRow[]; onChange: (rows: RecipeDraftRow[]) => void; variants?: { id?: string; name: string }[];
  showCosts?: boolean; allowCreate?: boolean; disabled?: boolean; preview: CompositionPreview; previewVariant?: string;
  outputDetails?: ReactNode; batchAction?: ReactNode; inputPortions?: number; heading?: string;
  /** A composition nested in another block (a portion's own tech card): one heading line, no subtitle. */
  compact?: boolean;
  scopeControls?: ReactNode;
  texts?: CompositionTexts;
  /** Warehouse whose ingredient list (and average costs) the caller already works with. */
  warehouseId?: string;
  /** The item being edited: a preparation cannot contain itself. */
  excludeIngredientId?: string;
  /** PWA posterLayout: an empty composition is the Poster sheet with a picture and «+ Добавить продукт». */
  posterLayout?: boolean;
  /** The folded «Расчёт партии» under the composition (the editors that have their own batch action turn it off). */
  showBatchPreview?: boolean;
  /** The output of the footer takes the wider part of the line (preparation cards). */
  wideOutput?: boolean;
}) {
  const t = useT();
  const { width } = useWindowDimensions();
  const wideTable = width >= 768;
  const ingredients = useIngredients('', warehouseId);
  const warehouses = useWarehouseLocations(rows.length > 0);
  const vat = useVatEnabled();
  const costLabel = vat ? 'Учётная себестоимость' : 'Себестоимость';
  const [addingProduct, setAddingProduct] = useState(false);
  const [creating, setCreating] = useState<string>();
  const [focusGrossId, setFocusGrossId] = useState<string>();
  const existing = new Set(rows.map((row) => row.ingredientId));
  const active = (ingredients.data ?? []).filter((item) => item.isActive && item.id !== excludeIngredientId);
  // As in the PWA picker, products already in the composition stay listed but cannot be chosen again.
  const hasAvailable = active.some((item) => !existing.has(item.id));
  const ingredientsById = new Map((ingredients.data ?? []).map((item) => [item.id, item]));
  const calculatedById = new Map(preview.data?.items.map((item) => [item.ingredientId, item]));
  const batchById = new Map(preview.data?.batch?.items.map((item) => [item.ingredientId, item]));
  const namedVariants = variants.filter((variant): variant is NamedVariant => !!variant.id);
  const productOptions = active.map((item) => ({ value: item.id, label: `${item.name} · ${unitLabel(item.baseUnit ?? item.displayUnit)}`,
    translate: false, disabled: existing.has(item.id) }));
  const createLabel = (name: string) => !name ? t('+ Создать ингредиент')
    : active.some((item) => item.name.toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru')) ? undefined
    : `${t('+ Создать ингредиент')} «${name}»`;
  function add(item: Ingredient) {
    if (existing.has(item.id)) return;
    setAddingProduct(false);
    setFocusGrossId(item.id);
    onChange([...rows, newRow(item)]);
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
  const addProduct = !disabled && !showAddRow ? <FastPressable accessibilityRole="button" hitSlop={4}
    disabled={!allowCreate && !hasAvailable && !ingredients.isPending && !ingredients.isError} onPress={() => setAddingProduct(true)}
    style={emptySheet ? styles.emptyAdd : styles.addLink}><Text style={[styles.link, emptySheet && styles.emptyAddText]} translate>{emptySheet ? '+ Добавить продукт' : '+ Добавить ингредиент'}</Text></FastPressable> : null;
  return <AnchoredSelectScope><View style={[styles.section, compact && styles.sectionCompact]} accessibilityLabel={texts.label}>
    {compact ? <View style={styles.compactHeading}>
      <Text style={styles.compactTitle}>{heading}</Text>
      {scopeControls}
    </View> : <View style={styles.stackXs}>
      <Text style={styles.heading} translate>{heading}</Text>
      <Text style={styles.subtitle}>{texts.subtitle}{inputPortions > 1 ? ` · нормы на ${inputPortions.toLocaleString('ru-RU')} порций` : ''}</Text>
      {scopeControls}
    </View>}
    {emptySheet ? <View style={[styles.emptyBox, wideTable && styles.emptyBoxWide]}>
      <PwaIcon name="menu" size={wideTable ? 44 : 28} color={colors.textLight} />
      <View style={[styles.flex, styles.stackXs]}>
        <Text style={styles.strong} translate>{texts.emptyTitle}</Text>
        <Text style={styles.secondary} translate>{texts.emptyHint}</Text>
        {addProduct || batchAction ? <View style={[styles.wrap, styles.emptyActions]}>{addProduct}{batchAction}</View> : null}
      </View>
    </View> : <View style={wideTable ? styles.panel : styles.stackSm}>
      {wideTable && (rows.length > 0 || showAddRow) ? <View style={styles.tableHead} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={[styles.headText, styles.productWide]} translate>Продукты</Text>
        <Text style={[styles.headText, styles.processingWide]} translate>Метод приготовления</Text>
        <Text style={[styles.headText, styles.amountWide]} translate>Брутто</Text>
        <Text style={[styles.headText, styles.amountWide]} translate>Нетто</Text>
        {showCosts ? <Text style={[styles.headText, styles.costHead]} translate>{costLabel}</Text> : null}
        <View style={styles.removeWide} />
      </View> : null}
      {rows.map((row, index) => <CompositionRow key={row.ingredientId} row={row} showCosts={showCosts} disabled={disabled} costLabel={costLabel} vat={vat}
        ingredient={ingredientsById.get(row.ingredientId)} productOptions={productOptions} canReplace={hasAvailable}
        autoFocusGross={focusGrossId === row.ingredientId} calculated={calculatedById.get(row.ingredientId)}
        batch={batchById.get(row.ingredientId)} pending={preview.pending} previewVariant={previewVariant} inputPortions={inputPortions}
        variants={namedVariants} locations={warehouses.data?.locations ?? []}
        onChange={(next) => onChange(rows.map((item, position) => position === index ? next : item))}
        onReplace={(id) => {
          const item = ingredientsById.get(id);
          if (item?.isActive && !existing.has(id)) onChange(rows.map((previous, position) => position === index ? replacementRow(previous, item) : previous));
        }}
        onRemove={() => onChange(rows.filter((_, position) => position !== index))} />)}
      {showAddRow ? <View style={[styles.rowCard, wideTable && styles.addRowWide]}>
        <View style={styles.rowHeader}>
          <Text style={styles.cellLabel} translate>Продукт</Text>
          <FastPressable accessibilityRole="button" accessibilityLabel="Отменить добавление продукта" hitSlop={6} onPress={() => setAddingProduct(false)} style={styles.iconBtn}>
            <PwaIcon name="close" size={16} color={colors.textMuted} />
          </FastPressable>
        </View>
        <AnchoredSelectScope><Select title="Продукт для состава" value="" placeholder="Найдите продукт…" searchable options={productOptions}
          createOption={allowCreate && !ingredients.isError ? { onCreate: setCreating, label: createLabel } : undefined}
          disabled={disabled || ingredients.isPending} onChange={(id) => { const selected = ingredientsById.get(id); if (selected?.isActive) add(selected); }} /></AnchoredSelectScope>
        {ingredients.isError ? <Text style={styles.error}>{apiError(ingredients.error)}{' '}
          <Text style={styles.underline} onPress={() => void ingredients.refetch()} translate>Повторить</Text></Text> : null}
      </View> : null}
      <View style={styles.footer}>
        <View style={styles.wrap}>{addProduct || (!rows.length && !showAddRow ? <Text style={styles.secondary} translate>Состав не задан</Text> : null)}{batchAction}</View>
        <View style={[styles.footerLine, wideOutput && styles.footerWide]}>
          <View style={wideOutput ? styles.outputWide : styles.flex}>{outputDetails ?? <Text style={styles.strong}>Выход: {output ?? '—'}</Text>}</View>
          {showCosts ? <Text style={styles.strong}>{totalLabel}: {footerCost == null
            ? preview.pending ? <Text style={styles.strong} translate>Расчёт…</Text>
              : footerPartial != null ? <PartialCostText style={styles.strong} missing={missingCosts}>{money(footerPartial)}</PartialCostText>
              : '—'
            : money(footerCost)}</Text> : null}
        </View>
      </View>
    </View>}
    {rows.length > 0 && showBatchPreview ? <RecipeBatchPreview preview={preview.data} input={preview.input} pending={preview.pending} showCosts={showCosts} /> : null}
    {!showAddRow && ingredients.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(ingredients.error)}{' '}
      <Text style={styles.underline} onPress={() => void ingredients.refetch()} translate>Повторить</Text></Text> : null}
    {preview.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(preview.error)}{' '}
      <Text style={styles.underline} onPress={() => void preview.retry()} translate>Повторить расчёт</Text></Text> : null}
    {creating !== undefined ? <CatalogueIngredientEditor item={null} initialName={creating} compact onClose={() => setCreating(undefined)} onSaved={add} /> : null}
  </View></AnchoredSelectScope>;
}

function CompositionRow({ row, ingredient, productOptions, canReplace, autoFocusGross, calculated, batch, pending, showCosts, costLabel, vat, disabled,
  previewVariant, inputPortions, variants, locations, onChange, onReplace, onRemove }: {
  row: RecipeDraftRow; ingredient?: Ingredient; productOptions: { value: string; label: string; translate: boolean; disabled?: boolean }[];
  locations: WarehouseLocation[];
  canReplace: boolean; autoFocusGross: boolean; calculated?: PreviewRow; batch?: NonNullable<RecipePreview['batch']>['items'][number];
  pending: boolean; showCosts: boolean; costLabel: string; vat: boolean; disabled: boolean; previewVariant?: string; inputPortions: number;
  variants: NamedVariant[]; onChange: (row: RecipeDraftRow) => void; onReplace: (id: string) => void; onRemove: () => void;
}) {
  const { width } = useWindowDimensions();
  const [processingOpen, setProcessingOpen] = useState(false);
  // Grams and millilitres are only a way to type a piece's gross: the row keeps, costs and writes off the pieces.
  const [grossMeasure, setGrossMeasure] = useState<'g' | 'ml'>();
  const processing = supportsProcessing(row.unitType);
  const volume = row.unitType === 'volume';
  const pieces = row.unitType === 'count';
  const unit = unitLabel(row.unit);
  const displayedCost = inputPortions > 1 && !previewVariant ? batch : calculated;
  const stockWriteoff = displayedCost?.stockWriteoffAmount;
  const grossForComparison = previewVariant ? calculated?.amount : row.amount;
  const fallbackLoss = row.lossPercent ?? 0;
  const stages = displayedProcessingStages(row);
  const basis: ProcessingBasis = row.processingBasis ?? 'gross';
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
  const rowMethods = PROCESSING_METHODS.filter(({ value }) =>
    ingredient?.processingLosses?.[value] != null || stages.some(({ method }) => method === value)).slice(0, 3);
  const missingDefaults = ingredient && stages.some(({ method, lossPercent }) => lossPercent === 0 && ingredient.processingLosses?.[method] == null);
  // The warehouse chosen for the row is named from the cafe's locations, as in the PWA.
  const explicitWarehouse = locations.find((location) => location.id === row.warehouseId);
  const warehouseOverride = row.warehouseId ? explicitWarehouse?.name ?? calculated?.warehouseName ?? 'Сохранённый склад'
    : row.fromCommonWarehouse ? 'Общий склад' : null;
  const visibleWarehouse = warehouseOverride ?? (disabled ? calculated?.warehouseName : null);
  // Variant norms are now entered as the variant's own tech card; older ones stay visible until cleared.
  const variantNorms = variants.flatMap(({ id, name }) => row.variantAmounts?.[id] == null ? []
    : [(name || 'Новый вариант') + ' — ' + recipeQuantity(row.variantAmounts[id], unit)]);
  const netCost = vat ? displayedCost?.lineCostExcludingVat : null;
  const bookCost = displayedCost?.lineCost;
  const productUnit = ingredient ? unitLabel(ingredient.baseUnit ?? ingredient.displayUnit) : unit;
  const grossLabel = 'Брутто ' + row.name;
  const netLabel = 'Нетто ' + row.name;
  const pieceWeightLabel = [pieceGrams != null && 'Вес одной штуки: ' + recipeQuantity(pieceGrams, 'г'),
    mlPerPiece != null && 'Объём одной штуки: ' + recipeQuantity(mlPerPiece, 'мл')].filter(Boolean).join(' · ')
    || 'Вес штуки не задан в карточке ингредиента';
  const patch = (next: Partial<RecipeDraftRow>) => onChange({ ...row, ...next });
  function changeUnit(nextUnit: UnitCode) {
    const factor = unitFactor(row.unit) / unitFactor(nextUnit);
    patch({ unit: nextUnit, amount: scaleAmount(row.amount, factor) ?? 0,
      netAmount: row.netAmount == null ? row.netAmount : scaleAmount(row.netAmount, factor),
      ...(row.variantAmounts && { variantAmounts: Object.fromEntries(Object.entries(row.variantAmounts).map(([id, quantity]) => [id, scaleAmount(quantity, factor) ?? 0])) }),
    });
  }
  function changeGross(value: number | null) {
    const amount = value ?? 0;
    if (processing) patch({ amount, processingBasis: manualNet ? 'manual' : 'gross', netAmount: manualNet ? netAmount : undefined });
    else {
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
  function toggleManualNet() {
    if (processing) {
      patch(manualNet ? { processingBasis: 'gross', netAmount: undefined } : { processingBasis: 'manual', netAmount });
      return;
    }
    // Switching off returns the automatic net: the typed weight and volume are dropped.
    if (manualNet) patch({ measuredNetWeightGrams: null, ...(volume && { netAmount: undefined, lossPercent: 0 }) });
    setNetOpen(!manualNet);
  }
  const automaticNet = netGrams != null ? recipeQuantity(netGrams, 'г') : netMl != null ? recipeQuantity(Number(netMl.toFixed(3)), 'мл')
    : inlineAmount(netAmount, row.unit);
  const units = unitsForType(row.unitType);
  // PWA md: from 768 px the composition is a table.
  const wide = width >= 768;
  // Half a row leaves the gross input two digits wide on the narrowest phones, so there each weight takes the whole row.
  const weightCell = wide ? styles.amountWide : width < 380 ? styles.full : styles.half;
  const removeButton = <FastPressable accessibilityRole="button" accessibilityLabel={'Убрать ' + row.name} accessibilityHint="Убрать из состава"
    disabled={disabled} hitSlop={4} onPress={onRemove} style={styles.iconBtn}><PwaIcon name="close" size={16} color={colors.textMuted} /></FastPressable>;
  return <View style={[styles.rowCard, wide && styles.rowWide]}>
    <View style={[styles.cell, wide ? styles.productWide : styles.full]}>
      {!wide ? <View style={styles.rowHeader}>
        <Text style={styles.cellLabel} translate>Продукт</Text>
        {removeButton}
      </View> : null}
      <AnchoredSelectScope><Select title={'Заменить ' + row.name} value={row.ingredientId} searchable disabled={disabled || !canReplace}
        options={[{ value: row.ingredientId, label: row.name + ', ' + productUnit, translate: false }, ...productOptions.filter((option) => option.value !== row.ingredientId)]}
        onChange={(id) => { if (id !== row.ingredientId) onReplace(id); }} /></AnchoredSelectScope>
      {ingredient?.isActive === false ? <Text style={styles.warningSm} translate>Архивная складская позиция</Text> : null}
      {previewVariant && calculated ? <Text style={styles.muted}>Вариант: {recipeQuantity(calculated.amount, unitLabel(calculated.amountUnit))} брутто
        {calculated.netWeightGrams != null ? ' · ' + recipeQuantity(calculated.netWeightGrams, 'г') + ' нетто'
          : calculated.netAmount != null ? ' · ' + recipeQuantity(calculated.netAmount, unitLabel(calculated.amountUnit)) + ' нетто' : ''}</Text> : null}
      {visibleWarehouse ? <Text style={styles.muted}>Склад: {visibleWarehouse}
        {warehouseOverride && !disabled ? <>{' · '}<Text style={styles.linkSm} accessibilityRole="button" accessibilityHint="Списывать со склада цеха"
          onPress={() => patch({ warehouseId: null, fromCommonWarehouse: false })}>по цеху</Text></> : null}</Text> : null}
      {variantNorms.length > 0 ? <Text style={styles.muted}>По вариантам: {variantNorms.join(', ')}
        {!disabled ? <>{' · '}<Text style={styles.linkSm} accessibilityRole="button" accessibilityHint="Варианты будут списывать базовую норму"
          onPress={() => patch({ variantAmounts: undefined })}>сбросить</Text></> : null}</Text> : null}
    </View>
    {processing || stages.length || wide ? <View style={[styles.cell, wide ? styles.processingWide : styles.full]}>
      {!wide ? <Text style={styles.cellLabel} translate>Метод приготовления</Text> : null}
      {processing ? <View style={styles.methods}>
        <RecipeProcessingChoices methods={rowMethods} rowName={row.name} stages={stages} defaults={ingredient?.processingLosses}
          disabled={disabled} onChange={updateStages} />
        {!disabled ? <FastPressable accessibilityRole="button" accessibilityLabel={'Метод приготовления: ' + row.name} accessibilityHint="Настроить этапы и потери"
          hitSlop={6} onPress={() => setProcessingOpen(true)} style={styles.methodMore}>
          {rowMethods.length ? <PwaIcon name="ellipsis" size={20} color={colors.textMuted} />
            : <Text style={styles.link}>{stages.length || appliedProcessingLoss ? processingSummary(stages, appliedProcessingLoss) : 'Выбрать'}</Text>}
        </FastPressable> : !rowMethods.length ? <Text style={styles.muted}>—</Text> : null}
      </View> : <Text style={styles.muted}>{stages.length ? processingSummary(stages, fallbackLoss) : '—'}</Text>}
      {missingDefaults ? <Text style={styles.warningSm} translate>Потери не настроены в карточке</Text> : null}
    </View> : null}
    <View style={[styles.cell, weightCell]}>
      {!wide ? <Text style={styles.cellLabel} translate>Брутто</Text> : null}
      <View style={styles.inline}>
        {perPiece != null ? <QuantityInput key={grossMeasure} label={grossLabel + ', ' + measureLabel}
          value={pieceGrossGrams(row.amount, perPiece) || null} invalid={row.amount <= 0} disabled={disabled} precision={3}
          onChange={(value) => changeGross(piecesFromGrams(value, perPiece))} style={styles.flex} />
          : <QuantityInput key="amount" label={grossLabel} value={row.amount || null} invalid={row.amount <= 0} disabled={disabled}
            autoFocus={autoFocusGross} onChange={changeGross} style={styles.flex} />}
        {gramsPerPiece != null || mlPerPiece != null ? <View style={styles.unitSelect}><Select title={'Единица ' + row.name} style={styles.plainSelect} textStyle={styles.plainSelectText}
          value={perPiece != null && grossMeasure ? grossMeasure : 'pcs'} disabled={disabled}
          options={[{ value: 'pcs', label: unit }, ...(gramsPerPiece != null ? [{ value: 'g', label: 'г' }] : []),
            ...(mlPerPiece != null ? [{ value: 'ml', label: 'мл' }] : [])]}
          onChange={(value) => setGrossMeasure(value === 'g' || value === 'ml' ? value : undefined)} /></View>
        : units.length > 1 ? <View style={styles.unitSelect}><Select title={'Единица ' + row.name} style={styles.plainSelect}
          textStyle={styles.plainSelectText} value={row.unit} options={units} disabled={disabled}
          onChange={changeUnit} /></View>
        : <Text style={styles.unitText}
          accessibilityHint={pieces ? 'Чтобы вводить брутто в граммах или миллилитрах, укажите вес или объём одной штуки в карточке ингредиента' : undefined}>{unit}</Text>}
        <FastPressable accessibilityRole="button" accessibilityLabel={'Указать нетто вручную: ' + row.name}
          accessibilityHint={manualNet ? 'Выключить ручной ввод нетто' : 'Указать нетто вручную'} accessibilityState={{ selected: manualNet, disabled }}
          disabled={disabled} hitSlop={4} onPress={toggleManualNet} style={[styles.weightMode, manualNet && styles.weightModeOn]}>
          <RecipeWeightLinkIcon color={manualNet ? '#FFFFFF' : colors.textMuted} />
        </FastPressable>
      </View>
      {perPiece != null && row.amount > 0 ? <Text style={styles.muted}>= {recipeQuantity(row.amount, unit)}</Text> : null}
      {pieces && stockWriteoff != null && grossForComparison != null && stockWriteoff !== grossForComparison
        ? <Text style={styles.muted} accessibilityHint={PIECE_ROUNDING_HINT}>Спишется {recipeQuantity(stockWriteoff, unit)} — округление в карточке</Text> : null}
    </View>
    <View style={[styles.cell, weightCell]}>
      {!wide ? <Text style={styles.cellLabel} translate>Нетто</Text> : null}
      {!manualNet ? <Text style={[styles.netText, invalidNet && styles.danger]}
        accessibilityHint={pieces ? pieceWeightLabel : 'Нетто рассчитывается автоматически. Для ручного ввода нажмите на скрепку.'}>
        {processing ? inlineAmount(netAmount, row.unit) : automaticNet}</Text>
      : processing ? <View style={styles.inline}>
        <QuantityInput label={netLabel} value={netAmount} invalid={invalidNet} disabled={disabled} style={styles.flex}
          onChange={(value) => patch({ netAmount: value })} />
        <Text style={styles.unitText}>{unit}</Text>
      </View> : volume ? <View style={styles.inline}>
        {netInGrams ? <QuantityInput key="grams" label={netLabel + ', г'} value={measuredGrams} precision={3} disabled={disabled} style={styles.flex}
          onChange={(measuredNetWeightGrams) => patch({ measuredNetWeightGrams })} />
          : <QuantityInput key="volume" label={netLabel + ', ' + unit} value={netAmount} invalid={invalidNet} disabled={disabled} style={styles.flex}
            onChange={(value) => {
              const amount = row.amount || value || 0;
              const net = value ?? amount;
              patch({ amount, netAmount: net, lossPercent: lossFromAmounts(amount, net) });
            }} />}
        <View style={styles.unitSelect}><Select title={'Единица нетто ' + row.name} style={styles.plainSelect} textStyle={styles.plainSelectText} value={netInGrams ? 'g' : 'volume'} disabled={disabled}
          options={[{ value: 'volume', label: unit }, { value: 'g', label: 'г' }]} onChange={(value) => setNetInGrams(value === 'g')} /></View>
      </View> : <View style={styles.inline}>
        <QuantityInput label={netLabel + ', г'} value={measuredGrams} precision={3} disabled={disabled} style={styles.flex}
          placeholder={netGrams == null ? 'вес' : String(netGrams)} onChange={(measuredNetWeightGrams) => patch({ measuredNetWeightGrams })} />
        <Text style={styles.unitText}>г</Text>
      </View>}
    </View>
    {showCosts ? <View style={[styles.cell, wide ? styles.costWide : styles.costRow]}>
      {!wide ? <Text style={styles.cellLabel} translate>{costLabel}</Text> : null}
      <View style={wide ? undefined : styles.alignEnd}>
        {bookCost == null ? <Text style={styles.muted} translate>{pending ? 'Расчёт…' : '—'}</Text>
          : <Text style={[styles.cost, styles.right]}>{money(bookCost)}</Text>}
        {netCost != null && netCost !== bookCost ? <Text style={[styles.muted, styles.right]}>Без НДС {money(netCost)}</Text> : null}
      </View>
    </View> : null}
    {wide ? <View style={styles.removeWide}>{removeButton}</View> : null}
    {processingOpen && processing ? <MenuDialog title={'Метод приготовления: ' + row.name} onClose={() => setProcessingOpen(false)}
      footer={<Button title="Готово" size="md" onPress={() => setProcessingOpen(false)} />}>
      <RecipeProcessingFields label={'Метод приготовления: ' + row.name} basis={basis} stages={stages} gross={row.amount}
        unit={unit} defaults={ingredient?.processingLosses} disabled={disabled} onStages={updateStages} />
      {basis === 'manual' && stages.length > 0 && effectiveLoss != null && Math.abs(effectiveLoss - configuredLoss) >= 0.01
        ? <Text style={styles.muted}>По брутто и нетто: {lossLabel(effectiveLoss)}</Text> : null}
    </MenuDialog> : null}
  </View>;
}

export function RecipeStockBasis({ stockItem }: { stockItem: NonNullable<RecipePreview['stockItem']> }) {
  return <Text style={styles.secondary}>При продаже списывается <Text style={styles.strong}>{stockItem.name}</Text>
    {' · '}{recipeQuantity(stockItem.amount, unitLabel(stockItem.unit))}{stockItem.warehouseName ? ' · ' + stockItem.warehouseName : ''}</Text>;
}

export function RecipeCostSummary({ preview, showCosts, showPriceMetrics = true, showMissing = true, showError = true, beside = false }: {
  preview: CompositionPreview; showCosts: boolean; showPriceMetrics?: boolean; showMissing?: boolean; showError?: boolean;
  /** Next to the price of a tech card (PWA .poster-techcard-price-content): the markup and the net cost first, the values bold. */
  beside?: boolean;
}) {
  const vat = useVatEnabled();
  const match = preview.data;
  const stockItem = match?.stockItem;
  const missing = stockItem ? match?.productionMissingCosts ?? match?.missingCosts : match?.missingCosts;
  const partial = match?.partialFoodCost ?? null;
  const incomplete = match?.foodCost == null && partial != null;
  const metrics = match && (showPriceMetrics || incomplete) ? [
    { key: 'food', label: 'Фудкост', value: match.foodCostPercent, format: taxRateLabel },
    { key: 'markup', label: 'Наценка', value: match.markupPercent, format: taxRateLabel },
    { key: 'margin', label: 'Маржа', value: match.marginAmount, format: money },
  ].filter(({ key, value }) => incomplete ? key !== 'margin' : value != null && Number.isFinite(value)) : [];
  if (!showCosts && !stockItem) return null;
  const value = [styles.metricValue, beside && styles.metricBold];
  const netCost = vat && match?.accountingConfigured ? <View><Text style={styles.metricLabel} translate>Себестоимость без НДС</Text>
    <Text style={value}>{match.foodCostExcludingVat == null ? '—' : money(match.foodCostExcludingVat)}</Text></View> : null;
  const metric = ({ key, label, value: amount, format }: (typeof metrics)[number]) => <View key={key}>
    <Text style={styles.metricLabel} translate>{label}</Text><Text style={value}>{incomplete || amount == null ? '—' : format(amount)}</Text>
  </View>;
  return <View style={styles.stackSm}>
    {showCosts ? <View style={[styles.metrics, beside && styles.metricsBeside]}>
      {beside ? metrics.filter(({ key }) => key === 'markup').map(metric) : null}
      {beside ? netCost : null}
      <View><Text style={styles.metricLabel} translate>{vat ? 'Учётная себестоимость' : stockItem ? 'Себестоимость по складу' : 'Себестоимость'}</Text>
        {match?.foodCost == null ? preview.pending ? <Text style={value} translate>Расчёт…</Text>
          : partial != null ? <PartialCostText style={value} missing={missing ?? []}>{money(partial)}</PartialCostText>
          : <Text style={value} translate>{match && !match.accountingConfigured ? 'Не настроена' : 'Не рассчитана'}</Text>
          : <Text style={value}>{money(match.foodCost)}</Text>}</View>
      {beside ? null : netCost}
      {metrics.filter(({ key }) => !beside || key !== 'markup').map(metric)}
    </View> : null}
    {stockItem ? <RecipeStockBasis stockItem={stockItem} /> : null}
    {showCosts && showMissing && !!missing?.length ? <Text style={styles.secondary}>{partial != null && match?.foodCost == null
      ? `* Посчитано без учёта: ${missing.join(', ')} — по ним нет данных о себестоимости.`
      : `Калькуляция неполная. Нет данных о себестоимости для ${missing.join(', ')}.`}</Text> : null}
    {showError && preview.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(preview.error)}{' '}
      <Text style={styles.underline} onPress={() => void preview.retry()} translate>Повторить расчёт</Text></Text> : null}
  </View>;
}

export function RecipeBatchPanel({ preview, pending, input, showCosts }: {
  preview?: RecipePreview; input: RecipePreviewInput | null; pending: boolean; showCosts: boolean;
}) {
  const [value, setValue] = useState(String(input?.inputPortions ?? 1));
  const portions = Number(value);
  const valid = Number.isInteger(portions) && portions > 0 && portions <= 10_000;
  const fetchBatch = !!input && valid && portions > 1 && portions !== input.batchPortions;
  const batchPreview = useRecipePreview(fetchBatch ? { ...input, batchPortions: portions } : null);
  const batch = (fetchBatch ? batchPreview.data : preview)?.batch;
  const { items, output } = preview ?? {};
  const batchCost = portions === 1 ? preview?.compositionCostForScaling ?? preview?.compositionFoodCost : batch?.compositionCost;
  const batchPartial = batchCost == null ? (portions === 1 ? preview?.compositionPartialCost : batch?.compositionPartialCost) ?? null : null;
  const costText = (divisor: number) => batchCost != null ? <Text style={styles.metricValue}>{money(batchCost / divisor)}</Text>
    : batchPartial != null ? <PartialCostText style={styles.metricValue} missing={preview?.compositionMissingCosts ?? []}>{money(batchPartial / divisor)}</PartialCostText>
    : <Text style={styles.metricValue} translate>Не рассчитана</Text>;
  const loading = pending || (fetchBatch && batchPreview.pending);
  const batchItems = new Map(batch?.items.map((item) => [item.ingredientId, item]));
  return <View style={styles.stack}>
    <View style={styles.inline}>
      <Text style={styles.text} translate>Количество порций</Text>
      <TextInput value={value} onChangeText={setValue} keyboardType="number-pad" accessibilityLabel="Количество порций"
        style={[styles.quantity, styles.portions, !valid && styles.invalid]} />
    </View>
    {!valid ? <Text style={styles.danger} translate>Введите целое число порций от 1 до 10 000.</Text>
      : batchPreview.error ? <Text accessibilityRole="alert" style={styles.danger}>{apiError(batchPreview.error)}{' '}
        <Text style={styles.underline} onPress={() => void batchPreview.retry()} translate>Повторить расчёт</Text></Text>
      : loading || !items?.length ? <Text style={styles.muted} translate>{loading ? 'Расчёт…' : 'Расчёт партии пока недоступен.'}</Text>
      : <>
        <View style={styles.metrics}>
          <View><Text style={styles.metricLabel} translate>Выход партии</Text>
            <Text style={styles.metricValue}>{output ? recipeQuantity(output.amount * portions, unitLabel(output.unit)) : 'Не указан'}</Text></View>
          {showCosts ? <>
            <View><Text style={styles.metricLabel} translate>Стоимость порции</Text>{costText(portions)}</View>
            <View><Text style={styles.metricLabel} translate>Стоимость партии</Text>{costText(1)}</View>
          </> : null}
        </View>
        <View>
          <View style={styles.batchHead}><Text style={[styles.metricLabel, styles.flex]} translate>Ингредиент</Text>
            <Text style={[styles.metricLabel, styles.batchAmount]} translate>Брутто на партию</Text></View>
          {items.map((item) => {
            const gross = Number((item.amount * portions).toFixed(6));
            const writeoff = portions === 1 ? item.stockWriteoffAmount : batchItems.get(item.ingredientId)?.stockWriteoffAmount;
            return <View key={item.ingredientId} style={styles.batchRow}>
              <View style={styles.flex}><Text style={styles.text}>{item.name}</Text>
                {item.warehouseName ? <Text style={styles.muted}>{item.warehouseName}</Text> : null}</View>
              <View style={styles.batchAmount}><Text style={[styles.text, styles.right]}>{recipeQuantity(gross, unitLabel(item.amountUnit))}</Text>
                {writeoff != null && writeoff !== gross ? <Text style={[styles.muted, styles.right]}>Спишется {recipeQuantity(writeoff, unitLabel(item.amountUnit))}</Text> : null}</View>
            </View>;
          })}
        </View>
      </>}
  </View>;
}

/** PWA RecipeBatchPreview: the batch calculation folded under the composition. */
export function RecipeBatchPreview(props: { preview?: RecipePreview; input: RecipePreviewInput | null; pending: boolean; showCosts: boolean }) {
  const [open, setOpen] = useState(false);
  return <View style={styles.batchBox}>
    <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.batchSummary}>
      <PwaIcon name={open ? 'chevronDown' : 'chevronRight'} size={16} color={colors.textMuted} />
      <Text style={styles.batchTitle} translate>Расчёт партии</Text>
    </FastPressable>
    {open ? <RecipeBatchPanel {...props} /> : null}
  </View>;
}

export function BatchDialog(props: { preview?: RecipePreview; input: RecipePreviewInput | null; pending: boolean; showCosts: boolean; onClose: () => void }) {
  return <MenuDialog title="Расчёт партии" tall onClose={props.onClose} footer={<DialogButtons>
    <Button title="Закрыть" variant="secondary" size="md" onPress={props.onClose} style={styles.flex} />
  </DialogButtons>}><RecipeBatchPanel {...props} /></MenuDialog>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  full: { width: '100%' },
  half: { flexBasis: '44%', flexGrow: 1 },
  section: { gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.lg },
  sectionCompact: { borderTopWidth: 0, paddingTop: 0 },
  compactHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.md, rowGap: 4 },
  compactTitle: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  heading: { fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  subtitle: { fontSize: 13, color: colors.textMuted },
  stack: { gap: spacing.md },
  stackSm: { gap: spacing.sm },
  stackXs: { gap: 4 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg, rowGap: spacing.sm },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // PWA max-md: a composition row is a grey block without a border, two columns of cells.
  rowCard: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.sm, borderRadius: radius.md, padding: 10,
    backgroundColor: colors.background },
  // From 768 px the composition is a table on one grey panel (PWA .recipe-editor-panel).
  panel: { borderRadius: 12, backgroundColor: colors.background, paddingHorizontal: 16 },
  rowWide: { flexWrap: 'nowrap', alignItems: 'flex-start', paddingHorizontal: 0, paddingVertical: 9, borderRadius: 0, borderTopWidth: 1, borderTopColor: colors.border },
  addRowWide: { flexDirection: 'column', flexWrap: 'nowrap', paddingHorizontal: 0, borderRadius: 0, borderTopWidth: 1, borderTopColor: colors.border },
  removeWide: { width: 30, paddingTop: 5 },
  cell: { gap: 4, minWidth: 0 },
  productWide: { flex: 3 },
  processingWide: { flex: 2 },
  amountWide: { flex: 2 },
  costWide: { flex: 1.4, alignItems: 'flex-end', paddingTop: 8 },
  costHead: { flex: 1.4, textAlign: 'right' },
  tableHead: { flexDirection: 'row', alignItems: 'center', columnGap: spacing.md, minHeight: 35 },
  headText: { fontSize: 13, color: colors.textMuted },
  footerWide: { flexWrap: 'nowrap' },
  outputWide: { flex: 3 },
  batchBox: { gap: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.background,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  batchSummary: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28 },
  batchTitle: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  costRow: { width: '100%', flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  alignEnd: { alignItems: 'flex-end' },
  rowHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 20 },
  cellLabel: { fontSize: 12, color: colors.textMuted },
  iconBtn: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  quantity: { height: 40, minWidth: 56, borderWidth: 1, borderColor: colors.border, borderRadius: 4, paddingHorizontal: 10, fontSize: 14,
    color: colors.textPrimary, backgroundColor: colors.white },
  readOnly: { backgroundColor: colors.background, color: colors.textSecondary },
  invalid: { borderColor: colors.danger },
  stagePercent: { width: 72, minWidth: 72 },
  // PWA: the unit next to the weight is a plain select without a box.
  unitSelect: { width: 46 },
  plainSelect: { height: 38, borderWidth: 0, backgroundColor: 'transparent', paddingHorizontal: 2, gap: 2 },
  plainSelectText: { fontSize: 13, color: colors.textSecondary },
  unitText: { fontSize: 13, color: colors.textSecondary, minWidth: 22 },
  weightMode: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 4, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.background },
  weightModeOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  netText: { minHeight: 40, textAlignVertical: 'center', paddingTop: 10, fontSize: 14, color: colors.textSecondary },
  methods: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.md, rowGap: 6, minHeight: 36 },
  methodChoice: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 30 },
  methodText: { fontSize: 13, color: colors.textPrimary },
  methodMore: { minHeight: 30, minWidth: 30, justifyContent: 'center' },
  box: { width: 16, height: 16, borderRadius: 4, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.white },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  dimmed: { opacity: 0.5 },
  cost: { fontSize: 15, color: colors.textPrimary },
  addLink: { minHeight: 36, justifyContent: 'center' },
  portions: { width: 120 },
  footer: { gap: spacing.sm, paddingTop: spacing.xs },
  footerLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  // PWA .recipe-composition-empty: a grey sheet with a picture and a bordered «+ Добавить продукт».
  emptyBox: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, backgroundColor: colors.background, padding: 12 },
  emptyBoxWide: { gap: 20, paddingVertical: 16, paddingHorizontal: 24 },
  emptyActions: { marginTop: spacing.xs },
  emptyAdd: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 4, borderWidth: 1, borderColor: colors.primary, borderRadius: 4 },
  emptyAddText: { fontWeight: '600' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 8 },
  metricLabel: { fontSize: 13, color: colors.textMuted },
  metricValue: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  metricsBeside: { columnGap: 22, rowGap: 4 },
  metricBold: { fontWeight: '700' },
  batchHead: { flexDirection: 'row', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  batchRow: { flexDirection: 'row', gap: spacing.sm, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  batchAmount: { width: 140 },
  text: { fontSize: 14, color: colors.textPrimary },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  muted: { fontSize: 12, color: colors.textMuted },
  right: { textAlign: 'right' },
  link: { fontSize: 14, color: colors.primary },
  linkSm: { fontSize: 12, color: colors.primary },
  danger: { fontSize: 14, color: colors.danger },
  error: { fontSize: 14, color: colors.danger },
  warningSm: { fontSize: 12, color: colors.warning },
  underline: { textDecorationLine: 'underline' },
});
