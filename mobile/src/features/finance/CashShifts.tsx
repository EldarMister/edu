import { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { DateField } from '@/components/DateField';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Field, Loading } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { cashRegisterName, useCashShift } from '@/features/cash-shifts/state';
import { useT } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { colors, fontSize, spacing } from '@/theme';
import { useRecordCards } from '@/screens/admin/RecordCards';
import { CashShiftScreen } from '@/screens/waiter/CashShiftScreen';
import { WarehouseRowIconButton, WarehouseRowMenu } from '@/screens/admin/WarehouseUiKit';
import { WorkspaceHeaderActions } from '@/screens/admin/WorkspaceHeader';
import { cashShiftKey, financeKey, shiftEndpoint, useCashShifts, type CashRegisterRef, type CashShift, type EntryKind, type FinanceCategory } from './api';
import { FinanceEditorPage, FinanceForm, FinanceQueryError, FinanceScroll, FinanceSegmented, FinanceTable, MoneyField, SelectField, SwitchField, financeStyles } from './components';
import { FinancePeriod } from './FinancePeriod';
import { FinanceRegister, ReportTools } from './FinanceRegister';
import { financeDateTime, financeDay, financeLocalTime, financeMoney, parseMoney } from './format';
import { useReportOutput } from './output';
import { registerHtml } from './register-output';
import { cashShiftTills, categoryChoices, transactionDate } from './rules';

type OperationKind = 'expense' | 'income' | 'collection';
type EditableCount = 'openingAmount' | 'actualAmount';
type Operation = {
  id: string; occurredAt: string; kind: EntryKind; category: string | null; categoryId: string | null;
  dealDate?: string | null; accountName?: string | null; counterpartyName?: string | null;
  note: string | null; actorName: string | null; actorId?: string | null; amount: number; cash: boolean; editable: boolean;
  collection?: boolean; processingFee?: boolean; deletedAt?: string; deletedByName?: string | null; reconciliation: 'open' | 'close' | null;
};
type ShiftSummary = {
  openingAmount: number; openingExpectedAmount: number; openingDifference: number;
  cashSales: number; cashRefunds: number; noncashSales: number; noncashRefunds: number; processingFees: number;
  deposits: number; expenses: number; collections: number; otherTransfers: number; adjustments: number;
  expectedAmount: number; actualAmount: number | null; difference: number | null;
};
type OperationAuthor = { id: string; name: string };

const journalTime = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bishkek',
});
const signedCashAmount = (amount: number | null) => (amount != null && amount > 0 ? '+' : '') + financeMoney(amount);
function useCashShiftRefresh() {
  const query = useQueryClient();
  return async (withStaff = false) => {
    const keys: (readonly string[])[] = [cashShiftKey, financeKey, ['audit']];
    if (withStaff) keys.push(['waiter', 'shift'], ['staff', 'work-shift'], ['admin', 'staff']);
    await Promise.all(keys.map((queryKey) => query.invalidateQueries({ queryKey })));
  };
}

/** Port of PWA CashShiftsPage: the journal of the till shifts; a shift opens as a page of its own. */
export function CashShiftRegister({ canManage, onOpenSettings }: { canManage: boolean; onOpenSettings?: () => void }) {
  const today = financeDay();
  const [range, setRange] = useState(() => ({ from: financeDay(new Date(Date.now() - 30 * 86_400_000)), to: today }));
  const [selection, setSelection] = useState('');
  // Each till keeps its own shift: the one opened or closed here is picked with its till.
  const [editing, setEditing] = useState<{ mode: 'open' | 'close'; register?: CashRegisterRef; shift?: CashShift } | null>(null);
  const output = useReportOutput();
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const shifts = useCashShifts(true, shiftEndpoint, range);
  const t = useT();
  const cards = useRecordCards();
  const { several, open, closedTills, history, rows, tillOf, canOpen } = cashShiftTills(shifts.data, range.from, range.to);
  const period = <FinancePeriod from={range.from} to={range.to} onApply={setRange} />;

  if (selection) {
    const shift = open.find(({ id }) => id === selection) ?? history.find(({ id }) => id === selection);
    return shift ? <CashShiftDetails key={shift.id} shift={shift} canManage={canManage} onClose={() => setSelection('')} />
      : <FinanceEditorPage title={t('Кассовая смена')} onClose={() => setSelection('')}>
        {shifts.isPending ? <Loading /> : shifts.isError ? <FinanceQueryError error={shifts.error} retry={() => void shifts.refetch()} />
          : <Text style={financeStyles.label} translate>Смена не найдена в выбранном периоде.</Text>}
      </FinanceEditorPage>;
  }
  if (!shifts.data || shifts.isError) return <FinanceScroll>
    <WorkspaceHeaderActions>{period}</WorkspaceHeaderActions>
    {shifts.isError ? <FinanceQueryError error={shifts.error} retry={() => void shifts.refetch()} /> : <Loading />}
  </FinanceScroll>;

  function print() {
    const header = ['#', ...(several ? ['Касса'] : []), 'Смена открыта', 'Смена закрыта', 'Начало смены', 'Книжный остаток при открытии',
      'Разница при открытии', 'Инкассация', 'В кассе', 'Разница'];
    output.print(registerHtml(t('Кассовые смены'), [header.map((label) => t(label)), ...rows.map((shift) => [
      String(shift.number), ...(several ? [shift.registerName ?? ''] : []),
      financeDateTime(shift.openedAt), shift.closedAt ? financeDateTime(shift.closedAt) : t('Не закрыта'),
      shift.openingAmount, shift.openingExpectedAmount, shift.openingDifference, shift.collectionAmount, shift.actualAmount, shift.difference,
    ])], { landscape: true }), true);
  }

  const mayOpen = canManage && shifts.data.enabled && canOpen;
  const notices = <>
    {open.map((shift) => <View key={shift.id} style={styles.notice}>
      <View style={styles.noticeText}>
        <Text style={financeStyles.label}>{several ? `${t('Смена открыта')}: ${tillOf(shift)?.name ?? t('Касса')}` : t('Кассовая смена открыта')}</Text>
        <Text style={financeStyles.muted} translate>В конце работы пересчитайте наличные и закройте смену.</Text>
      </View>
      {canManage ? <Button title="Закрыть смену" size="md" variant="secondary"
        onPress={() => setEditing({ mode: 'close', shift, register: tillOf(shift) })} /> : null}
    </View>)}
    {!open.length && !shifts.data.enabled ? <View style={styles.notice}>
      <Text style={financeStyles.muted} translate>Кассовые смены выключены. Продажи доступны без открытия смены.</Text>
      {isOwner && onOpenSettings ? <FastPressable accessibilityRole="link" onPress={onOpenSettings}>
        <Text style={styles.link} translate>Включить в настройках</Text>
      </FastPressable> : null}
    </View> : null}
    {output.error ? <Text accessibilityRole="alert" style={styles.outputError}>{output.error}</Text> : null}
  </>;
  return <FinanceScroll>
    <FinanceRegister title="Кассовые смены" reportActions={false} notice={notices} tools={<>
      <ReportTools busy={output.busy} disabled={!rows.length} onPrint={print} />
      {mayOpen && several ? <AnchoredSelectScope>
        <Select title="Открыть смену кассы" placeholder="Открыть смену" value="" style={styles.tillSelect}
          options={closedTills.map(({ id, name }) => ({ value: id, label: name, translate: false }))}
          onChange={(id) => setEditing({ mode: 'open', register: closedTills.find((till) => till.id === id) })} />
      </AnchoredSelectScope> : null}
      {period}
      {mayOpen && !several ? <Button title="Открыть смену" size="md" style={styles.headerButton}
        onPress={() => setEditing({ mode: 'open', register: closedTills[0] })} /> : null}
    </>} columns={[
      { key: 'number', label: '#', width: 64, numeric: true }, ...(several ? [{ key: 'till', label: 'Касса', width: 160 }] : []),
      { key: 'opened', label: 'Смена открыта', width: 160 }, { key: 'closed', label: 'Смена закрыта', width: 160 },
      { key: 'opening', label: 'Начало смены', width: 170, numeric: true }, { key: 'collection', label: 'Инкассация', width: 130, numeric: true },
      { key: 'actual', label: 'В кассе', width: 130, numeric: true }, { key: 'difference', label: 'Разница', width: 120, numeric: true },
    ]} rows={rows.map((shift) => {
      const difference = shift.difference ?? 0;
      return { id: shift.id, onPress: () => setSelection(shift.id), accessibilityLabel: 'Открыть кассовую смену №' + shift.number,
        tint: !shift.closedAt || difference > 0 ? styles.warningRow : difference < 0 ? styles.shortRow : undefined, values: {
          number: { value: (cards ? '№' : '') + shift.number }, till: { value: shift.registerName ?? '—' },
          opened: { value: journalTime.format(new Date(shift.openedAt)) },
          closed: shift.closedAt ? { value: journalTime.format(new Date(shift.closedAt)) } : { value: 'Не закрыта', translate: true },
          opening: { value: shift.openingAmount, display: <View style={styles.opening}>
            <Text style={styles.value}>{financeMoney(shift.openingAmount)}</Text>
            {shift.openingDifference !== 0 ? <Text style={styles.badge} accessibilityLabel={'Разница при открытии ' + signedCashAmount(shift.openingDifference)
              + '. Книжный остаток при открытии ' + financeMoney(shift.openingExpectedAmount)}>{signedCashAmount(shift.openingDifference)}</Text> : null}
          </View> },
          collection: { value: shift.collectionAmount, display: financeMoney(shift.collectionAmount) },
          actual: { value: shift.actualAmount, display: financeMoney(shift.actualAmount) },
          difference: { value: shift.difference, display: <Text style={[styles.value, difference !== 0 && styles.strong, difference < 0 && styles.negative]}>
            {signedCashAmount(shift.difference)}
          </Text> },
        } };
    })} empty="За этот период кассовых смен нет" />
    {canManage && editing && (editing.mode === 'open' || editing.shift) ? (
      <CashShiftForm current={editing.mode === 'close' ? editing.shift! : null} register={editing.register} onClose={() => setEditing(null)} />
    ) : null}
  </FinanceScroll>;
}

export function CashShiftForm({ till = false, current, onClose, endpoint = shiftEndpoint, onComplete, register }: {
  /** On the cash desk the form takes the whole screen and has a keypad, as the payment. */
  till?: boolean;
  current: Pick<CashShift, 'id' | 'expectedAmount'> | null;
  onClose: () => void;
  endpoint?: string;
  onComplete?: () => void;
  /** The till whose shift opens or closes, when it is not this device's own (the back office picks it). */
  register?: CashRegisterRef | null;
}) {
  const [amount, setAmount] = useState('');
  const [comment, setComment] = useState('');
  const [closeStaff, setCloseStaff] = useState(false);
  const [expectedAmount] = useState(current?.expectedAmount);
  const [stale, setStale] = useState(false);
  const { canAction } = usePermissions();
  const canCloseStaff = canAction('closeShift');
  const refresh = useCashShiftRefresh();
  const t = useT();
  // With several tills the dialog names the one whose shift opens or closes: the one picked, or this device's.
  const state = useCashShift().data;
  const registerName = (state?.registers?.length ?? 0) > 1 ? register?.name ?? cashRegisterName(state) : null;
  const title = t(current ? 'Закрытие кассовой смены' : 'Открытие кассовой смены') + (registerName ? ' · ' + registerName : '');
  const valid = /^\d+(?:[,.]\d{1,2})?$/.test(amount.trim()) && Number(amount.replace(',', '.')) <= 9999999999.99;
  // A phone lying on its side is wide enough for the till, but too low for the full-screen keypad.
  const fullScreen = useWindowDimensions().height >= 600 && till;
  return (
    <FinanceForm modal={448} title={title} onClose={onClose} onComplete={onComplete}
      changed={!!(amount || comment || closeStaff)} closeConfirm="confirm" cancelLabel="Отмена"
      disabled={!valid || stale} submitLabel={current ? 'Закончить' : 'Открыть'}
      successMessage={current ? 'Кассовая смена закрыта' : 'Кассовая смена открыта'}
      submit={async () => {
        const value = Number(amount.trim().replace(',', '.'));
        try {
          await api.post(endpoint + (current ? '/close' : '/open'), current ? {
            amount: value, shiftId: current.id, expectedAmount,
            closingComment: comment.trim() || undefined, closeEmployeeShifts: canCloseStaff && closeStaff ? true : undefined,
          } : { amount: value, ...(register ? { registerId: register.id } : {}) });
        } catch (error) {
          if (isAxiosError(error) && error.response?.status === 409) setStale(true);
          throw error;
        } finally {
          await refresh(!!current && canCloseStaff && closeStaff);
        }
      }}
      screen={fullScreen ? (form) => <CashShiftScreen {...form} title={title} expected={current ? Number(expectedAmount) : null}
        amount={amount} onAmount={setAmount} comment={comment} onComment={setComment} valid={valid && !stale}
        employeeShifts={current && canCloseStaff ? { checked: closeStaff, onChange: setCloseStaff } : undefined} /> : undefined}>
      {!current ? <Text style={styles.hintBox} translate>Пересчитайте наличные в ящике. Если размена нет, введите 0.</Text> : null}
      <MoneyField label={current ? 'Остаток наличных после инкассации' : 'Остаток в кассе'} value={amount} onChange={setAmount} />
      {current ? <>
        <Text style={financeStyles.muted}><Text translate>По расчёту в кассе</Text> <Text style={financeStyles.label}>{financeMoney(expectedAmount)}</Text></Text>
        <Field label="Комментарий" value={comment} maxLength={500} onChangeText={setComment} />
        <Text style={styles.hintBox} translate>Если забираете выручку, сначала проведите инкассацию. При закрытии укажите сумму, которую оставили в ящике.</Text>
        {canCloseStaff ? <SwitchField label="Закрыть смены сотрудников" checked={closeStaff} onChange={setCloseStaff} /> : null}
      </> : null}
    </FinanceForm>
  );
}

function operationLabel(operation: Operation) {
  if (operation.reconciliation === 'open') return 'Сверка при открытии';
  if (operation.reconciliation === 'close') return 'Сверка при закрытии';
  if (operation.collection) return 'Инкассация';
  if (operation.processingFee) return 'Комиссия за оплату';
  const labels: Record<EntryKind, string> = {
    income: 'Внесение', expense: 'Расход', transfer: 'Перевод', sale: 'Выручка', refund: 'Возврат',
    salary: 'Выплата зарплаты', adjustment: 'Корректировка остатка',
  };
  if (operation.kind === 'sale' || operation.kind === 'refund') return labels[operation.kind] + (operation.cash ? ' наличными' : ' безналично');
  return labels[operation.kind];
}

function CashShiftDetails({ shift, canManage, onClose }: { shift: CashShift; canManage: boolean; onClose: () => void }) {
  const [operation, setOperation] = useState<Operation | 'new' | null>(null);
  const [removal, setRemoval] = useState<Operation>();
  const [count, setCount] = useState<EditableCount>();
  const t = useT();
  // PWA `xl:grid-cols-[minmax(210px,285px)_minmax(0,1fr)]`.
  const wide = useWindowDimensions().width >= 1280;
  const endpoint = shiftEndpoint + '/' + shift.id;
  const details = useQuery({
    queryKey: [...cashShiftKey, 'details', shift.id],
    queryFn: async ({ signal }) => (await api.get<{ movements: Operation[]; summary: ShiftSummary }>(endpoint + '/details', { signal })).data,
  });
  const refresh = useCashShiftRefresh();
  const summary = details.data?.summary;
  const metrics: { label: string; amount: number | null; key?: EditableCount; difference?: boolean }[] = summary ? [
    { label: 'Книжный остаток при открытии', amount: summary.openingExpectedAmount },
    { label: 'Открытие смены', amount: summary.openingAmount, key: 'openingAmount' },
    { label: 'Разница при открытии', amount: summary.openingDifference, difference: true },
    { label: 'Продажи наличными', amount: summary.cashSales },
    { label: 'Возвраты наличными', amount: summary.cashRefunds },
    { label: 'Безналичные продажи', amount: summary.noncashSales },
    { label: 'Безналичные возвраты', amount: summary.noncashRefunds },
    ...(summary.processingFees ? [{ label: 'Комиссия за безналичную оплату', amount: summary.processingFees }] : []),
    { label: 'Внесения', amount: summary.deposits },
    { label: 'Расходы', amount: summary.expenses },
    { label: 'Инкассация', amount: summary.collections },
    ...(summary.otherTransfers ? [{ label: 'Другие переводы', amount: summary.otherTransfers }] : []),
    ...(summary.adjustments ? [{ label: 'Корректировки', amount: summary.adjustments }] : []),
    { label: 'Книжный баланс', amount: summary.expectedAmount },
    { label: 'Фактический баланс', amount: summary.actualAmount, key: 'actualAmount' },
    { label: 'Разница при закрытии', amount: summary.difference, difference: true },
  ] : [];
  return (
    <FinanceEditorPage title={t('Кассовая смена') + ' №' + shift.number} onClose={onClose}>
      <View style={styles.meta}>
        <ShiftTime label="Открыта" time={shift.openedAt} name={shift.openedByName} />
        {shift.closedAt ? <ShiftTime label="Закрыта" time={shift.closedAt} name={shift.closedByName} /> : null}
        {shift.closingComment ? <Text style={[financeStyles.muted, styles.comment]}><Text translate>Комментарий при закрытии:</Text> <Text style={styles.value}>{shift.closingComment}</Text></Text> : null}
      </View>
      {details.isPending ? <Loading /> : details.isError ? <FinanceQueryError error={details.error} retry={() => void details.refetch()} /> : (
        <View style={wide ? styles.columns : financeStyles.stack}>
          <View style={[financeStyles.card, styles.metrics, wide && styles.metricsWide]}>
            {metrics.map(({ label, amount, key, difference }, index) => (
              <View key={label} style={[styles.metric, index > 0 && styles.metricDivider]}>
                <Text style={[financeStyles.muted, financeStyles.grow]} translate>{label}</Text>
                <Text style={[styles.value, styles.numeric, difference && !!amount && styles.negative]}>
                  {difference ? signedCashAmount(amount) : financeMoney(amount)}
                </Text>
                {canManage && key && amount != null ? <WarehouseRowIconButton icon="edit" label={'Изменить ' + label.toLowerCase()}
                  onPress={() => setCount(key)} /> : null}
              </View>
            ))}
          </View>
          <View style={wide ? styles.journalWide : styles.journal}>
            <View style={financeStyles.row}>
              <Text style={[financeStyles.label, financeStyles.grow]} accessibilityRole="header" translate>Транзакции смены</Text>
              {canManage ? <FastPressable accessibilityRole="button" onPress={() => setOperation('new')} hitSlop={6}>
                <Text style={styles.link} translate>+ Добавить транзакцию</Text>
              </FastPressable> : null}
            </View>
            <FinanceTable headers={['Дата и время', 'Тип', 'Категория', 'Счёт', 'Сотрудник', 'Комментарий', 'Сумма', '']} amounts={[6]}
              widths={[150, 170, 160, 190, 150, 180, 130, 150]} empty="По этой смене нет операций"
              rows={details.data.movements.map((row) => ({ key: row.id, deleted: !!row.deletedAt, cells: [
                financeDateTime(row.occurredAt), t(operationLabel(row)), row.category ?? (row.editable ? t('Кассовые смены') : '—'),
                row.accountName && row.counterpartyName ? `${row.accountName} → ${row.counterpartyName}` : row.accountName ?? '—',
                row.actorName ?? '—', row.note ?? '—',
                row.deletedAt ? financeMoney(row.amount) : <Text style={[styles.value, styles.numeric,
                  row.kind === 'income' ? styles.positive : row.kind === 'expense' ? styles.negative : null]}>{financeMoney(row.amount)}</Text>,
                row.deletedAt ? <View>
                  <Text style={styles.deletedText}>{t('Удалена') + (row.deletedByName ? ' · ' + row.deletedByName : '')}</Text>
                  <Text style={styles.deletedText}>{financeDateTime(row.deletedAt)}</Text>
                </View> : canManage && row.editable ? <View style={styles.rowActions}>
                  <WarehouseRowIconButton icon="edit" label="Редактировать транзакцию" onPress={() => setOperation(row)} />
                  <WarehouseRowMenu label="транзакция" actions={[{ label: 'Удалить', danger: true, onAction: () => setRemoval(row) }]} />
                </View> : null,
              ] }))} />
          </View>
        </View>
      )}
      {canManage && operation ? <CashOperationForm endpoint={endpoint} collectionAccountName={shift.collectionAccountName}
        operation={operation === 'new' ? undefined : operation} onClose={() => setOperation(null)} /> : null}
      {canManage && count && summary ? <CashCountForm key={count} endpoint={endpoint} field={count} amount={summary[count] ?? 0} onClose={() => setCount(undefined)} /> : null}
      {canManage && removal ? <FinanceForm modal={448} title="Удалить транзакцию?" submitLabel="Удалить" danger cancelLabel="Отмена"
        onClose={() => setRemoval(undefined)}
        submit={async () => { await api.delete(endpoint + '/operations/' + removal.id); await refresh(); }}>
        <Text style={financeStyles.muted}>{'Операция на ' + financeMoney(Math.abs(removal.amount))
          + ' останется в истории смены с отметкой об удалении. Книжный баланс пересчитается.'}</Text>
      </FinanceForm> : null}
    </FinanceEditorPage>
  );
}

function ShiftTime({ label, time, name }: { label: string; time: string; name?: string | null }) {
  return <View>
    <Text style={financeStyles.muted}><Text translate>{label}</Text> {financeDateTime(time)}</Text>
    {name ? <Text style={financeStyles.muted}>{name}</Text> : null}
  </View>;
}

function CashCountForm({ endpoint, field, amount, onClose }: { endpoint: string; field: EditableCount; amount: number; onClose: () => void }) {
  const [value, setValue] = useState(String(amount));
  const parsed = parseMoney(value);
  const refresh = useCashShiftRefresh();
  return (
    <FinanceForm modal={448} title={field === 'openingAmount' ? 'Открытие смены' : 'Фактический баланс'} disabled={parsed === null || parsed < 0}
      changed={value !== String(amount)} closeConfirm="confirm" cancelLabel="Отмена" onClose={onClose} submit={async () => { await api.patch(endpoint + '/counts', { [field]: parsed }); await refresh(); }}>
      <MoneyField label="Наличные в кассе" value={value} onChange={setValue} />
    </FinanceForm>
  );
}

const kinds: { value: OperationKind; label: string }[] = [
  { value: 'expense', label: 'Расход' }, { value: 'income', label: 'Внесение' }, { value: 'collection', label: 'Инкассация' },
];

export function CashOperationForm({ endpoint, onClose, operation, cashier = false, collectionAccountName }: {
  endpoint: string;
  onClose: () => void;
  operation?: Operation;
  cashier?: boolean;
  collectionAccountName?: string | null;
}) {
  const [requestKey] = useState(randomUUID);
  const [kind, setKind] = useState<OperationKind>(operation?.kind === 'transfer' || operation?.collection ? 'collection'
    : operation?.kind === 'income' ? 'income' : 'expense');
  const [amount, setAmount] = useState(operation ? String(Math.abs(operation.amount)) : '');
  const [note, setNote] = useState(operation?.note ?? '');
  const [categoryId, setCategoryId] = useState(operation?.categoryId ?? '');
  const initial = operation ? financeLocalTime(new Date(operation.occurredAt)) : '';
  const [date, setDate] = useState(initial.slice(0, 10));
  const [time, setTime] = useState(initial.slice(11));
  const initialDealDate = operation?.dealDate?.slice(0, 10) ?? '';
  const [separateDate, setSeparateDate] = useState(Boolean(initialDealDate));
  const [dealDate, setDealDate] = useState(initialDealDate);
  const hasDealDate = kind !== 'collection' && separateDate;
  const initialAuthor = operation?.actorId ?? '';
  const [authorId, setAuthorId] = useState(initialAuthor);
  const editAuthor = !!operation && !cashier;
  const collectionDestination = operation && (operation.kind === 'transfer' || operation.collection)
    ? operation.counterpartyName ?? collectionAccountName : collectionAccountName;
  const baseEndpoint = cashier ? '/cash-shifts' : shiftEndpoint;
  const categories = useQuery({
    queryKey: [...cashShiftKey, 'operation-categories', baseEndpoint],
    queryFn: async ({ signal }) => (await api.get<FinanceCategory[]>(baseEndpoint + '/operation-categories', { signal })).data,
    enabled: kind !== 'collection',
  });
  const initialKind: OperationKind = operation?.kind === 'transfer' || operation?.collection ? 'collection'
    : operation?.kind === 'income' ? 'income' : 'expense';
  const changed = kind !== initialKind || amount !== (operation ? String(Math.abs(operation.amount)) : '')
    || categoryId !== (operation?.categoryId ?? '') || note !== (operation?.note ?? '') || date + 'T' + time !== (initial || 'T')
    || (hasDealDate ? dealDate : '') !== initialDealDate || (editAuthor && authorId !== initialAuthor);
  const authors = useQuery({
    queryKey: [...cashShiftKey, 'operation-authors'],
    queryFn: async ({ signal }) => (await api.get<OperationAuthor[]>(shiftEndpoint + '/operation-authors', { signal })).data,
    enabled: editAuthor,
  });
  const refresh = useCashShiftRefresh();
  const timestamp = date ? transactionDate(date, time || '00:00') : null;
  const parsed = parseMoney(amount);
  const options = categoryChoices(categories.data ?? [], (category) => category.kind === kind || category.kind === 'both');
  const authorOptions = [
    ...(!authors.data?.some(({ id }) => id === initialAuthor) ? [{ value: initialAuthor, label: operation?.actorName ?? 'Не указан', translate: false }] : []),
    ...(authors.data ?? []).map(({ id, name }) => ({ value: id, label: name, translate: false })),
  ];
  return (
    <FinanceForm modal={448} title={operation ? 'Редактирование транзакции' : 'Создать транзакцию'}
      submitLabel={operation ? 'Сохранить' : cashier ? 'Создать' : 'Добавить'} successMessage={null}
      changed={changed} closeConfirm="confirm" cancelLabel="Отмена"
      disabled={parsed == null || parsed <= 0 || (!!date && !timestamp) || (hasDealDate && !/^\d{4}-\d{2}-\d{2}$/.test(dealDate))}
      onClose={onClose}
      submit={async () => {
        const values = {
          kind, amount: parsed, note, categoryId: kind === 'collection' || !categoryId ? undefined : categoryId,
          dealDate: hasDealDate ? dealDate : null,
          occurredAt: cashier || !date || initial === date + 'T' + time ? undefined : timestamp?.toISOString(),
        };
        if (operation) await api.patch(endpoint + '/operations/' + operation.id, { ...values,
          authorId: editAuthor && authorId !== initialAuthor ? authorId : undefined });
        else await api.post(endpoint + '/operations', { ...values, requestKey });
        await refresh();
      }}>
      <FinanceSegmented label="Тип транзакции" value={kind} options={kinds} onChange={(value) => { setKind(value); setCategoryId(''); }} />
      <MoneyField label="Сумма" value={amount} onChange={setAmount} />
      {kind === 'collection' ? (
        <Text style={financeStyles.muted}>
          {'Наличные будут переведены из кассы на ' + (collectionDestination ? `счёт «${collectionDestination}»` : 'счёт инкассации') + '.'}
        </Text>
      ) : (
        <>
          <SelectField label="Категория" value={categoryId} onChange={setCategoryId}
            options={[{ value: '', label: 'Кассовые смены' },
              ...(operation?.categoryId === categoryId && categoryId && !options.some(({ value }) => value === categoryId)
                ? [{ value: categoryId, label: 'Текущая категория' }] : []), ...options]} />
          {categories.isError ? <FinanceQueryError error={categories.error} retry={() => void categories.refetch()} /> : null}
        </>
      )}
      {!cashier ? (
        <>
          <View style={financeStyles.row}>
            <DateField label="Дата и время" value={date} onChangeText={setDate} containerStyle={financeStyles.grow} />
            <Field label="Время" value={time} onChangeText={setTime} maxLength={5} placeholder="чч:мм" keyboardType="numbers-and-punctuation" />
          </View>
          {!operation ? <Text style={financeStyles.muted} translate>Если поле пустое, используется время проведения или закрытия смены.</Text> : null}
        </>
      ) : null}
      {kind !== 'collection' ? <>
        <SwitchField label="Дата сделки другая" checked={separateDate} onChange={(checked) => {
          setSeparateDate(checked);
          if (checked && !dealDate) setDealDate(date || financeDay());
        }} />
        {hasDealDate ? <DateField label="Дата сделки" value={dealDate} onChangeText={setDealDate} /> : null}
      </> : null}
      {editAuthor ? <>
        <SelectField label="Автор операции" value={authorId} options={authorOptions} onChange={setAuthorId} disabled={!authors.data} />
        {authors.isError ? <Text accessibilityRole="alert" style={financeStyles.error} translate>Не удалось загрузить сотрудников</Text> : null}
      </> : null}
      <Field label="Комментарий" value={note} onChangeText={setNote} maxLength={500} />
    </FinanceForm>
  );
}

const styles = StyleSheet.create({
  tillSelect: { width: 192, height: 36, borderRadius: 8 },
  headerButton: { height: 36, paddingHorizontal: spacing.md },
  notice: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.xl, rowGap: 10, padding: spacing.lg,
    borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  noticeText: { flexShrink: 1, gap: spacing.xs },
  outputError: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, color: colors.danger, fontSize: fontSize.sm },
  value: { color: colors.textPrimary, fontSize: fontSize.sm },
  strong: { fontWeight: '600' },
  numeric: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  negative: { color: colors.danger },
  positive: { color: colors.success },
  warningRow: { backgroundColor: 'rgba(245, 158, 11, 0.13)' },
  shortRow: { backgroundColor: 'rgba(239, 68, 68, 0.16)' },
  opening: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: spacing.xs },
  badge: { color: colors.danger, backgroundColor: colors.dangerSoft, borderRadius: 6, paddingHorizontal: 6, fontSize: fontSize.sm, fontWeight: '500', overflow: 'hidden' },
  meta: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 32, rowGap: spacing.sm, paddingBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  comment: { width: '100%' },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xl },
  metrics: { gap: 0, paddingVertical: 0, paddingHorizontal: spacing.lg },
  metricsWide: { width: 285 },
  journal: { gap: spacing.sm },
  journalWide: { flex: 1, minWidth: 0, gap: spacing.sm },
  metric: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 41 },
  metricDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  link: { color: colors.primary, fontSize: fontSize.sm },
  rowActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 2 },
  deletedText: { color: colors.textMuted, fontSize: fontSize.xs },
  hintBox: { backgroundColor: colors.background, borderRadius: 8, paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    color: colors.textSecondary, fontSize: fontSize.sm, overflow: 'hidden' },
});
