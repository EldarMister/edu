import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import * as Print from 'expo-print';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { SheetScrollView } from '@/components/BottomSheet';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useStatisticsAbc, type AbcClass, type AbcRow } from '@/services/api/statisticsAbc';
import { colors, fontSize, radius, spacing } from '@/theme';
import { AdminLoadingSkeleton } from './AdminLoadingSkeleton';
import { PartialCostText } from './MenuWorkspaceUi';
import { RecordCard, RecordMetric, recordText, useRecordCards } from './RecordCards';
import { REPORT_PERIODS, ReportPeriodFilter } from './ReportPeriodFilter';
import { useStatsPeriod, useStatsProduct } from './StatisticsPeriodContext';
import { ToolButton, WorkspaceHeaderActions, WorkspaceHeaderCount } from './WorkspaceHeader';
import { waitForNativePrintReturn } from './nativePrintLifecycle';
import { ABC_PARTIAL_HINT, abcCellText, abcColumns, abcIsPartial, abcPrintCaption, abcRows, type AbcColumn } from './statisticsAbc';
import { previousCalendarMonth } from './statsPeriod';

/** Port of PWA pages/StatisticsAbcPage.tsx: classes A/B/C of the products by sales, revenue and profit. */
const CLASS_TINT: Record<AbcClass, string> = {
  A: 'rgba(22, 163, 74, 0.15)', B: 'rgba(245, 158, 11, 0.15)', C: 'rgba(239, 68, 68, 0.15)',
};
const POSITION_WIDTH = 56;
const NAME_WIDTH = 220;
const METRIC_WIDTH = 118;
const CLASS_WIDTH = 96;
const TITLE = 'ABC';

function htmlEscape(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

function options(list: { id: string; name: string }[] | undefined, all: string) {
  return [{ value: '', label: all }, ...(list ?? []).map(({ id, name }) => ({ value: id, label: name, translate: false }))];
}

export function StatisticsAbcScreen() {
  const t = useT();
  const { width } = useWindowDimensions();
  const cards = useRecordCards();
  const stats = useStatsProduct();
  const period = useStatsPeriod('custom', previousCalendarMonth);
  const [waiter, setWaiter] = useState('');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState('');
  const printController = useRef<AbortController | null>(null);
  useEffect(() => () => printController.current?.abort(), []);
  const report = useStatisticsAbc({ from: period.range.dateFrom, to: period.range.dateTo,
    waiterId: waiter || undefined, categoryId: category || undefined });
  const data = report.data;
  const columns = abcColumns(!!data?.access.costs);
  const rows = abcRows(data?.rows ?? [], search);
  const showPartial = !!data?.access.costs && rows.some(({ row }) => row.profit?.partial);
  const pieceUnit = t('шт.');
  const partialHint = t(ABC_PARTIAL_HINT);
  const headings = ['#', t('Товар'), ...columns.map(({ title }) => t(title))];
  const filtersActive = !!(search || waiter || category);
  const tableWidth = POSITION_WIDTH + NAME_WIDTH + columns.reduce((sum, { field }) => sum + (field === 'class' ? CLASS_WIDTH : METRIC_WIDTH), 0);
  const stretch = Math.max(0, width - 2 * (width >= 1024 ? 24 : spacing.lg) - tableWidth - 2);

  async function print() {
    if (!data || printController.current) return;
    const controller = new AbortController();
    printController.current = controller;
    setPrinting(true);
    setPrintError('');
    const caption = abcPrintCaption(data, waiter, category, t('Всё время'));
    const body = rows.map(({ row, position }) => [String(position), row.name,
      ...columns.map((column) => abcCellText(row, column, pieceUnit) + (abcIsPartial(row, column) ? '*' : ''))]);
    const render = (cells: string[], tag: 'th' | 'td') => '<tr>' + cells.map((cell) => `<${tag}>${htmlEscape(cell)}</${tag}>`).join('') + '</tr>';
    const html = `<!doctype html><html lang="ru"><meta charset="utf-8"><style>
      @page { size: landscape; margin: 10mm; } body { font: 12px Arial, sans-serif; color: black; background: white; }
      table { width: 100%; border-collapse: collapse; } td, th { padding: 6px; border: 1px solid #ccc; text-align: left; }
      tr { break-inside: avoid; }
      </style><h1>${TITLE}</h1><p>${htmlEscape(caption)}</p>
      <table><thead>${render(headings, 'th')}</thead><tbody>${body.map((cells) => render(cells, 'td')).join('')}</tbody></table>${showPartial
        ? `<h2>${htmlEscape(t('Прибыль'))}</h2><p style="white-space: pre-wrap">${htmlEscape('* ' + partialHint)}</p>` : ''}</html>`;
    try {
      await waitForNativePrintReturn(() => Print.printAsync({ html, orientation: Print.Orientation.landscape }), controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) setPrintError(apiError(error));
    } finally {
      printController.current = null;
      if (!controller.signal.aborted) setPrinting(false);
    }
  }

  /** PWA productReport: a product still on the menu opens «Товары» for it over ABC's period. */
  function name(row: AbcRow, card: boolean) {
    const style = card ? recordText.title : [styles.cell, styles.name];
    if (!row.dishId || !stats) return <Text style={style}>{row.name}</Text>;
    const dishId = row.dishId;
    const range = data?.range ?? { from: period.range.dateFrom ?? null, to: period.range.dateTo ?? period.today };
    return <FastPressable accessibilityRole="link" accessibilityLabel={row.name}
      onPress={() => stats.openProduct({ id: dishId, name: row.name }, range)}>
      <Text style={[style, styles.link]}>{row.name}</Text>
    </FastPressable>;
  }

  function value(row: AbcRow, column: AbcColumn, card: boolean) {
    const text = abcCellText(row, column, pieceUnit);
    const rank = column.field === 'class' ? row[column.metric]?.class : null;
    const cellWidth = column.field === 'class' ? CLASS_WIDTH : METRIC_WIDTH;
    if (rank) return <View key={column.metric + column.field} accessibilityLabel={`${t(column.accessibleTitle ?? column.title)}: ${rank}`}
      style={card ? [styles.rankChip, { backgroundColor: CLASS_TINT[rank] }]
        : [styles.rankCell, { width: cellWidth, backgroundColor: CLASS_TINT[rank] }]}>
      <Text style={styles.rank}>{rank}</Text>
    </View>;
    const style = card ? recordText.value : [styles.cell, styles.numeric, { width: cellWidth }];
    if (abcIsPartial(row, column)) return <PartialCostText key={column.metric + column.field} style={style} hint={partialHint}>{text}</PartialCostText>;
    return <Text key={column.metric + column.field} style={[style, column.field === 'class' && styles.center]}>{text}</Text>;
  }

  return <AnchoredSelectScope>
    <SheetScrollView contentContainerStyle={[styles.content, width >= 1024 && styles.contentWide]} showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled">
      <WorkspaceHeaderCount count={data ? rows.length : undefined} />
      <WorkspaceHeaderActions>
        <ToolButton icon={<PwaIcon name="adminPrinter" size={20} color={colors.primary} />} label="Распечатать"
          disabled={!rows.length || report.isError || printing} onPress={() => void print()} />
        <ReportPeriodFilter label="Период" allCaption="За всё время" today={period.today} preset={period.preset} presets={REPORT_PERIODS}
          range={period.range} onPreset={period.onPreset} onRange={period.onRange} />
      </WorkspaceHeaderActions>
      <View style={styles.card}>
        <View style={styles.toolbar}>
          <View style={styles.search}>
            <PwaIcon name="search" size={16} color={colors.textMuted} strokeWidth={1.7} />
            <TextInput value={search} onChangeText={setSearch} style={styles.searchInput} placeholder={t('Быстрый поиск')}
              placeholderTextColor={colors.textLight} accessibilityLabel={t('Быстрый поиск')} maxLength={160} />
            {search ? <FastPressable accessibilityLabel={`${t('Очистить')}: ${t('Быстрый поиск')}`} onPress={() => setSearch('')} hitSlop={6}>
              <PwaIcon name="close" size={14} color={colors.textMuted} />
            </FastPressable> : null}
          </View>
          <Select title="Официанты" value={waiter} onChange={setWaiter} disabled={!data} style={styles.select}
            options={options(data?.filters.waiters, 'Все официанты')} />
          <Select title="Категории" value={category} onChange={setCategory} disabled={!data} style={styles.select}
            options={options(data?.filters.categories, 'Все категории')} />
          {filtersActive ? <FastPressable accessibilityRole="button" style={styles.reset}
            onPress={() => { setSearch(''); setWaiter(''); setCategory(''); }}>
            <Text style={styles.resetText} translate>Сбросить всё</Text>
          </FastPressable> : null}
        </View>
        {printError ? <Text style={styles.printError} accessibilityRole="alert">{printError}</Text> : null}
        {report.isError ? <View style={styles.error}>
          <Text style={styles.errorText} accessibilityRole="alert">{apiError(report.error)}</Text>
          <Button title="Повторить" variant="secondary" size="md" onPress={() => void report.refetch()} />
        </View> : report.isPending ? <AdminLoadingSkeleton /> : cards ? <View accessibilityLabel={TITLE}>
          {rows.map(({ row, position }) => <RecordCard key={row.id} title={<View style={styles.cardTitle}>
            <Text style={styles.position}>{position}</Text>{name(row, true)}
          </View>}>
            {columns.map((column) => <RecordMetric key={column.metric + column.field}
              label={column.field === 'class' ? column.accessibleTitle : column.title}>
              {value(row, column, true)}
            </RecordMetric>)}
          </RecordCard>)}
        </View> : <ScrollView horizontal showsHorizontalScrollIndicator keyboardShouldPersistTaps="handled" accessibilityLabel={TITLE}>
          <View>
            <View style={[styles.row, styles.head]}>
              <Text style={[styles.cell, styles.header, { width: POSITION_WIDTH }]}>#</Text>
              <Text style={[styles.cell, styles.header, { width: NAME_WIDTH + stretch }]} translate>Товар</Text>
              {columns.map(({ metric, field, title, accessibleTitle }) => <Text key={metric + field} translate
                accessibilityLabel={accessibleTitle ? t(accessibleTitle) : undefined}
                style={[styles.cell, styles.header, field === 'class' ? styles.center : styles.numeric,
                  { width: field === 'class' ? CLASS_WIDTH : METRIC_WIDTH }]}>{title}</Text>)}
            </View>
            {rows.map(({ row, position }) => <View key={row.id} style={styles.row}>
              <Text style={[styles.cell, { width: POSITION_WIDTH }]}>{position}</Text>
              <View style={{ width: NAME_WIDTH + stretch }}>{name(row, false)}</View>
              {columns.map((column) => value(row, column, false))}
            </View>)}
          </View>
        </ScrollView>}
        {!report.isError && !report.isPending && !rows.length
          ? <Text style={styles.empty} translate>{search.trim() ? 'Ничего не найдено' : 'Нет данных за период'}</Text> : null}
        {showPartial ? <Text style={styles.note}>* {partialHint}</Text> : null}
      </View>
    </SheetScrollView>
  </AnchoredSelectScope>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: 16 },
  contentWide: { padding: 24 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card, overflow: 'hidden' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, padding: spacing.lg },
  search: { minWidth: 180, flexGrow: 1, flexBasis: 200, height: 36, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 8, backgroundColor: colors.card },
  searchInput: { flex: 1, height: 34, fontSize: 14, color: colors.textPrimary, paddingVertical: 0 },
  select: { height: 36, borderRadius: radius.sm, minWidth: 150 },
  reset: { paddingHorizontal: spacing.sm, minHeight: 36, justifyContent: 'center' },
  resetText: { fontSize: 14, color: colors.primary },
  row: { flexDirection: 'row', minHeight: 52, alignItems: 'stretch', borderBottomWidth: 1, borderBottomColor: colors.border },
  head: { minHeight: 46, alignItems: 'center' },
  cell: { paddingVertical: 14, paddingHorizontal: spacing.lg, color: colors.textPrimary, fontSize: 14, alignSelf: 'center' },
  header: { color: colors.textMuted, fontWeight: '500', paddingVertical: 13 },
  name: { fontWeight: '500' },
  numeric: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  center: { textAlign: 'center' },
  link: { color: colors.primary, fontWeight: '500' },
  rankCell: { alignItems: 'center', justifyContent: 'center' },
  rankChip: { alignSelf: 'flex-start', minWidth: 32, paddingHorizontal: 10, paddingVertical: 2, borderRadius: radius.sm, alignItems: 'center' },
  rank: { color: colors.textPrimary, fontWeight: '600', fontSize: 14 },
  cardTitle: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm, flexShrink: 1 },
  position: { color: colors.textMuted, fontSize: 14, fontVariant: ['tabular-nums'] },
  empty: { color: colors.textMuted, textAlign: 'center', padding: 32 },
  note: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, fontSize: 14, color: colors.textMuted },
  error: { gap: 12, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  errorText: { color: colors.danger, fontSize: fontSize.sm },
  printError: { color: colors.danger, fontSize: 14, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
});
