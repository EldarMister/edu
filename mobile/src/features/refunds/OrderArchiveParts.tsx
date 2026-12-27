import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import { reportPeriodRange, type ReportPeriodPreset } from '@/screens/admin/ReportPeriodFilter';
import { Tile } from '@/screens/waiter/pos/PosParts';
import { useOrderArchive, useOrderDetails, type ArchiveFilter, type ArchiveOrder, type ArchivePerson } from '@/services/api/waiter';
import { useLocale } from '@/store/locale';
import { colors, fontSize, spacing } from '@/theme';
import { usePosPalette } from '@/theme/pos';
import { ORDER_STATUS } from '@/theme/status';
import type { Order, ReceiptPrintType } from '@/types';
import { discountLines, displayOrderNumber, orderItemDisplayName, orderPlaceLabel, paymentMethodLabel, taxRateLabel } from '@/utils/format';
import { tableLabel } from '@/utils/floorPlan';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { useTillRefundMode } from './api';
import { OrderRefunds } from './OrderRefunds';
import { isWaiterRefundDay } from './refundRules';
import { TillRefunds } from './TillRefund';

export const ARCHIVE_FILTERS: { value: ArchiveFilter; label: string }[] = [
  { value: 'all', label: 'Все чеки' },
  { value: 'cash', label: 'Наличные' },
  { value: 'card', label: 'Карта' },
  { value: 'qr', label: 'QR-код' },
  { value: 'refunds', label: 'Возвраты' },
];

type ArchiveDetail = Omit<Order, 'payments'> & {
  closedAt?: string | null;
  roundingAmount?: string;
  taxes?: { id: string; name: string; rate: string | number; amount: string }[];
  payments?: { method: Order['paymentMethod'] & string; amount: string; cashier?: { name?: string } | null }[];
};

const amounts = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ZONE = { timeZone: 'Asia/Bishkek' } as const;
const DATES = {
  full: { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', ...ZONE },
  short: { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', ...ZONE },
  time: { hour: '2-digit', minute: '2-digit', ...ZONE },
} satisfies Record<string, Intl.DateTimeFormatOptions>;
const useMoment = () => {
  const locale = useLocale((state) => state.locale) === 'ky' ? 'ky-KG' : 'ru-RU';
  return (iso: string, format: keyof typeof DATES) => new Date(iso).toLocaleString(locale, DATES[format]);
};

export function archiveAmount(value: string | number, currency = true) {
  return amounts.format(Number(value)) + (currency ? ' с' : '');
}
const checkNumber = (value: string) => displayOrderNumber(value).replace(/^(?=\d)/, '№ ');

/** The state of the archive: the filters, the loaded checks and the open one (PWA OrderArchiveParts). */
export function useArchiveState(person: ArchivePerson | null, onPerson: (person: ArchivePerson | null) => void) {
  const [filter, setFilter] = useState<ArchiveFilter>('all');
  const [period, setPeriod] = useState<ReportPeriodPreset>('today');
  const [{ from, to }, setDates] = useState({ from: '', to: '' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const today = warehouseLocalTime().date;
  const range = reportPeriodRange(period, today, from, to);
  const list = useOrderArchive(filter, range, person);
  // A check closed between two pages moves the rest down by one, so the same check may come twice.
  const orders = useMemo(() => [...new Map(list.data?.pages.flatMap((page) => page.items).map((order) => [order.id, order])).values()], [list.data]);
  const firstId = orders[0]?.id;
  // The first check opens by itself and stays open: the next payment at the till must not replace it under the hand.
  useEffect(() => { if (!selectedId && firstId) setSelectedId(firstId); }, [selectedId, firstId]);

  return {
    filter, period, today, range, list, orders, selectedId, person,
    listKey: [filter, range.dateFrom, range.dateTo, person?.kind, person?.id].join(':'),
    open: setSelectedId,
    setFilter: (next: ArchiveFilter) => { setFilter(next); setSelectedId(null); },
    setPeriod: (next: ReportPeriodPreset) => { setPeriod(next); setSelectedId(null); },
    setRange: (nextFrom: string, nextTo: string) => { setDates({ from: nextFrom, to: nextTo }); setPeriod('custom'); setSelectedId(null); },
    setPerson: (next: ArchivePerson | null) => { onPerson(next); setSelectedId(null); },
  };
}
export type ArchiveState = ReturnType<typeof useArchiveState>;

/** What a line of the list says about a check. */
export function useArchiveRow({ range }: Pick<ArchiveState, 'range'>) {
  const t = useT();
  const moment = useMoment();
  const oneDay = !!range.dateFrom && range.dateFrom === range.dateTo;
  return (order: ArchiveOrder) => {
    const refunded = order.paymentStatus === 'refunded' ? 'Возвращён' : Number(order.refundedAmount) > 0 ? 'Частичный возврат' : null;
    const place = order.source === 'delivery' ? t('Доставка') : order.source === 'pickup' ? t('Самовывоз') : tableLabel(order.table, t('Стол'));
    return {
      title: `${checkNumber(order.orderNumber)}, ${place}`,
      amount: archiveAmount(order.finalAmount),
      dishes: order.items.map(orderItemDisplayName).join(', '),
      at: moment(order.closedAt ?? order.createdAt, oneDay ? 'time' : 'short'),
      who: order.waiter?.name ?? order.orderSourceNameSnapshot ?? t(order.source === 'qr' ? 'QR-заказ' : 'Онлайн-заказ'),
      // A paid check needs no word: only what differs from it is named.
      state: refunded ? t(refunded) : order.status === 'paid' ? null : t(ORDER_STATUS[order.status].label),
    };
  };
}

/** The end of the list: loading, the next page, an empty period or an error. */
export function ArchiveListEnd({ archive: { list, orders } }: { archive: Pick<ArchiveState, 'list' | 'orders'> }) {
  const pos = !!usePosPalette();
  const more = () => void (list.isFetchNextPageError || !list.isError ? list.fetchNextPage({ cancelRefetch: false }) : list.refetch());
  const label = list.isError ? 'Повторить' : 'Показать ещё';
  return <>
    {list.isPending ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}
    {!orders.length && list.isSuccess ? <Text style={styles.empty} translate>За выбранный период чеков нет</Text> : null}
    {list.isError ? <Text accessibilityRole="alert" style={styles.error} translate>Не удалось загрузить чеки</Text> : null}
    {list.hasNextPage || list.isError ? pos ? <Tile square kind="dark" disabled={list.isFetching} onPress={more}>{label}</Tile>
      : <Button title={label} size="md" variant="secondary" style={styles.more} disabled={list.isFetching} onPress={more} /> : null}
  </>;
}

/** One check in full. On the wide till it is drawn with its tiles. */
export function ArchiveReceipt({ id, onShowList, onPrint, printing }: {
  id: string;
  onShowList?: () => void;
  onPrint?: (order: { id: string }, type: ReceiptPrintType) => void;
  printing: boolean;
}) {
  const t = useT();
  const c = usePosPalette();
  const pos = !!c;
  const moment = useMoment();
  const [width, setWidth] = useState(0);
  const { canAction } = usePermissions();
  const refundMode = useTillRefundMode();
  const [showRefunds, setShowRefunds] = useState(false);
  const detail = useOrderDetails(id);
  const order = detail.data as ArchiveDetail | undefined;
  const isReceipt = order?.status === 'paid';
  const refunded = Number(order?.refundedAmount ?? 0);
  // The bill of a paid order again: for whoever prints alone, or asks for the whole till. A waiter asks only for the check.
  const printsBill = canAction('printReceipts') || canAction('viewAllOrders');
  // A request is only for today's check, but a return already made there can still be looked at.
  const refundable = !!order && (refundMode === 'manage' || refunded > 0 || isWaiterRefundDay(order));
  const cashiers = Array.from(new Set(order?.payments?.flatMap((payment) => payment.cashier?.name ? [payment.cashier.name] : []) ?? []));
  const items = order?.items.filter((item) => !isReceipt || (item.status !== 'cancelled' && item.status !== 'rejected'));
  const payments = order?.payments?.length
    ? order.payments
    : order?.paymentMethod && isReceipt ? [{ method: order.paymentMethod, amount: order.finalAmount }] : [];
  const facts: [string, string][] = order ? [
    ...(order.waiter ? [['Официант', order.waiter.name] as [string, string]] : []),
    ...(cashiers.length ? [['Кассир', cashiers.join(', ')] as [string, string]] : []),
    ['Открыт', moment(order.createdAt, 'full')],
    ...(order.closedAt ? [['Закрыт', moment(order.closedAt, 'full')] as [string, string]] : []),
    [order.source === 'delivery' || order.source === 'pickup' ? 'Тип заказа' : 'Стол', orderPlaceLabel(order, t)],
    ...(order.orderSourceNameSnapshot ? [['Источник заказа', order.orderSourceNameSnapshot] as [string, string]] : []),
    ...(order.comment ? [['Комментарий', order.comment] as [string, string]] : []),
  ] : [];
  const text = [styles.text, pos && styles.textPos];
  const action = (title: string, primary: boolean, disabled: boolean, onPress: () => void) => pos
    ? <Tile kind={primary ? 'green' : 'plain'} disabled={disabled} onPress={onPress} style={styles.actionPos}>{title}</Tile>
    : <Button title={title} size="md" variant={primary ? 'primary' : 'secondary'} disabled={disabled} onPress={onPress} />;

  return (
    <SheetOrTill pos={pos} onWidth={setWidth}>
      {onShowList ? <Button title="Список чеков" size="md" variant="secondary" style={styles.backToList} onPress={onShowList} /> : null}
      {detail.isPending ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}
      {detail.isError ? (
        <View style={styles.failure}>
          <Text accessibilityRole="alert" style={styles.errorText} translate>Не удалось загрузить заказ</Text>
          {action('Повторить', false, false, () => void detail.refetch())}
        </View>
      ) : null}
      {order ? <>
        <View style={styles.head}>
          <View style={styles.heading}>
            <Text style={[styles.title, pos && styles.titlePos]}>{t(isReceipt ? 'Чек' : 'Заказ')} {checkNumber(order.orderNumber)}</Text>
            {!isReceipt ? <Text style={styles.state} translate>{ORDER_STATUS[order.status].label}</Text> : null}
          </View>
          {isReceipt ? (
            <View style={styles.actions}>
              {onPrint ? action('Печать чека', true, printing, () => onPrint(order, 'receipt')) : null}
              {onPrint && printsBill ? action('Печать счёта', false, printing, () => onPrint(order, 'preliminary')) : null}
              {refundMode ? action('Возврат', false, !refundable, () => setShowRefunds(true)) : null}
            </View>
          ) : null}
          {isReceipt && !refundable && refundMode ? <Text style={styles.late} translate>Возврат можно запросить только по заказам за сегодня</Text> : null}
        </View>
        <View style={[styles.facts, pos && [styles.factsPos, { backgroundColor: c.dark }]]}>
          {facts.map(([label, value]) => <View key={label} style={[styles.fact, pos && width >= 620 && styles.factHalf]}>
            <Text style={[...text, styles.factLabel]} translate>{label}</Text>
            <Text style={[...text, styles.factValue]}>{value}</Text>
          </View>)}
        </View>
        <View style={styles.tableHead}>
          <Text style={[...text, styles.th, styles.nameCol]} translate>Наименование</Text>
          <Text style={[...text, styles.th, styles.numCol]} translate>Кол-во</Text>
          <Text style={[...text, styles.th, styles.numCol]} translate>Цена</Text>
          <Text style={[...text, styles.th, styles.numCol]} translate>Итого</Text>
        </View>
        {items?.map((item) => (
          <View key={item.id} style={styles.tr}>
            <View style={styles.nameCol}>
              <Text style={text}>{orderItemDisplayName(item)}</Text>
              {item.status === 'cancelled' || item.status === 'rejected'
                ? <Text style={styles.small} translate>{item.status === 'cancelled' ? 'Отменено' : 'Отказано'}</Text> : null}
              {item.comment ? <Text style={styles.small}>{item.comment}</Text> : null}
              {item.rejectReason ? <Text style={[styles.small, styles.reject]}>{item.rejectReason}</Text> : null}
              {item.refundedQuantity ? <Text style={styles.small}>{t('Возвращено')} · {item.refundedQuantity} / {item.quantity}</Text> : null}
            </View>
            <Text style={[...text, styles.numCol]}>{item.quantity}</Text>
            <Text style={[...text, styles.numCol]}>{archiveAmount(item.priceSnapshot, false)}</Text>
            <Text style={[...text, styles.numCol]}>{archiveAmount(item.finalPrice, false)}</Text>
          </View>
        ))}
        <View style={styles.totals}>
          <ReceiptLine label={t('Итого')}>{archiveAmount(order.totalAmount)}</ReceiptLine>
          {discountLines(order).map((line, index) => <ReceiptLine key={index} label={line.name ?? t(line.label)}>{archiveAmount(-line.amount)}</ReceiptLine>)}
          {Number(order.serviceChargeAmount) > 0 ? <ReceiptLine label={t('Обслуживание')}>{archiveAmount(order.serviceChargeAmount)}</ReceiptLine> : null}
          {Number(order.deliveryFee) > 0 ? <ReceiptLine label={t('Доставка')}>{archiveAmount(order.deliveryFee ?? 0)}</ReceiptLine> : null}
          {order.packagingCharges?.map((line, index) => <ReceiptLine key={`${line.ingredientId ?? line.name}-${index}`}
            label={`${t('Упаковка')}: ${line.name} × ${Number(line.quantity)}`}>{archiveAmount(line.amount)}</ReceiptLine>)}
          {Number(order.roundingAmount ?? 0) !== 0 ? <ReceiptLine label={t('Округление')}>{archiveAmount(-Number(order.roundingAmount))}</ReceiptLine> : null}
          {order.taxes?.map((tax) => <ReceiptLine key={tax.id}
            label={`${t('В т. ч.')} ${tax.name} (${taxRateLabel(tax.rate)})`}>{archiveAmount(tax.amount)}</ReceiptLine>)}
          <ReceiptLine label={t(isReceipt ? 'Оплачено' : 'К оплате')} strong>{archiveAmount(order.finalAmount)}</ReceiptLine>
          {refunded > 0 ? <>
            <ReceiptLine label={t('Возвращено')}>{archiveAmount(refunded)}</ReceiptLine>
            <ReceiptLine label={t('Оплата после возврата')}>{archiveAmount(Number(order.finalAmount) - refunded)}</ReceiptLine>
          </> : null}
        </View>
        {payments.length > 0 ? (
          <View style={styles.totals}>
            <Text style={styles.paymentsTitle} translate>Оплата</Text>
            {payments.map((payment, index) => <ReceiptLine key={index} label={t(paymentMethodLabel(payment.method))}>{archiveAmount(payment.amount)}</ReceiptLine>)}
          </View>
        ) : null}
        {refundMode && pos ? showRefunds ? <TillRefunds order={order as Order} onClose={() => setShowRefunds(false)} /> : null
          : refundMode ? <BottomSheet visible={showRefunds} onClose={() => setShowRefunds(false)} title="Возврат" modal={448}>
            <OrderRefunds order={order as Order} mode={refundMode} />
          </BottomSheet> : null}
      </> : null}
    </SheetOrTill>
  );
}

/** The phone's check scrolls inside a sheet, the till's on its own panel. */
function SheetOrTill({ pos, onWidth, children }: { pos: boolean; onWidth: (width: number) => void; children: ReactNode }) {
  return pos
    ? <ScrollView style={styles.fill} contentContainerStyle={styles.paper} showsVerticalScrollIndicator={false}
      onLayout={(event) => onWidth(event.nativeEvent.layout.width - 44)}>{children}</ScrollView>
    : <SheetScrollView style={styles.fill} contentContainerStyle={styles.sheet} showsVerticalScrollIndicator={false}>{children}</SheetScrollView>;
}

function ReceiptLine({ label, children, strong = false }: { label: string; children: ReactNode; strong?: boolean }) {
  const pos = !!usePosPalette();
  const text = [styles.text, pos && styles.textPos, strong && (pos ? styles.strongPos : styles.strong)];
  return (
    <View style={styles.line}>
      <Text style={[...text, styles.lineLabel]}>{label}</Text>
      <View style={styles.dots} />
      <Text style={[...text, styles.lineValue]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minHeight: 0 },
  sheet: { padding: spacing.lg },
  // The foot is left free for the radio button, which floats over the corner.
  paper: { paddingTop: 18, paddingHorizontal: 22, paddingBottom: 72 },
  spinner: { padding: 20 },
  empty: { paddingHorizontal: spacing.lg, paddingVertical: 32, textAlign: 'center', fontSize: fontSize.sm, color: colors.textMuted },
  error: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, fontSize: fontSize.sm, color: colors.danger },
  errorText: { fontSize: fontSize.sm, color: colors.danger },
  failure: { alignItems: 'flex-start', gap: spacing.sm },
  more: { marginTop: spacing.sm },
  backToList: { alignSelf: 'flex-start', marginBottom: spacing.md },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  heading: { flexShrink: 1, minWidth: 0 },
  title: { fontSize: 24, fontWeight: '600', color: colors.textPrimary },
  titlePos: { fontSize: 26, fontWeight: '500' },
  state: { marginTop: 4, fontSize: fontSize.sm, color: colors.danger },
  late: { width: '100%', fontSize: fontSize.sm, color: colors.textMuted },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  actionPos: { minWidth: 132 },
  facts: {
    marginVertical: 20, rowGap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: 12,
    backgroundColor: colors.background, paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  factsPos: { flexDirection: 'row', flexWrap: 'wrap', marginVertical: 16, borderWidth: 0, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 12 },
  fact: { flexDirection: 'row', width: '100%', gap: spacing.lg },
  factHalf: { width: '50%', paddingRight: spacing.lg },
  factLabel: { minWidth: 76, color: colors.textMuted },
  factValue: { flex: 1 },
  text: { fontSize: fontSize.sm, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  textPos: { fontSize: 15, lineHeight: 21 },
  tableHead: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: spacing.sm },
  th: { fontWeight: '600', color: colors.textSecondary },
  tr: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: spacing.md },
  nameCol: { width: '46%', paddingRight: spacing.sm },
  numCol: { flex: 1, textAlign: 'right' },
  small: { fontSize: fontSize.xs, color: colors.textMuted },
  reject: { color: colors.danger },
  totals: { gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing.lg },
  paymentsTitle: { marginBottom: spacing.sm, fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  lineLabel: { flexShrink: 1 },
  lineValue: { flexShrink: 0 },
  strong: { fontSize: fontSize.lg, fontWeight: '600' },
  strongPos: { fontSize: 20, lineHeight: 27, fontWeight: '600' },
  dots: { flex: 1, minWidth: 8, marginBottom: 4, borderBottomWidth: 1, borderStyle: 'dotted', borderBottomColor: colors.border },
});
