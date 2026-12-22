import { ActivityIndicator, View } from '@/components/themed';
import React from 'react';
import { Platform, StyleSheet, useWindowDimensions, type StyleProp, type TextInputInstance as NativeTextInput, type TextInputProps, type ViewStyle } from 'react-native';
import { Text, TextInput } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import { cardShadow, colors, fontSize, radius, spacing } from '@/theme';

export const notify = (message: string, type: 'success' | 'error' | 'danger') =>
  useNotifications.getState().push({ message, type, at: new Date().toISOString() });

/** Runs a change and reports it in a toast; false when it failed. */
export async function act(work: () => Promise<unknown>, ok: string) {
  try {
    await work();
    notify(ok, 'success');
    return true;
  } catch (error) {
    notify(apiError(error), 'error');
    return false;
  }
}

/** PWA decimal fields: a comma becomes a point, everything else but digits is dropped. */
export const decimalText = (value: string) => value.replace(',', '.').replace(/[^\d.]/g, '');
export const digitsText = (value: string, max: number) => value.replace(/\D/g, '').slice(0, max);

/** Центрированная карточка (PWA `fixed inset-0 flex items-center justify-center px-4` + `rounded-2xl p-5`). */
export function Dialog({ onClose, children, maxWidth }: { onClose: () => void; children: React.ReactNode; maxWidth: number }) {
  const { width } = useWindowDimensions();
  const panelStyle: ViewStyle = { width: Math.min(width - 32, maxWidth), borderRadius: 16 };
  // The panel always adds a 10px spacer below the body, so the content keeps 20 − 10 at the bottom.
  return <BottomSheet visible presentation="dialog" centerInViewport hideHandle hideHeader onClose={onClose} panelStyle={panelStyle}
    maxHeight="88%" paddingBottomInset={0} bodyStyle={styles.dialogBody}>
    <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.dialogContent}>{children}</SheetScrollView>
  </BottomSheet>;
}

/** PWA `.input`: focus:border-primary + focus:ring-2 ring-primary/15. */
export function PlatformInput({ containerStyle, inputRef, style, onFocus, onBlur, compact = false, suffix, ...props }: TextInputProps & {
  containerStyle?: StyleProp<ViewStyle>; inputRef?: React.Ref<NativeTextInput>;
  /** PWA `input h-9`. */
  compact?: boolean;
  /** The unit drawn inside the field at its right. */
  suffix?: string;
}) {
  const [focused, setFocused] = React.useState(false);
  return <View style={containerStyle}>
    {focused ? <View pointerEvents="none" style={styles.inputRing} /> : null}
    <TextInput {...props} ref={inputRef}
      style={[styles.input, compact && styles.inputCompact, focused && styles.inputFocused, props.editable === false && styles.inputDisabled,
        suffix ? { paddingRight: 18 + suffix.length * 8 } : null, style]}
      onFocus={(event) => { setFocused(true); onFocus?.(event); }} onBlur={(event) => { setFocused(false); onBlur?.(event); }} />
    {suffix ? <View pointerEvents="none" style={styles.suffix}><Text style={styles.suffixText} translate>{suffix}</Text></View> : null}
  </View>;
}

/** PWA Spinner h-7 w-7 in `flex justify-center py-16`: top-aligned, not centred on the screen. */
export function PageSpinner() {
  return <View style={styles.pageSpinner}><ActivityIndicator color={colors.primary} size={Platform.OS === 'android' ? 28 : 'small'} /></View>;
}

/** The PWA has no pull-to-refresh; show the native indicator only for a real pull, not for polling or saves. */
export function usePullRefresh() {
  const [refreshing, setRefreshing] = React.useState(false);
  const mounted = React.useRef(true);
  React.useEffect(() => () => { mounted.current = false; }, []);
  return {
    refreshing,
    run: (work: () => Promise<unknown>) => {
      setRefreshing(true);
      void work().finally(() => { if (mounted.current) setRefreshing(false); });
    },
  };
}

/** PWA `<section class="card p-5">`: a title, a grey line under it and the content. */
export function PageCard({ title, intro, children }: { title: string; intro?: React.ReactNode; children: React.ReactNode }) {
  return <View style={[platformStyles.card, { padding: 20 }]}>
    <Text style={platformStyles.heading} accessibilityRole="header" translate>{title}</Text>
    {intro ? <Text style={styles.intro} translate>{intro}</Text> : null}
    <View style={{ marginTop: spacing.lg }}>{children}</View>
  </View>;
}

/** A labelled field of a form. `hint` is already in the reader's language when it carries values. */
export function FormField({ label, hint, style, children }: { label: string; hint?: string; style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  return <View style={style}>
    <Text style={styles.fieldLabel} translate>{label}</Text>
    {children}
    {hint ? <Text style={styles.fieldHint} translate>{hint}</Text> : null}
  </View>;
}

/** PWA radio with a title and a grey line under it; `plain` — a bare `flex items-start gap-2` label without its own padding. */
export function RadioRow({ checked, onPress, title, text, plain = false, style }: { checked: boolean; onPress: () => void; title: string; text: string; plain?: boolean; style?: StyleProp<ViewStyle> }) {
  return <FastPressable accessibilityRole="radio" accessibilityState={{ checked }} onPress={onPress}
    style={({ pressed }) => [styles.radioRow, plain && styles.radioPlain, pressed && { backgroundColor: colors.background }, style]}>
    <View style={[styles.radio, checked && styles.radioOn]}>{checked ? <View style={styles.radioDot} /> : null}</View>
    <View style={platformStyles.flex}>
      <Text style={[styles.radioTitle, plain && styles.radioTitlePlain]} translate>{title}</Text>
      <Text style={[styles.small, plain && { lineHeight: 20 }]} translate>{text}</Text>
    </View>
  </FastPressable>;
}

/** PWA `btn-ghost btn-md`. */
export function GhostButton({ title, onPress, danger = false, disabled = false }: { title: string; onPress: () => void; danger?: boolean; disabled?: boolean }) {
  return <FastPressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.ghost, pressed && { backgroundColor: colors.slate100 }, disabled && { opacity: 0.5 }]}>
    <Text style={[styles.ghostText, danger && { color: colors.danger }]} translate>{title}</Text>
  </FastPressable>;
}

export function TextLink({ title, onPress }: { title: string; onPress: () => void }) {
  return <FastPressable accessibilityRole="button" onPress={onPress} hitSlop={8}>
    <Text style={styles.link} translate>{title}</Text>
  </FastPressable>;
}

export function ErrorBox({ error }: { error: unknown }) {
  return <View style={platformStyles.errorBox}><Text accessibilityRole="alert" style={platformStyles.errorText}>{apiError(error)}</Text></View>;
}

/** Styles shared by the pages of the panel. */
export const platformStyles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  content: { width: '100%', maxWidth: 1024, alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 20, gap: spacing.lg },
  heading: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, ...cardShadow },
  errorBox: { borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(239,68,68,0.2)', backgroundColor: 'rgba(239,68,68,0.05)', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  errorText: { fontSize: fontSize.sm, color: colors.danger },
  small: { fontSize: 12, lineHeight: 17, color: colors.textMuted },
});

const styles = StyleSheet.create({
  dialogBody: { paddingHorizontal: 0, paddingVertical: 0 },
  dialogContent: { padding: 20, paddingBottom: 10 },
  input: { height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.white, paddingHorizontal: 14, fontSize: 15, color: colors.textPrimary },
  inputCompact: { height: 36, paddingVertical: 0 },
  inputFocused: { borderColor: colors.primary },
  inputDisabled: { backgroundColor: colors.background, opacity: 0.7 },
  inputRing: { position: 'absolute', top: -2, left: -2, right: -2, bottom: -2, borderWidth: 2, borderRadius: radius.md + 2, borderColor: 'rgba(0,91,255,0.15)' },
  suffix: { position: 'absolute', right: 12, top: 0, bottom: 0, justifyContent: 'center' },
  suffixText: { fontSize: fontSize.sm, color: colors.textMuted },
  pageSpinner: { alignItems: 'center', paddingVertical: 64 },
  intro: { marginTop: 4, fontSize: fontSize.sm, lineHeight: 21, color: colors.textMuted },
  fieldLabel: { marginBottom: 4, fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  fieldHint: { marginTop: 4, fontSize: 12, lineHeight: 16, color: colors.textMuted },
  small: { fontSize: 12, lineHeight: 17, color: colors.textMuted },
  radioRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: radius.sm, paddingHorizontal: 4, paddingVertical: 6 },
  radioPlain: { gap: 8, paddingHorizontal: 0, paddingVertical: 0 },
  radioTitlePlain: { lineHeight: 20, fontWeight: '400' },
  radio: { marginTop: 2, width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: colors.textMuted, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  radioTitle: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  ghost: { height: 40, justifyContent: 'center', borderRadius: radius.sm, paddingHorizontal: spacing.lg },
  ghostText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  link: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },
});
