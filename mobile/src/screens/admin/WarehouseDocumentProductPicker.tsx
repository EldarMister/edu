import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { useBottomPanelController } from '@/components/BottomPanel';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Text, TextInput } from '@/components/typography';
import { colors, fontSize, radius } from '@/theme';

export type ProductChoice = { id: string; name: string; unit?: string; group?: string; detail?: string; disabled?: boolean };

/** PWA DocumentProductPicker: keeps the selected ID until another product is explicitly chosen. */
export function WarehouseDocumentProductPicker({
  value, options, onChange, disabled = false, label = 'Продукт', fallbackName, loading = false, loadError, onRetry, error,
  allowCustomValue = false, placeholder, onSelected, autoOpen = false,
}: {
  value: string;
  options: ProductChoice[];
  onChange: (id: string) => void;
  disabled?: boolean;
  label?: string;
  fallbackName?: string;
  loading?: boolean;
  loadError?: string;
  onRetry?: () => void;
  error?: string;
  /** Supplier names may be entered without creating a directory entry. Products never use this. */
  allowCustomValue?: boolean;
  placeholder?: string;
  onSelected?: () => void;
  /** PWA autoFocus: the list opens as soon as the picker appears after «+ Добавить». */
  autoOpen?: boolean;
}) {
  const panel = useBottomPanelController();
  const [search, setSearch] = useState('');
  const selectedName = options.find((option) => option.id === value)?.name ?? fallbackName ?? (allowCustomValue ? value : '');
  const unavailable = loading || !!loadError;
  const query = search.trim().toLocaleLowerCase('ru');
  const matches = unavailable ? [] : options.filter((option) =>
    `${option.name} ${option.group ?? ''} ${option.detail ?? ''}`.toLocaleLowerCase('ru').includes(query));
  const hint = loading ? 'Загрузка продуктов…' : loadError ? 'Не удалось загрузить продукты' : placeholder ?? 'Выберите продукт…';

  function open() {
    if (disabled) return;
    setSearch('');
    panel.open();
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (autoOpen && !disabled) open(); }, []);
  function choose(option: ProductChoice) {
    if (option.id !== value) onChange(option.id);
    panel.close();
    onSelected?.();
  }

  return <View style={styles.field}>
    <FastPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, busy: loading }}
      accessibilityHint={error} disabled={disabled} onPress={open}
      style={[styles.control, !!error && styles.invalid, disabled && styles.disabled]}>
      <Text numberOfLines={1} style={[styles.value, !selectedName && styles.placeholder]} translate={!selectedName}>
        {selectedName || hint}
      </Text>
      <PwaIcon name="chevronDown" size={14} color={colors.textMuted} />
    </FastPressable>
    {error ? <Text style={styles.error} translate>{error}</Text> : null}
    <BottomSheet {...panel.bind} sheet title={label} maxHeight="80%">
      <TextInput value={search} placeholder={hint} accessibilityLabel={label} autoCorrect={false} maxLength={160}
        editable={!unavailable} style={styles.search} onChangeText={(text) => {
          setSearch(text);
          if (allowCustomValue) onChange(text);
        }} />
      <SheetScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {loading ? <Text accessibilityRole="text" style={styles.status} translate>Загрузка продуктов…</Text>
          : loadError ? <View style={styles.status}>
            <Text accessibilityRole="alert" style={styles.error} translate>{loadError}</Text>
            {onRetry ? <FastPressable accessibilityRole="button" onPress={onRetry} style={styles.retry}>
              <Text style={styles.link} translate>Повторить загрузку</Text>
            </FastPressable> : null}
          </View>
          : matches.length ? matches.map((option, index) => {
            const active = option.id === value;
            return <React.Fragment key={option.id}>
              {option.group && (index === 0 || matches[index - 1].group !== option.group)
                ? <Text style={styles.group} translate>{option.group}</Text> : null}
              <FastPressable accessibilityRole="button" accessibilityState={{ selected: active, disabled: !!option.disabled }}
                disabled={option.disabled} onPress={() => choose(option)} style={[styles.option, active && styles.optionActive]}>
                <View style={styles.optionText}>
                  <Text style={[styles.name, active && styles.nameActive, option.disabled && styles.placeholder]}>{option.name}</Text>
                  {option.detail ? <Text style={styles.detail}>{option.detail}</Text> : null}
                </View>
                <Text style={styles.detail}>{option.unit ?? ''}{active ? ' ✓' : ''}</Text>
              </FastPressable>
            </React.Fragment>;
          })
          : <Text style={styles.status} translate>{allowCustomValue
            ? search.trim() ? 'Это название сохранится в документе.' : 'Выберите из списка или введите название.'
            : search.trim() ? 'Продукты не найдены. Попробуйте другое название.' : 'Нет доступных продуктов'}</Text>}
      </SheetScrollView>
    </BottomSheet>
  </View>;
}

const styles = StyleSheet.create({
  field: { gap: 4, minWidth: 0 },
  control: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderWidth: 1,
    borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.card },
  invalid: { borderColor: colors.danger },
  disabled: { opacity: 0.5 },
  value: { flex: 1, fontSize: fontSize.sm, color: colors.textPrimary },
  placeholder: { color: colors.textMuted },
  error: { fontSize: 12, color: colors.danger },
  search: { minHeight: 40, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, fontSize: fontSize.sm, color: colors.textPrimary },
  status: { paddingHorizontal: 16, paddingVertical: 12, color: colors.textMuted, fontSize: fontSize.sm, gap: 6 },
  retry: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  link: { color: colors.primary, fontSize: fontSize.sm },
  group: { paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.background, color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  option: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  optionActive: { backgroundColor: colors.primarySoft },
  optionText: { flex: 1, minWidth: 0 },
  name: { fontSize: fontSize.sm, color: colors.textPrimary },
  nameActive: { color: colors.primary, fontWeight: '600' },
  detail: { fontSize: 12, color: colors.textMuted },
});
