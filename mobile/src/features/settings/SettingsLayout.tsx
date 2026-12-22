import React, { createContext, useContext, useRef, useState } from 'react';
import { BackHandler, StyleSheet, useWindowDimensions, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { AnchoredSelectScope } from '@/components/Select';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Switch } from '@/components/Switch';
import { confirmEditorNavigation, useEditorDirty } from '@/components/EditorNavigationGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { useAdminSettings, useUpdateSettings, type Settings, type SettingsInput } from '@/services/api/settings';
import { AdminLoadingSkeleton } from '@/screens/admin/AdminLoadingSkeleton';
import { colors } from '@/theme';

/**
 * PWA settings.css (Poster layout): a label column of up to 293 px, a field column of up to 590 px,
 * bold section headings over a hairline and a pinned save bar. Below 768 dp the label sits above its field.
 */
const LABEL_MIN = 150;
const LABEL_MAX = 293;
const CONTROL_MAX = 590;
const COLUMN_GAP = 20;
const SECTION_GAP = 28;

type Layout = { stacked: boolean; labelWidth: number; gutter: number };
const LayoutContext = createContext<Layout>({ stacked: true, labelWidth: LABEL_MAX, gutter: 20 });
export const useSettingsLayout = () => useContext(LayoutContext);

/** CSS grid `minmax(150px, 293px) minmax(0, 590px)`: free space is shared equally until the label column is full. */
function labelColumn(width: number) {
  const available = width - COLUMN_GAP;
  return Math.max(LABEL_MIN, Math.min(LABEL_MAX, LABEL_MIN + (available - LABEL_MIN) / 2));
}

/** Settings page frame: read-only note, the sections and a pinned «Сохранить» bar. */
export function SettingsForm({ children, editable, dirty, saving = false, canSave = true, onSave, error, focusRef }: {
  children: React.ReactNode;
  editable: boolean;
  /** Pages whose settings all save instantly pass undefined and get no save bar. */
  dirty?: boolean;
  saving?: boolean;
  canSave?: boolean;
  onSave?: () => unknown;
  error?: string;
  /** A block to scroll to once laid out (PWA anchor links such as #cash-shift-settings). */
  focusRef?: React.RefObject<View | null>;
}) {
  const { width } = useWindowDimensions();
  const scroll = useRef<ScrollView>(null);
  const content = useRef<View>(null);
  const focused = useRef(false);
  const focus = React.useCallback(() => {
    const target = focusRef?.current;
    if (focused.current || !target || !content.current) return;
    target.measureLayout(content.current, (_, y) => {
      focused.current = true;
      scroll.current?.scrollTo({ y, animated: false });
    });
  }, [focusRef]);
  const gutter = width < 640 ? 12 : 20;
  const [contentWidth, setContentWidth] = useState(0);
  const layout = React.useMemo<Layout>(() => ({
    stacked: width < 768,
    labelWidth: labelColumn(contentWidth || width - gutter * 2),
    gutter,
  }), [contentWidth, gutter, width]);
  const withFooter = editable && dirty !== undefined && !!onSave;
  return <AnchoredSelectScope>
    <View style={styles.page}>
      <ScrollView ref={scroll} style={styles.scroll} contentContainerStyle={[styles.content, { paddingHorizontal: gutter }]}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {!editable ? <Text style={styles.readonly} translate>Настройки доступны только для просмотра.</Text> : null}
        <View ref={content} collapsable={false} style={styles.sections} onLayout={(event) => {
          setContentWidth(event.nativeEvent.layout.width);
          focus();
        }}
          pointerEvents={editable ? 'auto' : 'none'} accessibilityState={{ disabled: !editable }}>
          <LayoutContext.Provider value={layout}>{children}</LayoutContext.Provider>
          {error ? <SettingsHint tone="danger" alert>{error}</SettingsHint> : null}
        </View>
      </ScrollView>
      {withFooter ? <View style={[styles.footer, { paddingHorizontal: gutter }]}>
        <Button title={saving ? 'Сохраняем…' : 'Сохранить'} size="md" disabled={!dirty || !canSave || saving}
          onPress={() => void onSave()} style={styles.saveButton} />
        <Text accessibilityLiveRegion="polite" style={[styles.status, dirty && styles.statusDirty]} translate>
          {dirty ? 'Есть несохранённые изменения' : 'Все изменения сохранены'}
        </Text>
      </View> : null}
    </View>
  </AnchoredSelectScope>;
}

export function SettingsSection({ title, strong, intro, children }: {
  title?: string;
  /** PWA `.settings-page--general`: a bolder heading. */
  strong?: boolean;
  intro?: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useT();
  const { gutter } = useSettingsLayout();
  return <View style={styles.section}>
    {title ? <View style={[styles.sectionHeading, { marginHorizontal: -gutter, paddingHorizontal: gutter }]}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, strong && styles.sectionTitleStrong]} translate>{title}</Text>
    </View> : null}
    {intro ? <Text style={styles.sectionIntro}>{translateNode(intro, t)}</Text> : null}
    {children}
  </View>;
}

/** One Poster row: the label on the left, the control and its grey hint on the right. */
export function SettingsRow({ label, hint, hintTone, children, toggle = false }: {
  label?: string;
  hint?: React.ReactNode;
  hintTone?: HintTone;
  children?: React.ReactNode;
  /** A row whose control is a single switch: on phones the switch stays beside the label. */
  toggle?: boolean;
}) {
  const { stacked, labelWidth } = useSettingsLayout();
  const hintNode = hint ? <SettingsHint tone={hintTone} flush={stacked && toggle}>{hint}</SettingsHint> : null;
  if (stacked && toggle) {
    return <View style={[styles.row, styles.stackedRow]}>
      <View style={styles.toggleLine}>
        <Text style={[styles.label, styles.toggleLabel]} translate>{label}</Text>
        {children}
      </View>
      {hintNode}
    </View>;
  }
  if (stacked) {
    return <View style={[styles.row, styles.stackedRow]}>
      {label ? <Text style={[styles.label, styles.stackedLabel]} translate>{label}</Text> : null}
      <View style={styles.control}>{children}{hintNode}</View>
    </View>;
  }
  return <View style={[styles.row, styles.wideRow]}>
    <Text style={[styles.label, styles.wideLabel, { width: labelWidth }]} translate>{label ?? ''}</Text>
    <View style={[styles.control, styles.wideControl, toggle && styles.toggleControl]}>{children}{hintNode}</View>
  </View>;
}

type HintTone = 'warning' | 'danger' | 'success';

/** Translates the plain strings of a hint, fragments included; links and values keep their own text. */
function translateNode(node: React.ReactNode, t: (text: string) => string): React.ReactNode {
  return React.Children.map(node, (child) => {
    if (typeof child === 'string') return t(child);
    if (React.isValidElement<{ children?: React.ReactNode }>(child) && child.type === React.Fragment) return translateNode(child.props.children, t);
    return child;
  });
}
const HINT_TONES: Record<HintTone, TextStyle> = {
  warning: { color: colors.warning },
  danger: { color: colors.danger },
  success: { color: colors.success },
};

/** Grey 13 px note under a field; strings inside are translated, nested links keep their own text. */
export function SettingsHint({ tone, flush = false, alert = false, style, children }: {
  tone?: HintTone;
  flush?: boolean;
  alert?: boolean;
  style?: StyleProp<TextStyle>;
  children: React.ReactNode;
}) {
  const t = useT();
  return <Text accessibilityRole={alert ? 'alert' : undefined} style={[styles.hint, flush && styles.hintFlush, tone && HINT_TONES[tone], style]}>
    {translateNode(children, t)}
  </Text>;
}

/** A link inside a hint (PWA `.settings-hint a`). */
export function SettingsLink({ children, onPress }: { children: string; onPress: () => void }) {
  return <Text accessibilityRole="link" style={styles.link} onPress={onPress} translate>{children}</Text>;
}

export function SettingsCheck({ label, hint, translateHint = true, checked, onChange, disabled = false }: {
  label: string;
  hint?: React.ReactNode;
  /** False for a value from the settings (the cafe name), which must not be translated. */
  translateHint?: boolean;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const t = useT();
  return <FormCheckbox checked={checked} disabled={disabled} alignTop gap={10} accessibilityLabel={label} onChange={onChange}>
    <Text style={styles.checkLabel} translate>{label}</Text>
    {hint ? <Text style={styles.checkHint}>{translateHint ? translateNode(hint, t) : hint}</Text> : null}
  </FormCheckbox>;
}

/** PWA SettingsSwitch: an independent on/off setting, the switch left of its label. A choice from a list stays SettingsCheck. */
export function SettingsSwitch({ label, hint, translateHint = true, checked, onChange, disabled = false }: {
  label: string;
  hint?: React.ReactNode;
  /** False for a value from the settings (the cafe name), which must not be translated. */
  translateHint?: boolean;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const t = useT();
  return <Switch checked={checked} disabled={disabled} accessibilityLabel={label} onChange={onChange}>
    <Text style={styles.checkLabel} translate>{label}</Text>
    {hint ? <Text style={styles.checkHint}>{translateHint ? translateNode(hint, t) : hint}</Text> : null}
  </Switch>;
}

export function SettingsChecks({ children }: { children: React.ReactNode }) {
  return <View style={styles.checks}>{children}</View>;
}

/** PWA `.settings-code`: an address or key shown for copying. */
export function SettingsCode({ children, style, numberOfLines, translate = false }: {
  children: React.ReactNode;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  translate?: boolean;
}) {
  return <Text selectable numberOfLines={numberOfLines} style={[styles.code, style]} translate={translate}>{children}</Text>;
}

/** PWA `.poster-value-unit`: a 36 px field with its unit in a grey box on the right. */
export function SettingsValueUnit({ suffix, invalid = false, style, inputStyle, ...props }: React.ComponentProps<typeof TextInput> & {
  suffix: string;
  invalid?: boolean;
  style?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
}) {
  return <View style={[styles.valueUnit, style]}>
    <TextInput {...props} style={[settingsStyles.input, styles.valueUnitInput, invalid && settingsStyles.invalid, inputStyle]} />
    <View style={styles.valueUnitSuffix}><Text style={styles.valueUnitText} translate>{suffix}</Text></View>
  </View>;
}

/** PWA `<input type="checkbox">` in the settings tables (18 px, primary when checked). */
export function SettingsTableCheckbox({ checked, onChange, disabled = false, accessibilityLabel }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
}) {
  return <FastPressable accessibilityRole="checkbox" accessibilityLabel={accessibilityLabel} accessibilityState={{ checked, disabled }}
    disabled={disabled} hitSlop={12} onPress={() => onChange(!checked)}
    style={[styles.tableCheckbox, checked && styles.tableCheckboxChecked, disabled && styles.disabled]}>
    {checked ? <PwaIcon name="check" size={13} color={colors.white} strokeWidth={3} /> : null}
  </FastPressable>;
}

export function SettingsLoadError({ error }: { error: unknown }) {
  return <View style={styles.loadError}><Text accessibilityRole="alert" style={styles.loadErrorText}>{apiError(error)}</Text></View>;
}

/** Loading and error states shared by the settings pages. */
export function SettingsGate({ query, children }: {
  query: { isPending: boolean; isError: boolean; error: unknown; data?: unknown };
  children: () => React.ReactNode;
}) {
  if (query.isPending) return <AdminLoadingSkeleton layout="form" />;
  if (query.isError || !query.data) return <SettingsLoadError error={query.error} />;
  return <>{children()}</>;
}

/** Android back on a dirty page asks the shared unsaved-changes dialog; leaving restores the saved values. */
export function useSettingsBackGuard(active: boolean, discard: () => void) {
  const latest = useRef(discard);
  latest.current = discard;
  React.useEffect(() => {
    if (!active) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      confirmEditorNavigation(() => latest.current());
      return true;
    });
    return () => back.remove();
  }, [active]);
}

function sameValue(left: unknown, right: unknown) {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Draft of the /admin/settings fields shown on one settings page (PWA useSettingsDraft).
 * Only the fields that differ from the saved settings are sent, so pages never overwrite each other.
 */
export function useSettingsDraft<F extends object>({ read, patch, validate }: {
  read: (data: Settings) => F;
  /** Turns the changed fields into the request body; returns null while a value is invalid. */
  patch?: (changes: Partial<F>, data: Settings) => SettingsInput | null;
  /** Rejects an edit with a message (for example, no payment method left). */
  validate?: (next: F) => string | null;
}) {
  const t = useT();
  const { canEditSection } = usePermissions();
  const editable = canEditSection('settings');
  const settings = useAdminSettings();
  const update = useUpdateSettings();
  const push = useNotifications((state) => state.push);
  const [draft, setDraft] = useState<F | null>(null);
  const version = useRef(0);
  const baseline = settings.data ? read(settings.data) : null;
  const form = draft ?? baseline;
  const changes: Partial<F> = {};
  if (draft && baseline) {
    for (const key of Object.keys(draft) as (keyof F)[]) {
      if (!sameValue(draft[key], baseline[key])) changes[key] = draft[key];
    }
  }
  const changed = Object.keys(changes).length > 0;
  const dirty = draft !== null && (update.isPending || changed);
  const body = settings.data && changed ? (patch ? patch(changes, settings.data) : changes as SettingsInput) : null;
  const valid = !changed || body !== null;

  async function save() {
    if (!editable || !dirty || !draft || update.isPending || !body) return false;
    const current = version.current;
    try {
      await update.mutateAsync(body);
      if (version.current !== current) return false;
      setDraft((latest) => latest === draft ? null : latest);
      push({ message: t('Настройки сохранены'), type: 'success', at: new Date().toISOString() });
      return true;
    } catch (failure) {
      push({ message: apiError(failure), type: 'error', at: new Date().toISOString() });
      return false;
    }
  }
  useEditorDirty(editable && dirty, save);
  useSettingsBackGuard(editable && dirty, () => {
    version.current++;
    setDraft(null);
  });

  // Async callers (geolocation) must build on the latest draft, not on the render they started in.
  const latest = useRef(form);
  latest.current = form;
  function edit(change: (current: F) => F) {
    if (!latest.current) return;
    const next = change(latest.current);
    const problem = validate?.(next);
    if (problem) {
      push({ message: t(problem), type: 'error', at: new Date().toISOString() });
      return;
    }
    version.current++;
    latest.current = next;
    setDraft(next);
  }
  function set<K extends keyof F>(key: K, value: F[K]) {
    edit((current) => ({ ...current, [key]: value }));
  }

  return {
    settings, data: settings.data, form, set, edit, dirty, valid, save, editable,
    saving: update.isPending,
  };
}

/** PWA poster-workspace controls: 36 px fields and buttons with an 8 px radius. */
export const settingsStyles = StyleSheet.create({
  input: {
    height: 36, minHeight: 36, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.white,
    paddingHorizontal: 10, paddingVertical: 0, fontSize: 14, color: colors.textPrimary,
  },
  textArea: { height: undefined, minHeight: 80, paddingVertical: 8, textAlignVertical: 'top' },
  invalid: { borderColor: colors.danger },
  select: { height: 36, borderRadius: 8, paddingHorizontal: 10 },
  button: { height: 36, borderRadius: 8, paddingHorizontal: 16 },
  inline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  muted: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  /** PWA `.poster-workspace table`. */
  tableHead: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: colors.border },
  tableHeadCell: { paddingVertical: 12, paddingHorizontal: 10, color: colors.textMuted, fontSize: 12, lineHeight: 16 },
  tableRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: '#EDF1F7' },
  tableCell: { paddingVertical: 8, paddingHorizontal: 10 },
  tableText: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
});

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  scroll: { flex: 1 },
  content: { flexGrow: 1, paddingTop: 16, paddingBottom: 24 },
  readonly: { marginBottom: 12, color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  // Every section opens with a 28 px gap; the first one's is taken back here (PWA `.settings-section + .settings-section`).
  sections: { marginTop: -SECTION_GAP },
  section: { marginTop: SECTION_GAP },
  sectionHeading: { marginBottom: 8, paddingBottom: 12, borderBottomWidth: 1, borderColor: colors.border },
  sectionTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '600', lineHeight: 26 },
  sectionTitleStrong: { fontWeight: '700' },
  sectionIntro: { maxWidth: 903, marginTop: 12, marginBottom: 4, color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  row: { paddingVertical: 10 },
  wideRow: { flexDirection: 'row', alignItems: 'flex-start', gap: COLUMN_GAP },
  stackedRow: { gap: 6 },
  label: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  wideLabel: { paddingTop: 8 },
  stackedLabel: { color: colors.textSecondary, fontWeight: '500' },
  toggleLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  toggleLabel: { flex: 1, minWidth: 0 },
  control: { minWidth: 0 },
  wideControl: { flex: 1, maxWidth: CONTROL_MAX },
  toggleControl: { paddingTop: 6, alignItems: 'flex-start' },
  hint: { marginTop: 8, color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  hintFlush: { marginTop: 0 },
  link: { color: colors.primary },
  checks: { gap: 14, paddingTop: 8 },
  checkLabel: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  checkHint: { marginTop: 3, color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  code: {
    minWidth: 0, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.background,
    color: colors.textPrimary, fontSize: 13, lineHeight: 20,
  },
  valueUnit: { flexDirection: 'row', alignItems: 'stretch', minWidth: 0 },
  valueUnitInput: { flex: 1, minWidth: 0, borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  valueUnitSuffix: {
    minWidth: 32, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderLeftWidth: 0,
    borderColor: colors.border, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: colors.slate100,
  },
  valueUnitText: { color: colors.textMuted, fontSize: 13 },
  tableCheckbox: {
    width: 18, height: 18, borderRadius: 3, borderWidth: 1, borderColor: colors.textMuted, backgroundColor: colors.card,
    alignItems: 'center', justifyContent: 'center',
  },
  tableCheckboxChecked: { borderColor: colors.primary, backgroundColor: colors.primary },
  disabled: { opacity: 0.5 },
  footer: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 8, paddingVertical: 14,
    borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card,
  },
  saveButton: { height: 36, minWidth: 120, borderRadius: 8 },
  status: { color: colors.textMuted, fontSize: 13 },
  statusDirty: { color: colors.warning },
  loadError: { margin: 16, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(239, 68, 68, 0.20)', backgroundColor: colors.dangerSoft, padding: 12 },
  loadErrorText: { color: colors.danger, fontSize: 14 },
});
