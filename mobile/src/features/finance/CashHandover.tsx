import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { isAxiosError } from 'axios';
import { FastPressable } from '@/components/FastPressable';
import { Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { EmptyState, Loading, Toggle } from '@/components/ui';
import { apiError } from '@/lib/api';
import type { CashHandoverFilter } from '@/navigation/adminWorkspaceNavigation';
import { WorkspaceHeaderActions } from '@/screens/admin/WorkspaceHeader';
import { colors } from '@/theme';
import { useCashHandover, useCashHandoverWrites, type CashHandoverRow } from './api';
import { FinanceForm, FinanceLine, FinanceQueryError, FinanceScroll, MoneyField, financeStyles } from './components';
import { FinancePeriod } from './FinancePeriod';
import { FinanceRegister } from './FinanceRegister';
import { financeDateTime, financeDay, financeMoney, parseMoney } from './format';

const toDateLabel = (date: string) => date.split('-').reverse().join('.');
const moneyCell = (value: number | null) => ({ value, display: financeMoney(value) });
const sumMoney = (amounts: number[]) => amounts.reduce((cents, amount) => cents + Math.round(amount * 100), 0) / 100;

/** Port of PWA CashHandoverPage: cash the waiters hand over, by employee or by the day it was received. */
export function CashHandoverRegister({ initialFilter }: { initialFilter?: CashHandoverFilter }) {
  const today = financeDay();
  const [range, setRange] = useState({ from: initialFilter?.date ?? today.slice(0, 7) + '-01', to: initialFilter?.date ?? today });
  const [employee, setEmployee] = useState(initialFilter?.employeeId ?? '');
  const [daily, setDaily] = useState(false);
  const [selected, setSelected] = useState<CashHandoverRow | null>(null);
  const report = useCashHandover(range.from, range.to, true);
  const { setEnabled } = useCashHandoverWrites();
  const period = <FinancePeriod from={range.from} to={range.to} onApply={setRange} />;
  if (report.isError || !report.data) {
    const unavailable = isAxiosError(report.error) && report.error.response?.status === 404;
    return <FinanceScroll>
      <WorkspaceHeaderActions>{period}</WorkspaceHeaderActions>
      {report.isPending ? <Loading /> : unavailable ? <EmptyState text="Раздел появится после обновления сервера" />
        : <FinanceQueryError error={report.error} retry={() => void report.refetch()} />}
    </FinanceScroll>;
  }

  const data = report.data;
  const names = [...new Map(data.rows.map(({ employeeId, employee: label }) => [employeeId, label]))]
    .map(([value, label]) => ({ value, label, translate: false }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru'));
  const rows = data.rows.filter(({ employeeId }) => !employee || employee === employeeId);
  const filters = <>
    <Select title="Вид отчёта" value={daily ? 'days' : 'employees'} onChange={(value) => setDaily(value === 'days')} style={styles.select}
      options={[{ value: 'employees', label: 'По сотрудникам' }, { value: 'days', label: 'По дням приёма' }]} />
    {!daily ? <Select title="Сотрудник" value={employee} onChange={setEmployee} searchable={names.length > 8} style={styles.select}
      options={[{ value: '', label: 'Все сотрудники' }, ...names,
        ...(employee && !names.some(({ value }) => value === employee) ? [{ value: employee, label: 'Выбранный сотрудник' }] : [])]} /> : null}
  </>;

  return <FinanceScroll>
    {/* Once switched on, the setting lives in Settings; the card only offers to switch it on. */}
    {!data.enabled ? <View style={financeStyles.card}>
      <Text style={financeStyles.label} translate>Принимать наличные от официантов вручную</Text>
      <Text style={financeStyles.muted} translate>При включённом режиме наличные по новым чекам официантов поступают в кассу после подтверждения сдачи.</Text>
      {data.canConfigure ? <View style={styles.enable}>
        <Toggle checked={data.enabled} disabled={setEnabled.isPending} accessibilityLabel="Принимать наличные от официантов вручную"
          onChange={(enabled) => setEnabled.mutate(enabled)} />
        <Text style={financeStyles.muted} translate>Выключено</Text>
      </View> : <Text style={financeStyles.muted} translate>Выключено</Text>}
      {setEnabled.isError ? <Text accessibilityRole="alert" style={financeStyles.error}>{apiError(setEnabled.error)}</Text> : null}
    </View> : null}
    {daily ? <FinanceRegister key="days" title="Поступления наличных по дням" filters={filters} period={period}
      empty="За этот период сдачу наличных не проводили"
      columns={[{ key: 'date', label: 'Дата поступления', width: 200 }, { key: 'amount', label: 'Поступило с учётом уточнений', numeric: true, width: 260 }]}
      rows={data.daily.map(({ date, amount }) => ({ id: date, values: { date: { value: toDateLabel(date) }, amount: moneyCell(amount) } }))}
      totals={{ date: { value: 'Итого', translate: true }, amount: moneyCell(sumMoney(data.daily.map(({ amount }) => amount))) }} />
      : <FinanceRegister key="employees" title="Сдача наличных" filters={filters} period={period} empty="За этот период нет наличных к сдаче" actionWidth={100}
        columns={[
          { key: 'date', label: 'Дата продажи', width: 135 }, { key: 'employee', label: 'Сотрудник', width: 175 },
          { key: 'due', label: 'К сдаче', numeric: true, width: 110 }, { key: 'received', label: 'Сдал', numeric: true, width: 110 },
          { key: 'difference', label: 'Разница', numeric: true, width: 110 }, { key: 'receivedAt', label: 'Принято / уточнено', width: 175 },
        ]}
        rows={rows.map((row) => ({ id: row.id, values: {
          date: { value: toDateLabel(row.date) }, employee: { value: row.employee }, due: moneyCell(row.due), received: moneyCell(row.received),
          difference: { value: row.difference, display: (row.difference > 0 ? '+' : '') + financeMoney(row.difference),
            tone: row.difference < 0 ? 'danger' : undefined },
          receivedAt: row.receivedAt ? { value: financeDateTime(row.receivedAt) }
            : { value: row.due ? 'Ожидает сдачи' : 'Нет суммы к сдаче', translate: true },
        }, action: data.canReceive ? <FastPressable accessibilityRole="button" hitSlop={8} onPress={() => setSelected(row)}>
          <Text style={styles.link} translate>{row.received === null ? 'Принять' : 'Уточнить'}</Text>
        </FastPressable> : null }))}
        totals={{ date: { value: 'Итого', translate: true }, due: moneyCell(sumMoney(rows.map(({ due }) => due))),
          received: moneyCell(sumMoney(rows.map(({ received }) => received ?? 0))),
          difference: moneyCell(sumMoney(rows.map(({ difference }) => difference))) }} />}
    {selected ? <ReceiveCashForm row={selected} onClose={() => setSelected(null)} /> : null}
  </FinanceScroll>;
}

function ReceiveCashForm({ row, onClose }: { row: CashHandoverRow; onClose: () => void }) {
  const [value, setValue] = useState(row.received?.toString() ?? '');
  const { receive } = useCashHandoverWrites();
  const amount = parseMoney(value);
  return <FinanceForm modal={448} title={row.received === null ? 'Принять наличные' : 'Уточнить сдачу наличных'} onClose={onClose}
    submitLabel="Подтвердить сдачу" cancelLabel="Отмена" disabled={amount === null || amount < 0 || amount > 99_999_999.99}
    submit={async () => {
      if (amount !== null) await receive.mutateAsync({
        employeeId: row.employeeId, date: row.date, amount, expectedReceivedAt: row.receivedAt ?? undefined,
      });
    }}>
    <Text style={financeStyles.heading}>{row.employee} · {toDateLabel(row.date)}</Text>
    <FinanceLine label="К сдаче" value={financeMoney(row.due)} />
    <MoneyField label="Фактически сдал за день" value={value} onChange={setValue} />
    {row.received !== null ? <Text style={financeStyles.muted}>{'Ранее принято ' + financeMoney(row.received) + '. В кассе отразится разница.'}</Text> : null}
  </FinanceForm>;
}

const styles = StyleSheet.create({
  select: { height: 36, borderRadius: 8 },
  enable: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  link: { color: colors.primary, fontSize: 14 },
});
