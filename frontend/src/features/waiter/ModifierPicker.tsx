import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { apiError } from '@/lib/api';
import { dishUnitPrice, money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { resolveApiImage } from '@/lib/image';
import type { CartLine, DishVariant } from '@/types';
import { cartLineAmounts, type CartModifiers } from './cart';
import { dishModifiersQuery, type ModifierOption } from './modifier-configuration';

// The modifier-* classes carry no styles of their own: the cash desk theme (pos.css) turns them into flat tiles.
const optionGrid = 'modifier-grid grid grid-cols-2 gap-2 sm:grid-cols-3';

export function ModifierPicker({ line, editing = false, onClose, onConfirm }: {
  line: CartLine;
  editing?: boolean;
  onClose: () => void;
  onConfirm: (modifiers: CartModifiers, variant?: DishVariant) => void;
}) {
  const t = useT();
  const pickerId = useId();
  const { dish } = line;
  // A size changes the stock recipe and identity of the serving. Existing order lines keep that size.
  const canChooseVariant = !line.orderItemId && !line.set && !dish.isWeighted && dish.variants.length > 0;
  const [variant, setVariant] = useState(line.variant);
  const variantReady = !canChooseVariant || !!variant;
  const outOfStock = (option: DishVariant) => !!dish.trackInventory && typeof option.stock === 'number' && option.stock <= 0;
  const query = useQuery({ ...dishModifiersQuery(dish.id, variant?.id), enabled: variantReady });
  const [selected, setSelected] = useState<Record<string, number>>(() => Object.fromEntries(
    (line.modifierSelections ?? []).map((option) => [option.optionId, option.quantity]),
  ));
  const [excluded, setExcluded] = useState<string[]>(line.excludedIngredientIds ?? []);
  const data = query.data;
  const groupsValid = data?.groups.every((group) => {
    const count = group.options.reduce((sum, option) => sum + (selected[option.id] ?? 0), 0);
    return group.options.every((option) => (selected[option.id] ?? 0) <= option.maxQuantity)
      && count >= group.minSelections && (group.maxSelections == null || count <= group.maxSelections);
  });
  const choices = data?.groups.flatMap((group) => group.options.filter((option) => selected[option.id] > 0)
    .map((option) => ({ optionId: option.id, name: option.name, quantity: selected[option.id], price: option.price,
      replacesIngredientName: option.replacesIngredientName }))) ?? [];
  const removed = data?.excludableIngredients.filter(({ id }) => excluded.includes(id)) ?? [];
  const modifiers = { modifierSelections: choices, excludedIngredientIds: removed.map(({ id }) => id),
    excludedIngredientNames: removed.map(({ name }) => name) };
  const canConfirm = !!data && groupsValid && !query.isFetching && !query.isError
    && (!canChooseVariant || (!!variant && !outOfStock(variant)));
  const total = data ? cartLineAmounts({ ...line, variant, ...modifiers }).final : null;

  function conflicts(option: ModifierOption, skipIds: readonly string[] = []) {
    return !!option.replacesIngredientId && !!data?.groups.some((group) => group.options.some((candidate) =>
      candidate.id !== option.id && !skipIds.includes(candidate.id) && selected[candidate.id] > 0
      && candidate.replacesIngredientId === option.replacesIngredientId));
  }

  function changeQuantity(id: string, delta: number) {
    setSelected((previous) => ({ ...previous, [id]: Math.max(0, (previous[id] ?? 0) + delta) }));
  }

  return createPortal(<Modal open manageFocus onClose={onClose} title={`${dish.name} — ${t('модификаторы')}`} panelClassName="max-w-2xl"
    footer={<div className="grid gap-2 pb-4 sm:flex sm:items-center sm:justify-between sm:pb-0">
      <div className="text-sm font-medium text-text-secondary">{t('Итого')}{' '}
        <output aria-live="polite" className="font-semibold text-text-primary">{total == null ? '—' : money(total)}</output>
      </div>
      <div className="flex gap-2">
        <button type="button" className="modifier-cancel btn-secondary btn-lg" onClick={onClose}>{t('Отменить')}</button>
        <button type="button" className="modifier-confirm btn-primary btn-lg flex-1 whitespace-nowrap font-semibold sm:flex-none"
          disabled={!canConfirm} onClick={() => { if (canConfirm) onConfirm(modifiers, variant); }}>
          {editing ? t('Сохранить') : t('Добавить в чек')}
        </button>
      </div>
    </div>}>
    <div className="space-y-5">
      {canChooseVariant ? <fieldset>
        <legend className="mb-2 font-semibold">{t('Размер')}</legend>
        <div className={optionGrid}>
          {dish.variants.map((option) => {
            const unavailable = outOfStock(option);
            return <ChoiceTile key={option.id} name={pickerId + '-variant'} label={option.name} checked={option.id === variant?.id}
              description={unavailable ? t('Нет в наличии') : money(dishUnitPrice(option.price, dish.discountType, dish.discountValue))}
              disabled={unavailable} onSelect={() => setVariant(option)} />;
          })}
        </div>
      </fieldset> : variant && <p className="text-sm text-text-secondary">{t('Размер')}: {variant.name}</p>}
      {!variantReady && <p className="text-sm text-text-muted">{t('Выберите размер, чтобы настроить добавки.')}</p>}
      {variantReady && query.isPending && <p role="status">{t('Загружаем добавки…')}</p>}
      {query.isError && <div role="alert"><p>{apiError(query.error)}</p>
        <button type="button" className="btn-secondary btn-md mt-2" onClick={() => void query.refetch()}>{t('Повторить')}</button>
      </div>}
      {data?.groups.filter((group) => group.options.length > 0 || group.minSelections > 0).map((group) => {
        const count = group.options.reduce((sum, option) => sum + (selected[option.id] ?? 0), 0);
        const single = group.selectionMode ? group.selectionMode === 'single' : group.minSelections === 1 && group.maxSelections === 1;
        const hint = single ? t('Выберите один вариант') : `${group.minSelections > 0 ? `${t('Не менее')} ${group.minSelections}` : t('По желанию')}${group.maxSelections == null ? '' : `, ${t('не более')} ${group.maxSelections}`}`;
        return <fieldset key={group.id}>
          <legend className="font-semibold">{group.name}</legend>
          <p className="mb-2 text-sm text-text-muted">{hint}</p>
          {!group.options.length && <p className="text-sm text-text-muted">{t('Нет доступных модификаторов')}</p>}
          <div className={optionGrid}>{group.options.map((option) => {
            const label = option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : option.name;
            const price = option.price > 0 ? `+${money(option.price)}` : undefined;
            const photo = resolveApiImage(option.imageUrl ?? null);
            const quantity = selected[option.id] ?? 0;
            if (single) return <ChoiceTile key={option.id} name={pickerId + group.id} label={label} description={price}
              photo={photo} checked={quantity === 1} disabled={conflicts(option, group.options.map(({ id }) => id))}
              onSelect={() => setSelected((previous) => ({ ...previous, ...Object.fromEntries(
                group.options.map(({ id }) => [id, Number(id === option.id)]),
              ) }))} />;

            return <div key={option.id} className="relative min-w-0">
              <button type="button" aria-label={`${t('Добавить')} ${option.name}`} className={`h-full w-full text-left ${tileClass(quantity > 0)}`}
                disabled={conflicts(option) || quantity >= option.maxQuantity || (group.maxSelections != null && count >= group.maxSelections)}
                onClick={() => changeQuantity(option.id, 1)}>
                <TileContents label={label} description={price} photo={photo} quantity={quantity} />
              </button>
              {quantity > 0 && <button type="button" aria-label={`${t('Убрать')} ${option.name}`}
                className="modifier-minus btn-danger absolute right-1 top-1 z-10 size-9 rounded-full text-lg" onClick={() => changeQuantity(option.id, -1)}>−</button>}
            </div>;
          })}</div>
        </fieldset>;
      })}
      {!!data?.excludableIngredients.length && <fieldset>
        <legend className="mb-2 font-semibold">{t('Убрать из блюда')}</legend>
        <div className="modifier-excludes space-y-1">{data.excludableIngredients.map((ingredient) => <label key={ingredient.id} className="modifier-exclude flex min-h-10 items-center gap-3 py-1">
          <input type="checkbox" checked={excluded.includes(ingredient.id)} onChange={(event) => setExcluded((previous) => event.target.checked
            ? [...previous, ingredient.id] : previous.filter((id) => id !== ingredient.id))} />
          {t('Без')} {ingredient.name}
        </label>)}</div>
      </fieldset>}
    </div>
  </Modal>, document.body);
}

function tileClass(selected: boolean) {
  return `modifier-tile${selected ? ' modifier-tile--on' : ''} relative flex min-h-14 min-w-0 flex-col overflow-hidden rounded-xl border ${selected
    ? 'border-primary bg-primary/5' : 'border-border bg-card disabled:opacity-50'}`;
}

function ChoiceTile({ name, label, description, photo, checked, disabled, onSelect }: {
  name: string; label: string; description?: string; photo?: string | null; checked: boolean; disabled?: boolean; onSelect: () => void;
}) {
  return <label className={`${tileClass(checked)} cursor-pointer focus-within:ring-2 focus-within:ring-primary has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50`}>
    <input className="sr-only" type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} />
    <TileContents label={label} description={description} photo={photo} />
  </label>;
}

function TileContents({ label, description, photo, quantity = 0 }: {
  label: string; description?: string; photo?: string | null; quantity?: number;
}) {
  return <>
    {photo && <img src={photo} alt="" loading="lazy" className="h-20 w-full object-cover" />}
    <span className={`flex w-full flex-1 flex-col justify-center gap-0.5 break-words px-3 py-2 text-sm ${quantity > 0 && !photo ? 'pr-11' : ''}`}>
      <span className="font-medium text-text-primary">{label}</span>
      {description && <span className="text-xs text-text-muted">{description}</span>}
      {quantity > 0 && <span className={`modifier-count w-fit rounded-md bg-primary px-1.5 py-0.5 text-sm font-semibold text-white ${photo ? 'absolute left-2 top-2' : ''}`}>
        ×{quantity}
      </span>}
    </span>
  </>;
}
