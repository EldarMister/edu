// Pieces of the marketing cards (promotion, client, group, programmes): PWA DocumentField, Radios, poster-number-unit and the editor footer.
import React, { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, type ViewStyle } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Switch } from '@/components/Switch';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { AdminLoadingSkeleton } from '@/screens/admin/AdminLoadingSkeleton';
import { colors, fontSize, radius, spacing } from '@/theme';

/** PWA QueryState: the page while its data is loading, or what went wrong and «Повторить». */
export function PageState({ query, layout }: { query: { isError: boolean; error: unknown; refetch: () => unknown }; layout?: 'form' }) {
  return <ScrollView contentContainerStyle={styles.state}>
    {query.isError ? <View style={styles.buttons}>
      <Text accessibilityRole="alert" style={styles.error}>{apiError(query.error)}</Text>
      <Button title="Повторить" variant="secondary" size="md" onPress={() => void query.refetch()} />
    </View> : <AdminLoadingSkeleton layout={layout} />}
  </ScrollView>;
}

/** PWA DocumentField: the label beside the control from 640px, above it on a phone; `hint` is the PWA InfoHint. */
export function DocumentField({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  const t = useT();
  const wide = useWindowDimensions().width >= 640;
  const [open, setOpen] = useState(false);
  return <View accessibilityLabel={t(label)} style={[styles.field, wide && styles.fieldWide]}>
    <View style={[styles.labelBox, wide && styles.labelWide]}>
      <Text style={styles.label} translate>{label}</Text>
      {hint ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t(label)}: ${t('подробнее')}`}
        accessibilityState={{ expanded: open }} hitSlop={8} onPress={() => setOpen((value) => !value)}>
        <PwaIcon name="info" size={15} color={open ? colors.primary : colors.textMuted} />
      </FastPressable> : null}
    </View>
    <View style={styles.control}>
      {hint && open ? <View style={styles.hintBox}>{hint}</View> : null}
      {children}
    </View>
  </View>;
}

export function Note({ children, tone }: { children: ReactNode; tone?: 'warning' }) {
  return <Text accessibilityRole={tone ? 'alert' : undefined} style={[styles.note, tone === 'warning' && styles.warning]} translate>{children}</Text>;
}

/** A choice of one, as radio buttons in the warehouse and menu cards. */
export function Radios<T extends string>({ labels, value, onChange, disabled, unavailable = [] }: {
  labels: Record<T, string>; value: T; onChange: (value: T) => void; disabled?: boolean; unavailable?: T[];
}) {
  return <View accessibilityRole="radiogroup" style={styles.choices}>
    {(Object.keys(labels) as T[]).map((key) => {
      const off = !!disabled || unavailable.includes(key);
      const checked = key === value;
      return <FastPressable key={key} accessibilityRole="radio" accessibilityLabel={labels[key]} accessibilityState={{ checked, disabled: off }}
        disabled={off} onPress={() => onChange(key)} style={styles.choice}>
        <View style={[styles.radio, checked && styles.radioOn]}>{checked ? <View style={styles.radioDot} /> : null}</View>
        <Text style={[styles.text, off && styles.mutedText]} translate>{labels[key]}</Text>
      </FastPressable>;
    })}
  </View>;
}

/** PWA Switch with its label. The label stands beside the switch, not inside it: there it would take the whole line and push the next one down. */
export function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <View style={styles.toggle}>
    <Switch accessibilityLabel={label} checked={checked} onChange={onChange} disabled={disabled} style={styles.toggleSwitch} />
    <Text accessible={false} suppressHighlighting onPress={disabled ? undefined : () => onChange(!checked)} style={[styles.text, styles.toggleLabel]} translate>{label}</Text>
  </View>;
}

/** PWA poster-number-unit: the number with its unit at the right. */
export function NumberUnit({ label, value, onChange, unit, disabled, keyboardType = 'decimal-pad', placeholder, style }: {
  label: string; value: string; onChange: (value: string) => void; unit: ReactNode; disabled?: boolean;
  keyboardType?: 'decimal-pad' | 'number-pad'; placeholder?: string; style?: ViewStyle;
}) {
  return <View style={[styles.numberUnit, style]}>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled} keyboardType={keyboardType}
      placeholder={placeholder} style={styles.numberInput} />
    <View style={styles.unit}>{typeof unit === 'string' ? <Text style={styles.unitText} translate>{unit}</Text> : unit}</View>
  </View>;
}

/** PWA btn-ghost: a text button of the editor footer. */
export function GhostButton({ title, onPress, disabled, danger }: { title: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return <FastPressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
    style={[styles.ghost, disabled && styles.disabled]}>
    <Text style={[styles.ghostText, danger && styles.dangerText]} translate>{title}</Text>
  </FastPressable>;
}

/** The bottom of an editor: «Сохранить», the other buttons and what went wrong. */
export function EditorFooter({ submitLabel, pending, disabled, onSubmit, onClose, closeLabel = 'Отмена', error, children }: {
  /** Leave out for a page that is only read. */
  submitLabel?: string; pending?: boolean; disabled?: boolean; onSubmit?: () => void; onClose: () => void; closeLabel?: string;
  error?: string; children?: ReactNode;
}) {
  return <View style={styles.footer}>
    <View style={styles.buttons}>
      {submitLabel && onSubmit ? <Button title={pending ? 'Сохраняем…' : submitLabel} size="md" fontWeight="600"
        disabled={disabled || pending} onPress={onSubmit} style={styles.save} /> : null}
      <GhostButton title={closeLabel} onPress={onClose} />
      {children}
    </View>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  state: { padding: spacing.lg, gap: spacing.md },
  field: { gap: 6 },
  fieldWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  labelBox: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  labelWide: { width: 190, paddingTop: 10 },
  label: { fontSize: 14, color: colors.textSecondary },
  control: { flex: 1, minWidth: 0, maxWidth: 576, gap: 4 },
  hintBox: { gap: spacing.sm, marginBottom: spacing.sm, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.card },
  note: { fontSize: 12, lineHeight: 18, color: colors.textMuted },
  warning: { marginTop: 4, color: colors.warning },
  text: { fontSize: 14, color: colors.textPrimary },
  mutedText: { color: colors.textMuted },
  choices: { minHeight: 36, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 22, rowGap: 8 },
  choice: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 8 },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.card },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  toggle: { minHeight: 36, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 10 },
  toggleSwitch: { minHeight: 20 },
  toggleLabel: { flexShrink: 1 },
  numberUnit: { width: 200, maxWidth: '100%', height: 40, flexDirection: 'row', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    backgroundColor: colors.white, overflow: 'hidden' },
  numberInput: { flex: 1, minWidth: 0, paddingHorizontal: spacing.md, fontSize: fontSize.sm, color: colors.textPrimary },
  unit: { minWidth: 44, alignItems: 'center', justifyContent: 'center', borderLeftWidth: 1, borderLeftColor: colors.border,
    backgroundColor: colors.background },
  unitText: { fontSize: fontSize.sm, color: colors.textSecondary },
  footer: { gap: spacing.sm },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  save: { minWidth: 128 },
  ghost: { minHeight: 40, paddingHorizontal: spacing.md, justifyContent: 'center' },
  ghostText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  dangerText: { color: colors.danger },
  disabled: { opacity: 0.5 },
  error: { fontSize: 14, color: colors.danger },
});

/** Shared by the pages of the section: the body of a card, its fields and texts. */
export const formStyles = StyleSheet.create({
  surface: { backgroundColor: colors.card },
  page: { padding: spacing.lg, paddingBottom: 64 },
  form: { gap: spacing.lg, paddingTop: spacing.sm },
  input: { minHeight: 40, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md,
    fontSize: fontSize.sm, color: colors.textPrimary, backgroundColor: colors.white },
  area: { minHeight: 80, paddingVertical: spacing.sm, textAlignVertical: 'top' },
  date: { width: 200, maxWidth: '100%' },
  unitText: styles.unitText,
  text: styles.text,
  note: styles.note,
  value: { paddingVertical: spacing.sm, fontSize: 14, color: colors.textPrimary },
  link: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },
  muted: { fontSize: fontSize.sm, lineHeight: 22, color: colors.textMuted },
  error: styles.error,
  dialogText: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  choices: styles.choices,
});

/** The windows of the section (PWA Modal): the buttons at the right, the text of the body. */
export const dialogStyles = StyleSheet.create({
  footer: { alignItems: 'flex-end' },
  field: { gap: 6 },
  text: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  strong: { fontWeight: '600', color: colors.textPrimary },
  file: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  filename: { flexShrink: 1 },
  errors: { gap: 4 },
  more: { paddingVertical: spacing.sm },
});
