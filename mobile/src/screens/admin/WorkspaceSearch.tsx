import React from 'react';
import { StyleSheet, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { TextInput } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';

/** Port of PWA WorkspaceSearch: a 36px field with a magnifier and a clear ×; the whole row on phones, 200px on tablets. */
export function WorkspaceSearch({ value, onChange, label, placeholder = 'Быстрый поиск', maxLength, style }: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  maxLength?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useT();
  const phone = useWindowDimensions().width < 640;
  return <View style={[styles.search, phone ? styles.phone : styles.tablet, style]}>
    <PwaIcon name="search" size={16} color={colors.textLight} />
    <TextInput accessibilityLabel={label} placeholder={placeholder} value={value} onChangeText={onChange} maxLength={maxLength}
      autoCorrect={false} returnKeyType="search" style={styles.input} />
    {value ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Очистить')}: ${t(label)}`} onPress={() => onChange('')}
      style={styles.clear}><PwaIcon name="close" size={14} color={colors.textLight} /></FastPressable> : null}
  </View>;
}

const styles = StyleSheet.create({
  search: { height: 36, flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 9, paddingRight: 3, borderWidth: 1,
    borderColor: colors.border, borderRadius: 8, backgroundColor: colors.card },
  phone: { width: '100%' },
  tablet: { width: 200 },
  input: { flex: 1, minWidth: 0, height: 34, paddingVertical: 0, fontSize: 14, color: colors.textPrimary },
  clear: { width: 26, height: 28, alignItems: 'center', justifyContent: 'center' },
});
