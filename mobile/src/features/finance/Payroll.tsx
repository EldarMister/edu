import { useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { StyleSheet } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, EmptyState, Field, Loading } from '@/components/ui';
import { useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { useSocketEvent } from '@/services/socket';
import { WorkspaceSearch } from '@/screens/admin/WorkspaceSearch';
import { useRecordCards } from '@/screens/admin/RecordCards';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from '@/screens/admin/WorkspaceHeader';
import { useT } from '@/lib/i18n';
import { colors, spacing } from '@/theme';
import { financeKey, useFinanceWrites, usePayroll, useSalaryAccrual,
  type FinanceAccount, type FinanceData, type PayrollAccrual, type PayrollPeriod, type PayrollReport, type PayrollStaffRow,
  type SalaryAccrualDetails, type SalaryPaymentRecord } from './api';
import { FinanceEditorPage, FinanceForm, FinanceLine, FinanceQueryError, FinanceScroll, FinanceTable, MoneyField, SelectField, financeStyles } from './components';
import { FinancePeriod } from './FinancePeriod';
import { FinanceRegister, type RegisterColumn } from './FinanceRegister';
import { financeDateTime, financeDay, financeMoney, parseMoney } from './format';
import { choice, payoutOptionLabel, payrollCalendarPeriod, payrollMonthDots, payrollMonthlyDays, payrollWholeMonth, salaryPaymentLabel } from './rules';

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
  { key: 'employee', label: 'Сотрудник', width: 160 }, { key: 'position', label: 'Должность', width: 160 },
  { key: 'hours', label: 'Часы', width: 76, numeric: true }, { key: 'shifts', label: 'Смены', width: 76, numeric: true },
  { key: 'days', label: 'Рабочие дни', width: 112, numeric: true }, { key: 'hourlyPay', label: 'Оплата за часы', width: 130, numeric: true },
  { key: 'shiftPay', label: 'Оплата за смены', width: 136, numeric: true }, { key: 'monthlyPay', label: 'По месячной ставке', width: 140, numeric: true },
  { key: 'personalSales', label: 'Личные продажи', width: 135, numeric: true },
  { key: 'shiftSales', label: 'Продажи за рабочие смены', width: 200, numeric: true },
  { key: 'personalCommission', label: 'Комиссия с личных продаж', width: 202, numeric: true },
  { key: 'shiftCommission', label: 'Комиссия с продаж за смены', width: 210, numeric: true },
  { key: 'estimate', label: 'Рассчитано', width: 112, numeric: true }, { key: 'available', label: 'К начислению', width: 116, numeric: true },
  { key: 'accrued', label: 'Начислено', width: 112, numeric: true }, { key: 'paid', label: 'Выплачено', width: 112, numeric: true },
  { key: 'due', label: 'Остаток', width: 112, numeric: true },
] as const satisfies readonly RegisterColumn[];
type PayrollColumn = typeof payrollColumns[number]['key'];
type PayrollValueColumn = Exclude<PayrollColumn, 'employee' | 'position'>;
const initialColumns: PayrollColumn[] = ['employee', 'position', 'hours', 'shifts', 'estimate', 'accrued', 'paid', 'due'];
const monthColumns = new Set<PayrollColumn>(['available', 'accrued', 'paid', 'due']);
const workingTime = new Set<PayrollColumn>(['hours', 'shifts', 'days']);
const calculationBreakdown = new Set<PayrollColumn>([
  'hourlyPay', 'shiftPay', 'monthlyPay', 'personalSales', 'shiftSales', 'personalCommission', 'shiftCommission',
]);

function payrollValue(row: PayrollStaffRow, key: PayrollValueColumn) {
  return calculationBreakdown.has(key) && !row.timeTrackingAvailable ? null : row[key];
}

function payrollCell(key: PayrollValueColumn, value: number | null) {
  return { value, display: workingTime.has(key) && value != null ? number.format(value) : financeMoney(value) };
}

function remainingAccrual(accrual: PayrollAccrual) {
  return Math.round((accrual.amount - accrual.paidAmount) * 100) / 100;
}

export function payrollMonthLabel(month: string) {
  return monthFormat.format(new Date(month + '-01T00:00:00Z'));
}

let requestedPayrollEmployee = '';
/** PWA `?view=payroll&payrollEmployee=`: the staff card opens this employee's payroll on the next payroll render. */
export function openPayrollEmployee(id: string) {
  requestedPayrollEmployee = id;
}

/** Port of PWA PayrollRegister: a whole month is the payroll month, any other period only shows the calculation. */
export function PayrollRegister({ data }: { data: FinanceData }) {
  const today = financeDay();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [range, setRange] = useState<PayrollRange | null>(null);
  const [search, setSearch] = useState('');
  const [position, setPosition] = useState('');
  const [filter, setFilter] = useState<PayrollFilter>('');
  const [sort, setSort] = useState<{ key: PayrollColumn; ascending: boolean }>({ key: 'employee', ascending: true });
  const [selection, setSelection] = useState(() => {
    const requested = requestedPayrollEmployee;
    requestedPayrollEmployee = '';
    return requested;
  });
  const phone = useRecordCards();
  const report = usePayroll(range ?? month, data.canViewAll);
  const queryClient = useQueryClient();
  const refreshPayroll = () => { void queryClient.invalidateQueries({ queryKey: [...financeKey, 'payroll'] }); };
  useSocketEvent('waiter:shift_ended', refreshPayroll, [queryClient]);
  useSocketEvent('waiter:shift_updated', refreshPayroll, [queryClient]);
  if (!data.canViewAll) return <EmptyState text="Нет доступа к ведомости зарплаты" />;

  const staff = report.data?.staff ?? [];
  const selected = staff.find((employee) => employee.userId === selection);
  if (selected) return <PayrollEmployeeDetails key={month + ':' + (range ? range.from + range.to : '') + ':' + selected.userId}
    employee={selected} month={month} range={range ?? undefined} data={data}
    entries={report.data?.records.filter(({ userId }) => userId === selected.userId) ?? []} onClose={() => setSelection('')} />;

  const positions = [...new Set(staff.map((row) => row.position).filter(Boolean))].sort((left, right) => left.localeCompare(right, 'ru'));
  const effectivePosition = positions.includes(position) ? position : '';
  const available = payrollColumns.filter(({ key }) => !range || !monthColumns.has(key));
  const { key: sortKey, ascending } = available.some(({ key }) => key === sort.key) ? sort : { key: 'employee' as const, ascending: true };
  const valueColumns = available.map(({ key }) => key).filter((key): key is PayrollValueColumn => key !== 'employee' && key !== 'position');
  const term = search.trim().toLocaleLowerCase('ru-RU');
  const sortValue = (row: PayrollStaffRow) => sortKey === 'employee' ? row.name : sortKey === 'position' ? row.position : payrollValue(row, sortKey);
  const employees = staff.filter((row) => (!effectivePosition || row.position === effectivePosition)
    && row.name.toLocaleLowerCase('ru-RU').includes(term)
    && (range || filter !== 'calculated' || row.available > 0)
    && (range || filter !== 'due' || row.due > 0)).sort((a, b) => {
    const left = sortValue(a);
    const right = sortValue(b);
    if ((left == null) !== (right == null)) return left == null ? 1 : -1;
    const result = typeof left === 'number' && typeof right === 'number' ? left - right
      : String(left ?? '').localeCompare(String(right ?? ''), 'ru');
    return (ascending ? result : -result) || a.name.localeCompare(b.name, 'ru');
  });
  const totals = Object.fromEntries(valueColumns.map((key) => {
    // One receipt can count in the shifts of several employees, so their sum means nothing.
    if (key === 'shiftSales') return [key, { value: null }];
    const known = employees.map((row) => payrollValue(row, key)).filter((value): value is number => value != null);
    return [key, payrollCell(key, known.length ? known.reduce((cents, value) => cents + Math.round(value * 100), 0) / 100 : null)];
  }));
  const shown = payrollCalendarPeriod(month, range ?? undefined, today);
  const period = <FinancePeriod from={shown.from} to={shown.to} onApply={(next) => {
    setSelection('');
    if (payrollWholeMonth(next.from, next.to, today)) {
      setMonth(next.from.slice(0, 7));
      setRange(null);
    } else setRange(next);
  }} />;
  if (!report.data || report.isError) return <FinanceScroll>
    <WorkspaceHeaderActions>{period}</WorkspaceHeaderActions>
    {report.isError ? <FinanceQueryError error={report.error} retry={() => void report.refetch()} /> : <Loading />}
  </FinanceScroll>;
  return <FinanceScroll>
    <WorkspaceHeaderCount count={employees.length} />
    <FinanceRegister key={range ? 'period' : 'month'} columnPreference={range ? 'payroll-period' : 'payroll-month'} period={period} actionWidth={90}
      title={'Зарплата · ' + (range ? shortDay(range.from) + ' — ' + shortDay(range.to) : payrollMonthLabel(month))}
      defaultColumns={initialColumns.filter((key) => !range || !monthColumns.has(key))}
      columns={available.map((column): RegisterColumn => ({ ...column, sort: {
        ascending: sortKey === column.key ? ascending : undefined,
        toggle: () => setSort({ key: column.key, ascending: sortKey !== column.key || !ascending }),
      } }))}
      notice={range ? <Text style={styles.notice} translate>Начисления и выплаты доступны, когда выбран целый месяц.</Text> : null}
      filters={<>
        <WorkspaceSearch label="Поиск сотрудника" value={search} onChange={setSearch} style={phone ? styles.searchPhone : undefined} />
        <Select title="Должность" value={effectivePosition} onChange={setPosition} style={styles.select}
          options={[{ value: '', label: 'Все должности' }, ...positions.map((name) => ({ value: name, label: name, translate: false }))]} />
        {!range ? <Select title="Состояние расчёта" value={filter} onChange={setFilter} options={filters} style={styles.select} /> : null}
      </>}
      rows={employees.map((row) => ({ id: row.userId, values: {
        employee: { value: row.name, display: <FastPressable accessibilityRole="link" hitSlop={6} onPress={() => setSelection(row.userId)}>
          <Text style={styles.name}>{row.name}</Text>
        </FastPressable> },
        position: { value: row.position || '—' },
        ...Object.fromEntries(valueColumns.map((key) => [key, payrollCell(key, payrollValue(row, key))])),
      }, action: <FastPressable accessibilityRole="button" accessibilityLabel={'Расчёт: ' + row.name} hitSlop={8} onPress={() => setSelection(row.userId)}>
        <Text style={styles.linkText} translate>Расчёт</Text>
      </FastPressable> }))}
      totals={{ employee: { value: 'Итого', translate: true }, position: { value: null, display: '' }, ...totals }}
      empty="За выбранный период сотрудники не найдены" />
  </FinanceScroll>;
}

function PayrollEmployeeDetails({ employee, month, range, data, entries, onClose }: {
  employee: PayrollStaffRow; month: string; range?: PayrollRange; data: FinanceData; entries: PayrollReport['records']; onClose: () => void;
}) {
  const t = useT();
  const phone = useRecordCards();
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

  if (historyId) return <AccrualDetails key={historyId} id={historyId} data={data} onClose={() => setHistoryId('')} />;
  return (
    <FinanceEditorPage title={employee.name} onClose={onClose}>
        <View style={[financeStyles.row, styles.meta]}>
          <Text style={[financeStyles.muted, financeStyles.grow]}>
            {(range ? shortDay(range.from) + ' — ' + shortDay(range.to) : payrollMonthLabel(month)) + ' · ' + (employee.position || 'Без должности')}
          </Text>
          {canAccrue ? <Select title="Дополнительные действия с зарплатой" placeholder="Другие действия" value="" style={styles.select}
            options={[{ value: 'supplemental', label: 'Добавить премию или доплату' }, { value: 'manual', label: 'Начислить вручную' }]}
            onChange={(value) => { if (value) setEditor(value as AccrualMode); }} /> : null}
        </View>
        <View style={styles.summary}>
          {summary.map(({ label, amount, hint }) => (
            <View key={label} style={[styles.summaryCell, range ? styles.summaryWide : !phone && styles.summaryQuarter]}>
              <Text style={financeStyles.muted} translate>{label}</Text>
              <Text style={styles.summaryValue}>{financeMoney(amount)}</Text>
              <Text style={styles.summaryHint} translate>{hint}</Text>
            </View>
          ))}
        </View>
        {!range ? <View style={[financeStyles.card, styles.callout]}>
          <Text style={financeStyles.muted}>{!canAccrue && !canPay ? 'Доступен только просмотр расчёта и истории выплат.'
            : employee.available > 0 ? `К начислению по расчёту: ${financeMoney(employee.available)}. Проверьте расшифровку и подтвердите сумму перед выплатой.`
            : employee.due > 0 ? 'Зарплата начислена. Выберите счёт и укажите сумму полной или частичной выплаты.'
            : employee.accrued > 0 ? 'Зарплата за этот месяц выплачена.'
            : t('Начислений пока нет. Проверьте ставки сотрудника за выбранный месяц или начислите сумму вручную.')}</Text>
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
          <Text style={financeStyles.label} accessibilityRole="header" translate>Начисления за месяц</Text>
          <FinanceTable label="Начисления за месяц" headers={['Дата', 'Начисление', 'Сумма', 'Выплачено', 'Остаток', '']} amounts={[2, 3, 4]}
            widths={[150, 200, 130, 130, 130, 200]} empty="Подтвердите расчёт, чтобы начислить зарплату за этот месяц."
            rows={entries.map((entry) => ({ key: entry.id, cells: [
              financeDateTime(entry.createdAt),
              <View key="kind">
                <Text style={styles.cellText} translate>{entry.supplemental ? 'Премия / доплата' : entry.calculation ? 'По расчёту' : 'Вручную'}</Text>
                {entry.note ? <Text style={styles.summaryHint}>{entry.note}</Text> : null}
              </View>,
              entry.voidedAt ? <Text key="amount" style={[styles.cellText, styles.numeric, styles.voided]}>{financeMoney(entry.amount)}</Text> : financeMoney(entry.amount),
              financeMoney(entry.paidAmount), entry.voidedAt ? t('Отменено') : financeMoney(entry.amount - entry.paidAmount),
              <FastPressable key="history" accessibilityRole="button" hitSlop={6} onPress={() => setHistoryId(entry.id)}>
                <Text style={styles.linkText} translate>{canAccrue ? 'История и исправления' : 'История'}</Text>
              </FastPressable>,
            ] }))} />
        </> : null}
      {editor === 'payout' && canPay ? <PayoutForm accrual={payable[0]} accruals={payable} accounts={data.accounts} dialog
        onClose={() => setEditor(null)} /> : null}
      {editor && editor !== 'payout' && canAccrue ? <AccrualForm month={month} mode={editor} employee={employee} onClose={() => setEditor(null)} /> : null}
    </FinanceEditorPage>
  );
}

function PayrollBreakdown({ employee }: { employee: PayrollStaffRow }) {
  const t = useT();
  const units = (amount: number | null, unit: string) => amount == null ? '—' : number.format(amount) + ' ' + unit;
  // A newer server prorates the monthly rate by calendar days; an older one counted worked days.
  const monthlyDays = payrollMonthlyDays(employee.rateIntervals);
  const lines = [
    { label: 'За часы', base: units(employee.hours, 'ч'), amount: employee.hourlyPay },
    { label: 'За смены', base: units(employee.shifts, 'смен'), amount: employee.shiftPay },
    { label: 'Месячная ставка', base: monthlyDays !== undefined ? number.format(monthlyDays) + ' ' + t('календ. дн.')
      : employee.rateIntervals?.length === 0 ? '—' : units(employee.days, 'раб. дней'), amount: employee.monthlyPay },
    { label: 'Личные продажи', base: financeMoney(employee.personalSales), amount: employee.personalCommission },
    { label: 'Продажи за рабочую смену', base: financeMoney(employee.shiftSales), amount: employee.shiftCommission },
  ];
  return <FinanceTable label="Расшифровка расчёта" headers={['Основание', 'За период', 'Сумма']} amounts={[1, 2]} widths={[220, 150, 150]}
    rows={lines.map(({ label, base, amount }) => ({ key: label, cells: [t(label), base, financeMoney(amount)] }))} />;
}

function PayrollEvidence({ userId, period }: { userId: string; period: PayrollPeriod }) {
  const t = useT();
  const query = usePayroll(period, true, userId);
  const [open, setOpen] = useState<'shifts' | 'sales' | null>(null);
  const employee = query.data?.staff[0];
  if (query.isPending) return <Loading />;
  if (query.isError) return <FinanceQueryError error={query.error} retry={() => void query.refetch()} />;
  if (!employee) return <Text style={financeStyles.muted} translate>Нет данных для расчёта.</Text>;
  const intervals = employee.rateIntervals ?? [];
  const workShifts = employee.workShifts ?? [];
  const sales = intervals.flatMap((interval) => interval.sales);
  const rate = (value: number, effective: boolean) => financeMoney(effective ? value : null);
  return (
    <View style={[financeStyles.stack, financeStyles.divider]}>
      <Text style={financeStyles.label} translate>Ставки по периодам</Text>
      <FinanceTable label="Ставки по периодам" headers={['Период', 'Должность', 'За час', 'За смену', 'За месяц', 'Личный %', 'Сменный %']}
        amounts={[2, 3, 4, 5, 6]} widths={[190, 150, 110, 110, 120, 100, 100]} empty="Нет ставок за выбранный период"
        rows={intervals.map((interval) => {
          const effective = !!interval.effectiveDay;
          return { key: interval.from, cells: [
            shortDay(interval.from) + ' — ' + shortDay(interval.to), interval.personal ? t('Личные ставки') : interval.position ?? '—',
            rate(interval.rates.hourly, effective), rate(interval.rates.perShift, effective), rate(interval.rates.monthly, effective),
            effective ? number.format(interval.rates.personalPercent) + '%' : '—',
            effective ? number.format(interval.rates.shiftPercent) + '%' : '—',
          ] };
        })} />
      <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open === 'shifts' }} style={financeStyles.row}
        onPress={() => setOpen(open === 'shifts' ? null : 'shifts')}>
        <Text style={[financeStyles.label, financeStyles.grow]}>{t('Рабочие смены') + ' (' + workShifts.length + ')'}</Text>
        <PwaIcon name={open === 'shifts' ? 'chevronDown' : 'chevronRight'} size={18} color={colors.textMuted} />
      </FastPressable>
      {open === 'shifts' ? <FinanceTable label="Рабочие смены" headers={['Начало', 'Окончание']} widths={[190, 190]} empty="Закрытых смен за этот период нет"
        rows={workShifts.map((shift) => ({ key: shift.id, cells: [financeDateTime(shift.startedAt), financeDateTime(shift.endedAt)] }))} /> : null}
      <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open === 'sales' }} style={financeStyles.row}
        onPress={() => setOpen(open === 'sales' ? null : 'sales')}>
        <Text style={[financeStyles.label, financeStyles.grow]}>{t('Продажи') + ' (' + new Set(sales.map(({ orderId }) => orderId)).size + ')'}</Text>
        <PwaIcon name={open === 'sales' ? 'chevronDown' : 'chevronRight'} size={18} color={colors.textMuted} />
      </FastPressable>
      {open === 'sales' ? <FinanceTable label="Продажи" headers={['Чек', 'Закрытие', 'Тип', 'Категория', 'База', 'Процент', 'Комиссия']} amounts={[4, 5, 6]}
        widths={[90, 150, 190, 150, 120, 100, 130]} empty="Оплаченных чеков за этот период нет"
        rows={sales.map((sale) => ({ key: [sale.orderId, sale.kind, sale.categoryId ?? 'none'].join('.'), cells: [
          sale.number, financeDateTime(sale.closedAt),
          t(sale.kind === 'shiftPercent' ? 'За смену' : sale.openerRecorded ? 'Личная' : 'Личная · по данным старого чека'),
          sale.categoryName ?? '—', financeMoney(sale.base), number.format(sale.percent) + '%', commissionNumber.format(sale.amount) + ' с',
        ] }))} /> : null}
      <Text style={styles.summaryHint} translate>Личный процент получает сотрудник, открывший чек. Для старого чека без автора используется назначенный сотрудник.</Text>
      <Text style={styles.summaryHint} translate>Сменный процент получает каждый сотрудник со своей ставкой, если чек оплачен в пределах его закрытой рабочей смены.</Text>
      <Text style={styles.summaryHint} translate>Комиссия начисляется с оплаченных товаров и блюд с учётом скидок и возвратов. Доставка и обслуживание в базу комиссии не входят. Месячная ставка делится на число дней месяца и умножается на календарные дни её действия у сотрудника в выбранном периоде.</Text>
    </View>
  );
}

function AccrualForm({ month, mode, employee, onClose }: { month: string; mode: AccrualMode; employee: PayrollStaffRow; onClose: () => void }) {
  const { accrue } = useFinanceWrites();
  const queryClient = useQueryClient();
  const [requestKey] = useState(randomUUID);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const calculated = mode === 'calculated';
  const supplemental = mode === 'supplemental';
  const value = calculated ? employee.available : parseMoney(amount);
  return (
    <FinanceForm transactionDialog title={calculated ? 'Подтвердить расчёт зарплаты' : supplemental ? 'Премия или доплата' : 'Начислить зарплату вручную'}
      submitLabel="Начислить" onClose={onClose} changed={!!amount || !!note} cancelLabel="Отменить"
      disabled={value == null || value <= 0}
      submit={async () => {
        try {
          await accrue.mutateAsync({ userId: employee.userId, month, requestKey, amount: value!, calculated, supplemental, note: note.trim() || undefined });
        } catch (error) {
          if (calculated) void queryClient.invalidateQueries({ queryKey: [...financeKey, 'payroll'] });
          throw error;
        }
      }}>
      <Text style={financeStyles.muted}>{employee.name + ' · ' + payrollMonthDots(month)}</Text>
      {calculated ? <>
        <Text style={financeStyles.muted} translate>Подтвердите зарплату по закрытым рабочим сменам и продажам за месяц. Уже начисленная основная зарплата вычтена из суммы.</Text>
        <FinanceLine label="К начислению за месяц" value={financeMoney(value)} />
        <Text style={financeStyles.muted}>{'По ставкам ' + financeMoney(employee.estimate)
          + '. Основная зарплата уже начислена: ' + financeMoney(employee.baseAccrued)
          + '. Доплаты: ' + financeMoney(employee.supplementalAccrued) + '.'}</Text>
        {employee.hours === 0 ? <Text style={financeStyles.muted} translate>В выбранном месяце нет закрытых рабочих смен. Часы и смены появятся после завершения рабочего дня в табеле.</Text> : null}
      </> : <>
        <MoneyField label={supplemental ? 'Сумма доплаты' : 'Сумма зарплаты'} value={amount} onChange={setAmount} />
        <Text style={financeStyles.muted} translate>{supplemental
          ? 'Сумма добавится к зарплате по ставкам за выбранный месяц. Она не уменьшает основное начисление.'
          : 'Основная зарплата за выбранный месяц. При последующем начислении по ставкам эта сумма будет вычтена, чтобы не начислить зарплату дважды.'}</Text>
      </>}
      <Field label="Комментарий" value={note} onChangeText={setNote} maxLength={500} multiline />
      <Text style={financeStyles.muted} translate>Списание со счёта произойдёт при фактической выплате.</Text>
    </FinanceForm>
  );
}

type SalaryAction = { kind: 'edit' } | { kind: 'cancel' } | { kind: 'reverse'; payment: SalaryPaymentRecord };

/** PWA SalaryAccrualCard: the accrual, its payouts with cancellations and its correction history. */
function AccrualDetails({ id, data, onClose }: { id: string; data: FinanceData; onClose: () => void }) {
  const query = useSalaryAccrual(id);
  const row = query.data;
  const [action, setAction] = useState<SalaryAction | null>(null);
  const [paying, setPaying] = useState(false);
  const t = useT();
  const canEdit = data.canManage;
  const canPay = data.canManage && data.accounts.length > 0;
  const status = isAxiosError(query.error) ? query.error.response?.status : undefined;
  const unavailable = status === 403 || status === 404;
  if (paying && row) return <PayoutForm accrual={row} accounts={data.accounts} onClose={() => setPaying(false)} />;
  return (
    <FinanceEditorPage title={t(unavailable ? 'Запись недоступна' : 'Начисление зарплаты')} onClose={onClose}>
      {query.isPending ? <Loading /> : unavailable ? (
        <Text accessibilityRole="alert" style={financeStyles.muted} translate>Проверьте, существует ли запись и есть ли у вас доступ.</Text>
      ) : query.isError ? (
        <FinanceQueryError error={query.error} retry={() => void query.refetch()} />
      ) : row ? (
        <>
          <View style={financeStyles.group}>
            <Text style={financeStyles.heading}>{row.employeeName}</Text>
            <Text style={financeStyles.muted}>
              <Text translate>Расчётный месяц:</Text>{' ' + payrollMonthDots(row.month) + ' · '}
              <Text translate>{row.supplemental ? 'Премия / доплата' : 'Основная зарплата'}</Text>
            </Text>
          </View>
          <View style={styles.accrualTotals}>
            {([
              ['Начислено', row.voidedAt ? 0 : row.amount], ['Выплачено', row.paidAmount],
              ['К выплате', row.voidedAt ? 0 : row.amount - row.paidAmount],
            ] as const).map(([label, amount]) => (
              <View key={label} style={styles.accrualTotal}>
                <Text style={financeStyles.muted} translate>{label}</Text>
                <Text style={[financeStyles.label, styles.tabular]}>{financeMoney(amount)}</Text>
              </View>
            ))}
          </View>
          {row.note ? <Text style={styles.note}>{row.note}</Text> : null}
          {row.voidedAt ? (
            <Text style={financeStyles.muted}><Text translate>Отменено</Text>{' ' + financeDateTime(row.voidedAt) + ': ' + (row.voidReason ?? '')}</Text>
          ) : (
            <View style={financeStyles.toolbar}>
              {canPay && row.paidAmount < row.amount ? <Button title="Выплатить" size="md" onPress={() => setPaying(true)} /> : null}
              {canEdit ? <Button title="Исправить начисление" size="md" variant="secondary" onPress={() => setAction({ kind: 'edit' })} /> : null}
              {canEdit && row.paidAmount === 0 ? <Button title="Отменить начисление" size="md" variant="secondary"
                onPress={() => setAction({ kind: 'cancel' })} /> : null}
            </View>
          )}
          <View style={financeStyles.group} accessibilityLabel="История выплат">
            <Text style={financeStyles.label} translate>Выплаты и отмены</Text>
            <Text style={financeStyles.muted} translate>Дата выплаты — день движения денег по счёту. Расчётный месяц начисления при этом сохраняется.</Text>
            <FinanceTable label="История выплат" amounts={[4]} widths={[132, 132, 150, 150, 136, 150, 180, 170]}
              headers={['Дата записи', 'Дата движения', 'Операция', 'Счёт', 'Сумма по счёту', 'Сотрудник', 'Комментарий', '']}
              rows={row.payments.map((payment) => ({ key: payment.id, cells: [
                financeDateTime(payment.createdAt), financeDateTime(payment.occurredAt),
                <Text key="label" style={styles.cellText} translate>{salaryPaymentLabel(payment)}</Text>,
                payment.accountName, financeMoney(payment.amount), payment.actorName, payment.note || '—',
                canEdit && payment.reversible ? (
                  <FastPressable key="reverse" accessibilityRole="button" hitSlop={6} onPress={() => setAction({ kind: 'reverse', payment })}>
                    <Text style={styles.linkText} translate>Отменить выплату</Text>
                  </FastPressable>
                ) : payment.reverseBlockedReason ? <Text key="blocked" style={styles.summaryHint}>{payment.reverseBlockedReason}</Text> : null,
              ] }))}
              empty="Выплат пока нет" />
          </View>
          <View style={financeStyles.group} accessibilityLabel="История исправлений">
            <Text style={financeStyles.label} translate>История начисления</Text>
            <Text style={financeStyles.muted}>
              <Text translate>Создано</Text>{' ' + financeDateTime(row.createdAt) + ' · ' + row.createdByName + '. '}
              <Text translate>Исправления сохраняют автора, причину и предыдущую сумму.</Text>
            </Text>
            <FinanceTable label="История исправлений" amounts={[2, 3]} widths={[132, 160, 120, 120, 150, 220]}
              headers={['Дата', 'Действие', 'Было', 'Стало', 'Автор', 'Причина']}
              rows={row.history.map((entry) => ({ key: String(entry.revision), cells: [
                financeDateTime(entry.at),
                <Text key="type" style={styles.cellText} translate>{entry.type === 'cancel' ? 'Отмена начисления' : 'Исправление'}</Text>,
                financeMoney(entry.before.amount), entry.type === 'cancel' ? '—' : financeMoney(entry.after.amount), entry.actorName,
                <View key="reason">
                  <Text style={styles.cellText}>{entry.reason}</Text>
                  {entry.before.note !== entry.after.note ? <Text style={styles.summaryHint}>
                    <Text translate>Комментарий:</Text>{' ' + (entry.before.note || '—') + ' → ' + (entry.after.note || '—')}
                  </Text> : null}
                </View>,
              ] }))}
              empty="Начисление не исправляли" />
          </View>
        </>
      ) : null}
      {canEdit && action && row ? <SalaryActionForm key={action.kind} action={action} accrual={row} onClose={() => setAction(null)} /> : null}
    </FinanceEditorPage>
  );
}

function PayoutForm({ accrual: initialAccrual, accruals = [], accounts, dialog = false, onClose }: {
  accrual: PayrollAccrual; accruals?: PayrollAccrual[]; accounts: FinanceAccount[]; dialog?: boolean; onClose: () => void;
}) {
  const { payout } = useFinanceWrites();
  const [requestKey] = useState(randomUUID);
  const [accountId, setAccountId] = useState('');
  const [accrualId, setAccrualId] = useState(initialAccrual.id);
  const accrual = accruals.find(({ id }) => id === accrualId) ?? initialAccrual;
  const remainder = remainingAccrual(accrual);
  const [initialAmount] = useState(() => String(remainingAccrual(initialAccrual)));
  const [amount, setAmount] = useState(initialAmount);
  const [note, setNote] = useState('');
  const parsed = parseMoney(amount);
  return (
    <FinanceForm transactionDialog={dialog} page={!dialog} title="Выплата зарплаты" submitLabel="Выплатить" onClose={onClose} cancelLabel={dialog ? 'Отменить' : undefined}
      changed={!!accountId || !!note || amount !== initialAmount || accrualId !== initialAccrual.id}
      disabled={!accountId || parsed == null || parsed <= 0 || parsed > remainder}
      submit={() => payout.mutateAsync({ id: accrual.id, values: { requestKey, accountId, amount: parsed!, note: note.trim() || undefined } })}>
      <FinanceLine label="Сотрудник" value={accrual.employeeName} />
      <FinanceLine label="За расчётный месяц" value={payrollMonthDots(accrual.month)} />
      {accruals.length > 1 ? <SelectField label="Что выплатить" value={accrualId}
        options={accruals.map((entry) => ({ value: entry.id, label: payoutOptionLabel(entry), translate: false }))}
        onChange={(id) => {
          setAccrualId(id);
          const selected = accruals.find((entry) => entry.id === id);
          if (selected) setAmount(String(remainingAccrual(selected)));
        }} /> : null}
      <FinanceLine label="К выплате" value={financeMoney(remainder)} />
      <SelectField label="Счёт списания" value={accountId} onChange={setAccountId}
        options={[{ value: '', label: 'Выберите счёт' }, ...accounts.map(choice)]} />
      <MoneyField label="Сумма выплаты" value={amount} onChange={setAmount} />
      <Text style={financeStyles.muted} translate>Можно выплатить часть суммы. Остаток сохранится в расчёте сотрудника за этот месяц.</Text>
      <Field label="Комментарий" value={note} onChangeText={setNote} maxLength={500} multiline />
    </FinanceForm>
  );
}

/** PWA SalaryActionDialog: correct or cancel an accrual, or cancel an erroneous payout. */
function SalaryActionForm({ action, accrual, onClose }: { action: SalaryAction; accrual: SalaryAccrualDetails; onClose: () => void }) {
  const { editAccrual, cancelAccrual, reverseSalaryPayment } = useFinanceWrites();
  const [requestKey] = useState(randomUUID);
  const [revision] = useState(accrual.revision);
  const [amount, setAmount] = useState(String(accrual.amount));
  const [note, setNote] = useState(accrual.note ?? '');
  const [reason, setReason] = useState('');
  const parsed = parseMoney(amount);
  const title = action.kind === 'edit' ? 'Исправить начисление' : action.kind === 'cancel' ? 'Отменить начисление' : 'Отменить ошибочную выплату';
  return (
    <FinanceForm modal={448} title={title} submitLabel={action.kind === 'edit' ? 'Сохранить исправление' : 'Подтвердить отмену'} cancelLabel="Назад"
      onClose={onClose} danger={action.kind !== 'edit'}
      disabled={!reason.trim() || (action.kind === 'edit' && (parsed == null || parsed <= 0 || parsed < accrual.paidAmount))}
      submit={() => {
        const input = { id: accrual.id, requestKey, revision, reason: reason.trim() };
        if (action.kind === 'edit') return editAccrual.mutateAsync({ ...input, amount: parsed!, note: note.trim() });
        if (action.kind === 'cancel') return cancelAccrual.mutateAsync(input);
        return reverseSalaryPayment.mutateAsync({ id: accrual.id, paymentId: action.payment.id, reason: reason.trim() });
      }}>
      {action.kind === 'edit' ? <>
        <MoneyField label="Сумма начисления" value={amount} onChange={setAmount} />
        <Text style={financeStyles.muted}>{'Уже выплачено ' + financeMoney(accrual.paidAmount)
          + '. Новая сумма не может быть меньше выплаты. Исправится задолженность; расчёт по ставкам и движения по счетам сохранятся.'}</Text>
        <Field label="Комментарий" value={note} onChangeText={setNote} maxLength={500} multiline />
      </> : action.kind === 'cancel' ? (
        <Text style={financeStyles.muted} translate>Начисление будет исключено из задолженности. Запись и история сохранятся. Деньги по счетам не перемещаются.</Text>
      ) : (
        <Text style={financeStyles.muted}>{`Отменяйте запись только если деньги сотруднику фактически не выдавали. Баланс счёта «${action.payment.accountName}» восстановится на ${financeMoney(-action.payment.amount)}, а задолженность сотруднику увеличится. В движении денег исправление относится к дате исходной выплаты.`}</Text>
      )}
      <Field label="Причина исправления" value={reason} onChangeText={setReason} maxLength={500} multiline />
    </FinanceForm>
  );
}

const styles = StyleSheet.create({
  searchPhone: { width: '100%' },
  select: { height: 36, borderRadius: 8 },
  notice: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, color: colors.textMuted, fontSize: 14 },
  name: { color: colors.primary, fontSize: 15, lineHeight: 21, fontWeight: '500' },
  meta: { flexWrap: 'wrap' },
  linkText: { color: colors.primary, fontSize: 14 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: 'hidden' },
  summaryCell: { width: '50%', padding: spacing.md, gap: 4, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth, backgroundColor: colors.card },
  summaryWide: { width: '100%' },
  summaryQuarter: { width: '25%' },
  summaryValue: { fontSize: 20, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  summaryHint: { fontSize: 12, color: colors.textMuted },
  callout: { backgroundColor: colors.background },
  numeric: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  voided: { textDecorationLine: 'line-through', color: colors.textMuted },
  accrualTotals: { flexDirection: 'row', borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: spacing.md, gap: spacing.md },
  accrualTotal: { flex: 1, minWidth: 0, gap: 4 },
  tabular: { fontVariant: ['tabular-nums'] },
  note: { fontSize: 14, color: colors.textPrimary },
  cellText: { fontSize: 14, color: colors.textPrimary },
});
