import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import React, { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { Text } from '@/components/typography';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button, SegmentTabs } from '@/components/ui';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { useWaiterOrdersReport, type StaffMember, type WaiterOrdersReportItem } from '@/services/api/admin';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { useNotifications } from '@/store/notifications';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, spacing } from '@/theme';
import { RecordCard, RecordMetric, RecordSort, useRecordCards } from './RecordCards';
import { displayOrderNumber, money } from '@/utils/format';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { WarehouseDirectorySearch } from './WarehouseDirectoryTable';
import { ReorderableColumnMenu } from './ColumnPopover';
import { ReportPeriodFilter, reportPeriodRange, type ReportPeriodPreset } from './ReportPeriodFilter';
import { ToolButton, WorkspaceHeaderActions } from './WorkspaceHeader';
import { printTableReport } from './MenuWorkspaceUi';
import { shareCsvText } from './print';
import {
  reportCsv, resolveWaiterReportColumns, WAITER_REPORT_COLUMNS, WAITER_REPORT_LABELS, waiterReportCategories,
  waiterReportOutput, waiterReportValue, type CategoryTotal, type WaiterReportColumn,
} from './waiter-orders-report';

const WIDTHS: Record<WaiterReportColumn, number> = {
  dishName: 205, orderNumber: 100, waiterName: 160, orderedAt: 158, paidAt: 158, tableNumber: 70,
  categoryName: 145, quantity: 80, unitPrice: 90, amount: 98,
};
const defaults = [...WAITER_REPORT_COLUMNS];
const tabs = [{ key: 'orders', label: 'Позиции заказов' }, { key: 'dishes', label: 'По блюдам' }] as const;
type ReportTab = typeof tabs[number]['key'];
const sorter = new Intl.Collator('ru-RU', { numeric: true });
const emptyRows: WaiterOrdersReportItem[] = [];
const numeric = (key: WaiterReportColumn) => key === 'quantity' || key === 'unitPrice' || key === 'amount';

const durationLabel = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return minutes > 0 ? `${minutes} мин ${rest} сек` : `${rest} сек`;
};

export function WaiterOrdersReport({ staff, staffLoading = false }: { staff: Pick<StaffMember, 'id' | 'name' | 'role'>[]; staffLoading?: boolean }) {
  const t = useT();
  const today = warehouseLocalTime().date;
  const [period, setPeriod] = useState<ReportPeriodPreset>('today');
  const [custom, setCustom] = useState({ from: today, to: today });
  const { dateFrom: from = today, dateTo: to = today } = reportPeriodRange(period, today, custom.from, custom.to);
  const [tab, setTab] = useState<ReportTab>('orders');
  const [search, setSearch] = useState('');
  const [saved, saveColumns] = useColumnPreference<string>('waiter-orders-report', defaults);
  const [sort, setSort] = useState<{ key: WaiterReportColumn; desc: boolean }>({ key: 'orderedAt', desc: true });
  const columnKeys = [...new Set<WaiterReportColumn>(['dishName', ...resolveWaiterReportColumns(saved)])];
  const [waiterId, setWaiterId] = useState('');
  const [outputting, setOutputting] = useState<'csv' | 'print' | null>(null);
  const { canAction } = usePermissions();
  const push = useNotifications((s) => s.push);
  // PWA: «Все сотрудники» plus every employee except the owner.
  const options = useMemo(() => [
    { value: 'all', label: 'Все сотрудники' },
    ...staff.filter((member) => member.role !== 'OWNER').map((member) => ({ value: member.id, label: member.name, translate: false })),
  ], [staff]);
  const selectedId = staffLoading ? '' : options.some((option) => option.value === waiterId) ? waiterId : 'all';
  const q = useWaiterOrdersReport(selectedId, from, to);
  const data = q.data;
  const rows = data?.items ?? emptyRows;
  const query = search.trim().toLocaleLowerCase('ru-RU');
  const activeSort = columnKeys.includes(sort.key) ? sort : { key: columnKeys[0], desc: false };
  const visibleRows = rows.filter((row) => !query || [
    row.dishName, row.categoryName, row.waiterName ?? '', displayOrderNumber(row.orderNumber), String(row.tableNumber),
  ].some((value) => value.toLocaleLowerCase('ru-RU').includes(query))).sort((left, right) => {
    const a = left[activeSort.key];
    const b = right[activeSort.key];
    const difference = typeof a === 'number' && typeof b === 'number' ? a - b : sorter.compare(String(a ?? ''), String(b ?? ''));
    return activeSort.desc ? -difference : difference;
  });
  // Phones: blocks instead of the table scrolled sideways.
  const cards = useRecordCards();
  const quantity = visibleRows.reduce((sum, row) => sum + row.quantity, 0);
  const amount = visibleRows.reduce((sum, row) => sum + row.amount, 0);
  const categories = useMemo(() => waiterReportCategories(rows), [rows]);
  const hasOutput = tab === 'orders' ? visibleRows.length > 0 : categories.length > 0;

  async function output(format: 'csv' | 'print') {
    if (!data || !hasOutput || outputting) return;
    setOutputting(format);
    try {
      const report = waiterReportOutput({ view: tab, columns: columnKeys, rows: visibleRows, categories, summary: data.summary, format });
      const headings = report.headings.map((heading) => t(heading));
      const body = report.rows.map((row) => row.map((cell) => cell === 'Итого' ? t(cell) : cell));
      if (format === 'csv') await shareCsvText(`${t('Отчёт официанта')} ${from} — ${to}`, reportCsv(headings, body));
      else await printTableReport(t('Отчёт официанта'), `${data.waiter.name === 'Все сотрудники' ? t(data.waiter.name) : data.waiter.name} · ${from} — ${to}`, headings, body);
    } catch (error) { push({ message: apiError(error), type: 'error', at: new Date().toISOString() }); }
    finally { setOutputting(null); }
  }

  // PWA 7ffd441: the tab already names the report, so the heading is only announced.
  return <View style={styles.panel} accessibilityLabel="Отчёт официанта">
    <View style={[styles.toolbar, { justifyContent: 'flex-end' }]}>
      <AnchoredSelectScope>
        <Select title="Фильтр по сотруднику" placeholder={staffLoading ? 'Загрузка…' : 'Выберите сотрудника'} searchable disabled={staffLoading}
          value={selectedId} options={options} onChange={setWaiterId} style={{ width: 224, height: 36 }} />
      </AnchoredSelectScope>
      <ReportPeriodFilter label="Период отчёта" includeAll={false} preset={period} today={today}
        range={{ dateFrom: from, dateTo: to }} onPreset={setPeriod}
        onRange={(dateFrom, dateTo) => { setCustom({ from: dateFrom, to: dateTo }); setPeriod('custom'); }} />
    </View>
    {data && <View style={styles.summary}>
      {[
        ['Сумма по позициям', money(data.summary.amount)], ['Оплачено заказов', data.summary.ordersCount],
        ['Блюд', data.summary.dishesCount],
        ['Среднее время до оплаты', data.summary.ordersCount && data.summary.averagePaymentSeconds != null ? durationLabel(data.summary.averagePaymentSeconds) : '—'],
      ].map(([label, value]) => <View key={label} style={styles.summaryItem}>
        <Text style={styles.muted} translate>{label}</Text><Text style={styles.summaryValue}>{value}</Text>
      </View>)}
    </View>}
    <WorkspaceHeaderActions>
      {tab === 'orders' ? <ReorderableColumnMenu columns={columnKeys} available={defaults} defaults={defaults}
        label={(key) => WAITER_REPORT_LABELS[key]} onChange={saveColumns} /> : null}
      {canAction('exportReports') ? <ToolButton icon={outputting === 'csv' ? <ActivityIndicator color={colors.primary} />
        : <PwaIcon name="export" size={20} color={colors.primary} />} label="Экспорт CSV" disabled={!hasOutput || !!outputting}
        onPress={() => void output('csv')} /> : null}
      <ToolButton icon={outputting === 'print' ? <ActivityIndicator color={colors.primary} />
        : <PwaIcon name="adminPrinter" size={20} color={colors.primary} />} label="Печать" disabled={!hasOutput || !!outputting}
        onPress={() => void output('print')} />
    </WorkspaceHeaderActions>
    <View style={styles.tableFrame} accessibilityState={{ busy: q.isLoading || staffLoading }}>
      <View style={styles.filters}>
        <View accessibilityRole="radiogroup" accessibilityLabel="Раздел отчёта">
          <SegmentTabs<ReportTab> items={[...tabs]} value={tab} onChange={setTab} />
        </View>
        {tab === 'orders' && <View style={styles.toolbar}>
          <WarehouseDirectorySearch label="Поиск по заказам" placeholder="Блюдо или № заказа" value={search} onChange={setSearch} />
        </View>}
      </View>
      {q.isLoading || staffLoading ? <View style={styles.empty}><ActivityIndicator color={colors.primary} /></View>
        : q.isError && !data ? <View style={styles.empty}>
          <Text accessibilityRole="alert" style={{ color: colors.danger }} translate>Не удалось загрузить отчёт</Text>
          <Button title="Повторить" variant="secondary" size="md" onPress={() => void q.refetch()} />
        </View>
        : tab === 'dishes' ? <View style={styles.categories}>
          {!categories.length ? <Text style={styles.emptyText} translate>За выбранный период оплаченных заказов нет</Text> : null}
          {categories.map((category, index) => <CategoryRow key={category.name} category={category} defaultOpen={index === 0} />)}
        </View>
        : !visibleRows.length ? <Text style={styles.emptyText} translate>
          {rows.length ? 'По вашему запросу ничего не найдено' : 'За выбранный период оплаченных заказов нет'}
        </Text>
        : cards ? <View accessibilityLabel="Позиции оплаченных заказов">
          <RecordSort columns={columnKeys.map((key) => ({ key, label: WAITER_REPORT_LABELS[key] }))} active={activeSort.key}
            descending={activeSort.desc} onSort={(key) => setSort({ key, desc: activeSort.key === key && !activeSort.desc })} />
          {visibleRows.map((row) => <RecordCard key={row.id} title={String(waiterReportValue(row, columnKeys[0]))}>
            {columnKeys.slice(1).map((key) => <RecordMetric key={key} label={WAITER_REPORT_LABELS[key]} value={waiterReportValue(row, key)} />)}
          </RecordCard>)}
          <RecordCard title={t('Итого')}>
            {columnKeys.includes('quantity') ? <RecordMetric label={WAITER_REPORT_LABELS.quantity} value={quantity} /> : null}
            {columnKeys.includes('amount') ? <RecordMetric label={WAITER_REPORT_LABELS.amount} value={money(amount)} /> : null}
          </RecordCard>
        </View>
        : <ScrollView horizontal showsHorizontalScrollIndicator accessibilityLabel="Позиции оплаченных заказов"><View>
          <View style={[styles.tableRow, styles.tableHeader]}>{columnKeys.map((key) => (
            <FastPressable key={key} style={{ width: WIDTHS[key] }} accessibilityRole="button"
              accessibilityState={{ selected: activeSort.key === key }}
              onPress={() => setSort({ key, desc: activeSort.key === key && !activeSort.desc })}>
              <Text style={[styles.cell, styles.heading, numeric(key) && styles.right]}>
                {t(WAITER_REPORT_LABELS[key])}{activeSort.key === key ? activeSort.desc ? ' ↓' : ' ↑' : ''}
              </Text>
            </FastPressable>
          ))}</View>
          {visibleRows.map((row) => <View key={row.id} style={styles.tableRow}>
            {columnKeys.map((key) => <Text key={key} style={[styles.cell, { width: WIDTHS[key] }, numeric(key) && styles.right,
              key === 'dishName' && styles.strong]}>{waiterReportValue(row, key)}</Text>)}
          </View>)}
          <View style={[styles.tableRow, styles.tableFooter]}>
            {columnKeys.map((key) => <Text key={key} style={[styles.cell, styles.label, { width: WIDTHS[key] }, numeric(key) && styles.right]} translate>
              {key === 'dishName' ? 'Итого' : key === 'quantity' ? quantity : key === 'amount' ? money(amount) : ''}
            </Text>)}
          </View>
        </View></ScrollView>}
    </View>
  </View>;
}

function CategoryRow({ category, defaultOpen }: { category: CategoryTotal; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return <View>
    <FastPressable style={styles.categoryRow} accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(value => !value)}>
      <PwaIcon name={open ? 'chevronDown' : 'chevronRight'} color={colors.textLight} size={18} />
      <Text style={[styles.label, { flex: 1 }]}>{category.name}</Text>
      <Text style={styles.secondary} translate>{category.quantity} шт. <Text style={styles.muted}>({money(category.amount)})</Text></Text>
    </FastPressable>
    {open ? category.dishes.map(dish => <View key={dish.name} style={[styles.between, styles.dish]}>
      <Text style={[styles.secondary, { flex: 1 }]} numberOfLines={1}>{dish.name}</Text>
      <Text style={styles.secondary} translate>{dish.quantity} шт. <Text style={styles.muted}>({money(dish.amount)})</Text></Text>
    </View>) : null}
  </View>;
}

const styles = StyleSheet.create({
  panel: { borderRadius: 16, backgroundColor: colors.white, padding: 16, gap: 12 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  categories: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  filters: { paddingHorizontal: 12, paddingVertical: 8, gap: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  label: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  muted: { color: colors.textMuted, fontSize: 14 },
  secondary: { color: colors.textSecondary, fontSize: 14 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderRadius: 12, borderColor: colors.border, overflow: 'hidden', backgroundColor: colors.card },
  summaryItem: { flexGrow: 1, flexBasis: '50%', minWidth: 140, gap: 4, paddingHorizontal: 16, paddingVertical: 12, borderColor: colors.border, borderLeftWidth: StyleSheet.hairlineWidth, borderTopWidth: StyleSheet.hairlineWidth },
  summaryValue: { color: colors.textPrimary, fontSize: 18, fontWeight: '600' },
  tableFrame: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.card },
  tableRow: { flexDirection: 'row', alignItems: 'stretch', borderBottomWidth: 1, borderColor: colors.border },
  tableHeader: {},
  tableFooter: { backgroundColor: colors.background, borderBottomWidth: 0 },
  cell: { textAlign: 'left', paddingHorizontal: 16, paddingVertical: 12, fontSize: 14, color: colors.textPrimary },
  heading: { color: colors.textMuted, fontWeight: '500' },
  right: { textAlign: 'right' },
  strong: { fontWeight: '500' },
  empty: { padding: 40, alignItems: 'center', gap: spacing.md },
  emptyText: { textAlign: 'center', paddingHorizontal: 16, paddingVertical: 48, color: colors.textMuted, fontSize: 14 },
  between: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 8 },
  dish: { paddingLeft: 36, paddingRight: 8, paddingBottom: 4 },
});
