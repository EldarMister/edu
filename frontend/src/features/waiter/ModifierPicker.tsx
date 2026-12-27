import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { resolveApiImage } from '@/lib/image';
import { useWideTerminal } from '@/lib/terminal-layout';
import type { CartLine, DishVariant } from '@/types';
import { cartLineAmounts, portionsLeft, type CartModifiers } from './cart';
import { defaultSelections, dishModifiersQuery, isSingleChoice, type ModifierGroup, type ModifierOption } from './modifier-configuration';
import { PosPickCount, PosPickFooter, PosPickGrid, PosPickTile } from './pos/PosPick';
import { variantPrice } from './VariantPickerSheet';
import { PickCounter, PickFooter, PickList, PickRow, PickSheet, PickTotal } from './PickSheet';

type PickerProps = {
  editing?: boolean;
  /** Several portions with the same choice can be added at once. */
  portions?: boolean;
  onClose: () => void;
  onConfirm: (modifiers: CartModifiers, variant: DishVariant | undefined, quantity: number) => void;
};

/** The size, additions and composition of a dish: a sheet of lines on a phone, a window of tiles on the cash desk. */
export function ModifierPicker({ line, ...props }: PickerProps & { line: CartLine | null }) {
  const t = useT();
  const wide = useWideTerminal();
  if (wide) return line && createPortal(<ModifierTiles line={line} {...props} />, document.body);
  return createPortal(
    <PickSheet item={line} onClose={props.onClose} title={({ dish }) => dish.name} label={t('Модификаторы')}
      hint={(shown) => canChooseVariant(shown) ? t('Выберите размер и добавки')
        : shown.variant ? `${t('Размер')}: ${shown.variant.name}` : t('Модификаторы')}>
      {(shown) => <ModifierRows line={shown} {...props} />}
    </PickSheet>, document.body);
}

// A size changes the stock recipe and identity of the serving. Existing order lines keep that size.
const canChooseVariant = ({ orderItemId, set, dish }: CartLine) => !orderItemId && !set && !dish.isWeighted && dish.variants.length > 0;

function useModifierChoice(line: CartLine, { editing, portions, onConfirm }: PickerProps) {
  const t = useT();
  const { dish } = line;
  const choosesVariant = canChooseVariant(line);
  const [variant, setVariant] = useState(line.variant);
  const [quantity, setQuantity] = useState(1);
  // Until the waiter changes something, a new dish shows what its sets choose at once.
  const [picked, setPicked] = useState<Record<string, number> | null>(() => editing || line.modifierSelections ? Object.fromEntries(
    (line.modifierSelections ?? []).map((option) => [option.optionId, option.quantity]),
  ) : null);
  const [excluded, setExcluded] = useState<string[]>(line.excludedIngredientIds ?? []);
  const variantReady = !choosesVariant || !!variant;
  // Another size asks the server again: until it answers, the previous additions stay on screen.
  const query = useQuery({ ...dishModifiersQuery(dish.id, variant?.id), enabled: variantReady, placeholderData: (previous) => previous });
  const data = query.data;
  const selected = picked ?? defaultSelections(data?.groups ?? []);
  const setSelected = (change: (previous: Record<string, number>) => Record<string, number>) =>
    setPicked((previous) => change(previous ?? selected));
  const count = (group: ModifierGroup) => group.options.reduce((sum, option) => sum + (selected[option.id] ?? 0), 0);
  const groupsValid = data?.groups.every((group) => group.options.every((option) => (selected[option.id] ?? 0) <= option.maxQuantity)
    && count(group) >= group.minSelections && (group.maxSelections == null || count(group) <= group.maxSelections));
  const choices = data?.groups.flatMap((group) => group.options.filter((option) => selected[option.id] > 0)
    .map((option) => ({ optionId: option.id, name: option.name, quantity: selected[option.id], price: option.price,
      replacesIngredientName: option.replacesIngredientName }))) ?? [];
  const removed = data?.excludableIngredients.filter(({ id }) => excluded.includes(id)) ?? [];
  const modifiers = { modifierSelections: choices, excludedIngredientIds: removed.map(({ id }) => id),
    excludedIngredientNames: removed.map(({ name }) => name) };
  const outOfStock = (option: DishVariant) => portionsLeft(dish, option) === 0;
  const left = portions && variant ? portionsLeft(dish, variant) ?? Infinity : Infinity;
  const canConfirm = !!data && !!groupsValid && !query.isFetching && !query.isError
    && (!choosesVariant || (!!variant && !outOfStock(variant))) && quantity <= left;
  const missingGroup = data?.groups.find((group) => count(group) < group.minSelections);

  function conflicts(option: ModifierOption, skipIds: readonly string[] = []) {
    return !!option.replacesIngredientId && !!data?.groups.some((group) => group.options.some((candidate) =>
      candidate.id !== option.id && !skipIds.includes(candidate.id) && selected[candidate.id] > 0
      && candidate.replacesIngredientId === option.replacesIngredientId));
  }

  return {
    query, data, variant, variantReady, choosesVariant, canConfirm, excluded, outOfStock, editing, portions, quantity,
    quantityFull: quantity >= left,
    total: data ? cartLineAmounts({ ...line, ...(portions && { quantity }), variant, ...modifiers }).final : null,
    /** What the waiter still has to choose; the button says it instead of just being off. */
    missing: !variantReady ? t('Выберите размер') : missingGroup && !query.isFetching ? `${t('Выберите')}: ${missingGroup.name}` : null,
    groups: data?.groups.filter((group) => group.options.length > 0 || group.minSelections > 0).map((group) => {
      const single = isSingleChoice(group);
      const full = group.maxSelections != null && count(group) >= group.maxSelections;
      return {
        id: group.id, name: group.name, hint: groupHint(group, t),
        options: group.options.map((option) => {
          const picked = selected[option.id] ?? 0;
          const once = single || option.maxQuantity === 1;
          return {
            id: option.id, picked, once, price: option.price, photo: resolveApiImage(option.imageUrl ?? null),
            name: option.replacesIngredientName ? `${option.replacesIngredientName} → ${option.name}` : option.name,
            full: full || picked >= option.maxQuantity,
            disabled: !picked && (single ? conflicts(option, group.options.map(({ id }) => id)) : conflicts(option) || full),
            change: (delta: 1 | -1) => {
              if (!single) return setSelected((previous) => ({ ...previous, [option.id]: Math.max(0, (previous[option.id] ?? 0) + delta) }));
              // The only choice of a required group cannot be taken back, just replaced by another.
              if (delta < 0 && group.minSelections > 0) return;
              setSelected((previous) => ({ ...previous, ...Object.fromEntries(
                group.options.map(({ id }) => [id, Number(id === option.id && delta > 0)]),
              ) }));
            },
          };
        }),
      };
    }) ?? [],
    chooseVariant: (option: DishVariant) => {
      setVariant(option);
      setQuantity((current) => Math.max(1, Math.min(current, portionsLeft(dish, option) ?? current)));
    },
    changeQuantity: (delta: 1 | -1) => setQuantity((current) => Math.max(1, current + delta)),
    toggleExcluded: (id: string) => setExcluded((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]),
    confirm: () => { if (canConfirm) onConfirm(modifiers, variant, quantity); },
  };
}

type Choice = ReturnType<typeof useModifierChoice>;

function groupHint(group: ModifierGroup, t: (text: string) => string) {
  if (isSingleChoice(group)) return group.minSelections > 0 ? t('Выберите один вариант') : t('По желанию');
  const from = group.minSelections > 0 ? `${t('Не менее')} ${group.minSelections}` : t('По желанию');
  return group.maxSelections == null ? from : `${from}, ${t('не более')} ${group.maxSelections}`;
}

function QueryState({ choice: { query, variantReady } }: { choice: Choice }) {
  const t = useT();
  if (!variantReady) return <p className="text-sm text-text-muted">{t('Выберите размер, чтобы настроить добавки.')}</p>;
  if (query.isPending) return <p role="status" className="text-sm text-text-muted">{t('Загружаем добавки…')}</p>;
  if (!query.isError) return null;
  return <div role="alert"><p>{apiError(query.error)}</p>
    <button type="button" className="btn-secondary btn-md mt-2" onClick={() => void query.refetch()}>{t('Повторить')}</button>
  </div>;
}

/* ---------- Phone ---------- */

function ModifierRows({ line, ...props }: PickerProps & { line: CartLine }) {
  const t = useT();
  const choice = useModifierChoice(line, props);
  const { dish } = line;
  return <>
    <PickList>
      {choice.choosesVariant && dish.variants.map((option) => {
        const unavailable = choice.outOfStock(option);
        return <PickRow key={option.id} once name={option.name} count={option.id === choice.variant?.id ? 1 : 0} disabled={unavailable}
          price={variantPrice(dish, option)}
          note={unavailable && <span className="font-medium text-red-500">{t('Нет в наличии')}</span>}
          onChange={() => choice.chooseVariant(option)} />;
      })}
      <QueryState choice={choice} />
      {choice.groups.map((group) => <RowGroup key={group.id} name={group.name} hint={group.hint}>
        {!group.options.length && <p className="py-3 text-sm text-text-muted">{t('Нет доступных модификаторов')}</p>}
        {group.options.map((option) => <PickRow key={option.id} plain once={option.once} name={option.name} photo={option.photo}
          price={option.price > 0 ? `+${money(option.price)}` : undefined}
          detail={option.price > 0 ? `+${money(option.price * option.picked)}` : undefined}
          count={option.picked} full={option.full} disabled={option.disabled} onChange={option.change} />)}
      </RowGroup>)}
      {!!choice.data?.excludableIngredients.length && <section className="pt-3" aria-label={t('Убрать из блюда')}>
        <h3 className="mb-2 text-[16px] font-semibold text-text-primary">{t('Убрать из блюда')}</h3>
        <div className="flex flex-wrap gap-2">{choice.data.excludableIngredients.map(({ id, name }) => {
          const removed = choice.excluded.includes(id);
          return <button key={id} type="button" aria-pressed={removed} onClick={() => choice.toggleExcluded(id)}
            className={`min-h-11 max-w-full break-words rounded-xl border px-4 py-2 text-[15px] transition-colors ${removed
              ? 'border-red-400 bg-red-50 text-red-500 line-through' : 'border-border bg-white text-text-primary'}`}>{name}</button>;
        })}</div>
      </section>}
    </PickList>
    <PickFooter disabled={!choice.canConfirm} onConfirm={choice.confirm}
      start={choice.portions ? !choice.missing && <PickCounter name={t('Порций')} count={choice.quantity} min={1} full={choice.quantityFull} onChange={choice.changeQuantity} />
        : <PickTotal value={choice.total ?? 0} />}
      label={choice.missing ?? (choice.editing ? t('Сохранить')
        : `${t('Добавить')}${choice.portions && choice.total != null ? ` · ${money(choice.total)}` : ''}`)} />
  </>;
}

function RowGroup({ name, hint, children }: { name: string; hint: string; children: ReactNode }) {
  return <section className="pt-3" aria-label={name}>
    <div className="mb-2 flex items-baseline justify-between gap-3">
      <h3 className="min-w-0 break-words text-[16px] font-semibold text-text-primary">{name}</h3>
      <p className="shrink-0 text-[13px] text-text-muted">{hint}</p>
    </div>
    <div className="divide-y divide-border rounded-xl border border-border bg-white px-3.5">{children}</div>
  </section>;
}

/* ---------- Cash desk ---------- */

function ModifierTiles({ line, ...props }: PickerProps & { line: CartLine }) {
  const t = useT();
  const choice = useModifierChoice(line, props);
  const { dish } = line;
  return <Modal open kind="sheet" manageFocus onClose={props.onClose} title={`${dish.name} — ${t('модификаторы')}`} panelClassName="max-w-2xl"
    footer={<PosPickFooter total={choice.total} disabled={!choice.canConfirm} onCancel={props.onClose} onConfirm={choice.confirm}
      label={choice.missing ?? (choice.editing ? t('Сохранить') : t('Добавить'))}>
      {choice.portions && !choice.missing && <PosPickCount name={t('Порций')} count={choice.quantity} min={1} full={choice.quantityFull} onChange={choice.changeQuantity}
        labels={[t('Уменьшить количество'), t('Увеличить количество')]} />}
    </PosPickFooter>}>
    <div className="space-y-5">
      {choice.choosesVariant ? <section aria-label={t('Размер')}>
        <h4 className="mb-2 font-semibold">{t('Размер')}</h4>
        <PosPickGrid>
          {dish.variants.map((option) => {
            const unavailable = choice.outOfStock(option);
            return <PosPickTile key={option.id} once name={option.name} count={option.id === choice.variant?.id ? 1 : 0} disabled={unavailable}
              note={unavailable ? t('Нет в наличии') : variantPrice(dish, option)} onChange={() => choice.chooseVariant(option)} />;
          })}
        </PosPickGrid>
      </section> : choice.variant && <p className="text-sm text-text-secondary">{t('Размер')}: {choice.variant.name}</p>}
      <QueryState choice={choice} />
      {choice.groups.map((group) => <section key={group.id} aria-label={group.name}>
        <h4 className="font-semibold">{group.name}</h4>
        <p className="mb-2 text-sm text-text-muted">{group.hint}</p>
        {!group.options.length && <p className="text-sm text-text-muted">{t('Нет доступных модификаторов')}</p>}
        <PosPickGrid counted={group.options.some(({ once }) => !once)}>{group.options.map((option) => <PosPickTile key={option.id}
          name={option.name} photo={option.photo} note={option.price > 0 ? `+${money(option.price * Math.max(1, option.picked))}` : undefined}
          count={option.picked} once={option.once} full={option.full} disabled={option.disabled} onChange={option.change} />)}</PosPickGrid>
      </section>)}
      {!!choice.data?.excludableIngredients.length && <section aria-label={t('Убрать из блюда')}>
        <h4 className="mb-2 font-semibold">{t('Убрать из блюда')}</h4>
        <div className="pos-pick-grid pos-pick-grid--remove">{choice.data.excludableIngredients.map(({ id, name }) => <div key={id} className="pos-pick"
          data-picked={choice.excluded.includes(id) ? '' : undefined}>
          <button type="button" className="pos-pick-hit" aria-pressed={choice.excluded.includes(id)} onClick={() => choice.toggleExcluded(id)}>
            <span className="pos-cell-name">{name}</span>
          </button>
        </div>)}</div>
      </section>}
    </div>
  </Modal>;
}
