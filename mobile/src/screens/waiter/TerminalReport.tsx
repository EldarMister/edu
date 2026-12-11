import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import * as Print from 'expo-print';
import { useQuery } from '@tanstack/react-query';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { api, apiError } from '@/lib/api';
import { translate, useT } from '@/lib/i18n';
import { ShiftDateTimeField } from '@/screens/admin/ShiftDateTimeField';
import { waitForNativePrintReturn } from '@/screens/admin/nativePrintLifecycle';
import { usePrepStations } from '@/services/api/prepStations';
import { useAuth } from '@/store/auth';
import { useLocale } from '@/store/locale';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, spacing } from '@/theme';
import { money } from '@/utils/format';
import {
  kindLabel, REPORT_PRESETS, reportDate, reportDayStart, reportInputValue, reportPayments, stationLabel, terminalReportHtml,
  type ReportPreset, type TerminalReportData,
} from './terminalReportData';

/** Порт PWA features/waiter/TerminalReport: the money of a period, by waiter, and what is still open. */
export function TerminalReport({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const twoColumns = width >= 768;
  const user = useAuth((state) => state.user);
  const push = useNotifications((state) => state.push);
  const { stations } = usePrepStations();
  const [preset, setPreset] = useState<ReportPreset>('today');
  const [from, setFrom] = useState(() => reportInputValue(reportDayStart(0)));
  const [to, setTo] = useState(() => reportInputValue(reportDayStart(1)));
  const [printing, setPrinting] = useState(false);
  const fromDate = reportDate(from);
  const toDate = reportDate(to);
  const valid = !!fromDate && !!toDate && fromDate < toDate;

  const report = useQuery({
    queryKey: ['terminal-report', from, to],
    enabled: valid,
    queryFn: async () => (await api.get<TerminalReportData>('/terminal/report', {
      params: { from: fromDate!.toISOString(), to: toDate!.toISOString() },
    })).data,
  });
  const data = valid ? report.data : undefined;

  const pick = (key: Exclude<ReportPreset, 'custom'>) => {
    const range = REPORT_PRESETS.find((item) => item.key === key)!;
    setPreset(key);
    setFrom(reportInputValue(reportDayStart(range.from)));
    setTo(reportInputValue(reportDayStart(range.to)));
  };

  const print = async () => {
    if (!data || printing) return;
    setPrinting(true);
    try {
      const locale = useLocale.getState().locale;
      const html = terminalReportHtml(data, {
        cashier: user?.name ?? '', stations, locale, money,
        translate: (label) => translate(label, locale),
        printedAt: new Date().toISOString(),
      });
      await waitForNativePrintReturn(() => Print.printAsync({ html }));
    } catch (error) {
      push({ message: apiError(error), type: 'error', at: new Date().toISOString() });
    } finally {
      setPrinting(false);
    }
  };

  const revenue = data ? (
    <View style={twoColumns ? styles.columnLeft : undefined}>
      <Heading first>Выручка</Heading>
      {reportPayments(data.totals).map(({ label, amount }) => <Row key={label} label={t(label)} value={money(amount)} />)}
      <Row total label={t('Итого')} value={money(data.totals.revenue)} />
      <Row label={t('Чеков')} value={String(data.totals.checks)} />
      {data.totals.service > 0 ? <Row label={t('Обслуживание')} value={money(data.totals.service)} /> : null}
      {data.totals.deliveryFee > 0 ? <Row label={t('Доставка')} value={money(data.totals.deliveryFee)} /> : null}
      {data.totals.discount > 0 ? <Row label={t('Скидки')} value={`−${money(data.totals.discount)}`} /> : null}
      {data.totals.refunded > 0 ? <Row label={t('Возвраты')} value={`−${money(data.totals.refunded)}`} /> : null}

      <Heading>Сейчас открыто</Heading>
      {data.open.orders ? (
        <>
          {data.open.waiters.map((row) => <Row key={row.id} label={`${t(row.name)} · ${row.orders}`} value={money(row.amount)} />)}
          <Row total label={`${t('Итого')} · ${data.open.orders}`} value={money(data.open.amount)} />
        </>
      ) : <Text style={styles.empty} translate>Открытых заказов нет</Text>}
    </View>
  ) : null;

  const breakdown = data ? (
    <View style={twoColumns ? styles.columnRight : undefined}>
      <Heading first={twoColumns}>По официантам</Heading>
      {data.waiters.length ? (
        <View>
          <TableRow head cells={[t('Официант'), t('Чеков'), t('Сумма'), t('ЗП')]} />
          {data.waiters.map((row) => (
            <TableRow key={row.id} cells={[t(row.name), String(row.checks), money(row.amount), money(row.salary)]} />
          ))}
          <TableRow foot cells={[t('Итого'), String(data.totals.checks), money(data.totals.revenue), money(data.totals.salary)]} />
        </View>
      ) : <Text style={styles.empty} translate>За период нет закрытых чеков</Text>}

      <Heading>По типам заказов</Heading>
      {data.kinds.map((row) => <Row key={row.kind} label={`${t(kindLabel(row.kind))} · ${row.checks}`} value={money(row.amount)} />)}

      {data.stations.length > 0 ? (
        <>
          <Heading>По цехам</Heading>
          {data.stations.map((row) => <Row key={row.station} label={t(stationLabel(row.station, stations))} value={money(row.amount)} />)}
        </>
      ) : null}
    </View>
  ) : null;

  return (
    <BottomSheet visible title="Отчёт за период" onClose={onClose} modal={896} dialogFrom={768}
      footer={(
        <View style={styles.footer}>
          <Button title="Закрыть" variant="secondary" style={styles.footerButton} onPress={onClose} />
          <Button title="Обновить" variant="secondary" style={styles.footerButton} disabled={!valid || report.isFetching}
            onPress={() => void report.refetch()} />
          <Button title="Печать" fontWeight="600" style={styles.footerButton} disabled={!data} loading={printing} onPress={() => void print()} />
        </View>
      )}>
      <SheetScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={[styles.period, twoColumns && styles.periodWide]}>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('Период')} style={[styles.presets, twoColumns && styles.presetsWide]}>
            {REPORT_PRESETS.map(({ key, label }) => (
              <Button key={key} title={label} size="md" variant={preset === key ? 'primary' : 'secondary'}
                style={twoColumns ? undefined : styles.preset} onPress={() => pick(key)} />
            ))}
          </View>
          <View style={twoColumns ? styles.dateWide : undefined}>
            <ShiftDateTimeField label="С" value={from} onChange={(value) => { setPreset('custom'); setFrom(value); }} />
          </View>
          <View style={twoColumns ? styles.dateWide : undefined}>
            <ShiftDateTimeField label="По" value={to} onChange={(value) => { setPreset('custom'); setTo(value); }} />
          </View>
        </View>

        {!valid ? <Text accessibilityRole="alert" style={[styles.note, styles.noteError]} translate>Начало периода должно быть раньше конца</Text>
          : report.isError ? <Text accessibilityRole="alert" style={[styles.note, styles.noteError]}>{apiError(report.error)}</Text>
            : !data ? <Text style={styles.note} translate>Загрузка…</Text>
              : (
                <View style={[twoColumns && styles.grid, report.isFetching && styles.busy]}>
                  {revenue}
                  {breakdown}
                </View>
              )}
      </SheetScrollView>
    </BottomSheet>
  );
}

function Heading({ children, first = false }: { children: string; first?: boolean }) {
  return <Text style={[styles.heading, first && styles.headingFirst]} translate>{children}</Text>;
}

function Row({ label, value, total = false }: { label: string; value: string; total?: boolean }) {
  return (
    <View style={[styles.row, total && styles.rowTotal]}>
      <Text numberOfLines={1} style={[styles.rowLabel, total && styles.totalText]}>{label}</Text>
      <Text style={[styles.rowValue, total && styles.totalText]}>{value}</Text>
    </View>
  );
}

/** A row of «По официантам»: the name takes the room that is left, the three figures stand in their columns. */
function TableRow({ cells, head = false, foot = false }: { cells: [string, string, string, string]; head?: boolean; foot?: boolean }) {
  const text = head ? styles.th : foot ? styles.tf : styles.td;
  return (
    <View style={[styles.tableRow, head && styles.tableHead, foot && styles.tableFoot]}>
      <Text numberOfLines={1} style={[text, styles.cellName, !head && !foot && styles.tdName]}>{cells[0]}</Text>
      <Text numberOfLines={1} style={[text, styles.cellChecks]}>{cells[1]}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[text, styles.cellMoney]}>{cells[2]}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[text, styles.cellMoney]}>{cells[3]}</Text>
    </View>
  );
}

const numeric = { fontVariant: ['tabular-nums' as const] };

const styles = StyleSheet.create({
  // .terminal-report: flex column, gap 14, padding-block 4.
  content: { gap: 14, paddingVertical: 4 },
  footer: { width: '100%', flexDirection: 'row', gap: spacing.sm },
  footerButton: { flex: 1, minWidth: 0, paddingHorizontal: spacing.xs },

  period: { gap: 10 },
  periodWide: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' },
  presets: { flexDirection: 'row', gap: 6 },
  presetsWide: { marginRight: 'auto' },
  preset: { flex: 1, minWidth: 0, paddingHorizontal: spacing.xs },
  dateWide: { width: 264 },

  note: { paddingVertical: 28, paddingHorizontal: spacing.md, textAlign: 'center', color: colors.textMuted },
  noteError: { color: colors.danger },
  empty: { paddingVertical: spacing.sm, fontSize: fontSize.sm, color: colors.textMuted },

  // 5fr : 7fr with a 28 px gutter from 768 px.
  grid: { flexDirection: 'row', alignItems: 'flex-start', gap: 28 },
  columnLeft: { flex: 5, minWidth: 0 },
  columnRight: { flex: 7, minWidth: 0 },
  busy: { opacity: 0.55 },

  heading: {
    marginTop: 14, marginBottom: 4, fontSize: 13, fontWeight: '600', letterSpacing: 0.26,
    textTransform: 'uppercase', color: colors.textMuted,
  },
  headingFirst: { marginTop: 0 },

  row: {
    flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md,
    paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  rowTotal: { borderBottomWidth: 1 },
  rowLabel: { flex: 1, minWidth: 0, fontSize: 15, color: colors.textSecondary },
  rowValue: { flexShrink: 0, fontSize: 15, fontWeight: '500', color: colors.textPrimary, ...numeric },
  totalText: { fontSize: 17, fontWeight: '700', color: colors.textPrimary },

  tableRow: {
    flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm, paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  tableHead: { paddingTop: 0, paddingBottom: 6, borderBottomWidth: 1 },
  tableFoot: { borderBottomWidth: 0 },
  th: { fontSize: 12, fontWeight: '500', textAlign: 'right', color: colors.textMuted },
  td: { fontSize: 15, textAlign: 'right', color: colors.textPrimary, ...numeric },
  tf: { fontSize: 15, fontWeight: '700', textAlign: 'right', color: colors.textPrimary, ...numeric },
  cellName: { flex: 1, minWidth: 0, textAlign: 'left' },
  tdName: { color: colors.textSecondary },
  // A phone leaves the name about a third of the row; a long sum shrinks instead of pushing the name out.
  cellChecks: { width: 44, flexShrink: 0 },
  cellMoney: { width: 78, flexShrink: 0 },
});
