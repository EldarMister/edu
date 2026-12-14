import { IconPrinter } from '@/features/admin/components/icons';
import { ToolButton } from '@/features/admin/components/ToolButton';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { EditorPage, useEditorDirty } from './EditorPage';
import { useEditorRoute } from './workspace-route';
import { useWarehousePolicy } from './settings-api';
import { useSavePreparationCard, type PreparationCard } from './preparation-card-api';
import { Select } from '@/components/Select';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { costLabel } from './cost-format';
import { usePermissions } from '@/hooks/usePermissions';
import { useNotifications } from '@/store/notifications';
import {
  qty,
  useIngredients,
  usePreparationMutations,
  usePreparationRecipe,
  useProductionBatches,
  useProductionBatch,
  type PreparationRecipe,
  type WarehouseLocation,
} from './api';
import { DocumentField, DocumentFooter, QueryState } from './WarehouseUi';
import { unitLabel, unitTypeOf, unitsForType, type UnitCode } from './units';
import { inventoryTimeDisplay, inventoryTimeIso } from './inventory-time';
import { recipeQuantity, recipeWeight, stockWriteoffQuantity, validRecipeRows } from './recipe-draft-values';
import { followLinkedVolume, preparationDraftRows, preparationPayloadItems, preparationPreview, preparationYield,
  unitBaseFactor } from './preparation-composition';
import { useRecipePreview } from './recipe-preview-api';
import { RecipeDraftFields, type CompositionPreview, type CompositionTexts } from './RecipeDraftFields';
import { QuantityInput } from './RecipeQuantityInput';
import { WorkspaceHeaderActions } from '../WorkspaceHeader';
import { PreparationPrintButton } from './PreparationPrintButton';
import './preparation-poster.css';

type PreparationAction = {
  kind: 'recipe' | 'produce';
  id: string;
  name: string;
};

export function PreparationModal({
  action,
  warehouse,
  onClose,
  onBatch,
  onProduced,
}: {
  action: PreparationAction;
  onEditItem?: () => void;
  warehouse: WarehouseLocation;
  onClose: () => void;
  onBatch?: (id: string) => void;
  onProduced?: (id: string) => void;
}) {
  if (action.kind === 'recipe')
    return <PreparationCardPage id={action.id} warehouseId={warehouse.id} onClose={onClose} />;
  return (
    <ProductionPage
      id={action.id}
      name={action.name}
      warehouse={warehouse}
      onClose={onClose}
      onBatch={onBatch}
      onProduced={onProduced}
    />
  );
}

export function PreparationCardPage({
  id,
  copy = false,
  warehouseId,
  onClose,
}: {
  id?: string;
  copy?: boolean;
  warehouseId?: string;
  onClose: () => void;
}) {
  if (id) return <ExistingPreparation id={id} copy={copy} warehouseId={warehouseId} onClose={onClose} />;
  const empty: PreparationCard = {
    id: '',
    name: '',
    displayUnit: 'kg',
    unitType: 'mass',
    kind: 'preparation',
    mode: 'virtual',
    outputQuantity: 0,
    outputUnit: 'g',
    items: [],
  };
  return (
    <EditorPage title="Добавление полуфабриката" className="poster-preparation-editor" onClose={onClose}>
      <RecipeForm recipe={empty} warehouseId={warehouseId} onClose={onClose} />
    </EditorPage>
  );
}

function ExistingPreparation({
  id,
  copy,
  warehouseId,
  onClose,
}: {
  id: string;
  copy: boolean;
  warehouseId?: string;
  onClose: () => void;
}) {
  const query = usePreparationRecipe(id, warehouseId);
  const editable = usePermissions().can('actions.warehouseRecipes');
  const readyDish = query.data?.kind === 'prepared_dish';
  const title = editable
    ? readyDish ? 'Редактирование готового блюда' : 'Редактирование полуфабриката'
    : readyDish ? 'Готовое блюдо' : 'Полуфабрикат';
  return (
    <EditorPage title={copy ? 'Копирование полуфабриката' : title} className="poster-preparation-editor" onClose={onClose}>
      {query.data && !copy && <WorkspaceHeaderActions>
        <PreparationPrintButton recipe={query.data} />
      </WorkspaceHeaderActions>}
      <QueryState pending={query.isPending} error={query.error}>
        {query.data && <RecipeForm key={id + String(copy)} recipe={query.data} copy={copy} warehouseId={warehouseId} onClose={onClose} />}
      </QueryState>
    </EditorPage>
  );
}

function ProductionPage({
  id,
  name,
  warehouse,
  onClose,
  onBatch,
  onProduced,
}: {
  id: string;
  name: string;
  warehouse: WarehouseLocation;
  onClose: () => void;
  onBatch?: (id: string) => void;
  onProduced?: (id: string) => void;
}) {
  const query = usePreparationRecipe(id, warehouse.id);
  return (
    <EditorPage title={`Производство · ${query.data?.name ?? name}`} onClose={onClose}>
      <QueryState pending={query.isPending} error={query.error}>
        {query.data && (
          <BatchForm recipe={query.data} warehouse={warehouse} onClose={onClose} onBatch={onBatch} onProduced={onProduced} />
        )}
      </QueryState>
    </EditorPage>
  );
}

const PREPARATION_TEXTS: CompositionTexts = {
  label: 'Состав полуфабриката',
  subtitle: 'Ингредиенты и полуфабрикаты, из которых готовится полуфабрикат',
  emptyTitle: 'Заполните состав полуфабриката для расчёта его себестоимости и выхода',
  emptyHint: 'Выберите ингредиенты и другие полуфабрикаты. Упаковку и расходные материалы тоже можно добавить в состав.',
};
const unitSelectClass = 'w-11 shrink-0 cursor-pointer border-0 bg-transparent p-0 text-[13px] text-text-secondary';

function RecipeForm({ recipe, copy = false, warehouseId, onClose }: { recipe: PreparationCard; copy?: boolean; warehouseId?: string; onClose: () => void }) {
  const formId = useId();
  const submitting = useRef(false);
  const ingredients = useIngredients('', warehouseId);
  const save = useSavePreparationCard();
  const { can } = usePermissions();
  const editable = can('actions.warehouseRecipes');
  const costs = can('actions.warehouseCosts');
  const policy = useWarehousePolicy();
  const production =
    policy.data?.warehouseProductionEnabled || policy.data?.productionInUse || recipe.mode === 'stocked';
  const [expectedUpdatedAt] = useState(recipe.updatedAt);
  const [name, setName] = useState(recipe.name);
  const [kind, setKind] = useState(recipe.kind ?? 'preparation');
  const [category, setCategory] = useState(recipe.category ?? '');
  const [mode, setMode] = useState(recipe.mode ?? 'virtual');
  const [instructions, setInstructions] = useState(recipe.instructions ?? '');
  const push = useNotifications((state) => state.push);
  const [enteredOutput, setEnteredOutput] = useState<string | null | undefined>();
  const [outputUnit, setOutputUnit] = useState(recipe.outputUnit);
  const [requestKey] = useState(() => crypto.randomUUID());
  const [savedRows] = useState(() => preparationDraftRows(recipe.items));
  const [rows, setRows] = useState(savedRows);
  const [error, setError] = useState('');
  const snapshot = JSON.stringify([name, kind, category, mode, instructions, enteredOutput, outputUnit, rows]);
  const [initialSnapshot] = useState(snapshot);
  const { markSaved } = useEditorDirty(editable && (snapshot !== initialSnapshot || save.isPending));
  const byId = new Map(ingredients.data?.map((item) => [item.id, item]));
  const savedItems = new Map(recipe.items.map((item) => [item.ingredientId, item]));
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
  const canSave = name.trim() && isPositive(outputQuantity) && validRows;
  const virtualRows = rows.flatMap((row) => {
    const item = byId.get(row.ingredientId);
    return item?.isActive && item.isPrepared && item.preparationMode === 'virtual' && row.amount > 0
      ? [{ ingredientId: item.id, unit: row.unit, amount: row.amount, warehouseId }] : [];
  });
  const virtualPreview = useRecipePreview(costs && virtualRows.length ? { categoryId: '__main_screen__', items: virtualRows } : null);
  const preview: CompositionPreview = {
    input: null,
    data: preparationPreview(rows, byId, new Map(virtualPreview.data?.items.map((item) => [item.ingredientId, item])), savedItems),
    pending: ingredients.isPending || virtualPreview.pending,
    error: virtualPreview.error,
    retry: virtualPreview.retry,
  };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending || submitting.current || !editable) return;
    if (!canSave) {
      const issues: string[] = [];
      if (!name.trim()) issues.push('Поле «Название» обязательно для заполнения.');
      if (!rows.length) issues.push('Добавьте в состав хотя бы один ингредиент.');
      else if (emptyGross.length) issues.push(`Укажите брутто: ${emptyGross.map((row) => row.name).join(', ')}.`);
      else if (!validRows) issues.push('Проверьте нетто и потери в составе.');
      else if (!isPositive(outputQuantity)) issues.push(requiresMeasuredYield
        ? 'Укажите выход полуфабриката: по составу в разных единицах он не считается.'
        : 'Убедитесь, что выход полуфабриката больше нуля.');
      setError(issues.join(' '));
      if (!name.trim()) (event.currentTarget.elements.namedItem('name') as HTMLInputElement).focus();
      return;
    }
    if (copy && name.trim().toLocaleLowerCase('ru') === recipe.name.trim().toLocaleLowerCase('ru')) {
      setError(`Полуфабрикат с названием «${recipe.name}» уже существует. Чтобы полуфабрикаты не дублировались, измените название.`);
      (event.currentTarget.elements.namedItem('name') as HTMLInputElement | null)?.focus();
      return;
    }
    submitting.current = true;
    setError('');
    try {
      await save.mutateAsync({
        id: copy ? undefined : recipe.id || undefined,
        expectedUpdatedAt: copy ? undefined : expectedUpdatedAt,
        name: name.trim(),
        category: category.trim() || null,
        unit: recipe.displayUnit,
        ...(!recipe.id || copy ? { kind } : {}),
        requestKey,
        outputQuantity: Number(outputQuantity),
        outputUnit,
        mode,
        instructions,
        items: preparationPayloadItems(rows),
      });
      push({ message: kind === 'prepared_dish' ? 'Готовое блюдо сохранено' : 'Полуфабрикат сохранён', type: 'success', at: new Date().toISOString() });
      markSaved();
      onClose();
    } catch (err) {
      setError(apiError(err));
    } finally {
      submitting.current = false;
    }
  }
  const outputDetails = <div className="preparation-output">
    <div className="flex items-center gap-2 md:justify-end">
      <span>Выход:</span>
      <div className="recipe-weight-input flex w-[7.5rem] items-center gap-1.5">
        <QuantityInput label="Выход полуфабриката" value={outputQuantity === '' ? null : Number(outputQuantity)}
          invalid={!!error && !isPositive(outputQuantity)} disabled={!editable || save.isPending}
          placeholder={requiresMeasuredYield ? 'Факт' : '0'}
          onChange={(value) => setEnteredOutput(value == null ? null : String(value))} />
        {unitsForType(recipe.unitType).length > 1 ? <select aria-label="Единица выхода" className={unitSelectClass}
          value={outputUnit} disabled={!editable || save.isPending}
          onChange={(e) => {
            const next = e.target.value as UnitCode;
            if (fixedOutput !== null)
              setEnteredOutput(recipeWeight((Number(fixedOutput) * unitBaseFactor(outputUnit)) / unitBaseFactor(next)));
            setOutputUnit(next);
          }}>
          {unitsForType(recipe.unitType).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select> : <span className="w-11 shrink-0 text-[13px] font-normal text-text-secondary">{unitLabel(outputUnit)}</span>}
      </div>
    </div>
    {requiresMeasuredYield && fixedOutput === null && <p className="mt-1 whitespace-normal text-xs font-normal text-text-muted md:text-right">
      Состав в разных единицах — укажите фактический выход</p>}
    {fixedOutput !== null && compositionOutput !== '' && Number(fixedOutput) !== Number(compositionOutput) &&
      <p className="mt-1 text-xs font-normal text-text-muted md:text-right">
        вручную{editable && <>{' · '}<button type="button" className="recipe-link !text-xs" title="Считать выход по сумме нетто"
          onClick={() => setEnteredOutput(null)}>по составу {recipeQuantity(Number(compositionOutput), unitLabel(outputUnit))}</button></>}
      </p>}
  </div>;
  return (
    <form id={formId} className="poster-form poster-form--preparation" onSubmit={submit} noValidate>
      <fieldset disabled={!editable || save.isPending} className="poster-preparation-fields">
        {!recipe.id && production && <DocumentField label="Тип">
          <Select ariaLabel="Тип продукции" value={kind} onChange={(value) => {
            setKind(value as typeof kind);
            if (value === 'prepared_dish') setMode('stocked');
          }} options={[{ value: 'preparation', label: 'Полуфабрикат' }, { value: 'prepared_dish', label: 'Готовое блюдо' }]} />
        </DocumentField>}
        <DocumentField label="Название">
          <input
            name="name"
            aria-label="Название"
            className="input w-full"
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </DocumentField>
        <DocumentField label="Процесс приготовления">
          <textarea
            aria-label="Процесс приготовления"
            className="input h-12 w-full resize-y"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
          />
        </DocumentField>
      </fieldset>
      <div className="poster-techcard preparation-composition-sheet">
        <RecipeDraftFields posterLayout wideOutput rows={rows} texts={PREPARATION_TEXTS}
          onChange={(next) => setRows((current) => followLinkedVolume(current, next))}
          preview={preview} showCosts={costs} showBatchPreview={false} disabled={!editable || save.isPending}
          allowCreate={can('actions.warehouseReceive')} warehouseId={warehouseId} excludeIngredientId={recipe.id || undefined}
          outputDetails={outputDetails} />
      </div>
      <fieldset disabled={!editable || save.isPending} className="poster-preparation-fields">
        <details className="poster-advanced mt-5">
          <summary>Дополнительно</summary>
          <div className="space-y-4 pt-5">
            <DocumentField label="Категория">
              <input
                aria-label="Категория"
                className="input w-full"
                value={category}
                maxLength={120}
                onChange={(e) => setCategory(e.target.value)}
              />
            </DocumentField>
            {production && kind !== 'prepared_dish' && (
              <DocumentField label="Использование">
                <Select
                  ariaLabel="Использование полуфабриката"
                  className="h-10 w-full"
                  value={mode}
                  onChange={(value) => setMode(value as typeof mode)}
                  options={[
                    { value: 'virtual', label: 'Списывать состав при продаже' },
                    { value: 'stocked', label: 'Производить и хранить на складе' },
                  ]}
                />
              </DocumentField>
            )}
          </div>
        </details>
      </fieldset>
      {error && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      )}
      {editable && (
        <DocumentFooter>
          <button
            type="submit"
            form={formId}
            className="btn-primary btn-md poster-preparation-save"
            disabled={save.isPending}
          >
            {save.isPending ? 'Сохранение…' : 'Сохранить'}
          </button>
        </DocumentFooter>
      )}
    </form>
  );
}

function BatchForm({
  recipe,
  warehouse,
  onClose,
  onBatch,
  onProduced,
}: {
  recipe: PreparationRecipe;
  warehouse: WarehouseLocation;
  onClose: () => void;
  onBatch?: (id: string) => void;
  onProduced?: (id: string) => void;
}) {
  const formId = useId();
  const { produce } = usePreparationMutations();
  const push = useNotifications((state) => state.push);
  const { can } = usePermissions();
  const [quantity, setQuantity] = useState(String(recipe.outputQuantity));
  const [planned, setPlanned] = useState('');
  const effectivePlanned = planned || quantity;
  const [unit, setUnit] = useState(recipe.outputUnit);
  const [actual, setActual] = useState<Record<string, string>>({});
  const [number, setNumber] = useState('');
  const [expires, setExpires] = useState('');
  const [comment, setComment] = useState('');
  const [requestKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState('');
  const { openEditor } = useEditorRoute();
  const { markSaved } = useEditorDirty(quantity !== String(recipe.outputQuantity) || unit !== recipe.outputUnit || !!planned ||
    !!number || !!expires || !!comment || Object.keys(actual).length > 0 || produce.isPending);
  const history = useProductionBatches(recipe.id);
  const factor =
    ((Number(effectivePlanned) || 0) * (unit === 'kg' || unit === 'l' ? 1000 : 1)) /
    (recipe.outputQuantity * (recipe.outputUnit === 'kg' || recipe.outputUnit === 'l' ? 1000 : 1));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (produce.isPending || !can('actions.warehouseProduce')) return;
    setError('');
    const expiresAt = inventoryTimeIso(expires);
    if (expires && !expiresAt) {
      setError('Укажите дату и время окончания срока годности.');
      return;
    }
    try {
      const batch = await produce.mutateAsync({
        id: recipe.id,
        warehouseId: warehouse.id,
        quantity: Number(quantity),
        plannedQuantity: Number(effectivePlanned),
        unit,
        requestKey,
        batchNumber: number.trim() || undefined,
        expiresAt,
        comment: comment.trim() || undefined,
        items: Object.keys(actual).length
          ? recipe.items.map((item) => ({
              ingredientId: item.ingredientId,
              quantity: Number(actual[item.ingredientId] ?? stockWriteoffQuantity(item.quantity * factor, item.unit, item.roundPieceWriteoff)),
              unit: item.unit,
            }))
          : undefined,
      });
      push({
        message: can('actions.warehouseCosts')
          ? `Партия готова · себестоимость ${costLabel(batch.totalCost)}`
          : 'Партия готова',
        at: new Date().toISOString(),
      });
      markSaved();
      if (onProduced) onProduced(batch.batchId);
      else onClose();
    } catch (err) {
      setError(apiError(err));
    }
  }
  if (!recipe.items.length)
    return (
      <p className="text-sm text-text-secondary">Сначала заполните рецептуру заготовки в её карточке.</p>
    );
  if (recipe.mode === 'virtual')
    return (
      <p className="text-sm text-text-secondary">
        Эта заготовка раскрывается по рецепту при продаже. Для отдельного производства выберите режим с
        остатком в карточке товара.
      </p>
    );
  return (
    <form id={formId} onSubmit={submit} className="space-y-4">
      <p className="text-sm text-text-secondary">
        Сырьё спишется со склада «{warehouse.name}», готовая партия поступит туда же.
      </p>
      <DocumentField label="Количество">
        <div className="flex gap-2">
          <input
            aria-label="Количество выпуска"
            className="input h-10 min-w-0 flex-1"
            type="number"
            min="0.000001"
            step="any"
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
          <Select
            ariaLabel="Единица выхода партии"
            className="h-10 w-28"
            value={unit}
            onChange={(v) => {
              const next = v as UnitCode,
                factor = unitBaseFactor(unit) / unitBaseFactor(next);
              setQuantity(quantity ? String(Number(quantity) * factor) : '');
              setPlanned(planned ? String(Number(planned) * factor) : '');
              setUnit(next);
            }}
            options={unitsForType(recipe.unitType)}
          />
        </div>
      </DocumentField>
      <label className="block text-sm">Комментарий
        <textarea className="input mt-1 min-h-16 w-full" maxLength={1000} value={comment}
          onChange={(event) => setComment(event.target.value)} />
      </label>
      <details className="rounded-xl border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium">Дополнительно</summary>
        <div className="mt-3 space-y-3">
          <label className="block text-sm">
            Плановый выход (если отличается от фактического)
            <input
              aria-label="Плановый выход"
              className="input mt-1 block w-full"
              type="number"
              min="0.000001"
              step="any"
              placeholder={quantity}
              value={planned}
              onChange={(e) => setPlanned(e.target.value)}
            />
          </label>
          <p className="text-sm text-text-secondary">
            Отклонение: {qty(Number(quantity || 0) - Number(effectivePlanned || 0), unitLabel(unit))}
          </p>
          <h3 className="font-medium">Фактический расход сырья</h3>
          {recipe.items.map((item) => {
            const norm = item.quantity * factor;
            const writeoff = stockWriteoffQuantity(norm, item.unit, item.roundPieceWriteoff);
            return <div key={item.ingredientId}>
              <Quantity
                label={`${item.name}, ${unitLabel(item.unit)} · по норме ${Number(norm.toFixed(3))}`}
                value={actual[item.ingredientId] ?? String(Number(writeoff.toFixed(3)))}
                onChange={(v) => setActual((current) => ({ ...current, [item.ingredientId]: v }))}
              />
              {actual[item.ingredientId] == null && item.unit === 'pcs' && item.roundPieceWriteoff && writeoff !== Number(norm.toPrecision(15)) &&
                <p className="mt-1 text-xs text-text-muted">Спишется {recipeQuantity(writeoff, unitLabel(item.unit))}</p>}
            </div>;
          })}
          <Field label="Номер партии">
            <input className="input w-full" value={number} onChange={(e) => setNumber(e.target.value)} />
          </Field>
          <Field label="Годен до">
            <input
              className="input w-full"
              type="datetime-local"
              value={expires}
              onChange={(e) => setExpires(e.target.value)}
            />
          </Field>
        </div>
      </details>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {!!history.data?.length && (
        <details className="rounded-xl border border-border p-3">
          <summary className="cursor-pointer text-sm">История производства</summary>
          {history.data.map((batch) => (
            <button
              type="button"
              key={batch.id}
              className="flex w-full justify-between gap-2 border-t border-border py-2 text-left text-sm"
              onClick={() =>
                onBatch ? onBatch(batch.id) : openEditor({ type: 'productionBatch', id: batch.id })
              }
            >
              <span>
                {batch.batchNumber ?? 'Партия'} · {inventoryTimeDisplay(batch.producedAt)}
              </span>
              <span>{qty(batch.actualQuantity, unitLabel(batch.unit))}</span>
            </button>
          ))}
        </details>
      )}
      <DocumentFooter total={`Выход: ${quantity} ${unitLabel(unit)}`}>
        <button
          type="submit"
          form={formId}
          className="btn-primary btn-md"
          disabled={
            !can('actions.warehouseProduce') ||
            produce.isPending ||
            !isPositive(quantity) ||
            !isPositive(effectivePlanned) ||
            Object.values(actual).some((v) => !isPositive(v))
          }
        >
          Провести производство
        </button>
        <button type="button" className="btn-ghost btn-md" onClick={onClose}>
          Отмена
        </button>
      </DocumentFooter>
    </form>
  );
}

export function ProductionBatchModal({ id, onClose }: { id: string; onClose: () => void }) {
  const query = useProductionBatch(id);
  const batch = query.data;
  const { can } = usePermissions();
  const { reverseBatch } = usePreparationMutations();
  const [error, setError] = useState('');
  async function reverse() {
    const reason = window.prompt('Причина отмены проведения производства');
    if (!reason?.trim()) return;
    try {
      await reverseBatch.mutateAsync({ id, reason: reason.trim() });
    } catch (err) {
      setError(apiError(err));
    }
  }
  return (
    <EditorPage
      open
      title={batch ? `Производство · ${batch.ingredientName}` : 'Производственная партия'}
      onClose={onClose}
      panelClassName="max-w-xl"
    >
      {query.isPending && (
        <div className="flex justify-center p-8">
          <Spinner />
        </div>
      )}
      {query.isError && (
        <p role="alert" className="text-danger">
          {apiError(query.error)}
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {batch && (
        <div className="space-y-3">
          <WorkspaceHeaderActions>
          <ToolButton icon={<IconPrinter aria-hidden="true" />} label="Печать" onClick={() => window.print()} />
          </WorkspaceHeaderActions>
          {batch.reversedAt && (
            <p className="rounded-lg bg-warning/10 p-3 text-sm">Проведение отменено: {batch.reverseReason}</p>
          )}
          {batch.reversalBlockedReason && <p role="status" className="rounded-lg bg-background p-3 text-sm text-text-secondary">{batch.reversalBlockedReason}</p>}
          {!batch.reversedAt && can('actions.warehouseApprove') && (
            <button
              type="button"
              className="btn-secondary btn-md"
              disabled={reverseBatch.isPending || !!batch.reversalBlockedReason}
              onClick={() => void reverse()}
            >
              Отменить проведение
            </button>
          )}
          <p className="text-sm text-text-secondary">
            {batch.batchNumber ? `Партия № ${batch.batchNumber} · ` : ''}{inventoryTimeDisplay(batch.producedAt)}
          </p>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <p>Склад: {batch.warehouseName ?? '—'}</p>
            <p>Сотрудник: {batch.actorName ?? '—'}</p>
            <p>План: {qty(batch.plannedQuantity, unitLabel(batch.unit))}</p>
            <p>Факт: {qty(batch.actualQuantity, unitLabel(batch.unit))}</p>
            <p>Отклонение: {qty(batch.yieldDifference, unitLabel(batch.unit))}</p>
            {can('actions.warehouseCosts') && <p>Себестоимость: {costLabel(batch.totalCost)}</p>}
          </div>
          {batch.comment && <p className="whitespace-pre-wrap break-words text-sm">Комментарий: {batch.comment}</p>}
          {batch.expiresAt && (
            <p className="text-sm">Годен до {inventoryTimeDisplay(batch.expiresAt)}</p>
          )}
          <h4 className="font-semibold">Фактически использовано</h4>
          {(batch.items?.actual ?? []).map((item) => (
            <div
              key={item.ingredientId}
              className="flex justify-between gap-2 border-t border-border py-2 text-sm"
            >
              <span>{item.name}</span>
              <span>
                {qty(item.quantity, unitLabel(item.unit))}
                {can('actions.warehouseCosts')
                  ? ` · ${costLabel(item.cost == null ? null : Number(item.cost))}`
                  : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </EditorPage>
  );
}

function isPositive(value: string) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 text-xs font-medium text-text-secondary">{label}</div>
      {children}
    </div>
  );
}

function Quantity({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-xs font-medium text-text-secondary">
      {label}
      <input
        className="input mt-1 h-10 w-full text-sm"
        type="number"
        min="0"
        step="any"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required
      />
    </label>
  );
}
