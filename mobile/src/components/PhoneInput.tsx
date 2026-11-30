import React from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Select } from '@/components/Select';
import { TextInput } from '@/components/typography';
import { colors, radius } from '@/theme';

/** Port of PWA components/PhoneInput.tsx: country code (+996 / +7) and the local number. */
const PHONE_CODES = ['+996', '+7'] as const;
type PhoneCode = (typeof PHONE_CODES)[number];
const CODE_OPTIONS = PHONE_CODES.map((code) => ({ value: code, label: code, translate: false }));

export const ACCOUNT_PHONE_ERROR = 'Введите 9 цифр после +996 или 10 цифр после +7.';

export function isAccountPhone(phone: string) {
  return /^(?:\+996\d{9}|\+7\d{10})$/.test(phone);
}

export function splitPhone(value: string, fallback: PhoneCode = '+996') {
  const compact = value.replace(/[\s().-]/g, '');
  for (const code of PHONE_CODES) {
    if (compact.startsWith(code)) return { code, number: compact.slice(code.length) };
  }
  if (/^996\d{9}$/.test(compact)) return { code: '+996' as const, number: compact.slice(3) };
  if (/^[78]\d{10}$/.test(compact)) return { code: '+7' as const, number: compact.slice(1) };
  const number = fallback === '+996' && /^0\d{9}$/.test(compact) ? compact.slice(1) : compact;
  return { code: fallback, number };
}

/** Next stored value after the number field changes, or null when the input is rejected (PWA onChange). */
export function nextPhoneValue(input: string, code: PhoneCode) {
  const next = splitPhone(input, code);
  if (!/^\+?\d*$/.test(next.number)) return null;
  return next.number.startsWith('+') ? next.number : next.code + next.number;
}

export function PhoneInput({ value, onChange, disabled = false, compact = false, autoFocus }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  compact?: boolean;
  autoFocus?: boolean;
}) {
  const { code, number } = splitPhone(value);
  const [focused, setFocused] = React.useState(false);
  const height = compact ? 36 : 44;
  return (
    <View style={[styles.frame, { height, borderRadius: compact ? 6 : radius.md }, focused && styles.focused, disabled && styles.disabled]}>
      <Select<PhoneCode> title="Код страны" value={code} options={CODE_OPTIONS} disabled={disabled}
        style={{ ...styles.code, height: height - 2 }}
        onChange={(next) => onChange(next + number.replace(/\D/g, ''))} />
      <TextInput
        accessibilityLabel="Номер телефона"
        style={[styles.number, { fontSize: compact ? 14 : 15 }]}
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        autoComplete="off"
        autoFocus={autoFocus}
        value={number}
        editable={!disabled}
        placeholder={code === '+996' ? '555 123 456' : '912 345-67-89'}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={(text) => {
          const next = nextPhoneValue(text, code);
          if (next !== null) onChange(next);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    flexDirection: 'row',
    alignItems: 'stretch',
    width: '100%',
    minWidth: 0,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  focused: { borderColor: colors.primary },
  disabled: { opacity: 0.6 },
  code: {
    width: 84,
    borderWidth: 0,
    borderRightWidth: 1,
    borderRadius: 0,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingLeft: 8,
    paddingRight: 4,
  },
  number: { flex: 1, minWidth: 0, paddingHorizontal: 12, color: colors.textPrimary },
});
