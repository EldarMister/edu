import { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { ColumnCheckbox, ColumnMenu } from '@/screens/admin/ColumnPopover';
import { WorkspaceHeaderActions } from '@/screens/admin/WorkspaceHeader';
import { colors, fontSize, spacing } from '@/theme';
import { RecordCard, RecordMetric, useRecordCards } from '@/screens/admin/RecordCards';
import { useRoom } from '@/screens/admin/reportSurface';
import { cashFlowForExport, type AccountType, type CashFlow, type FinanceAccount, type FinanceData } from './api';
import { buildCashFlowTable, cashFlowRows, flowCell, flowRatio, moveCashFlowMonth, orderCashFlowMonths, type FlowColumn, type FlowLine, type FlowMovement } from './cash-flow-table';
import { FinanceScroll, FinanceTable, financeStyles } from './components';
import { ReportTools } from './FinanceRegister';
import { shareFinanceWorkbook, useReportOutput } from './output';
import { registerHtml } from './register-output';
import { cashFlowWorkbook } from './report-workbooks';
import { cashFlowAccountCaption, cashFlowAccountScope } from './rules';

const optionTypes: { type: AccountType; label: string }[] = [{ type: 'noncash', label: 'карта' }, { type: 'cash', label: 'наличн.' }];
type CashFlowColumn = 'amounts' | 'percent';
const defaults: CashFlowColumn[] = [];
const defaultMonthOrder: string[] = [];
const columnOptions: { value: CashFlowColumn; label: string }[] = [
  { value: 'amounts', label: 'Карта и наличные, деньги' }, { value: 'percent', label: 'Карта и наличные, %' },
];
const percentFormat = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 2 });
const cellMoney = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const detailDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeZone: 'Asia/Bishkek' });

function visibleLines(lines: FlowLine[], expanded: string[] | null, path = '', depth = 0): { line: FlowLine; id: string; depth: number }[] {
  return lines.flatMap((line) => {
    const id = path + '/' + line.id;
    return [{ line, id, depth },
      ...(!expanded || expanded.includes(id) ? visibleLines(line.children ?? [], expanded, id, depth + 1) : [])];
  });
}

export function CashFlowRegister({ data, flow, from, to, accounts, onAccounts, period }: {
  data: FinanceData;
  flow: CashFlow;
  from: string;
  to: string;
  accounts: string[];
  onAccounts: (value: string[]) => void;
  /** The period picker, shown in the page header. */
  period: ReactNode;
}) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const [detail, setDetail] = useState<{ title: string; rows: FlowMovement[] }>();
  // Phones: every line is a block with its months under it.
  const cards = useRecordCards();
  const { room, onLayout } = useRoom();
  const [columns, saveColumns] = useColumnPreference<CashFlowColumn>('finance-cash-flow', defaults);
  const [monthOrder, saveMonthOrder] = useColumnPreference('finance-cash-flow-periods', defaultMonthOrder);
  const t = useT();
  const { canAction } = usePermissions();
  const output = useReportOutput();
  const included = useMemo(() => accounts.length ? data.accounts.filter(({ id }) => accounts.includes(id)) : data.accounts, [accounts, data.accounts]);
  const { periods, lines, byAccount } = useMemo(() => buildCashFlowTable(flow, included, data.categories, data.entries, from, to),
    [flow, included, data.categories, data.entries, from, to]);
  const showAmounts = columns.includes('amounts');
  const showPercent = columns.includes('percent');
  const months = orderCashFlowMonths(periods, monthOrder);
  const totalPeriod = periods.find(({ key }) => key === 'total');
  const orderedPeriods = totalPeriod ? [...months, totalPeriod] : months;
  const sheetColumns = orderedPeriods.flatMap((period): FlowColumn[] => [
    { id: period.key, label: showAmounts || showPercent ? period.shortLabel + ', всего' : period.label, period },
    ...(showAmounts ? optionTypes.map(({ label, type }) => ({ id: period.key + ':' + type, label: period.shortLabel + ', ' + label, period, type })) : []),
    ...(showPercent ? optionTypes.map(({ label, type }) => ({ id: period.key + ':' + type + ':%', label: period.shortLabel + ', ' + label + ' %', period, type, percent: true })) : []),
  ]);

  function display(line: FlowLine, column: FlowColumn, cents: number) {
    if (!column.percent) return cellMoney.format(cents / 100);
    const ratio = flowRatio(line, column, cents, byAccount);
    return ratio == null ? '—' : percentFormat.format(ratio || 0);
  }

  // As the browser's table: the columns share the spare room.
  const stretch = Math.max(1, room / (320 + 142 * sheetColumns.length));
  const wide = { label: { width: Math.floor(320 * stretch) }, cell: { width: Math.floor(142 * stretch) } };

  const scopeLabel = accounts.length ? included.map(({ name }) => name).join(', ') : t('Все счета');

  async function exportXlsx() {
    const fresh = await cashFlowForExport(from, to, accounts.join(','));
    if (!fresh.flow) throw new Error('Отчёт недоступен.');
    const freshAccounts = fresh.accounts.filter(({ id }) => !accounts.length || accounts.includes(id));
    const table = buildCashFlowTable(fresh.flow, freshAccounts, fresh.categories, fresh.entries, from, to);
    const freshPeriods = new Map(table.periods.map((period) => [period.key, period]));
    const selected = sheetColumns.flatMap((column): FlowColumn[] => {
      const period = freshPeriods.get(column.period.key);
      return period ? [{ ...column, period }] : [];
    });
    await shareFinanceWorkbook(cashFlowWorkbook(table.lines, selected, table.byAccount), `Движение денег ${from} — ${to}.xlsx`);
  }

  function printFlow() {
    const rows = cashFlowRows(lines, sheetColumns, byAccount).map((row) => row.map((value, index) => value == null ? '—'
      : typeof value === 'number' && sheetColumns[index - 1]?.percent ? percentFormat.format(value) : value));
    output.print(registerHtml(t('Движение денег'), [['Статья', ...sheetColumns.map(({ label }) => label)], ...rows],
      { caption: scopeLabel + ' · ' + from + ' — ' + to, landscape: sheetColumns.length > 4 }), sheetColumns.length > 4);
  }

  const netLine = lines.find(({ measure }) => measure === 'net');
  const tableLines = netLine ? [...lines.filter((line) => line !== netLine), netLine] : lines;
  return (
    <FinanceScroll>
      <View style={styles.surface}>
      <WorkspaceHeaderActions>
        {flow.accountOpening || months.length > 1 ? <ColumnMenu onReset={() => { saveColumns([]); saveMonthOrder([]); }}>
          {flow.accountOpening ? columnOptions.map(({ value, label }) => (
            <ColumnCheckbox key={value} checked={columns.includes(value)}
              onChange={(checked) => saveColumns(checked ? [...columns, value] : columns.filter((key) => key !== value))}>
              {label}
            </ColumnCheckbox>
          )) : null}
          {months.length > 1 ? <View style={styles.monthOrder}>
            <Text style={financeStyles.label} translate>Порядок месяцев</Text>
            {months.map(({ key, label }, index) => <View key={key} style={styles.monthRow}>
              <Text style={styles.monthLabel} translate>{label}</Text>
              {([-1, 1] as const).map((step) => {
                const disabled = index + step < 0 || index + step >= months.length;
                return <FastPressable key={step} accessibilityRole="button" accessibilityState={{ disabled }}
                  accessibilityLabel={step === -1 ? 'Сдвинуть «' + label + '» влево' : 'Сдвинуть «' + label + '» вправо'}
                  disabled={disabled} style={[styles.monthMove, disabled && styles.monthMoveDisabled]}
                  onPress={() => saveMonthOrder(moveCashFlowMonth(months, monthOrder, index, step))}>
                  <Text style={styles.monthArrow}>{step === -1 ? '↑' : '↓'}</Text>
                </FastPressable>;
              })}
            </View>)}
          </View> : null}
        </ColumnMenu> : null}
        <ReportTools exportLabel="Экспорт в Excel" busy={output.busy} onPrint={printFlow}
          onExport={canAction('exportReports') ? () => output.exportFile(exportXlsx) : undefined} />
        {period}
      </WorkspaceHeaderActions>
      <View style={styles.filters}>
        <CashFlowAccountFilter accounts={data.accounts} selected={accounts}
          onChange={(value) => { setDetail(undefined); onAccounts(value); }} />
      </View>
      {output.error ? <Text accessibilityRole="alert" style={styles.outputError}>{output.error}</Text> : null}
      {cards ? <View accessibilityLabel="Движение денег по месяцам">
        {visibleLines(tableLines, expanded).map(({ line, id, depth }, index) => (
          <View key={id} style={line === netLine && styles.netRow}>
            <RecordCard first={index === 0} title={<FastPressable accessibilityRole="button" accessibilityState={{ expanded: expanded.includes(id) }}
              disabled={!line.children?.length} style={[styles.cardTitle, { paddingLeft: depth * spacing.md }]}
              onPress={() => setExpanded((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id])}>
              {line.children?.length ? <PwaIcon name={expanded.includes(id) ? 'chevronDown' : 'chevronRight'} size={14} color={colors.textMuted} /> : null}
              <Text style={[styles.title, depth === 0 && financeStyles.label]} translate={depth === 0}>{line.label}</Text>
            </FastPressable>}>
              {sheetColumns.map((column) => {
                const cell = flowCell(line, column, byAccount);
                const value = display(line, column, cell.cents);
                return <RecordMetric key={column.id} label={column.label}>
                  <FastPressable accessibilityRole="button" disabled={!cell.movements.length || column.percent}
                    accessibilityLabel={line.label + ', ' + column.label + ', ' + value}
                    onPress={() => setDetail({ title: line.label + ' · ' + column.label, rows: cell.movements })}>
                    <Text style={styles.cardAmount}>{value}{cell.movements.length > 0 && !column.percent ? ' ▾' : ''}</Text>
                  </FastPressable>
                </RecordMetric>;
              })}
            </RecordCard>
          </View>
        ))}
      </View> : <View onLayout={onLayout}>
        <SheetScrollView horizontal accessibilityLabel="Движение денег по месяцам">
          <View>
            <View style={styles.row}>
              <Text style={[styles.label, styles.headText, wide.label]} translate>Статья</Text>
              {sheetColumns.map(({ id, label }) => <Text key={id} style={[styles.cell, styles.headText, wide.cell]} translate>{label}</Text>)}
            </View>
            {visibleLines(tableLines, expanded).map(({ line, id, depth }) => (
              <View key={id} style={[styles.row, line === netLine && styles.netRow]}>
                <FastPressable accessibilityRole="button" accessibilityState={{ expanded: expanded.includes(id) }}
                  disabled={!line.children?.length} style={[styles.label, wide.label, { paddingLeft: 12 + depth * 17 }]}
                  onPress={() => setExpanded((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id])}>
                  {line.children?.length ? <PwaIcon name={expanded.includes(id) ? 'chevronDown' : 'chevronRight'} size={14} color={colors.textMuted} /> : null}
                  <Text numberOfLines={2} style={[styles.title, depth === 0 && financeStyles.label]} translate={depth === 0}>{line.label}</Text>
                </FastPressable>
                {sheetColumns.map((column) => {
                  const cell = flowCell(line, column, byAccount);
                  const value = display(line, column, cell.cents);
                  return <FastPressable accessibilityRole="button" key={column.id} disabled={!cell.movements.length || column.percent}
                    accessibilityLabel={line.label + ', ' + column.label + ', ' + value}
                    style={[styles.cell, wide.cell]} onPress={() => setDetail({ title: line.label + ' · ' + column.label, rows: cell.movements })}>
                    <Text style={[styles.amount, depth === 0 && styles.strong]}>{value}{cell.movements.length > 0 && !column.percent ? ' ▾' : ''}</Text>
                  </FastPressable>;
                })}
              </View>
            ))}
          </View>
        </SheetScrollView>
      </View>}
      </View>
      <BottomSheet visible={!!detail} title={detail?.title} onClose={() => setDetail(undefined)} maxHeight="92%"
        footer={<Button title="Закрыть" accessibilityLabel="Закрыть операции" variant="secondary" onPress={() => setDetail(undefined)} />}>
        <SheetScrollView contentContainerStyle={financeStyles.body}>
          <FinanceTable label={detail?.title} headers={['Дата', 'Категория', 'Комментарий', 'Сумма', 'Счёт']} amounts={[3]}
            widths={[100, 170, 200, 120, 150]}
            rows={[...(detail?.rows ?? [])].sort((a, b) => b.at.localeCompare(a.at)).map((movement) => ({ key: movement.id, cells: [
              detailDate.format(new Date(movement.at)), movement.category, movement.note,
              cellMoney.format(movement.cents / 100), byAccount.get(movement.accountId)?.name ?? '—',
            ] }))} />
        </SheetScrollView>
      </BottomSheet>
    </FinanceScroll>
  );
}

function CashFlowAccountFilter({ accounts, selected, onChange }: {
  accounts: FinanceAccount[]; selected: string[]; onChange: (value: string[]) => void;
}) {
  const optionsHeight = Math.min(216, Math.max(1, accounts.length) * 36);
  return (
    <AnchoredDropdown label="Счёт" buttonStyle={[styles.filterButton, selected.length > 0 && styles.filterActive]}
      width={280} height={optionsHeight + 150}
      trigger={(open) => <>
        <Text style={styles.filterCaption} numberOfLines={1} translate>{cashFlowAccountCaption(accounts, selected)}</Text>
        <View style={open && styles.flipped}><PwaIcon name="chevronDown" size={13} color={colors.textMuted} /></View>
      </>}>
      {(close) => <CashFlowAccountOptions accounts={accounts} selected={selected} height={optionsHeight}
        onApply={(value) => { onChange(value); close(); }} />}
    </AnchoredDropdown>
  );
}

function CashFlowAccountOptions({ accounts, selected, height, onApply }: {
  accounts: FinanceAccount[]; selected: string[]; height: number; onApply: (value: string[]) => void;
}) {
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState(selected);
  const term = search.trim().toLocaleLowerCase('ru');
  const filtered = accounts.filter(({ name }) => name.toLocaleLowerCase('ru').includes(term));
  return (
    <View style={styles.filterBody}>
      <View style={styles.filterCommands}>
        <FastPressable accessibilityRole="button" onPress={() => setDraft(accounts.map(({ id }) => id))} style={styles.filterCommand}>
          <Text style={styles.filterLink} translate>Выбрать все</Text>
        </FastPressable>
        <FastPressable accessibilityRole="button" onPress={() => setDraft([])} style={styles.filterCommand}>
          <Text style={styles.filterLink} translate>Очистить</Text>
        </FastPressable>
      </View>
      <TextInput accessibilityLabel="Поиск счёта" placeholder="Поиск…" value={search} onChangeText={setSearch}
        autoCorrect={false} style={styles.filterSearch} />
      <ScrollView style={{ maxHeight: height }} keyboardShouldPersistTaps="handled">
        {filtered.map(({ id, name }) => {
          const checked = draft.includes(id);
          return <FastPressable key={id} accessibilityRole="checkbox" accessibilityLabel={name} accessibilityState={{ checked }}
            style={[styles.filterOption, checked && styles.filterSelected]}
            onPress={() => setDraft((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])}>
            <View style={[styles.checkbox, checked && styles.checked]}>
              {checked ? <PwaIcon name="check" size={12} color={colors.white} /> : null}
            </View>
            <Text style={styles.filterOptionText} numberOfLines={1}>{name}</Text>
          </FastPressable>;
        })}
        {!filtered.length ? <Text style={styles.filterEmpty} translate>Счета не найдены</Text> : null}
      </ScrollView>
      <Button title="Применить" size="md" onPress={() => onApply(cashFlowAccountScope(draft, accounts))} />
    </View>
  );
}

const styles = StyleSheet.create({
  netRow: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background },
  filterButton: { height: 36, minWidth: 120, maxWidth: 220, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.card,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 9, gap: 6 },
  filterActive: { borderColor: colors.primary },
  filterCaption: { flexShrink: 1, fontSize: 14, color: colors.textPrimary },
  flipped: { transform: [{ rotate: '180deg' }] },
  filterBody: { gap: 6 },
  filterCommands: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 5 },
  filterCommand: { minHeight: 33, justifyContent: 'center' },
  filterLink: { fontSize: 13, color: colors.primary },
  filterSearch: { height: 34, marginHorizontal: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 6, borderWidth: 1,
    borderColor: colors.border, color: colors.textPrimary, fontSize: 13 },
  filterOption: { height: 36, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 7, borderRadius: 6 },
  filterSelected: { backgroundColor: colors.primarySoft },
  filterOptionText: { flexShrink: 1, color: colors.textPrimary, fontSize: 14 },
  filterEmpty: { padding: 8, color: colors.textMuted, fontSize: 13 },
  checkbox: { width: 16, height: 16, borderRadius: 3, borderWidth: 1, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  checked: { borderColor: colors.primary, backgroundColor: colors.primary },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomColor: colors.border, borderBottomWidth: 1, minHeight: 38 },
  label: { width: 320, paddingLeft: 12, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm },
  title: { flex: 1, fontSize: fontSize.sm, color: colors.textPrimary },
  cell: { width: 142, textAlign: 'right', padding: spacing.sm },
  amount: { textAlign: 'right', color: colors.textSecondary, fontSize: fontSize.sm },
  strong: { fontWeight: '600', color: colors.textPrimary },
  headText: { color: colors.textMuted, fontSize: 13, fontWeight: '500' },
  surface: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card, overflow: 'hidden' },
  filters: { flexDirection: 'row', padding: spacing.md },
  outputError: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, color: colors.danger, fontSize: fontSize.sm },
  cardTitle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28 },
  cardAmount: { color: colors.textPrimary, fontSize: fontSize.sm, fontVariant: ['tabular-nums'] },
  monthOrder: { borderTopWidth: 1, borderTopColor: colors.border, padding: spacing.xs, gap: spacing.xs },
  monthRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border, paddingVertical: spacing.xs },
  monthLabel: { flex: 1, color: colors.textPrimary, fontSize: fontSize.sm },
  monthArrow: { color: colors.textPrimary, fontSize: fontSize.sm },
  monthMove: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', paddingVertical: 4,
    borderRadius: 4, borderWidth: 1, borderColor: colors.border },
  monthMoveDisabled: { opacity: 0.3 },
});
