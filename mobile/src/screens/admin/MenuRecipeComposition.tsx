// Port of PWA warehouse/RecipeDraftFields.tsx, RecipeProcessingFields.tsx, RecipeQuantityInput.tsx,
// RecipeCostSummary.tsx and RecipeBatchPreview.tsx. Desktop table rows become cards on the phone (as max-xl in the PWA).
import React, { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { colors, radius, spacing } from '@/theme';
import { money } from '@/utils/format';
import { useIngredients, useWarehouseLocations, type Ingredient } from '@/services/api/warehouse';
import { ALL_UNITS, unitLabel, unitsForType, type UnitCode } from '@/services/api/warehouseUnits';
import { useRecipePreview, type RecipePreview, type RecipePreviewInput, type RecipePreviewState } from '@/services/api/menuWorkspace';
import {
  displayedProcessingStages, lossFromAmounts, MAX_PROCESSING_STAGES, MIN_STAGE_LOSS, netFromLoss, pieceGrossGrams, pieceNetWeight, piecesFromGrams, PROCESSING_METHODS,
  processingQuantities, processingRetention, recipeQuantity, supportsProcessing,
  type ProcessingBasis, type ProcessingMethod, type ProcessingStage, type RecipeDraftRow,
} from './menuRecipeDraft';
import { CatalogueIngredientEditor } from './CatalogueIngredientEditor';
import { DialogButtons, MenuDialog, PartialCostText } from './MenuWorkspaceUi';
import { taxRateLabel } from './MenuTaxSelect';

type IngredientWithPiece = Ingredient & { pieceWeightGrams?: number | null; pieceVolumeMl?: number | null };
type NamedVariant = { id: string; name: string };
type PreviewRow = RecipePreview['items'][number];

const unitFactor = (unit: UnitCode) => ALL_UNITS.find((value) => value.code === unit)?.factor ?? 1;
const scaleAmount = (amount: number | null | undefined, factor: number) => amount == null ? null : Number((amount * factor).toFixed(6));
const lossLabel = (loss: number) => taxRateLabel(Number(loss.toFixed(2)));

function newRow(item: Ingredient): RecipeDraftRow {
  return { ingredientId: item.id, name: item.name, unitType: item.unitType, amount: 0, unit: item.baseUnit ?? item.displayUnit };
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

export function RecipeProcessingFields({ label, basis, stages, gross, unit, defaults, disabled, onBasis, onStages }: {
  label: string; basis: ProcessingBasis; stages: readonly ProcessingStage[]; gross: number; unit: string;
  defaults?: Ingredient['processingLosses'] | null; disabled?: boolean;
  onBasis: (basis: ProcessingBasis) => void; onStages: (stages: ProcessingStage[]) => void;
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
    <Select title={`Основа расчёта: ${label}`} value={basis} disabled={disabled} options={basisOptions} onChange={onBasis} />
  </View></AnchoredSelectScope>;
}

export function RecipeDraftFields({ rows, onChange, variants = [], showCosts = true, allowCreate = true, disabled = false, preview,
  previewVariant, outputDetails, batchAction, inputPortions = 1, heading = 'Состав' }: {
  rows: RecipeDraftRow[]; onChange: (rows: RecipeDraftRow[]) => void; variants?: { id?: string; name: string }[];
  showCosts?: boolean; allowCreate?: boolean; disabled?: boolean; preview: RecipePreviewState; previewVariant?: string;
  outputDetails?: ReactNode; batchAction?: ReactNode; inputPortions?: number; heading?: string;
}) {
  const ingredients = useIngredients('');
  const warehouses = useWarehouseLocations(rows.length > 0);
  const [addingProduct, setAddingProduct] = useState(false);
  const [creating, setCreating] = useState<string>();
  const [focusGrossId, setFocusGrossId] = useState<string>();
  const existing = new Set(rows.map((row) => row.ingredientId));
  const active = (ingredients.data ?? []).filter((item) => item.isActive);
  const available = active.filter((item) => !existing.has(item.id));
  const hasAvailable = available.length > 0;
  const ingredientsById = new Map((ingredients.data ?? []).map((item) => [item.id, item as IngredientWithPiece]));
  const calculatedById = new Map(preview.data?.items.map((item) => [item.ingredientId, item]));
  const batchById = new Map(preview.data?.batch?.items.map((item) => [item.ingredientId, item]));
  const namedVariants = variants.filter((variant): variant is NamedVariant => !!variant.id);
  const productOptions = available.map((item) => ({ value: item.id, label: `${item.name} · ${unitLabel(item.baseUnit ?? item.displayUnit)}`, translate: false }));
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
  const addProduct = !disabled && !addingProduct ? <Button title="+ Добавить продукт" variant="secondary" size="md"
    disabled={!allowCreate && !hasAvailable && !ingredients.isPending && !ingredients.isError} onPress={() => setAddingProduct(true)} /> : null;
  return <AnchoredSelectScope><View style={styles.section} accessibilityLabel="Состав техкарты">
    <View style={styles.headingRow}>
      <Text style={styles.heading} translate>{heading}</Text>
      {inputPortions > 1 ? <Text style={styles.mutedSm}>Нормы на {inputPortions.toLocaleString('ru-RU')} порций</Text> : null}
    </View>
    {rows.length > 0 || addingProduct ? <View style={styles.stackSm}>
      {rows.map((row, index) => <CompositionRow key={row.ingredientId} row={row} showCosts={showCosts} disabled={disabled}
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
      {addingProduct ? <View style={styles.rowCard}>
        <View style={styles.rowHeader}>
          <Text style={styles.cellLabel} translate>Продукт</Text>
          <FastPressable accessibilityRole="button" accessibilityLabel="Отменить добавление продукта" hitSlop={6} onPress={() => setAddingProduct(false)} style={styles.iconBtn}>
            <PwaIcon name="close" size={16} color={colors.textMuted} />
          </FastPressable>
        </View>
        <AnchoredSelectScope><Select title="Продукт для состава" value="" placeholder="Найдите продукт…" searchable options={productOptions}
          createOption={allowCreate && !ingredients.isError ? { onCreate: setCreating } : undefined}
          disabled={disabled || ingredients.isPending} onChange={(id) => { const selected = ingredientsById.get(id); if (selected?.isActive) add(selected); }} /></AnchoredSelectScope>
        {ingredients.isError ? <Text style={styles.error}>{apiError(ingredients.error)}</Text> : null}
      </View> : null}
      <View style={styles.footer}>
        <View style={styles.wrap}>{addProduct}{batchAction}</View>
        <View style={styles.footerLine}>
          <View style={styles.flex}>{outputDetails ?? <Text style={styles.text}>Выход порции <Text style={styles.strong}>{output ?? '—'}</Text></Text>}</View>
          {showCosts ? <Text style={styles.text}>{totalLabel}: {footerCost == null
            ? preview.pending ? <Text style={styles.strong} translate>Расчёт…</Text>
              : footerPartial != null ? <PartialCostText style={styles.strong} missing={missingCosts}>{money(footerPartial)}</PartialCostText>
              : <Text style={styles.strong} translate>не рассчитано</Text>
            : <Text style={styles.strong}>{money(footerCost)}</Text>}</Text> : null}
        </View>
      </View>
    </View> : <View style={styles.emptyBox}>
      <Text style={styles.strong} translate>В составе пока нет продуктов</Text>
      {!disabled ? <Text style={styles.secondary} translate>Добавьте ингредиенты или полуфабрикаты для расчёта выхода и себестоимости.</Text> : null}
      {addProduct || inputPortions > 1 ? <View style={styles.wrap}>{addProduct}{batchAction}</View> : null}
    </View>}
    {!addingProduct && ingredients.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(ingredients.error)}{' '}
      <Text style={styles.underline} onPress={() => void ingredients.refetch()} translate>Повторить</Text></Text> : null}
    {preview.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(preview.error)}{' '}
      <Text style={styles.underline} onPress={() => void preview.retry()} translate>Повторить расчёт</Text></Text> : null}
    {showCosts && missingCosts.length > 0 ? <Text style={styles.warning}>{footerCost == null && footerPartial != null
      ? `* Итог посчитан без учёта: ${missingCosts.join(', ')} — по ним нет данных о себестоимости.`
      : `Неполная калькуляция. Нет данных о себестоимости: ${missingCosts.join(', ')}.`}</Text> : null}
    {creating !== undefined ? <CatalogueIngredientEditor item={null} initialName={creating} compact onClose={() => setCreating(undefined)} onSaved={add} /> : null}
  </View></AnchoredSelectScope>;
}

function CompositionRow({ row, ingredient, productOptions, canReplace, autoFocusGross, calculated, batch, pending, showCosts, disabled,
  previewVariant, inputPortions, variants, locations, onChange, onReplace, onRemove }: {
  row: RecipeDraftRow; ingredient?: IngredientWithPiece; productOptions: { value: string; label: string; translate: boolean }[];
  canReplace: boolean; autoFocusGross: boolean; calculated?: PreviewRow; batch?: NonNullable<RecipePreview['batch']>['items'][number];
  pending: boolean; showCosts: boolean; disabled: boolean; previewVariant?: string; inputPortions: number; variants: NamedVariant[];
  locations: { id: string; name: string }[]; onChange: (row: RecipeDraftRow) => void; onReplace: (id: string) => void; onRemove: () => void;
}) {
  const { width } = useWindowDimensions();
  const [dialog, setDialog] = useState<'processing' | 'net' | 'settings'>();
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
  const basis: ProcessingBasis = row.processingBasis ?? (row.netAmount == null ? 'gross' : 'manual');
  const retention = processingRetention(stages, fallbackLoss);
  const calculatedBaseNet = previewVariant ? null : scaleAmount(calculated?.netAmount, inputPortions);
  const calculatedBaseWeight = previewVariant ? null : scaleAmount(calculated?.netWeightGrams, inputPortions);
  const netAmount = processing && basis === 'gross' ? processingQuantities(row.amount, 0, basis, retention).netAmount
    : (row.processingBasis === 'manual' || row.processingBasis === 'net') && row.netAmount == null
      ? null : row.netAmount ?? calculatedBaseNet ?? netFromLoss(row.amount, fallbackLoss);
  const pieceGrams = ingredient ? ingredient.pieceWeightGrams : calculated?.pieceWeightGrams;
  const gramsPerPiece = pieces && pieceGrams != null && pieceGrams > 0 ? pieceGrams : null;
  const pieceMl = ingredient ? ingredient.pieceVolumeMl : calculated?.pieceVolumeMl;
  const mlPerPiece = pieces && pieceMl != null && pieceMl > 0 ? pieceMl : null;
  // Grams and millilitres are only a way to type a piece's gross: the row keeps, costs and writes off the pieces.
  const perPiece = grossMeasure === 'g' ? gramsPerPiece : grossMeasure === 'ml' ? mlPerPiece : null;
  const netMl = pieces ? pieceNetWeight(netAmount, mlPerPiece) : null;
  const measuredGrams = row.measuredNetWeightGrams ?? null;
  const netGrams = measuredGrams ?? calculatedBaseWeight ?? (pieces ? pieceNetWeight(netAmount, pieceGrams) : null);
  const invalidNet = processing ? (basis === 'net' ? retention <= 0 || !netAmount : netAmount == null || netAmount < 0)
    : netAmount != null && (netAmount < 0 || netAmount > row.amount || (fallbackLoss === 100 && netAmount > 0));
  const effectiveLoss = row.amount > 0 && netAmount != null ? (1 - netAmount / row.amount) * 100 : null;
  const configuredLoss = (1 - retention) * 100;
  const appliedProcessingLoss = stages.length ? configuredLoss : effectiveLoss;
  const missingDefaults = ingredient && stages.some(({ method, lossPercent }) => lossPercent === 0 && ingredient.processingLosses?.[method] == null);
  const warehouseChoice = row.warehouseId ?? (row.fromCommonWarehouse ? 'common' : 'auto');
  const explicitWarehouse = locations.find((location) => location.id === row.warehouseId);
  const savedWarehouseName = explicitWarehouse?.name ?? calculated?.warehouseName ?? 'Сохранённый склад';
  const warehouseOverride = row.warehouseId ? savedWarehouseName : row.fromCommonWarehouse ? 'Общий склад' : null;
  const visibleWarehouse = warehouseOverride ?? (disabled ? calculated?.warehouseName : null);
  const previewCost = displayedCost?.lineCost;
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
    if (processing) patch({ amount, processingBasis: basis, netAmount: basis === 'gross' ? undefined : netAmount });
    else {
      const nextNet = pieces || row.netAmount === row.amount ? undefined : row.netAmount;
      patch({ amount, netAmount: nextNet, ...(volume && nextNet != null && { lossPercent: lossFromAmounts(amount, nextNet) }) });
    }
  }
  function updateProcessing(nextBasis: ProcessingBasis, nextStages?: ProcessingStage[]) {
    const nextRetention = nextStages === undefined ? retention : processingRetention(nextStages);
    const quantities = processingQuantities(row.amount, netAmount ?? 0, nextBasis, nextRetention);
    patch({ amount: quantities.amount, processingBasis: nextBasis, netAmount: nextBasis === 'gross' ? undefined : netAmount,
      ...(nextStages !== undefined && { processingStages: nextStages, processingMethod: null, lossPercent: 0 }) });
  }
  const units = unitsForType(row.unitType);
  const wide = width >= 900;
  return <View style={[styles.rowCard, wide && styles.rowWide]}>
    <View style={[styles.cell, wide ? styles.productWide : styles.full]}>
      <View style={styles.rowHeader}>
        {!wide ? <Text style={styles.cellLabel} translate>Продукт</Text> : null}
        <View style={styles.rowActions}>
          <FastPressable accessibilityRole="button" accessibilityLabel={'Параметры строки: ' + row.name} disabled={disabled} hitSlop={4}
            accessibilityHint={variants.length ? 'Склад и нормы по вариантам' : 'Склад списания'}
            onPress={() => setDialog('settings')} style={styles.iconBtn}><PwaIcon name="adminSettings" size={16} color={colors.textMuted} /></FastPressable>
          <FastPressable accessibilityRole="button" accessibilityLabel={'Убрать ' + row.name} disabled={disabled} hitSlop={4}
            onPress={onRemove} style={styles.iconBtn}><PwaIcon name="close" size={16} color={colors.textMuted} /></FastPressable>
        </View>
      </View>
      <AnchoredSelectScope><Select title={'Продукт: ' + row.name} value={row.ingredientId} searchable disabled={disabled || !canReplace}
        options={[{ value: row.ingredientId, label: row.name, translate: false }, ...productOptions.filter((option) => option.value !== row.ingredientId)]}
        onChange={onReplace} /></AnchoredSelectScope>
      {ingredient?.isActive === false ? <Text style={styles.warningSm} translate>Архивная складская позиция</Text> : null}
      {previewVariant && calculated ? <Text style={styles.muted}>Вариант: {recipeQuantity(calculated.amount, unitLabel(calculated.amountUnit))} брутто
        {calculated.netWeightGrams != null ? ' · ' + recipeQuantity(calculated.netWeightGrams, 'г') + ' нетто'
          : calculated.netAmount != null ? ' · ' + recipeQuantity(calculated.netAmount, unitLabel(calculated.amountUnit)) + ' нетто' : ''}</Text> : null}
      {visibleWarehouse ? <Text style={styles.muted}>Склад: {visibleWarehouse}</Text> : null}
    </View>
    {processing || stages.length ? <View style={[styles.cell, wide ? styles.processingWide : styles.full]}>
      <Text style={styles.cellLabel} translate>Обработка</Text>
      {processing ? <FastPressable accessibilityRole="button" accessibilityLabel={'Обработка: ' + row.name} disabled={disabled} onPress={() => setDialog('processing')}>
        <Text style={styles.link}>{processingSummary(stages, appliedProcessingLoss)}</Text>
      </FastPressable> : <Text style={styles.muted}>{processingSummary(stages, fallbackLoss)}</Text>}
      {missingDefaults ? <Text style={styles.warningSm} translate>Потери не настроены в карточке</Text> : null}
      {processing && basis === 'manual' && stages.length > 0 && effectiveLoss != null && Math.abs(effectiveLoss - configuredLoss) >= 0.01
        ? <Text style={styles.muted}>По брутто и нетто: {lossLabel(effectiveLoss)}</Text> : null}
    </View> : null}
    <View style={[styles.cell, wide ? styles.amountWide : styles.half]}>
      <Text style={styles.cellLabel} translate>Брутто</Text>
      <View style={styles.inline}>
        {perPiece != null ? <QuantityInput key={grossMeasure} label={'Брутто ' + row.name + ', ' + (grossMeasure === 'ml' ? 'мл' : 'г')}
          value={pieceGrossGrams(row.amount, perPiece) || null} invalid={row.amount <= 0} disabled={disabled} precision={3}
          onChange={(value) => changeGross(piecesFromGrams(value, perPiece))} style={styles.flex} />
          : <QuantityInput key="amount" label={'Брутто ' + row.name} value={row.amount || null} invalid={row.amount <= 0} disabled={disabled}
            autoFocus={autoFocusGross} readOnly={processing && basis === 'net'} onChange={changeGross} style={styles.flex} />}
        {gramsPerPiece != null || mlPerPiece != null ? <View style={styles.unitSelect}><Select title={'Единица ' + row.name}
          value={perPiece != null && grossMeasure ? grossMeasure : 'pcs'} disabled={disabled}
          options={[{ value: 'pcs', label: unit }, ...(gramsPerPiece != null ? [{ value: 'g', label: 'г' }] : []),
            ...(mlPerPiece != null ? [{ value: 'ml', label: 'мл' }] : [])]}
          onChange={(value) => setGrossMeasure(value === 'g' || value === 'ml' ? value : undefined)} /></View>
        : units.length > 1 ? <View style={styles.unitSelect}><Select title={'Единица ' + row.name} value={row.unit} options={units} disabled={disabled}
          onChange={changeUnit} /></View> : <Text style={styles.unitText}>{unit}</Text>}
      </View>
      {perPiece != null && row.amount > 0 ? <Text style={styles.muted}>= {recipeQuantity(row.amount, unit)}</Text> : null}
      {pieces && stockWriteoff != null && grossForComparison != null && stockWriteoff !== grossForComparison
        ? <Text style={styles.muted}>Спишется {recipeQuantity(stockWriteoff, unit)}</Text> : null}
    </View>
    <View style={[styles.cell, wide ? styles.amountWide : styles.half]}>
      <Text style={styles.cellLabel} translate>Нетто</Text>
      {processing ? <View style={styles.inline}>
        <QuantityInput label={netLabel} value={netAmount} invalid={invalidNet} disabled={disabled} readOnly={basis === 'gross'} style={styles.flex}
          onChange={(value) => patch({ processingBasis: basis, netAmount: value, amount: processingQuantities(row.amount, value ?? 0, basis, retention).amount })} />
        <Text style={styles.unitText}>{unit}</Text>
      </View> : <FastPressable accessibilityRole="button" accessibilityLabel={netLabel} accessibilityHint={pieces ? pieceWeightLabel : undefined}
        disabled={disabled} onPress={() => setDialog('net')} style={styles.netButton}>
        <Text style={invalidNet ? styles.danger : styles.link}>{netGrams == null
          ? netMl != null ? recipeQuantity(Number(netMl.toFixed(3)), 'мл') : netAmount == null ? 'Не рассчитано' : recipeQuantity(netAmount, unit)
          : recipeQuantity(netGrams, 'г')}</Text>
      </FastPressable>}
    </View>
    {showCosts ? <View style={[styles.cell, wide ? styles.costWide : styles.costRow]}>
      {!wide ? <Text style={styles.cellLabel} translate>Себестоимость</Text> : null}
      {previewCost == null ? <Text style={styles.muted} translate>{pending ? 'Расчёт…' : 'Не рассчитана'}</Text>
        : <Text style={[styles.strong, styles.right]}>{money(previewCost)}</Text>}
    </View> : null}
    {dialog ? <MenuDialog title={dialog === 'processing' ? 'Обработка: ' + row.name : dialog === 'net' ? 'Нетто: ' + row.name : 'Параметры строки: ' + row.name}
      onClose={() => setDialog(undefined)} footer={<Button title="Готово" size="md" onPress={() => setDialog(undefined)} />}>
      {dialog === 'processing' && processing ? <RecipeProcessingFields label={'Обработка: ' + row.name} basis={basis} stages={stages} gross={row.amount}
        unit={unit} defaults={ingredient?.processingLosses} disabled={disabled} onBasis={(next) => updateProcessing(next)}
        onStages={(next) => updateProcessing(basis, next)} /> : null}
      {dialog === 'net' && volume ? <View style={styles.stackSm}>
        <Text style={styles.cellLabel}>{netLabel}, г</Text>
        <View style={styles.inline}>
          <QuantityInput label={`${netLabel}, г`} value={measuredGrams} precision={3} placeholder="—" disabled={disabled} style={styles.flex}
            onChange={(measuredNetWeightGrams) => patch({ measuredNetWeightGrams })} />
          <Text style={styles.unitText}>г</Text>
        </View>
        <Text style={invalidNet ? styles.danger : styles.muted}>{netAmount == null ? `Объём нетто, ${unit}` : `По объёму · ${recipeQuantity(netAmount, unit)}`}</Text>
        <View style={styles.inline}>
          <QuantityInput label={`${netLabel}, ${unit}`} value={netAmount} invalid={invalidNet} disabled={disabled} style={styles.flex}
            onChange={(value) => { const amount = row.amount || value || 0; const net = value ?? amount;
              patch({ amount, netAmount: net, lossPercent: lossFromAmounts(amount, net) }); }} />
          <Text style={styles.unitText}>{unit}</Text>
        </View>
      </View> : null}
      {dialog === 'net' && pieces ? <View style={styles.stackSm}>
        <View style={styles.inline}>
          <QuantityInput label={netLabel + ', г'} value={measuredGrams} precision={3} disabled={disabled} style={styles.flex}
            placeholder={netGrams == null ? 'Укажите вес' : String(netGrams)} onChange={(measuredNetWeightGrams) => patch({ measuredNetWeightGrams })} />
          <Text style={styles.unitText}>г</Text>
        </View>
        <Text style={styles.muted}>{pieceWeightLabel}. Ручное нетто меняет выход блюда. Брутто определяет списание и себестоимость.</Text>
        {measuredGrams != null ? <FastPressable accessibilityRole="button" disabled={disabled} onPress={() => patch({ measuredNetWeightGrams: null })}>
          <Text style={styles.link} translate>Вернуть автоматический расчёт</Text></FastPressable> : null}
      </View> : null}
      {dialog === 'settings' ? <View style={styles.stackSm}>
        <Text style={styles.cellLabel} translate>Склад списания</Text>
        <AnchoredSelectScope><Select title={'Склад: ' + row.name} value={warehouseChoice} disabled={disabled}
          options={[{ value: 'auto', label: 'По цеху' }, { value: 'common', label: 'Общий склад' },
            ...(row.warehouseId && !explicitWarehouse ? [{ value: row.warehouseId, label: savedWarehouseName, translate: false }] : []),
            ...locations.map(({ id, name }) => ({ value: id, label: name, translate: false }))]}
          onChange={(value) => patch({ warehouseId: value === 'auto' || value === 'common' ? null : value, fromCommonWarehouse: value === 'common' })} /></AnchoredSelectScope>
        {warehouseChoice === 'auto' && calculated?.warehouseName ? <Text style={styles.muted}>Списание по цеху: {calculated.warehouseName}</Text> : null}
        {showCosts && calculated?.avgCost != null ? <Text style={styles.muted}>Себестоимость за {unit}: {money(calculated.avgCost)}</Text> : null}
        {variants.length > 0 ? <View style={styles.stackSm}>
          <Text style={styles.strong} translate>Нормы брутто по вариантам</Text>
          <Text style={styles.muted}>{inputPortions > 1 ? 'Введите брутто для всей партии. ' : ''}Пустое поле использует базовую норму брутто.</Text>
          {variants.map(({ id, name }) => <View key={id} style={styles.inline}>
            <Text style={[styles.text, styles.flex]}>{name || 'Новый вариант'}</Text>
            <QuantityInput label={'Расход ' + row.name + ': ' + (name || 'Новый вариант')} value={row.variantAmounts?.[id] ?? null} disabled={disabled}
              style={styles.variantAmount} onChange={(value) => {
                const variantAmounts = { ...row.variantAmounts };
                if (value == null) delete variantAmounts[id];
                else variantAmounts[id] = value;
                patch({ variantAmounts });
              }} />
            <Text style={styles.unitText}>{unit}</Text>
          </View>)}
        </View> : null}
      </View> : null}
    </MenuDialog> : null}
  </View>;
}

export function RecipeStockBasis({ stockItem }: { stockItem: NonNullable<RecipePreview['stockItem']> }) {
  return <Text style={styles.secondary}>При продаже списывается <Text style={styles.strong}>{stockItem.name}</Text>
    {' · '}{recipeQuantity(stockItem.amount, unitLabel(stockItem.unit))}{stockItem.warehouseName ? ' · ' + stockItem.warehouseName : ''}</Text>;
}

export function RecipeCostSummary({ preview, showCosts, showPriceMetrics = true, showMissing = true, showError = true }: {
  preview: RecipePreviewState; showCosts: boolean; showPriceMetrics?: boolean; showMissing?: boolean; showError?: boolean;
}) {
  const match = preview.data;
  const stockItem = match?.stockItem;
  const missing = stockItem ? match?.productionMissingCosts ?? match?.missingCosts : match?.missingCosts;
  const partial = match?.partialFoodCost ?? null;
  const metrics = match && showPriceMetrics ? [
    { key: 'food', label: 'Фудкост', value: match.foodCostPercent, format: taxRateLabel },
    { key: 'markup', label: 'Наценка', value: match.markupPercent, format: taxRateLabel },
    { key: 'margin', label: 'Маржа', value: match.marginAmount, format: money },
  ].filter(({ value }) => value != null && Number.isFinite(value)) : [];
  if (!showCosts && !stockItem) return null;
  return <View style={styles.stackSm}>
    {showCosts ? <View style={styles.metrics}>
      <View><Text style={styles.metricLabel} translate>{stockItem ? 'Себестоимость по складу' : 'Себестоимость'}</Text>
        {match?.foodCost == null ? preview.pending ? <Text style={styles.metricValue} translate>Расчёт…</Text>
          : partial != null ? <PartialCostText style={styles.metricValue} missing={missing ?? []}>{money(partial)}</PartialCostText>
          : <Text style={styles.metricValue} translate>{match && !match.accountingConfigured ? 'Не настроена' : 'Не рассчитана'}</Text>
          : <Text style={styles.metricValue}>{money(match.foodCost)}</Text>}</View>
      {metrics.map(({ key, label, value, format }) => <View key={key}>
        <Text style={styles.metricLabel} translate>{label}</Text><Text style={styles.metricValue}>{format(value!)}</Text>
      </View>)}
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

export function BatchDialog(props: { preview?: RecipePreview; input: RecipePreviewInput | null; pending: boolean; showCosts: boolean; onClose: () => void }) {
  return <MenuDialog title="Расчёт партии" tall onClose={props.onClose} footer={<DialogButtons>
    <Button title="Закрыть" variant="secondary" size="md" onPress={props.onClose} style={styles.flex} />
  </DialogButtons>}><RecipeBatchPanel {...props} /></MenuDialog>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  full: { width: '100%' },
  half: { flexBasis: '46%', flexGrow: 1 },
  section: { gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.lg },
  headingRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: spacing.md },
  heading: { fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  stack: { gap: spacing.md },
  stackSm: { gap: spacing.sm },
  stackXs: { gap: 4 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowCard: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: spacing.md,
    backgroundColor: colors.white },
  rowWide: { flexWrap: 'nowrap', alignItems: 'flex-start' },
  cell: { gap: 4, minWidth: 0 },
  productWide: { flex: 3 },
  processingWide: { flex: 2 },
  amountWide: { flex: 2 },
  costWide: { flex: 1.4, alignItems: 'flex-end', paddingTop: 8 },
  costRow: { width: '100%', flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  rowHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  rowActions: { flexDirection: 'row', marginLeft: 'auto' },
  cellLabel: { fontSize: 12, color: colors.textMuted },
  iconBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  quantity: { height: 40, minWidth: 64, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 10, fontSize: 14,
    color: colors.textPrimary, backgroundColor: colors.white },
  readOnly: { backgroundColor: colors.background, color: colors.textSecondary },
  invalid: { borderColor: colors.danger },
  stagePercent: { width: 72, minWidth: 72 },
  unitSelect: { width: 84 },
  unitText: { fontSize: 12, color: colors.textMuted },
  netButton: { minHeight: 40, justifyContent: 'center' },
  variantAmount: { width: 96 },
  portions: { width: 120 },
  footer: { gap: spacing.sm, paddingTop: spacing.sm },
  footerLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  emptyBox: { gap: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.background, padding: spacing.lg },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 8 },
  metricLabel: { fontSize: 13, color: colors.textMuted },
  metricValue: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  batchHead: { flexDirection: 'row', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  batchRow: { flexDirection: 'row', gap: spacing.sm, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  batchAmount: { width: 140 },
  text: { fontSize: 14, color: colors.textPrimary },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  muted: { fontSize: 12, color: colors.textMuted },
  mutedSm: { fontSize: 14, color: colors.textMuted },
  right: { textAlign: 'right' },
  link: { fontSize: 14, color: colors.primary },
  danger: { fontSize: 14, color: colors.danger },
  error: { fontSize: 14, color: colors.danger },
  warning: { fontSize: 14, color: colors.warning },
  warningSm: { fontSize: 12, color: colors.warning },
  underline: { textDecorationLine: 'underline' },
});
