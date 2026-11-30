import { useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { StyleSheet } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, EmptyState, Field, Loading } from '@/components/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { useSocketEvent } from '@/services/socket';
import { WarehouseMultiSelect } from '@/screens/admin/WarehouseMultiSelect';
import { colors, spacing } from '@/theme';
import { financeKey, useFinanceWrites, usePayroll, useSalaryAccrual,
  type FinanceAccount, type FinanceData, type PayrollAccrual, type PayrollPeriod, type PayrollReport, type PayrollStaffRow,
  type SalaryAccrualDetails } from './api';
import { FinanceForm, FinanceLine, FinanceQueryError, MoneyField, SelectField, financeStyles } from './components';
import { FinancePeriod } from './FinancePeriod';
import { financeDateTime, financeDay, financeMoney, parseMoney } from './format';
import { choice } from './rules';

type AccrualMode = 'calculated' | 'manual' | 'supplemental';
type PayrollFilter = '' | 'calculated' | 'due';
type PayrollRange = { from: string; to: string };
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const commissionNumber = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDay = (iso: string) => iso.split('-').reverse().join('.');
const filters: { value: PayrollFilter; label: string }[] = [
  { value: '', label: 'Все сотрудники' }, { value: 'calculated', label: 'Нужно начислить' },
  { value: 'due', label: 'Есть остаток к выплате' },
];
const payrollColumns = [
  { key: 'hours', label: 'Часы' }, { key: 'shifts', label: 'Смены' }, { key: 'days', label: 'Рабочие дни' },
  { key: 'hourlyPay', label: 'Оплата за часы' }, { key: 'shiftPay', label: 'Оплата за смены' },
  { key: 'monthlyPay', label: 'По месячной ставке' }, { key: 'personalSales', label: 'Личные продажи' },
  { key: 'shiftSales', label: 'Продажи за рабочие смены' }, { key: 'personalCommission', label: 'Комиссия с личных продаж' },
  { key: 'shiftCommission', label: 'Комиссия с продаж за смены' }, { key: 'estimate', label: 'Рассчитано' },
  { key: 'available', label: 'К начислению' }, { key: 'accrued', label: 'Начислено' }, { key: 'paid', label: 'Выплачено' },
  { key: 'due', label: 'Остаток' },
] as const;
type PayrollColumn = typeof payrollColumns[number]['key'];
const initialColumns: PayrollColumn[] = ['hours', 'shifts', 'estimate', 'accrued', 'paid', 'due'];
const monthColumns = new Set<PayrollColumn>(['available', 'accrued', 'paid', 'due']);
const workingTime = new Set<PayrollColumn>(['hours', 'shifts', 'days']);
const calculationBreakdown = new Set<PayrollColumn>([
  'hourlyPay', 'shiftPay', 'monthlyPay', 'personalSales', 'shiftSales', 'personalCommission', 'shiftCommission',
]);

function payrollValue(row: PayrollStaffRow, key: PayrollColumn) {
  return calculationBreakdown.has(key) && !row.timeTrackingAvailable ? null : row[key];
}

function payrollCell(key: PayrollColumn, value: number | null) {
  return workingTime.has(key) && value != null ? number.format(value) : workingTime.has(key) ? '—' : financeMoney(value);
}

function adjacentMonth(month: string, offset: number) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function remainingAccrual(accrual: PayrollAccrual) {
  return Math.round((accrual.amount - accrual.paidAmount) * 100) / 100;
}

export function payrollMonthLabel(month: string) {
  return monthFormat.format(new Date(month + '-01T00:00:00Z'));
}

export function PayrollRegister({ data }: { data: FinanceData }) {
  const currentMonth = financeDay().slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [range, setRange] = useState<PayrollRange | null>(null);
  const [search, setSearch] = useState('');
  const [position, setPosition] = useState('');
  const [filter, setFilter] = useState<PayrollFilter>('');
  const [selection, setSelection] = useState('');
  const [manualAccrualOpen, setManualAccrualOpen] = useState(false);
  const [monthPreference, saveMonthPreference] = useColumnPreference<PayrollColumn>('payroll-month', initialColumns);
  const [periodPreference, savePeriodPreference] = useColumnPreference<PayrollColumn>('payroll-period',
    initialColumns.filter((key) => !monthColumns.has(key)));
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month >= '0001-01' && month <= currentMonth;
  const report = usePayroll(range ?? month, (!!range || validMonth) && data.canViewAll);
  const queryClient = useQueryClient();
  const refreshPayroll = () => { void queryClient.invalidateQueries({ queryKey: [...financeKey, 'payroll'] }); };
  useSocketEvent('waiter:shift_ended', refreshPayroll, [queryClient]);
  useSocketEvent('waiter:shift_updated', refreshPayroll, [queryClient]);
  const staff = report.data?.staff ?? [];
  const positions = [...new Set(staff.map((row) => row.position).filter(Boolean))].sort((left, right) => left.localeCompare(right, 'ru'));
  const effectivePosition = positions.includes(position) ? position : '';
  const term = search.trim().toLocaleLowerCase('ru-RU');
  const employees = staff.filter((row) => (!effectivePosition || row.position === effectivePosition)
    && row.name.toLocaleLowerCase('ru-RU').includes(term)
    && (range || filter !== 'calculated' || row.available > 0)
    && (range || filter !== 'due' || row.due > 0));
  const selected = staff.find((employee) => employee.userId === selection);
  const accrualEmployees = new Map(data.employees.map(({ id, name }) => [id, { id, name }]));
  for (const row of staff) accrualEmployees.set(row.userId, { id: row.userId, name: row.name });
  const available = payrollColumns.filter(({ key }) => !range || !monthColumns.has(key));
  const preference = range ? periodPreference : monthPreference;
  const columns = available.filter(({ key }) => preference.includes(key));
  const shown = columns.length ? columns : available.filter(({ key }) => initialColumns.includes(key));
  const title = 'Зарплата · ' + (range ? shortDay(range.from) + ' — ' + shortDay(range.to) : payrollMonthLabel(month));

  function changeMonth(value: string) {
    setMonth(value);
    setRange(null);
    setSelection('');
  }

  if (!data.canViewAll) return <EmptyState text="Нет доступа к ведомости зарплаты" />;

  return (
    <View style={financeStyles.stack}>
      <Text style={financeStyles.muted} translate>{range ? 'Начисления и выплаты доступны в режиме «Расчётный месяц».'
        : data.canManage ? 'Выберите сотрудника, проверьте расчёт за месяц и выплатите зарплату.' : 'Откройте сотрудника для расшифровки.'}</Text>
      <FinancePeriod from={range?.from ?? month + '-01'} to={range?.to ?? financeDay()}
        onApply={(next) => { setRange(next); setSelection(''); }} />
      {range ? <Button title="Расчётный месяц" size="md" variant="secondary" onPress={() => changeMonth(month)} /> : (
        <View style={financeStyles.toolbar}>
          <MonthButton direction={-1} disabled={validMonth && month === '0001-01'}
            onPress={() => changeMonth(adjacentMonth(validMonth ? month : currentMonth, -1))} />
          <Field label="Расчётный месяц" value={month} onChangeText={changeMonth} placeholder="ГГГГ-ММ" maxLength={7} containerStyle={financeStyles.grow} />
          <MonthButton direction={1} disabled={!validMonth || month === currentMonth}
            onPress={() => changeMonth(adjacentMonth(month, 1))} />
        </View>
      )}
      <View style={financeStyles.toolbar}>
        <Field label="Поиск сотрудника" value={search} onChangeText={setSearch} containerStyle={financeStyles.grow} />
        <Select title="Должность" value={effectivePosition} onChange={setPosition}
          options={[{ value: '', label: 'Все должности' }, ...positions.map((name) => ({ value: name, label: name, translate: false }))]} />
        {!range ? <Select title="Состояние расчёта" value={filter} onChange={setFilter} options={filters} /> : null}
        <WarehouseMultiSelect label="Столбцы" value={shown.map(({ key }) => key)} options={available.map(({ key, label }) => ({ value: key, label }))}
          onChange={(keys) => { if (keys.length) (range ? savePeriodPreference : saveMonthPreference)(keys); }} />
      </View>
      {!range && !validMonth ? <Text style={financeStyles.error} translate>Укажите расчётный месяц в формате ГГГГ-ММ</Text>
        : report.isPending ? <Loading />
        : report.isError ? <FinanceQueryError error={report.error} retry={() => void report.refetch()} />
        : (
          <>
            <Text style={financeStyles.heading}>{title}</Text>
            {!range && data.canManage && accrualEmployees.size > 0 ? (
              <Button title="Начислить зарплату вручную" size="md" variant="secondary" onPress={() => setManualAccrualOpen(true)} />
            ) : null}
            {employees.map((employee) => (
              <View key={employee.userId} style={financeStyles.card}>
                <FastPressable accessibilityRole="button" onPress={() => setSelection(employee.userId)} style={financeStyles.row}>
                  <Text style={[financeStyles.heading, styles.link, financeStyles.grow]}>{employee.name}</Text>
                  <Text style={financeStyles.muted}>{employee.position || '—'}</Text>
                </FastPressable>
                {shown.map(({ key, label }) => <FinanceLine key={key} label={label} value={payrollCell(key, payrollValue(employee, key))} />)}
                <Button title="Расчёт" size="md" variant="secondary" onPress={() => setSelection(employee.userId)} />
              </View>
            ))}
            {employees.length > 0 ? <View style={financeStyles.card}>
              <Text style={financeStyles.heading} translate>Итого</Text>
              {shown.map(({ key, label }) => {
                if (key === 'shiftSales') return <FinanceLine key={key} label={label} value="—" />;
                const known = employees.map((row) => payrollValue(row, key)).filter((value): value is number => value != null);
                const total = known.length ? known.reduce((cents, value) => cents + Math.round(value * 100), 0) / 100 : null;
                return <FinanceLine key={key} label={label} value={payrollCell(key, total)} />;
              })}
            </View> : <EmptyState text="За выбранный период сотрудники не найдены" />}
          </>
        )}
      {manualAccrualOpen && data.canManage ? <AccrualForm month={month} mode="manual" employees={[...accrualEmployees.values()]}
        onClose={() => setManualAccrualOpen(false)} /> : null}
      {selected ? <PayrollEmployeeDetails key={month + ':' + (range ? range.from + range.to : '') + ':' + selected.userId}
        employee={selected} month={month} range={range ?? undefined} data={data}
        entries={report.data?.records.filter(({ userId }) => userId === selected.userId) ?? []} onClose={() => setSelection('')} /> : null}
    </View>
  );
}

function MonthButton({ direction, disabled, onPress }: { direction: -1 | 1; disabled: boolean; onPress: () => void }) {
  return (
    <FastPressable accessibilityRole="button" accessibilityLabel={direction === -1 ? 'Предыдущий месяц' : 'Следующий месяц'}
      accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.monthButton, disabled ? styles.disabled : null]}>
      <PwaIcon name={direction === -1 ? 'chevronLeft' : 'chevronRight'} size={20} color={colors.textSecondary} />
    </FastPressable>
  );
}

function PayrollEmployeeDetails({ employee, month, range, data, entries, onClose }: {
  employee: PayrollStaffRow; month: string; range?: PayrollRange; data: FinanceData; entries: PayrollReport['records']; onClose: () => void;
}) {
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [editor, setEditor] = useState<AccrualMode | 'payout' | null>(null);
  const [historyId, setHistoryId] = useState('');
  const payable = entries.filter((entry) => !entry.voidedAt && remainingAccrual(entry) > 0);
  const canAccrue = !range && data.canManage;
  const canPay = !range && data.canManage && data.accounts.length > 0 && payable.length > 0;
  const primaryAccrual = canAccrue && employee.available > 0;
  const summary = [
    { label: 'Рассчитано', amount: employee.estimate, hint: 'По действовавшим ставкам' },
    { label: 'Начислено', amount: employee.accrued, hint: 'Подтверждено, включая доплаты' },
    { label: 'Выплачено', amount: employee.paid, hint: 'Списано со счетов' },
    { label: 'Остаток', amount: employee.due, hint: 'Ещё нужно выплатить' },
  ].slice(0, range ? 1 : 4);

  return (
    <BottomSheet visible title={employee.name} onClose={onClose} maxHeight="92%">
      <SheetScrollView contentContainerStyle={financeStyles.body}>
        <View style={financeStyles.row}>
          <Text style={[financeStyles.muted, financeStyles.grow]}>
            {(range ? shortDay(range.from) + ' — ' + shortDay(range.to) : payrollMonthLabel(month)) + ' · ' + (employee.position || 'Без должности')}
          </Text>
          {canAccrue ? <Select title="Другие действия" placeholder="Другие действия" value=""
            options={[{ value: 'supplemental', label: 'Добавить премию или доплату' }, { value: 'manual', label: 'Начислить вручную' }]}
            onChange={(value) => { if (value) setEditor(value as AccrualMode); }} /> : null}
        </View>
        <View style={styles.summary}>
          {summary.map(({ label, amount, hint }) => (
            <View key={label} style={[styles.summaryCell, range ? styles.summaryWide : null]}>
              <Text style={financeStyles.muted} translate>{label}</Text>
              <Text style={styles.summaryValue}>{financeMoney(amount)}</Text>
              <Text style={styles.summaryHint} translate>{hint}</Text>
            </View>
          ))}
        </View>
        {!range ? <View style={[financeStyles.card, styles.callout]}>
          <Text style={financeStyles.muted}>{!data.canManage ? 'Доступен только просмотр расчёта и истории выплат.'
            : employee.available > 0 ? `К начислению по расчёту: ${financeMoney(employee.available)}. Проверьте расшифровку и подтвердите сумму перед выплатой.`
            : employee.due > 0 ? 'Зарплата начислена. Выберите счёт и укажите сумму полной или частичной выплаты.'
            : employee.accrued > 0 ? 'Зарплата за этот месяц выплачена.'
            : 'Начислений пока нет. Расчёт появится после закрытия рабочих смен; сумму также можно начислить вручную.'}</Text>
          {primaryAccrual ? <Button title={'Начислить ' + financeMoney(employee.available)} size="md" onPress={() => setEditor('calculated')} />
            : canPay ? <Button title="Выплатить зарплату" size="md" onPress={() => setEditor('payout')} /> : null}
          {primaryAccrual && canPay ? <FastPressable accessibilityRole="button" onPress={() => setEditor('payout')}>
            <Text style={styles.linkText} translate>Выплатить уже начисленное</Text>
          </FastPressable> : null}
        </View> : null}
        <View style={financeStyles.card}>
          <FastPressable accessibilityRole="button" accessibilityLabel="Расшифровка расчёта"
            accessibilityState={{ expanded: breakdownOpen }} style={financeStyles.row} onPress={() => setBreakdownOpen((isOpen) => !isOpen)}>
            <Text style={[financeStyles.label, financeStyles.grow]}>
              {'Расшифровка расчёта · ' + (employee.hours == null ? '—' : number.format(employee.hours) + ' ч') + ' · '
                + (employee.shifts == null ? '—' : number.format(employee.shifts) + ' смен')}
            </Text>
            <PwaIcon name={breakdownOpen ? 'chevronDown' : 'chevronRight'} size={20} color={colors.textSecondary} />
          </FastPressable>
          {breakdownOpen ? <PayrollBreakdown employee={employee} /> : null}
          {breakdownOpen ? <PayrollEvidence userId={employee.userId} period={range ?? month} /> : null}
        </View>
        {!range ? <>
          <Text style={financeStyles.heading} translate>Начисления за месяц</Text>
          {entries.length ? entries.map((entry) => <View key={entry.id} style={financeStyles.card}>
            <View style={financeStyles.row}>
              <Text style={[financeStyles.label, financeStyles.grow]} translate>
                {entry.supplemental ? 'Премия / доплата' : entry.calculation ? 'По расчёту' : 'Вручную'}
              </Text>
              <Text style={financeStyles.muted}>{financeDateTime(entry.createdAt)}</Text>
            </View>
            {entry.note ? <Text style={financeStyles.muted}>{entry.note}</Text> : null}
            <FinanceLine label="Сумма" value={financeMoney(entry.amount)} />
            <FinanceLine label="Выплачено" value={financeMoney(entry.paidAmount)} />
            <FinanceLine label="Остаток" value={entry.voidedAt ? 'Отменено' : financeMoney(remainingAccrual(entry))} />
            <Button title={data.canManage ? 'История и исправления' : 'История'} variant="secondary" size="md"
              onPress={() => setHistoryId(entry.id)} />
          </View>) : <EmptyState text="Подтвердите расчёт, чтобы начислить зарплату за этот месяц." />}
        </> : null}
      </SheetScrollView>
      {historyId ? <AccrualDetails key={historyId} id={historyId} data={data} onClose={() => setHistoryId('')} /> : null}
      {editor === 'payout' && canPay ? <PayoutForm accrual={payable[0]} accruals={payable} accounts={data.accounts} onClose={() => setEditor(null)} /> : null}
      {editor && editor !== 'payout' && canAccrue ? <AccrualForm month={month} mode={editor} employee={employee}
        employees={[]} onClose={() => setEditor(null)} /> : null}
    </BottomSheet>
  );
}

function PayrollBreakdown({ employee }: { employee: PayrollStaffRow }) {
  const units = (amount: number | null, unit: string) => amount == null ? '—' : number.format(amount) + ' ' + unit;
  const lines = [
    { label: 'За часы', base: units(employee.hours, 'ч'), amount: employee.hourlyPay },
    { label: 'За смены', base: units(employee.shifts, 'смен'), amount: employee.shiftPay },
    { label: 'Месячная ставка', base: units(employee.days, 'раб. дней'), amount: employee.monthlyPay },
    { label: 'Личные продажи', base: financeMoney(employee.personalSales), amount: employee.personalCommission },
    { label: 'Продажи за рабочую смену', base: financeMoney(employee.shiftSales), amount: employee.shiftCommission },
  ];
  return <>
    {lines.map(({ label, base, amount }) => <View key={label} style={[financeStyles.group, financeStyles.divider]}>
      <FinanceLine label={label} value={financeMoney(amount)} />
      <FinanceLine label="За период" value={base} />
    </View>)}
  </>;
}

function PayrollEvidence({ userId, period }: { userId: string; period: PayrollPeriod }) {
  const query = usePayroll(period, true, userId);
  const [open, setOpen] = useState<'shifts' | 'sales' | null>(null);
  const employee = query.data?.staff[0];
  if (query.isPending) return <Loading />;
  if (query.isError) return <FinanceQueryError error={query.error} retry={() => void query.refetch()} />;
  if (!employee) return <Text style={financeStyles.muted} translate>Нет данных для расчёта.</Text>;
  const intervals = employee.rateIntervals ?? [];
  const workShifts = employee.workShifts ?? [];
  const sales = intervals.flatMap((interval) => interval.sales);
  const rate = (value: number, effective: boolean) => effective ? financeMoney(value) : '—';
  return (
    <View style={[financeStyles.stack, financeStyles.divider]}>
      <Text style={financeStyles.label} translate>Ставки по периодам</Text>
      {intervals.length ? intervals.map((interval) => {
        const effective = !!interval.effectiveDay;
        return (
          <View key={interval.from} style={styles.evidence}>
            <Text style={financeStyles.label}>{shortDay(interval.from) + ' — ' + shortDay(interval.to)}</Text>
            <FinanceLine label="Должность" value={interval.personal ? 'Личные ставки' : interval.position ?? '—'} />
            <FinanceLine label="За час" value={rate(interval.rates.hourly, effective)} />
            <FinanceLine label="За смену" value={rate(interval.rates.perShift, effective)} />
            <FinanceLine label="За месяц" value={rate(interval.rates.monthly, effective)} />
            <FinanceLine label="Личный %" value={effective ? number.format(interval.rates.personalPercent) + '%' : '—'} />
            <FinanceLine label="Сменный %" value={effective ? number.format(interval.rates.shiftPercent) + '%' : '—'} />
          </View>
        );
      }) : <Text style={financeStyles.muted} translate>Нет ставок за выбранный период</Text>}
      <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open === 'shifts' }} style={financeStyles.row}
        onPress={() => setOpen(open === 'shifts' ? null : 'shifts')}>
        <Text style={[financeStyles.label, financeStyles.grow]}>{'Рабочие смены (' + workShifts.length + ')'}</Text>
        <PwaIcon name={open === 'shifts' ? 'chevronDown' : 'chevronRight'} size={18} color={colors.textMuted} />
      </FastPressable>
      {open === 'shifts' ? workShifts.length ? workShifts.map((shift) => (
        <View key={shift.id} style={styles.evidence}>
          <FinanceLine label="Начало" value={financeDateTime(shift.startedAt)} />
          <FinanceLine label="Окончание" value={financeDateTime(shift.endedAt)} />
        </View>
      )) : <Text style={financeStyles.muted} translate>Закрытых смен за этот период нет</Text> : null}
      <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open === 'sales' }} style={financeStyles.row}
        onPress={() => setOpen(open === 'sales' ? null : 'sales')}>
        <Text style={[financeStyles.label, financeStyles.grow]}>{'Продажи (' + new Set(sales.map(({ orderId }) => orderId)).size + ')'}</Text>
        <PwaIcon name={open === 'sales' ? 'chevronDown' : 'chevronRight'} size={18} color={colors.textMuted} />
      </FastPressable>
      {open === 'sales' ? sales.length ? sales.map((sale) => (
        <View key={[sale.orderId, sale.kind, sale.categoryId ?? 'none'].join('.')} style={styles.evidence}>
          <Text style={financeStyles.label}>{sale.number}</Text>
          <FinanceLine label="Закрытие" value={financeDateTime(sale.closedAt)} />
          <FinanceLine label="Тип" value={sale.kind === 'shiftPercent' ? 'За смену' : sale.openerRecorded ? 'Личная' : 'Личная · по данным старого чека'} />
          <FinanceLine label="Категория" value={sale.categoryName ?? '—'} />
          <FinanceLine label="База" value={financeMoney(sale.base)} />
          <FinanceLine label="Процент" value={number.format(sale.percent) + '%'} />
          <FinanceLine label="Комиссия" value={commissionNumber.format(sale.amount) + ' с'} />
        </View>
      )) : <Text style={financeStyles.muted} translate>Оплаченных чеков за этот период нет</Text> : null}
      <Text style={styles.summaryHint} translate>Личный процент получает сотрудник, открывший чек. Для старого чека без автора используется назначенный сотрудник.</Text>
      <Text style={styles.summaryHint} translate>Сменный процент получает каждый сотрудник со своей ставкой, если чек оплачен в пределах его закрытой рабочей смены.</Text>
      <Text style={styles.summaryHint} translate>База процента — итог оплаченного чека со скидками и налогами, указанными в чеке, за вычетом возвратов. Месячная ставка рассчитывается за отработанные дни.</Text>
    </View>
  );
}

function AccrualForm({ month, mode, employee, employees, onClose }: {
  month: string; mode: AccrualMode; employee?: PayrollStaffRow; employees: { id: string; name: string }[]; onClose: () => void;
}) {
  const { accrue } = useFinanceWrites();
  const [requestKey] = useState(randomUUID);
  const [userId, setUserId] = useState(employee?.userId ?? '');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const calculated = mode === 'calculated';
  const value = calculated ? employee?.available : parseMoney(amount);
  return (
    <FinanceForm title={calculated ? 'Подтвердить расчёт зарплаты' : mode === 'supplemental' ? 'Премия или доплата' : 'Начислить зарплату вручную'}
      submitLabel="Начислить" onClose={onClose} disabled={!userId || value == null || value <= 0}
      submit={() => accrue.mutateAsync({
        userId, month, requestKey, amount: value!, calculated, supplemental: mode === 'supplemental', note: note.trim() || undefined,
      })}>
      <FinanceLine label="Расчётный месяц" value={month} />
      {employee ? <FinanceLine label="Сотрудник" value={employee.name} /> : (
        <SelectField label="Сотрудник" value={userId} onChange={setUserId}
          options={[{ value: '', label: 'Выберите сотрудника' }, ...employees.map(choice)]} />
      )}
      {calculated ? <FinanceLine label="К начислению за месяц" value={financeMoney(value)} />
        : <MoneyField label={mode === 'supplemental' ? 'Сумма доплаты' : 'Сумма зарплаты'} value={amount} onChange={setAmount} />}
      <Field label="Комментарий" value={note} onChangeText={setNote} maxLength={500} multiline />
    </FinanceForm>
  );
}

function AccrualDetails({ id, data, onClose }: { id: string; data: FinanceData; onClose: () => void }) {
  const result = useSalaryAccrual(id);
  const row = result.data;
  const [editor, setEditor] = useState<'pay' | 'edit' | 'cancel' | 'reverse' | null>(null);
  const [paymentId, setPaymentId] = useState('');
  const closeEditor = () => setEditor(null);
  return (
    <BottomSheet visible title="Начисление зарплаты" onClose={onClose} maxHeight="92%">
      {result.isPending ? <Loading /> : result.isError ? (
        <FinanceQueryError error={result.error} retry={() => void result.refetch()} />
      ) : row ? (
        <SheetScrollView contentContainerStyle={financeStyles.body}>
          <View style={financeStyles.card}>
            <Text style={financeStyles.heading}>{row.employeeName}</Text>
            <FinanceLine label="Расчётный месяц" value={row.month} />
            <FinanceLine label="Начислено" value={financeMoney(row.amount)} />
            <FinanceLine label="Выплачено" value={financeMoney(row.paidAmount)} />
            <FinanceLine label="К выплате" value={financeMoney(row.amount - row.paidAmount)} />
            <FinanceLine label="Создал" value={row.createdByName} />
            {row.note ? <Text style={financeStyles.muted}>{row.note}</Text> : null}
            {row.voidedAt ? <FinanceLine label="Отменено" value={financeDateTime(row.voidedAt)} /> : null}
            {row.voidReason ? <Text style={financeStyles.muted}>{row.voidReason}</Text> : null}
          </View>
          {!row.voidedAt && data.canManage ? <View style={financeStyles.toolbar}>
            {row.amount > row.paidAmount && data.accounts.length ? <Button title="Выплатить" size="md" onPress={() => setEditor('pay')} /> : null}
            <Button title="Исправить начисление" size="md" variant="secondary" onPress={() => setEditor('edit')} />
            {!row.paidAmount ? <Button title="Отменить начисление" size="md" variant="secondary" danger onPress={() => setEditor('cancel')} /> : null}
          </View> : null}
          {row.payments.length ? <Text style={financeStyles.heading} translate>Выплаты</Text> : null}
          {row.payments.map((payment) => (
            <View key={payment.id} style={financeStyles.card}>
              <FinanceLine label={payment.accountName} value={financeMoney(payment.amount)} />
              <Text style={financeStyles.muted}>{financeDateTime(payment.occurredAt)} · {payment.actorName}</Text>
              {payment.note ? <Text style={financeStyles.muted}>{payment.note}</Text> : null}
              {payment.reversedAt ? <FinanceLine label="Сторнирована" value={financeDateTime(payment.reversedAt)} /> : null}
              {data.canManage && payment.reversible ? <Button title="Отменить ошибочную выплату" variant="secondary" size="md" danger
                onPress={() => { setPaymentId(payment.id); setEditor('reverse'); }} /> : null}
            </View>
          ))}
          {row.history.length ? <Text style={financeStyles.heading} translate>История изменений</Text> : null}
          {row.history.map((revision) => (
            <View key={revision.revision} style={financeStyles.card}>
              <FinanceLine label={revision.type === 'cancel' ? 'Отмена начисления' : 'Исправление'}
                value={financeDateTime(revision.at)} />
              <Text style={financeStyles.muted}>{revision.actorName} · {revision.reason}</Text>
              <Text style={financeStyles.muted}>{financeMoney(revision.before.amount)} → {financeMoney(revision.after.amount)}</Text>
            </View>
          ))}
          {editor === 'pay' ? <PayoutForm accrual={row} accounts={data.accounts} onClose={closeEditor} /> : null}
          {editor && editor !== 'pay' ? <CorrectionForm key={editor} mode={editor} accrual={row} paymentId={paymentId} onClose={closeEditor} /> : null}
        </SheetScrollView>
      ) : null}
    </BottomSheet>
  );
}

function PayoutForm({ accrual: initialAccrual, accruals, accounts, onClose }: {
  accrual: PayrollAccrual; accruals?: PayrollAccrual[]; accounts: FinanceAccount[]; onClose: () => void;
}) {
  const { payout } = useFinanceWrites();
  const [requestKey] = useState(randomUUID);
  const [accrualId, setAccrualId] = useState(initialAccrual.id);
  const accrual = accruals?.find(({ id }) => id === accrualId) ?? (!accruals ? initialAccrual : undefined);
  const remainder = accrual ? remainingAccrual(accrual) : 0;
  const [amount, setAmount] = useState(() => String(remainingAccrual(initialAccrual)));
  const [accountId, setAccountId] = useState(accounts.find(({ isDefault }) => isDefault)?.id ?? accounts[0]?.id ?? '');
  const [note, setNote] = useState('');
  const parsed = parseMoney(amount);
  return (
    <FinanceForm title="Выплата зарплаты" submitLabel="Выплатить" onClose={onClose}
      disabled={!accrual || !!accrual.voidedAt || !accounts.some(({ id }) => id === accountId) || parsed == null || parsed <= 0 || parsed > remainder}
      submit={() => payout.mutateAsync({ id: accrualId, values: { requestKey, accountId, amount: parsed!, note: note.trim() || undefined } })}>
      <FinanceLine label="Сотрудник" value={initialAccrual.employeeName} />
      {accruals && (accruals.length > 1 || !accrual) ? <SelectField label="Что выплатить" value={accrual?.id ?? ''}
        options={accruals.map((entry) => ({ value: entry.id, label: (entry.supplemental ? 'Доплата' : 'Зарплата') + ' · ' +
          financeDateTime(entry.createdAt) + ' · ' + financeMoney(remainingAccrual(entry)) }))}
        onChange={(id) => {
          const selected = accruals.find((entry) => entry.id === id);
          if (!selected) return;
          setAccrualId(id);
          setAmount(String(remainingAccrual(selected)));
        }} /> : null}
      <FinanceLine label="К выплате" value={financeMoney(remainder)} />
      <SelectField label="Счёт списания" value={accountId} options={accounts.map(choice)} onChange={setAccountId} />
      <MoneyField label="Сумма выплаты" value={amount} onChange={setAmount} />
      <Field label="Комментарий" value={note} onChangeText={setNote} maxLength={500} multiline />
    </FinanceForm>
  );
}

function CorrectionForm({ mode, accrual, paymentId, onClose }: {
  mode: 'edit' | 'cancel' | 'reverse'; accrual: SalaryAccrualDetails; paymentId: string; onClose: () => void;
}) {
  const { editAccrual, cancelAccrual, reverseSalaryPayment } = useFinanceWrites();
  const [requestKey] = useState(randomUUID);
  const [revision] = useState(accrual.revision);
  const [amount, setAmount] = useState(String(accrual.amount));
  const [note, setNote] = useState(accrual.note ?? '');
  const [reason, setReason] = useState('');
  const parsed = parseMoney(amount);
  const title = mode === 'edit' ? 'Исправить начисление' : mode === 'cancel' ? 'Отменить начисление' : 'Отменить ошибочную выплату';
  return (
    <FinanceForm title={title} submitLabel={mode === 'edit' ? 'Сохранить' : title} onClose={onClose} danger={mode !== 'edit'}
      disabled={!reason.trim() || (mode === 'edit' && (parsed == null || parsed <= 0 || parsed < accrual.paidAmount))}
      submit={() => {
        const input = { id: accrual.id, requestKey, revision, reason: reason.trim() };
        if (mode === 'edit') return editAccrual.mutateAsync({ ...input, amount: parsed!, note: note.trim() });
        if (mode === 'cancel') return cancelAccrual.mutateAsync(input);
        return reverseSalaryPayment.mutateAsync({ id: accrual.id, paymentId, reason: reason.trim() });
      }}>
      {mode === 'edit' ? <>
        <FinanceLine label="Выплачено" value={financeMoney(accrual.paidAmount)} />
        <MoneyField value={amount} onChange={setAmount} />
        <Field label="Комментарий" value={note} onChangeText={setNote} maxLength={500} multiline />
      </> : null}
      <Field label="Причина исправления" value={reason} onChangeText={setReason} maxLength={500} multiline />
    </FinanceForm>
  );
}

const styles = StyleSheet.create({
  monthButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
    borderColor: colors.border, borderRadius: 8, backgroundColor: colors.card },
  disabled: { opacity: 0.45 },
  link: { color: colors.primary },
  linkText: { color: colors.primary, fontSize: 14 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: 'hidden' },
  summaryCell: { width: '50%', padding: spacing.md, gap: 4, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth, backgroundColor: colors.card },
  summaryWide: { width: '100%' },
  summaryValue: { fontSize: 20, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  summaryHint: { fontSize: 12, color: colors.textMuted },
  callout: { backgroundColor: colors.background },
  evidence: { gap: 2, paddingVertical: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
