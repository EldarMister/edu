import { useState, type ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { useColumnPreference } from '@/hooks/useColumnPreference';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { ReorderableColumnMenu } from '@/screens/admin/ColumnPopover';
import { RecordCard, RecordMetric, RecordSort, recordText, useRecordCards } from '@/screens/admin/RecordCards';
import { visibleWarehouseColumns } from '@/screens/admin/WarehouseFilters';
import { ToolButton, WorkspaceHeaderActions } from '@/screens/admin/WorkspaceHeader';
import { shareCsvText } from '@/screens/admin/print';
import { colors, spacing } from '@/theme';
import { useReportOutput } from './output';
import { registerCsv, registerHtml, type RegisterOutput } from './register-output';

export interface RegisterColumn {
  key: string;
  label: string;
  /** Pixels; a wider screen stretches the columns in proportion. */
  width?: number;
  numeric?: boolean;
  sort?: { ascending?: boolean; toggle: () => void };
}

export interface RegisterCell {
  value: string | number | null;
  display?: ReactNode;
  /** The value is a word of the interface («Наличные», «Итого»), not the cafe's data. */
  translate?: boolean;
  tone?: 'danger' | 'muted';
}

export interface RegisterRow {
  id: string;
  values: Record<string, RegisterCell>;
  action?: ReactNode;
  onPress?: () => void;
  /** The background of a row that needs attention. */
  tint?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

const DEFAULT_WIDTH = 160;

/** The export and print icons of a report page's header (PWA ToolButton with IconExport / IconPrinter). */
export function ReportTools({ exportLabel = 'Экспорт', onExport, onPrint, disabled, busy }: {
  exportLabel?: string;
  /** Leave out when the user may not export. */
  onExport?: () => void;
  onPrint?: () => void;
  disabled?: boolean;
  busy?: 'export' | 'print' | null;
}) {
  return <>
    {onExport ? <ToolButton icon={<PwaIcon name="export" size={20} color={colors.primary} />} label={exportLabel}
      disabled={disabled || !!busy} onPress={onExport} /> : null}
    {onPrint ? <ToolButton icon={<PwaIcon name="adminPrinter" size={20} color={colors.primary} />} label="Печать"
      disabled={disabled || !!busy} onPress={onPrint} /> : null}
  </>;
}

/** Port of PWA FinanceRegister: a register in one card, its tools (columns, export, print, period, «Добавить») in the page header. */
export function FinanceRegister({
  title, columns, rows, filters, tools, empty, totals, defaultColumns, columnPreference, reportActions = true, exportXlsx, period, notice, state, flat = false,
  actionWidth = 84, limit,
}: {
  title: string;
  columns: RegisterColumn[];
  rows: RegisterRow[];
  filters?: ReactNode;
  tools?: ReactNode;
  empty: string;
  totals?: Record<string, RegisterCell>;
  defaultColumns?: string[];
  columnPreference?: string;
  reportActions?: boolean;
  exportXlsx?: (visible: RegisterColumn[]) => Promise<void>;
  /** The period picker: it goes to the page header, as on every report page. */
  period?: ReactNode;
  /** A line about the page state, shown inside the surface above the table. */
  notice?: ReactNode;
  /** Loading or an error, shown in place of the table while the filters stay. */
  state?: ReactNode;
  /** Without the card frame, as the PWA pages that keep the flat layout. */
  flat?: boolean;
  actionWidth?: number;
  /** Rows shown at once in a long list, the rest by a button; the export and print take them all. */
  limit?: number;
}) {
  const t = useT();
  const cards = useRecordCards();
  const { canAction } = usePermissions();
  const [saved, save] = useColumnPreference<string>(columnPreference ?? title, []);
  const [room, setRoom] = useState(0);
  const output = useReportOutput();
  const [pages, setPages] = useState(1);
  const shown = limit ? rows.slice(0, limit * pages) : rows;
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const keys = columns.map(({ key }) => key);
  const visible = (defaultColumns ? visibleWarehouseColumns([...new Set(saved)].filter((key) => byKey.has(key)), defaultColumns, keys) : keys).flatMap((key) => {
    const column = byKey.get(key);
    return column ? [column] : [];
  });
  const showActions = rows.some(({ action }) => !!action);
  const total = visible.reduce((sum, { width = DEFAULT_WIDTH }) => sum + width, showActions ? actionWidth : 0);
  const stretch = Math.max(1, (room - (showActions ? actionWidth : 0)) / Math.max(1, total - (showActions ? actionWidth : 0)));
  const widthOf = ({ width = DEFAULT_WIDTH }: RegisterColumn) => Math.floor(width * stretch);
  const text = (cell: RegisterCell | undefined) => typeof cell?.value === 'string' && cell.translate ? t(cell.value) : cell?.value ?? null;
  const report = (): RegisterOutput => [
    visible.map(({ label }) => t(label)),
    ...rows.map(({ values }) => visible.map(({ key }) => text(values[key]))),
    ...(totals ? [visible.map(({ key }) => text(totals[key]))] : []),
  ];

  function content(cell: RegisterCell | undefined, style: object, blank = '—') {
    const shown = cell?.display ?? cell?.value ?? blank;
    if (typeof shown !== 'string' && typeof shown !== 'number') return shown;
    return <Text style={[style, cell?.tone === 'danger' && styles.danger, cell?.tone === 'muted' && styles.muted]}
      translate={!!cell?.translate}>{shown}</Text>;
  }

  const sortable = visible.filter(({ sort }) => !!sort);
  const sorted = sortable.find(({ sort }) => sort?.ascending != null);
  const [heading, ...details] = visible;

  return <View style={[styles.surface, flat && styles.flat]} accessibilityLabel={t(title)}>
    <WorkspaceHeaderActions>
      {defaultColumns ? <ReorderableColumnMenu columns={visible.map(({ key }) => key)} available={keys} defaults={defaultColumns}
        label={(key) => byKey.get(key)?.label ?? key} onChange={(next, reset) => save(reset ? [] : next)} /> : null}
      {reportActions ? <ReportTools busy={output.busy} disabled={!rows.length} exportLabel={exportXlsx ? 'Экспорт в Excel' : 'Экспорт'}
        onExport={canAction('exportReports') ? () => output.exportFile(() => exportXlsx ? exportXlsx(visible) : shareCsvText(title, registerCsv(report()))) : undefined}
        onPrint={() => output.print(registerHtml(t(title), report(), { landscape: visible.length > 6 }), visible.length > 6)} /> : null}
      {period}
      {tools}
    </WorkspaceHeaderActions>
    {filters ? <AnchoredSelectScope><View style={[styles.toolbar, flat && styles.flatToolbar]}>{filters}</View></AnchoredSelectScope> : null}
    {notice}
    {output.error ? <Text accessibilityRole="alert" style={styles.error}>{output.error}</Text> : null}
    {/* PWA: on a wide screen the heading stays over an empty register too. */}
    {state ? state : cards && !rows.length ? <Text style={styles.empty} translate>{empty}</Text> : cards ? <View>
      {sortable.length ? <RecordSort columns={sortable.map(({ key, label }) => ({ key, label }))} active={sorted?.key}
        descending={sorted?.sort?.ascending === false} onSort={(key) => byKey.get(key)?.sort?.toggle()} /> : null}
      {shown.map(({ id, values, action, onPress, accessibilityLabel, tint }, index) => <View key={id} style={tint}><RecordCard first={!index && !sortable.length}
        onPress={onPress} accessibilityLabel={accessibilityLabel} trailing={action || undefined}
        title={heading ? content(values[heading.key], recordText.title) : null}>
        {details.map(({ key, label }) => <RecordMetric key={key} label={label}>{content(values[key], recordText.value)}</RecordMetric>)}
      </RecordCard></View>)}
      {totals ? <View style={styles.totals}><RecordCard title={heading ? content(totals[heading.key], recordText.title) : null}>
        {details.filter(({ key }) => !!totals[key]).map(({ key, label }) => <RecordMetric key={key} label={label}>
          {content(totals[key], [recordText.value, styles.strong] as object)}
        </RecordMetric>)}
      </RecordCard></View> : null}
    </View> : <View onLayout={({ nativeEvent }) => setRoom(Math.floor(nativeEvent.layout.width))}>
      <SheetScrollView horizontal accessibilityLabel="Таблица">
        <View>
          <View style={[styles.row, styles.head]}>
            {visible.map((column) => {
              const { key, label, numeric, sort } = column;
              const style = [styles.cell, { width: widthOf(column) }, numeric && styles.numericCell];
              return sort ? <FastPressable key={key} accessibilityRole="button" onPress={sort.toggle} style={[style, styles.sort, numeric && styles.sortNumeric]}
                accessibilityState={{ selected: sort.ascending != null }}
                accessibilityHint={sort.ascending == null ? undefined : sort.ascending ? 'По возрастанию' : 'По убыванию'}>
                <Text style={styles.headText} translate>{label}</Text>
                <Text style={styles.headText}>{sort.ascending == null ? '↕' : sort.ascending ? '▴' : '▾'}</Text>
              </FastPressable> : <View key={key} style={style}><Text style={[styles.headText, numeric && styles.numeric]} translate>{label}</Text></View>;
            })}
            {showActions ? <View style={{ width: actionWidth }} /> : null}
          </View>
          {shown.map(({ id, values, action, onPress, accessibilityLabel, tint }) => {
            const cells = <>
              {visible.map((column) => <View key={column.key} style={[styles.cell, { width: widthOf(column) }, column.numeric && styles.numericCell]}>
                {content(values[column.key], column.numeric ? styles.numericValue : styles.value)}
              </View>)}
              {showActions ? <View style={[styles.action, { width: actionWidth }]}>{action}</View> : null}
            </>;
            return onPress ? <FastPressable key={id} accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={[styles.row, tint]}>{cells}</FastPressable>
              : <View key={id} style={[styles.row, tint]}>{cells}</View>;
          })}
          {!rows.length ? <Text style={[styles.empty, styles.emptyRow]} translate>{empty}</Text> : totals ? <View style={[styles.row, styles.totals]}>
            {visible.map((column) => <View key={column.key} style={[styles.cell, { width: widthOf(column) }, column.numeric && styles.numericCell]}>
              {content(totals[column.key], [column.numeric ? styles.numericValue : styles.value, styles.strong] as object, '')}
            </View>)}
            {showActions ? <View style={{ width: actionWidth }} /> : null}
          </View> : null}
        </View>
      </SheetScrollView>
    </View>}
    {!state && shown.length < rows.length ? <Button title={`${t('Показать ещё')} ${Math.min(limit ?? 0, rows.length - shown.length)} ${t('из')} ${rows.length - shown.length}`}
      variant="secondary" onPress={() => setPages(pages + 1)} style={styles.more} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  surface: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card, overflow: 'hidden' },
  flat: { borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent' },
  flatToolbar: { paddingHorizontal: 0, paddingTop: 0 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 14, rowGap: 10, padding: spacing.md },
  error: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, fontSize: 14, color: colors.danger },
  empty: { paddingHorizontal: spacing.md, paddingVertical: 36, textAlign: 'center', fontSize: 15, color: colors.textMuted },
  emptyRow: { paddingVertical: 14 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 46, borderBottomWidth: 1, borderBottomColor: colors.border },
  head: { minHeight: 42 },
  headText: { color: colors.textMuted, fontSize: 13, lineHeight: 18, fontWeight: '500' },
  cell: { paddingHorizontal: 14, paddingVertical: 11, justifyContent: 'center' },
  numericCell: { alignItems: 'flex-end' },
  sort: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 4 },
  sortNumeric: { justifyContent: 'flex-end' },
  value: { color: colors.textPrimary, fontSize: 15, lineHeight: 21 },
  numeric: { textAlign: 'right' },
  numericValue: { color: colors.textPrimary, fontSize: 15, lineHeight: 21, textAlign: 'right', fontVariant: ['tabular-nums'] },
  strong: { fontWeight: '600' },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2, paddingRight: spacing.sm },
  totals: { backgroundColor: colors.background },
  more: { alignSelf: 'center', marginVertical: spacing.lg },
  danger: { color: colors.danger },
  muted: { color: colors.textMuted },
});
