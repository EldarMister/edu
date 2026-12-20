import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { printAsync } from 'expo-print';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { DateField } from '@/components/DateField';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, EmptyState, Field, Loading } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { cashRegisterName, useCashShift } from '@/features/cash-shifts/state';
import { useT } from '@/lib/i18n';
import { api, apiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, spacing } from '@/theme';
import { RecordCard, RecordMetric, useRecordCards } from '@/screens/admin/RecordCards';
import { cashShiftKey, financeKey, shiftEndpoint, useCashShifts, type CashRegisterRef, type CashShift, type EntryKind, type FinanceCategory } from './api';
import { FinanceForm, FinanceLine, FinanceQueryError, FinanceSegmented, MoneyField, SelectField, SwitchField, financeStyles } from './components';
import { FinancePeriod } from './FinancePeriod';
import { financeDateTime, financeDay, financeLocalTime, financeMoney, parseMoney } from './format';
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
const escapeHtml = (text: unknown) => String(text ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
const tillColumn = { label: 'Касса', width: 160, numeric: false };
const shiftColumns = [
  { label: '#', width: 56, numeric: true }, { label: 'Смена открыта', width: 150 }, { label: 'Смена закрыта', width: 150 },
  { label: 'Начало смены', width: 150, numeric: true }, { label: 'Инкассация', width: 120, numeric: true },
  { label: 'В кассе', width: 120, numeric: true }, { label: 'Разница', width: 116, numeric: true },
];

function useCashShiftRefresh() {
  const query = useQueryClient();
  return async (withStaff = false) => {
    const keys: (readonly string[])[] = [cashShiftKey, financeKey, ['audit']];
    if (withStaff) keys.push(['waiter', 'shift'], ['staff', 'work-shift'], ['admin', 'staff']);
    await Promise.all(keys.map((queryKey) => query.invalidateQueries({ queryKey })));
  };
}

export function CashShiftRegister({ canManage, onOpenSettings }: { canManage: boolean; onOpenSettings?: () => void }) {
  const today = financeDay();
  const [period, setPeriod] = useState(() => ({ from: financeDay(new Date(Date.now() - 30 * 86_400_000)), to: today }));
  const [selection, setSelection] = useState('');
  // Each till keeps its own shift: the one opened or closed here is picked with its till.
  const [editing, setEditing] = useState<{ mode: 'open' | 'close'; register?: CashRegisterRef; shift?: CashShift } | null>(null);
  const [printing, setPrinting] = useState(false);
  const push = useNotifications((state) => state.push);
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const { from, to } = period;
  const valid = !!from && !!to && from <= to;
  const shifts = useCashShifts(valid, shiftEndpoint, { from, to });
  const t = useT();
  const { several, open, closedTills, history, rows, tillOf, canOpen } = cashShiftTills(shifts.data, from, to);
  const row = open.find(({ id }) => id === selection) ?? history.find(({ id }) => id === selection);
  const columns = several ? [shiftColumns[0], tillColumn, ...shiftColumns.slice(1)] : shiftColumns;
  // Phones: blocks instead of the table scrolled sideways.
  const cards = useRecordCards();

  async function print() {
    setPrinting(true);
    try {
      const header = ['#', ...(several ? ['Касса'] : []), 'Смена открыта', 'Смена закрыта', 'Начало смены', 'Книжный остаток при открытии',
        'Разница при открытии', 'Инкассация', 'В кассе', 'Разница'];
      const body = rows.map((shift) => [String(shift.number), ...(several ? [shift.registerName ?? ''] : []), financeDateTime(shift.openedAt),
        shift.closedAt ? financeDateTime(shift.closedAt) : 'Не закрыта', financeMoney(shift.openingAmount),
        financeMoney(shift.openingExpectedAmount), financeMoney(shift.openingDifference), financeMoney(shift.collectionAmount),
        financeMoney(shift.actualAmount), financeMoney(shift.difference)]);
      await printAsync({ html: '<meta charset="utf-8"><h1>Кассовые смены</h1><table border="1" cellspacing="0" cellpadding="6"><thead><tr>'
        + header.map((cell) => '<th>' + escapeHtml(cell) + '</th>').join('') + '</tr></thead><tbody>'
        + body.map((cells) => '<tr>' + cells.map((cell) => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>').join('')
        + '</tbody></table>' });
    } catch (error) {
      push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    } finally {
      setPrinting(false);
    }
  }

  return (
    <View style={financeStyles.stack}>
      <View style={financeStyles.toolbar}>
        <Button icon="adminPrinter" title="Печать" size="md" variant="secondary" disabled={!rows.length} loading={printing} onPress={() => void print()} />
        {canManage && shifts.data?.enabled && canOpen ? several ? <AnchoredSelectScope>
          <Select title="Открыть смену кассы" placeholder="Открыть смену" value="" style={styles.tillSelect}
            options={closedTills.map(({ id, name }) => ({ value: id, label: name, translate: false }))}
            onChange={(id) => setEditing({ mode: 'open', register: closedTills.find((till) => till.id === id) })} />
        </AnchoredSelectScope> : <Button title="Открыть смену" size="md" onPress={() => setEditing({ mode: 'open', register: closedTills[0] })} /> : null}
      </View>
      <FinancePeriod from={from} to={to} onApply={setPeriod} />
      {!valid ? <Text style={financeStyles.error} translate>Укажите начало и конец периода.</Text>
        : shifts.isPending ? <Loading />
        : shifts.isError ? <FinanceQueryError error={shifts.error} retry={() => void shifts.refetch()} />
        : (
          <>
            {open.map((shift) => (
              <View key={shift.id} style={[financeStyles.row, styles.notice]}>
                <View style={financeStyles.grow}>
                  <Text style={financeStyles.label}>{several ? `${t('Смена открыта')}: ${tillOf(shift)?.name ?? t('Касса')}` : t('Кассовая смена открыта')}</Text>
                  <Text style={financeStyles.muted} translate>В конце работы пересчитайте наличные и закройте смену.</Text>
                </View>
                {canManage ? <Button title="Закрыть смену" size="md" variant="secondary"
                  onPress={() => setEditing({ mode: 'close', shift, register: tillOf(shift) })} /> : null}
              </View>
            ))}
            {!open.length && !shifts.data.enabled ? (
              <View style={styles.notice}>
                <Text style={financeStyles.muted} translate>Кассовые смены выключены. Продажи доступны без открытия смены.</Text>
                 {isOwner && onOpenSettings ? <FastPressable accessibilityRole="link" onPress={onOpenSettings}>
                   <Text style={styles.settingsLink} translate>Включить в настройках</Text>
                 </FastPressable> : null}
              </View>
            ) : null}
            {rows.length && cards ? <View style={[financeStyles.card, styles.tableCard]} accessibilityLabel="Таблица отчёта">
              {rows.map((shift, index) => {
                const difference = shift.difference ?? 0;
                const status = !shift.closedAt || difference > 0 ? styles.warningRow : difference < 0 ? styles.shortRow : null;
                return <View key={shift.id} style={status}>
                  <RecordCard first={index === 0} title={'№' + shift.number} accessibilityLabel={'Открыть кассовую смену №' + shift.number}
                    onPress={() => setSelection(shift.id)}>
                    {several ? <RecordMetric label="Касса" value={shift.registerName ?? '—'} wide /> : null}
                    <RecordMetric label={shiftColumns[1].label} value={journalTime.format(new Date(shift.openedAt))} />
                    <RecordMetric label={shiftColumns[2].label} value={shift.closedAt ? journalTime.format(new Date(shift.closedAt)) : 'Не закрыта'}
                      translateValue={!shift.closedAt} />
                    <RecordMetric label={shiftColumns[3].label}>
                      <View style={styles.cardOpening}>
                        <Text style={styles.value}>{financeMoney(shift.openingAmount)}</Text>
                        {shift.openingDifference !== 0 ? <Text style={styles.badge}>{signedCashAmount(shift.openingDifference)}</Text> : null}
                      </View>
                    </RecordMetric>
                    <RecordMetric label={shiftColumns[4].label} value={financeMoney(shift.collectionAmount)} />
                    <RecordMetric label={shiftColumns[5].label} value={financeMoney(shift.actualAmount)} />
                    <RecordMetric label={shiftColumns[6].label}>
                      <Text style={[styles.value, difference !== 0 && styles.strong, difference < 0 && styles.negative]}>{signedCashAmount(shift.difference)}</Text>
                    </RecordMetric>
                  </RecordCard>
                </View>;
              })}
            </View> : rows.length ? (
              <View style={[financeStyles.card, styles.tableCard]}>
                <SheetScrollView horizontal accessibilityLabel="Таблица отчёта">
                  <View>
                    <View style={styles.tableRow}>
                      {columns.map(({ label, width, numeric }) => (
                        <Text key={label} style={[styles.cell, styles.headText, { width }, numeric && styles.numeric]} translate>{label}</Text>
                      ))}
                    </View>
                    {rows.map((shift) => {
                      const difference = shift.difference ?? 0;
                      const status = !shift.closedAt || difference > 0 ? styles.warningRow : difference < 0 ? styles.shortRow : null;
                      return (
                        <FastPressable key={shift.id} accessibilityRole="button" accessibilityLabel={'Открыть кассовую смену №' + shift.number}
                          onPress={() => setSelection(shift.id)} style={[styles.tableRow, status]}>
                          <Text style={[styles.cell, styles.value, styles.numeric, { width: shiftColumns[0].width }]}>{shift.number}</Text>
                          {several ? <Text style={[styles.cell, styles.value, { width: tillColumn.width }]} numberOfLines={1}>{shift.registerName ?? '—'}</Text> : null}
                          <Text style={[styles.cell, styles.value, { width: shiftColumns[1].width }]}>{journalTime.format(new Date(shift.openedAt))}</Text>
                          <Text style={[styles.cell, styles.value, !shift.closedAt && styles.strong, { width: shiftColumns[2].width }]} translate={!shift.closedAt}>
                            {shift.closedAt ? journalTime.format(new Date(shift.closedAt)) : 'Не закрыта'}
                          </Text>
                          <View style={[styles.cell, styles.opening, { width: shiftColumns[3].width }]}>
                            <Text style={[styles.value, styles.numeric]}>{financeMoney(shift.openingAmount)}</Text>
                            {shift.openingDifference !== 0 ? (
                              <Text style={styles.badge} accessibilityLabel={'Разница при открытии ' + signedCashAmount(shift.openingDifference)
                                + '. Книжный остаток при открытии ' + financeMoney(shift.openingExpectedAmount)}>
                                {signedCashAmount(shift.openingDifference)}
                              </Text>
                            ) : null}
                          </View>
                          <Text style={[styles.cell, styles.value, styles.numeric, { width: shiftColumns[4].width }]}>{financeMoney(shift.collectionAmount)}</Text>
                          <Text style={[styles.cell, styles.value, styles.numeric, { width: shiftColumns[5].width }]}>{financeMoney(shift.actualAmount)}</Text>
                          <Text style={[styles.cell, styles.value, styles.numeric, { width: shiftColumns[6].width },
                            difference !== 0 && styles.strong, difference < 0 && styles.negative]}>{signedCashAmount(shift.difference)}</Text>
                        </FastPressable>
                      );
                    })}
                  </View>
                </SheetScrollView>
              </View>
            ) : <EmptyState text="За этот период кассовых смен нет" />}
          </>
        )}
      {row ? <CashShiftDetails key={row.id} shift={row} canManage={canManage} onClose={() => setSelection('')} /> : null}
      <BottomSheet visible={!!selection && !row && !shifts.isPending} title="Кассовая смена" onClose={() => setSelection('')}>
        {shifts.isError ? <FinanceQueryError error={shifts.error} retry={() => void shifts.refetch()} />
          : <Text style={financeStyles.muted} translate>Смена не найдена в выбранном периоде.</Text>}
      </BottomSheet>
      {canManage && editing && (editing.mode === 'open' || editing.shift) ? (
        <CashShiftForm current={editing.mode === 'close' ? editing.shift! : null} register={editing.register} onClose={() => setEditing(null)} />
      ) : null}
    </View>
  );
}

export function CashShiftForm({ current, onClose, endpoint = shiftEndpoint, onComplete, register }: {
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
      }}>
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
    <BottomSheet visible title={'Кассовая смена №' + shift.number} maxHeight="92%" onClose={onClose}>
      <SheetScrollView contentContainerStyle={financeStyles.body}>
        <View style={styles.meta}>
          <Text style={financeStyles.muted}><Text translate>Открыта</Text> {financeDateTime(shift.openedAt)}{shift.openedByName ? ' · ' + shift.openedByName : ''}</Text>
          {shift.closedAt ? <Text style={financeStyles.muted}><Text translate>Закрыта</Text> {financeDateTime(shift.closedAt)}{shift.closedByName ? ' · ' + shift.closedByName : ''}</Text> : null}
          {shift.closingComment ? <Text style={financeStyles.muted}><Text translate>Комментарий при закрытии:</Text> <Text style={financeStyles.label}>{shift.closingComment}</Text></Text> : null}
        </View>
        {details.isPending ? <Loading /> : details.isError ? <FinanceQueryError error={details.error} retry={() => void details.refetch()} /> : (
          <>
            <View style={[financeStyles.card, styles.metrics]}>
              {metrics.map(({ label, amount, key, difference }) => (
                <View key={label} style={styles.metric}>
                  <Text style={[financeStyles.muted, financeStyles.grow]} translate>{label}</Text>
                  <Text style={[styles.value, styles.numeric, difference && !!amount && styles.negative]}>
                    {difference ? signedCashAmount(amount) : financeMoney(amount)}
                  </Text>
                  {canManage && key && amount != null ? (
                    <FastPressable accessibilityRole="button" accessibilityLabel={'Изменить ' + label.toLowerCase()} hitSlop={6}
                      onPress={() => setCount(key)} style={styles.icon}>
                      <PwaIcon name="pencil" size={16} color={colors.textMuted} />
                    </FastPressable>
                  ) : null}
                </View>
              ))}
            </View>
            <View style={financeStyles.row}>
              <Text style={[financeStyles.heading, financeStyles.grow]} translate>Транзакции смены</Text>
              {canManage ? <FastPressable accessibilityRole="button" onPress={() => setOperation('new')} hitSlop={6}>
                <Text style={styles.link} translate>+ Добавить транзакцию</Text>
              </FastPressable> : null}
            </View>
            {!details.data.movements.length ? <EmptyState text="По этой смене нет операций" /> : null}
            {details.data.movements.map((row) => {
              const deleted = !!row.deletedAt;
              const account = row.accountName && row.counterpartyName ? `${row.accountName} → ${row.counterpartyName}` : row.accountName ?? '—';
              return (
                <View key={row.id} style={[financeStyles.card, deleted && styles.deleted]}>
                  <View style={financeStyles.row}>
                    <Text style={[financeStyles.label, financeStyles.grow, deleted && styles.struck]} translate>{operationLabel(row)}</Text>
                    <Text style={[styles.value, styles.numeric, deleted ? styles.struck
                      : row.kind === 'income' ? styles.positive : row.kind === 'expense' ? styles.negative : null]}>{financeMoney(row.amount)}</Text>
                  </View>
                  <Text style={[financeStyles.muted, deleted && styles.struck]}>{financeDateTime(row.occurredAt)} · {row.actorName ?? '—'}</Text>
                  <Text style={[financeStyles.muted, deleted && styles.struck]}>{row.category ?? (row.editable ? 'Кассовые смены' : '—')} · {account}</Text>
                  {row.note ? <Text style={[financeStyles.muted, deleted && styles.struck]}>{row.note}</Text> : null}
                  {deleted ? <Text style={styles.deletedText}>{(row.deletedByName ? 'Удалена · ' + row.deletedByName : 'Удалена') + ' · ' + financeDateTime(row.deletedAt)}</Text>
                    : canManage && row.editable ? <View style={styles.rowActions}>
                      <FastPressable accessibilityRole="button" accessibilityLabel="Редактировать транзакцию" hitSlop={6} style={styles.icon}
                        onPress={() => setOperation(row)}>
                        <PwaIcon name="pencil" size={17} color={colors.textMuted} />
                      </FastPressable>
                      <FastPressable accessibilityRole="button" accessibilityLabel="Удалить транзакцию" hitSlop={6} style={styles.icon}
                        onPress={() => setRemoval(row)}>
                        <PwaIcon name="close" size={17} color={colors.textMuted} />
                      </FastPressable>
                    </View> : null}
                </View>
              );
            })}
          </>
        )}
        {operation ? <CashOperationForm endpoint={endpoint} collectionAccountName={shift.collectionAccountName}
          operation={operation === 'new' ? undefined : operation} onClose={() => setOperation(null)} /> : null}
        {count && summary ? <CashCountForm key={count} endpoint={endpoint} field={count} amount={summary[count] ?? 0} onClose={() => setCount(undefined)} /> : null}
        {removal ? <FinanceForm modal={448} title="Удалить транзакцию?" submitLabel="Удалить" danger successMessage={null} cancelLabel="Отмена"
          onClose={() => setRemoval(undefined)}
          submit={async () => { await api.delete(endpoint + '/operations/' + removal.id); await refresh(); }}>
          <Text style={financeStyles.muted}>{'Операция на ' + financeMoney(Math.abs(removal.amount))
            + ' останется в истории смены с отметкой об удалении. Книжный баланс пересчитается.'}</Text>
        </FinanceForm> : null}
      </SheetScrollView>
    </BottomSheet>
  );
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
  settingsLink: { color: colors.primary, paddingTop: spacing.xs },
  tillSelect: { minWidth: 192 },
  notice: { gap: spacing.sm, padding: spacing.md, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.background, flexWrap: 'wrap' },
  tableCard: { padding: 0, gap: 0, overflow: 'hidden' },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 46, borderBottomWidth: 1, borderBottomColor: colors.border },
  cell: { paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  headText: { color: colors.textMuted, fontWeight: '600', fontSize: 13 },
  value: { color: colors.textPrimary, fontSize: fontSize.sm },
  strong: { fontWeight: '600' },
  numeric: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  negative: { color: colors.danger },
  cardOpening: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  positive: { color: colors.success },
  warningRow: { backgroundColor: 'rgba(245, 158, 11, 0.13)' },
  shortRow: { backgroundColor: 'rgba(239, 68, 68, 0.16)' },
  opening: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 6 },
  badge: { color: colors.danger, backgroundColor: colors.dangerSoft, borderRadius: 6, paddingHorizontal: 6, fontSize: fontSize.sm, fontWeight: '500', overflow: 'hidden' },
  meta: { gap: spacing.xs, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  metrics: { gap: 0, paddingVertical: 0 },
  metric: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  icon: { padding: 6 },
  link: { color: colors.primary, fontSize: fontSize.sm },
  rowActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  deleted: { opacity: 0.85 },
  struck: { textDecorationLine: 'line-through', color: colors.textMuted },
  deletedText: { color: colors.textMuted, fontSize: fontSize.xs },
  hintBox: { backgroundColor: colors.background, borderRadius: 8, paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    color: colors.textSecondary, fontSize: fontSize.sm, overflow: 'hidden' },
});
