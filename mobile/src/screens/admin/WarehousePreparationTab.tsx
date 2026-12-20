import React, { useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { PwaIcon } from '@/components/PwaIcon';
import { Text } from '@/components/typography';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { Button, Card, Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import {
  qty, useIngredients, usePreparationRecipe, useWarehousePolicy,
  type Ingredient, type PreparationRecipe, type WarehouseLocation,
} from '@/services/api/warehouse';
import { useSavePreparationCard } from '@/services/api/warehouseProduction';
import { ALL_UNITS, unitLabel, unitTypeOf, unitsForType, type UnitCode } from '@/services/api/warehouseUnits';
import { colors, spacing } from '@/theme';
import { money } from '@/utils/format';
import { PreparationBatchSheet } from './PreparationBatchEditor';
import { ProductionBatchPage } from './WarehouseProductionTab';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { CatalogueIngredientEditor } from './CatalogueIngredientEditor';
import { useRecipePreview } from '@/services/api/menuWorkspace';
import { useNotifications } from '@/store/notifications';
import { PreparationCost, PreparationComposition } from './MenuCatalogueDetails';
import { QuantityInput, RecipeProcessingFields } from './MenuRecipeComposition';
import { MenuDialog, printTableReport, ToolTextButton } from './MenuWorkspaceUi';
import { WarehouseDirectoryField, WarehouseDirectorySection } from './WarehouseDirectoryTable';
import { displayedProcessingStages, lossFromAmounts, pieceGrossGrams, pieceNetWeight, piecesFromGrams, preparationYieldBase, processingQuantities,
  processingRetention, recipeProcessingLabel, recipeQuantity, stockWriteoffQuantity, validRecipeRows,
  type ProcessingBasis, type ProcessingMethod, type ProcessingStage } from './menuRecipeDraft';

type Editor = { kind: 'card'; id?: string } | { kind: 'produce'; item: Ingredient } | { kind: 'batch'; id: string };

export function WarehousePreparationTab({ warehouseId, locations }: { warehouseId?: string; locations: WarehouseLocation[] }) {
  const query = useIngredients('', warehouseId);
  const policy = useWarehousePolicy();
  const { canAction } = usePermissions();
  const canEdit = canAction('warehouseRecipes');
  const showCosts = canAction('warehouseCosts');
  const canProduce = canAction('warehouseProduce') && !!(policy.data?.warehouseProductionEnabled || policy.data?.productionInUse);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [search, setSearch] = useState('');
  const [ascending, setAscending] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const close = () => setEditor(null);
  const rows = (query.data ?? []).filter((item) => item.isPrepared && item.isActive &&
    item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru') * (ascending ? 1 : -1));

  return <View style={styles.stack}>
    {canEdit ? <View style={styles.actions}><Button title="Добавить" size="md" onPress={() => setEditor({ kind: 'card' })} /></View> : null}
    <Card style={styles.stack}>
      <Field value={search} onChangeText={setSearch} placeholder="Быстрый поиск" accessibilityLabel="Поиск полуфабриката" />
      <FastPressable accessibilityRole="button" accessibilityLabel="Сортировать по названию" onPress={() => setAscending(!ascending)}>
        <Text style={styles.muted}>{ascending ? 'Название ↑' : 'Название ↓'}</Text>
      </FastPressable>
      {query.isPending ? <ActivityIndicator color={colors.primary} /> : null}
      {query.isError ? <QueryError error={query.error} retry={() => void query.refetch()} /> : null}
      {query.isSuccess && rows.length === 0 ? <Text style={styles.muted} translate>{search.trim() ? 'Ничего не найдено' : 'Здесь будут ваши полуфабрикаты'}</Text> : null}
      {rows.map((item) => <View key={item.id} style={[styles.stack, styles.separator]}>
        <View style={styles.row}>
          <FastPressable style={styles.grow} accessibilityRole="button" onPress={() => setEditor({ kind: 'card', id: item.id })}>
            <Text style={styles.link}>{item.name}</Text>
            {item.category ? <Text style={styles.muted}>{item.category}</Text> : null}
          </FastPressable>
          <Text style={styles.muted}>{item.recipeOutputQuantity != null && item.recipeOutputUnit
            ? qty(item.recipeOutputQuantity, unitLabel(item.recipeOutputUnit)) : 'Не задан'}</Text>
          {showCosts ? <Text>{item.recipeTotalCost == null ? '—' : money(item.recipeTotalCost)}</Text> : null}
        </View>
        <View style={styles.actions}>
          <Button title="Состав" variant="secondary" size="md" onPress={() => setExpanded(expanded === item.id ? null : item.id)} />
          <Button title={canEdit ? 'Изменить' : 'Открыть'} variant="secondary" size="md" onPress={() => setEditor({ kind: 'card', id: item.id })} />
          {canProduce && item.preparationMode !== 'virtual'
            ? <Button title="Приготовить" size="md" onPress={() => setEditor({ kind: 'produce', item })} /> : null}
        </View>
        {expanded === item.id ? <PreparationComposition id={item.id} warehouseId={warehouseId} /> : null}
      </View>)}
    </Card>
    {editor?.kind === 'card' ? <PreparationCardEditor id={editor.id} warehouseId={warehouseId} onClose={close} /> : null}
    {editor?.kind === 'produce' ? <PreparationBatchSheet item={editor.item} warehouseId={warehouseId} locations={locations}
      onClose={close} onBatch={(id) => setEditor({ kind: 'batch', id })} /> : null}
    {editor?.kind === 'batch' ? <ProductionBatchPage id={editor.id} locations={locations} onClose={close} /> : null}
  </View>;
}

export function PreparationCardEditor({ id, copy = false, warehouseId, onClose }: {
  id?: string; copy?: boolean; warehouseId?: string; onClose: () => void;
}) {
  return id ? <ExistingCard id={id} copy={copy} warehouseId={warehouseId} onClose={onClose} />
    : <PreparationCardForm recipe={empty} warehouseId={warehouseId} onClose={onClose} />;
}

function ExistingCard({ id, copy, warehouseId, onClose }: { id: string; copy: boolean; warehouseId?: string; onClose: () => void }) {
  const query = usePreparationRecipe(id, warehouseId);
  if (query.data) return <PreparationCardForm key={id + String(copy)} recipe={query.data} copy={copy} warehouseId={warehouseId} onClose={onClose} />;
  return <WarehouseWorkspace title={copy ? 'Копирование полуфабриката' : 'Редактирование полуфабриката'} onClose={onClose} pending={query.isPending}>
    {query.isError ? <View style={styles.content}><QueryError error={query.error} retry={() => void query.refetch()} /></View> : null}
  </WarehouseWorkspace>;
}

const empty: PreparationRecipe = {
  id: '', name: '', displayUnit: 'kg', unitType: 'mass', kind: 'preparation', mode: 'virtual', outputQuantity: 0, outputUnit: 'g', items: [],
};
type RecipeLine = {
  key: string; ingredientId: string; unit: UnitCode | ''; gross: string; net: string; lossPercent: number;
  processingMethod?: ProcessingMethod | null; processingBasis?: ProcessingBasis | null;
  processingStages?: ProcessingStage[] | null; measuredNetWeightGrams?: number | null;
  linkVolumeGrams?: boolean; volumeNetEdited?: boolean;
};
const blank = (): RecipeLine => ({ key: randomUUID(), ingredientId: '', unit: '', gross: '', net: '', lossPercent: 0 });

function PreparationCardForm({ recipe, copy = false, warehouseId, onClose }: {
  recipe: PreparationRecipe; copy?: boolean; warehouseId?: string; onClose: () => void;
}) {
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const t = useT();
  const { canAction } = usePermissions();
  const editable = canAction('warehouseRecipes');
  const showCosts = canAction('warehouseCosts');
  const { data: policy } = useWarehousePolicy();
  const query = useIngredients('', warehouseId);
  const save = useSavePreparationCard();
  const notify = useNotifications((state) => state.push);
  const submitting = useRef(false);
  const [requestKey] = useState(randomUUID);
  const [expectedUpdatedAt] = useState(recipe.updatedAt);
  const [name, setName] = useState(recipe.name);
  const [kind, setKind] = useState<NonNullable<PreparationRecipe['kind']>>(recipe.kind ?? 'preparation');
  const [category, setCategory] = useState(recipe.category ?? '');
  const [instructions, setInstructions] = useState(recipe.instructions ?? '');
  const [mode, setMode] = useState<NonNullable<PreparationRecipe['mode']>>(recipe.mode ?? 'virtual');
  const [enteredOutput, setEnteredOutput] = useState<string | null>();
  const [outputUnit, setOutputUnit] = useState(recipe.outputUnit);
  const [quickIngredient, setQuickIngredient] = useState<{ key: string; name: string }>();
  const [focusRow, setFocusRow] = useState<string>();
  const [advanced, setAdvanced] = useState(false);
  const [error, setError] = useState('');
  const [lines, setLines] = useState((): RecipeLine[] => recipe.items.map((item) => ({
    key: item.ingredientId, ingredientId: item.ingredientId, unit: item.unit, gross: String(item.quantity),
    net: recipeWeight(item.netAmount ?? item.quantity * (1 - (item.lossPercent ?? 0) / 100)),
    processingMethod: item.processingMethod, processingBasis: item.processingBasis,
    processingStages: item.processingStages?.length ? item.processingStages : undefined, lossPercent: item.lossPercent ?? 0,
    measuredNetWeightGrams: item.measuredNetWeightGrams,
    linkVolumeGrams: unitTypeOf(item.unit) === 'volume'
      && item.measuredNetWeightGrams === Number((item.quantity * unitFactor(item.unit)).toFixed(3)),
  })));
  const snapshot = JSON.stringify([name, kind, category, instructions, mode, enteredOutput, outputUnit, lines]);
  const [baseline] = useState(snapshot);
  const { markSaved, confirmClose } = useEditorDirty(editable && (snapshot !== baseline || save.isPending));
  const available = (query.data ?? []).filter((item) => item.id !== recipe.id);
  const ingredients = new Map(available.map((item) => [item.id, item]));
  const savedItems = new Map(recipe.items.map((item) => [item.ingredientId, item]));
  const production = !!(policy?.warehouseProductionEnabled || policy?.productionInUse || recipe.mode === 'stocked');
  const originalNet = preparationYieldBase(recipe.unitType, recipe.items
    .filter((item) => ingredients.get(item.ingredientId)?.kind !== 'consumable')
    .map((item) => ({
      unitType: unitTypeOf(item.unit), unitFactor: unitFactor(item.unit),
      netAmount: item.netAmount ?? item.quantity * (1 - (item.lossPercent ?? 0) / 100),
      measuredNetWeightGrams: item.netWeightGrams,
    })));
  const savedManualOutput = recipe.id && (originalNet === null || Math.abs(originalNet - recipe.outputQuantity * unitFactor(recipe.outputUnit)) > 0.0005)
    ? recipeWeight(recipe.outputQuantity * unitFactor(recipe.outputUnit) / unitFactor(outputUnit)) : null;
  const yieldLines = lines.filter((row) => ingredients.get(row.ingredientId)?.kind !== 'consumable');
  const netBase = preparationYieldBase(unitTypeOf(outputUnit), yieldLines.map((row) => ({
    unitType: row.unit ? unitTypeOf(row.unit) : null, unitFactor: row.unit ? unitFactor(row.unit) : 1,
    netAmount: row.net === '' ? null : amount(row.net), pieceWeightGrams: ingredients.get(row.ingredientId)?.pieceWeightGrams,
    pieceVolumeMl: ingredients.get(row.ingredientId)?.pieceVolumeMl,
    measuredNetWeightGrams: row.measuredNetWeightGrams,
  })));
  const requiresMeasuredYield = netBase === null && yieldLines.every((row) => !!row.unit && row.net !== '');
  const fixedOutput = enteredOutput === undefined ? savedManualOutput : enteredOutput;
  const output = fixedOutput ?? (netBase != null && netBase > 0 ? recipeWeight(netBase / unitFactor(outputUnit)) : '');
  const valid = editable && !!name.trim() && positive(output) && lines.length > 0 &&
    lines.every((row) => row.ingredientId && row.unit && positive(row.gross) && row.net !== '' && validRecipeRows([{
      ingredientId: row.ingredientId, unit: row.unit, unitType: unitTypeOf(row.unit), name: '',
      amount: amount(row.gross), netAmount: amount(row.net), lossPercent: row.lossPercent,
      measuredNetWeightGrams: row.measuredNetWeightGrams, processingStages: row.processingStages, processingBasis: row.processingBasis,
    }]));
  const virtualRows = lines.flatMap((row) => {
    const item = ingredients.get(row.ingredientId);
    return item?.isPrepared && item.preparationMode === 'virtual' && row.unit && positive(row.gross)
      ? [{ ingredientId: item.id, unit: row.unit, amount: amount(row.gross), warehouseId }] : [];
  });
  const preview = useRecipePreview(showCosts && virtualRows.length ? { categoryId: '__main_screen__', items: virtualRows } : null);
  const virtualById = new Map(preview.data?.items.map((item) => [item.ingredientId, item]));
  const costs = lines.map((row) => {
    const item = ingredients.get(row.ingredientId);
    if (!row.unit || !positive(row.gross)) return { cost: null, known: 0 };
    const saved = savedItems.get(row.ingredientId);
    const prior = saved && saved.quantity * unitFactor(saved.unit) === amount(row.gross) * unitFactor(row.unit) ? saved : undefined;
    const virtual = item?.isPrepared && item.preparationMode === 'virtual';
    const calculated = virtualById.get(row.ingredientId);
    const cost = virtual ? (calculated ? calculated.lineCostForScaling ?? calculated.lineCost : prior?.lineCost ?? null)
      : item?.avgCostBase == null ? prior?.lineCost ?? null
        : item.avgCostBase * stockWriteoffQuantity(amount(row.gross), row.unit, item.roundPieceWriteoff) * unitFactor(row.unit);
    return { cost, known: cost ?? calculated?.knownLineCost ?? prior?.knownLineCost ?? 0 };
  });
  const knownTotal = costs.reduce((sum, row) => sum + row.known, 0);
  const total = costs.length > 0 && costs.every(({ cost }) => cost != null) ? knownTotal : null;
  const locked = !editable || save.isPending;

  function close() {
    if (submitting.current || save.isPending) return;
    confirmClose(onClose);
  }

  function patch(key: string, values: Partial<RecipeLine>) {
    setLines((previous) => previous.map((line) => line.key === key ? { ...line, ...values } : line));
  }

  async function submit(closeAfter = true): Promise<boolean> {
    if (submitting.current || save.isPending || !valid) return false;
    // A copy keeps the original name; it is saved only once the name is changed, so cards are not duplicated.
    if (copy && name.trim().toLocaleLowerCase('ru') === recipe.name.trim().toLocaleLowerCase('ru')) {
      setError(`Полуфабрикат с названием «${recipe.name}» уже существует. Чтобы полуфабрикаты не дублировались, измените название.`);
      return false;
    }
    submitting.current = true;
    setError('');
    try {
      await save.mutateAsync({
        id: copy ? undefined : recipe.id || undefined, expectedUpdatedAt: copy ? undefined : expectedUpdatedAt,
        requestKey, name: name.trim(), category: category.trim() || null, unit: recipe.displayUnit,
        ...((!recipe.id || copy) && { kind }), mode, instructions, outputQuantity: amount(output), outputUnit,
        items: lines.map((line) => {
          const unit = line.unit as UnitCode;
          const type = unitTypeOf(unit);
          const prior = savedItems.get(line.ingredientId);
          const implicitPieceNet = type === 'count' && (!prior || prior.netAmount == null || amount(line.gross) !== prior.quantity);
          const implicitVolume = type === 'volume' && prior?.netAmount == null && !line.volumeNetEdited;
          return { ingredientId: line.ingredientId, quantity: amount(line.gross), unit,
            processingStages: line.processingStages, processingBasis: line.processingBasis,
            netAmount: implicitPieceNet || implicitVolume || line.processingBasis === 'gross' ? undefined : amount(line.net),
            ...(type !== 'mass' && { measuredNetWeightGrams: line.measuredNetWeightGrams }),
            lossPercent: line.processingStages?.length ? undefined : line.lossPercent,
            processingMethod: line.processingStages?.length ? undefined : line.processingMethod ?? null };
        }),
      });
      notify({ message: kind === 'prepared_dish' ? 'Готовое блюдо сохранено' : 'Полуфабрикат сохранён', type: 'success', at: new Date().toISOString() });
      markSaved();
      if (closeAfter) onClose();
      return true;
    } catch (failure) {
      setError(apiError(failure));
      return false;
    } finally {
      submitting.current = false;
    }
  }

  async function print() {
    const costLabel = (cost: number | null | undefined) => cost == null ? t('Неизвестно') : money(cost);
    const caption = [t('Выход') + ' ' + recipeQuantity(recipe.outputQuantity, unitLabel(recipe.outputUnit)),
      ...(showCosts ? [t('Себестоимость') + ': ' + costLabel(recipe.totalCost)] : [])].join(' · ');
    const headings = ['Продукты', 'Обработка', 'Брутто', 'Нетто', ...(showCosts ? ['Себестоимость'] : [])].map(t);
    const rows = recipe.items.map((item) => {
      const unit = unitLabel(item.unit);
      const net = item.netWeightGrams == null
        ? recipeQuantity(item.netAmount ?? item.quantity * (1 - (item.lossPercent ?? 0) / 100), unit)
        : recipeQuantity(item.netWeightGrams, 'г');
      return [item.name, recipeProcessingLabel(item) || '—', recipeQuantity(item.quantity, unit), net,
        ...(showCosts ? [costLabel(item.lineCost)] : [])];
    });
    try { await printTableReport(recipe.name, caption, headings, rows, { title: t('Технология приготовления'), text: recipe.instructions ?? '' }); }
    catch (failure) { notify({ message: apiError(failure), type: 'error', at: new Date().toISOString() }); }
  }

  const readyDish = kind === 'prepared_dish';
  const title = copy ? 'Копирование полуфабриката' : !recipe.id ? 'Добавление полуфабриката'
    : editable ? (readyDish ? 'Редактирование готового блюда' : 'Редактирование полуфабриката')
      : (readyDish ? 'Готовое блюдо' : 'Полуфабрикат');
  const footer = editable ? <Button title={save.isPending ? 'Сохранение…' : 'Сохранить'} size="md"
    disabled={!valid} loading={save.isPending} onPress={() => void submit()} /> : null;
  const printAction = recipe.id && !copy ? <ToolTextButton icon="adminPrinter" label="Распечатать" hint="Печать сохранённой рецептуры"
    disabled={!recipe.items.length} onPress={() => void print()} /> : null;
  const selected = new Set(lines.map(({ ingredientId }) => ingredientId));

  return <WarehouseWorkspace title={title} onClose={close} footer={footer} headerActions={printAction}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <AnchoredSelectScope><View style={styles.formStack}>
        {!recipe.id && production ? <WarehouseDirectoryField label="Тип" wide={wide}>
          <Select title="Тип продукции" value={kind} onChange={(next) => {
            setKind(next);
            if (next === 'prepared_dish') setMode('stocked');
          }} options={[{ value: 'preparation', label: 'Полуфабрикат' }, { value: 'prepared_dish', label: 'Готовое блюдо' }]} disabled={locked} />
        </WarehouseDirectoryField> : null}
        <WarehouseDirectoryField label="Название" wide={wide}>
          <Field accessibilityLabel="Название" value={name} onChangeText={setName} maxLength={120} editable={!locked} />
        </WarehouseDirectoryField>
        <WarehouseDirectoryField label="Процесс приготовления" wide={wide}>
          <Field accessibilityLabel="Процесс приготовления" value={instructions} onChangeText={setInstructions} maxLength={12000} editable={!locked} multiline />
        </WarehouseDirectoryField>
        <Card style={styles.formStack}>
          <Text style={styles.heading} translate>Состав</Text>
          {query.isPending ? <ActivityIndicator color={colors.primary} /> : null}
          {query.isError ? <QueryError error={query.error} retry={() => void query.refetch()} /> : null}
          {lines.map((line, index) => <PreparationLine key={line.key} line={line} index={index + 1}
            ingredient={ingredients.get(line.ingredientId)} previous={savedItems.get(line.ingredientId)}
            options={available.filter((entry) => entry.id === line.ingredientId || !selected.has(entry.id))}
            allNames={available.map(({ name }) => name)} focusGross={focusRow === line.key}
            locked={locked} loading={query.isPending} showCosts={showCosts} cost={costs[index]} calculating={preview.pending}
            onPatch={(values) => patch(line.key, values)} onSelect={(ingredientId) => {
              if (ingredientId === line.ingredientId) return;
              const next = ingredients.get(ingredientId);
              if (!next) return;
              setFocusRow(line.key);
              patch(line.key, { ingredientId, unit: next.baseUnit ?? next.displayUnit, net: line.gross,
                linkVolumeGrams: next.unitType === 'volume',
                measuredNetWeightGrams: next.unitType === 'volume' && line.gross ? amount(line.gross) : undefined,
                lossPercent: 0, processingMethod: null, processingStages: undefined, processingBasis: undefined, volumeNetEdited: false });
            }}
            onCreate={canAction('warehouseReceive') && !query.isError ? (name) => setQuickIngredient({ key: line.key, name }) : undefined}
            onRemove={() => setLines((current) => current.filter(({ key }) => key !== line.key))} />)}
          <View style={styles.actions}>
            {!locked ? <Button title="Добавить ингредиент" variant="secondary" size="md" disabled={query.isPending}
              onPress={() => setLines((current) => [...current, blank()])} /> : null}
            <View style={styles.output}>
              <Text style={styles.muted} translate>Выход:</Text>
              <Field accessibilityLabel="Выход полуфабриката"
                accessibilityHint={requiresMeasuredYield ? t('Укажите измеренный выход при разных единицах состава') : undefined}
                placeholder={requiresMeasuredYield ? 'Факт' : undefined} value={output} onChangeText={(value) => setEnteredOutput(value || null)}
                editable={!locked} keyboardType="decimal-pad" containerStyle={styles.grow} />
              <Select title="Единица выхода" value={outputUnit} options={unitsForType(recipe.unitType)} disabled={locked}
                style={styles.compactUnit} onChange={(next) => {
                  if (fixedOutput !== null) setEnteredOutput(convert(fixedOutput, unitFactor(outputUnit) / unitFactor(next)));
                  setOutputUnit(next);
                }} />
            </View>
            {showCosts ? preview.pending && total == null ? <Text translate>Расчёт…</Text>
              : <PreparationCost value={total} known={knownTotal} /> : null}
          </View>
          {preview.error ? <Text style={styles.error} accessibilityRole="alert">{apiError(preview.error)}{' '}
            <Text style={styles.link} onPress={() => void preview.retry()} translate>Повторить расчёт</Text></Text> : null}
        </Card>
        <View style={styles.formStack}>
          <WarehouseDirectorySection label="Дополнительно" expanded={advanced} onPress={() => setAdvanced(!advanced)} />
          {advanced ? <>
            <WarehouseDirectoryField label="Категория" wide={wide}>
              <Field accessibilityLabel="Категория" value={category} onChangeText={setCategory} maxLength={120} editable={!locked} />
            </WarehouseDirectoryField>
            {production && !readyDish ? <WarehouseDirectoryField label="Использование" wide={wide}>
              <Select title="Использование полуфабриката" value={mode} disabled={locked} onChange={setMode} options={[
                { value: 'virtual', label: 'Списывать состав при продаже' }, { value: 'stocked', label: 'Производить и хранить на складе' },
              ]} />
            </WarehouseDirectoryField> : null}
          </> : null}
        </View>
        {error ? <Text style={styles.error} accessibilityRole="alert" translate>{error}</Text> : null}
      </View></AnchoredSelectScope>
    </ScrollView>
    {quickIngredient ? <CatalogueIngredientEditor item={null} compact initialName={quickIngredient.name}
      onClose={() => setQuickIngredient(undefined)} onSaved={(ingredient) => {
        setFocusRow(quickIngredient.key);
        patch(quickIngredient.key, { ...blank(), key: quickIngredient.key, ingredientId: ingredient.id, unit: ingredient.baseUnit ?? ingredient.displayUnit,
          linkVolumeGrams: ingredient.unitType === 'volume', measuredNetWeightGrams: undefined, processingMethod: null,
          processingStages: undefined, processingBasis: undefined, volumeNetEdited: false });
      }} /> : null}
  </WarehouseWorkspace>;
}

function PreparationLine({ line, index, ingredient, previous, options, allNames, focusGross, locked, loading, showCosts, cost, calculating,
  onPatch, onSelect, onCreate, onRemove }: {
  line: RecipeLine; index: number; ingredient?: Ingredient; previous?: PreparationRecipe['items'][number];
  options: Ingredient[]; allNames: string[]; focusGross: boolean; locked: boolean; loading: boolean;
  showCosts: boolean; cost: { cost: number | null; known: number }; calculating: boolean;
  onPatch: (values: Partial<RecipeLine>) => void; onSelect: (id: string) => void; onCreate?: (name: string) => void; onRemove: () => void;
}) {
  const t = useT();
  const [processing, setProcessing] = useState(false);
  // Grams and millilitres are only a way to type a piece's gross: the line keeps, costs and writes off the pieces.
  const [grossMeasure, setGrossMeasure] = useState<'g' | 'ml'>();
  const unitType = line.unit ? unitTypeOf(line.unit) : undefined;
  const mass = unitType === 'mass';
  const pieces = unitType === 'count';
  const volume = unitType === 'volume';
  const unit = line.unit ? unitLabel(line.unit) : '';
  const itemName = ingredient?.name ?? previous?.name ?? t('Недоступный ингредиент');
  const stages = displayedProcessingStages(line);
  const basis = line.processingBasis ?? (previous?.netAmount != null ? 'manual' : 'gross');
  const retention = processingRetention(stages, line.lossPercent);
  const writeoff = line.unit ? stockWriteoffQuantity(amount(line.gross), line.unit, ingredient?.roundPieceWriteoff ?? previous?.roundPieceWriteoff) : 0;
  const choices = options.map(({ id, name, baseUnit, displayUnit }) => ({
    value: id, label: name + ', ' + unitLabel(baseUnit ?? displayUnit), translate: false,
  }));
  if (line.ingredientId && !ingredient) choices.unshift({ value: line.ingredientId, label: itemName, translate: false });
  const unitOptions = unitType ? unitsForType(unitType) : [];
  const rowLocked = locked || !line.ingredientId;
  const gramsPerPiece = pieces && ingredient?.pieceWeightGrams != null && ingredient.pieceWeightGrams > 0 ? ingredient.pieceWeightGrams : null;
  const mlPerPiece = pieces && ingredient?.pieceVolumeMl != null && ingredient.pieceVolumeMl > 0 ? ingredient.pieceVolumeMl : null;
  const perPiece = grossMeasure === 'g' ? gramsPerPiece : grossMeasure === 'ml' ? mlPerPiece : null;

  function changeProcessing(nextBasis: ProcessingBasis, nextStages?: ProcessingStage[]) {
    const nextRetention = nextStages === undefined ? retention : processingRetention(nextStages);
    const quantities = processingQuantities(amount(line.gross), amount(line.net), nextBasis, nextRetention);
    onPatch({ processingBasis: nextBasis, gross: nextBasis === 'net' && line.net !== '' ? recipeWeight(quantities.amount) : line.gross,
      net: nextBasis === 'gross' && line.gross !== '' ? recipeWeight(quantities.netAmount) : line.net,
      ...(nextStages !== undefined && { processingStages: nextStages, processingMethod: null, lossPercent: 0 }) });
  }

  function changeGross(value: number | null) {
    const gross = value == null ? '' : String(value);
    let net = gross;
    if (mass && basis === 'manual') net = line.net;
    else if (mass && value != null) net = recipeWeight(processingQuantities(value, 0, 'gross', retention).netAmount);
    if (pieces && value != null && previous?.netAmount != null && previous.quantity > 0)
      net = recipeWeight(value * previous.netAmount / previous.quantity);
    if (volume && line.net !== line.gross && line.net !== '') net = line.net;
    onPatch({ gross, net, ...(mass && { processingBasis: basis }),
      ...(volume && line.linkVolumeGrams && { measuredNetWeightGrams: value == null || !line.unit ? null
        : Number((value * unitFactor(line.unit)).toFixed(3)) }) });
  }

  function changeNet(value: number | null) {
    if (volume) {
      const net = value ?? Number(line.gross);
      onPatch({ net: String(net), volumeNetEdited: true, lossPercent: lossFromAmounts(amount(line.gross), net) });
      return;
    }
    const net = value == null ? '' : String(value);
    const gross = mass && basis === 'net'
      ? (value == null ? '' : recipeWeight(processingQuantities(amount(line.gross), value, basis, retention).amount)) : line.gross;
    onPatch({ net, gross, ...(mass ? { processingBasis: basis } : { lossPercent: lossFromAmounts(amount(gross), value ?? 0) }) });
  }

  const weight = line.measuredNetWeightGrams ?? (pieces ? pieceNetWeight(line.net ? amount(line.net) : null, ingredient?.pieceWeightGrams) : null);
  return <View style={[styles.stack, styles.separator]}>
    <View style={styles.row}>
      <Text style={[styles.grow, styles.muted]} translate>Продукт</Text>
      {!locked ? <FastPressable accessibilityRole="button" accessibilityLabel={t('Удалить ингредиент') + ' ' + index}
        hitSlop={6} onPress={onRemove}><PwaIcon name="close" size={18} color={colors.textMuted} /></FastPressable> : null}
    </View>
    <Select title={t('Ингредиент') + ' ' + index} value={line.ingredientId} placeholder="Найдите продукт…" searchable
      options={choices} disabled={locked || loading} onChange={onSelect}
      createOption={onCreate ? { onCreate, label: (name) => !name ? t('+ Создать ингредиент')
        : allNames.some((item) => item.toLocaleLowerCase() === name.toLocaleLowerCase()) ? undefined : t('Создать ингредиент') + ' «' + name + '»' } : undefined} />
    {mass ? <FastPressable accessibilityRole="button" accessibilityLabel={t('Метод приготовления') + ' ' + index}
      disabled={rowLocked} onPress={() => setProcessing(true)} style={styles.method}>
      <Text style={styles.muted} translate>Метод приготовления</Text>
      <Text style={styles.link}>{recipeProcessingLabel(line) || '—'}</Text>
    </FastPressable> : null}
    <View style={styles.quantityFields}>
      <View style={styles.grow}>
        <Text style={styles.muted} translate>Брутто</Text>
        <View style={styles.row}>
          {perPiece != null ? <QuantityInput key={line.ingredientId + grossMeasure} precision={3}
            label={t('Брутто') + ' ' + index + ', ' + (grossMeasure === 'ml' ? 'мл' : 'г')}
            value={line.gross ? pieceGrossGrams(amount(line.gross), perPiece) || null : null} disabled={rowLocked}
            onChange={(value) => changeGross(piecesFromGrams(value, perPiece))} />
            : <QuantityInput key={line.ingredientId} label={t('Брутто') + ' ' + index} value={line.gross ? amount(line.gross) : null}
              autoFocus={focusGross} disabled={rowLocked} readOnly={mass && basis === 'net'} onChange={changeGross} />}
          {gramsPerPiece != null || mlPerPiece != null ? <Select title={t('Единица') + ' ' + index} style={styles.compactUnit} disabled={rowLocked}
            value={perPiece != null && grossMeasure ? grossMeasure : 'pcs'}
            options={[{ value: 'pcs', label: unit }, ...(gramsPerPiece != null ? [{ value: 'g', label: 'г' }] : []),
              ...(mlPerPiece != null ? [{ value: 'ml', label: 'мл' }] : [])]}
            onChange={(value) => setGrossMeasure(value === 'g' || value === 'ml' ? value : undefined)} />
          : line.unit && unitOptions.length > 1 ? <Select title={t('Единица') + ' ' + index}
            value={line.unit} options={unitOptions} style={styles.compactUnit} disabled={rowLocked} onChange={(next) => {
              const ratio = line.unit ? unitFactor(line.unit) / unitFactor(next) : 1;
              onPatch({ unit: next, gross: convert(line.gross, ratio), net: convert(line.net, ratio) });
            }} /> : <Text style={styles.muted}>{unit}</Text>}
        </View>
        {perPiece != null && amount(line.gross) > 0 ? <Text style={styles.muted}>{'= ' + recipeQuantity(amount(line.gross), unit)}</Text> : null}
        {line.unit && Number.isFinite(writeoff) && writeoff !== amount(line.gross)
          ? <Text style={styles.muted}>{t('Спишется') + ' ' + recipeQuantity(writeoff, unit)}</Text> : null}
      </View>
      <View style={styles.stackGrow}>
        <Text style={styles.muted} translate>Нетто</Text>
        {pieces || volume ? <View style={styles.row}>
          <QuantityInput label={t('Нетто') + ' ' + index + ', г'} precision={3} value={weight}
            placeholder="—" disabled={rowLocked} onChange={(measuredNetWeightGrams) => onPatch({ measuredNetWeightGrams, linkVolumeGrams: false })} />
          <Text style={styles.muted}>г</Text>
        </View> : null}
        {!pieces ? <View style={styles.row}>
          {mass ? <FastPressable accessibilityRole="button" accessibilityLabel={t('Указать нетто вручную') + ' ' + index}
            accessibilityHint={t('Связать брутто и нетто или указать их вручную')} accessibilityState={{ selected: basis === 'manual' }} disabled={rowLocked} onPress={() => changeProcessing(basis === 'manual' ? 'gross' : 'manual')}>
            <Text style={styles.link}>📎</Text>
          </FastPressable> : null}
          <QuantityInput label={t('Нетто') + ' ' + index + ', ' + unit} value={line.net ? amount(line.net) : null}
            readOnly={mass && basis === 'gross'} disabled={rowLocked}
            invalid={(mass && basis === 'net' && retention <= 0) || (volume && amount(line.net) > amount(line.gross))} onChange={changeNet} />
          <Text style={styles.muted}>{unit}</Text>
        </View> : null}
      </View>
    </View>
    {showCosts ? <View style={styles.row}>
      <Text style={[styles.grow, styles.muted]} translate>Себестоимость</Text>
      {calculating && ingredient?.preparationMode === 'virtual' && cost.cost == null ? <Text translate>Расчёт…</Text>
        : <PreparationCost value={cost.cost} known={cost.known} />}
    </View> : null}
    {mass && processing ? <MenuDialog title={t('Обработка') + ' · ' + itemName} onClose={() => setProcessing(false)}
      footer={<Button title="Готово" size="md" onPress={() => setProcessing(false)} />}>
      <RecipeProcessingFields label={t('Обработка') + ' ' + index} basis={basis} stages={stages}
        gross={Number(line.gross)} unit={unit} defaults={ingredient?.processingLosses} disabled={rowLocked}
        onBasis={changeProcessing} onStages={(next) => changeProcessing(basis, next)} />
    </MenuDialog> : null}
  </View>;
}

function QueryError({ error, retry }: { error: unknown; retry: () => void }) {
  return <View style={styles.stack}>
    <Text style={styles.error} accessibilityRole="alert">{apiError(error)}</Text>
    <Button title="Повторить" variant="secondary" size="md" onPress={retry} />
  </View>;
}

const unitFactor = (unit: UnitCode) => ALL_UNITS.find(({ code }) => code === unit)?.factor ?? 1;
const amount = (value: string) => value.trim() ? Number(value.trim().replace(',', '.')) : NaN;
const positive = (value: string) => Number.isFinite(amount(value)) && amount(value) >= 0.000001;
const recipeWeight = (weight: number) => String(Number(weight.toFixed(Math.abs(weight) >= 1 ? 3 : 6)));
const convert = (value: string, ratio: number) => Number.isFinite(amount(value)) ? recipeWeight(amount(value) * ratio) : value;

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  formStack: { gap: spacing.md },
  content: { gap: spacing.md, padding: spacing.lg, paddingBottom: spacing.xxl },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  stackGrow: { flex: 1, minWidth: 0, gap: spacing.xs },
  separator: { paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  heading: { fontWeight: '600' },
  muted: { color: colors.textMuted, fontSize: 12 },
  link: { color: colors.primary },
  error: { color: colors.danger },
  method: { gap: spacing.xs },
  quantityFields: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  compactUnit: { height: 38, width: 65, paddingHorizontal: spacing.sm },
  output: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 166, flexGrow: 1, maxWidth: 240 },
});
