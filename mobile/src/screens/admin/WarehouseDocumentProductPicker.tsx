import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Text, TextInput } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { colors, fontSize, radius } from '@/theme';

export type ProductChoice = { id: string; name: string; unit?: string; group?: string; detail?: string; disabled?: boolean };

/**
 * PWA DocumentProductPicker: keeps the selected ID until another product is explicitly chosen. Its list opens 4px
 * below the field (above when less than the list fits), as wide as the field but at least 260, up to 260 high.
 */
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
  const t = useT();
  const [search, setSearch] = useState('');
  const selectedName = options.find((option) => option.id === value)?.name ?? fallbackName ?? (allowCustomValue ? value : '');
  const unavailable = loading || !!loadError;
  const query = search.trim().toLocaleLowerCase('ru');
  const matches = unavailable ? [] : options.filter((option) =>
    `${option.name} ${option.group ?? ''} ${option.detail ?? ''}`.toLocaleLowerCase('ru').includes(query));
  const hint = loading ? 'Загрузка продуктов…' : loadError ? 'Не удалось загрузить продукты' : placeholder ?? 'Выберите продукт…';

  return <View style={styles.field}>
    <AnchoredDropdown label={label} disabled={disabled} autoOpen={autoOpen} onOpen={() => setSearch('')} fit width={260} height={260 + SEARCH_HEIGHT} offset={4}
      buttonStyle={[styles.control, !!error && styles.invalid]} popupStyle={styles.popup}
      trigger={(open) => <>
        <Text numberOfLines={1} style={[styles.value, !selectedName && styles.placeholder]} translate={!selectedName}>
          {selectedName || hint}
        </Text>
        <View style={open && styles.flipped}><PwaIcon name="chevronDown" size={12} color={colors.textMuted} strokeWidth={1.5} /></View>
      </>}>
      {(close) => <>
        {/* The PWA filters while typing in the field itself; here the search sits at the top of the list. */}
        <View style={styles.searchWrap}>
          <TextInput value={search} placeholder={t(hint)} accessibilityLabel={label} autoCorrect={false} maxLength={160}
            placeholderTextColor={colors.textLight} editable={!unavailable} style={styles.search} onChangeText={(text) => {
              setSearch(text);
              if (allowCustomValue) onChange(text);
            }} />
        </View>
        <ScrollView style={styles.list} keyboardShouldPersistTaps="handled" accessibilityLabel={label}>
          {loading ? <Text accessibilityRole="text" style={styles.status} translate>Загрузка продуктов…</Text>
            : loadError ? <View style={styles.statusBox}>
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
                  disabled={option.disabled} style={[styles.option, active && styles.optionActive]} onPress={() => {
                    if (option.id !== value) onChange(option.id);
                    close();
                    onSelected?.();
                  }}>
                  <View style={styles.optionText}>
                    <Text style={[styles.name, active && styles.nameActive, option.disabled && styles.placeholder]}>{option.name}</Text>
                    {option.detail ? <Text style={styles.detail}>{option.detail}</Text> : null}
                  </View>
                  <Text style={styles.unit}>{option.unit ?? ''}{active ? ' ✓' : ''}</Text>
                </FastPressable>
              </React.Fragment>;
            })
            : <Text style={styles.status} translate>{allowCustomValue
              ? search.trim() ? 'Это название сохранится в документе.' : 'Выберите из списка или введите название.'
              : search.trim() ? 'Продукты не найдены. Попробуйте другое название.' : 'Нет доступных продуктов'}</Text>}
        </ScrollView>
      </>}
    </AnchoredDropdown>
    {error ? <Text style={styles.error} translate>{error}</Text> : null}
  </View>;
}

const SEARCH_HEIGHT = 44;

const styles = StyleSheet.create({
  field: { gap: 4, minWidth: 0 },
  control: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderWidth: 1,
    borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.card },
  invalid: { borderColor: colors.danger },
  value: { flex: 1, fontSize: fontSize.sm, color: colors.textPrimary },
  placeholder: { color: colors.textMuted },
  flipped: { transform: [{ rotate: '180deg' }] },
  error: { fontSize: 12, color: colors.danger },
  // fixed rounded-[3px] border border-border bg-white py-1 text-sm shadow-lg.
  popup: { borderRadius: 3, paddingHorizontal: 0, paddingVertical: 4, backgroundColor: colors.white, shadowColor: '#000',
    shadowOpacity: 0.1, shadowRadius: 15, shadowOffset: { width: 0, height: 10 } },
  searchWrap: { paddingHorizontal: 8, paddingTop: 0, paddingBottom: 4 },
  // .input h-9 in the workspace: 36 high, px 10, radius 8, 14px.
  search: { height: 36, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 8,
    fontSize: fontSize.sm, color: colors.textPrimary },
  list: { flexGrow: 0, flexShrink: 1 },
  // px-3 py-3 text-text-muted.
  status: { paddingHorizontal: 12, paddingVertical: 12, color: colors.textMuted, fontSize: fontSize.sm },
  statusBox: { paddingHorizontal: 12, paddingVertical: 12 },
  retry: { alignSelf: 'flex-start', marginTop: 8 },
  link: { color: colors.primary, fontSize: fontSize.sm },
  // bg-background px-3 py-2 text-xs font-semibold text-text-secondary.
  group: { paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.background, color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  // flex min-h-9 items-center justify-between gap-3 px-3 py-2; highlighted bg-primary/10 text-primary.
  option: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 12, paddingVertical: 8 },
  optionActive: { backgroundColor: colors.primarySoft },
  optionText: { flex: 1, minWidth: 0 },
  name: { fontSize: fontSize.sm, color: colors.textPrimary },
  nameActive: { color: colors.primary },
  // mt-0.5 block text-xs text-text-muted.
  detail: { marginTop: 2, fontSize: 12, color: colors.textMuted },
  // shrink-0 text-xs text-text-muted.
  unit: { flexShrink: 0, fontSize: 12, color: colors.textMuted },
});
