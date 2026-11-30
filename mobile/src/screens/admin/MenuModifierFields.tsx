// Port of PWA warehouse/ModifierDraftFields.tsx: modifier sets, options and allowed ingredient exclusions.
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { colors, radius, spacing } from '@/theme';
import { money } from '@/utils/format';
import { useIngredients, type Ingredient } from '@/services/api/warehouse';
import { ALL_UNITS, normalizeUnitLabel, unitsForType } from '@/services/api/warehouseUnits';
import { recipeQuantity } from './menuRecipeDraft';
import { Checkbox } from './MenuListTools';
import { DialogButtons, MenuDialog } from './MenuWorkspaceUi';

export interface ModifierDraftOption {
  id?: string; name: string; price: number; ingredientId?: string | null; replacesIngredientId?: string | null;
  amount?: number; unit?: string; fromCommonWarehouse?: boolean; warehouseId?: string | null; maxQuantity?: number;
  isActive?: boolean; sortOrder?: number;
}
export interface ModifierDraftGroup {
  id?: string; name: string; minSelections: number; maxSelections?: number | null; sortOrder?: number; options: ModifierDraftOption[];
}
export interface ModifierDraft { allowIngredientExclusions: boolean; excludableIngredientIds?: string[] | null; groups: ModifierDraftGroup[] }

type GroupSettings = Pick<ModifierDraftGroup, 'name' | 'minSelections' | 'maxSelections'>;
type IngredientTarget = { id: string; name: string };

const isSingleChoice = (group: GroupSettings) => group.minSelections === 1 && group.maxSelections === 1;
function selectionLabel(group: GroupSettings) {
  if (isSingleChoice(group)) return 'Только один';
  const minimum = group.minSelections > 0 ? `от ${group.minSelections}` : 'необязательно';
  return group.maxSelections == null ? `Несколько · ${minimum}` : `Несколько · ${minimum} · до ${group.maxSelections}`;
}

function ModifierGroupDialog({ group, onClose, onSave }: { group?: ModifierDraftGroup; onClose: () => void; onSave: (settings: GroupSettings) => void }) {
  const [name, setName] = useState(group?.name ?? '');
  const [single, setSingle] = useState(!group || isSingleChoice(group));
  const [min, setMin] = useState(group && !isSingleChoice(group) ? String(group.minSelections) : '0');
  const [max, setMax] = useState(group && !isSingleChoice(group) ? String(group.maxSelections ?? '') : '');
  const minSelections = single ? 1 : Number(min);
  const maxSelections = single ? 1 : max === '' ? null : Number(max);
  const validRange = Number.isInteger(minSelections) && minSelections >= 0 && minSelections <= 100
    && (maxSelections === null || (Number.isInteger(maxSelections) && maxSelections >= Math.max(1, minSelections) && maxSelections <= 100));
  const canSave = !!name.trim() && validRange;
  return <MenuDialog title={group ? 'Изменение набора модификаторов' : 'Добавление набора модификаторов'} onClose={onClose} footer={<DialogButtons>
    <Button title="Отмена" variant="secondary" size="md" onPress={onClose} style={styles.flex} />
    <Button title={group ? 'Применить' : 'Добавить набор'} size="md" disabled={!canSave} style={styles.flex}
      onPress={() => { if (canSave) onSave({ name: name.trim(), minSelections, maxSelections }); }} />
  </DialogButtons>}>
    <Labeled label="Название набора">
      <TextInput style={styles.input} autoFocus maxLength={120} value={name} placeholder="Например, молоко для кофе"
        placeholderTextColor={colors.textLight} onChangeText={setName} />
    </Labeled>
    <Text style={styles.label} translate>Сколько можно выбрать при заказе</Text>
    <View style={styles.modes}>
      <FastPressable accessibilityRole="radio" accessibilityState={{ checked: single }} onPress={() => setSingle(true)} style={[styles.mode, single && styles.modeActive]}>
        <Text style={styles.modeTitle} translate>Только один</Text>
        <Text style={styles.muted} translate>Обязательный выбор одного варианта</Text>
      </FastPressable>
      <FastPressable accessibilityRole="radio" accessibilityState={{ checked: !single }} onPress={() => setSingle(false)} style={[styles.mode, !single && styles.modeActive]}>
        <Text style={styles.modeTitle} translate>Несколько</Text>
        <Text style={styles.muted} translate>Можно задать минимум и максимум</Text>
      </FastPressable>
    </View>
    {!single ? <View style={styles.grid2}>
      <Labeled label="Минимум" style={styles.flex}><TextInput style={styles.input} keyboardType="number-pad" value={min} onChangeText={setMin} /></Labeled>
      <Labeled label="Максимум" style={styles.flex}><TextInput style={styles.input} keyboardType="number-pad" value={max} onChangeText={setMax}
        placeholder="Без ограничения" placeholderTextColor={colors.textLight} /></Labeled>
    </View> : null}
    {!validRange ? <Text accessibilityRole="alert" style={styles.error} translate>Минимум от 0 до 100, максимум от 1 до 100. Максимум должен быть не меньше минимума.</Text> : null}
  </MenuDialog>;
}

function ModifierOptionDialog({ option, ingredients, targets, onClose, onSave }: {
  option?: ModifierDraftOption; ingredients: readonly Ingredient[]; targets: readonly IngredientTarget[];
  onClose: () => void; onSave: (option: ModifierDraftOption) => void;
}) {
  const [draft, setDraft] = useState<ModifierDraftOption>(() => option ?? { name: '', price: 0 });
  const [priceInput, setPriceInput] = useState(String(option?.price ?? 0));
  const [amountInput, setAmountInput] = useState(String(option?.amount ?? 1));
  const ingredient = ingredients.find(({ id }) => id === draft.ingredientId);
  const unit = draft.unit ?? ingredient?.displayUnit ?? 'pcs';
  const amount = Number(amountInput.replace(',', '.'));
  const price = Number(priceInput.replace(',', '.'));
  const factor = ALL_UNITS.find(({ code }) => code === unit)?.factor ?? 1;
  const amountBase = Math.round(amount * factor * 1000) / 1000;
  const canSave = !!draft.name.trim() && priceInput !== '' && Number.isFinite(price) && price >= 0 && price <= 1000000
    && (!draft.ingredientId || (amountBase > 0 && amountBase < 100000000000));
  const ingredientOptions = [
    { value: '', label: 'Без списания' },
    ...ingredients.map(({ id, name }) => ({ value: id, label: name, translate: false })),
    ...(draft.ingredientId && !ingredient ? [{ value: draft.ingredientId, label: 'Складская позиция недоступна' }] : []),
  ];
  const replacementOptions = targets.filter(({ id, name }) => id !== draft.ingredientId && !!name).map(({ id, name }) => ({ value: id, label: name, translate: false }));
  const unitOptions: { value: string; label: string }[] = unitsForType(ingredient?.unitType ?? 'count');
  const patch = (next: Partial<ModifierDraftOption>) => setDraft((current) => ({ ...current, ...next }));
  function chooseIngredient(id: string) {
    const selected = ingredients.find((item) => item.id === id);
    patch({ ingredientId: id || null, unit: selected?.displayUnit, ...((!id || id === draft.replacesIngredientId) && { replacesIngredientId: null }) });
    setAmountInput(id ? (Number(amountInput) ? amountInput : '1') : '0');
  }
  function submit() {
    if (!canSave) return;
    onSave({ ...draft, name: draft.name.trim(), price, ...(draft.ingredientId && { amount, unit }),
      ...(!draft.ingredientId && draft.ingredientId !== undefined && { amount: 0 }) });
  }
  return <MenuDialog title={option ? 'Редактирование модификатора' : 'Добавление модификатора'} onClose={onClose} footer={<DialogButtons>
    <Button title="Отмена" variant="secondary" size="md" onPress={onClose} style={styles.flex} />
    <Button title={option ? 'Применить' : 'Добавить модификатор'} size="md" disabled={!canSave} onPress={submit} style={styles.flex} />
  </DialogButtons>}>
    <AnchoredSelectScope>
      <Labeled label="Название модификатора">
        <TextInput style={styles.input} maxLength={120} value={draft.name} placeholder="Например, миндальное молоко"
          placeholderTextColor={colors.textLight} onChangeText={(name) => patch({ name })} />
      </Labeled>
      <Labeled label="Доплата, с">
        <TextInput style={styles.input} keyboardType="decimal-pad" value={priceInput} onChangeText={setPriceInput} />
      </Labeled>
      <Labeled label="Списывать со склада">
        <Select title="Складская позиция модификатора" searchable value={draft.ingredientId ?? ''} options={ingredientOptions} onChange={chooseIngredient} />
      </Labeled>
      {draft.ingredientId ? <>
        <View style={styles.grid2}>
          <Labeled label="Расход" style={styles.flex}>
            <TextInput style={styles.input} keyboardType="decimal-pad" value={amountInput} onChangeText={setAmountInput} />
          </Labeled>
          <Labeled label="Единица" style={styles.flex}>
            <Select title="Единица расхода" value={unit} onChange={(next) => patch({ unit: next })}
              options={unitOptions.some(({ value }) => value === unit) ? unitOptions : [{ value: unit, label: normalizeUnitLabel(unit) }, ...unitOptions]} />
          </Labeled>
        </View>
        {replacementOptions.length > 0 || draft.replacesIngredientId ? <Labeled label="Заменяемый ингредиент">
          <Select title="Заменяемый ингредиент" value={draft.replacesIngredientId ?? ''}
            onChange={(id) => patch({ replacesIngredientId: id || null, ...(id && { maxQuantity: 1 }) })}
            options={[{ value: '', label: 'Без замены' }, ...replacementOptions,
              ...(draft.replacesIngredientId && !replacementOptions.some(({ value }) => value === draft.replacesIngredientId)
                ? [{ value: draft.replacesIngredientId, label: 'Ингредиент недоступен' }] : [])]} />
        </Labeled> : null}
      </> : null}
    </AnchoredSelectScope>
  </MenuDialog>;
}

function ExclusionDialog({ options, selectedIds, onClose, onSave }: {
  options: readonly IngredientTarget[]; selectedIds: readonly string[]; onClose: () => void; onSave: (ids: string[]) => void;
}) {
  const [selected, setSelected] = useState<readonly string[]>(selectedIds);
  return <MenuDialog title="Что можно убрать из порции" onClose={onClose} footer={<DialogButtons>
    <Button title="Отмена" variant="secondary" size="md" onPress={onClose} style={styles.flex} />
    <Button title="Применить" size="md" style={styles.flex}
      onPress={() => onSave(options.filter(({ id }) => selected.includes(id)).map(({ id }) => id))} />
  </DialogButtons>}>
    <Text style={styles.muted} translate>Исключение ингредиента не меняет цену блюда.</Text>
    <View accessibilityLabel="Разрешённые исключения">
    {options.map(({ id, name }) => <Checkbox key={id} checked={selected.includes(id)} label={name || 'Недоступная позиция'}
      disabled={!name && !selected.includes(id)}
      onChange={(checked) => setSelected((current) => checked ? [...current, id] : current.filter((entry) => entry !== id))} />)}
    </View>
  </MenuDialog>;
}

export function ModifierDraftFields({ value, onChange, recipeIngredientIds = [], disabled = false }: {
  value: ModifierDraft; onChange: (value: ModifierDraft) => void; recipeIngredientIds?: readonly string[]; disabled?: boolean;
}) {
  const [editedGroup, setEditedGroup] = useState<{ index: number } | 'new' | null>(null);
  const [editedOption, setEditedOption] = useState<{ groupIndex: number; optionIndex?: number } | null>(null);
  const [editingExclusions, setEditingExclusions] = useState(false);
  const ingredientsQuery = useIngredients('', undefined, value.groups.length > 0 || value.allowIngredientExclusions);
  const ingredients = ingredientsQuery.data ?? [];
  const ingredientsById = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const recipeIds = [...new Set(recipeIngredientIds.filter(Boolean))];
  const allowlist = value.excludableIngredientIds;
  const eligible = allowlist == null ? recipeIds : recipeIds.filter((id) => allowlist.includes(id));
  const exclusionOptions = recipeIds.map((id) => ({ id, name: ingredientsById.get(id)?.name ?? '' }));
  const group = (index: number, patch: Partial<ModifierDraftGroup>) =>
    onChange({ ...value, groups: value.groups.map((item, i) => (i === index ? { ...item, ...patch } : item)) });
  function saveGroup(settings: GroupSettings) {
    if (editedGroup === 'new') onChange({ ...value, groups: [...value.groups, { ...settings, options: [] }] });
    else if (editedGroup) group(editedGroup.index, settings);
    setEditedGroup(null);
  }
  function saveOption(option: ModifierDraftOption) {
    if (!editedOption) return;
    const { groupIndex, optionIndex } = editedOption;
    const options = value.groups[groupIndex].options;
    group(groupIndex, { options: optionIndex == null ? [...options, option] : options.map((item, index) => index === optionIndex ? option : item) });
    setEditedOption(null);
  }
  return <View style={styles.section} pointerEvents={disabled ? 'none' : 'auto'}>
    <View style={styles.header}>
      <View style={styles.flex}>
        <Text style={styles.heading} translate>Модификаторы</Text>
        <Text style={styles.muted} translate>Добавки и исключения для заказа.</Text>
      </View>
      <Button title="+ Добавить набор" variant="secondary" size="md" disabled={value.groups.length >= 30} onPress={() => setEditedGroup('new')} />
    </View>
    {value.groups.map((item, index) => <View key={item.id ?? index} style={styles.groupCard}>
      <View style={styles.header}>
        <View style={styles.flex}>
          <Text style={styles.groupName}>{item.name}</Text>
          <Text style={styles.muted} translate>{selectionLabel(item)}</Text>
        </View>
        <View style={styles.wrap}>
          <FastPressable accessibilityRole="button" accessibilityLabel={`Настроить набор «${item.name}»`} onPress={() => setEditedGroup({ index })} style={styles.ghost}>
            <Text style={styles.text} translate>Настроить</Text></FastPressable>
          <FastPressable accessibilityRole="button" accessibilityLabel={`Удалить набор «${item.name}»`} style={styles.ghost}
            onPress={() => onChange({ ...value, groups: value.groups.filter((_, i) => i !== index) })}>
            <Text style={styles.danger} translate>Удалить набор</Text></FastPressable>
        </View>
      </View>
      {item.options.length > 0 ? <View style={styles.options}>
        {item.options.map((entry, optionIndex) => {
          const ingredient = entry.ingredientId ? ingredientsById.get(entry.ingredientId) : undefined;
          const replaces = entry.replacesIngredientId ? ingredientsById.get(entry.replacesIngredientId)?.name : undefined;
          const label = entry.name || 'Модификатор ' + (optionIndex + 1);
          const amount = entry.ingredientId ? recipeQuantity(entry.amount ?? 1, normalizeUnitLabel(entry.unit ?? ingredient?.displayUnit)) : null;
          return <View key={entry.id ?? optionIndex} style={styles.option}>
            <View style={styles.flex}>
              <Text style={styles.optionName}>{label}</Text>
              {amount ? <Text style={styles.muted}>{entry.replacesIngredientId ? 'Замена: ' + (replaces ?? 'Недоступная позиция') + ' → ' : ''}
                {ingredient?.name ?? 'Недоступная позиция'} · {amount}</Text> : null}
            </View>
            <Text style={styles.secondary} translate={!(entry.price > 0)}>{entry.price > 0 ? '+' + money(entry.price) : 'Без доплаты'}</Text>
            <FastPressable accessibilityRole="button" accessibilityLabel={'Изменить модификатор «' + label + '»'} style={styles.ghostSm}
              onPress={() => setEditedOption({ groupIndex: index, optionIndex })}><Text style={styles.link} translate>Изменить</Text></FastPressable>
            <FastPressable accessibilityRole="button" accessibilityLabel={'Удалить модификатор «' + label + '»'} style={styles.ghostSm}
              onPress={() => group(index, { options: item.options.filter((_, i) => i !== optionIndex) })}><Text style={styles.danger}>×</Text></FastPressable>
          </View>;
        })}
      </View> : null}
      <FastPressable accessibilityRole="button" disabled={item.options.length >= 100} onPress={() => setEditedOption({ groupIndex: index })} style={styles.ghost}>
        <Text style={styles.link} translate>+ Добавить модификатор</Text></FastPressable>
    </View>)}
    <View style={styles.wrap}>
      <Checkbox checked={value.allowIngredientExclusions} label="Разрешить убрать ингредиент из порции"
        onChange={(checked) => onChange({ ...value, allowIngredientExclusions: checked,
          excludableIngredientIds: checked ? value.excludableIngredientIds ?? [] : value.excludableIngredientIds })} />
      {value.allowIngredientExclusions ? <FastPressable accessibilityRole="button" disabled={!recipeIds.length || ingredientsQuery.isPending}
        onPress={() => setEditingExclusions(true)} style={[styles.ghost, (!recipeIds.length || ingredientsQuery.isPending) && styles.disabled]}>
        <Text style={styles.link}>Выбрать ингредиенты · {eligible.length}</Text></FastPressable> : null}
    </View>
    {editedGroup ? <ModifierGroupDialog group={editedGroup === 'new' ? undefined : value.groups[editedGroup.index]}
      onClose={() => setEditedGroup(null)} onSave={saveGroup} /> : null}
    {editedOption ? <ModifierOptionDialog
      option={editedOption.optionIndex == null ? undefined : value.groups[editedOption.groupIndex].options[editedOption.optionIndex]}
      ingredients={ingredients} targets={exclusionOptions} onClose={() => setEditedOption(null)} onSave={saveOption} /> : null}
    {editingExclusions ? <ExclusionDialog options={exclusionOptions} selectedIds={eligible} onClose={() => setEditingExclusions(false)}
      onSave={(excludableIngredientIds) => { onChange({ ...value, excludableIngredientIds }); setEditingExclusions(false); }} /> : null}
  </View>;
}

function Labeled({ label, children, style }: { label: string; children: React.ReactNode; style?: object }) {
  return <View style={[styles.field, style]}><Text style={styles.label} translate>{label}</Text>{children}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  disabled: { opacity: 0.5 },
  section: { gap: spacing.md },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  heading: { fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  groupCard: { gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.background, padding: spacing.md },
  groupName: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  options: { borderTopWidth: 1, borderTopColor: colors.border },
  option: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  optionName: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  ghost: { minHeight: 40, paddingHorizontal: 8, justifyContent: 'center' },
  ghostSm: { minHeight: 32, paddingHorizontal: 8, justifyContent: 'center' },
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  mode: { flexGrow: 1, flexBasis: 180, gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md },
  modeActive: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  modeTitle: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  grid2: { flexDirection: 'row', gap: spacing.sm },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500', color: colors.textSecondary },
  input: { height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, fontSize: 15,
    color: colors.textPrimary, backgroundColor: colors.white },
  text: { fontSize: 14, color: colors.textPrimary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  muted: { fontSize: 12, color: colors.textMuted },
  link: { fontSize: 14, color: colors.primary },
  danger: { fontSize: 14, color: colors.danger },
  error: { fontSize: 14, color: colors.danger },
});
