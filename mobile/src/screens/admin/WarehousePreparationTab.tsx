import React, { useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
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
import { unitLabel, unitTypeOf, unitsForType } from '@/services/api/warehouseUnits';
import { colors, spacing } from '@/theme';
import { money } from '@/utils/format';
import { PreparationBatchSheet } from './PreparationBatchEditor';
import { ProductionBatchPage } from './WarehouseProductionTab';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { useRecipePreview } from '@/services/api/menuWorkspace';
import { useNotifications } from '@/store/notifications';
import { PreparationComposition } from './MenuCatalogueDetails';
import { QuantityInput, RecipeDraftFields, type CompositionPreview, type CompositionTexts } from './MenuRecipeComposition';
import { printTableReport, ToolTextButton } from './MenuWorkspaceUi';
import { WarehouseDirectoryField, WarehouseDirectorySection } from './WarehouseDirectoryTable';
import { recipeProcessingLabel, recipeQuantity, recipeWeight, validRecipeRows } from './menuRecipeDraft';
import { followLinkedVolume, preparationDraftRows, preparationPayloadItems, preparationPreview, preparationYield,
  unitBaseFactor } from './preparationComposition';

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

const PREPARATION_TEXTS: CompositionTexts = {
  label: 'Состав полуфабриката',
  subtitle: 'Ингредиенты и полуфабрикаты, из которых готовится полуфабрикат',
  emptyTitle: 'Заполните состав полуфабриката для расчёта его себестоимости и выхода',
  emptyHint: 'Выберите ингредиенты и другие полуфабрикаты. Упаковку и расходные материалы тоже можно добавить в состав.',
};

// Port of PWA PreparationTab RecipeForm: the composition is edited with the tech card's rows (RecipeDraftFields).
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
  const [advanced, setAdvanced] = useState(false);
  const [error, setError] = useState('');
  const [savedRows] = useState(() => preparationDraftRows(recipe.items));
  const [rows, setRows] = useState(savedRows);
  const snapshot = JSON.stringify([name, kind, category, instructions, mode, enteredOutput, outputUnit, rows]);
  const [baseline] = useState(snapshot);
  const { markSaved, confirmClose } = useEditorDirty(editable && (snapshot !== baseline || save.isPending));
  const byId = new Map((query.data ?? []).map((item) => [item.id, item]));
  const savedItems = new Map(recipe.items.map((item) => [item.ingredientId, item]));
  const production = !!(policy?.warehouseProductionEnabled || policy?.productionInUse || recipe.mode === 'stocked');
  const outputType = unitTypeOf(outputUnit);
  // A saved measured yield can differ from the sum of its ingredients.
  const originalNet = preparationYield(recipe.unitType, savedRows, byId,
    new Map(recipe.items.map((item) => [item.ingredientId, item.netWeightGrams])));
  const savedManualOutput = recipe.id && (originalNet === null || Math.abs(originalNet - recipe.outputQuantity * unitBaseFactor(recipe.outputUnit)) > 0.0005)
    ? recipeWeight(recipe.outputQuantity * unitBaseFactor(recipe.outputUnit) / unitBaseFactor(outputUnit)) : null;
  const netBase = preparationYield(outputType, rows, byId);
  const compositionOutput = netBase != null && netBase > 0 ? recipeWeight(netBase / unitBaseFactor(outputUnit)) : '';
  const requiresMeasuredYield = netBase === null && rows.length > 0 && rows.every(({ amount }) => amount > 0);
  const fixedOutput = enteredOutput === undefined ? savedManualOutput : enteredOutput;
  const outputQuantity = fixedOutput ?? compositionOutput;
  const emptyGross = rows.filter(({ amount }) => !(amount > 0));
  const validRows = rows.length > 0 && !emptyGross.length && validRecipeRows(rows);
  const canSave = !!name.trim() && isPositive(outputQuantity) && validRows;
  const virtualRows = rows.flatMap((row) => {
    const item = byId.get(row.ingredientId);
    return item?.isActive && item.isPrepared && item.preparationMode === 'virtual' && row.amount > 0
      ? [{ ingredientId: item.id, unit: row.unit, amount: row.amount, warehouseId }] : [];
  });
  const virtualPreview = useRecipePreview(showCosts && virtualRows.length ? { categoryId: '__main_screen__', items: virtualRows } : null);
  const preview: CompositionPreview = {
    input: null,
    data: preparationPreview(rows, byId, new Map(virtualPreview.data?.items.map((item) => [item.ingredientId, item])), savedItems),
    pending: query.isPending || virtualPreview.pending,
    error: virtualPreview.error,
    retry: virtualPreview.retry,
  };
  const locked = !editable || save.isPending;

  function close() {
    if (submitting.current || save.isPending) return;
    confirmClose(onClose);
  }

  async function submit() {
    if (submitting.current || save.isPending || !editable) return;
    if (!canSave) {
      const issues: string[] = [];
      if (!name.trim()) issues.push(t('Поле «Название» обязательно для заполнения.'));
      if (!rows.length) issues.push(t('Добавьте в состав хотя бы один ингредиент.'));
      else if (emptyGross.length) issues.push(t('Укажите брутто:') + ' ' + emptyGross.map((row) => row.name).join(', ') + '.');
      else if (!validRows) issues.push(t('Проверьте нетто и потери в составе.'));
      else if (!isPositive(outputQuantity)) issues.push(t(requiresMeasuredYield
        ? 'Укажите выход полуфабриката: по составу в разных единицах он не считается.'
        : 'Убедитесь, что выход полуфабриката больше нуля.'));
      setError(issues.join(' '));
      return;
    }
    // A copy keeps the original name; it is saved only once the name is changed, so cards are not duplicated.
    if (copy && name.trim().toLocaleLowerCase('ru') === recipe.name.trim().toLocaleLowerCase('ru')) {
      setError(`Полуфабрикат с названием «${recipe.name}» уже существует. Чтобы полуфабрикаты не дублировались, измените название.`);
      return;
    }
    submitting.current = true;
    setError('');
    try {
      await save.mutateAsync({
        id: copy ? undefined : recipe.id || undefined, expectedUpdatedAt: copy ? undefined : expectedUpdatedAt,
        requestKey, name: name.trim(), category: category.trim() || null, unit: recipe.displayUnit,
        ...((!recipe.id || copy) && { kind }), mode, instructions, outputQuantity: Number(outputQuantity), outputUnit,
        items: preparationPayloadItems(rows),
      });
      notify({ message: kind === 'prepared_dish' ? 'Готовое блюдо сохранено' : 'Полуфабрикат сохранён', type: 'success', at: new Date().toISOString() });
      markSaved();
      onClose();
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      submitting.current = false;
    }
  }

  async function print() {
    const costLabel = (cost: number | null | undefined) => cost == null ? t('Неизвестно') : money(cost);
    const caption = [t('Выход') + ' ' + recipeQuantity(recipe.outputQuantity, unitLabel(recipe.outputUnit)),
      ...(showCosts ? [t('Себестоимость') + ': ' + costLabel(recipe.totalCost)] : [])].join(' · ');
    const headings = ['Продукты', 'Обработка', 'Брутто', 'Нетто', ...(showCosts ? ['Себестоимость'] : [])].map(t);
    const lines = recipe.items.map((item) => {
      const unit = unitLabel(item.unit);
      const net = item.netWeightGrams == null
        ? recipeQuantity(item.netAmount ?? item.quantity * (1 - (item.lossPercent ?? 0) / 100), unit)
        : recipeQuantity(item.netWeightGrams, 'г');
      return [item.name, recipeProcessingLabel(item) || '—', recipeQuantity(item.quantity, unit), net,
        ...(showCosts ? [costLabel(item.lineCost)] : [])];
    });
    try { await printTableReport(recipe.name, caption, headings, lines, { title: t('Технология приготовления'), text: recipe.instructions ?? '' }); }
    catch (failure) { notify({ message: apiError(failure), type: 'error', at: new Date().toISOString() }); }
  }

  const readyDish = kind === 'prepared_dish';
  const title = copy ? 'Копирование полуфабриката' : !recipe.id ? 'Добавление полуфабриката'
    : editable ? (readyDish ? 'Редактирование готового блюда' : 'Редактирование полуфабриката')
      : (readyDish ? 'Готовое блюдо' : 'Полуфабрикат');
  const footer = editable ? <Button title={save.isPending ? 'Сохранение…' : 'Сохранить'} size="md"
    loading={save.isPending} onPress={() => void submit()} /> : null;
  const printAction = recipe.id && !copy ? <ToolTextButton icon="adminPrinter" label="Распечатать" hint="Печать сохранённой рецептуры"
    disabled={!recipe.items.length} onPress={() => void print()} /> : null;
  const units = unitsForType(recipe.unitType);
  const outputDetails = <View style={styles.stackXs}>
    <View style={styles.row}>
      <Text style={styles.strong} translate>Выход:</Text>
      <QuantityInput label="Выход полуфабриката" value={outputQuantity === '' ? null : Number(outputQuantity)}
        invalid={!!error && !isPositive(outputQuantity)} disabled={locked} placeholder={requiresMeasuredYield ? 'Факт' : '0'}
        style={styles.outputInput} onChange={(value) => setEnteredOutput(value == null ? null : String(value))} />
      {units.length > 1 ? <Select title="Единица выхода" value={outputUnit} options={units} disabled={locked}
        style={styles.compactUnit} onChange={(next) => {
          if (fixedOutput !== null) setEnteredOutput(recipeWeight((Number(fixedOutput) * unitBaseFactor(outputUnit)) / unitBaseFactor(next)));
          setOutputUnit(next);
        }} /> : <Text style={styles.muted}>{unitLabel(outputUnit)}</Text>}
    </View>
    {requiresMeasuredYield && fixedOutput === null ? <Text style={styles.muted} translate>Состав в разных единицах — укажите фактический выход</Text> : null}
    {fixedOutput !== null && compositionOutput !== '' && Number(fixedOutput) !== Number(compositionOutput)
      ? <Text style={styles.muted}><Text style={styles.muted} translate>вручную</Text>{editable ? <>{' · '}
        <Text style={styles.linkSm} accessibilityRole="button" accessibilityHint={t('Считать выход по сумме нетто')} onPress={() => setEnteredOutput(null)}>
          {t('по составу') + ' ' + recipeQuantity(Number(compositionOutput), unitLabel(outputUnit))}</Text></> : null}</Text> : null}
  </View>;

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
        <RecipeDraftFields rows={rows} texts={PREPARATION_TEXTS} heading="Состав"
          onChange={(next) => setRows((current) => followLinkedVolume(current, next))}
          preview={preview} showCosts={showCosts} disabled={locked}
          allowCreate={canAction('warehouseReceive')} warehouseId={warehouseId} excludeIngredientId={recipe.id || undefined}
          outputDetails={outputDetails} />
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
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      </View></AnchoredSelectScope>
    </ScrollView>
  </WarehouseWorkspace>;
}

function QueryError({ error, retry }: { error: unknown; retry: () => void }) {
  return <View style={styles.stack}>
    <Text style={styles.error} accessibilityRole="alert">{apiError(error)}</Text>
    <Button title="Повторить" variant="secondary" size="md" onPress={retry} />
  </View>;
}

const isPositive = (value: string) => value.trim() !== '' && Number(value.replace(',', '.')) > 0;

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  stackXs: { gap: spacing.xs },
  formStack: { gap: spacing.md },
  content: { gap: spacing.md, padding: spacing.lg, paddingBottom: spacing.xxl },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  separator: { paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  muted: { color: colors.textMuted, fontSize: 12 },
  link: { color: colors.primary },
  linkSm: { color: colors.primary, fontSize: 12 },
  error: { color: colors.danger },
  compactUnit: { height: 38, width: 65, paddingHorizontal: spacing.sm },
  outputInput: { width: 110 },
});
