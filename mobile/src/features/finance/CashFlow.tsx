import { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { printAsync } from 'expo-print';
import { BottomSheet, SheetFlatList, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { apiError } from '@/lib/api';
import { shareCsv } from '@/screens/admin/print';
import { WarehouseMultiSelect } from '@/screens/admin/WarehouseMultiSelect';
import { ColumnCheckbox, ColumnMenu } from '@/screens/admin/ColumnPopover';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, spacing } from '@/theme';
import type { AccountType, CashFlow, FinanceData } from './api';
import { buildCashFlowTable, flowCell, moveCashFlowMonth, orderCashFlowMonths, type FlowColumn, type FlowLine, type FlowMovement } from './cash-flow-table';
import { FinanceLine, financeStyles } from './components';
import { financeDateTime, financeMoney } from './format';
import { choice } from './rules';

const optionTypes: { type: AccountType; label: string }[] = [{ type: 'noncash', label: 'карта' }, { type: 'cash', label: 'наличн.' }];
type CashFlowColumn = 'amounts' | 'percent';
const defaults: CashFlowColumn[] = [];
const defaultMonthOrder: string[] = [];
const columnOptions: { value: CashFlowColumn; label: string }[] = [
  { value: 'amounts', label: 'Карта и наличные, деньги' }, { value: 'percent', label: 'Карта и наличные, %' },
];
const summaryMeasures = [
  { id: 'opening', label: 'На начало периода' }, { id: 'income', label: 'Поступления' },
  { id: 'expense', label: 'Расходы' }, { id: 'closing', label: 'На конец периода' },
] as const;
const escapeHtml = (text: unknown) => String(text ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
const percentFormat = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 });

function visibleLines(lines: FlowLine[], expanded: string[] | null, path = '', depth = 0): { line: FlowLine; id: string; depth: number }[] {
  return lines.flatMap((line) => {
    const id = path + '/' + line.id;
    return [{ line, id, depth },
      ...(!expanded || expanded.includes(id) ? visibleLines(line.children ?? [], expanded, id, depth + 1) : [])];
  });
}

export function CashFlowRegister({ data, flow, from, to, accounts, onAccounts, allowExport }: {
  data: FinanceData;
  flow: CashFlow;
  from: string;
  to: string;
  accounts: string[];
  onAccounts: (value: string[]) => void;
  allowExport: boolean;
}) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const [detail, setDetail] = useState<{ title: string; rows: FlowMovement[] }>();
  const [columns, saveColumns] = useColumnPreference<CashFlowColumn>('finance-cash-flow', defaults);
  const [monthOrder, saveMonthOrder] = useColumnPreference('finance-cash-flow-periods', defaultMonthOrder);
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const notify = useNotifications((state) => state.push);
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
    if (!column.percent) return financeMoney(cents / 100);
    const total = flowCell(line, { ...column, type: undefined }, byAccount).cents;
    return total ? percentFormat.format(cents / total) : '—';
  }

  async function exportFlow() {
    setExporting(true);
    try {
      await shareCsv('Движение денег ' + from + ' — ' + to, [
        ['Статья', ...sheetColumns.map(({ label }) => label)],
        ...visibleLines(lines, null).map(({ line, depth }) => [
          '  '.repeat(depth) + (/^\s*[=+@\-]/.test(line.label) ? "'" : '') + line.label,
          ...sheetColumns.map((column) => {
            const { cents } = flowCell(line, column, byAccount);
            return column.percent ? display(line, column, cents) : cents / 100;
          }),
        ]),
      ]);
    } catch (error) {
      notify({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    } finally {
      setExporting(false);
    }
  }

  async function printFlow() {
    setPrinting(true);
    try {
      const scope = accounts.length ? included.map(({ name }) => name).join(', ') : 'Все счета';
      const header = ['Статья', ...sheetColumns.map(({ label }) => label)];
      const body = visibleLines(lines, null).map(({ line, depth }) => [
        '  '.repeat(depth) + line.label,
        ...sheetColumns.map((column) => display(line, column, flowCell(line, column, byAccount).cents)),
      ]);
      await printAsync({ html: '<meta charset="utf-8"><h1>Движение денег</h1><p>' + escapeHtml(scope + ' · ' + from + ' — ' + to)
        + '</p><table border="1" cellspacing="0" cellpadding="6"><thead><tr>'
        + header.map((cell) => '<th>' + escapeHtml(cell) + '</th>').join('') + '</tr></thead><tbody>'
        + body.map((row) => '<tr>' + row.map((cell) => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>').join('')
        + '</tbody></table>' });
    } catch (error) {
      notify({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    } finally {
      setPrinting(false);
    }
  }

  const totalColumn = sheetColumns.find(({ id }) => id === 'total');
  return (
    <View style={financeStyles.stack}>
      {totalColumn ? <View style={styles.summary} accessibilityLabel="Итоги за период">
        {summaryMeasures.map(({ id, label }) => {
          const line = lines.find((row) => row.id === id);
          const cents = line ? flowCell(line, totalColumn, byAccount).cents : 0;
          return <View key={id} style={styles.summaryCell}>
            <Text style={financeStyles.muted} translate>{label}</Text>
            <Text style={styles.summaryValue}>{financeMoney(cents / 100)}</Text>
          </View>;
        })}
      </View> : null}
      <View style={financeStyles.toolbar}>
        <WarehouseMultiSelect label="Счёт" value={accounts} onChange={onAccounts} options={data.accounts.map(choice)} />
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
                  <Text style={styles.monthLabel}>{step === -1 ? '↑' : '↓'}</Text>
                </FastPressable>;
              })}
            </View>)}
          </View> : null}
        </ColumnMenu> : null}
        {allowExport ? <Button icon="export" title="Экспорт CSV" size="md" variant="secondary" loading={exporting} onPress={() => void exportFlow()} /> : null}
        <Button icon="adminPrinter" title="Печать" size="md" variant="secondary" loading={printing} onPress={() => void printFlow()} />
      </View>
      <View style={financeStyles.card}>
        <SheetScrollView horizontal>
          <View>
            <View style={styles.row}>
              <Text style={[styles.label, financeStyles.muted]} translate>Статья</Text>
              {sheetColumns.map(({ id, label }) => <Text key={id} style={[styles.cell, financeStyles.muted]} translate>{label}</Text>)}
            </View>
            {visibleLines(lines, expanded).map(({ line, id, depth }) => (
              <View key={id} style={styles.row}>
                <FastPressable accessibilityRole="button" accessibilityState={{ expanded: expanded.includes(id) }}
                  disabled={!line.children?.length} style={[styles.label, { paddingLeft: spacing.xs + depth * spacing.md }]}
                  onPress={() => setExpanded((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id])}>
                  {line.children?.length ? <PwaIcon name={expanded.includes(id) ? 'chevronDown' : 'chevronRight'} size={14} color={colors.textMuted} /> : null}
                  <Text numberOfLines={2} style={[styles.title, depth === 0 && financeStyles.label]} translate={depth === 0}>{line.label}</Text>
                </FastPressable>
                {sheetColumns.map((column) => {
                  const cell = flowCell(line, column, byAccount);
                  const value = display(line, column, cell.cents);
                  return <FastPressable accessibilityRole="button" key={column.id} disabled={!cell.movements.length}
                    style={styles.cell} onPress={() => setDetail({ title: line.label + ' · ' + column.label, rows: cell.movements })}>
                    <Text style={[styles.amount, cell.movements.length > 0 && styles.drilldown]}>{value}</Text>
                  </FastPressable>;
                })}
              </View>
            ))}
          </View>
        </SheetScrollView>
      </View>
      <BottomSheet visible={!!detail} title={detail?.title} onClose={() => setDetail(undefined)} maxHeight="92%">
        <SheetFlatList data={detail?.rows ?? []} keyExtractor={({ id }) => id}
          contentContainerStyle={financeStyles.body}
          renderItem={({ item }) => <View style={financeStyles.card}>
            <FinanceLine label={item.category} value={financeMoney(item.cents / 100)} />
            <Text style={financeStyles.muted}>{financeDateTime(item.at)} · {byAccount.get(item.accountId)?.name ?? '—'}</Text>
            {item.note !== '—' ? <Text style={financeStyles.muted}>{item.note}</Text> : null}
          </View>} />
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomColor: colors.border, borderBottomWidth: 1, minHeight: 44 },
  label: { width: 202, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm },
  title: { flex: 1, fontSize: fontSize.sm, color: colors.textPrimary },
  cell: { width: 116, textAlign: 'right', padding: spacing.sm },
  amount: { textAlign: 'right', color: colors.textSecondary, fontSize: fontSize.sm },
  drilldown: { color: colors.primary },
  monthOrder: { borderTopWidth: 1, borderTopColor: colors.border, padding: spacing.xs, gap: spacing.xs },
  monthRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border, paddingVertical: spacing.xs },
  monthLabel: { flex: 1, color: colors.textPrimary, fontSize: fontSize.sm },
  monthMove: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', paddingVertical: 4,
    borderRadius: 4, borderWidth: 1, borderColor: colors.border },
  monthMoveDisabled: { opacity: 0.3 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderColor: colors.border, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.card },
  summaryCell: { width: '50%', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: 4, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
  summaryValue: { fontSize: fontSize.lg, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
});
