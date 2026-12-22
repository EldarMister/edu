// Port of PWA features/admin/pages/ai/AiReportView.tsx: a report in the chat.
import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { colors, spacing } from '@/theme';
import { aiReportCell, aiReportChart, aiReportRows } from '@/utils/eduAi';
import type { AiReport, AiReportColumn } from '@/services/api/ai';
import { ChartTouchScope, ColumnChart, RankBars, TrendChart, useViz } from '../StatisticsCharts';
import { AiLinkButton, aiStyles, AiTable, Note, Summary, SummaryItem, TextButton, type AiColumn } from './aiUi';

const numeric = (kind: AiReportColumn['kind']) => kind !== 'text' && kind !== 'date';

/** График над таблицей: линия — динамика, столбцы — сравнение (длинные подписи ложатся строками). */
function ReportChart({ report }: { report: AiReport }) {
  const t = useT();
  const { viz } = useViz();
  const chart = aiReportChart(report);
  if (!chart) return null;
  const { points, kind } = chart;
  const format = (value: number) => `${aiReportCell(value, chart.valueKind)}${chart.valueKind === 'money' ? ` ${t(report.currency)}` : ''}`;
  const empty = t('За этот период данных нет');
  return <View style={styles.chart} accessibilityLabel={`${t(chart.label)}: ${t(report.title)}`}>
    <Text style={styles.caption}>{t(chart.label)}</Text>
    <ChartTouchScope>
      {kind === 'trend' ? <TrendChart labels={points.map(({ label }) => label)} series={[{ name: t(chart.label), color: viz[0], values: points.map(({ value }) => value) }]}
        format={format} empty={empty} />
        : kind === 'rank' ? <RankBars rows={points.map(({ label, value }, index) => ({ key: String(index), name: label, value, text: format(value) }))} />
          : <ColumnChart data={points} format={format} empty={empty} values />}
    </ChartTouchScope>
  </View>;
}

/**
 * Отчёт в чате. Все цифры пришли с сервера EDU POS — помощник только выбрал отчёт, фильтры и колонки.
 * Под таблицей: период, фильтры, валюта и ссылка на экран, где эти же цифры можно проверить.
 */
export function AiReportView({ report }: { report: AiReport }) {
  const t = useT();
  const phone = useWindowDimensions().width <= 640;
  const [all, setAll] = useState(false);
  const rows = aiReportRows(report.rows, all);
  const columns: AiColumn[] = report.columns.map((column, index) => ({
    key: column.key, label: t(column.label), numeric: numeric(column.kind),
    width: column.kind === 'text' ? (index === 0 ? 180 : 150) : column.kind === 'date' ? 100 : 110, grow: index === 0 && column.kind === 'text',
  }));
  return <View style={[styles.card, phone && styles.cardPhone]} accessibilityLabel={report.title}>
    <View style={styles.head}>
      <Text style={styles.title}>{t(report.title)}</Text>
      <Text style={styles.meta}>{[report.period, ...report.filters].filter(Boolean).join(' · ')}</Text>
    </View>
    {report.totals.length > 0 && <Summary>
      {report.totals.map((total) => <SummaryItem key={total.label} label={t(total.label)}
        value={`${aiReportCell(total.value, total.kind)}${total.kind === 'money' && total.value != null ? ` ${t(report.currency)}` : ''}`} />)}
    </Summary>}
    <ReportChart report={report} />
    {report.rows.length > 0
      ? <AiTable columns={columns} cellStyle={styles.cell}
          rows={rows.map((row, index) => ({ key: String(index),
            cells: Object.fromEntries(report.columns.map((column) => [column.key, aiReportCell(row[column.key], column.kind)])) }))} />
      : <Text style={styles.empty}>{t('За этот период данных нет')}</Text>}
    {rows.length < report.rows.length && <View style={styles.spaced}>
      <TextButton title={`${t('Показать все строки')} (${report.rows.length})`} onPress={() => setAll(true)} />
    </View>}
    {report.totalRows > report.rows.length && (
      <Text style={[aiStyles.muted, styles.spaced]}>{t('Показано')} {report.rows.length} {t('из')} {report.totalRows}. {t('Весь список — на экране отчёта.')}</Text>
    )}
    {report.gaps.map((gap) => <Note key={gap} tone="warn" style={styles.spaced}>{gap}</Note>)}
    <View style={styles.foot}>
      <Text style={[aiStyles.muted, styles.footText]}>{t('Суммы в валюте')}: {t(report.currency)} · {t('Время')}: {t(report.timezone)}</Text>
      <AiLinkButton link={report.link} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.card, padding: spacing.lg },
  cardPhone: { padding: spacing.md },
  head: { marginBottom: 10 },
  title: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.textPrimary },
  meta: { fontSize: 13, lineHeight: 20, color: colors.textMuted },
  spaced: { marginTop: 10 },
  chart: { marginTop: 4, marginBottom: 14 },
  caption: { marginBottom: spacing.sm, fontSize: 13, lineHeight: 18, color: colors.textMuted },
  cell: { paddingVertical: 7, justifyContent: 'center' },
  empty: { paddingHorizontal: 4, paddingVertical: 14, fontSize: 14, color: colors.textMuted },
  foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: spacing.md,
    paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  footText: { flexShrink: 1 },
});
