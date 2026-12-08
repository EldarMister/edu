import { useVatEnabled } from '@/features/settings/api';
import { useId, useRef, useState, type FormEvent, type HTMLAttributes, type MouseEventHandler, type ReactNode } from 'react';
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
        const number = Number(next.replace(',', '.'));
        onChange(next !== '' && Number.isFinite(number) ? number : undefined);
      }} />
    {suffix && <span className="shrink-0 text-[13px] text-text-secondary">{suffix}</span>}
  </div>;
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
    && (single || !minOn || min.trim() !== '')
    && (maxSelections === null || (Number.isInteger(maxSelections) && maxSelections >= Math.max(1, minSelections) && maxSelections <= 100));
  const canSave = !!name.trim() && validRange;
  const title = portions
    ? editing ? 'Редактирование набора порций' : 'Добавление набора порций'
    : editing ? 'Редактирование набора модификаторов' : 'Добавление набора модификаторов';
  const limits = [
    { label: 'Установить минимум', enabled: minOn, setEnabled: setMinOn, value: min, setValue: setMin, floor: 0 },
    { label: 'Установить максимум', enabled: maxOn, setEnabled: setMaxOn, value: max, setValue: setMax, floor: 1 },
  ];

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

  const choice = (checked: boolean, label: string, description: string, onSelect: () => void, children?: ReactNode) =>
    <div className={`rounded-xl border px-3 py-3 ${checked ? 'border-primary bg-primary/5' : 'border-border'}`}>
      <label className="flex cursor-pointer gap-3">
        <input type="radio" name={formId + '-mode'} className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={checked}
          onChange={onSelect} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-text-primary">{label}</span>
          <span className="mt-1 block text-xs leading-5 text-text-secondary">{description}</span>
        </span>
      </label>
      {children}
    </div>;

  return <Modal open manageFocus panelClassName="max-w-xl" onClose={onClose} title={title}
    footer={<div className="flex flex-wrap items-center gap-2">
      <button type="submit" form={formId} className="btn-primary btn-md min-w-28 font-semibold" disabled={!canSave}>
        {editing ? 'Сохранить' : 'Добавить'}
      </button>
      <button type="button" className="btn-secondary btn-md" onClick={onClose}>Отменить</button>
      {onRemove && <button type="button" className="btn-ghost btn-md ml-auto text-danger" onClick={onRemove}>Удалить набор</button>}
    </div>}>
    <form id={formId} onSubmit={submit}>
      {!editing && library.length > 0 && <div className="mb-4">
        <Select searchable ariaLabel="Копировать набор из техкарты" className="h-11 w-full" value={sourceId} onChange={pickSource}
          options={[{ value: '', label: 'Создать новый набор' },
            ...library.map((item) => ({ value: item.id, label: 'Копия: ' + item.name + ' · ' + item.dishName }))]} />
      </div>}
      <input className="input h-11 w-full" data-dialog-initial-focus required maxLength={120} value={name}
        aria-label="Название набора" placeholder="Название набора" onChange={(event) => setName(event.target.value)} />
      {portions ? <p className="mt-3 text-sm text-text-secondary">Для блюда выбирают одну порцию. У каждой порции своя цена.</p>
      : <fieldset className="mt-4 space-y-2.5">
        <legend className="mb-2 text-sm font-medium text-text-primary">Правило выбора на кассе</legend>
        {choice(single, 'Только один', 'Кассир выбирает один обязательный вариант.',
          () => setSingle(true),
          allowPortions && single && !editing && !copyFrom && <label className="ml-7 mt-3 flex items-start gap-2 text-[13px] text-text-secondary">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={asPortions}
              onChange={(event) => setAsPortions(event.target.checked)} />
            <span>Варианты порции с отдельными ценами. Состав можно настроить для каждой.</span>
          </label>)}
        {choice(!single, 'Несколько', 'Без минимума набор можно пропустить.',
          () => setSingle(false), !single && <div className="ml-7 mt-3 grid gap-2">
            {limits.map(({ label, enabled, setEnabled, value, setValue, floor }) =>
              <div key={label} className="flex items-center gap-3">
                <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={enabled}
                    onChange={(event) => setEnabled(event.target.checked)} />
                  {label}
                </label>
                <input aria-label={label.replace('Установить ', '')} type="number" min={floor} max={100} step={1}
                  className="input h-9 w-16 px-2 text-center tabular-nums" disabled={!enabled} value={value}
                  onChange={(event) => setValue(event.target.value)} />
              </div>)}
          </div>)}
        {!validRange && <p role="alert" className="text-sm text-danger">Минимум от 0 до 100, максимум от 1 до 100 и не меньше минимума.</p>}
      </fieldset>}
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

function OptionRow({ option, index, count, groupName, multiple, ingredients, ingredientsById, showCosts, disabled, onChange, onRemove, onSettings, onMove, drag }: {
  option: ModifierDraftOption; index: number; count: number; groupName: string; multiple: boolean;
  ingredients: readonly Ingredient[]; ingredientsById: Map<string, Ingredient>;
  showCosts: boolean; disabled: boolean;
  onChange: (value: Partial<ModifierDraftOption>) => void; onRemove: () => void; onSettings: () => void;
  onMove: (from: number, to: number) => void;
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

  return <tr {...drag.row} className={drag.over ? 'bg-primary/5' : undefined}>
    <td><RowOrder index={index} count={count} label={label} disabled={disabled} drag={drag} onMove={onMove} /></td>
    <td>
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
  row: Pick<HTMLAttributes<HTMLTableRowElement>, 'onDragOver' | 'onDrop' | 'onDragLeave'>;
  handle: Pick<HTMLAttributes<HTMLSpanElement>, 'draggable' | 'onDragStart' | 'onDragEnd'>;
};

function useRowDrag(onMove: (from: number, to: number) => void, disabled: boolean) {
  const dragged = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  function finish() {
    dragged.current = null;
    setOver(null);
  }
  return (index: number): DragProps => ({
    over: over === index && dragged.current !== null && dragged.current !== index,
    handle: {
      draggable: !disabled,
      onDragStart: (event) => {
        if (disabled) { event.preventDefault(); return; }
        dragged.current = index;
        event.dataTransfer.setData('text/plain', String(index));
        event.dataTransfer.effectAllowed = 'move';
      },
      onDragEnd: finish,
    },
    row: {
      onDragOver: (event) => {
        if (disabled || dragged.current === null) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setOver(index);
      },
      onDragLeave: () => setOver((current) => current === index ? null : current),
      onDrop: (event) => {
        if (disabled || dragged.current === null) return;
        event.preventDefault();
        if (dragged.current !== index) onMove(dragged.current, index);
        finish();
      },
    },
  });
}

function RowOrder({ index, count, label, disabled, drag, onMove }: {
  index: number; count: number; label: string; disabled: boolean; drag: DragProps; onMove: (from: number, to: number) => void;
}) {
  if (count < 2) return null;
  const buttonClass = 'grid h-9 w-7 place-items-center rounded-md text-text-secondary enabled:hover:bg-background disabled:opacity-40';
  return <div className="flex items-center">
    <span {...drag.handle} aria-hidden="true" title="Перетащите, чтобы изменить порядок"
      className={`hidden w-4 select-none text-text-light md:inline-block ${disabled ? '' : 'cursor-grab'}`}>⠿</span>
    <button type="button" className={buttonClass} disabled={disabled || index === 0}
      aria-label={`Переместить «${label}» выше`} onClick={() => onMove(index, index - 1)}>↑</button>
    <button type="button" className={buttonClass} disabled={disabled || index === count - 1}
      aria-label={`Переместить «${label}» ниже`} onClick={() => onMove(index, index + 1)}>↓</button>
  </div>;
}

const setTable = 'w-full table-fixed text-sm [&_th]:bg-background/50 [&_th]:px-2.5 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-xs [&_th]:font-medium [&_th]:text-text-secondary [&_td]:px-2.5 [&_td]:py-2 [&_td]:align-middle';
const tableScroll = 'overflow-x-auto overscroll-x-contain focus-visible:-outline-offset-2 focus-visible:outline-primary';

function SetHeader({ name, label, onEdit, disabled }: { name: string; label: string; onEdit: MouseEventHandler<HTMLButtonElement>; disabled: boolean }) {
  return <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3">
    <div className="min-w-0">
      <h4 className="text-base font-semibold text-text-primary [overflow-wrap:anywhere]">{name}</h4>
      <p className="mt-0.5 text-xs text-text-secondary">{label}</p>
    </div>
    <button type="button" className="btn-secondary btn-md" aria-label={`Редактировать набор «${name}»`}
      disabled={disabled} onClick={onEdit}>Редактировать</button>
  </div>;
}

function PortionRows({ set, disabled, onEdit }: { set: PortionSet; disabled: boolean; onEdit: MouseEventHandler<HTMLButtonElement> }) {
  const drag = useRowDrag(set.onMove, disabled);
  const name = set.name || DEFAULT_PORTION_SET_NAME;
  return <section className="min-w-0 rounded-xl border border-border bg-card">
    <SetHeader name={name} label="Порции · один обязательный вариант" onEdit={onEdit} disabled={disabled} />
    <div role="region" aria-label={`Варианты порций «${name}»`} tabIndex={0} className={tableScroll}>
    <table className={`${setTable} min-w-[620px]`}>
      <thead><tr>
        <th scope="col" className="w-[96px]"><span className="sr-only">Порядок</span></th>
        <th scope="col">Наименование</th>
        <th scope="col" className="w-36">Цена</th>
        <th scope="col" className="w-36">Техкарта</th>
        <th scope="col" className="w-12"><span className="sr-only">Удалить</span></th>
      </tr></thead>
      <tbody className="divide-y divide-border">
        {set.rows.map((row, index) => {
          const label = row.name || 'вариант ' + (index + 1);
          const price = row.price.trim() === '' ? undefined : Number(row.price.replace(',', '.'));
          const order = drag(index);
          return <tr key={row.key} {...order.row} className={order.over ? 'bg-primary/5' : undefined}>
            <td><RowOrder index={index} count={set.rows.length} label={label} disabled={disabled} drag={order} onMove={set.onMove} /></td>
            <td>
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
    </div>
    {set.canAdd && <div className="border-t border-border px-4 py-2.5">
      <button type="button" className="btn-secondary btn-md" disabled={disabled}
        aria-label={`Добавить вариант в набор «${name}»`} onClick={() => set.onAdd()}>Добавить порцию</button>
    </div>}
  </section>;
}

function GroupRows({ group, index, ingredients, ingredientsById, showCosts, disabled, onEdit, onChange, onSettings }: {
  group: ModifierDraftGroup; index: number; ingredients: readonly Ingredient[]; ingredientsById: Map<string, Ingredient>;
  showCosts: boolean; disabled: boolean; onEdit: MouseEventHandler<HTMLButtonElement>;
  onChange: (value: Partial<ModifierDraftGroup>) => void; onSettings: (optionIndex: number) => void;
}) {
  const vat = useVatEnabled();
  const multiple = !isSingleChoice(group);
  function move(from: number, to: number) {
    const options = [...group.options];
    const [moved] = options.splice(from, 1);
    options.splice(to, 0, moved);
    onChange({ options });
  }
  const drag = useRowDrag(move, disabled);
  const summary = isSingleChoice(group) ? 'Один обязательный вариант'
    : group.minSelections > 0 ? selectionLabel(group)
      : group.maxSelections === 1 ? 'Можно пропустить или выбрать один вариант'
        : group.maxSelections != null ? `Необязательный выбор · до ${group.maxSelections}` : 'Необязательный выбор нескольких вариантов';
  return <section className="min-w-0 rounded-xl border border-border bg-card">
    <SetHeader name={group.name} label={summary} onEdit={onEdit} disabled={disabled} />
    {group.options.length > 0 ? <div role="region" aria-label={`Модификаторы набора «${group.name}»`} tabIndex={0} className={tableScroll}>
      <table className={`${setTable} ${showCosts ? 'min-w-[1030px]' : 'min-w-[880px]'}`}>
        <thead><tr>
          <th scope="col" className="w-[96px]"><span className="sr-only">Порядок</span></th>
          <th scope="col" className="w-52">Складская позиция</th>
          <th scope="col">Наименование</th>
          <th scope="col" className="w-[72px]">Фото</th>
          <th scope="col" className="w-[144px]">Брутто</th>
          <th scope="col" className="w-32">Доплата</th>
          {showCosts && <th scope="col" className="w-[150px] !text-right">
            {vat ? 'Учётная себестоимость' : 'Себестоимость'} <span className="cursor-help text-primary"
              data-tooltip="Брутто модификатора по средней цене склада">ⓘ</span>
          </th>}
          <th scope="col" className="w-20"><span className="sr-only">Действия</span></th>
        </tr></thead>
        <tbody className="divide-y divide-border">
          {group.options.map((option, optionIndex) => <OptionRow key={option.id ?? option.key ?? optionIndex}
            option={option} index={optionIndex} count={group.options.length} groupName={group.name} multiple={multiple}
            ingredients={ingredients} ingredientsById={ingredientsById} showCosts={showCosts} disabled={disabled}
            drag={drag(optionIndex)} onMove={move} onSettings={() => onSettings(optionIndex)}
            onChange={(value) => onChange({ options: group.options.map((item, position) => position === optionIndex ? { ...item, ...value } : item) })}
            onRemove={() => onChange({ options: group.options.filter((_, position) => position !== optionIndex) })} />)}
        </tbody>
      </table>
    </div> : <p className="px-4 py-3 text-sm text-text-muted">В наборе пока нет модификаторов.</p>}
    <div className="border-t border-border px-4 py-2.5">
      <button type="button" className="btn-secondary btn-md"
        disabled={disabled || group.options.length >= 100} data-group-index={index}
        aria-label={`Добавить модификатор в набор «${group.name}»`}
        onClick={() => onChange({ options: [...group.options, emptyOption(multiple, group.maxSelections)] })}>
        Добавить модификатор
      </button>
    </div>
  </section>;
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
  function openDialog(trigger: HTMLButtonElement, next: GroupDialog) {
    dialogTrigger.current = trigger;
    setDialog(next);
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
      <div className="mt-3 min-w-0 space-y-3">
        {portions && hasPortions && <PortionRows set={portions} disabled={disabled}
          onEdit={(event) => openDialog(event.currentTarget, { mode: 'portions' })} />}
        {canEditGroups && value.groups.map((item, index) => <GroupRows key={item.id ?? item.key ?? index} group={item} index={index}
          ingredients={ingredients} ingredientsById={ingredientsById} showCosts={showCosts} disabled={disabled}
          onEdit={(event) => openDialog(event.currentTarget, { mode: 'group', index })} onChange={(patch) => group(index, patch)}
          onSettings={(option) => setSettings({ group: index, option })} />)}
        <div>
          <button type="button" className="btn-secondary btn-md"
            disabled={disabled || (!canEditGroups && (hasPortions || !portions?.canAdd)) || value.groups.length >= 30}
            onClick={(event) => openDialog(event.currentTarget, { mode: 'new' })}>
            {canEditGroups ? 'Добавить набор модификаторов' : 'Добавить набор порций'}
          </button>
        </div>
        {canEditGroups && <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-border bg-card px-4 py-2.5 text-[13px]">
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
        portions={dialog.mode === 'portions' || !canEditGroups}
        allowPortions={canEditGroups && !!portions?.canAdd && !hasPortions && (dialog.mode === 'new')}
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
