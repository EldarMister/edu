import React, { useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { FlatList, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';
import { selectSearchMatches } from '@/utils/anchoredSelect';
import { conditionFilterSummary, conditionNeedsValue, rangeFilterSummary } from '@/utils/filterSummary';

/**
 * Port of PWA components/FilterDropdown: every register filter looks the same — a «Поставщик ▾» button, a × to clear it
 * and a 280px panel under the button. `summary` is a count of chosen items or the chosen value itself.
 */
export type FilterOption<Value extends string = string> = { value: Value; label: string; translate?: boolean };

const PANEL_WIDTH = 280;
const PANEL_HEIGHT = 340;

export function FilterDropdown({ label, summary, active, onClear, children }: {
  label: string;
  summary?: string | number;
  active: boolean;
  onClear?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const t = useT();
  const text = typeof summary === 'string' && summary ? summary : null;
  const count = typeof summary === 'number' && summary > 0 ? summary : null;
  const clearable = active && !!onClear;
  return <View style={[styles.filter, active && styles.filterActive]}>
    <AnchoredDropdown label={count ? `${t(label)}: ${t('выбрано')} ${count}` : text ? `${t(label)}: ${text}` : label} fit
      buttonStyle={[styles.trigger, clearable && styles.triggerClearable]} openStyle={styles.triggerOpen} popupStyle={styles.panel}
      width={PANEL_WIDTH} height={PANEL_HEIGHT}
      trigger={() => <>
        <Text style={[styles.label, active && styles.labelActive]} numberOfLines={1} translate>{label}</Text>
        {text ? <Text style={styles.value} numberOfLines={1}><Text style={styles.dot}>·  </Text>{text}</Text> : null}
        {count ? <View style={styles.count}><Text style={styles.countText}>{count}</Text></View> : null}
        <View style={[styles.caret, active && styles.caretActive]} />
      </>}>
      {children}
    </AnchoredDropdown>
    {clearable ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Очистить фильтр')} «${t(label)}»`} onPress={onClear}
      style={styles.clear}><Text style={styles.clearText}>×</Text></FastPressable> : null}
  </View>;
}

function OptionList<Value extends string>({ label, options, type, isSelected, onToggle, commands, searchable }: {
  label: string;
  options: readonly FilterOption<Value>[];
  type: 'checkbox' | 'radio';
  isSelected: (value: Value) => boolean;
  onToggle: (value: Value, checked: boolean) => void;
  commands?: ReactNode;
  searchable: boolean;
}) {
  const t = useT();
  const [search, setSearch] = useState('');
  const visible = options.filter((option) => selectSearchMatches(option, search));
  return <>
    {commands ? <View style={styles.commands}>{commands}</View> : null}
    {searchable ? <TextInput accessibilityLabel={`${t('Поиск')}: ${t(label)}`} placeholder="Поиск" value={search} onChangeText={setSearch}
      autoCorrect={false} maxLength={160} style={styles.input} /> : null}
    <FlatList style={styles.options} data={visible} keyExtractor={(option: FilterOption<Value>) => option.value}
      keyboardShouldPersistTaps="handled" bounces={false} accessibilityRole={type === 'radio' ? 'radiogroup' : undefined}
      ListEmptyComponent={<Text style={styles.empty} translate>Ничего не найдено</Text>}
      renderItem={({ item }: { item: FilterOption<Value> }) => {
        const selected = isSelected(item.value);
        return <FastPressable accessibilityRole={type} accessibilityLabel={item.label} accessibilityState={{ checked: selected }}
          style={[styles.option, selected && styles.optionSelected]} onPress={() => onToggle(item.value, !selected)}>
          <View style={[styles.mark, type === 'radio' && styles.radio, selected && styles.markSelected]}>
            {!selected ? null : type === 'radio' ? <View style={styles.radioDot} /> : <PwaIcon name="check" size={12} color={colors.white} />}
          </View>
          <Text style={[styles.optionText, selected && styles.optionTextSelected]} translate={item.translate !== false}>{item.label}</Text>
        </FastPressable>;
      }} />
  </>;
}

function Command({ title, onPress }: { title: string; onPress: () => void }) {
  return <FastPressable accessibilityRole="button" hitSlop={8} onPress={onPress}><Text style={styles.command} translate>{title}</Text></FastPressable>;
}

/** Several values at once: «Выбрать все», «Очистить», search and checkboxes. */
export function MultiChoiceFilter<Value extends string>({ label, value, options, onChange }: {
  label: string;
  value: Value[];
  options: readonly FilterOption<Value>[];
  onChange: (value: Value[]) => void;
}) {
  return <FilterDropdown label={label} summary={value.length} active={value.length > 0} onClear={() => onChange([])}>
    {() => <OptionList label={label} options={options} type="checkbox" searchable isSelected={(item) => value.includes(item)}
      onToggle={(item, checked) => onChange(checked ? [...value, item] : value.filter((entry) => entry !== item))}
      commands={<>
        <Command title="Выбрать все" onPress={() => onChange(options.map((option) => option.value))} />
        <Command title="Очистить" onPress={() => onChange([])} />
      </>} />}
  </FilterDropdown>;
}

/**
 * One value, such as a document status or a warehouse; an empty value is the cleared filter.
 * A `required` filter (a register shown per warehouse) always keeps one value.
 */
export function ChoiceFilter<Value extends string>({ label, value, options, onChange, required = false }: {
  label: string;
  value: Value | '';
  options: readonly FilterOption<Value>[];
  onChange: (value: Value | '') => void;
  required?: boolean;
}) {
  const t = useT();
  const choices = options.filter((option) => (option.value as string) !== '');
  const selected = choices.find((option) => option.value === value);
  return <FilterDropdown label={label} summary={selected && (selected.translate === false ? selected.label : t(selected.label))}
    active={!required && !!selected} onClear={required ? undefined : () => onChange('')}>
    {(close) => <OptionList label={label} options={choices} type="radio" searchable={choices.length > 7}
      isSelected={(item) => item === value} onToggle={(item) => { onChange(item); close(); }}
      commands={required ? undefined : <Command title="Очистить" onPress={() => { onChange(''); close(); }} />} />}
  </FilterDropdown>;
}

/** Free text, such as a comment. */
export function TextFilter({ label, value, onChange, placeholder }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const typed = value.trim();
  return <FilterDropdown label={label} summary={typed} active={!!typed} onClear={() => onChange('')}>
    {(close) => <TextInput autoFocus accessibilityLabel={label} placeholder={placeholder ?? label} value={value} maxLength={160}
      returnKeyType="done" onChangeText={onChange} onSubmitEditing={close} style={styles.input} />}
  </FilterDropdown>;
}

/** A sum from–to. Either bound may stay empty. */
export function RangeFilter({ label, from, to, onChange }: {
  label: string;
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const t = useT();
  const summary = rangeFilterSummary(from, to);
  return <FilterDropdown label={label} summary={summary} active={!!summary} onClear={() => onChange('', '')}>
    {(close) => <View style={styles.range}>
      <TextInput autoFocus accessibilityLabel={`${t(label)} ${t('от')}`} placeholder="От" keyboardType="decimal-pad" value={from}
        onChangeText={(next) => onChange(next, to)} onSubmitEditing={close} style={[styles.input, styles.rangeInput]} />
      <TextInput accessibilityLabel={`${t(label)} ${t('до')}`} placeholder="До" keyboardType="decimal-pad" value={to}
        onChangeText={(next) => onChange(from, next)} onSubmitEditing={close} style={[styles.input, styles.rangeInput]} />
    </View>}
  </FilterDropdown>;
}

/** A condition on a field: «Содержит молоко», «Больше 100», «Пусто». Conditions in `valueless` need no value. */
export function ConditionFilter<Operator extends string>({ label, operator, value, operators, valueless, numeric = false, onChange }: {
  label: string;
  operator: Operator | '';
  value: string;
  operators: readonly FilterOption<Operator>[];
  valueless: readonly string[];
  numeric?: boolean;
  onChange: (operator: Operator | '', value: string) => void;
}) {
  const t = useT();
  const needsValue = conditionNeedsValue(operator, operators, valueless);
  const summary = conditionFilterSummary(operator, value, operators, valueless, t);
  return <FilterDropdown label={label} summary={summary} active={!!summary} onClear={() => onChange('', '')}>
    {(close) => <>
      <OptionList label={label} options={operators} type="radio" searchable={false} isSelected={(item) => item === operator}
        onToggle={(item) => {
          const keepsValue = !valueless.includes(item);
          onChange(item, keepsValue ? value : '');
          if (!keepsValue) close();
        }}
        commands={<Command title="Очистить" onPress={() => { onChange('', ''); close(); }} />} />
      {/* Remounted per condition, so choosing «Содержит» puts the cursor straight into the value. */}
      {needsValue ? <TextInput key={operator} autoFocus accessibilityLabel={`${t(label)}, ${t('значение')}`} placeholder={label} maxLength={160}
        keyboardType={numeric ? 'decimal-pad' : 'default'} returnKeyType="done" value={value}
        onChangeText={(next) => onChange(operator, next)} onSubmitEditing={close} style={[styles.input, styles.conditionValue]} /> : null}
    </>}
  </FilterDropdown>;
}

const styles = StyleSheet.create({
  filter: { flexDirection: 'row', alignItems: 'center', height: 36, maxWidth: '100%', borderWidth: 1, borderColor: '#D8DEE6', borderRadius: 8,
    backgroundColor: colors.card },
  filterActive: { backgroundColor: '#EDF2FA', borderColor: '#CAD6E9' },
  trigger: { height: 34, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, borderRadius: 7 },
  triggerClearable: { paddingRight: 4 },
  triggerOpen: { opacity: 1 },
  label: { fontSize: 14, color: colors.textMuted, flexShrink: 1 },
  labelActive: { color: '#334155' },
  value: { fontSize: 14, fontWeight: '500', color: '#334155', maxWidth: 180, flexShrink: 1 },
  dot: { color: colors.textMuted, fontWeight: '400' },
  count: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: '#334155' },
  countText: { color: colors.white, fontSize: 11, lineHeight: 14 },
  caret: { width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderTopWidth: 4, borderLeftColor: 'transparent',
    borderRightColor: 'transparent', borderTopColor: colors.textMuted },
  caretActive: { borderTopColor: '#334155' },
  clear: { width: 28, height: 34, alignItems: 'center', justifyContent: 'center' },
  clearText: { fontSize: 20, lineHeight: 24, color: '#334155' },
  panel: { padding: 10, borderRadius: 6, borderColor: '#D8DEE6' },
  commands: { flexDirection: 'row', gap: 16, paddingTop: 2, paddingBottom: 10 },
  command: { fontSize: 14, color: colors.primary },
  input: { height: 36, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, fontSize: 14,
    color: colors.textPrimary, backgroundColor: colors.card, flexShrink: 0 },
  options: { flexGrow: 0, flexShrink: 1, marginTop: 8, marginHorizontal: -10, marginBottom: -5 },
  option: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, paddingVertical: 7 },
  optionSelected: { backgroundColor: '#EDF4FF' },
  optionText: { flex: 1, fontSize: 14, color: '#334155' },
  optionTextSelected: { color: colors.primary },
  mark: { width: 16, height: 16, borderRadius: 3, borderWidth: 1, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  markSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  radio: { borderRadius: 8 },
  radioDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.white },
  empty: { paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: colors.textMuted },
  range: { flexDirection: 'row', gap: 8 },
  rangeInput: { flex: 1, minWidth: 0 },
  conditionValue: { marginTop: 10 },
});
