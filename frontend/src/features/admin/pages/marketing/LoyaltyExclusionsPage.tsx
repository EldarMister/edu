import { useMemo, useState } from 'react';
import { Modal } from '@/components/Modal';
import { usePermissions } from '@/hooks/usePermissions';
import { RowActions } from '../../components/RowActions';
import { financeMoney } from '../finance/finance-format';
import { useMenuCosts } from '../menu-cost-api';
import { WorkspaceSearch } from '../WorkspaceSearch';
import { QueryState } from '../warehouse/WarehouseUi';
import { failure, useExclusions, useSaveExclusions, type Exclusions } from './loyalty-api';

type Item = { id: string; name: string; note?: string };

/** «Исключения»: what bonuses do not pay for and the client's discount does not lower. Promotions still apply. */
export function LoyaltyExclusionsPage() {
  const query = useExclusions();
  if (!query.data) return <QueryState pending={query.isPending} error={query.error} />;
  return <ExclusionsLists data={query.data} />;
}

function ExclusionsLists({ data }: { data: Exclusions }) {
  const { canEditSection, canSection, canAction } = usePermissions();
  const editable = canEditSection('marketing');
  const save = useSaveExclusions();
  const [adding, setAdding] = useState<'categories' | 'dishes' | null>(null);
  const seeCosts = canSection('warehouse') && canAction('warehouseCosts');
  const dishIds = data.dishIds.slice(0, 100).join(',');
  const costs = useMenuCosts({ dishIds, limit: 100 }, seeCosts && !!dishIds);
  const costOf = new Map((costs.data?.rows ?? []).filter(({ variantId }) => !variantId).map((row) => [row.dishId, row.foodCost]));

  const categories = useMemo(() => new Map(data.categories.map((category) => [category.id, category])), [data.categories]);
  const dishes = useMemo(() => new Map(data.dishes.map((dish) => [dish.id, dish])), [data.dishes]);
  const inside = (id: string): string[] => data.categories.filter(({ parentId }) => parentId === id).flatMap((child) => [child.name, ...inside(child.id)]);
  const parentsExcluded = (id: string | null | undefined): boolean => {
    for (let at = id, steps = 0; at && steps < 30; at = categories.get(at)?.parentId ?? null, steps++) if (data.categoryIds.includes(at)) return true;
    return false;
  };
  const change = (patch: Partial<Pick<Exclusions, 'categoryIds' | 'dishIds'>>, done?: () => void) =>
    save.mutate({ categoryIds: data.categoryIds, dishIds: data.dishIds, ...patch }, { onSuccess: done });

  const choices: Item[] = adding === 'categories'
    ? data.categories.filter(({ id }) => !parentsExcluded(id)).map(({ id, name, parentId }) => ({ id, name, note: parentId ? categories.get(parentId)?.name : undefined }))
    : data.dishes.filter(({ id, categoryId }) => !data.dishIds.includes(id) && !parentsExcluded(categoryId))
      .map(({ id, name, categoryId }) => ({ id, name, note: categories.get(categoryId)?.name }));
  const remove = (kind: 'categoryIds' | 'dishIds', id: string, name: string) => editable && <RowActions>
    <button type="button" className="row-action-icon" aria-label={'Убрать из исключений: ' + name} data-tooltip="Убрать" data-tooltip-tone="dark"
      disabled={save.isPending} onClick={() => change({ [kind]: data[kind].filter((entry) => entry !== id) })}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
    </button>
  </RowActions>;
  const marked = data.dishes.filter(({ excludeFromDiscounts }) => excludeFromDiscounts).length;
  const head = (title: string, count: number, kind: 'categories' | 'dishes') => <div className="mb-2 flex items-center justify-between gap-3">
    <h2 className="text-lg font-semibold">{title} <span className="font-normal text-text-muted">{count}</span></h2>
    {editable && <button type="button" className="btn-secondary btn-md" onClick={() => { save.reset(); setAdding(kind); }}>Добавить</button>}
  </div>;

  return <div className="grid gap-9">
    <p className="max-w-2xl text-sm leading-relaxed text-text-muted">
      За эти категории и блюда бонусы не начисляются, ими нельзя расплатиться и скидка клиента на них не действует. Акции применяются как обычно.
      {marked > 0 && ` Блюда с отметкой «Не участвует в скидках» в карточке исключены и без этого списка: ${marked}.`}
    </p>
    <section>
      {head('Категории-исключения', data.categoryIds.length, 'categories')}
      <div className="overflow-x-auto"><table className="w-full">
        <thead><tr><th>Категория</th><th>Подкатегории</th>{editable && <th className="w-16"><span className="sr-only">Действия</span></th>}</tr></thead>
        <tbody>
          {data.categoryIds.map((id) => {
            const name = categories.get(id)?.name ?? 'Категория удалена';
            return <tr key={id}><td className="font-medium">{name}</td><td className="text-text-secondary">{inside(id).join(', ') || '—'}</td>
              {editable && <td>{remove('categoryIds', id, name)}</td>}</tr>;
          })}
          {!data.categoryIds.length && <tr><td colSpan={3} className="py-8 text-center text-text-muted">Категорий-исключений нет</td></tr>}
        </tbody>
      </table></div>
    </section>
    <section>
      {head('Товары-исключения', data.dishIds.length, 'dishes')}
      <div className="overflow-x-auto"><table className="w-full">
        <thead><tr><th>Товар</th><th>Категория</th><th className="text-right">Цена</th>{seeCosts && <th className="text-right">Себест.</th>}
          {editable && <th className="w-16"><span className="sr-only">Действия</span></th>}</tr></thead>
        <tbody>
          {data.dishIds.map((id) => {
            const dish = dishes.get(id), name = dish?.name ?? 'Товар удалён';
            return <tr key={id}><td className="font-medium">{name}</td><td className="text-text-secondary">{categories.get(dish?.categoryId ?? '')?.name ?? '—'}</td>
              <td className="whitespace-nowrap text-right tabular-nums">{financeMoney(dish?.price)}</td>
              {seeCosts && <td className="whitespace-nowrap text-right tabular-nums text-text-secondary">{financeMoney(costOf.get(id))}</td>}
              {editable && <td>{remove('dishIds', id, name)}</td>}</tr>;
          })}
          {!data.dishIds.length && <tr><td colSpan={5} className="py-8 text-center text-text-muted">Товаров-исключений нет</td></tr>}
        </tbody>
      </table></div>
    </section>
    {!adding && save.error && <p role="alert" className="text-sm text-danger">{failure(save.error)}</p>}
    {adding && <PickItems title={adding === 'categories' ? 'Категории-исключения' : 'Товары-исключения'} items={choices} pending={save.isPending}
      note={adding === 'categories' ? 'Вместе с категорией исключаются все её подкатегории.' : undefined} error={failure(save.error)} onClose={() => setAdding(null)}
      onPick={(ids) => change(adding === 'categories' ? { categoryIds: [...data.categoryIds, ...ids] } : { dishIds: [...data.dishIds, ...ids] }, () => setAdding(null))} />}
  </div>;
}

const SHOWN = 200;

function PickItems({ title, items, note, pending, error, onClose, onPick }: {
  title: string; items: Item[]; note?: string; pending: boolean; error: string; onClose: () => void; onPick: (ids: string[]) => void;
}) {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const text = search.trim().toLocaleLowerCase('ru');
  const found = items.filter(({ name, note: place }) => `${name} ${place ?? ''}`.toLocaleLowerCase('ru').includes(text));
  function toggle(id: string) {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  }
  return <Modal open kind="screen" manageFocus title={title} onClose={() => { if (!pending) onClose(); }} toolbar={<WorkspaceSearch value={search} onChange={setSearch} label="Поиск" />}
    footer={<div className="flex items-center justify-end gap-2">
      {error && <p role="alert" className="mr-auto text-sm text-danger">{error}</p>}
      <button type="button" className="btn-secondary btn-md" disabled={pending} onClick={onClose}>Отмена</button>
      <button type="button" className="btn-primary btn-md" disabled={pending || !picked.size} onClick={() => onPick([...picked])}>
        {pending ? 'Сохраняем…' : picked.size ? `Добавить: ${picked.size}` : 'Добавить'}</button>
    </div>}>
    {note && <p className="mb-2 text-sm text-text-muted">{note}</p>}
    <ul className="max-h-[50vh] overflow-y-auto">
      {found.slice(0, SHOWN).map((item) => <li key={item.id}><label className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-border text-sm">
        <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={picked.has(item.id)} onChange={() => toggle(item.id)} />
        <span className="min-w-0 flex-1 break-words">{item.name}</span>
        {item.note && <span className="shrink-0 text-xs text-text-muted">{item.note}</span>}
      </label></li>)}
    </ul>
    {found.length > SHOWN && <p className="pt-3 text-sm text-text-muted">Показаны первые {SHOWN}. Уточните поиск.</p>}
    {!found.length && <p className="py-8 text-center text-sm text-text-muted">{items.length ? 'Ничего не найдено' : 'Больше добавить нечего'}</p>}
  </Modal>;
}
