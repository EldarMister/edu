import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, apiError } from '@/lib/api';
import { PROCESSING_METHODS, type ProcessingBasis, type ProcessingMethod, type ProcessingStage } from './api';
import { recipeQuantity } from './recipe-draft-values';
import { normalizeUnitLabel, type UnitCode } from './units';

interface HistoricalIngredient {
  ingredientId: string;
  name: string | null;
  unit: UnitCode | null;
  amount: number | null;
}

interface HistoricalItem extends HistoricalIngredient {
  variantId?: string;
  variantName?: string | null;
  netAmount: number | null;
  measuredNetWeightGrams: number | null;
  lossPercent: number | null;
  processingMethod: ProcessingMethod | null;
  processingBasis: ProcessingBasis | null;
  processingStages: ProcessingStage[];
  variantAmounts: { variantId: string; name: string | null; amount: number }[];
}

interface HistoricalRecipeMetadata {
  instructions: string | null;
  output: { amount: number; unit: string | null } | null;
}

interface RecipeRevision extends HistoricalRecipeMetadata {
  id: string;
  version: number;
  savedAt: string | null;
  savedBy: string | null;
  replacedAt: string;
  replacedBy: string | null;
  items: HistoricalItem[];
  stockItem: HistoricalIngredient | null;
  variants: { id: string; name: string | null; stockItem: HistoricalIngredient | null; ownRecipe?: HistoricalRecipeMetadata }[];
  components: { id: string; dishId: string; name: string | null; variantId: string | null; variantName: string | null; quantity: number | null }[] | null;
  modifierGroups: { id: string; name: string; options: { id: string; name: string; ingredient: HistoricalIngredient | null }[] }[];
}

const basisLabels = { gross: 'От брутто', net: 'От нетто', manual: 'Вручную' };
const methodLabels = new Map(PROCESSING_METHODS.map(({ value, label }) => [value, label]));
const itemName = ({ name, ingredientId }: HistoricalIngredient) => name ?? 'Ингредиент · ID ' + ingredientId;

function amountLabel(amount: number | null, unit: string | null) {
  return amount == null ? '—' : recipeQuantity(amount, unit ? normalizeUnitLabel(unit) : 'баз. ед.');
}

/** Poster-style date of a recalculation: «28 ноября, 23:24», with the year when it is not this year. */
function recalculatedAt(value: string) {
  const date = new Date(value);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', ...(!sameYear && { year: 'numeric' }) })
    + ', ' + date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export type HistoryRow = { key: string; name: string; gross: string; net: string };

/** Ingredient, gross and net: the composition of one version, as in Poster's history rows. */
export function HistoryCompositionTable({ rows }: { rows: HistoryRow[] }) {
  if (!rows.length) return <p className="px-9 py-3 text-sm text-text-muted">Состав в этой версии не задан.</p>;
  return <table className="poster-table poster-catalogue-detail-table w-full min-w-[480px]">
    <thead><tr><th scope="col">Ингредиент</th><th scope="col" className="w-32 text-right">Брутто</th><th scope="col" className="w-32 text-right">Нетто</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.key}>
      <td>{row.name}</td>
      <td className="whitespace-nowrap text-right tabular-nums">{row.gross}</td>
      <td className="whitespace-nowrap text-right tabular-nums">{row.net}</td>
    </tr>)}</tbody>
  </table>;
}

function simpleRevision(revision: RecipeRevision) {
  return !revision.stockItem && !revision.variants.some(({ stockItem, ownRecipe }) => stockItem || ownRecipe)
    && !revision.items.some(({ variantId }) => variantId) && !revision.components?.length && !revision.modifierGroups.length;
}

function revisionRows(revision: RecipeRevision): HistoryRow[] {
  return revision.items.map((item) => ({
    key: item.ingredientId, name: itemName(item), gross: amountLabel(item.amount, item.unit),
    net: item.measuredNetWeightGrams != null ? recipeQuantity(item.measuredNetWeightGrams, 'г') : amountLabel(item.netAmount, item.unit),
  }));
}

/**
 * Recalculation history under a tech card's composition, as in Poster: «Пересчитано с …» opens the current composition,
 * every older version is «Пересчитано по …» (the moment it was replaced), with the employee who saved it.
 */
export function RecipeHistoryList({ dishId, isSet, current }: { dishId: string; isSet: boolean; current: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['admin', 'warehouse', 'recipe-history', dishId],
    queryFn: async () => (await api.get<RecipeRevision[]>(`/admin/warehouse/dishes/${encodeURIComponent(dishId)}/recipe-revisions`, {
      params: { view: 'composition' },
    })).data,
  });
  if (query.isPending) return <p className="mt-3 text-sm text-text-muted">Загрузка истории…</p>;
  if (query.isError) return <p role="alert" className="mt-3 text-sm text-danger">{apiError(query.error)}{' '}
    <button type="button" className="underline" onClick={() => void query.refetch()}>Повторить</button></p>;
  const [latest] = query.data;
  if (!latest) return null;
  const rows = [
    { key: 'current', label: 'Пересчитано с', at: latest.replacedAt, by: latest.replacedBy, content: current },
    ...query.data.map((revision) => ({ key: revision.id, label: 'Пересчитано по', at: revision.replacedAt, by: revision.savedBy,
      content: simpleRevision(revision) ? <HistoryCompositionTable rows={revisionRows(revision)} />
        : <div className="p-4"><RevisionComposition revision={revision} isSet={isSet} /></div> })),
  ];
  return <div className="poster-recipe-history">
    {rows.map((row) => {
      const expanded = open === row.key;
      const panelId = `recipe-history-${dishId}-${row.key}`;
      return <div key={row.key}>
        <button type="button" className="poster-recipe-history-toggle" aria-expanded={expanded} aria-controls={expanded ? panelId : undefined}
          onClick={() => setOpen(expanded ? null : row.key)}>
          <span className="grow">{row.label} <strong><time dateTime={row.at}>{recalculatedAt(row.at)}</time></strong></span>
          <span>Сотрудник: <strong>{row.by ?? 'не записан'}</strong></span>
          <svg aria-hidden="true" viewBox="0 0 16 16" className={'h-4 w-4 shrink-0 transition-transform' + (expanded ? ' rotate-180' : '')}>
            <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {expanded && <div id={panelId} className="poster-recipe-history-panel overflow-x-auto">{row.content}</div>}
      </div>;
    })}
  </div>;
}

function HistoryField({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-text-muted">{label}</dt><dd className="font-medium tabular-nums">{children}</dd></div>;
}

function RevisionComposition({ revision, isSet }: { revision: RecipeRevision; isSet: boolean }) {
  const bindings = revision.variants.filter(({ stockItem }) => stockItem != null);
  const ownVariants = revision.variants.filter(({ id, ownRecipe }) => ownRecipe || revision.items.some(({ variantId }) => variantId === id));
  const ownIds = new Set(ownVariants.map(({ id }) => id));
  const shared = revision.items.filter(({ variantId }) => !variantId || !ownIds.has(variantId));
  return <div className="space-y-4 text-sm">
    {(revision.stockItem || bindings.length > 0) && <section aria-label="Прямое списание" className="space-y-2">
      <h4 className="font-medium">Прямое списание</h4>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {revision.stockItem && <BindingRow item={revision.stockItem} />}
        {bindings.map(({ id, name, stockItem }) => stockItem && <BindingRow key={id} item={stockItem} variant={name ?? 'ID ' + id} />)}
      </ul>
    </section>}
    {shared.length > 0 && <section className="space-y-2">
      {ownVariants.length > 0 && <h4 className="font-medium">Общий состав</h4>}
      <ul aria-label="Ингредиенты прежнего состава" className="divide-y divide-border rounded-lg border border-border">
        {shared.map((item) => <IngredientRow key={(item.variantId ?? '') + ':' + item.ingredientId} item={item} />)}
      </ul>
    </section>}
    {ownVariants.map(({ id, name, ownRecipe }) => <section key={id} className="space-y-2">
      <h4 className="font-medium">Состав варианта · {name ?? id}</h4>
      {ownRecipe?.output && <dl><HistoryField label="Выход">{amountLabel(ownRecipe.output.amount, ownRecipe.output.unit)}</HistoryField></dl>}
      <ul className="divide-y divide-border rounded-lg border border-border">
        {revision.items.filter(({ variantId }) => variantId === id)
          .map((item) => <IngredientRow key={item.ingredientId} item={item} showVariant={false} />)}
      </ul>
      {ownRecipe?.instructions && <PreparationInstructions instructions={ownRecipe.instructions} />}
    </section>)}
    {!!revision.components?.length && <ul aria-label="Прежний состав сета" className="divide-y divide-border rounded-lg border border-border">
      {revision.components.map((component) => <li key={component.id} className="flex justify-between gap-3 p-3">
        <span className="min-w-0 break-words">{component.name ?? 'Блюдо · ID ' + component.dishId}
          {(component.variantName || component.variantId) && <span className="block text-xs text-text-muted">{component.variantName ?? 'ID ' + component.variantId}</span>}</span>
        <span className="shrink-0 tabular-nums">{component.quantity == null ? '—' : recipeQuantity(component.quantity, 'шт')}</span>
      </li>)}
    </ul>}
    {isSet && revision.components === null && <p className="text-text-muted">Список блюд в этой версии сета не был записан.</p>}
    {!revision.stockItem && !bindings.length && !revision.items.length && !revision.components?.length && (!isSet || revision.components !== null)
      && <p className="text-text-muted">Состав в этой версии не задан.</p>}
    {revision.modifierGroups.length > 0 && <details className="rounded-lg border border-border p-3">
      <summary className="cursor-pointer font-medium">Модификаторы</summary>
      {revision.modifierGroups.map((group) => <div className="mt-2" key={group.id}>
        <h4 className="text-xs font-medium text-text-muted">{group.name}</h4>
        <ul>{group.options.map((option) => <li key={option.id}>{option.name}{option.ingredient && <> · {itemName(option.ingredient)} · {amountLabel(option.ingredient.amount, option.ingredient.unit)}</>}</li>)}</ul>
      </div>)}
    </details>}
    {revision.instructions && <PreparationInstructions instructions={revision.instructions} />}
  </div>;
}

function PreparationInstructions({ instructions }: { instructions: string }) {
  return <details className="rounded-lg border border-border p-3">
    <summary className="cursor-pointer font-medium">Процесс приготовления</summary>
    <p className="mt-2 whitespace-pre-wrap break-words">{instructions}</p>
  </details>;
}

function BindingRow({ item, variant }: { item: HistoricalIngredient; variant?: string }) {
  return <li className="flex justify-between gap-3 p-3">
    <span className="min-w-0 break-words">{itemName(item)}{variant && <span className="block text-xs text-text-muted">{variant}</span>}</span>
    <span className="shrink-0 tabular-nums">{amountLabel(item.amount, item.unit)}</span>
  </li>;
}

function IngredientRow({ item, showVariant = true }: { item: HistoricalItem; showVariant?: boolean }) {
  const stages = item.processingStages.length ? item.processingStages : item.processingMethod
    ? [{ method: item.processingMethod, lossPercent: item.lossPercent }] : [];
  return <li className="space-y-2 p-3">
    <p className="break-words font-medium">{itemName(item)}</p>
    {showVariant && item.variantId && <p className="text-xs text-text-muted">Вариант · {item.variantName ?? item.variantId}</p>}
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <HistoryField label="Брутто">{amountLabel(item.amount, item.unit)}</HistoryField>
      <HistoryField label="Нетто">{amountLabel(item.netAmount, item.unit)}</HistoryField>
      {item.measuredNetWeightGrams != null && <HistoryField label="Измеренный вес нетто">{recipeQuantity(item.measuredNetWeightGrams, 'г')}</HistoryField>}
      {item.processingBasis && <HistoryField label="Основа расчёта">{basisLabels[item.processingBasis]}</HistoryField>}
    </dl>
    {stages.length > 0 && <p className="text-xs text-text-muted">
      {stages.map(({ method, lossPercent }) => `${methodLabels.get(method)}${lossPercent == null ? '' : ` (${recipeQuantity(lossPercent, '%')})`}`).join(' → ')}
    </p>}
    {item.variantAmounts.length > 0 && <dl className="flex flex-wrap gap-x-4 gap-y-1">
      {item.variantAmounts.map(({ variantId, name, amount }) => <HistoryField key={variantId} label={name ?? 'Вариант · ID ' + variantId}>
        {amountLabel(amount, item.unit)} брутто
      </HistoryField>)}
    </dl>}
  </li>;
}
