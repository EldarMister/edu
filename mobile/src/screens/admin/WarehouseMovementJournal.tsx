import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { Select, type SelectOption } from '@/components/Select';
import { Button, Card, Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useStaff } from '@/services/api/admin';
import { getMovementCsv, qty, useReturnSaleMovement, useWarehouseReport, type StockMovementType, type WarehouseLocation, type WarehouseReportFilter, type WarehouseReportMovementRow } from '@/services/api/warehouse';
import { colors, spacing } from '@/theme';
import { RecordCard, RecordMetric, useRecordCards } from './RecordCards';
import { isAllowedDate } from '@/utils/calendarDate';
import { balanceMoney } from '@/utils/warehouseBalance';
import { saleReturnInput } from '@/utils/warehouseDocumentForm';
import { warehouseLocalTime, warehouseReportRange, warehouseTimeDisplay, type WarehousePeriod } from '@/utils/warehouseTiming';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { MovementSourceLink, MovementSourcePage } from './WarehouseMovementSource';
import { WarehouseConfirmDialog, WarehouseToolButton } from './WarehouseUiKit';
import { ReportPeriodFilter } from './ReportPeriodFilter';
import { shareCsvText } from './print';
import { journalColumns as columns, journalCost as cost, journalMovementValues, printWarehouseMovement } from './warehouseMovementPrint';

const movementTypes: SelectOption<StockMovementType | ''>[] = [
  { value: '', label: 'Все типы движения' },
  { value: 'purchase', label: 'Приход' },
  { value: 'sale', label: 'Продажа' },
  { value: 'return', label: 'Возврат' },
  { value: 'writeoff', label: 'Списание' },
  { value: 'inventory', label: 'Инвентаризация' },
  { value: 'correction', label: 'Корректировка' },
  { value: 'transfer', label: 'Перемещение' },
  { value: 'supplier_return', label: 'Возврат поставщику' },
  { value: 'production', label: 'Производство' },
  { value: 'processing', label: 'Переработка' },
  { value: 'cancel', label: 'Отмена' },
];
const pageSize = 100;

type Scope = Pick<WarehouseReportFilter<'movements'>, 'warehouseId' | 'warehouseIds'>;
type Props = Scope & {
  /** «История позиции» in the menu catalogue, «Движение товара» elsewhere. */
  title?: string;
  ingredientId: string;
  ingredientName: string;
  locations: WarehouseLocation[];
  initialPeriod?: WarehousePeriod;
  initialCustom?: { from: string; to: string };
  onClose: () => void;
};

function EmployeeFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const staff = useStaff('', '');
  return <Select title="Сотрудник отчёта" value={value} onChange={onChange} style={{ ...styles.filter, width: 144 }}
    options={[{ value: '', label: 'Все сотрудники' }, ...(staff.data ?? []).map(({ id, name }) => ({ value: id, label: name, translate: false }))]} />;
}

/** PWA SaleReturnDialog: an order's automatic write-off that was not really used goes back to the warehouse. */
function SaleReturnDialog({ row, onClose }: { row: WarehouseReportMovementRow; onClose: () => void }) {
  const save = useReturnSaleMovement();
  const [amount, setAmount] = useState(String(Math.abs(row.quantity)));
  const [reason, setReason] = useState('');
  const input = saleReturnInput(amount, reason);
  return <WarehouseConfirmDialog title="Вернуть на склад?" confirmLabel="Вернуть" pendingLabel="Вернуть" danger={false} pending={save.isPending}
    confirmDisabled={!input} error={save.error} onClose={onClose}
    onConfirm={() => { if (input) save.mutate({ id: row.id, ...input }, { onSuccess: onClose }); }}>
    <Text style={styles.dialogText}>
      {row.ingredientName} · {row.documentLabel ?? 'Заказ'}. Списано {qty(Math.abs(row.quantity), row.unit)}. Верните то, что на деле не потратили, — остаток на складе увеличится.
    </Text>
    <Field label={`Количество, ${row.unit}`} keyboardType="decimal-pad" value={amount} editable={!save.isPending} onChangeText={setAmount} />
    <Field label="Причина" placeholder="Например: контейнер не понадобился" maxLength={500} value={reason} editable={!save.isPending} onChangeText={setReason} />
  </WarehouseConfirmDialog>;
}

/** PWA MenuStockCatalogue history: the 30 days before today in Bishkek. */
export function lastThirtyDays(now = new Date()) {
  const to = warehouseLocalTime(now).date;
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10);
  return { from, to };
}

export function WarehouseMovementJournal({
  title = 'Движение товара', ingredientId, ingredientName, locations, warehouseId, warehouseIds, initialPeriod = 'week',
  initialCustom = { from: '', to: '' }, onClose,
}: Props) {
  const { width } = useWindowDimensions();
  const { canSection, canAction } = usePermissions();
  const canExport = canAction('exportReports');
  const [period, setPeriod] = useState(initialPeriod);
  const [custom, setCustom] = useState(initialCustom);
  const [type, setType] = useState<StockMovementType | ''>('');
  const [employee, setEmployee] = useState('');
  const [page, setPage] = useState(1);
  const [source, setSource] = useState<WarehouseReportMovementRow | null>(null);
  const [returning, setReturning] = useState<WarehouseReportMovementRow | null>(null);
  const canReturn = canAction('warehouseApprove');
  const [outputAction, setOutputAction] = useState<'csv' | 'print' | null>(null);
  const [outputError, setOutputError] = useState('');
  const output = useRef<AbortController | null>(null);
  useEffect(() => () => output.current?.abort(), []);
  const now = new Date();
  const today = warehouseLocalTime(now).date;
  const range = warehouseReportRange(period, now, custom);
  const rangeReady = period !== 'custom' || (isAllowedDate(custom.from, undefined, custom.to) && isAllowedDate(custom.to, custom.from, today));
  const params: WarehouseReportFilter<'movements'> = {
    view: 'movements', warehouseId, warehouseIds, ingredientId, ...range, type: type || undefined,
    employeeId: employee || undefined, page, pageSize,
  };
  const report = useWarehouseReport(params, rangeReady);
  const selectedWarehouses = locations.filter(({ id }) => warehouseIds?.length ? warehouseIds.includes(id) : id === warehouseId);
  const warehouseLabel = selectedWarehouses.length
    ? 'Склады: ' + selectedWarehouses.map(({ name }) => name).join(', ')
    : 'Все склады';
  // Phones: blocks instead of the table scrolled sideways.
  const cards = useRecordCards();
  const cellWidth = (index: number) => width < 1024 ? Math.round(columns[index].width * 0.87) : columns[index].width;

  async function runOutput(action: 'csv' | 'print') {
    if (output.current || !rangeReady || !report.isSuccess || (action === 'csv' && !canExport)) return;
    const controller = new AbortController();
    output.current = controller;
    setOutputAction(action);
    setOutputError('');
    try {
      if (action === 'csv') {
        const csv = await getMovementCsv(params, controller.signal);
        await shareCsvText(`Склад-movements-${range.from ?? 'всё-время'}`, csv, controller.signal);
      } else {
        await printWarehouseMovement(report.data, { ingredientName, warehouseLabel }, controller.signal);
      }
    } catch (error) {
      if (!controller.signal.aborted) setOutputError(apiError(error));
    } finally {
      output.current = null;
      if (!controller.signal.aborted) setOutputAction(null);
    }
  }

  function close() {
    output.current?.abort();
    onClose();
  }

  const returnLink = (row: WarehouseReportMovementRow) => canReturn && row.type === 'sale' && row.sourceType === 'order' && row.quantity < 0
    ? <FastPressable accessibilityRole="button" style={styles.returnLink} onPress={() => setReturning(row)}>
      <Text style={styles.link} translate>Вернуть на склад</Text>
    </FastPressable> : null;
  const outputDisabled = !rangeReady || !report.isSuccess || outputAction !== null;

  return <WarehouseWorkspace title={title} onClose={close} headerActions={<>
    {canExport ? <WarehouseToolButton icon="export" label="Экспорт CSV" loading={outputAction === 'csv'} disabled={outputDisabled} onPress={() => void runOutput('csv')} /> : null}
    <WarehouseToolButton icon="adminPrinter" label="Печать" loading={outputAction === 'print'} disabled={outputDisabled} onPress={() => void runOutput('print')} />
  </>}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.context}>
        <Text style={styles.name}>{ingredientName}</Text>
        <View style={styles.spread}>
          <Text style={styles.muted}>{warehouseLabel}</Text>
          <ReportPeriodFilter preset={period} today={today} range={{ dateFrom: range.from, dateTo: range.to }}
            onPreset={(value) => { setPeriod(value); setCustom({ from: '', to: '' }); setPage(1); }}
            onRange={(from, to) => { setPeriod('custom'); setCustom({ from, to }); setPage(1); }} />
        </View>
      </View>
      <Card style={styles.card}>
        <View style={styles.toolbar}>
        <View style={styles.filters}>
          {canSection('staff') && <EmployeeFilter value={employee} onChange={(value) => { setEmployee(value); setPage(1); }} />}
          <Select title="Тип движения" value={type} options={movementTypes} style={{ ...styles.filter, width: 178 }}
            onChange={(value) => { setType(value); setPage(1); }} />
        </View>
        {outputError ? <Text style={styles.error} accessibilityRole="alert">{outputError}</Text> : null}
        </View>
        {!rangeReady ? <Text style={[styles.muted, styles.empty]} translate>Укажите начало и конец периода.</Text>
          : report.isPending ? <View style={styles.empty}><ActivityIndicator color={colors.primary} /></View>
          : report.isError ? <View style={styles.toolbar}>
            <Text style={styles.error} accessibilityRole="alert">{apiError(report.error)}</Text>
            <Button title="Повторить" variant="secondary" size="md" onPress={() => void report.refetch()} />
          </View> : <>
            <View style={[styles.spread, styles.totals]}>
              <Text style={styles.muted}>{report.data.totalRows} строк</Text>
              <Text style={styles.total}>Итого: {cost(report.data.totalCost)}</Text>
              {!!report.data.totalValuationAdjustment && <Text style={[styles.muted, styles.adjustment]}>
                Корректировка оценки: {balanceMoney(report.data.totalValuationAdjustment)}
              </Text>}
            </View>
            {report.data.rows.length && cards ? <View>
              {report.data.rows.map((row) => {
                const cells = journalMovementValues(row);
                return <RecordCard key={row.id} title={cells[0]}>
                  {row.createdAt ? <RecordMetric label="Время" value={warehouseTimeDisplay(row.createdAt)} /> : null}
                  {cells.slice(1).map((value, index) => <RecordMetric key={columns[index + 1].label} label={columns[index + 1].label} value={value} />)}
                  <RecordMetric label={columns[6].label} wide>
                    <MovementSourceLink movement={row} fallback="Текущий остаток" linkFallback="Открыть источник" onOpen={() => setSource(row)} />
                    {row.employeeName ? <Text style={styles.muted}>{row.employeeName}</Text> : null}
                    {returnLink(row)}
                  </RecordMetric>
                </RecordCard>;
              })}
            </View> : report.data.rows.length ? <ScrollView horizontal keyboardShouldPersistTaps="handled">
              <View>
                <View style={[styles.row, styles.header]}>
                  {columns.map(({ label }, index) => <Text key={label} style={[styles.heading, styles.cell, { width: cellWidth(index) }]} translate>{label}</Text>)}
                </View>
                {report.data.rows.map((row) => {
                  const cells = journalMovementValues(row);
                  return <View key={row.id} style={styles.row}>
                    {cells.map((value, index) => <View key={columns[index].label} style={[styles.cell, { width: cellWidth(index) }]}>
                      <Text style={[styles.value, index >= 2 && styles.numeric]}>{value}</Text>
                      {index === 0 && row.createdAt && <Text style={styles.muted}>{warehouseTimeDisplay(row.createdAt)}</Text>}
                    </View>)}
                    <View style={[styles.cell, { width: cellWidth(6) }]}>
                      <MovementSourceLink movement={row} fallback="Текущий остаток" linkFallback="Открыть источник" onOpen={() => setSource(row)} />
                      {row.employeeName && <Text style={styles.muted}>{row.employeeName}</Text>}
                      {returnLink(row)}
                    </View>
                  </View>;
                })}
              </View>
            </ScrollView> : <Text style={[styles.muted, styles.empty]} translate>По выбранным условиям движений нет.</Text>}
            <View style={[styles.pager, styles.totals]}>
              <Button title="Назад" size="md" variant="secondary" disabled={page === 1} onPress={() => setPage(page - 1)} />
              <Text style={styles.muted}>{page} / {Math.max(1, Math.ceil(report.data.totalRows / pageSize))}</Text>
              <Button title="Далее" size="md" variant="secondary" disabled={page * pageSize >= report.data.totalRows}
                onPress={() => setPage(page + 1)} />
            </View>
          </>}
      </Card>
    </ScrollView>
    {source && <MovementSourcePage movement={source} locations={locations} onClose={() => setSource(null)} />}
    {returning ? <SaleReturnDialog row={returning} onClose={() => setReturning(null)} /> : null}
  </WarehouseWorkspace>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.md, gap: spacing.sm },
  context: { gap: 2, paddingHorizontal: spacing.xs },
  card: { padding: 0, overflow: 'hidden', elevation: 0, shadowOpacity: 0 },
  toolbar: { padding: spacing.md, gap: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  filter: { height: 36, maxWidth: '100%', borderRadius: 6, paddingHorizontal: spacing.sm, gap: 6 },
  pager: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  returnLink: { minHeight: 28, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { color: colors.primary, fontSize: 12 },
  dialogText: { color: colors.textSecondary, fontSize: 14 },
  spread: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: spacing.xs },
  totals: { padding: spacing.md },
  total: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  adjustment: { width: '100%', textAlign: 'right' },
  row: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  header: { backgroundColor: colors.background },
  cell: { paddingVertical: spacing.sm, paddingHorizontal: 10 },
  heading: { color: colors.textMuted, fontSize: 12, fontWeight: '500' },
  name: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  value: { color: colors.textPrimary, fontSize: 13 },
  numeric: { fontVariant: ['tabular-nums'] },
  muted: { color: colors.textMuted, fontSize: 12 },
  error: { color: colors.danger, fontSize: 13 },
  empty: { padding: spacing.xl, alignItems: 'center', textAlign: 'center' },
});
