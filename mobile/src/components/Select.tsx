import { ScrollView, View } from '@/components/themed';
import React, { createContext, useContext, useState } from 'react';
import { useBottomPanelController } from './BottomPanel';
import { FlatList, StyleSheet, type TextStyle, type ViewStyle } from 'react-native';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { colors, fontSize, radius, spacing, useTillBlock } from '@/theme';
import { selectSearchMatches } from '@/utils/anchoredSelect';
import { AnchoredDropdown } from './AnchoredDropdown';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  translate?: boolean;
  searchText?: string;
  disabled?: boolean;
  detail?: string;
}

type SelectCreateOption = { onCreate: (name: string) => void; label?: (name: string) => string | undefined };

type SelectProps<T extends string> = {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  title?: string;
  placeholder?: string;
  style?: ViewStyle;
  /** The chosen value's text, e.g. the admin order filters' 14 / 560 #1F3156. */
  textStyle?: TextStyle;
  disabled?: boolean;
  searchable?: boolean;
  createOption?: SelectCreateOption;
};

const AnchoredSelectContext = createContext(false);

export function AnchoredSelectScope({ children }: React.PropsWithChildren) {
  return <AnchoredSelectContext.Provider value>{children}</AnchoredSelectContext.Provider>;
}

export function Select<T extends string>(props: SelectProps<T>) {
  return useContext(AnchoredSelectContext) ? <PopupSelect {...props} /> : <SheetSelect {...props} />;
}

function SheetSelect<T extends string>({ value, options, onChange, title, placeholder, style, textStyle, disabled = false }: SelectProps<T>) {
  const panel = useBottomPanelController();
  const selected = options.find((o) => o.value === value);

  return (
    <>
      <FastPressable style={[styles.control, style, disabled && { opacity: 0.5 }]} disabled={disabled} accessibilityRole="button" accessibilityLabel={title ?? placeholder} accessibilityState={{ disabled }} onPress={panel.open}>
        <Text style={[styles.value, textStyle, !selected && styles.placeholder]} numberOfLines={1} translate={selected?.translate !== false}>
          {selected?.label ?? placeholder ?? ''}
        </Text>
        <PwaIcon name="chevronDown" size={16} color={colors.textLight} strokeWidth={2} />
      </FastPressable>

      <BottomSheet {...panel.bind} sheet title={title ?? placeholder} maxHeight="70%">
        <SheetScrollView showsVerticalScrollIndicator={false}>
          {options.map((o) => {
            const active = o.value === value;
            const unavailable = disabled || !!o.disabled;
            return (
              <FastPressable
                key={o.value}
                disabled={unavailable}
                accessibilityRole="button"
                accessibilityState={{ selected: active, disabled: unavailable }}
                onPress={() => {
                  onChange(o.value);
                  panel.close();
                }}
                style={[styles.option, active && styles.optionActive]}
              >
                <View style={styles.optionContent}>
                  <Text style={[styles.optionText, active && styles.optionTextActive, unavailable && styles.optionDisabled]} translate={o.translate !== false}>{o.label}</Text>
                  {o.detail ? <Text style={styles.optionDetail}>{o.detail}</Text> : null}
                </View>
                {active ? <PwaIcon name="check" size={18} color={colors.primary} /> : null}
              </FastPressable>
            );
          })}
        </SheetScrollView>
      </BottomSheet>
    </>
  );
}

function PopupSelect<T extends string>({ value, options, onChange, title, placeholder = 'Выберите', style, textStyle, disabled, searchable, createOption }: SelectProps<T>) {
  const selected = options.find((option) => option.value === value);
  const till = useTillBlock();
  const search = !!createOption || (searchable ?? options.length > 12);
  const rowHeight = options.some(({ detail }) => detail) ? 48 : 36;
  return <AnchoredDropdown label={title ?? placeholder} disabled={disabled} buttonStyle={[styles.control, till && styles.controlTill, style]}
    width={search ? 260 : 160} height={Math.min(search ? 290 : 256, (search ? 44 : 0) + Math.max(1, options.length + (createOption ? 1 : 0)) * rowHeight + 12)}
    trigger={(open) => <>
      <Text style={[styles.popupValue, till && styles.valueTill, textStyle, !selected && styles.placeholder]} numberOfLines={1} translate={selected?.translate !== false}>
        {selected?.label ?? placeholder}
      </Text>
      <View style={open && styles.flipped}><PwaIcon name="chevronDown" size={16} color={colors.textLight} strokeWidth={2} /></View>
    </>}>
    {(close) => <SelectOptions value={value} options={options} search={search} createOption={createOption && {
      label: createOption.label, onCreate: (name) => { close(); createOption.onCreate(name); },
    }}
      onChoose={(next) => { onChange(next); close(); }} />}
  </AnchoredDropdown>;
}

function SelectOptions<T extends string>({ value, options, search, onChoose, createOption }: {
  value: T; options: SelectOption<T>[]; search: boolean; onChoose: (value: T) => void; createOption?: SelectCreateOption;
}) {
  const [query, setQuery] = useState('');
  const visible = options.filter((option) => selectSearchMatches({ ...option, searchText: [option.searchText, option.detail].filter(Boolean).join(' ') }, query));
  const name = query.trim();
  const createLabel = createOption?.label ? createOption.label(name) : '+ Добавить ингредиент';
  return <>
    {search && <TextInput value={query} onChangeText={setQuery} style={styles.search}
      placeholder="Поиск" accessibilityLabel="Поиск в списке" autoCorrect={false} maxLength={160} />}
    <FlatList keyboardShouldPersistTaps="handled" data={visible}
      keyExtractor={(option) => option.value}
      ListEmptyComponent={<Text style={styles.empty} translate>{query ? 'Ничего не найдено' : 'Нет доступных вариантов'}</Text>}
      ListFooterComponent={createOption && createLabel ? <FastPressable accessibilityRole="button"
        style={styles.popupOption} onPress={() => createOption.onCreate(name)}>
        <Text style={styles.optionTextActive} translate={!createOption.label}>
          {createLabel}
        </Text>
      </FastPressable> : undefined}
      renderItem={({ item }) => {
        const selected = item.value === value;
        return <FastPressable accessibilityRole="button" accessibilityState={{ selected, disabled: !!item.disabled }}
          style={[styles.popupOption, selected && styles.optionActive]} disabled={item.disabled} onPress={() => onChoose(item.value)}>
          <View style={styles.optionContent}>
            <Text numberOfLines={1} translate={item.translate !== false}
              style={[styles.popupOptionText, selected && styles.optionTextActive, item.disabled && styles.optionDisabled]}>{item.label}</Text>
            {item.detail ? <Text numberOfLines={1} style={styles.optionDetail}>{item.detail}</Text> : null}
          </View>
          {selected && <PwaIcon name="check" size={16} color={colors.primary} />}
        </FastPressable>;
      }} />
  </>;
}

const styles = StyleSheet.create({
  control: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
  },
  controlTill: { height: 48, borderRadius: 6 },
  valueTill: { fontSize: 16 },
  value: { flex: 1, fontSize: fontSize.sm, color: colors.textPrimary },
  popupValue: { flexShrink: 1, fontSize: fontSize.sm, color: colors.textPrimary },
  placeholder: { color: colors.textLight },
  optionContent: { flex: 1, minWidth: 0 },
  optionDetail: { fontSize: fontSize.xs, color: colors.textMuted },
  optionDisabled: { color: colors.textMuted },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  optionActive: { backgroundColor: colors.primarySoft },
  optionText: { fontSize: fontSize.base, color: colors.textSecondary },
  optionTextActive: { color: colors.primary, fontWeight: '600' },
  flipped: { transform: [{ rotate: '180deg' }] },
  search: {
    height: 36, margin: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.sm,
    borderWidth: 1, borderColor: colors.border, color: colors.textPrimary, fontSize: fontSize.sm,
  },
  popupOption: {
    height: 36, paddingHorizontal: 9, borderRadius: radius.sm, gap: spacing.xs, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between',
  },
  popupOptionText: { flexShrink: 1, color: colors.textPrimary, fontSize: fontSize.sm },
  empty: { padding: 8, color: colors.textMuted, fontSize: fontSize.sm },
});
