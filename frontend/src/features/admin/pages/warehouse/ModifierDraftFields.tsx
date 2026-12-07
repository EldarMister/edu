import { useVatEnabled } from '@/features/settings/api';
import { useId, useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/Modal';
import { Select } from '@/components/Select';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { MenuEntryPhoto } from '../MenuEntryPhoto';
import { useIngredients, type Ingredient } from './api';
import { unitConversionFactor, unitLabel, unitsForType, type UnitCode } from './units';
import { isSingleChoice, modifierDraftError, modifierPayload, selectionLabel,
  type GroupSettings, type ModifierDraft, type ModifierDraftGroup, type ModifierDraftOption } from './modifier-draft';

export { modifierDraftError, modifierPayload };
export type { ModifierDraft, ModifierDraftGroup, ModifierDraftOption };

/** Portion variants, shown as the first «Только один» set like in Poster; they keep their own price and tech card. */
export interface PortionDraft {
  key: string;
  name: string;
  price: string;
  ownRecipe?: unknown;
}
export interface PortionSet {
  name: string;
  rows: readonly PortionDraft[];
  /** No new portions: weighted tech cards, sets. */
  canAdd: boolean;
  onName: (name: string) => void;
  onAdd: (count?: number) => void;
  onChange: (key: string, value: Partial<Pick<PortionDraft, 'name' | 'price'>>) => void;
  onRemove: (key: string) => void;
  onRemoveAll: () => void;
  onMove: (from: number, to: number) => void;
  onRecipe: (key: string) => void;
}

type LibraryGroup = GroupSettings & { id: string; dishId: string; dishName: string; options: ModifierDraftOption[] };
type GroupDialog = { mode: 'new' } | { mode: 'group'; index: number } | { mode: 'portions' };
type IngredientTarget = { id: string; name: string };

const NO_WRITEOFF = '__none';
export const DEFAULT_PORTION_SET_NAME = 'Варианты порций';

function rowKey() {
  return crypto.randomUUID();
}

function emptyOption(multiple: boolean, maxSelections?: number | null): ModifierDraftOption {
  // In Poster a topping of a «Несколько» set can be taken several times within the set's range.
  return { key: rowKey(), name: '', price: 0, maxQuantity: multiple ? Math.min(100, maxSelections ?? 10) : 1 };
}

function optionCost(option: ModifierDraftOption, ingredient?: Ingredient) {
  if (!ingredient || !option.amount) return null;
  const unit = (option.unit ?? ingredient.displayUnit) as UnitCode;
  const toBase = unitConversionFactor(unit, ingredient.baseUnit);
  if (ingredient.avgCostBase != null && toBase != null) return option.amount * toBase * ingredient.avgCostBase;
  const toDisplay = unitConversionFactor(unit, ingredient.displayUnit);
  if (ingredient.recipeUnitCost != null && toDisplay != null) return option.amount * toDisplay * ingredient.recipeUnitCost;
  return null;
}

function useModifierLibrary(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'warehouse', 'modifier-groups'],
    queryFn: async () => (await api.get<LibraryGroup[]>('/admin/warehouse/dishes/modifier-groups')).data,
    enabled,
    staleTime: 60_000,
  });
}

/** Number typed as text so «1,» or «0.» stay while typing; a comma works as the decimal point. */
function NumberCell({ value, onChange, label, invalid, disabled, className = 'w-24', suffix }: {
  value: number | undefined | null; onChange: (value: number | undefined) => void; label: string;
  invalid?: boolean; disabled?: boolean; className?: string; suffix?: ReactNode;
}) {
  const [text, setText] = useState<string>();
  const shown = text ?? (value == null ? '' : String(value).replace('.', ','));
  return <div className="flex items-center gap-1.5">
    <input aria-label={label} aria-invalid={invalid || undefined} inputMode="decimal" disabled={disabled}
      className={`input h-9 px-2.5 tabular-nums ${className} ${invalid ? '!border-danger' : ''}`} value={shown}
      onBlur={() => setText(undefined)} onChange={(event) => {
        const next = event.target.value;
        if (!/^\d{0,9}([,.]\d{0,3})?$/.test(next)) return;
        setText(next);
        onChange(next === '' ? undefined : Number(next.replace(',', '.')));
      }} />
    {suffix && <span className="w-6 shrink-0 text-[13px] text-text-secondary">{suffix}</span>}
  </div>;
}

/** Own simple pictures for the two choices of the dialog. */
function SingleChoicePicture() {
  return <svg aria-hidden="true" viewBox="0 0 132 48" className="h-12 w-[132px] shrink-0">
    {[[18, 15, 'S'], [62, 20, 'M'], [108, 22, 'L']].map(([cx, r, letter], index) => <g key={letter as string}>
      <circle cx={cx as number} cy={24} r={r as number} fill={index === 1 ? 'rgb(var(--edu-primary) / .16)' : 'transparent'}
        stroke="rgb(var(--edu-primary) / .45)" strokeWidth={index === 1 ? 3 : 1.5} />
      <text x={cx as number} y={30} textAnchor="middle" fontSize={index === 1 ? 17 : 15} fontWeight={700}
        fill={index === 1 ? 'rgb(var(--edu-primary))' : 'rgb(var(--edu-primary) / .45)'}>{letter}</text>
    </g>)}
  </svg>;
}

function MultipleChoicePicture() {
  return <svg aria-hidden="true" viewBox="0 0 132 48" className="h-12 w-[132px] shrink-0">
    {[[6, '#f59e0b', '2'], [50, '#22c55e', '1'], [94, '#f472b6', '']].map(([x, color, count]) => <g key={x as number}>
      <rect x={x as number} y={8} width={30} height={30} rx={9} fill={color as string} opacity={count ? 0.9 : 0.35} />
      {count && <>
        <circle cx={(x as number) + 30} cy={38} r={8} fill="#16a34a" stroke="white" strokeWidth={2} />
        <text x={(x as number) + 30} y={42} textAnchor="middle" fontSize={11} fontWeight={700} fill="white">{count}</text>
      </>}
    </g>)}
  </svg>;
}

function ModifierGroupDialog({ group, portions, allowPortions, library, onClose, onSave, onRemove }: {
  group?: GroupSettings;
  /** Editing the portion set: always one of several. */
  portions?: boolean;
  /** A new set may become the portion set (own price and tech card per size). */
  allowPortions: boolean;
  library: LibraryGroup[];
  onClose: () => void;
  onSave: (settings: GroupSettings, extra: { copyFrom?: LibraryGroup; portions: boolean }) => void;
  onRemove?: () => void;
}) {
  const formId = useId();
  const editing = !!group;
  const [sourceId, setSourceId] = useState('');
  const [name, setName] = useState(group?.name ?? '');
  const [single, setSingle] = useState(portions || !group || isSingleChoice(group));
  const [asPortions, setAsPortions] = useState(!!portions);
  const [minOn, setMinOn] = useState(!!group && !isSingleChoice(group) && group.minSelections > 0);
  const [maxOn, setMaxOn] = useState(!!group && !isSingleChoice(group) && group.maxSelections != null);
  const [min, setMin] = useState(String(group && minOn ? group.minSelections : 1));
  const [max, setMax] = useState(String(group?.maxSelections != null && maxOn ? group.maxSelections : 10));
  const copyFrom = library.find(({ id }) => id === sourceId);
  const minSelections = single ? 1 : minOn ? Number(min) : 0;
  const maxSelections = single ? 1 : maxOn ? Number(max) : null;
  const validRange = Number.isInteger(minSelections) && minSelections >= 0 && minSelections <= 100
    && (maxSelections === null || (Number.isInteger(maxSelections) && maxSelections >= Math.max(1, minSelections) && maxSelections <= 100));
  const canSave = !!name.trim() && validRange;

  function pickSource(id: string) {
    setSourceId(id);
    const source = library.find((item) => item.id === id);
    if (!source) return;
    setName(source.name);
    setAsPortions(false);
    setSingle(isSingleChoice(source));
    setMinOn(!isSingleChoice(source) && source.minSelections > 0);
    setMaxOn(!isSingleChoice(source) && source.maxSelections != null);
    setMin(String(source.minSelections || 1));
    setMax(String(source.maxSelections ?? 10));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (canSave) onSave({ name: name.trim(), minSelections, maxSelections }, { copyFrom, portions: single && asPortions });
  }

  const choice = (checked: boolean, label: string, lines: [string, string], picture: ReactNode, onSelect: () => void, disabled = false, children?: ReactNode) =>
    <div className="border-t border-border py-4">
      <label className={`flex gap-3 ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
        <input type="radio" name={formId + '-mode'} className="mt-1 h-4 w-4 shrink-0 accent-primary" checked={checked}
          disabled={disabled} onChange={onSelect} />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-text-primary">{label}</span>
          <span className="mt-1 block text-[13px] leading-5 text-text-muted">{lines[0]}<br />{lines[1]}</span>
        </span>
        {picture}
      </label>
      {children}
    </div>;

  return <Modal open manageFocus panelClassName="max-w-[812px]" onClose={onClose}
    title={editing ? 'Редактирование набора модификаторов' : 'Добавление набора модификаторов'}
    footer={<div className="flex flex-wrap items-center gap-2">
      <button type="submit" form={formId} className="btn-primary btn-md min-w-28 font-semibold" disabled={!canSave}>
        {editing ? 'Сохранить' : 'Добавить'}
      </button>
      <button type="button" className="btn-secondary btn-md" onClick={onClose}>Отменить</button>
      {onRemove && <button type="button" className="btn-ghost btn-md ml-auto text-danger" onClick={onRemove}>Удалить набор</button>}
    </div>}>
    <form id={formId} onSubmit={submit}>
      {!editing && library.length > 0 && <div className="mb-4">
        <Select searchable ariaLabel="Набор модификаторов" className="h-11 w-full" value={sourceId} onChange={pickSource}
          options={[{ value: '', label: 'Создать новый набор' },
            ...library.map((item) => ({ value: item.id, label: item.name + ' · ' + item.dishName }))]} />
      </div>}
      <input className="input h-11 w-full" data-dialog-initial-focus required maxLength={120} value={name}
        aria-label="Название набора" placeholder="Название набора" onChange={(event) => setName(event.target.value)} />
      <fieldset className="mt-5">
        <legend className="mb-3 text-[15px] text-text-primary">Сколько модификаторов можно выбрать одновременно:</legend>
        {choice(single, 'Только один', ['Выбор одного варианта из нескольких.', 'Например, диаметр пиццы.'],
          <SingleChoicePicture />, () => setSingle(true), false,
          allowPortions && single && !editing && !copyFrom && <label className="ml-7 mt-3 flex items-start gap-2 text-[13px] text-text-secondary">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={asPortions}
              onChange={(event) => setAsPortions(event.target.checked)} />
            <span>Варианты порции: у каждого своя цена и, если нужно, своя техкарта (например, 0,3 л и 0,5 л)</span>
          </label>)}
        {choice(!single, 'Несколько', ['Любое количество в заданном диапазоне.', 'Например, добавки к пицце.'],
          <MultipleChoicePicture />, () => setSingle(false), !!portions,
          !single && <div className="ml-7 mt-3 grid gap-2">
            {[['Установить минимум', minOn, setMinOn, min, setMin, 0], ['Установить максимум', maxOn, setMaxOn, max, setMax, 1]].map(
              ([label, on, setOn, value, setValue, floor]) => <div key={label as string} className="flex items-center gap-3">
                <label className="flex w-52 items-center gap-2 text-[15px]">
                  <input type="checkbox" className="h-5 w-5 accent-primary" checked={on as boolean}
                    onChange={(event) => (setOn as (value: boolean) => void)(event.target.checked)} />
                  {label as string}
                </label>
                <input aria-label={label as string} type="number" min={floor as number} max={100} step={1}
                  className="input h-11 w-16 px-2 text-center tabular-nums" disabled={!on} value={value as string}
                  onChange={(event) => (setValue as (value: string) => void)(event.target.value)} />
              </div>)}
          </div>)}
        {!validRange && <p role="alert" className="text-sm text-danger">Минимум от 0 до 100, максимум от 1 до 100 и не меньше минимума.</p>}
      </fieldset>
    </form>
  </Modal>;
}

function OptionSettingsDialog({ option, multiple, targets, onClose, onSave }: {
  option: ModifierDraftOption; multiple: boolean; targets: readonly IngredientTarget[];
  onClose: () => void; onSave: (value: Partial<ModifierDraftOption>) => void;
}) {
  const [replaces, setReplaces] = useState(option.replacesIngredientId ?? '');
  const [maxQuantity, setMaxQuantity] = useState(String(option.maxQuantity ?? 1));
  const count = Number(maxQuantity);
  const valid = !!replaces || (Number.isInteger(count) && count >= 1 && count <= 100);
  const options = targets.filter(({ id, name }) => id !== option.ingredientId && !!name).map(({ id, name }) => ({ value: id, label: name }));
  return <Modal open manageFocus title={'Модификатор «' + (option.name || 'без названия') + '»'} onClose={onClose} panelClassName="max-w-md"
    footer={<div className="flex flex-wrap gap-2">
      <button type="button" className="btn-primary btn-md" disabled={!valid}
        onClick={() => onSave({ replacesIngredientId: replaces || null, maxQuantity: replaces ? 1 : count })}>Сохранить</button>
      <button type="button" className="btn-secondary btn-md" onClick={onClose}>Отменить</button>
    </div>}>
    <div className="space-y-4">
      {multiple && !replaces && <label className="block text-sm text-text-secondary">
        Сколько раз можно выбрать в одном блюде
        <input className="input mt-1.5 w-24" type="number" min={1} max={100} value={maxQuantity}
          onChange={(event) => setMaxQuantity(event.target.value)} />
      </label>}
      {option.ingredientId && <div className="space-y-1.5 text-sm text-text-secondary">
        <span>Заменяет ингредиент из состава</span>
        <Select ariaLabel="Заменяемый ингредиент" className="h-10 w-full" value={replaces} onChange={setReplaces}
          options={[{ value: '', label: 'Без замены — добавка' }, ...options,
            ...(replaces && !options.some(({ value }) => value === replaces) ? [{ value: replaces, label: 'Ингредиент недоступен' }] : [])]} />
        <p className="text-xs text-text-muted">Замена списывает модификатор вместо выбранного ингредиента.</p>
      </div>}
    </div>
  </Modal>;
}

function OptionRow({ option, index, groupName, multiple, ingredients, ingredientsById, showCosts, disabled, onChange, onRemove, onSettings, drag }: {
  option: ModifierDraftOption; index: number; groupName: string; multiple: boolean;
  ingredients: readonly Ingredient[]; ingredientsById: Map<string, Ingredient>;
  showCosts: boolean; disabled: boolean;
  onChange: (value: Partial<ModifierDraftOption>) => void; onRemove: () => void; onSettings: () => void;
  drag: DragProps;
}) {
  const [photoBusy, setPhotoBusy] = useState(false);
  const ingredient = option.ingredientId ? ingredientsById.get(option.ingredientId) : undefined;
  const unit = (option.unit ?? ingredient?.displayUnit ?? 'pcs') as UnitCode;
  const units = ingredient ? unitsForType(ingredient.unitType) : [];
  const cost = optionCost(option, ingredient);
  const label = option.name || 'модификатор ' + (index + 1);
  const selectValue = option.ingredientId === undefined ? '' : option.ingredientId ?? NO_WRITEOFF;
  const choices = [
    { value: NO_WRITEOFF, label: 'Без списания со склада' },
    ...ingredients.filter((item) => item.isActive || item.id === option.ingredientId)
      .map((item) => ({ value: item.id, label: item.name + ', ' + unitLabel(item.displayUnit) })),
    ...(option.ingredientId && !ingredient ? [{ value: option.ingredientId, label: 'Складская позиция недоступна' }] : []),
  ];
  const extras = [option.replacesIngredientId && 'замена', multiple && (option.maxQuantity ?? 1) > 1 && 'до ' + option.maxQuantity + ' раз']
    .filter(Boolean).join(' · ');

  function choose(id: string) {
    if (id === NO_WRITEOFF) {
      onChange({ ingredientId: null, amount: 0, unit: undefined, replacesIngredientId: null });
      return;
    }
    const next = ingredientsById.get(id);
    if (!next) return;
    const previousName = ingredient?.name;
    onChange({ ingredientId: id, unit: next.displayUnit,
      amount: option.ingredientId ? undefined : option.amount || undefined,
      ...((!option.name.trim() || option.name === previousName) && { name: next.name }),
      ...(id === option.replacesIngredientId && { replacesIngredientId: null }) });
  }

  return <tr {...drag.row} className={'group/row ' + (drag.over ? 'bg-primary/5' : '')}>
    <td className="relative">
      <span {...drag.handle} aria-hidden="true" title="Перетащите, чтобы изменить порядок"
        className="absolute -left-4 top-1/2 hidden -translate-y-1/2 cursor-grab select-none text-text-light group-hover/row:md:block">⠿</span>
      <Select searchable ariaLabel={'Модификатор ' + (index + 1) + ' в наборе ' + groupName} placeholder="Выберите…"
        className="h-9 w-full" value={selectValue} disabled={disabled} options={choices} onChange={choose} />
    </td>
    <td>
      <input aria-label={'Наименование: ' + label} className="input h-9 w-full" maxLength={120} disabled={disabled}
        value={option.name} onChange={(event) => onChange({ name: event.target.value })} />
      {extras && <p className="mt-0.5 text-xs text-text-muted">{extras}</p>}
    </td>
    <td>
      {option.ingredientId !== undefined || option.name.trim() ? <MenuEntryPhoto thumb disabled={disabled} name={option.name}
        imageUrl={option.imageUrl ?? ''} loading={photoBusy} onBusy={setPhotoBusy}
        onImage={(imageUrl) => onChange({ imageUrl: imageUrl || null })} /> : null}
    </td>
    <td>
      {option.ingredientId ? <div className="flex items-center gap-1">
        <NumberCell label={'Брутто: ' + label} value={option.amount} disabled={disabled} className="w-20"
          invalid={!(Number(option.amount) > 0)} onChange={(amount) => onChange({ amount })} />
        {units.length > 1 ? <select aria-label={'Единица: ' + label} value={unit} disabled={disabled}
          className="w-10 shrink-0 cursor-pointer border-0 bg-transparent p-0 text-[13px] text-text-secondary"
          onChange={(event) => onChange({ unit: event.target.value })}>
          {units.map(({ value, label: text }) => <option key={value} value={value}>{text}</option>)}
        </select> : <span className="w-10 shrink-0 text-[13px] text-text-secondary">{unitLabel(unit)}</span>}
      </div> : null}
    </td>
    <td>
      {option.ingredientId !== undefined || option.name.trim()
        ? <NumberCell label={'Цена: ' + label} value={option.price} disabled={disabled} className="w-20" suffix="с"
          onChange={(price) => onChange({ price: price ?? 0 })} /> : null}
    </td>
    {showCosts && <td className="whitespace-nowrap text-right text-[15px] tabular-nums">
      {option.ingredientId ? cost == null ? <span className="text-xs text-text-muted">—</span> : money(cost) : null}
    </td>}
    <td className="whitespace-nowrap text-right">
      {option.ingredientId !== undefined && <button type="button" className="recipe-remove !w-6 !text-lg" disabled={disabled}
        aria-label={'Настройки: ' + label} title="Замена и количество" onClick={onSettings}>⋯</button>}
      <button type="button" className="recipe-remove" disabled={disabled} aria-label={'Удалить ' + label}
        title="Удалить модификатор" onClick={onRemove}>×</button>
    </td>
  </tr>;
}

type DragProps = {
  over: boolean;
  row: Pick<HTMLAttributes<HTMLTableRowElement>, 'onDragOver' | 'onDrop' | 'onDragLeave' | 'draggable' | 'onDragStart' | 'onDragEnd'>;
  handle: Pick<HTMLAttributes<HTMLSpanElement>, 'onMouseDown'>;
};

/** Rows reorder by dragging the handle, as in Poster. */
function useRowDrag(onMove: (from: number, to: number) => void, disabled: boolean) {
  const dragged = useRef<number | null>(null);
  const [armed, setArmed] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  return (index: number): DragProps => ({
    over: over === index && dragged.current !== null && dragged.current !== index,
    handle: { onMouseDown: () => { if (!disabled) setArmed(index); } },
    row: {
      draggable: armed === index,
      onDragStart: () => { dragged.current = index; },
      onDragEnd: () => { dragged.current = null; setArmed(null); setOver(null); },
      onDragOver: (event) => { if (dragged.current === null) return; event.preventDefault(); setOver(index); },
      onDragLeave: () => setOver((current) => current === index ? null : current),
      onDrop: (event) => {
        event.preventDefault();
        if (dragged.current !== null && dragged.current !== index) onMove(dragged.current, index);
        dragged.current = null;
        setArmed(null);
        setOver(null);
      },
    },
  });
}

function SetHeader({ name, label, onEdit, disabled }: { name: string; label: string; onEdit: () => void; disabled: boolean }) {
  return <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 pt-2">
    <h4 className="break-words text-[17px] font-semibold text-text-primary">{name}</h4>
    <span className="text-[15px] text-text-secondary">({label})</span>
    <button type="button" className="recipe-link !text-[15px]" disabled={disabled} onClick={onEdit}>Редактировать</button>
  </div>;
}

function PortionRows({ set, disabled, onEdit }: { set: PortionSet; disabled: boolean; onEdit: () => void }) {
  const drag = useRowDrag(set.onMove, disabled);
  return <div className="py-3">
    <SetHeader name={set.name || DEFAULT_PORTION_SET_NAME} label="Выбор одного вида из нескольких" onEdit={onEdit} disabled={disabled} />
    <table className="recipe-composition mt-2 w-full text-sm md:table-fixed">
      <thead><tr>
        <th scope="col">Наименование</th>
        <th scope="col" className="w-40">Цена</th>
        <th scope="col" className="w-48">Техкарта</th>
        <th scope="col" className="w-10"><span className="sr-only">Удалить</span></th>
      </tr></thead>
      <tbody>
        {set.rows.map((row, index) => {
          const label = row.name || 'вариант ' + (index + 1);
          const price = row.price.trim() === '' ? undefined : Number(row.price.replace(',', '.'));
          return <tr key={row.key} {...drag(index).row} className={'group/row ' + (drag(index).over ? 'bg-primary/5' : '')}>
            <td className="relative">
              <span {...drag(index).handle} aria-hidden="true" title="Перетащите, чтобы изменить порядок"
                className="absolute -left-4 top-1/2 hidden -translate-y-1/2 cursor-grab select-none text-text-light group-hover/row:md:block">⠿</span>
              <input aria-label={'Наименование варианта ' + (index + 1)} className="input h-9 w-full" maxLength={80} disabled={disabled}
                placeholder="Например, 0,3 л" value={row.name} onChange={(event) => set.onChange(row.key, { name: event.target.value })} />
            </td>
            <td>
              <NumberCell label={'Цена: ' + label} value={price} disabled={disabled} className="w-24" suffix="с"
                invalid={!(Number(price) > 0)} onChange={(value) => set.onChange(row.key, { price: value == null ? '' : String(value) })} />
            </td>
            <td>
              <button type="button" className="recipe-link !text-[13px]" disabled={disabled} onClick={() => set.onRecipe(row.key)}>
                {row.ownRecipe ? 'Своя техкарта' : 'Общий состав'}
              </button>
            </td>
            <td className="text-right">
              <button type="button" className="recipe-remove" disabled={disabled} aria-label={'Удалить ' + label}
                title="Удалить вариант" onClick={() => set.onRemove(row.key)}>×</button>
            </td>
          </tr>;
        })}
      </tbody>
    </table>
    {set.canAdd && <button type="button" className="recipe-link mt-1 inline-flex min-h-9 items-center gap-1" disabled={disabled}
      onClick={() => set.onAdd()}>
      <span aria-hidden="true">+</span>Добавить вариант в набор «{set.name || DEFAULT_PORTION_SET_NAME}»
    </button>}
  </div>;
}

function GroupRows({ group, index, ingredients, ingredientsById, showCosts, disabled, onEdit, onChange, onSettings }: {
  group: ModifierDraftGroup; index: number; ingredients: readonly Ingredient[]; ingredientsById: Map<string, Ingredient>;
  showCosts: boolean; disabled: boolean; onEdit: () => void;
  onChange: (value: Partial<ModifierDraftGroup>) => void; onSettings: (optionIndex: number) => void;
}) {
  const vat = useVatEnabled();
  const multiple = !isSingleChoice(group);
  const drag = useRowDrag((from, to) => {
    const options = [...group.options];
    const [moved] = options.splice(from, 1);
    options.splice(to, 0, moved);
    onChange({ options });
  }, disabled);
  return <div className="py-3">
    <SetHeader name={group.name} label={selectionLabel(group)} onEdit={onEdit} disabled={disabled} />
    {group.options.length > 0 && <div className="md:overflow-x-auto">
      <table className="recipe-composition mt-2 w-full min-w-[760px] text-sm md:table-fixed">
        <thead><tr>
          <th scope="col" className="w-[24%]">Модификатор</th>
          <th scope="col">Наименование</th>
          <th scope="col" className="w-20">Фото</th>
          <th scope="col" className="w-32">Брутто</th>
          <th scope="col" className="w-32">Цена</th>
          {showCosts && <th scope="col" className="w-36 !text-right">
            {vat ? 'Себестоимость без НДС' : 'Себестоимость'} <span className="cursor-help text-primary"
              data-tooltip={vat ? 'Брутто модификатора по средней цене склада, без НДС' : 'Брутто модификатора по средней цене склада'}>ⓘ</span>
          </th>}
          <th scope="col" className="w-16"><span className="sr-only">Действия</span></th>
        </tr></thead>
        <tbody>
          {group.options.map((option, optionIndex) => <OptionRow key={option.id ?? option.key ?? optionIndex}
            option={option} index={optionIndex} groupName={group.name} multiple={multiple}
            ingredients={ingredients} ingredientsById={ingredientsById} showCosts={showCosts} disabled={disabled}
            drag={drag(optionIndex)} onSettings={() => onSettings(optionIndex)}
            onChange={(value) => onChange({ options: group.options.map((item, position) => position === optionIndex ? { ...item, ...value } : item) })}
            onRemove={() => onChange({ options: group.options.filter((_, position) => position !== optionIndex) })} />)}
        </tbody>
      </table>
    </div>}
    <button type="button" className="recipe-link mt-1 inline-flex min-h-9 items-center gap-1"
      disabled={disabled || group.options.length >= 100} data-group-index={index}
      onClick={() => onChange({ options: [...group.options, emptyOption(multiple, group.maxSelections)] })}>
      <span aria-hidden="true">+</span>Добавить модификатор в набор «{group.name}»
    </button>
  </div>;
}

export function ModifierDraftFields({
  value,
  onChange,
  recipeIngredientIds = [],
  portions,
  canEditGroups = true,
  showCosts = true,
  disabled = false,
}: {
  value: ModifierDraft;
  onChange: (value: ModifierDraft) => void;
  recipeIngredientIds?: readonly string[];
  /** Portion variants of the tech card, shown first as a «Только один» set. */
  portions?: PortionSet;
  canEditGroups?: boolean;
  showCosts?: boolean;
  disabled?: boolean;
}) {
  const [dialog, setDialog] = useState<GroupDialog | null>(null);
  const [settings, setSettings] = useState<{ group: number; option: number } | null>(null);
  const [editingExclusions, setEditingExclusions] = useState(false);
  const dialogTrigger = useRef<HTMLButtonElement | null>(null);
  const ingredientsQuery = useIngredients('', undefined, canEditGroups);
  const library = useModifierLibrary(canEditGroups && dialog?.mode === 'new');
  const ingredients = ingredientsQuery.data ?? [];
  const ingredientsById = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const recipeIds = [...new Set(recipeIngredientIds.filter(Boolean))];
  const allowlist = value.excludableIngredientIds;
  const eligible = allowlist == null ? recipeIds : recipeIds.filter((id) => allowlist.includes(id));
  const exclusionOptions = recipeIds.map((id) => ({ id, name: ingredientsById.get(id)?.name ?? '' }));
  const hasPortions = !!portions?.rows.length;

  function group(index: number, patch: Partial<ModifierDraftGroup>) {
    onChange({ ...value, groups: value.groups.map((item, i) => (i === index ? { ...item, ...patch } : item)) });
  }
  function closeDialog() {
    setDialog(null);
    dialogTrigger.current?.focus({ preventScroll: true });
  }
  function saveGroup(next: GroupSettings, extra: { copyFrom?: LibraryGroup; portions: boolean }) {
    if (!dialog) return;
    if (dialog.mode === 'portions') portions?.onName(next.name);
    else if (dialog.mode === 'group') {
      const current = value.groups[dialog.index];
      // Switching to «Только один» keeps each modifier once, as Poster does.
      group(dialog.index, { ...next, ...(isSingleChoice(next) && !isSingleChoice(current)
        && { options: current.options.map((option) => ({ ...option, maxQuantity: 1 })) }) });
    } else if ((extra.portions || !canEditGroups) && portions) {
      portions.onName(next.name);
      portions.onAdd(2);
    } else {
      const options = extra.copyFrom?.options.map((option) => ({ ...option, key: rowKey() }))
        ?? [emptyOption(!isSingleChoice(next), next.maxSelections), emptyOption(!isSingleChoice(next), next.maxSelections)];
      onChange({ ...value, groups: [...value.groups, { ...next, key: rowKey(), options }] });
    }
    closeDialog();
  }
  const editedGroup = dialog?.mode === 'group' ? value.groups[dialog.index] : undefined;
  const settingsGroup = settings ? value.groups[settings.group] : undefined;
  const settingsOption = settings && settingsGroup?.options[settings.option];

  return (
    <section>
      <h3 className="recipe-section-title">Модификаторы</h3>
      <p className="recipe-section-subtitle">Выбор среди разновидностей или возможность добавить дополнительные ингредиенты</p>
      <div className="recipe-panel recipe-panel-divided">
        {portions && hasPortions && <PortionRows set={portions} disabled={disabled}
          onEdit={() => setDialog({ mode: 'portions' })} />}
        {canEditGroups && value.groups.map((item, index) => <GroupRows key={item.id ?? item.key ?? index} group={item} index={index}
          ingredients={ingredients} ingredientsById={ingredientsById} showCosts={showCosts} disabled={disabled}
          onEdit={() => setDialog({ mode: 'group', index })} onChange={(patch) => group(index, patch)}
          onSettings={(option) => setSettings({ group: index, option })} />)}
        <div className="py-3">
          <button type="button" className="recipe-link inline-flex min-h-9 items-center gap-1 !text-[15px]"
            disabled={disabled || (!canEditGroups && (hasPortions || !portions?.canAdd)) || value.groups.length >= 30}
            onClick={(event) => {
              dialogTrigger.current = event.currentTarget;
              setDialog({ mode: 'new' });
            }}>
            <span aria-hidden="true">+</span>Добавить набор модификаторов…
          </button>
        </div>
        {canEditGroups && <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3 text-[13px]">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" disabled={disabled} checked={value.allowIngredientExclusions}
              onChange={(event) => onChange({
                ...value,
                allowIngredientExclusions: event.target.checked,
                excludableIngredientIds: event.target.checked ? value.excludableIngredientIds ?? [] : value.excludableIngredientIds,
              })} />
            Разрешить убрать ингредиент из порции
          </label>
          {value.allowIngredientExclusions && <button type="button" className="recipe-link min-h-8"
            disabled={disabled || !recipeIds.length || ingredientsQuery.isPending}
            onClick={(event) => { dialogTrigger.current = event.currentTarget; setEditingExclusions(true); }}>
            Выбрать ингредиенты · {eligible.length}
          </button>}
        </div>}
      </div>
      {dialog && createPortal(<ModifierGroupDialog
        group={dialog.mode === 'portions' ? { name: portions?.name || DEFAULT_PORTION_SET_NAME, minSelections: 1, maxSelections: 1 } : editedGroup}
        portions={dialog.mode === 'portions'}
        allowPortions={!!portions?.canAdd && !hasPortions && (dialog.mode === 'new')}
        library={dialog.mode === 'new' && canEditGroups ? library.data ?? [] : []}
        onClose={closeDialog} onSave={saveGroup}
        onRemove={dialog.mode === 'portions' ? () => { portions?.onRemoveAll(); closeDialog(); }
          : dialog.mode === 'group' ? () => {
            onChange({ ...value, groups: value.groups.filter((_, i) => i !== dialog.index) });
            closeDialog();
          } : undefined} />, document.body)}
      {settings && settingsGroup && settingsOption && createPortal(<OptionSettingsDialog option={settingsOption}
        multiple={!isSingleChoice(settingsGroup)} targets={exclusionOptions} onClose={() => setSettings(null)}
        onSave={(patch) => {
          group(settings.group, { options: settingsGroup.options.map((item, i) => i === settings.option ? { ...item, ...patch } : item) });
          setSettings(null);
        }} />, document.body)}
      {editingExclusions && createPortal(<ExclusionDialog options={exclusionOptions} selectedIds={eligible}
        onClose={() => { setEditingExclusions(false); dialogTrigger.current?.focus({ preventScroll: true }); }}
        onSave={(excludableIngredientIds) => {
          onChange({ ...value, excludableIngredientIds });
          setEditingExclusions(false);
          dialogTrigger.current?.focus({ preventScroll: true });
        }} />, document.body)}
    </section>
  );
}

function ExclusionDialog({ options, selectedIds, onClose, onSave }: {
  options: readonly { id: string; name: string }[];
  selectedIds: readonly string[];
  onClose: () => void;
  onSave: (ids: string[]) => void;
}) {
  const [selected, setSelected] = useState(selectedIds);
  return <Modal open manageFocus title="Что можно убрать из порции" onClose={onClose} panelClassName="max-w-md"
    footer={<div className="flex flex-wrap justify-end gap-2">
      <button type="button" className="btn-secondary btn-md" onClick={onClose}>Отмена</button>
      <button type="button" className="btn-primary btn-md" onClick={() => onSave(options.filter(({ id }) => selected.includes(id)).map(({ id }) => id))}>
        Применить
      </button>
    </div>}>
    <fieldset className="space-y-2.5 py-1">
      <legend className="sr-only">Разрешённые исключения</legend>
      <p className="text-sm text-text-muted">Исключение ингредиента не меняет цену блюда.</p>
      {options.map(({ id, name }) => <label key={id} className="flex min-h-9 items-center gap-2 text-sm">
        <input type="checkbox" checked={selected.includes(id)} disabled={!name && !selected.includes(id)}
          onChange={(event) => setSelected((current) => event.target.checked ? [...current, id] : current.filter((entry) => entry !== id))} />
        {name || 'Недоступная позиция'}
      </label>)}
    </fieldset>
  </Modal>;
}
