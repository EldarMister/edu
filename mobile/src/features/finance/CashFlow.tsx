import { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { printAsync } from 'expo-print';
import { AnchoredDropdown } from '@/components/AnchoredDropdown';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { apiError } from '@/lib/api';
import { shareCsv } from '@/screens/admin/print';
import { ColumnCheckbox, ColumnMenu } from '@/screens/admin/ColumnPopover';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, spacing } from '@/theme';
import { RecordCard, RecordMetric, useRecordCards } from '@/screens/admin/RecordCards';
import type { AccountType, CashFlow, FinanceAccount, FinanceData } from './api';
import { buildCashFlowTable, flowCell, moveCashFlowMonth, orderCashFlowMonths, type FlowColumn, type FlowLine, type FlowMovement } from './cash-flow-table';
import { FinanceTable, financeStyles } from './components';
import { cashFlowAccountCaption, cashFlowAccountScope } from './rules';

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
  // Phones: every line is a block with its months under it.
  const cards = useRecordCards();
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
    if (!column.percent) return cellMoney.format(cents / 100);
    const total = flowCell(line, { ...column, type: undefined }, byAccount).cents;
    return total ? percentFormat.format(cents ? cents / total : 0) : '—';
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
  const netLine = lines.find(({ measure }) => measure === 'net');
  const tableLines = netLine ? [...lines.filter((line) => line !== netLine), netLine] : lines;
  return (
    <View style={financeStyles.stack}>
      {totalColumn ? <View style={styles.summary} accessibilityLabel="Итоги за период">
        {summaryMeasures.map(({ id, label }) => {
          const line = lines.find((row) => row.id === id);
          const cents = line ? flowCell(line, totalColumn, byAccount).cents : 0;
          return <View key={id} style={styles.summaryCell}>
            <Text style={financeStyles.muted} translate>{label}</Text>
            <Text style={styles.summaryValue}>{cellMoney.format(cents / 100) + ' с'}</Text>
          </View>;
        })}
      </View> : null}
      <View style={financeStyles.toolbar}>
        <CashFlowAccountFilter accounts={data.accounts} selected={accounts}
          onChange={(value) => { setDetail(undefined); onAccounts(value); }} />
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
      {cards ? <View style={[financeStyles.card, styles.cards]} accessibilityLabel="Движение денег по месяцам">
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
                    <Text style={[styles.cardAmount, cell.movements.length > 0 && !column.percent && styles.drilldown]}>{value}</Text>
                  </FastPressable>
                </RecordMetric>;
              })}
            </RecordCard>
          </View>
        ))}
      </View> : <View style={financeStyles.card}>
        <SheetScrollView horizontal accessibilityLabel="Движение денег по месяцам">
          <View>
            <View style={styles.row}>
              <Text style={[styles.label, financeStyles.muted]} translate>Статья</Text>
              {sheetColumns.map(({ id, label }) => <Text key={id} style={[styles.cell, financeStyles.muted]} translate>{label}</Text>)}
            </View>
            {visibleLines(tableLines, expanded).map(({ line, id, depth }) => (
              <View key={id} style={[styles.row, line === netLine && styles.netRow]}>
                <FastPressable accessibilityRole="button" accessibilityState={{ expanded: expanded.includes(id) }}
                  disabled={!line.children?.length} style={[styles.label, { paddingLeft: spacing.xs + depth * spacing.md }]}
                  onPress={() => setExpanded((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id])}>
                  {line.children?.length ? <PwaIcon name={expanded.includes(id) ? 'chevronDown' : 'chevronRight'} size={14} color={colors.textMuted} /> : null}
                  <Text numberOfLines={2} style={[styles.title, depth === 0 && financeStyles.label]} translate={depth === 0}>{line.label}</Text>
                </FastPressable>
                {sheetColumns.map((column) => {
                  const cell = flowCell(line, column, byAccount);
                  const value = display(line, column, cell.cents);
                  return <FastPressable accessibilityRole="button" key={column.id} disabled={!cell.movements.length || column.percent}
                    accessibilityLabel={line.label + ', ' + column.label + ', ' + value}
                    style={styles.cell} onPress={() => setDetail({ title: line.label + ' · ' + column.label, rows: cell.movements })}>
                    <Text style={[styles.amount, cell.movements.length > 0 && !column.percent && styles.drilldown]}>{value}</Text>
                  </FastPressable>;
                })}
              </View>
            ))}
          </View>
        </SheetScrollView>
      </View>}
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
    </View>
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
  row: { flexDirection: 'row', alignItems: 'center', borderBottomColor: colors.border, borderBottomWidth: 1, minHeight: 44 },
  label: { width: 202, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm },
  title: { flex: 1, fontSize: fontSize.sm, color: colors.textPrimary },
  cell: { width: 116, textAlign: 'right', padding: spacing.sm },
  amount: { textAlign: 'right', color: colors.textSecondary, fontSize: fontSize.sm },
  drilldown: { color: colors.primary },
  cards: { padding: 0, overflow: 'hidden' },
  cardTitle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28 },
  cardAmount: { color: colors.textSecondary, fontSize: fontSize.sm, fontVariant: ['tabular-nums'] },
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
