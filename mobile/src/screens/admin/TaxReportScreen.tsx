import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import * as Print from 'expo-print';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Loading } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { TAX_REPORT_ENDPOINT, TAX_REPORT_LABELS, useTaxReport } from '@/services/api/taxes';
import { colors, spacing } from '@/theme';
import { PwaIcon } from '@/components/PwaIcon';
import { REPORT_PERIODS, ReportPeriodFilter } from './ReportPeriodFilter';
import { useStatsPeriod } from './StatisticsPeriodContext';
import { ToolButton, WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { waitForNativePrintReturn } from './nativePrintLifecycle';
import { WarehouseDirectoryTable, WarehouseDirectoryValue, type DirectoryColumn } from './WarehouseDirectoryTable';
import { WarehouseWorkbook } from './WarehouseWorkbook';
import { surfaceStyles } from './reportSurface';
import { WorkspaceSearch } from './WorkspaceSearch';
import { TAX_ALL_OPERATIONS, TAX_TOTAL_LABEL, taxReportCaption, taxReportCells, taxReportTotals } from './taxReport';

type TaxSort = 'name' | 'rate' | 'salesAmount' | 'amount';
const columnList: { label: string; sort?: TaxSort; width: number }[] = [
  { label: 'Название', sort: 'name', width: 164 }, { label: 'Процент', sort: 'rate', width: 100 },
  { label: 'Тип', width: 158 }, { label: 'Операция', width: 203 },
  { label: 'Сумма продаж', sort: 'salesAmount', width: 124 }, { label: 'Сумма налога', sort: 'amount', width: 124 },
];
const TITLE = 'Налоги с продаж';
const escape = (value: string) => value.replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** Port of PWA settings/TaxPages TaxReportPage: taxes of the sales over the statistics period. */
export function TaxReportScreen() {
  const phone = useWindowDimensions().width < 640;
  const canExport = usePermissions().canAction('exportReports');
  // The same period as every other statistics report, so it stays when switching reports.
  const period = useStatsPeriod('week');
  const [searchText, setSearchText] = React.useState('');
  const [kind, setKind] = React.useState('');
  const [sort, setSort] = React.useState<TaxSort>('name');
  const [desc, setDesc] = React.useState(false);
  const [printing, setPrinting] = React.useState(false);
  const [error, setError] = React.useState('');
  const { dateFrom, dateTo } = period.range;
  const search = searchText.slice(0, 80).trim();
  const params = { from: dateFrom, to: dateTo, search: search || undefined, kind: kind || undefined, sort, direction: desc ? 'desc' : 'asc' };
  const report = useTaxReport(params);
  const data = report.data ?? [];
  const rows = data.map((row) => ({ id: JSON.stringify([row.taxId, row.name, row.type, row.operation ?? row.kind, row.rate]), cells: taxReportCells(row) }));
  const totals = taxReportTotals(data);
  const url = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => { if (value) url.set(key, value); });
  const columns: DirectoryColumn<typeof rows[number]>[] = columnList.map(({ label, sort: key, width }, index) => ({
    key: label, width,
    title: key ? (
      <FastPressable accessibilityRole="button" onPress={() => { setSort(key); setDesc(sort === key && !desc); }}>
        <Text style={styles.heading} translate>{label}{sort === key ? desc ? ' ↓' : ' ↑' : ''}</Text>
      </FastPressable>
    ) : label,
    cell: ({ cells }) => <WarehouseDirectoryValue>{cells[index]}</WarehouseDirectoryValue>,
    // PWA tfoot: «Итого по строкам отчёта» across the first four columns, then the two sums.
    footer: !totals ? undefined : index === 0 ? <Text style={styles.total} translate>{TAX_TOTAL_LABEL}</Text>
      : index >= 4 ? <Text style={[styles.total, styles.right]}>{totals[index - 4]}</Text> : undefined,
  }));

  async function print() {
    if (printing || !rows.length) return;
    setPrinting(true);
    setError('');
    const line = (cells: string[], tag: 'th' | 'td') => `<tr>${cells.map((cell) => `<${tag}>${escape(cell)}</${tag}>`).join('')}</tr>`;
    const body = [...rows.map(({ cells }) => cells), ...(totals ? [[TAX_TOTAL_LABEL, '', '', '', ...totals]] : [])];
    const caption = totals ? taxReportCaption(dateFrom, dateTo, kind, search) : '';
    try {
      await waitForNativePrintReturn(() => Print.printAsync({ orientation: Print.Orientation.landscape,
        html: `<!doctype html><html lang="ru"><meta charset="utf-8"><style>body{font:14px sans-serif;padding:16px}table{border-collapse:collapse;width:100%}th,td{padding:8px;border-bottom:1px solid #bbb;text-align:left}tr{break-inside:avoid}</style><h1>${TITLE}</h1>${caption ? `<p>${escape(caption)}</p>` : ''}<table><thead>${line(columnList.map(({ label }) => label), 'th')}</thead><tbody>${body.map((cells) => line(cells, 'td')).join('')}</tbody></table></html>`,
      }));
    } catch (failure) { setError(apiError(failure)); }
    finally { setPrinting(false); }
  }

  return (
    <AnchoredSelectScope><ScrollView contentContainerStyle={surfaceStyles.page} keyboardShouldPersistTaps="handled">
      <WorkspaceHeaderCount count={report.isSuccess ? rows.length : undefined} />
      <WorkspaceHeaderActions>
        {canExport && <WarehouseWorkbook iconOnly url={`${TAX_REPORT_ENDPOINT}/export.xlsx?${url}`} filename={`${TITLE}.xlsx`} disabled={!rows.length} />}
        <ToolButton icon={<PwaIcon name="adminPrinter" size={20} color={colors.primary} />} label="Печать" disabled={!rows.length || printing} onPress={() => void print()} />
        <ReportPeriodFilter label="Период" allCaption="За всё время" presets={REPORT_PERIODS} preset={period.preset} today={period.today}
          range={period.range} onPreset={period.onPreset} onRange={period.onRange} />
      </WorkspaceHeaderActions>
      <View style={surfaceStyles.surface}>
      <View style={[surfaceStyles.toolbar, phone && surfaceStyles.toolbarPhone]}>
        <WorkspaceSearch value={searchText} onChange={setSearchText} label="Поиск в налоговом отчёте" maxLength={80} />
        <Select title="Операции с налогом" value={kind} options={[
          { value: '', label: TAX_ALL_OPERATIONS }, ...Object.entries(TAX_REPORT_LABELS).map(([value, label]) => ({ value, label })),
        ]} onChange={setKind} style={surfaceStyles.filter} />
      </View>
      {!!error && <Text style={[styles.error, styles.alert]} accessibilityRole="alert">{error}</Text>}
      {report.isPending ? <Loading /> : report.isError ? <View style={styles.failure}>
        <Text style={styles.error}>{apiError(report.error)}</Text><Button title="Повторить" size="md" variant="secondary" onPress={() => void report.refetch()} />
      </View> : <View>
        <WarehouseDirectoryTable columns={columns} rows={rows} />
        {!rows.length ? <Text style={styles.empty} accessibilityLiveRegion="polite" translate>
          {search || kind ? 'Нет операций по заданным фильтрам' : 'За этот период нет операций с налогом'}
        </Text> : null}
      </View>}
      </View>
    </ScrollView></AnchoredSelectScope>
  );
}

const styles = StyleSheet.create({
  failure: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingHorizontal: 16, paddingBottom: 16 },
  alert: { paddingHorizontal: 16, paddingBottom: 12 },
  heading: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  total: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  right: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  empty: { paddingVertical: 40, paddingHorizontal: spacing.lg, textAlign: 'center', color: colors.textMuted },
  error: { color: colors.danger },
});
