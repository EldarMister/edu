// Port of PWA warehouse/ModifierDraftFields.tsx (dev, up to 7a7f0526 «tech card modifiers read as one table»):
// the «Модификаторы» panel of a tech card — the portion set, the modifier sets edited in place as tables (Poster style),
// a set taken from the library of sets or copied from it, option photos, replacements and the ingredients a guest may remove.
import React, { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';
import { useQuery } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { api } from '@/lib/api';
import { useT, type TFunc } from '@/lib/i18n';
import { colors, spacing } from '@/theme';
import { money } from '@/utils/format';
import { useIngredients, type Ingredient } from '@/services/api/warehouse';
import { unitConversionFactor, unitLabel, unitsForType, type UnitCode } from '@/services/api/warehouseUnits';
import { MenuEntryPhoto } from './MenuEntryPhoto';
import { Checkbox } from './MenuListTools';
import { MenuDialog } from './MenuWorkspaceUi';
import { DEFAULT_PORTION_SET_NAME, PortionRows, type PortionSet } from './MenuPortionRows';
import {
  ModifierBlock, ModifierBlockCell, ModifierBlockGrid, ModifierCell, ModifierTable, ModifierTableRow, modifierControls, MoveButtons, NumberCell,
  RowButtons, SetHeader, useWideModifiers, type ModifierColumn,
} from './MenuModifierTable';
import {
  isSingleChoice, modifierDraftError, modifierPayload, withOptionSettings,
  type GroupSettings, type ModifierDraft, type ModifierDraftGroup, type ModifierDraftOption,
} from './modifierDraft';

export { modifierDraftError, modifierPayload };
export type { ModifierDraft, ModifierDraftGroup, ModifierDraftOption };

type LibraryGroup = ModifierDraftGroup & { id: string; version: number };
type GroupDialog = { mode: 'new' } | { mode: 'group'; index: number } | { mode: 'portions' };
type IngredientTarget = { id: string; name: string };
type ModifierDishTarget = { id: string; name: string; kind: 'dish' | 'goods'; unit: 'pcs'; unitCost?: number | null };

const NO_WRITEOFF = '__none';
const catalogOption = (id: string) => 'menu:' + id;

const rowKey = () => randomUUID();

function emptyOption(multiple: boolean, maxSelections?: number | null): ModifierDraftOption {
  // In Poster a topping of a «Несколько» set can be taken several times within the set's range.
  return { key: rowKey(), name: '', price: 0, maxQuantity: multiple ? Math.min(100, maxSelections ?? 100) : 1 };
}

/** PWA selectionLabel, put together from translated parts. */
function selectionText(group: GroupSettings, t: TFunc) {
  if (isSingleChoice(group)) return t('Выбор одного вида из нескольких');
  const limits = [group.minSelections > 0 && t('от {n}').replace('{n}', String(group.minSelections)),
    group.maxSelections != null && t('до {n}').replace('{n}', String(group.maxSelections))].filter(Boolean).join(' ');
  return t('Несколько из набора') + (limits ? ', ' + limits : '');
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
  const t = useT();
  const titles = group.usedBy?.filter(({ id }) => id !== dishId).map(({ name }) => `«${name}»`) ?? [];
  return titles.length > 0 ? <Text style={styles.uses}>
    {t('Ещё используется в')} {titles.join(', ')}. {t('Изменения набора применяются во всех перечисленных тех. картах.')}
  </Text> : null;
}

/** Poster's pictures beside «Только один» (S M L) and «Несколько» (toppings with counts); hidden on a phone. */
function ChoicePreview({ multiple = false }: { multiple?: boolean }) {
  const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };
  if (!multiple) return <View style={styles.preview} {...hidden}>
    {([['S', 36], ['M', 47], ['L', 56]] as const).map(([letter, size]) => <View key={letter}
      style={[styles.size, { width: size, height: size, borderRadius: size / 2 }, letter === 'M' && styles.sizeActive]}>
      <Text style={[styles.sizeText, letter === 'M' && styles.sizeTextActive]}>{letter}</Text>
    </View>)}
  </View>;
  const badge = (count: number) => <View style={styles.badge}><Text style={styles.badgeText}>{count}</Text></View>;
  return <View style={styles.preview} {...hidden}>
    <View style={styles.topping}>
      <Svg width={42} height={38} viewBox="0 0 42 38">
        <Path d="M5 25 C5 9 13 4 21 4 C29 4 37 9 37 25 Z" fill="#817365" />
        <Rect x={17} y={20} width={10} height={14} rx={3} fill="#817365" />
      </Svg>
      {badge(2)}
    </View>
    <View style={styles.topping}>
      <Svg width={42} height={38} viewBox="0 0 42 38">
        <Rect x={6} y={2} width={30} height={34} rx={3} fill="#f9ae38" transform="rotate(-15 21 19)" />
        <Circle cx={13} cy={11} r={2.5} fill="#ffe9ad" transform="rotate(-15 21 19)" />
        <Circle cx={24} cy={21} r={3.5} fill="#ffe9ad" transform="rotate(-15 21 19)" />
      </Svg>
      {badge(1)}
    </View>
    <View style={styles.topping}>
      <Svg width={42} height={38} viewBox="0 0 42 38">
        <Ellipse cx={21} cy={21} rx={17} ry={15} fill="#ebc1bf" />
        <Ellipse cx={27} cy={5} rx={6} ry={3} fill="#ebc1bf" transform="rotate(-20 27 5)" />
      </Svg>
    </View>
  </View>;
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
  const t = useT();
  const { width } = useWindowDimensions();
  const editing = !!group;
  const locked = !!group?.attach;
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
  const canSave = !locked && (chooseExisting ? !!source && !alreadyAttached : !!name.trim() && validRange);
  const baseTitle = t(editing ? 'Редактирование набора модификаторов' : 'Добавление набора модификаторов');
  const title = group?.name ? `${baseTitle} «${group.name}»` : baseTitle;
  // PWA max-sm: the pictures beside the choices are hidden on a phone.
  const showPreview = width >= 640;
  const limits = [
    { label: 'Установить минимум', field: 'Минимум', enabled: minOn, setEnabled: setMinOn, value: min, setValue: setMin },
    { label: 'Установить максимум', field: 'Максимум', enabled: maxOn, setEnabled: setMaxOn, value: max, setValue: setMax },
  ];

  function submit() {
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
    <View style={styles.choice}>
      <FastPressable accessibilityRole="radio" accessibilityLabel={t(label)} accessibilityState={{ checked, disabled: locked }} disabled={locked}
        onPress={onSelect} style={[styles.choiceLabel, locked && styles.dimmed]}>
        <View style={[styles.radio, checked && styles.radioOn]}>{checked ? <View style={styles.radioDot} /> : null}</View>
        <View style={styles.choiceCopy}>
          <Text style={styles.choiceTitle} translate>{label}</Text>
          <Text style={styles.choiceText}>{t(description)}{'\n'}{t(example)}</Text>
        </View>
        {showPreview ? <ChoicePreview multiple={multiple} /> : null}
      </FastPressable>
      {children}
    </View>;

  return <MenuDialog title={title} onClose={onClose} footer={<View style={styles.dialogButtons}>
    {!locked ? <Button title={editing ? 'Сохранить' : 'Добавить'} size="md" fontWeight="600" disabled={!canSave} onPress={submit} style={styles.confirm} /> : null}
    <Button title="Отменить" variant="secondary" size="md" onPress={onClose} />
    {onRemove ? <Button title="Удалить набор из тех. карты" variant="secondary" danger size="md" onPress={onRemove}
      style={showPreview ? { ...styles.removeSet, ...styles.pushEnd } : styles.removeSet} /> : null}
  </View>}>
    {chooseExisting ? <View style={styles.existing}>
      <Select searchable title="Существующий набор модификаторов" placeholder="Выберите набор" value={sourceId} onChange={setSourceId}
        style={styles.dialogSelect} options={library.map((item) => ({
          value: item.id, translate: false,
          label: [item.name, item.usedBy?.map(({ name: dish }) => dish).join(', ')].filter(Boolean).join(' · '),
        }))} />
      {source ? <View style={styles.existing}>
        <Text style={styles.text}>{selectionText(source, t)}</Text>
        <OtherGroupUses group={source} dishId={dishId} />
        {alreadyAttached ? <Text style={styles.uses} translate>Этот набор уже добавлен в тех. карту.</Text> : null}
        <FastPressable accessibilityRole="button" onPress={copySource} style={styles.dialogLink}>
          <Text style={styles.link} translate>Создать отдельную копию</Text>
        </FastPressable>
      </View> : null}
    </View> : <TextInput style={[styles.dialogField, locked && styles.dimmed]} autoFocus={!editing} maxLength={120} editable={!locked}
      value={name} accessibilityLabel="Название набора" placeholder="Название набора" placeholderTextColor={colors.textLight} onChangeText={setName} />}
    {!editing && !portions && library.length > 0 ? <FastPressable accessibilityRole="button" onPress={() => setChooseExisting((current) => !current)}
      style={styles.dialogLink}>
      <Text style={styles.link} translate>{chooseExisting ? 'Создать новый набор' : 'Выбрать существующий набор'}</Text>
    </FastPressable> : null}
    {!editing && !portions && libraryLoading ? <Text style={styles.muted} translate>Загружаем наборы…</Text> : null}
    {!editing && !portions && libraryError ? <FastPressable accessibilityRole="button" onPress={onRetryLibrary} style={styles.dialogLink}>
      <Text style={styles.link} translate>Повторить загрузку наборов</Text>
    </FastPressable> : null}
    {group ? <OtherGroupUses group={group} dishId={dishId} /> : null}
    {portions ? <Text style={styles.secondary} translate>Только один вариант. Цена указана за порцию целиком.</Text>
      : !chooseExisting ? <View style={styles.choices} accessibilityLabel={t('Сколько модификаторов можно выбрать одновременно:')}>
        <Text style={styles.legend} translate>Сколько модификаторов можно выбрать одновременно:</Text>
        {choice(single, false, 'Только один', 'Выбор одного варианта из нескольких.', 'Например, диаметр пиццы.',
          () => setSingle(true), single && onSavePortions ? <View style={styles.limits}>
            {canCreateModifiers ? <Checkbox checked={fullPrice} label="У каждого варианта полная цена" onChange={setFullPrice} disabled={locked} />
              : <Text style={styles.text} translate>У каждого варианта полная цена</Text>}
          </View> : null)}
        {canCreateModifiers ? choice(!single, true, 'Несколько', 'Любое количество в заданном диапазоне.', 'Например, добавки к пицце.',
          () => setSingle(false), !single ? <View style={styles.limits}>
            {limits.map(({ label, field, enabled, setEnabled, value, setValue }) => <View key={label} style={styles.limit}>
              <View style={styles.limitCheck}><Checkbox checked={enabled} label={label} onChange={setEnabled} disabled={locked} /></View>
              <TextInput accessibilityLabel={field} keyboardType="number-pad" maxLength={3} editable={enabled && !locked} value={value}
                onChangeText={setValue} style={[styles.dialogField, styles.limitInput, (!enabled || locked) && styles.faded]} />
            </View>)}
          </View> : null) : null}
        {!validRange ? <Text accessibilityRole="alert" style={styles.error} translate>Минимум от 0 до 100, максимум от 1 до 100 и не меньше минимума.</Text> : null}
      </View> : null}
  </MenuDialog>;
}

function OptionSettingsDialog({ option, multiple, targets, onClose, onSave }: {
  option: ModifierDraftOption; multiple: boolean; targets: readonly IngredientTarget[];
  onClose: () => void; onSave: (value: Partial<ModifierDraftOption>) => void;
}) {
  const t = useT();
  const [replaces, setReplaces] = useState(option.replacesIngredientId ?? '');
  const [maxQuantity, setMaxQuantity] = useState(String(option.maxQuantity ?? 1));
  const [isDefault, setIsDefault] = useState(!!option.isDefault);
  const [isActive, setIsActive] = useState(option.isActive !== false);
  const count = Number(maxQuantity);
  const valid = !!replaces || (Number.isInteger(count) && count >= 1 && count <= 100);
  const options = targets.filter(({ id, name }) => id !== option.ingredientId && !!name).map(({ id, name }) => ({ value: id, label: name, translate: false }));
  return <MenuDialog title={t('Модификатор') + ' «' + (option.name || t('без названия')) + '»'} onClose={onClose}
    footer={<View style={styles.dialogButtons}>
      <Button title="Сохранить" size="md" disabled={!valid}
        onPress={() => onSave({ replacesIngredientId: replaces || null, maxQuantity: replaces ? 1 : count, isActive, isDefault: isActive && isDefault })} />
      <Button title="Отменить" variant="secondary" size="md" onPress={onClose} />
    </View>}>
    <View style={styles.saleSettings}>
      <Checkbox label="В продаже" description="Снимите отметку, если модификатор временно закончился: он останется в наборе, но выбрать его будет нельзя."
        checked={isActive} onChange={setIsActive} />
      <Checkbox label="Выбран сразу" description="Уже отмечен, когда официант или кассир открывает блюдо. Его можно заменить или снять."
        disabled={!isActive} checked={isActive && isDefault} onChange={setIsDefault} />
    </View>
    {multiple && !replaces ? <View style={styles.field}>
      <Text style={styles.secondary} translate>Сколько раз можно выбрать в одном блюде</Text>
      <TextInput accessibilityLabel="Сколько раз можно выбрать в одном блюде" keyboardType="number-pad" maxLength={3} value={maxQuantity}
        onChangeText={setMaxQuantity} style={[styles.dialogField, styles.countInput, !valid && styles.invalid]} />
    </View> : null}
    {option.ingredientId ? <View style={styles.field}>
      <Text style={styles.secondary} translate>Заменяет ингредиент из состава</Text>
      <Select title="Заменяемый ингредиент" value={replaces} onChange={setReplaces} style={styles.dialogSelect}
        options={[{ value: '', label: 'Без замены — добавка' }, ...options,
          ...(replaces && !options.some(({ value }) => value === replaces) ? [{ value: replaces, label: 'Ингредиент недоступен' }] : [])]} />
      <Text style={styles.muted} translate>Замена списывает модификатор вместо выбранного ингредиента.</Text>
    </View> : null}
  </MenuDialog>;
}

function ExclusionDialog({ options, selectedIds, onClose, onSave }: {
  options: readonly IngredientTarget[]; selectedIds: readonly string[]; onClose: () => void; onSave: (ids: string[]) => void;
}) {
  const [selected, setSelected] = useState<readonly string[]>(selectedIds);
  return <MenuDialog title="Что можно убрать из порции" onClose={onClose} footer={<View style={[styles.dialogButtons, styles.dialogButtonsEnd]}>
    <Button title="Отмена" variant="secondary" size="md" onPress={onClose} />
    <Button title="Применить" size="md" onPress={() => onSave(options.filter(({ id }) => selected.includes(id)).map(({ id }) => id))} />
  </View>}>
    <Text style={styles.mutedSm} translate>Исключение ингредиента не меняет цену блюда.</Text>
    <View accessibilityLabel="Разрешённые исключения">
      {options.map(({ id, name }) => <Checkbox key={id} checked={selected.includes(id)} label={name || 'Недоступная позиция'}
        disabled={!name && !selected.includes(id)}
        onChange={(checked) => setSelected((current) => checked ? [...current, id] : current.filter((entry) => entry !== id))} />)}
    </View>
  </MenuDialog>;
}

function groupColumns(showCosts: boolean, net: boolean): ModifierColumn[] {
  return [
    { key: 'product', label: 'Модификатор', width: net ? '22%' : '24%' },
    { key: 'name', label: 'Наименование' },
    { key: 'photo', label: 'Фото', width: net ? '7%' : '7.5%' },
    { key: 'gross', label: 'Брутто', width: net ? '13%' : '14%' },
    ...(net ? [{ key: 'net', label: 'Цена без налога', width: '10.5%' } as const] : []),
    { key: 'price', label: 'Цена', width: net ? '10.5%' : '12%' },
    ...(showCosts ? [{ key: 'cost', label: 'Себест.', width: '10.5%', align: 'right', hint: 'Брутто модификатора по средней цене склада' } as const] : []),
    { key: 'actions', label: 'Действия', hidden: true, width: 108 },
  ];
}

/** PWA min-width of the modifier table, with the RN action column (no drag handle, finger-sized buttons). */
const tableMinWidth = (showCosts: boolean, net: boolean) => (showCosts ? net ? 812 : 712 : net ? 736 : 626) + 16;

function OptionRow({ option, index, count, groupName, multiple, defaultMaxQuantity, ingredients, ingredientsById, dishes, dishesById,
  showCosts, vatRate, disabled, wide, columns, onChange, onRemove, onSettings, onMove }: {
  option: ModifierDraftOption; index: number; count: number; groupName: string; multiple: boolean;
  /** How many times a modifier of this set can be taken by default; only another limit is spelled out in the row. */
  defaultMaxQuantity: number;
  ingredients: readonly Ingredient[]; ingredientsById: Map<string, Ingredient>;
  dishes: readonly ModifierDishTarget[]; dishesById: Map<string, ModifierDishTarget>;
  showCosts: boolean; vatRate?: number; disabled: boolean; wide: boolean; columns: readonly ModifierColumn[];
  onChange: (value: Partial<ModifierDraftOption>) => void; onRemove: () => void; onSettings: () => void;
  onMove: (from: number, to: number) => void;
}) {
  const t = useT();
  const [photoBusy, setPhotoBusy] = useState(false);
  const ingredient = option.ingredientId ? ingredientsById.get(option.ingredientId) : undefined;
  const dish = option.targetDishId ? dishesById.get(option.targetDishId) : undefined;
  const writesOff = !!(option.ingredientId || option.targetDishId);
  const configured = writesOff || option.ingredientId === null || !!option.name.trim();
  const unit = (option.unit ?? ingredient?.displayUnit ?? 'pcs') as UnitCode;
  const units = ingredient ? unitsForType(ingredient.unitType) : [];
  const cost = option.targetDishId ? dish?.unitCost != null && option.amount ? dish.unitCost * option.amount : null
    : optionCost(option, ingredient);
  const label = option.name || t('модификатор') + ' ' + (index + 1);
  const selectValue = option.targetDishId ? catalogOption(option.targetDishId)
    : option.ingredientId === undefined ? '' : option.ingredientId ?? NO_WRITEOFF;
  const choices = [
    { value: NO_WRITEOFF, label: 'Без списания' },
    ...ingredients.filter((item) => item.isActive || item.id === option.ingredientId)
      .map((item) => ({ value: item.id, label: item.name + ', ' + unitLabel(item.displayUnit), translate: false })),
    ...dishes.map((item) => ({ value: catalogOption(item.id), label: item.name + ', ' + unitLabel(item.unit), translate: false })),
    ...(option.ingredientId && !ingredient ? [{ value: option.ingredientId, label: 'Складская позиция недоступна' }] : []),
    ...(option.targetDishId && !dish ? [{ value: catalogOption(option.targetDishId), label: 'Позиция меню недоступна' }] : []),
  ];
  const maxQuantity = option.maxQuantity ?? 1;
  const hiddenFromSale = option.isActive === false;
  const extras = [hiddenFromSale ? t('не в продаже') : option.isDefault && t('выбран сразу'), option.replacesIngredientId && t('замена'),
    multiple && !option.replacesIngredientId && maxQuantity !== defaultMaxQuantity
      && (maxQuantity > 1 ? t('до {n} раз').replace('{n}', String(maxQuantity)) : t('один раз'))]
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

  const product = <AnchoredSelectScope><Select searchable title={`${t('Модификатор')} ${index + 1} ${t('в наборе')} ${groupName}`}
    placeholder="Выберите…" value={selectValue} disabled={disabled} options={choices} onChange={choose}
    style={modifierControls.select} textStyle={modifierControls.selectText} /></AnchoredSelectScope>;
  const name = <>
    <TextInput accessibilityLabel={t('Наименование') + ': ' + label} style={[modifierControls.control, disabled && modifierControls.disabled]}
      maxLength={120} editable={!disabled} value={option.name} onChangeText={(text) => onChange({ name: text })} />
    {extras ? <Text style={modifierControls.note}>{extras}</Text> : null}
  </>;
  const photo = <MenuEntryPhoto thumb disabled={disabled || !configured} name={option.name}
    imageUrl={option.imageUrl ?? ''} loading={photoBusy} onBusy={setPhotoBusy}
    onImage={(imageUrl) => onChange({ imageUrl: imageUrl || null })} />;
  const gross = <View style={styles.gross}>
    <NumberCell label={t('Брутто') + ': ' + label} value={writesOff ? option.amount : undefined} disabled={disabled || !writesOff}
      invalid={writesOff && !(Number(option.amount) > 0)} onChange={(amount) => onChange({ amount })} style={styles.flexShrink} />
    {writesOff && units.length > 1 ? <View style={styles.unitSelect}><AnchoredSelectScope><Select title={t('Единица') + ': ' + label} value={unit}
      disabled={disabled} options={units} onChange={(next) => onChange({ unit: next })} style={styles.unitControl}
      textStyle={modifierControls.unitText} /></AnchoredSelectScope></View>
      : <Text style={[modifierControls.unitText, styles.unitSelect]}>{writesOff ? unitLabel(unit) : ''}</Text>}
  </View>;
  const netPrice = vatRate != null && configured ? <View style={styles.netPrice}>
    <Text style={styles.netPriceText}>{money(option.price * 100 / (100 + vatRate))}</Text>
  </View> : null;
  const price = <NumberCell label={t('Цена') + ': ' + label} value={configured ? option.price : undefined} disabled={disabled || !configured}
    suffix="с" onChange={(value) => onChange({ price: value ?? 0 })} />;
  const costText = writesOff && cost != null ? <Text style={styles.cost}>{money(cost)}</Text> : <Text style={[styles.cost, styles.costMissing]}>—</Text>;
  const actions = <RowButtons index={index} count={count} label={label} disabled={disabled} onMove={onMove}
    onSettings={configured ? onSettings : undefined} settingsLabel="Настройки модификатора"
    removeHint="Удалить модификатор" onRemove={onRemove} />;

  if (!wide) return <ModifierBlock label="Модификатор" actions={actions} faded={hiddenFromSale}>
    {product}
    <ModifierBlockGrid>
      <ModifierBlockCell label="Наименование">{name}</ModifierBlockCell>
      <ModifierBlockCell label="Фото">{photo}</ModifierBlockCell>
      <ModifierBlockCell label="Брутто">{gross}</ModifierBlockCell>
      {vatRate != null ? <ModifierBlockCell label="Цена без налога">{netPrice ?? <Text style={modifierControls.muted}>—</Text>}</ModifierBlockCell> : null}
      <ModifierBlockCell label="Цена">{price}</ModifierBlockCell>
      {showCosts ? <ModifierBlockCell label="Себест.">{costText}</ModifierBlockCell> : null}
    </ModifierBlockGrid>
  </ModifierBlock>;
  const cell = (key: string, children: ReactNode) => {
    const column = columns.find((item) => item.key === key);
    return column ? <ModifierCell column={column} faded={hiddenFromSale && key !== 'actions'}>{children}</ModifierCell> : null;
  };
  return <ModifierTableRow>
    {cell('product', product)}
    {cell('name', name)}
    {cell('photo', photo)}
    {cell('gross', gross)}
    {cell('net', netPrice)}
    {cell('price', price)}
    {cell('cost', costText)}
    {cell('actions', actions)}
  </ModifierTableRow>;
}

function GroupRows({ group, index, groupCount, onMove, dishId, ingredients, ingredientsById, dishes, dishesById, showCosts, vatRate,
  disabled, onEdit, onChange, onSettings }: {
  group: ModifierDraftGroup; index: number; groupCount: number; onMove: (from: number, to: number) => void;
  ingredients: readonly Ingredient[]; ingredientsById: Map<string, Ingredient>; dishId?: string; dishes: readonly ModifierDishTarget[]; dishesById: Map<string, ModifierDishTarget>;
  showCosts: boolean; vatRate?: number; disabled: boolean; onEdit: () => void;
  onChange: (value: Partial<ModifierDraftGroup>) => void; onSettings: (optionIndex: number) => void;
}) {
  const t = useT();
  const wide = useWideModifiers();
  const multiple = !isSingleChoice(group);
  const locked = disabled || !!group.attach;
  const net = vatRate != null;
  const columns = groupColumns(showCosts, net);
  function move(from: number, to: number) {
    if (to < 0 || to >= group.options.length || to === from) return;
    const options = [...group.options];
    const [moved] = options.splice(from, 1);
    options.splice(to, 0, moved);
    onChange({ options });
  }
  const rows = group.options.map((option, optionIndex) => <OptionRow key={option.id ?? option.key ?? optionIndex}
    option={option} index={optionIndex} count={group.options.length} groupName={group.name} multiple={multiple}
    defaultMaxQuantity={multiple ? Math.min(100, group.maxSelections ?? 100) : 1}
    ingredients={ingredients} ingredientsById={ingredientsById} dishes={dishes} dishesById={dishesById}
    showCosts={showCosts} vatRate={vatRate} disabled={locked} wide={wide} columns={columns}
    onMove={move} onSettings={() => onSettings(optionIndex)}
    onChange={(value) => onChange({ options: group.options.map((item, position) => position === optionIndex ? { ...item, ...value } : item) })}
    onRemove={() => onChange({ options: group.options.filter((_, position) => position !== optionIndex) })} />);
  const tableLabel = `${t('Модификаторы набора')} «${group.name}»`;
  return <View style={styles.set}>
    <SetHeader name={group.name} label={selectionText(group, t)} onEdit={onEdit} disabled={disabled}>
      {groupCount > 1 ? <MoveButtons index={index} count={groupCount} label={`${t('набор')} «${group.name}»`} disabled={disabled}
        onMove={onMove} compact /> : null}
    </SetHeader>
    <OtherGroupUses group={group} dishId={dishId} />
    {group.attach ? <Text style={styles.uses} translate>После сохранения тех. карты набор можно редактировать.</Text> : null}
    {group.options.length > 0 ? wide
      ? <ModifierTable label={tableLabel} columns={columns} minWidth={tableMinWidth(showCosts, net)}>{rows}</ModifierTable>
      : <View style={styles.blocks} accessibilityLabel={tableLabel}>{rows}</View> : null}
    <FastPressable accessibilityRole="button" disabled={locked || group.options.length >= 100}
      onPress={() => onChange({ options: [...group.options, emptyOption(multiple, group.maxSelections)] })}
      style={[styles.addRow, (locked || group.options.length >= 100) && styles.faded]}>
      <Text style={modifierControls.link}>+{t('Добавить модификатор в набор')} «{group.name}»</Text>
    </FastPressable>
  </View>;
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
  onPortionsLayout,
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
  /** Where the portion set starts inside this block, to scroll to a portion's own tech card. */
  onPortionsLayout?: (y: number) => void;
}) {
  const t = useT();
  const wide = useWideModifiers();
  const [dialog, setDialog] = useState<GroupDialog | null>(null);
  const [settings, setSettings] = useState<{ group: number; option: number } | null>(null);
  const [editingExclusions, setEditingExclusions] = useState(false);
  const layout = useRef({ root: 0, panel: 0, portions: 0 });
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

  function reportPortions(part: 'root' | 'panel' | 'portions', y: number) {
    layout.current[part] = y;
    onPortionsLayout?.(layout.current.root + layout.current.panel + layout.current.portions);
  }
  function group(index: number, patch: Partial<ModifierDraftGroup>) {
    onChange({ ...value, groups: value.groups.map((item, i) => (i === index ? { ...item, ...patch } : item)) });
  }
  function moveGroup(from: number, to: number) {
    const groups = [...value.groups];
    const [moved] = groups.splice(from, 1);
    groups.splice(to, 0, moved);
    onChange({ ...value, groups });
  }
  const closeDialog = () => setDialog(null);
  function saveGroup(next: GroupSettings, source?: { group: LibraryGroup; mode: 'link' | 'copy' }) {
    if (!dialog) return;
    if (dialog.mode === 'portions') portions?.onName(next.name);
    else if (dialog.mode === 'group') {
      const current = value.groups[dialog.index];
      // Switching to «Только один» keeps each modifier once, as Poster does.
      group(dialog.index, { ...next, ...(isSingleChoice(next) && !isSingleChoice(current)
        && { options: current.options.map((option) => ({ ...option, maxQuantity: 1 })) }) });
    } else if (source?.mode === 'link') {
      onChange({ ...value, groups: [...value.groups, { ...source.group, attach: true }] });
    } else {
      const options = source?.group.options.filter(({ isActive }) => isActive !== false)
        .map(({ id: _id, replacesIngredientId: _replacement, ...option }) => ({ ...option, key: rowKey() }))
        ?? [emptyOption(!isSingleChoice(next), next.maxSelections), emptyOption(!isSingleChoice(next), next.maxSelections)];
      onChange({ ...value, groups: [...value.groups, { ...next, key: rowKey(), options }] });
    }
    closeDialog();
  }
  const editedGroup = dialog?.mode === 'group' ? value.groups[dialog.index] : undefined;
  const settingsGroup = settings ? value.groups[settings.group] : undefined;
  const settingsOption = settings && settingsGroup?.options[settings.option];

  const sets: { key: string; node: ReactNode; portions?: boolean }[] = [];
  if (portions && hasPortions) sets.push({ key: 'portions', portions: true, node: <PortionRows disabled={disabled}
    set={portions} onEdit={() => setDialog({ mode: 'portions' })} /> });
  if (canEditGroups) value.groups.forEach((item, index) => sets.push({ key: item.id ?? item.key ?? String(index), node: <GroupRows group={item}
    index={index} groupCount={value.groups.length} onMove={moveGroup}
    dishId={dishId} ingredients={ingredients} ingredientsById={ingredientsById} dishes={dishes} dishesById={dishesById}
    showCosts={showCosts} vatRate={vatRate} disabled={disabled}
    onEdit={() => setDialog({ mode: 'group', index })} onChange={(patch) => group(index, patch)}
    onSettings={(option) => setSettings({ group: index, option })} /> }));
  if (canCreateModifiers || canCreatePortions) sets.push({ key: 'add', node: <View style={styles.addSet}>
    <FastPressable accessibilityRole="button" disabled={disabled} onPress={() => setDialog({ mode: 'new' })} style={[styles.addSetButton, disabled && styles.faded]}>
      <Text style={modifierControls.link} translate>+ Добавить набор модификаторов…</Text>
    </FastPressable>
  </View> });
  else if (canEditGroups) sets.push({ key: 'limit', node: <View style={styles.addSet}>
    <Text style={styles.limitNote} translate>{newGroupsBlocked || 'Можно добавить до 30 наборов.'}</Text>
  </View> });

  return <View style={styles.root} onLayout={(event) => reportPortions('root', event.nativeEvent.layout.y)}>
    {canEditGroups || hasPortions || canCreatePortions ? <View style={styles.section} accessibilityLabel={t('Модификаторы')}>
      <View>
        <Text style={styles.heading} translate>Модификаторы</Text>
        <Text style={styles.subtitle} translate>Выбор размера, порции или добавок</Text>
      </View>
      <View style={[styles.panel, wide && styles.panelWide]} onLayout={(event) => reportPortions('panel', event.nativeEvent.layout.y)}>
        {sets.map(({ key, node, portions: portionSet }, index) => <View key={key} style={index > 0 ? styles.divided : undefined}
          onLayout={portionSet ? (event) => reportPortions('portions', event.nativeEvent.layout.y) : undefined}>{node}</View>)}
      </View>
      {canEditGroups && value.groups.length > 0 && dishesQuery.isError ? <Text accessibilityRole="alert" style={styles.error}>
        {t('Позиции меню для модификаторов недоступны.')}{' '}
        <Text style={styles.underline} onPress={() => void dishesQuery.refetch()} translate>Повторить загрузку</Text>
      </Text> : null}
      {canEditGroups ? <View style={styles.exclusions}>
        <Checkbox checked={value.allowIngredientExclusions} label="Разрешить убрать ингредиент из порции" disabled={disabled}
          onChange={(checked) => onChange({
            ...value,
            allowIngredientExclusions: checked,
            excludableIngredientIds: checked ? value.excludableIngredientIds ?? [] : value.excludableIngredientIds,
          })} />
        {value.allowIngredientExclusions ? <FastPressable accessibilityRole="button"
          disabled={disabled || !recipeIds.length || ingredientsQuery.isPending} onPress={() => setEditingExclusions(true)}
          style={[styles.exclusionLink, (disabled || !recipeIds.length || ingredientsQuery.isPending) && styles.faded]}>
          <Text style={modifierControls.link}>{t('Выбрать ингредиенты')} · {eligible.length}</Text>
        </FastPressable> : null}
      </View> : null}
    </View> : null}
    {dialog ? <ModifierGroupDialog
      dishId={dishId}
      group={dialog.mode === 'portions' ? { name: portions?.name || DEFAULT_PORTION_SET_NAME, minSelections: 1, maxSelections: 1, options: [] }
        : editedGroup}
      portions={dialog.mode === 'portions'}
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
        } : undefined} /> : null}
    {settings && settingsGroup && settingsOption ? <OptionSettingsDialog option={settingsOption}
      multiple={!isSingleChoice(settingsGroup)} targets={exclusionOptions} onClose={() => setSettings(null)}
      onSave={(patch) => {
        group(settings.group, { options: withOptionSettings(settingsGroup, settings.option, patch) });
        setSettings(null);
      }} /> : null}
    {editingExclusions ? <ExclusionDialog options={exclusionOptions} selectedIds={eligible}
      onClose={() => setEditingExclusions(false)}
      onSave={(excludableIngredientIds) => {
        onChange({ ...value, excludableIngredientIds });
        setEditingExclusions(false);
      }} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  flexShrink: { flexShrink: 1, minWidth: 0 },
  root: { minWidth: 0 },
  section: { gap: spacing.sm },
  heading: { fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  subtitle: { fontSize: 13, color: colors.textMuted },
  // PWA .recipe-editor-panel.poster-modifier-panel: a grey panel, its sets divided by lines. On a phone the rows are grey blocks themselves.
  panel: { marginTop: 4 },
  panelWide: { paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.background },
  divided: { borderTopWidth: 1, borderTopColor: colors.border },
  set: { paddingTop: 14, paddingBottom: 10, gap: 6 },
  blocks: { gap: spacing.sm, marginTop: 4 },
  uses: { marginBottom: 6, fontSize: 12, color: colors.textMuted },
  addRow: { minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 6, marginBottom: 1 },
  addSet: { paddingVertical: 8 },
  addSetButton: { minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start' },
  limitNote: { fontSize: 13, color: colors.textSecondary },
  exclusions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 4, minHeight: 48 },
  exclusionLink: { minHeight: 32, justifyContent: 'center' },
  gross: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  unitSelect: { width: 40 },
  unitControl: { height: 38, borderWidth: 0, backgroundColor: 'transparent', paddingHorizontal: 0, gap: 0 },
  // PWA .modifier-net-price: a read-only box with the control border.
  netPrice: { alignSelf: 'flex-start', minWidth: 60, minHeight: 38, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 5,
    borderWidth: 1, borderColor: colors.border, borderRadius: 4, backgroundColor: colors.white },
  netPriceText: { fontSize: 13, color: colors.textPrimary },
  cost: { fontSize: 13, lineHeight: 38, color: colors.textPrimary },
  costMissing: { color: colors.textMuted },
  faded: { opacity: 0.56 },
  dimmed: { opacity: 0.45 },
  error: { fontSize: 14, color: colors.danger },
  underline: { textDecorationLine: 'underline' },
  // Dialogs (PWA .poster-modifier-dialog).
  dialogButtons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  dialogButtonsEnd: { justifyContent: 'flex-end' },
  confirm: { minWidth: 108 },
  removeSet: { borderColor: colors.danger },
  pushEnd: { marginLeft: 'auto' },
  dialogField: { height: 38, borderWidth: 1, borderColor: colors.border, borderRadius: 4, paddingHorizontal: 10, fontSize: 14,
    color: colors.textPrimary, backgroundColor: colors.white },
  dialogSelect: { height: 38, borderRadius: 4 },
  dialogLink: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  existing: { gap: spacing.sm },
  choices: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 17, marginTop: spacing.xs },
  legend: { fontSize: 13, lineHeight: 18, color: colors.textPrimary },
  choice: { paddingVertical: 18 },
  choiceLabel: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  choiceCopy: { flex: 1, minWidth: 0 },
  choiceTitle: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  choiceText: { marginTop: 3, fontSize: 12, lineHeight: 16, color: colors.textMuted },
  radio: { width: 16, height: 16, marginTop: 2, borderRadius: 8, borderWidth: 1.5, borderColor: colors.slate300, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.white },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  limits: { gap: 8, marginTop: 12, marginLeft: 22 },
  limit: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  limitCheck: { width: 190 },
  limitInput: { width: 64, height: 32, textAlign: 'center' },
  countInput: { width: 96 },
  saleSettings: { gap: 12 },
  invalid: { borderColor: colors.danger },
  field: { gap: 6 },
  preview: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12, alignSelf: 'center', minWidth: 160 },
  size: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#e4911b', opacity: 0.55 },
  sizeActive: { borderWidth: 2, opacity: 1, backgroundColor: '#f8e1af', borderColor: '#d87f00' },
  sizeText: { fontSize: 17, color: '#e4911b' },
  sizeTextActive: { color: '#d87f00' },
  topping: { width: 42, height: 38 },
  badge: { position: 'absolute', right: 0, bottom: -1, width: 17, height: 17, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#25bc52' },
  badgeText: { fontSize: 11, fontWeight: '600', color: colors.white },
  text: { fontSize: 14, color: colors.textPrimary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  muted: { fontSize: 12, color: colors.textMuted },
  mutedSm: { fontSize: 14, color: colors.textMuted },
  link: { fontSize: 13, color: colors.primary },
});
