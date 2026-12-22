import React, { type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { DateField } from '@/components/DateField';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select, type SelectOption } from '@/components/Select';
import { ActivityIndicator, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import {
  useOrderDetails, useWaiterOrderHistory, type ArchiveFilter, type ArchiveOrder, type CabinetRecentOrder,
} from '@/services/api/waiter';
import { useLocale } from '@/store/locale';
import { colors, fontSize, radius, spacing } from '@/theme';
import { ORDER_STATUS } from '@/theme/status';
import type { Order, OrderStatus } from '@/types';
import { parseIsoDate } from '@/utils/calendarDate';
import { discountLines, displayOrderNumber, hallSuffix, money, orderItemDisplayName, paymentMethodLabel, timeHM } from '@/utils/format';
import { warehouseLocalTime, warehouseReportRange, type WarehousePeriod } from '@/utils/warehouseTiming';
import { OrderRefunds } from './OrderRefunds';
import { refundStatusLabel } from './refundRules';

const FILTERS: { value: ArchiveFilter; label: string }[] = [
  { value: 'all', label: 'Все заказы' },
  { value: 'cash', label: 'Наличные' },
  { value: 'card', label: 'Карта' },
  { value: 'qr', label: 'QR-код' },
  { value: 'refunds', label: 'Возвраты' },
];

// PWA REPORT_PERIODS (+ свой период через календарь).
const PERIODS: SelectOption<WarehousePeriod>[] = [
  { value: 'today', label: 'Сегодня' },
  { value: 'yesterday', label: 'Вчера' },
  { value: 'week', label: 'Последние 7 дней' },
  { value: 'month', label: 'Последние 30 дней' },
  { value: 'currentMonth', label: 'Этот месяц' },
  { value: 'lastMonth', label: 'Прошлый месяц' },
  { value: 'all', label: 'За всё время' },
  { value: 'custom', label: 'Выбрать период' },
];

type ArchiveDetail = Omit<Order, 'payments'> & {
  closedAt?: string | null;
  discountAmount?: string;
  roundingAmount?: string;
  taxes?: { id: string; name: string; rate: string | number; amount: string }[];
  payments?: { method: Order['paymentMethod'] & string; amount: string; cashier?: { name?: string } | null }[];
};

const amountFormat = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function amount(value: string | number, currency = true) {
  return amountFormat.format(Number(value)) + (currency ? ' с' : '');
}
const taxRate = (rate: string | number) => `${Number(rate).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;

function dateTime(iso: string, locale: string) {
  return new Date(iso).toLocaleString(locale === 'ky' ? 'ky-KG' : 'ru-RU', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bishkek',
  });
}

function placeLabel(order: { source?: string; tableNumber?: number }, t: (value: string) => string) {
  return order.source === 'pickup' ? t('Самовывоз') : order.source === 'delivery' ? t('Доставка') : `${t('Стол')} ${order.tableNumber}`;
}

/**
 * Порт PWA WaiterOrderArchive: «История заказов» на весь экран — фильтр оплаты,
 * период (общий календарь), «Новый заказ», список и чек выбранного заказа с печатью и возвратом.
 */
export function WaiterOrderArchive({
  visible, onClose, onNewOrder, canStartOrder, onPrint, printing, titleActions,
}: {
  visible: boolean;
  onClose: () => void;
  onNewOrder: () => void;
  canStartOrder: boolean;
  onPrint?: (order: Order) => void;
  printing: boolean;
  titleActions?: ReactNode;
}) {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const [filter, setFilter] = React.useState<ArchiveFilter>('all');
  const [period, setPeriod] = React.useState<WarehousePeriod>('today');
  const [custom, setCustom] = React.useState(() => {
    const today = warehouseLocalTime().date;
    return { from: today, to: today };
  });
  const range = warehouseReportRange(period, new Date(), custom);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [showMobileReceipt, setShowMobileReceipt] = React.useState(false);
  const history = useWaiterOrderHistory(filter, { dateFrom: range.from, dateTo: range.to }, visible);
  const orders = React.useMemo(() => history.data?.pages.flatMap((page) => page.items) ?? [], [history.data]);
  const selected = orders.find((order) => order.id === selectedId) ?? orders[0];
  const today = warehouseLocalTime().date;

  function resetSelection() {
    setSelectedId(null);
    setShowMobileReceipt(false);
  }

  // PWA: на телефоне фильтры оплаты уходят отдельной строкой под период и «Новый заказ».
  const toolbarActions = (
    <View style={styles.toolbarActions}>
      <Select title="Период" value={period} options={PERIODS} style={styles.period}
        onChange={(value) => { setPeriod(value); resetSelection(); }} />
      <Button title="Новый заказ" size="md" disabled={!canStartOrder} onPress={onNewOrder} />
    </View>
  );

  const header = (
    <View style={styles.header}>
      <Text style={styles.title} numberOfLines={1} translate>История заказов</Text>
      {titleActions}
      <FastPressable onPress={onClose} accessibilityLabel="Закрыть" hitSlop={12} style={styles.close}>
        <PwaIcon name="close" size={22} color={colors.textLight} />
      </FastPressable>
    </View>
  );

  const list = (
    <SheetScrollView key={[filter, range.from, range.to].join(':')} style={wide ? styles.listColumn : styles.flex}
      contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
      {history.isPending ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}
      {!orders.length && history.isSuccess ? (
        <Text style={styles.empty} translate>За выбранный период заказов нет</Text>
      ) : null}
      {orders.map((order) => (
        <ArchiveRow key={order.id} order={order} active={order.id === selected?.id} locale={locale}
          onPress={() => { setSelectedId(order.id); setShowMobileReceipt(true); }} />
      ))}
      {history.isError ? <Text accessibilityRole="alert" style={styles.error} translate>Не удалось загрузить заказы</Text> : null}
      {history.hasNextPage || history.isError ? (
        <Button title={history.isError ? 'Повторить' : 'Показать ещё'} size="md" variant="secondary" style={styles.more}
          disabled={history.isFetching}
          onPress={() => void (history.isFetchNextPageError || !history.isError
            ? history.fetchNextPage({ cancelRefetch: false })
            : history.refetch())} />
      ) : null}
    </SheetScrollView>
  );

  const receipt = selected ? (
    <ArchiveReceipt key={selected.id} id={selected.id} wide={wide} onShowList={() => setShowMobileReceipt(false)}
      onPrint={onPrint} printing={printing} />
  ) : !history.isPending ? (
    <Text style={styles.empty} translate>Здесь откроется выбранный заказ</Text>
  ) : null;

  return (
    <BottomSheet visible={visible} onClose={onClose} fullScreen headerContent={header}
      bodyStyle={styles.body} paddingBottomInset={0}>
      <View style={styles.flex}>
        <View style={styles.toolbar}>
          {wide ? null : toolbarActions}
          <SheetScrollView horizontal showsHorizontalScrollIndicator={false} style={wide ? undefined : styles.filtersRow}
            contentContainerStyle={styles.filters} accessibilityLabel="Способ оплаты">
            {FILTERS.map(({ value, label }) => {
              const active = filter === value;
              return (
                <FastPressable key={value} accessibilityRole="button" accessibilityState={{ selected: active }}
                  onPress={() => { setFilter(value); resetSelection(); }}
                  style={[styles.filter, active && styles.filterActive]}>
                  <Text style={[styles.filterText, active && styles.filterTextActive]} translate>{label}</Text>
                </FastPressable>
              );
            })}
          </SheetScrollView>
          {wide ? toolbarActions : null}
          {period === 'custom' ? (
            <View style={styles.customRange}>
              <DateField label={t('С даты')} value={custom.from} maximumDate={parseIsoDate(custom.to || today) ?? undefined}
                containerStyle={styles.dateField}
                onChangeText={(from) => { setCustom((current) => ({ ...current, from })); resetSelection(); }} />
              <DateField label={t('По дату')} value={custom.to} minimumDate={parseIsoDate(custom.from) ?? undefined}
                maximumDate={parseIsoDate(today) ?? undefined} containerStyle={styles.dateField}
                onChangeText={(to) => { setCustom((current) => ({ ...current, to })); resetSelection(); }} />
            </View>
          ) : null}
        </View>
        {wide ? (
          <View style={styles.columns}>
            {list}
            <View style={styles.receiptColumn}>{receipt}</View>
          </View>
        ) : showMobileReceipt && selected ? receipt : list}
      </View>
    </BottomSheet>
  );
}

function ArchiveRow({ order, active, locale, onPress }: {
  order: ArchiveOrder;
  active: boolean;
  locale: string;
  onPress: () => void;
}) {
  const t = useT();
  const refunded = Number(order.refundedAmount ?? 0);
  const state = order.paymentStatus === 'refunded' ? 'Возвращён'
    : refunded > 0 ? 'Частичный возврат' : ORDER_STATUS[order.status]?.label ?? order.status;
  const preview = order.items?.map((item) => orderItemDisplayName(item)).join(', ');
  return (
    <FastPressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress}
      style={[styles.row, active && styles.rowActive]}>
      <View style={styles.rowTop}>
        <Text style={styles.rowNumber}>{displayOrderNumber(order.orderNumber)}</Text>
        <Text style={styles.rowAmount}>{amount(order.finalAmount)}</Text>
      </View>
      <Text style={styles.rowPreview} numberOfLines={1}>{preview || placeLabel(order, t)}{order.orderSourceNameSnapshot ? ` · ${order.orderSourceNameSnapshot}` : ''}</Text>
      <Text style={styles.rowMeta}>{dateTime(order.closedAt ?? order.createdAt, locale)} · {t(state)}</Text>
    </FastPressable>
  );
}

function ArchiveReceipt({ id, wide, onShowList, onPrint, printing }: {
  id: string;
  wide: boolean;
  onShowList: () => void;
  onPrint?: (order: Order) => void;
  printing: boolean;
}) {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const { canOwnerOperation } = usePermissions();
  const [showRefunds, setShowRefunds] = React.useState(false);
  const detail = useOrderDetails(id);
  const order = detail.data as ArchiveDetail | undefined;
  const isReceipt = order?.status === 'paid';
  const refunded = Number(order?.refundedAmount ?? 0);
  const cashiers = Array.from(new Set(order?.payments?.flatMap((payment) => payment.cashier?.name ? [payment.cashier.name] : []) ?? []));
  const items = order?.items.filter((item) => !isReceipt || (item.status !== 'cancelled' && item.status !== 'rejected'));
  const payments = order?.payments?.length
    ? order.payments
    : order?.paymentMethod && isReceipt ? [{ method: order.paymentMethod, amount: order.finalAmount }] : [];

  return (
    <SheetScrollView style={styles.flex} contentContainerStyle={styles.receipt} showsVerticalScrollIndicator={false}>
      {!wide ? <Button title="Список заказов" size="md" variant="secondary" style={styles.backToList} onPress={onShowList} /> : null}
      {detail.isPending ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}
      {detail.isError ? (
        <View style={{ gap: spacing.sm }}>
          <Text accessibilityRole="alert" style={styles.error} translate>Не удалось загрузить заказ</Text>
          <Button title="Повторить" size="md" variant="secondary" style={styles.more} onPress={() => void detail.refetch()} />
        </View>
      ) : null}
      {order ? <>
        <View style={styles.receiptHead}>
          <View style={{ flexShrink: 1, minWidth: 0 }}>
            <Text style={styles.receiptTitle}>{t(isReceipt ? 'Чек' : 'Заказ')} {displayOrderNumber(order.orderNumber)}</Text>
            <Text style={styles.receiptPlace}>
              {order.source === 'delivery' || order.source === 'pickup'
                ? t(order.source === 'pickup' ? 'Самовывоз' : 'Доставка')
                : `${order.table.name || `${t('Стол')} ${order.table.number}`}${hallSuffix(order.table)}`}
            </Text>
            {order.orderSourceNameSnapshot ? <Text style={styles.receiptPlace}>{t('Источник заказа')} · {order.orderSourceNameSnapshot}</Text> : null}
          </View>
          {isReceipt ? (
            <View style={styles.receiptActions}>
              {onPrint ? <Button title="Печать чека" size="md" disabled={printing} loading={printing} onPress={() => onPrint(order)} /> : null}
              {canOwnerOperation('refunds') ? <Button title="Возврат" size="md" variant="secondary" onPress={() => setShowRefunds(true)} /> : null}
            </View>
          ) : null}
        </View>
        <View style={styles.meta}>
          {cashiers.length > 0 ? <MetaRow label="Кассир" value={cashiers.join(', ')} />
            : order.waiter ? <MetaRow label="Официант" value={order.waiter.name} /> : null}
          <MetaRow label="Открыт" value={dateTime(order.createdAt, locale)} />
          {order.closedAt ? <MetaRow label="Закрыт" value={dateTime(order.closedAt, locale)} /> : null}
        </View>
        {order.comment ? (
          <Text style={styles.comment}><Text style={styles.commentLabel}>{t('Комментарий')} · </Text>{order.comment}</Text>
        ) : null}
        <View style={styles.tableHead}>
          <Text style={[styles.th, styles.nameCol]} translate>Наименование</Text>
          <Text style={[styles.th, styles.numCol]} translate>Кол-во</Text>
          <Text style={[styles.th, styles.numCol]} translate>Цена</Text>
          <Text style={[styles.th, styles.numCol]} translate>Итого</Text>
        </View>
        {items?.map((item) => (
          <View key={item.id} style={styles.tr}>
            <View style={styles.nameCol}>
              <Text style={styles.td}>{orderItemDisplayName(item)}</Text>
              {item.status === 'cancelled' || item.status === 'rejected'
                ? <Text style={styles.small} translate>{item.status === 'cancelled' ? 'Отменено' : 'Отказано'}</Text> : null}
              {item.comment ? <Text style={styles.small}>{item.comment}</Text> : null}
              {item.rejectReason ? <Text style={[styles.small, { color: colors.danger }]}>{item.rejectReason}</Text> : null}
              {item.refundedQuantity ? <Text style={styles.small}>{t('Возвращено')} · {item.refundedQuantity} / {item.quantity}</Text> : null}
            </View>
            <Text style={[styles.td, styles.numCol]}>{item.quantity}</Text>
            <Text style={[styles.td, styles.numCol]}>{amount(item.priceSnapshot, false)}</Text>
            <Text style={[styles.td, styles.numCol]}>{amount(item.finalPrice, false)}</Text>
          </View>
        ))}
        <View style={styles.totals}>
          <ReceiptLine label={t('Итого')}>{amount(order.totalAmount)}</ReceiptLine>
          {discountLines(order).map((line, index) => <ReceiptLine key={index} label={line.name ?? t('Скидка')}>{amount(-line.amount)}</ReceiptLine>)}
          {Number(order.serviceChargeAmount) > 0 ? <ReceiptLine label={t('Обслуживание')}>{amount(order.serviceChargeAmount)}</ReceiptLine> : null}
          {Number(order.deliveryFee) > 0 ? <ReceiptLine label={t('Доставка')}>{amount(order.deliveryFee ?? 0)}</ReceiptLine> : null}
          {order.packagingCharges?.map((line, index) => <ReceiptLine key={`${line.ingredientId ?? line.name}-${index}`} label={`${t('Упаковка')}: ${line.name} × ${Number(line.quantity)}`}>{amount(line.amount)}</ReceiptLine>)}
          {Number(order.roundingAmount ?? 0) !== 0 ? <ReceiptLine label={t('Округление')}>{amount(-Number(order.roundingAmount))}</ReceiptLine> : null}
          {order.taxes?.map((tax) => (
            <ReceiptLine key={tax.id} label={`${t('В т. ч.')} ${tax.name} (${taxRate(tax.rate)})`}>{amount(tax.amount)}</ReceiptLine>
          ))}
          <ReceiptLine label={t(isReceipt ? 'Оплачено' : 'К оплате')} strong>{amount(order.finalAmount)}</ReceiptLine>
          {refunded > 0 ? <>
            <ReceiptLine label={t('Возвращено')}>{amount(refunded)}</ReceiptLine>
            <ReceiptLine label={t('Оплата после возврата')}>{amount(Number(order.finalAmount) - refunded)}</ReceiptLine>
          </> : null}
        </View>
        {payments.length > 0 ? (
          <View style={styles.totals}>
            <Text style={styles.paymentsTitle} translate>Оплата</Text>
            {payments.map((payment, index) => (
              <ReceiptLine key={index} label={t(paymentMethodLabel(payment.method))}>{amount(payment.amount)}</ReceiptLine>
            ))}
          </View>
        ) : null}
        <BottomSheet visible={showRefunds} onClose={() => setShowRefunds(false)} title="Возврат" modal={448}>
          <OrderRefunds order={order} mode="request" />
        </BottomSheet>
      </> : null}
    </SheetScrollView>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metaRow}>
      <Text style={styles.metaLabel} translate>{label}</Text>
      <Text style={styles.metaValue}>{value}</Text>
    </View>
  );
}

function ReceiptLine({ label, children, strong = false }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <Text style={[styles.lineText, strong && styles.lineStrong]}>{label}</Text>
      <View style={styles.dots} />
      <Text style={[styles.lineText, styles.lineValue, strong && styles.lineStrong]}>{children}</Text>
    </View>
  );
}

/** Строка заказа в «Последних заказах» личного кабинета (PWA WaiterCabinet RecentOrderRow). */
export function CabinetOrderRow({ order, last = false, onPress }: { order: CabinetRecentOrder; last?: boolean; onPress: () => void }) {
  const t = useT();
  // w-11 sm:w-14.
  const wide = useWindowDimensions().width >= 640;
  return (
    <FastPressable accessibilityRole="button" onPress={onPress} style={[styles.cabinetOrderRow, last && { borderBottomWidth: 0 }]}>
      <Text style={[styles.cabinetOrderNo, wide && { width: 56 }]} numberOfLines={1}>
        {displayOrderNumber(order.orderNumber)}
      </Text>
      <Text style={styles.cabinetOrderTable} numberOfLines={1}>
        {placeLabel(order, t)}
      </Text>
      <Text style={styles.cabinetOrderTime}>{timeHM(order.createdAt)}</Text>
      <Text style={styles.cabinetOrderAmount} numberOfLines={1}>
        {money(order.finalAmount)}
      </Text>
      <CabinetStatusBadge status={order.status} refundLabel={refundStatusLabel(order)} />
      <PwaIcon name="chevronRight" size={14} color={colors.textLight} strokeWidth={2} />
    </FastPressable>
  );
}

function CabinetStatusBadge({ status, refundLabel }: { status: OrderStatus; refundLabel?: string }) {
  const meta = refundLabel ? { label: refundLabel, bg: colors.warningSoft, fg: colors.warning } : cabinetStatusMeta(status);
  return (
    <View style={[styles.cabinetStatusBadge, { backgroundColor: meta.bg }]}>
      <Text style={[styles.cabinetStatusText, { color: meta.fg }]} translate>{meta.label}</Text>
    </View>
  );
}

function cabinetStatusMeta(status: OrderStatus) {
  if (status === 'paid') return { label: 'Оплачен', bg: colors.successSoft, fg: colors.success };
  if (status === 'cancelled') return { label: 'Отменён', bg: colors.dangerSoft, fg: colors.danger };
  if (status === 'rejected') return { label: 'Отказан', bg: colors.dangerSoft, fg: colors.danger };
  return { label: ORDER_STATUS[status]?.label ?? status, bg: colors.slate100, fg: colors.textMuted };
}

const styles = StyleSheet.create({
  flex: { flex: 1, minHeight: 0 },
  body: { paddingHorizontal: 0, paddingVertical: 0, flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: 20, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  title: { flex: 1, fontSize: fontSize.lg, fontWeight: '600', color: colors.textPrimary },
  close: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  toolbar: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.white,
    paddingHorizontal: spacing.md, paddingVertical: spacing.md,
  },
  filtersRow: { width: '100%' },
  filters: { gap: 4 },
  filter: { minHeight: 40, justifyContent: 'center', borderRadius: radius.sm, paddingHorizontal: spacing.md },
  filterActive: { backgroundColor: colors.primarySoft },
  filterText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  filterTextActive: { color: colors.primary },
  toolbarActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexGrow: 1, justifyContent: 'flex-end' },
  period: { minWidth: 150, flexShrink: 1 },
  customRange: { flexDirection: 'row', gap: spacing.sm, width: '100%' },
  dateField: { flex: 1 },
  columns: { flex: 1, flexDirection: 'row', minHeight: 0 },
  listColumn: { width: '26%', minWidth: 240, borderRightWidth: 1, borderRightColor: colors.border, backgroundColor: colors.background },
  receiptColumn: { flex: 1, minWidth: 0 },
  listContent: { gap: 4, padding: spacing.sm, backgroundColor: colors.background, flexGrow: 1 },
  spinner: { padding: 20 },
  empty: { paddingHorizontal: spacing.lg, paddingVertical: 32, textAlign: 'center', fontSize: fontSize.sm, color: colors.textMuted },
  error: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, fontSize: fontSize.sm, color: colors.danger },
  more: { marginTop: spacing.sm },
  row: { borderWidth: 1, borderColor: 'transparent', borderRadius: 12, padding: spacing.md, gap: 4 },
  rowActive: { borderColor: 'rgba(0,91,255,0.3)', backgroundColor: colors.white },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  rowNumber: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  rowAmount: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  rowPreview: { fontSize: fontSize.sm, color: colors.textSecondary },
  rowMeta: { fontSize: fontSize.xs, color: colors.textMuted },
  receipt: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg },
  backToList: { alignSelf: 'flex-start', marginBottom: spacing.md },
  receiptHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  receiptTitle: { fontSize: 24, fontWeight: '600', color: colors.textPrimary },
  receiptPlace: { marginTop: 4, fontSize: fontSize.sm, color: colors.textMuted },
  receiptActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  meta: {
    marginVertical: 20, gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: 12,
    backgroundColor: colors.background, paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  metaRow: { flexDirection: 'row', gap: spacing.lg },
  metaLabel: { minWidth: 72, fontSize: fontSize.sm, color: colors.textMuted },
  metaValue: { flex: 1, fontSize: fontSize.sm, color: colors.textPrimary },
  comment: { marginBottom: spacing.lg, fontSize: fontSize.sm, color: colors.textPrimary },
  commentLabel: { color: colors.textMuted },
  tableHead: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: spacing.sm },
  th: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textSecondary },
  tr: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: spacing.md },
  nameCol: { width: '46%', paddingRight: spacing.sm },
  numCol: { flex: 1, textAlign: 'right' },
  td: { fontSize: fontSize.sm, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  small: { fontSize: fontSize.xs, color: colors.textMuted },
  totals: { gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing.lg },
  paymentsTitle: { marginBottom: spacing.sm, fontSize: fontSize.base, fontWeight: '600', color: colors.textPrimary },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  lineText: { fontSize: fontSize.sm, color: colors.textPrimary },
  lineValue: { flexShrink: 0, fontVariant: ['tabular-nums'] },
  lineStrong: { fontSize: fontSize.lg, fontWeight: '600' },
  dots: { flex: 1, minWidth: 8, marginBottom: 4, borderBottomWidth: 1, borderStyle: 'dotted', borderBottomColor: colors.border },
  cabinetOrderRow: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: 10,
  },
  cabinetOrderNo: { width: 44, fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  cabinetOrderTable: { flexShrink: 1, fontSize: fontSize.sm, color: colors.textMuted },
  cabinetOrderTime: { flexShrink: 0, fontSize: fontSize.sm, color: colors.textLight },
  cabinetOrderAmount: {
    flex: 1,
    minWidth: 58,
    textAlign: 'right',
    fontSize: fontSize.sm,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  cabinetStatusBadge: { flexShrink: 1, borderRadius: 6, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  cabinetStatusText: { fontSize: 11, lineHeight: 20, fontWeight: '500' },
});
