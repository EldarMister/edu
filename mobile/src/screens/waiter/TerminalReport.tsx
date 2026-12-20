import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions, type TextStyle } from 'react-native';
import * as Print from 'expo-print';
import { useQuery } from '@tanstack/react-query';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Toggle } from '@/components/ui';
import { Select } from '@/components/Select';
import { api, apiError } from '@/lib/api';
import { translate, useT } from '@/lib/i18n';
import { ShiftDateTimeField } from '@/screens/admin/ShiftDateTimeField';
import { waitForNativePrintReturn } from '@/screens/admin/nativePrintLifecycle';
import { usePrepStations } from '@/services/api/prepStations';
import { usePublicSettings } from '@/services/api/settings';
import { useAuth } from '@/store/auth';
import { useLocale } from '@/store/locale';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, spacing } from '@/theme';
import { displayOrderNumber, money } from '@/utils/format';
import {
  averageCheck, cancellationPlace, kindLabel, openGroups, presetPeriod, REPORT_PRESETS, reportLastMinute, reportMoment, reportPayments,
  reportRange, reportStamp, reportSummary, reportTitle, reportWithService, stationDiscounts, stationLabel, stationTotals,
  terminalReportHtml, type TerminalReportData,
} from './terminalReportData';

type Form = { from: string; to: string; cashierId: string; byProduct: boolean };

/**
 * Порт PWA features/waiter/TerminalReport («Отчёт по продажам», как в Poster): first the period, the cashier and whether
 * to list the dishes, then the report itself.
 */
export function TerminalReport({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const user = useAuth((state) => state.user);
  const push = useNotifications((state) => state.push);
  const { stations } = usePrepStations();
  const cafeName = usePublicSettings().data?.cafeName ?? '';
  const [form, setForm] = useState<Form>(() => ({ ...presetPeriod('today'), cashierId: '', byProduct: true }));
  const [shown, setShown] = useState(false);
  const [printing, setPrinting] = useState(false);
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));
  const range = reportRange(form.from, form.to);

  const cashiers = useQuery({
    queryKey: ['terminal-report-cashiers', range?.from, range?.to],
    enabled: !!range,
    queryFn: async () => (await api.get<{ id: string; name: string }[]>('/terminal/report/cashiers', { params: range })).data,
  });
  const report = useQuery({
    queryKey: ['terminal-report', range?.from, range?.to, form.cashierId],
    enabled: shown && !!range,
    queryFn: async () => (await api.get<TerminalReportData>('/terminal/report', {
      params: { ...range, cashierId: form.cashierId || undefined },
    })).data,
  });
  const cashierName = cashiers.data?.find(({ id }) => id === form.cashierId)?.name;
  const cashier = cashierName ?? (form.cashierId ? t('Выбранный кассир') : t('Все кассиры'));
  const data = shown && range ? report.data : undefined;

  const print = async () => {
    if (!data || printing) return;
    setPrinting(true);
    try {
      const locale = useLocale.getState().locale;
      const html = terminalReportHtml(data, {
        printedBy: user?.name ?? '', stations, cafeName, cashier, byProduct: form.byProduct, locale, money,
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

  if (!shown) {
    const cashierOptions = [
      { value: '', label: 'Все кассиры' },
      ...(form.cashierId && !cashierName ? [{ value: form.cashierId, label: 'Выбранный кассир' }] : []),
      ...(cashiers.data ?? []).map(({ id, name }) => ({ value: id, label: name, translate: false })),
    ];
    return (
      <BottomSheet visible title="Отчёт по продажам" onClose={onClose} modal={672} dialogFrom={768}
        footer={<Button title="Составить отчёт" fontWeight="600" disabled={!range} onPress={() => setShown(true)} />}>
        <SheetScrollView contentContainerStyle={styles.form} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View accessibilityRole="radiogroup" accessibilityLabel={t('Период')} style={styles.presets}>
            {REPORT_PRESETS.map(({ key, label }) => {
              const period = presetPeriod(key);
              const active = form.from === period.from && form.to === period.to;
              return <Button key={key} title={label} size="md" variant={active ? 'primary' : 'secondary'}
                style={wide ? undefined : styles.preset} onPress={() => set(period)} />;
            })}
          </View>
          <ShiftDateTimeField label="Начиная с" value={form.from} onChange={(from) => set({ from })} />
          <ShiftDateTimeField label="Заканчивая" value={form.to} onChange={(to) => set({ to })} />
          <View style={styles.field}>
            <Text style={styles.fieldLabel} translate>Кассир</Text>
            <Select title="Кассир" value={form.cashierId} options={cashierOptions} onChange={(cashierId) => set({ cashierId })} />
          </View>
          <View style={styles.inlineField}>
            <Text style={[styles.fieldLabel, styles.inlineLabel]} translate>Продажи по товарам</Text>
            <Toggle accessibilityLabel={t('Продажи по товарам')} checked={form.byProduct} onChange={(byProduct) => set({ byProduct })} />
          </View>
          {!range ? <Text accessibilityRole="alert" style={[styles.note, styles.noteError]} translate>Начало периода должно быть раньше конца</Text> : null}
        </SheetScrollView>
      </BottomSheet>
    );
  }

  return (
    <BottomSheet visible title="Отчёт" onClose={onClose} modal={896} dialogFrom={768}
      footer={(
        <View style={styles.footer}>
          <Button title="Назад" variant="secondary" style={styles.footerButton} onPress={() => setShown(false)} />
          <Button title="Распечатать" fontWeight="600" style={styles.footerButton} disabled={!data} loading={printing} onPress={() => void print()} />
        </View>
      )}>
      <SheetScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {!range ? <Text accessibilityRole="alert" style={[styles.note, styles.noteError]} translate>Начало периода должно быть раньше конца</Text>
          : report.isError ? <Text accessibilityRole="alert" style={[styles.note, styles.noteError]}>{apiError(report.error)}</Text>
            : !data ? <Text style={styles.note} translate>Загрузка…</Text>
              : <ReportBody data={data} busy={report.isFetching} cafeName={cafeName} cashier={cashier} byProduct={form.byProduct}
                stations={stations} wide={wide} />}
      </SheetScrollView>
    </BottomSheet>
  );
}

function ReportBody({ data, busy, cafeName, cashier, byProduct, stations, wide }: {
  data: TerminalReportData; busy: boolean; cafeName: string; cashier: string; byProduct: boolean;
  stations: { id: string; name: string }[]; wide: boolean;
}) {
  const t = useT();
  const { totals, open } = data;
  const withService = reportWithService(data);
  const stationSums = stationTotals(data.stations);
  const cancellations = data.cancellations;
  const summary = reportSummary(totals);
  const products = byProduct ? data.products ?? [] : [];
  // PWA prints a waiter's service under the name on the tape; a phone has no room for a fifth column either.
  const serviceColumn = withService && wide;
  const moneyWidth = wide ? 110 : 78;

  return (
    <View style={[styles.report, busy && styles.busy]}>
      <View>
        <Text style={styles.title}>{reportTitle(data.range, t)}</Text>
        <View style={styles.facts}>
          {cafeName ? <Fact label={t('Заведение')} value={cafeName} /> : null}
          <Fact label={t('Кассир')} value={cashier} />
          <Fact label={t('Начиная с')} value={reportStamp(data.range.from)} />
          <Fact label={t('Заканчивая')} value={reportStamp(reportLastMinute(data.range))} />
        </View>
      </View>

      {byProduct ? (products.length ? <View>
        <TableRow head widths={[56, moneyWidth, moneyWidth]} center={1}
          cells={[t('Наименование'), t('Кол-во'), t('Цена'), t('Итого')]} />
        {products.map((row) => <TableRow key={`${row.name}:${row.price}`} widths={[56, moneyWidth, moneyWidth]} center={1} strongName
          cells={[row.name, String(row.quantity), money(row.price), money(row.amount)]} />)}
      </View> : <Text style={styles.empty} translate>{data.products ? 'За период нет продаж' : 'Сервер пока не отдаёт продажи по товарам'}</Text>) : null}

      <View style={styles.summary}>
        <Leader big label={t('Кол-во заказов')} value={String(totals.checks)} />
        <Leader big label={t('Итого')} value={money(summary.gross)} strong />
        <Leader big label={t('Скидки')} value={money(summary.discount)} indent />
        {summary.refunded > 0 ? <Leader big label={t('Возвраты')} value={money(summary.refunded)} indent /> : null}
        <Leader label={t('С учётом скидок')} value={money(totals.revenue)} total />
      </View>

      <View>
        <Heading>Оплаты</Heading>
        {reportPayments(totals).map(({ label, amount }) => <Leader key={label} label={t(label)} value={money(amount)} />)}
        {totals.checks > 0 ? <Leader label={t('Средний чек')} value={money(averageCheck(totals))} /> : null}
        {totals.service > 0 ? <Leader label={t('Обслуживание')} value={money(totals.service)} /> : null}
        {totals.deliveryFee > 0 ? <Leader label={t('Доставка')} value={money(totals.deliveryFee)} /> : null}
        {data.promotions?.map((row) => <Leader key={row.name} label={`${t('Акция')} «${row.name}» · ${row.checks}`} value={`−${money(row.amount)}`} />)}
      </View>

      <View>
        <Heading>По официантам</Heading>
        {data.waiters.length ? <View>
          <TableRow head widths={serviceColumn ? [52, moneyWidth, moneyWidth, moneyWidth] : [44, moneyWidth, moneyWidth]}
            cells={[t('Официант'), t('Чеков'), t('Сумма'), ...(serviceColumn ? [t('Обсл.')] : []), t('ЗП')]} />
          {data.waiters.map((row) => <TableRow key={row.id} widths={serviceColumn ? [52, moneyWidth, moneyWidth, moneyWidth] : [44, moneyWidth, moneyWidth]}
            note={withService && !serviceColumn ? `${t('Обсл.')}: ${money(row.service ?? 0)}` : undefined}
            cells={[t(row.name), String(row.checks), money(row.amount), ...(serviceColumn ? [money(row.service ?? 0)] : []), money(row.salary)]} />)}
          <TableRow foot widths={serviceColumn ? [52, moneyWidth, moneyWidth, moneyWidth] : [44, moneyWidth, moneyWidth]}
            note={withService && !serviceColumn ? `${t('Обсл.')}: ${money(totals.service)}` : undefined}
            cells={[t('Итого'), String(totals.checks), money(totals.revenue), ...(serviceColumn ? [money(totals.service)] : []), money(totals.salary)]} />
        </View> : <Text style={styles.empty} translate>За период нет закрытых чеков</Text>}
      </View>

      <View>
        <Heading>По типам заказов</Heading>
        {data.kinds.map((row) => <Leader key={row.kind} label={`${t(kindLabel(row.kind))} · ${row.checks}`} value={money(row.amount)} />)}
      </View>

      {data.stations.length > 0 ? <View>
        <Heading>По цехам</Heading>
        {stationDiscounts(data.stations) ? <View>
          <TableRow head widths={[moneyWidth, moneyWidth, moneyWidth]} cells={[t('Цех'), t('Сумма'), t('Скидка'), t('Итого')]} />
          {data.stations.map((row) => <TableRow key={row.station} widths={[moneyWidth, moneyWidth, moneyWidth]}
            cells={[t(stationLabel(row.station, stations)), money(row.gross ?? row.amount), row.discount ? `−${money(row.discount)}` : '—', money(row.amount)]} />)}
          <TableRow foot widths={[moneyWidth, moneyWidth, moneyWidth]}
            cells={[t('Итого'), money(stationSums.gross), `−${money(stationSums.discount)}`, money(stationSums.amount)]} />
        </View> : <>
          {data.stations.map((row) => <Leader key={row.station} label={t(stationLabel(row.station, stations))} value={money(row.amount)} />)}
          <Leader label={t('Итого')} value={money(stationSums.amount)} strong />
        </>}
      </View> : null}

      <View>
        <Heading>Сейчас открыто</Heading>
        {open.orders ? <>
          {openGroups(open).map(({ key, label, group }) => <View key={key} style={styles.group}>
            <View style={styles.groupHead}>
              <View style={[styles.groupDot, key === 'working' && styles.dotWorking, key === 'awaiting' && styles.dotAwaiting]} />
              <Text style={styles.groupTitle} translate>{label}</Text>
            </View>
            {group.orders ? <>
              {group.waiters.map((row) => <Leader key={row.id} label={`${t(row.name)} · ${row.orders}`} value={money(row.amount)} indent />)}
              <Leader label={`${t('Сумма')} · ${group.orders}`} value={money(group.amount)} strong />
            </> : <Text style={styles.empty} translate>Нет</Text>}
          </View>)}
          <Leader label={`${t('Всего открыто')} · ${open.orders}`} value={money(open.amount)} total />
        </> : <Text style={styles.empty} translate>Открытых заказов нет</Text>}
      </View>

      {cancellations ? <View>
        <Heading>{`${t('Отмены')}${cancellations.rows.length > 0 ? ` · ${cancellations.quantity} ${t('шт')} · ${money(cancellations.amount)}` : ''}`}</Heading>
        {cancellations.rows.length ? <View>
          {wide ? <View style={[styles.cancelRow, styles.tableHead]}>
            <Text style={[styles.th, styles.cancelTime, styles.left]}>{t('Время')}</Text>
            <Text style={[styles.th, styles.cancelCheck, styles.left]}>{t('Чек')}</Text>
            <Text style={[styles.th, styles.cancelWaiter, styles.left]}>{t('Официант')}</Text>
            <Text style={[styles.th, styles.cancelDish, styles.left]}>{t('Блюдо')}</Text>
            <Text style={[styles.th, styles.cancelQty]}>{t('Кол-во')}</Text>
            <Text style={[styles.th, styles.cancelSum]}>{t('Сумма')}</Text>
          </View> : null}
          {cancellations.rows.map((row, index) => {
            const time = reportMoment(row.at, data.range);
            const check = `№${displayOrderNumber(row.orderNumber)}`;
            const place = cancellationPlace(row, t);
            const by = row.by && row.by !== row.waiter ? `${t('Отменил')}: ${row.by}` : '';
            return wide ? <View key={`${row.at}:${index}`} style={styles.cancelRow}>
              <Text style={[styles.td, styles.cancelTime, styles.left, styles.secondary]}>{time}</Text>
              <View style={styles.cancelCheck}><Text style={[styles.td, styles.left]}>{check}</Text><Text style={styles.small}>{place}</Text></View>
              <View style={styles.cancelWaiter}><Text style={[styles.td, styles.left]}>{t(row.waiter)}</Text>{by ? <Text style={styles.small}>{by}</Text> : null}</View>
              <View style={styles.cancelDish}><Text style={[styles.td, styles.left]}>{row.name}</Text>{row.reason ? <Text style={styles.small}>{row.reason}</Text> : null}</View>
              <Text style={[styles.td, styles.cancelQty]}>−{row.quantity}</Text>
              <Text style={[styles.td, styles.cancelSum]}>{money(row.amount)}</Text>
            </View> : <View key={`${row.at}:${index}`} style={styles.cancelCard}>
              {/* PWA phone: a card — the dish and its sum on top, where and when below. */}
              <View style={styles.cancelTop}>
                <View style={styles.cancelName}><Text style={[styles.td, styles.left, styles.medium]}>{row.name}</Text>
                  {row.reason ? <Text style={styles.small}>{row.reason}</Text> : null}</View>
                <Text style={styles.td}>−{row.quantity}</Text>
                <Text style={styles.td}>{money(row.amount)}</Text>
              </View>
              <Text style={styles.cancelMeta}>{[time, `${check} ${place}`, t(row.waiter) + (by ? ` ${by}` : '')].join('   ')}</Text>
            </View>;
          })}
          <View style={[styles.cancelRow, styles.cancelFoot]}>
            <Text style={[styles.tf, styles.left, styles.cancelFootLabel]}>{t('Итого')}</Text>
            <Text style={[styles.tf, styles.cancelQty]}>−{cancellations.quantity}</Text>
            <Text style={[styles.tf, styles.cancelSum]}>{money(cancellations.amount)}</Text>
          </View>
        </View> : <Text style={styles.empty} translate>За период отмен нет</Text>}
      </View> : null}
      <Text style={styles.printed}>{t('Составлен')}: {reportStamp(new Date().toISOString())}</Text>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return <View style={styles.fact}><Text style={styles.factLabel}>{label}</Text><Text style={styles.factValue}>{value}</Text></View>;
}

function Heading({ children }: { children: string }) {
  return <Text style={styles.heading} translate>{children}</Text>;
}

/** A figure of the report: its name, a thin line to the value, and the value. */
function Leader({ label, value, strong = false, total = false, indent = false, big = false }: {
  label: string; value: string; strong?: boolean; total?: boolean; indent?: boolean; big?: boolean;
}) {
  const size = total || big ? 18 : 16;
  return (
    <View style={[styles.leader, indent && styles.leaderIndent, total && styles.leaderTotal]}>
      <Text numberOfLines={1} style={[styles.leaderLabel, { fontSize: size }, (strong || total) && styles.leaderStrong]}>{label}</Text>
      <View style={styles.leaderLine} />
      <Text style={[styles.leaderValue, { fontSize: total ? 26 : size }, total && styles.leaderTotalValue]}>{value}</Text>
    </View>
  );
}

/** A row of a report table: the name takes the room that is left, the figures stand in their columns. */
function TableRow({ cells, widths, head = false, foot = false, center, strongName = false, note }: {
  cells: string[]; widths: number[]; head?: boolean; foot?: boolean; center?: number; strongName?: boolean; note?: string;
}) {
  const text: TextStyle = head ? styles.th : foot ? styles.tf : styles.td;
  return (
    <View style={[styles.tableRow, head && styles.tableHead, foot && styles.tableFoot]}>
      <View style={styles.cellName}>
        <Text numberOfLines={head ? 1 : 2} style={[text, styles.left, !head && !foot && !strongName && styles.secondary]}>{cells[0]}</Text>
        {note ? <Text style={styles.small}>{note}</Text> : null}
      </View>
      {cells.slice(1).map((cell, index) => (
        <Text key={index} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
          style={[text, { width: widths[index] }, center === index + 1 && styles.center]}>{cell}</Text>
      ))}
    </View>
  );
}

const numeric = { fontVariant: ['tabular-nums' as const] };

const styles = StyleSheet.create({
  // .terminal-report-form: gap 12, the presets wrap with gap 6.
  form: { gap: 12, paddingVertical: 4 },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
  preset: { flex: 1, minWidth: 0, paddingHorizontal: spacing.xs },
  field: { gap: spacing.sm },
  fieldLabel: { color: colors.textSecondary, fontWeight: '500' },
  inlineField: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  inlineLabel: { flex: 1 },
  footer: { width: '100%', flexDirection: 'row', gap: spacing.sm },
  footerButton: { flex: 1, minWidth: 0, paddingHorizontal: spacing.xs },

  note: { paddingVertical: 28, paddingHorizontal: spacing.md, textAlign: 'center', color: colors.textMuted },
  noteError: { color: colors.danger },
  empty: { paddingVertical: spacing.sm, fontSize: fontSize.sm, color: colors.textMuted },

  // .terminal-report: gap 18, tabular figures.
  content: { paddingVertical: 4 },
  report: { gap: 18 },
  busy: { opacity: 0.55 },
  title: { marginBottom: 14, fontSize: 24, fontWeight: '500', color: colors.textPrimary },
  facts: { gap: 6 },
  fact: { flexDirection: 'row', gap: 16 },
  factLabel: { width: 110, fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  factValue: { flex: 1, fontSize: 15, color: colors.textSecondary },

  heading: {
    marginTop: 10, marginBottom: 4, fontSize: 13, fontWeight: '600', letterSpacing: 0.26,
    textTransform: 'uppercase', color: colors.textMuted,
  },
  summary: { paddingTop: 4 },

  leader: { flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingVertical: 7 },
  leaderIndent: { paddingLeft: 24 },
  leaderTotal: { paddingTop: 10 },
  leaderLabel: { flexShrink: 1, minWidth: 0, color: colors.textSecondary },
  leaderStrong: { color: colors.textPrimary },
  leaderLine: { flexGrow: 1, flexBasis: 24, minWidth: 24, borderBottomWidth: 1, borderBottomColor: colors.border, transform: [{ translateY: -5 }] },
  leaderValue: { flexShrink: 0, fontWeight: '600', color: colors.textPrimary, ...numeric },
  leaderTotalValue: { fontWeight: '700' },

  group: { marginBottom: 6 },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  groupDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.textMuted },
  dotWorking: { backgroundColor: colors.primary },
  dotAwaiting: { backgroundColor: colors.success },
  groupTitle: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },

  tableRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  tableHead: { paddingTop: 0, paddingBottom: 6, borderBottomWidth: 1 },
  tableFoot: { borderBottomWidth: 0 },
  th: { fontSize: 12, fontWeight: '500', textAlign: 'right', color: colors.textMuted },
  td: { fontSize: 15, textAlign: 'right', color: colors.textPrimary, ...numeric },
  tf: { fontSize: 15, fontWeight: '700', textAlign: 'right', color: colors.textPrimary, ...numeric },
  cellName: { flex: 1, minWidth: 0 },
  left: { textAlign: 'left' },
  center: { textAlign: 'center' },
  secondary: { color: colors.textSecondary },
  medium: { fontWeight: '500' },
  small: { marginTop: 2, fontSize: 13, color: colors.textMuted },

  cancelRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  cancelTime: { width: 84 },
  cancelCheck: { width: 110 },
  cancelWaiter: { flex: 1, minWidth: 0 },
  cancelDish: { flex: 1.3, minWidth: 0 },
  cancelQty: { width: 56 },
  cancelSum: { width: 96 },
  cancelCard: { gap: 2, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  cancelTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  cancelName: { flex: 1, minWidth: 0 },
  cancelMeta: { fontSize: 13, color: colors.textSecondary },
  cancelFoot: { borderBottomWidth: 0 },
  cancelFootLabel: { flex: 1 },
  printed: { fontSize: 13, color: colors.textMuted, textAlign: 'right' },
});
