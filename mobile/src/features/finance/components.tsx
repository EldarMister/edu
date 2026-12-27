import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { FastPressable } from '@/components/FastPressable';
import { Select, type SelectOption } from '@/components/Select';
import { View } from '@/components/themed';
import { Alert, Text } from '@/components/typography';
import { Button, Field, Toggle } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, radius, spacing, useTillBlock } from '@/theme';
import { TillDialogsContext } from '@/theme/runtime';
import { RecordCard, RecordMetric, useRecordCards } from '@/screens/admin/RecordCards';
import { WorkspaceHeaderTitle } from '@/screens/admin/WorkspaceHeader';
import { LeaveFormQuestion } from '@/screens/waiter/LeaveFormQuestion';
import { Choice } from '@/screens/waiter/pos/PosParts';

const transactionCorners = {
  borderTopLeftRadius: 6,
  borderTopRightRadius: 6,
  borderBottomLeftRadius: 6,
  borderBottomRightRadius: 6,
};

export function useFinanceTransactionPanelProps() {
  const { width, height } = useWindowDimensions();
  return {
    modal: 520,
    modalTopInset: Math.min(height * 0.05, 44),
    panelStyle: width >= 640 ? transactionCorners : undefined,
  };
}

/** The scrolling body of a finance page. */
/** `form` — a white page, as the PWA has it under a form instead of a register. */
export function FinanceScroll({ form = false, children }: { form?: boolean; children: ReactNode }) {
  return <SheetScrollView style={[financeStyles.page, form && financeStyles.formPage]} contentContainerStyle={[financeStyles.body, financeStyles.inset]}
    keyboardShouldPersistTaps="handled">{children}</SheetScrollView>;
}

/** PWA EditorPage: a page in place of the register, its name and «Назад» in the header and the actions along the bottom. */
export function FinanceEditorPage({ title, onClose, children, footer }: {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode;
}) {
  const t = useT();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { close.current(); return true; });
    return () => subscription.remove();
  }, []);
  return <View style={financeStyles.page}>
    <WorkspaceHeaderTitle title={title} onBack={onClose} backLabel={t('Назад')} />
    <FinanceScroll>{children}</FinanceScroll>
    {footer ? <View style={financeStyles.pageFooter}>{footer}</View> : null}
  </View>;
}

export function FinanceForm({ title, children, onClose, onComplete, submit, submitLabel = 'Сохранить', disabled, danger,
  successMessage = null, page = false, changed = false, closeConfirm = 'guard', cancelLabel, modal, transactionDialog, screen }: {
  title: string;
  children?: ReactNode;
  onClose: () => void;
  onComplete?: () => void;
  submit: () => Promise<unknown>;
  submitLabel?: string;
  disabled?: boolean;
  danger?: boolean;
  /** Toast after a successful submit; the PWA saves finance forms silently. */
  successMessage?: string | null;
  /** PWA FormPage without `dialog`: a page in place of the register instead of a sheet. */
  page?: boolean;
  /** Unsaved changes (PWA useEditorDirty). Closing a changed form asks first. */
  changed?: boolean;
  /**
   * `guard` — PWA route editors: the shared «Есть несохранённые изменения» dialog.
   * `confirm` — PWA cash dialogs: «Закрыть форму без сохранения?», on the cash desk in a window of its own.
   */
  closeConfirm?: 'guard' | 'confirm';
  /** Secondary footer button (PWA dialog footers: «Отменить» / «Отмена» / «Назад»). */
  cancelLabel?: string;
  modal?: number;
  transactionDialog?: boolean;
  /** Draws the form itself in place of the sheet: the cash shift on the till. */
  screen?: (form: { busy: boolean; error: string; onClose: () => void; onSubmit: () => void }) => ReactNode;
}) {
  const transactionPanel = useFinanceTransactionPanelProps();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const till = useContext(TillDialogsContext);
  const submitting = useRef(false);
  const push = useNotifications((state) => state.push);
  const { markSaved, confirmClose } = useEditorDirty(changed);

  async function save(closeAfter = true): Promise<boolean> {
    if (submitting.current || disabled) return false;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await submit();
      markSaved();
      if (successMessage) push({ message: successMessage, type: 'success', at: new Date().toISOString() });
      if (closeAfter) (onComplete ?? onClose)();
      return true;
    } catch (error) {
      setError(apiError(error));
      return false;
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  // The sheet re-opens by itself while `visible` stays true, so an unconfirmed close keeps the form.
  function requestClose() {
    if (submitting.current) return;
    if (!changed) { onClose(); return; }
    if (closeConfirm === 'confirm' && till) { setLeaving(true); return; }
    if (closeConfirm === 'confirm') {
      Alert.alert('Закрыть форму без сохранения?', undefined, [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Закрыть', style: 'destructive', onPress: onClose },
      ]);
      return;
    }
    setTimeout(() => confirmClose(onClose), 0);
  }

  const question = leaving ? <LeaveFormQuestion onStay={() => setLeaving(false)} onLeave={onClose} /> : null;
  if (screen) return <>{screen({ busy, error, onClose: requestClose, onSubmit: () => void save() })}{question}</>;
  if (page) return <FinanceEditorPage title={t(title)} onClose={requestClose}
    footer={<Button title={busy ? 'Сохранение…' : submitLabel} size="md" disabled={disabled || busy} onPress={() => void save()} />}>
    <View pointerEvents={busy ? 'none' : 'auto'} style={[financeStyles.stack, financeStyles.pageForm]}>{children}</View>
    {error ? <Text accessibilityRole="alert" style={financeStyles.error}>{error}</Text> : null}
  </FinanceEditorPage>;

  const submitButton = <Button title={submitLabel} loading={busy} disabled={disabled} variant={danger ? 'danger' : 'primary'}
    onPress={() => void save()} style={cancelLabel ? financeStyles.grow : undefined} />;
  return <>
    <BottomSheet visible title={title} onClose={requestClose} draggable={!busy} maxHeight="92%"
      {...(transactionDialog ? transactionPanel : { modal })}
      footer={cancelLabel ? <View style={[financeStyles.row, !!modal && financeStyles.cancelFirst]}>
        {submitButton}
        <Button title={cancelLabel} variant="secondary" disabled={busy} onPress={requestClose} style={financeStyles.grow} />
      </View> : submitButton}>
      <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={financeStyles.body}>
        <View pointerEvents={busy ? 'none' : 'auto'} style={financeStyles.stack}>
          {children}
        </View>
        {error ? <Text accessibilityRole="alert" style={financeStyles.error}>{error}</Text> : null}
      </SheetScrollView>
    </BottomSheet>
    {question}
  </>;
}

/** PWA FinanceTable (CashShiftsPage): a scrollable report table with «Нет записей» when empty. */
export function FinanceTable({ label = 'Таблица отчёта', headers, rows, empty = 'Нет записей', amounts = [], widths = [] }: {
  label?: string;
  headers: string[];
  rows: { key: string; cells: ReactNode[]; deleted?: boolean }[];
  empty?: string;
  amounts?: number[];
  widths?: number[];
}) {
  const [room, setRoom] = useState(0);
  const total = headers.reduce((sum, _header, index) => sum + (widths[index] ?? 140), 0);
  // As a browser's table: the columns share the spare room.
  const width = (index: number) => Math.floor((widths[index] ?? 140) * Math.max(1, room / Math.max(1, total)));
  // Phones: every record is a block — the first column names it, the rest follow as labelled values.
  const cards = useRecordCards();
  if (cards && headers.length > 1) {
    const value = (cell: ReactNode, deleted?: boolean, struck = true) => typeof cell === 'string' || typeof cell === 'number'
      ? <Text style={[tableStyles.value, deleted && struck && tableStyles.struck]}>{cell}</Text> : cell;
    return <View style={[financeStyles.card, tableStyles.card]} accessibilityLabel={label}>
      {rows.length ? rows.map(({ key, cells, deleted }, index) => {
        // A last column without a heading holds the row's buttons: they go to the corner of the block.
        const tail = headers[headers.length - 1] === '' ? cells[cells.length - 1] : null;
        return <RecordCard key={key} first={index === 0} title={value(cells[0], deleted)} trailing={!deleted && tail ? tail : undefined}>
          {cells.slice(1, headers[headers.length - 1] === '' ? -1 : undefined).map((cell, cellIndex) => <RecordMetric key={cellIndex} label={headers[cellIndex + 1]}>
            {value(cell, deleted, cellIndex + 1 < cells.length - 1)}
          </RecordMetric>)}
          {deleted && tail ? <View style={tableStyles.tail}>{tail}</View> : null}
        </RecordCard>;
      }) : <Text style={tableStyles.empty} translate>{empty}</Text>}
    </View>;
  }
  return (
    <View style={[financeStyles.card, tableStyles.card]} onLayout={({ nativeEvent }) => setRoom(Math.floor(nativeEvent.layout.width) - 2)}>
      <SheetScrollView horizontal accessibilityLabel={label}>
        <View style={{ minWidth: total }}>
          <View style={[tableStyles.row, tableStyles.head]}>
            {headers.map((header, index) => <Text key={index} style={[tableStyles.cell, tableStyles.headText, { width: width(index) },
              amounts.includes(index) && tableStyles.numeric]} translate>{header}</Text>)}
          </View>
          {rows.length ? rows.map(({ key, cells, deleted }) => <View key={key} style={tableStyles.row}>
            {cells.map((cell, index) => <View key={index} style={[tableStyles.cell, { width: width(index) }]}>
              {typeof cell === 'string' || typeof cell === 'number'
                ? <Text style={[tableStyles.value, amounts.includes(index) && tableStyles.numeric,
                  deleted && index < cells.length - 1 && tableStyles.struck]}>{cell}</Text>
                : cell}
            </View>)}
          </View>) : <Text style={[tableStyles.empty, { width: Math.max(total, room) }]} translate>{empty}</Text>}
        </View>
      </SheetScrollView>
    </View>
  );
}

/** PWA RegisterFilter: an extra filter behind «+ Фильтр», marked «Фильтр •» while it is applied. */
export function RegisterFilter({ active, children }: { active: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(active);
  return (
    <View style={financeStyles.toolbar}>
      <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={6}
        onPress={() => setOpen((current) => !current)} style={tableStyles.filter}>
        <Text style={tableStyles.filterText} translate>{active ? 'Фильтр •' : '+ Фильтр'}</Text>
      </FastPressable>
      {open ? children : null}
    </View>
  );
}

const tableStyles = StyleSheet.create({
  card: { padding: 0, gap: 0, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  head: { minHeight: 42 },
  tail: { width: '100%' },
  cell: { paddingHorizontal: 14, paddingVertical: 11, justifyContent: 'center' },
  headText: { color: colors.textMuted, fontWeight: '500', fontSize: 13 },
  value: { color: colors.textPrimary, fontSize: fontSize.sm },
  numeric: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  struck: { textDecorationLine: 'line-through', color: colors.textMuted },
  empty: { paddingVertical: 40, textAlign: 'center', color: colors.textMuted, fontSize: fontSize.sm },
  filter: { height: 36, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  filterText: { color: colors.textSecondary, fontSize: 14 },
});

export function SelectField<T extends string>({ label, value, options, onChange, disabled }: {
  label: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (next: T) => void;
  disabled?: boolean;
}) {
  return (
    <View style={financeStyles.group}>
      <Text style={financeStyles.label} translate>{label}</Text>
      <Select title={label} value={value} options={options} onChange={onChange} disabled={disabled} searchable={options.length > 8} />
    </View>
  );
}

export function SwitchField({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  return (
    <View style={financeStyles.row}>
      <Text style={[financeStyles.label, financeStyles.grow]} translate>{label}</Text>
      <Toggle checked={checked} onChange={onChange} accessibilityLabel={label} disabled={disabled} />
    </View>
  );
}

export function MoneyField({ label = 'Сумма', value, onChange, editable = true }: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  editable?: boolean;
}) {
  return <Field label={label} value={value} editable={editable} onChangeText={onChange}
    keyboardType="decimal-pad" placeholder="0,00" maxLength={14} />;
}

/** Segmented choice (PWA radio group in CashOperationDialog / SlidingTabs in «Сдача наличных»). */
export function FinanceSegmented<T extends string>({ label, value, options, onChange, filled = false }: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
  /** Filled primary pill like the PWA SlidingTabs instead of the outlined radio group. */
  filled?: boolean;
}) {
  const till = useTillBlock();
  if (till && !filled) return <Choice label={label} value={value} options={options} onChange={onChange} />;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={filled ? financeStyles.pills : financeStyles.segmented}>
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <FastPressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked: active }}
            onPress={() => onChange(option.value)}
            style={filled ? [financeStyles.pill, active && financeStyles.pillActive]
              : [financeStyles.segment, index > 0 && financeStyles.segmentDivider, active && financeStyles.segmentActive]}>
            <Text style={filled ? [financeStyles.pillText, active && financeStyles.pillTextActive]
              : [financeStyles.segmentText, active && financeStyles.segmentTextActive]} translate>{option.label}</Text>
          </FastPressable>
        );
      })}
    </View>
  );
}

export function FinanceLine({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <View style={financeStyles.row} accessible={!!hint || undefined} accessibilityHint={hint}>
      <Text style={[financeStyles.muted, financeStyles.grow]} translate>{label}</Text>
      <Text style={financeStyles.label} translate>{value}</Text>
    </View>
  );
}

export function FinanceQueryError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <View style={financeStyles.card}>
      <Text accessibilityRole="alert" style={financeStyles.error}>{apiError(error)}</Text>
      <Button title="Повторить" variant="secondary" size="md" onPress={retry} />
    </View>
  );
}

export const financeStyles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  formPage: { backgroundColor: colors.card },
  body: { paddingBottom: spacing.lg, gap: spacing.md },
  inset: { paddingHorizontal: spacing.md, paddingTop: spacing.md },
  pageForm: { maxWidth: 640 },
  pageFooter: { flexDirection: 'row', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 1,
    borderTopColor: colors.border, backgroundColor: colors.card },
  stack: { gap: spacing.md },
  group: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  cancelFirst: { flexDirection: 'row-reverse' },
  toolbar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  label: { color: colors.textPrimary, fontWeight: '600' },
  heading: { color: colors.textPrimary, fontWeight: '600', fontSize: fontSize.lg },
  muted: { color: colors.textSecondary, fontSize: fontSize.sm },
  error: { color: colors.danger, fontSize: fontSize.sm },
  card: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  divider: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  segmented: { flexDirection: 'row', borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, overflow: 'hidden' },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 10, paddingHorizontal: spacing.sm },
  segmentDivider: { borderLeftWidth: 1, borderLeftColor: colors.border },
  segmentActive: { backgroundColor: colors.primarySoft },
  segmentText: { color: colors.textSecondary, fontSize: fontSize.sm },
  segmentTextActive: { color: colors.primary, fontWeight: '600' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  pill: { height: 36, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { color: colors.textPrimary, fontSize: 14, fontWeight: '500' },
  pillTextActive: { color: colors.white },
});
