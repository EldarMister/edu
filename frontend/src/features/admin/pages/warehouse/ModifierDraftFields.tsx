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
import { unitConversionFactor, unitLabel, unitLabelOptions, unitsForType, type UnitCode } from './units';
import { isSingleChoice, modifierDraftError, modifierPayload, selectionLabel, withOptionSettings,
  type GroupSettings, type ModifierDraft, type ModifierDraftGroup, type ModifierDraftOption } from './modifier-draft';
import './modifier-poster-layout.css';

export { modifierDraftError, modifierPayload };
export type { ModifierDraft, ModifierDraftGroup, ModifierDraftOption };

/** Portion variants, shown as the first «Только один» set like in Poster; they keep their own price and tech card. */
export interface PortionDraft {
  key: string;
  name: string;
  price: string;
  unit: string;
}
export type PortionRecipeMode = 'common' | 'own' | 'stock';
export interface PortionSet {
  name: string;
  rows: readonly PortionDraft[];
  /** No new portions: weighted tech cards, sets. */
  canAdd: boolean;
  onName: (name: string) => void;
  onAdd: (count?: number) => void;
  onChange: (key: string, value: Partial<Pick<PortionDraft, 'name' | 'price' | 'unit'>>) => void;
  onRemove: (key: string) => void;
  onRemoveAll: () => void;
  onMove: (from: number, to: number) => void;
  recipeMode: (key: string) => PortionRecipeMode;
  /** Opens the settings of a portion whose composition is not edited on the page: a stock binding. */
  onRecipe: (key: string) => void;
  /** Switches a portion between the common composition and its own tech card, right in the row. */
  onRecipeMode?: (key: string, mode: 'common' | 'own') => void;
  recipeOpen?: (key: string) => boolean;
  onRecipeToggle?: (key: string) => void;
  /** The own tech card of a portion; it is shown under the list while the portion is unfolded. */
  recipePanel?: (key: string) => ReactNode;
}

export const portionRecipeId = (key: string) => 'portion-recipe-' + key;

type LibraryGroup = ModifierDraftGroup & { id: string; version: number };
type GroupDialog = { mode: 'new' } | { mode: 'group'; index: number } | { mode: 'portions' };
type IngredientTarget = { id: string; name: string };
type ModifierDishTarget = { id: string; name: string; kind: 'dish' | 'goods'; unit: 'pcs'; unitCost?: number | null };

const NO_WRITEOFF = '__none';
const catalogOption = (id: string) => 'menu:' + id;
export const DEFAULT_PORTION_SET_NAME = 'Варианты порций';

function rowKey() {
  return crypto.randomUUID();
}

function emptyOption(multiple: boolean, maxSelections?: number | null): ModifierDraftOption {
  // In Poster a topping of a «Несколько» set can be taken several times within the set's range.
  return { key: rowKey(), name: '', price: 0, maxQuantity: multiple ? Math.min(100, maxSelections ?? 100) : 1 };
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

function useModifierDishTargets(enabled: boolean, costIds: string) {
  return useQuery({
    queryKey: ['admin', 'warehouse', 'modifier-dishes', costIds],
    queryFn: async () => (await api.get<ModifierDishTarget[]>('/admin/warehouse/dishes/modifier-dishes', {
      params: { costIds: costIds || undefined },
    })).data,
    enabled,
    placeholderData: (previous) => previous,
    staleTime: 60_000,
  });
}

function OtherGroupUses({ group, dishId }: { group: ModifierDraftGroup; dishId?: string }) {
  const titles = group.usedBy?.filter(({ id }) => id !== dishId).map(({ name }) => `«${name}»`) ?? [];
  return titles.length > 0 ? <p className="poster-modifier-uses">
    Ещё используется в {titles.join(', ')}. Изменения набора применяются во всех перечисленных тех. картах.
  </p> : null;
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

function ChoicePreview({ multiple = false }: { multiple?: boolean }) {
  return multiple
    ? <span className="poster-modifier-preview poster-modifier-preview-multiple" aria-hidden="true">
      <span className="modifier-preview-mushroom"><i>2</i></span>
      <span className="modifier-preview-cheese"><i>1</i></span>
      <span className="modifier-preview-tomato" />
    </span>
    : <span className="poster-modifier-preview poster-modifier-preview-single" aria-hidden="true">
      <span>S</span><span>M</span><span>L</span>
    </span>;
}

function ModifierGroupDialog({ group, portions, dishId, library, attachedGroupIds, libraryLoading, libraryError, onRetryLibrary,
  canCreateModifiers = true, onSavePortions, onClose, onSave, onRemove }: {
  group?: ModifierDraftGroup;
  /** Editing the portion set: always one of several. */
  portions?: boolean;
  dishId?: string;
  library: LibraryGroup[];
  attachedGroupIds: ReadonlySet<string | undefined>;
  libraryLoading?: boolean;
  libraryError?: boolean;
  onRetryLibrary?: () => void;
  canCreateModifiers?: boolean;
  onSavePortions?: (name: string) => void;
  onClose: () => void;
  onSave: (settings: GroupSettings, source?: { group: LibraryGroup; mode: 'link' | 'copy' }) => void;
  onRemove?: () => void;
}) {
  const formId = useId();
  const editing = !!group;
  const [chooseExisting, setChooseExisting] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [fullPrice, setFullPrice] = useState(!canCreateModifiers);
  const [name, setName] = useState(group?.name ?? '');
  const [single, setSingle] = useState(portions || !group || isSingleChoice(group));
  const [minOn, setMinOn] = useState(!!group && !isSingleChoice(group) && group.minSelections > 0);
  const [maxOn, setMaxOn] = useState(!!group && !isSingleChoice(group) && group.maxSelections != null);
  const [min, setMin] = useState(String(group && minOn ? group.minSelections : 1));
  const [max, setMax] = useState(String(group?.maxSelections != null && maxOn ? group.maxSelections : 10));
  const source = chooseExisting ? library.find(({ id }) => id === sourceId) : undefined;
  const alreadyAttached = !!source && attachedGroupIds.has(source.id);
  const minSelections = single ? 1 : minOn ? Number(min) : 0;
  const maxSelections = single ? 1 : maxOn ? Number(max) : null;
  const validRange = Number.isInteger(minSelections) && minSelections >= 0 && minSelections <= 100
    && (single || !minOn || min.trim() !== '')
    && (maxSelections === null || (Number.isInteger(maxSelections) && maxSelections >= Math.max(1, minSelections) && maxSelections <= 100));
  const canSave = !group?.attach && (chooseExisting ? !!source && !alreadyAttached : !!name.trim() && validRange);
  const baseTitle = editing ? 'Редактирование набора модификаторов' : 'Добавление набора модификаторов';
  const title = group?.name ? `${baseTitle} «${group.name}»` : baseTitle;
  const limits = [
    { label: 'Установить минимум', enabled: minOn, setEnabled: setMinOn, value: min, setValue: setMin, floor: 0 },
    { label: 'Установить максимум', enabled: maxOn, setEnabled: setMaxOn, value: max, setValue: setMax, floor: 1 },
  ];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!canSave) return;
    if (!chooseExisting && single && fullPrice && onSavePortions) {
      onSavePortions(name.trim());
      return;
    }
    onSave({ name: name.trim(), minSelections, maxSelections,
      selectionMode: single ? 'single' : 'multiple' }, source && { group: source, mode: 'link' });
  }

  function copySource() {
    if (!source) return;
    onSave({ name: source.name, minSelections: source.minSelections, maxSelections: source.maxSelections,
      selectionMode: source.selectionMode }, { group: source, mode: 'copy' });
  }

  const choice = (checked: boolean, multiple: boolean, label: string, description: string, example: string,
    onSelect: () => void, children?: ReactNode) =>
    <div className="poster-modifier-choice">
      <label className="poster-modifier-choice-label">
        <input type="radio" name={formId + '-mode'} checked={checked}
          onChange={onSelect} />
        <span className="poster-modifier-choice-copy">
          <strong>{label}</strong>
          <span>{description}<br />{example}</span>
        </span>
        <ChoicePreview multiple={multiple} />
      </label>
      {children}
    </div>;

  return <Modal open kind="screen" manageFocus panelClassName="poster-modifier-dialog" onClose={onClose} title={title}
    contentClassName="poster-modifier-dialog-content"
    footer={<div className="poster-modifier-dialog-buttons">
      {!group?.attach && <button type="submit" form={formId} className="poster-modifier-confirm" disabled={!canSave}>
        {editing ? 'Сохранить' : 'Добавить'}
      </button>}
      <button type="button" className="poster-modifier-cancel" onClick={onClose}>Отменить</button>
      {onRemove && <button type="button" className="poster-modifier-remove-set" onClick={onRemove}>
        Удалить набор из тех. карты
      </button>}
    </div>}>
    <form id={formId} onSubmit={submit}>
      {chooseExisting ? <div className="poster-modifier-existing">
        <Select searchable ariaLabel="Существующий набор модификаторов" className="poster-modifier-dialog-field w-full"
          placeholder="Выберите набор" value={sourceId} onChange={setSourceId}
          options={library.map((item) => ({
            value: item.id, label: [item.name, item.usedBy?.map(({ name }) => name).join(', ')].filter(Boolean).join(' · '),
          }))} />
        {source && <div>
          <p>{selectionLabel(source)}</p>
          <OtherGroupUses group={source} dishId={dishId} />
          {alreadyAttached && <p className="poster-modifier-uses">Этот набор уже добавлен в тех. карту.</p>}
          <button type="button" className="poster-modifier-dialog-link" onClick={copySource}>Создать отдельную копию</button>
        </div>}
      </div> : <input className="input poster-modifier-dialog-field w-full" data-dialog-initial-focus required maxLength={120}
        disabled={group?.attach} value={name} aria-label="Название набора" placeholder="Название набора"
        onChange={(event) => setName(event.target.value)} />}
      {!editing && !portions && library.length > 0 && <div className="poster-modifier-existing-toggle">
        <button type="button" className="poster-modifier-dialog-link" onClick={() => setChooseExisting((current) => !current)}>
          {chooseExisting ? 'Создать новый набор' : 'Выбрать существующий набор'}
        </button>
      </div>}
      {!editing && !portions && libraryLoading && <p role="status" className="poster-modifier-existing-toggle">Загружаем наборы…</p>}
      {!editing && !portions && libraryError && <div className="poster-modifier-existing-toggle" role="alert">
        <button type="button" className="poster-modifier-dialog-link" onClick={onRetryLibrary}>Повторить загрузку наборов</button>
      </div>}
      {group && <OtherGroupUses group={group} dishId={dishId} />}
      {portions ? <p className="mt-3 text-sm text-text-secondary">Только один вариант. Цена указана за порцию целиком.</p>
      : !chooseExisting && <fieldset className="poster-modifier-choices" disabled={group?.attach}>
        <legend>Сколько модификаторов можно выбрать одновременно:</legend>
        {choice(single, false, 'Только один', 'Выбор одного варианта из нескольких.', 'Например, диаметр пиццы.',
          () => setSingle(true), single && onSavePortions && <div className="poster-modifier-limits text-sm">
            {canCreateModifiers ? <label>
              <input type="checkbox" checked={fullPrice} onChange={(event) => setFullPrice(event.target.checked)} />
              У каждого варианта полная цена
            </label> : <p>У каждого варианта полная цена</p>}
          </div>)}
        {canCreateModifiers && choice(!single, true, 'Несколько', 'Любое количество в заданном диапазоне.', 'Например, добавки к пицце.',
          () => setSingle(false), !single && <div className="poster-modifier-limits">
            {limits.map(({ label, enabled, setEnabled, value, setValue, floor }) =>
              <div key={label}>
                <label>
                  <input type="checkbox" checked={enabled}
                    onChange={(event) => setEnabled(event.target.checked)} />
                  {label}
                </label>
                <input aria-label={label.replace('Установить ', '')} type="number" min={floor} max={100} step={1}
                  className="input poster-modifier-dialog-field w-16 px-2 text-center tabular-nums" disabled={!enabled} value={value}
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
  const [isDefault, setIsDefault] = useState(!!option.isDefault);
  const [isActive, setIsActive] = useState(option.isActive !== false);
  const count = Number(maxQuantity);
  const valid = !!replaces || (Number.isInteger(count) && count >= 1 && count <= 100);
  const options = targets.filter(({ id, name }) => id !== option.ingredientId && !!name).map(({ id, name }) => ({ value: id, label: name }));
  return <Modal open kind="sheet" manageFocus title={'Модификатор «' + (option.name || 'без названия') + '»'} onClose={onClose} panelClassName="max-w-md"
    footer={<div className="flex flex-wrap gap-2">
      <button type="button" className="btn-primary btn-md" disabled={!valid}
        onClick={() => onSave({ replacesIngredientId: replaces || null, maxQuantity: replaces ? 1 : count, isActive, isDefault: isActive && isDefault })}>Сохранить</button>
      <button type="button" className="btn-secondary btn-md" onClick={onClose}>Отменить</button>
    </div>}>
    <div className="space-y-4">
      <div className="space-y-3 text-sm">
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />
          <span>В продаже<span className="block text-xs text-text-muted">Снимите отметку, если модификатор временно закончился: он останется в наборе, но выбрать его будет нельзя.</span></span>
        </label>
        <label className={'flex items-start gap-2 ' + (isActive ? '' : 'opacity-50')}>
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" disabled={!isActive} checked={isActive && isDefault}
            onChange={(event) => setIsDefault(event.target.checked)} />
          <span>Выбран сразу<span className="block text-xs text-text-muted">Уже отмечен, когда официант или кассир открывает блюдо. Его можно заменить или снять.</span></span>
        </label>
      </div>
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

function OptionRow({ option, index, count, groupName, multiple, defaultMaxQuantity, ingredients, ingredientsById, dishes, dishesById,
  showCosts, vatRate, disabled, onChange, onRemove, onSettings, onMove, drag }: {
  option: ModifierDraftOption; index: number; count: number; groupName: string; multiple: boolean;
  /** How many times a modifier of this set can be taken by default; only another limit is spelled out in the row. */
  defaultMaxQuantity: number;
  ingredients: readonly Ingredient[]; ingredientsById: Map<string, Ingredient>;
  dishes: readonly ModifierDishTarget[]; dishesById: Map<string, ModifierDishTarget>;
  showCosts: boolean; vatRate?: number; disabled: boolean;
  onChange: (value: Partial<ModifierDraftOption>) => void; onRemove: () => void; onSettings: () => void;
  onMove: (from: number, to: number) => void;
  drag: DragProps;
}) {
  const [photoBusy, setPhotoBusy] = useState(false);
  const ingredient = option.ingredientId ? ingredientsById.get(option.ingredientId) : undefined;
  const dish = option.targetDishId ? dishesById.get(option.targetDishId) : undefined;
  const writesOff = !!(option.ingredientId || option.targetDishId);
  const configured = writesOff || option.ingredientId === null || !!option.name.trim();
  const unit = (option.unit ?? ingredient?.displayUnit ?? 'pcs') as UnitCode;
  const units = ingredient ? unitsForType(ingredient.unitType) : [];
  const cost = option.targetDishId ? dish?.unitCost != null && option.amount ? dish.unitCost * option.amount : null
    : optionCost(option, ingredient);
  const label = option.name || 'модификатор ' + (index + 1);
  const selectValue = option.targetDishId ? catalogOption(option.targetDishId)
    : option.ingredientId === undefined ? '' : option.ingredientId ?? NO_WRITEOFF;
  const choices = [
    { value: NO_WRITEOFF, label: 'Без списания' },
    ...ingredients.filter((item) => item.isActive || item.id === option.ingredientId)
      .map((item) => ({ value: item.id, label: item.name + ', ' + unitLabel(item.displayUnit) })),
    ...dishes.map((item) => ({ value: catalogOption(item.id), label: item.name + ', ' + unitLabel(item.unit) })),
    ...(option.ingredientId && !ingredient ? [{ value: option.ingredientId, label: 'Складская позиция недоступна' }] : []),
    ...(option.targetDishId && !dish ? [{ value: catalogOption(option.targetDishId), label: 'Позиция меню недоступна' }] : []),
  ];
  const maxQuantity = option.maxQuantity ?? 1;
  const hiddenFromSale = option.isActive === false;
  const extras = [hiddenFromSale ? 'не в продаже' : option.isDefault && 'выбран сразу', option.replacesIngredientId && 'замена',
    multiple && !option.replacesIngredientId && maxQuantity !== defaultMaxQuantity && (maxQuantity > 1 ? 'до ' + maxQuantity + ' раз' : 'один раз')]
    .filter(Boolean).join(' · ');

  function choose(id: string) {
    const target = id.startsWith('menu:') ? dishesById.get(id.slice('menu:'.length)) : undefined;
    const previousName = ingredient?.name ?? dish?.name;
    if (target) {
      onChange({ ingredientId: null, targetDishId: target.id, unit: target.unit, amount: 1, replacesIngredientId: null,
        ...((!option.name.trim() || option.name === previousName) && { name: target.name }) });
      return;
    }
    if (id === NO_WRITEOFF) {
      onChange({ ingredientId: null, ...(option.targetDishId && { targetDishId: null }), amount: 0,
        unit: undefined, replacesIngredientId: null });
      return;
    }
    const next = ingredientsById.get(id);
    if (!next) return;
    onChange({ ingredientId: id, ...(option.targetDishId && { targetDishId: null }), unit: next.displayUnit,
      amount: writesOff ? undefined : option.amount || undefined,
      ...((!option.name.trim() || option.name === previousName) && { name: next.name }),
      ...(id === option.replacesIngredientId && { replacesIngredientId: null }) });
  }

  return <tr {...drag.row} data-hidden={hiddenFromSale || undefined} className={drag.over ? 'modifier-row-drag-over' : undefined}>
    <td className="modifier-grip-cell">{!disabled && count > 1 && <span {...drag.handle} aria-hidden="true"
      className="modifier-grip" title="Перетащите, чтобы изменить порядок">⠿</span>}</td>
    <td>
      <Select searchable ariaLabel={'Модификатор ' + (index + 1) + ' в наборе ' + groupName} placeholder="Выберите…"
        className="h-9 w-full" value={selectValue} disabled={disabled} options={choices} onChange={choose} />
    </td>
    <td>
      <input aria-label={'Наименование: ' + label} className="input h-9 w-full" maxLength={120} disabled={disabled}
        value={option.name} onChange={(event) => onChange({ name: event.target.value })} />
      {extras && <p className="modifier-row-note">{extras}</p>}
    </td>
    <td className="modifier-photo">
      <MenuEntryPhoto thumb disabled={disabled || !configured} name={option.name}
        imageUrl={option.imageUrl ?? ''} loading={photoBusy} onBusy={setPhotoBusy}
        onImage={(imageUrl) => onChange({ imageUrl: imageUrl || null })} />
    </td>
    <td>
      <div className="flex items-center gap-1">
        <NumberCell label={'Брутто: ' + label} value={writesOff ? option.amount : undefined} disabled={disabled || !writesOff}
          className="modifier-amount" invalid={writesOff && !(Number(option.amount) > 0)} onChange={(amount) => onChange({ amount })} />
        {writesOff && units.length > 1 ? <select aria-label={'Единица: ' + label} value={unit} disabled={disabled}
          className="w-10 shrink-0 cursor-pointer border-0 bg-transparent p-0 text-[13px] text-text-secondary"
          onChange={(event) => onChange({ unit: event.target.value })}>
          {units.map(({ value, label: text }) => <option key={value} value={value}>{text}</option>)}
        </select> : <span className="w-10 shrink-0 text-[13px] text-text-secondary">{writesOff ? unitLabel(unit) : ''}</span>}
      </div>
    </td>
    {vatRate != null && <td>
      {configured && <span className="modifier-net-price">{money(option.price * 100 / (100 + vatRate))}</span>}
    </td>}
    <td>
      <NumberCell label={'Цена: ' + label} value={configured ? option.price : undefined} disabled={disabled || !configured}
        className="modifier-amount" suffix="с" onChange={(price) => onChange({ price: price ?? 0 })} />
    </td>
    {showCosts && <td className="modifier-cost">
      {writesOff && cost != null ? money(cost) : <span className="text-text-muted">—</span>}
    </td>}
    <td>
      <div className="modifier-row-buttons">
        {count > 1 && <span className="modifier-row-reorder">
          <RowMoveButtons index={index} count={count} label={`«${label}»`} disabled={disabled} onMove={onMove} />
        </span>}
        {configured && <button type="button" className="modifier-row-settings" disabled={disabled}
          aria-label={'Настройки: ' + label} title="Настройки модификатора" onClick={onSettings}>⋯</button>}
        <button type="button" className="recipe-remove" disabled={disabled} aria-label={'Удалить ' + label}
          title="Удалить модификатор" onClick={onRemove}>×</button>
      </div>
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

function RowMoveButtons({ index, count, label, disabled, onMove }: {
  index: number; count: number; label: string; disabled: boolean; onMove: (from: number, to: number) => void;
}) {
  const buttonClass = 'modifier-move-button';
  return <>
    <button type="button" className={buttonClass} disabled={disabled || index === 0}
      aria-label={`Переместить ${label} выше`} onClick={() => onMove(index, index - 1)}>↑</button>
    <button type="button" className={buttonClass} disabled={disabled || index === count - 1}
      aria-label={`Переместить ${label} ниже`} onClick={() => onMove(index, index + 1)}>↓</button>
  </>;
}

const tableScroll = 'poster-modifier-table-scroll';

function SetHeader({ name, label, onEdit, disabled, children }: {
  name: string; label: string; onEdit: MouseEventHandler<HTMLButtonElement>; disabled: boolean; children?: ReactNode;
}) {
  return <div className="poster-modifier-set-heading">
    <h4>{name}</h4>
    <p>({label})</p>
    <button type="button" className="recipe-link" aria-label={`Редактировать набор «${name}»`}
      disabled={disabled} onClick={onEdit}>Редактировать</button>
    {children}
  </div>;
}

function PortionRows({ set, disabled, onEdit }: { set: PortionSet; disabled: boolean; onEdit: MouseEventHandler<HTMLButtonElement> }) {
  const drag = useRowDrag(set.onMove, disabled);
  const name = set.name || DEFAULT_PORTION_SET_NAME;
  return <section className="poster-modifier-set">
    <SetHeader name={name} label={selectionLabel({ name, minSelections: 1, maxSelections: 1 })}
      onEdit={onEdit} disabled={disabled} />
    <div role="region" aria-label={`Варианты порций «${name}»`} tabIndex={0} className={tableScroll}>
    <table className="poster-modifier-table poster-modifier-portions-table">
      <colgroup>
        <col className="modifier-col-grip" />
        <col />
        <col className="portion-col-price" />
        <col className="portion-col-unit" />
        <col className="portion-col-recipe" />
        <col className="modifier-col-actions" />
      </colgroup>
      <thead><tr>
        <th scope="col" className="modifier-grip-cell"><span className="sr-only">Порядок</span></th>
        <th scope="col">Наименование</th>
        <th scope="col">Цена порции</th>
        <th scope="col">Ед. учёта</th>
        <th scope="col">Состав порции</th>
        <th scope="col"><span className="sr-only">Действия</span></th>
      </tr></thead>
      <tbody>
        {set.rows.map((row, index) => {
          const label = row.name || 'вариант ' + (index + 1);
          const price = row.price.trim() === '' ? undefined : Number(row.price.replace(',', '.'));
          const order = drag(index);
          const mode = set.recipeMode(row.key);
          const status = mode === 'own' ? 'Своя техкарта' : mode === 'stock' ? 'Складская привязка' : 'Общий состав';
          const action = mode === 'own' ? 'Изменить техкарту' : mode === 'stock' ? 'Изменить параметры' : 'Настроить порцию';
          const open = mode === 'own' && !!set.recipeOpen?.(row.key);
          return <tr key={row.key} {...order.row} className={order.over ? 'modifier-row-drag-over' : undefined}>
            <td className="modifier-grip-cell">{!disabled && set.rows.length > 1 && <span {...order.handle} aria-hidden="true"
              className="modifier-grip" title="Перетащите, чтобы изменить порядок">⠿</span>}</td>
            <td>
              <input aria-label={'Наименование варианта ' + (index + 1)} className="input h-9 w-full" maxLength={80} disabled={disabled}
                placeholder="Например, 0,3 л" value={row.name} onChange={(event) => set.onChange(row.key, { name: event.target.value })} />
            </td>
            <td>
              <NumberCell label={'Цена: ' + label} value={price} disabled={disabled} className="modifier-amount" suffix="с"
                invalid={!(Number(price) > 0)} onChange={(value) => set.onChange(row.key, { price: value == null ? '' : String(value) })} />
            </td>
            <td>
              <Select ariaLabel={'Единица учёта: ' + label} className="h-9 w-full" value={row.unit} disabled={disabled}
                onChange={(unit) => set.onChange(row.key, { unit })} options={unitLabelOptions(row.unit)} />
            </td>
            <td data-record="wide" data-label="Состав порции">
              {mode === 'stock' || !set.onRecipeMode
                ? <button type="button" className="recipe-link portion-recipe-link" disabled={disabled}
                  title={action} onClick={() => set.onRecipe(row.key)}>
                  {status}<span className="sr-only">: {action} «{label}»</span>
                </button>
                : <div className="portion-recipe-cell">
                  <Select ariaLabel={'Состав порции: ' + label} className="h-9 w-full" value={mode} disabled={disabled}
                    onChange={(next) => set.onRecipeMode?.(row.key, next === 'own' ? 'own' : 'common')}
                    options={[{ value: 'common', label: 'Общий состав' }, { value: 'own', label: 'Своя техкарта' }]} />
                  {mode === 'own' && <button type="button" className="recipe-link portion-recipe-toggle" disabled={disabled}
                    aria-expanded={open} aria-controls={portionRecipeId(row.key)}
                    title={open ? 'Скрыть состав порции' : 'Показать состав порции'} onClick={() => set.onRecipeToggle?.(row.key)}>
                    Состав<span className="sr-only"> порции «{label}»: {open ? 'скрыть' : 'показать'}</span>
                    <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12"><path d="m2.5 4.5 3.5 3.5 3.5-3.5" fill="none"
                      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>}
                </div>}
            </td>
            <td>
              <div className="modifier-row-buttons">
                {set.rows.length > 1 && <span className="modifier-row-reorder">
                  <RowMoveButtons index={index} count={set.rows.length} label={`«${label}»`} disabled={disabled} onMove={set.onMove} />
                </span>}
                <button type="button" className="recipe-remove" disabled={disabled} aria-label={'Удалить ' + label}
                  title="Удалить вариант" onClick={() => set.onRemove(row.key)}>×</button>
              </div>
            </td>
          </tr>;
        })}
      </tbody>
    </table>
    </div>
    {set.canAdd && <button type="button" className="recipe-link poster-modifier-add-row" disabled={disabled}
      aria-label={`Добавить вариант в набор «${name}»`} onClick={() => set.onAdd()}>
      <span aria-hidden="true">+</span>Добавить порцию
    </button>}
    {set.rows.map((row) => set.recipeMode(row.key) === 'own' && set.recipeOpen?.(row.key)
      ? <div key={row.key} id={portionRecipeId(row.key)} className="poster-portion-recipe">{set.recipePanel?.(row.key)}</div>
      : null)}
  </section>;
}

function GroupRows({ group, index, groupCount, onMove, dishId, ingredients, ingredientsById, dishes, dishesById, showCosts, vatRate,
  disabled, onEdit, onChange, onSettings }: {
  group: ModifierDraftGroup; index: number; groupCount: number; onMove: (from: number, to: number) => void; ingredients: readonly Ingredient[]; ingredientsById: Map<string, Ingredient>;
  dishId?: string; dishes: readonly ModifierDishTarget[]; dishesById: Map<string, ModifierDishTarget>;
  showCosts: boolean; vatRate?: number; disabled: boolean; onEdit: MouseEventHandler<HTMLButtonElement>;
  onChange: (value: Partial<ModifierDraftGroup>) => void; onSettings: (optionIndex: number) => void;
}) {
  const vat = useVatEnabled();
  const multiple = !isSingleChoice(group);
  const locked = disabled || !!group.attach;
  function move(from: number, to: number) {
    const options = [...group.options];
    const [moved] = options.splice(from, 1);
    options.splice(to, 0, moved);
    onChange({ options });
  }
  const drag = useRowDrag(move, locked);
  return <section className="poster-modifier-set">
    <SetHeader name={group.name} label={selectionLabel(group)} onEdit={onEdit} disabled={disabled}>
      {groupCount > 1 && <span className="modifier-set-reorder">
        <RowMoveButtons index={index} count={groupCount} label={`набор «${group.name}»`} disabled={disabled} onMove={onMove} />
      </span>}
    </SetHeader>
    <OtherGroupUses group={group} dishId={dishId} />
    {group.attach && <p className="poster-modifier-uses">После сохранения тех. карты набор можно редактировать.</p>}
    {group.options.length > 0 ? <div role="region" aria-label={`Модификаторы набора «${group.name}»`} tabIndex={0} className={tableScroll}>
      <table className="poster-modifier-table" data-costs={showCosts} data-net-price={vatRate != null}>
        <colgroup>
          <col className="modifier-col-grip" />
          <col className="modifier-col-product" />
          <col className="modifier-col-name" />
          <col className="modifier-col-photo" />
          <col className="modifier-col-gross" />
          {vatRate != null && <col className="modifier-col-price" />}
          <col className="modifier-col-price" />
          {showCosts && <col className="modifier-col-cost" />}
          <col className="modifier-col-actions" />
        </colgroup>
        <thead><tr>
          <th scope="col" className="modifier-grip-cell"><span className="sr-only">Порядок</span></th>
          <th scope="col">Модификатор</th>
          <th scope="col">Наименование</th>
          <th scope="col">Фото</th>
          <th scope="col">Брутто</th>
          {vatRate != null && <th scope="col">Цена без налога</th>}
          <th scope="col" title="Доплата к цене тех. карты за один выбранный модификатор">Цена</th>
          {showCosts && <th scope="col" className="modifier-cost text-right">
            <abbr title={vat ? 'Учётная себестоимость' : 'Себестоимость'}>Себест.</abbr>{' '}
            <span className="modifier-cost-hint" tabIndex={0}
              aria-label="Брутто модификатора по средней цене склада"
              data-tooltip="Брутто модификатора по средней цене склада">?</span>
          </th>}
          <th scope="col"><span className="sr-only">Действия</span></th>
        </tr></thead>
        <tbody>
          {group.options.map((option, optionIndex) => <OptionRow key={option.id ?? option.key ?? optionIndex}
            option={option} index={optionIndex} count={group.options.length} groupName={group.name} multiple={multiple}
            defaultMaxQuantity={multiple ? Math.min(100, group.maxSelections ?? 100) : 1}
            ingredients={ingredients} ingredientsById={ingredientsById} dishes={dishes} dishesById={dishesById}
            showCosts={showCosts} vatRate={vatRate} disabled={locked}
            drag={drag(optionIndex)} onMove={move} onSettings={() => onSettings(optionIndex)}
            onChange={(value) => onChange({ options: group.options.map((item, position) => position === optionIndex ? { ...item, ...value } : item) })}
            onRemove={() => onChange({ options: group.options.filter((_, position) => position !== optionIndex) })} />)}
        </tbody>
      </table>
    </div> : null}
    <button type="button" className="recipe-link poster-modifier-add-row"
      disabled={locked || group.options.length >= 100} data-group-index={index}
      onClick={() => onChange({ options: [...group.options, emptyOption(multiple, group.maxSelections)] })}>
      <span aria-hidden="true">+</span>{`Добавить модификатор в набор «${group.name}»`}
    </button>
  </section>;
}

export function ModifierDraftFields({
  value,
  onChange,
  dishId,
  vatRate,
  newGroupsBlocked,
  recipeIngredientIds = [],
  portions,
  canEditGroups = true,
  showCosts = true,
  disabled = false,
}: {
  value: ModifierDraft;
  onChange: (value: ModifierDraft) => void;
  dishId?: string;
  vatRate?: number;
  newGroupsBlocked?: string;
  recipeIngredientIds?: readonly string[];
  /** Portion variants of the tech card have their own sale price and composition. */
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
  const canCreateModifiers = canEditGroups && !newGroupsBlocked && value.groups.length < 30;
  const library = useModifierLibrary(canCreateModifiers && dialog?.mode === 'new');
  const ingredients = ingredientsQuery.data ?? [];
  const ingredientsById = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const costIds = showCosts ? [...new Set(value.groups.flatMap(({ options }) => options.flatMap(({ targetDishId }) =>
    targetDishId ? [targetDishId] : [])))].sort().join(',') : '';
  const dishesQuery = useModifierDishTargets(canEditGroups && value.groups.length > 0, costIds);
  const dishes = dishesQuery.data?.filter(({ id }) => id !== dishId) ?? [];
  const dishesById = new Map(dishes.map((item) => [item.id, item]));
  const attachedGroupIds = new Set(value.groups.map(({ id }) => id));
  const recipeIds = [...new Set(recipeIngredientIds.filter(Boolean))];
  const allowlist = value.excludableIngredientIds;
  const eligible = allowlist == null ? recipeIds : recipeIds.filter((id) => allowlist.includes(id));
  const exclusionOptions = recipeIds.map((id) => ({ id, name: ingredientsById.get(id)?.name ?? '' }));
  const hasPortions = !!portions?.rows.length;
  const canCreatePortions = !!portions?.canAdd && !hasPortions;

  function group(index: number, patch: Partial<ModifierDraftGroup>) {
    onChange({ ...value, groups: value.groups.map((item, i) => (i === index ? { ...item, ...patch } : item)) });
  }
  function moveGroup(from: number, to: number) {
    const groups = [...value.groups];
    const [moved] = groups.splice(from, 1);
    groups.splice(to, 0, moved);
    onChange({ ...value, groups });
  }
  function openDialog(trigger: HTMLButtonElement, next: GroupDialog) {
    dialogTrigger.current = trigger;
    setDialog(next);
  }
  function closeDialog() {
    setDialog(null);
    dialogTrigger.current?.focus({ preventScroll: true });
  }
  function saveGroup(next: GroupSettings, source?: { group: LibraryGroup; mode: 'link' | 'copy' }) {
    if (!dialog) return;
    if (dialog.mode === 'portions') portions?.onName(next.name);
    else if (dialog.mode === 'group') {
      const current = value.groups[dialog.index];
      // Switching to «Только один» keeps each modifier once, as Poster does.
      group(dialog.index, { ...next, ...(isSingleChoice(next) && !isSingleChoice(current)
        && { options: current.options.map((option) => ({ ...option, maxQuantity: 1 })) }) });
    } else if (source?.mode === 'link') {
      const group = source.group;
      onChange({ ...value, groups: [...value.groups, { ...group, attach: true }] });
    } else {
      const options = source?.group.options.filter(({ isActive }) => isActive !== false)
        .map(({ id: _id, replacesIngredientId: _replacement, ...option }) => ({ ...option, key: rowKey() }))
        ?? [emptyOption(!isSingleChoice(next), next.maxSelections), emptyOption(!isSingleChoice(next), next.maxSelections)];
      onChange({ ...value, groups: [...value.groups, { ...next, key: rowKey(), options }] });
    }
    closeDialog();
  }
  const editedGroup = dialog?.mode === 'group' ? value.groups[dialog.index] : undefined;
  const portionDialog = dialog?.mode === 'portions';
  const settingsGroup = settings ? value.groups[settings.group] : undefined;
  const settingsOption = settings && settingsGroup?.options[settings.option];

  return (
    <div className="min-w-0 space-y-5">
      {(canEditGroups || hasPortions || canCreatePortions) && <section className="poster-modifiers">
        <h3 className="recipe-section-title">Модификаторы</h3>
        <p className="recipe-section-subtitle">Выбор размера, порции или добавок</p>
        <div className="recipe-panel recipe-editor-panel poster-modifier-panel">
          {portions && hasPortions && <PortionRows set={portions} disabled={disabled}
            onEdit={(event) => openDialog(event.currentTarget, { mode: 'portions' })} />}
          {canEditGroups && value.groups.map((item, index) => <GroupRows key={item.id ?? item.key ?? index} group={item} index={index} dishId={dishId}
            groupCount={value.groups.length} onMove={moveGroup}
            ingredients={ingredients} ingredientsById={ingredientsById} dishes={dishes} dishesById={dishesById}
            showCosts={showCosts} vatRate={vatRate} disabled={disabled}
            onEdit={(event) => openDialog(event.currentTarget, { mode: 'group', index })} onChange={(patch) => group(index, patch)}
            onSettings={(option) => setSettings({ group: index, option })} />)}
          {(canCreateModifiers || canCreatePortions) ? <div className="poster-modifier-add-set">
            <button type="button" className="recipe-link" disabled={disabled}
              onClick={(event) => openDialog(event.currentTarget, { mode: 'new' })}>
              <span aria-hidden="true">+</span>Добавить набор модификаторов…
            </button>
          </div> : canEditGroups && <div className="poster-modifier-add-set text-[13px] text-text-secondary">
            {newGroupsBlocked || 'Можно добавить до 30 наборов.'}
          </div>}
        </div>
        {canEditGroups && value.groups.length > 0 && dishesQuery.isError && <p role="alert" className="mt-2 text-sm text-danger">
          Позиции меню для модификаторов недоступны.{' '}
          <button type="button" className="underline" onClick={() => void dishesQuery.refetch()}>Повторить загрузку</button>
        </p>}
        {canEditGroups && <div className="poster-modifier-exclusions">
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
      </section>}
      {dialog && createPortal(<ModifierGroupDialog
        dishId={dishId}
        group={dialog.mode === 'portions' ? { name: portions?.name || DEFAULT_PORTION_SET_NAME, minSelections: 1, maxSelections: 1, options: [] }
          : editedGroup}
        portions={portionDialog}
        canCreateModifiers={dialog.mode !== 'new' || canCreateModifiers}
        onSavePortions={dialog.mode === 'new' && canCreatePortions && portions ? (name) => {
          portions.onName(name);
          portions.onAdd(2);
          closeDialog();
        } : undefined}
        library={dialog.mode === 'new' && canCreateModifiers ? library.data ?? [] : []}
        attachedGroupIds={attachedGroupIds}
        libraryLoading={dialog.mode === 'new' && canCreateModifiers && library.isPending}
        libraryError={dialog.mode === 'new' && canCreateModifiers && library.isError}
        onRetryLibrary={() => void library.refetch()}
        onClose={closeDialog} onSave={saveGroup}
        onRemove={dialog.mode === 'portions' ? () => { portions?.onRemoveAll(); closeDialog(); }
          : dialog.mode === 'group' ? () => {
            onChange({ ...value, groups: value.groups.filter((_, i) => i !== dialog.index) });
            closeDialog();
          } : undefined} />, document.body)}
      {settings && settingsGroup && settingsOption && createPortal(<OptionSettingsDialog option={settingsOption}
        multiple={!isSingleChoice(settingsGroup)} targets={exclusionOptions} onClose={() => setSettings(null)}
        onSave={(patch) => {
          group(settings.group, { options: withOptionSettings(settingsGroup, settings.option, patch) });
          setSettings(null);
        }} />, document.body)}
      {editingExclusions && createPortal(<ExclusionDialog options={exclusionOptions} selectedIds={eligible}
        onClose={() => { setEditingExclusions(false); dialogTrigger.current?.focus({ preventScroll: true }); }}
        onSave={(excludableIngredientIds) => {
          onChange({ ...value, excludableIngredientIds });
          setEditingExclusions(false);
          dialogTrigger.current?.focus({ preventScroll: true });
        }} />, document.body)}
    </div>
  );
}

function ExclusionDialog({ options, selectedIds, onClose, onSave }: {
  options: readonly { id: string; name: string }[];
  selectedIds: readonly string[];
  onClose: () => void;
  onSave: (ids: string[]) => void;
}) {
  const [selected, setSelected] = useState(selectedIds);
  return <Modal open kind="sheet" manageFocus title="Что можно убрать из порции" onClose={onClose} panelClassName="max-w-md"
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
