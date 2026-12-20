import { View } from '@/components/themed';
import React from 'react';
import { Image, Linking, StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { OrderStatusBadges } from '@/components/StatusBadge';
import { colors, fontSize, radius, spacing } from '@/theme';
import { apiError } from '@/lib/api';
import { OrderRefunds } from '@/features/refunds/OrderRefunds';
import { useNotifications } from '@/store/notifications';
import {
  displayOrderNumber,
  discountLines,
  hallSuffix,
  isSplitPayment,
  mixedPaymentBreakdown,
  money,
  orderItemDisplayName,
  paymentDisplayLabel,
  paymentMethodLabel,
  timeHM,
} from '@/utils/format';
import { useCancelOrderItem, useRetryFiscal } from '@/services/api/admin';
import { CancelOrderModal } from './CancelOrderModal';
import { OrderStockMovements } from './OrderStockMovements';
import { AdminIcon } from './adminIcons';
import { usePermissions } from '@/hooks/usePermissions';
import { useT } from '@/lib/i18n';
import type { Order, OrderItemStatus } from '@/types';

const ITEM_STATUS: Record<OrderItemStatus, string> = {
  new: 'Новое',
  accepted: 'Принято',
  cooking: 'Готовится',
  ready: 'Готово',
  rejected: 'Отказано',
  served: 'Подано',
  cancelled: 'Отменено',
};

const taxRateLabel = (rate: string | number) => `${Number(rate).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;

/** Подробная карточка заказа (порт PWA OrderDetailsModal). */
export function OrderDetailsModal({ order, onClose, onOrderChange, allowItemCancellation = false, allowRefunds = false, readOnly = false }: {
  order: Order | null;
  onClose: () => void;
  onOrderChange?: (order: Order) => void;
  allowItemCancellation?: boolean;
  allowRefunds?: boolean;
  readOnly?: boolean;
}) {
  const [cancelItem, setCancelItem] = React.useState<Order['items'][number] | null>(null);
  const t = useT();
  // PWA Modal: from 640 px a centred max-w-2xl (672) dialog without the handle; below it, a bottom sheet.
  const dialog = useWindowDimensions().width >= 640;
  const cancel = useCancelOrderItem();
  const push = useNotifications((s) => s.push);
  const { effectiveRole, canSection } = usePermissions();
  const showStockMovements = !readOnly && (effectiveRole === 'ADMIN' || effectiveRole === 'OWNER') && canSection('orders') && canSection('warehouse');
  React.useEffect(() => { setCancelItem(null); }, [order?.id]);
  if (!order) return null;
  const refunded = Number(order.refundedAmount ?? 0);
  const date = new Date(order.createdAt);
  const isDelivery = order.source === 'delivery' || order.source === 'pickup';

  type InfoCell = { label: string; value: React.ReactNode };
  const text = (value: React.ReactNode) => <Text style={styles.infoVal}>{value}</Text>;
  // PWA infoRows: pairs of cells, side by side from 640 px (sm:grid-cols-2), stacked below.
  const infoRows: InfoCell[][] = [
    [
      { label: 'Статус', value: <OrderStatusBadges order={order} /> },
      { label: isDelivery ? 'Оформил' : 'Официант', value: text(order.waiter?.name ?? (isDelivery ? t('Онлайн-заказ') : 'QR menu')) },
    ],
    [
      { label: 'Дата', value: text(`${date.toLocaleDateString('ru-RU')} ${timeHM(order.createdAt)}`) },
      { label: 'Сумма', value: text(money(order.finalAmount)) },
    ],
    [
      { label: isDelivery ? (order.externalOrderId ? 'Внешний заказ' : 'Тип заказа') : 'Стол', value: text(isDelivery
        ? order.externalOrderId ?? t(order.source === 'pickup' ? 'Самовывоз' : 'Доставка')
        : `${order.table.name || `${t('Стол')} ${order.table.number}`}${hallSuffix(order.table)}`) },
      { label: 'Оплата', value: text(order.paymentMethod ? paymentDisplayLabel(order) : '—') },
    ],
  ];
  if (order.paymentMethod === 'mixed' && !isSplitPayment(order)) {
    const breakdown = mixedPaymentBreakdown(order.payments)
      .map(({ method, amount }) => ({ label: paymentMethodLabel(method), value: text(money(amount)) }));
    if (breakdown.length) infoRows.push(breakdown.slice(0, 2));
    if (breakdown.length > 2) infoRows.push(breakdown.slice(2));
  }
  if (isDelivery) {
    infoRows.push(
      [
        { label: 'Клиент', value: text(order.deliveryCustomerName ?? '—') },
        { label: 'Телефон', value: text(order.deliveryCustomerPhone ?? '—') },
      ],
      [{ label: order.source === 'pickup' ? 'Время самовывоза' : 'Адрес доставки', value: text((order.source === 'pickup' ? order.pickupTime : order.deliveryAddress) ?? '—') }],
    );
  }
  const itemCancellationAllowed = allowItemCancellation && order.paymentStatus !== 'paid' && order.paymentStatus !== 'refunded'
    && !['paid', 'cancelled', 'rejected'].includes(order.status);
  async function confirmItemCancellation(reason: string) {
    if (!cancelItem || !order) return;
    try { const updated = await cancel.mutateAsync({ orderId: order.id, itemId: cancelItem.id, reason }); onOrderChange?.(updated); setCancelItem(null); push({ message: 'Блюдо отменено', type: 'danger', at: new Date().toISOString() }); }
    catch (error) { push({ message: apiError(error), type: 'error', at: new Date().toISOString() }); }
  }

  return (<>
    <BottomSheet visible={!!order} onClose={onClose} title={`Заказ ${displayOrderNumber(order.orderNumber)}`} maxHeight="90%"
      presentation={dialog ? 'dialog' : 'bottom'} centerInViewport={dialog} hideHandle={dialog}
      panelStyle={dialog ? { maxWidth: 672, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 } : undefined}>
      <SheetScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.md }}>
        {/* Информация */}
        <View>
          <Text style={styles.sectionTitle} translate>Информация</Text>
          <View style={styles.infoBox}>
            {infoRows.map((pair, i) => (
              <View key={i} style={[dialog && styles.infoPair, i < infoRows.length - 1 && styles.rowBorder]}>
                {pair.map((cell, ci) => (
                  <View key={ci} style={[styles.infoRow, dialog && styles.infoCellHalf,
                    ci === 1 && (dialog ? styles.infoCellSecond : styles.infoCellStacked)]}>
                    <Text style={styles.infoLabel} translate>{cell.label}</Text>
                    <View style={styles.infoValueWrap}>{cell.value}</View>
                  </View>
                ))}
              </View>
            ))}
          </View>
        </View>

        {isSplitPayment(order) && !!order.payments?.length ? (
          <View style={styles.softBox}>
            <Text style={styles.softLabel} translate>ПЛАТЕЖИ</Text>
            {order.payments.map((payment, index) => (
              <View key={index} style={styles.softRow}>
                <Text style={styles.softRowLabel} translate>
                  Платеж {index + 1} — {paymentMethodLabel(payment.method)}
                </Text>
                <Text style={styles.softRowValue}>{money(payment.amount)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {order.comment ? (
          <View style={styles.softBox}>
            <Text style={styles.softLabel} translate>КОММЕНТАРИЙ</Text>
            <Text style={styles.commentText}>{order.comment}</Text>
          </View>
        ) : null}

        {/* Блюда */}
        <View>
          <View style={styles.dishesHead}>
            <Text style={styles.sectionTitle} translate>Блюда</Text>
            <Text style={styles.dishesCount} translate>{order.items.length} поз.</Text>
          </View>
          <View style={styles.infoBox}>
            {order.items.map((item, i) => (
              <View key={item.id} style={[styles.dishRow, i < order.items.length - 1 && styles.rowBorder]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.dishName}>
                    {item.quantity}× {orderItemDisplayName(item)}
                  </Text>
                  {item.refundedQuantity ? <Text style={styles.dishComment} translate>Возвращено · {item.refundedQuantity} / {item.quantity}</Text> : null}
                  {item.comment ? <Text style={styles.dishComment}>{item.comment}</Text> : null}
                  {item.rejectReason ? <Text style={styles.dishReject}>{t(item.status === 'cancelled' ? 'Причина' : 'Отказ')}: {item.rejectReason}</Text> : null}
                </View>
                <View style={styles.dishRight}>
                  {/* PWA: «120 с · Готово» on one line, the cancel cross beside it. */}
                  <Text style={styles.dishPrice} numberOfLines={1}>
                    {money(item.finalPrice)}<Text style={styles.dishStatus} translate>{` · ${ITEM_STATUS[item.status]}`}</Text>
                  </Text>
                  {itemCancellationAllowed && !['rejected', 'cancelled'].includes(item.status) ? <FastPressable accessibilityLabel={`${t('Отменить блюдо')} ${orderItemDisplayName(item)}`} onPress={() => setCancelItem(item)} hitSlop={6} style={styles.cancelItem}><AdminIcon name="x" size={16} color={colors.textLight} strokeWidth={2} /></FastPressable> : null}
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* Итоги */}
        <View style={styles.totals}>
          <Total label="Итого" value={money(order.totalAmount)} />
          {discountLines(order).map(({ name, amount }, index) => <Total key={index} label={name ? `${t('Акция')} «${name}»` : 'Скидка'} value={money(amount)} />)}
          {Number(order.serviceChargeAmount) > 0 ? <Total label="Обслуживание" value={money(order.serviceChargeAmount)} /> : null}
          {Number(order.deliveryFee) > 0 && <Total label="Доставка" value={money(order.deliveryFee ?? 0)} />}
          {order.packagingCharges?.map((line, index) => <Total key={`${line.ingredientId ?? line.name}-${index}`} label={`${t('Упаковка')}: ${line.name} × ${Number(line.quantity)}`} value={money(line.amount)} />)}
          {Number(order.roundingAmount) > 0 ? <Total label="Округление" value={`−${money(order.roundingAmount ?? 0)}`} /> : null}
          {order.taxes?.map((tax) => <Total key={tax.id} label={`${t('В т. ч.')} ${tax.name} (${taxRateLabel(tax.rate)})`} value={money(tax.amount)} />)}
          <Total label={order.status === 'paid' ? 'Оплачено' : 'К оплате'} value={money(order.finalAmount)} strong />
          {refunded > 0 ? (
            <>
              <Total label="Возвращено" value={money(refunded)} />
              <Total label="Оплата после возврата" value={money(Number(order.finalAmount) - refunded)} />
            </>
          ) : null}
        </View>

        {showStockMovements ? <OrderStockMovements key={`stock-${order.id}`} orderId={order.id} /> : null}
        {allowRefunds && order.status === 'paid' ? <OrderRefunds key={order.id} order={order} mode="manage" /> : null}
        <FiscalBlock order={order} readOnly={readOnly} />
      </SheetScrollView>
    </BottomSheet>
    <CancelOrderModal visible={!!cancelItem} title="Отменить блюдо?" confirmLabel="Отменить блюдо" orderLabel={cancelItem ? `${cancelItem.quantity}× ${orderItemDisplayName(cancelItem)} · ${money(cancelItem.finalPrice)}` : ''} submitting={cancel.isPending} onClose={() => setCancelItem(null)} onConfirm={(reason) => void confirmItemCancellation(reason)} />
    </>
  );
}

function FiscalBlock({ order, readOnly }: { order: Order; readOnly: boolean }) {
  const t = useT();
  const retry = useRetryFiscal();
  const push = useNotifications((s) => s.push);
  const hasReceipt = !!order.fiscalReceiptNumber;
  // PWA FiscalBlock: emulated receipts (MOCK-…) are shown as a test receipt without sign and GNS QR.
  const simulated = !!order.fiscalReceiptNumber?.startsWith('MOCK-');
  const hasError = !hasReceipt && !!order.fiscalError;
  if (!hasReceipt && !hasError) return null;

  const onRetry = async () => {
    try {
      const res = await retry.mutateAsync(order.id);
      if (res?.success) push({ message: res.simulated ? 'Эмуляция завершена' : 'Фискальный чек получен', type: 'success', at: new Date().toISOString() });
      else push({ message: res?.error ?? 'ККМ вернул ошибку', type: 'error', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  };

  if (hasReceipt) {
    const qr = simulated ? '' : order.fiscalQrCode ?? '';
    const isImage = qr.startsWith('data:image');
    return (
      <View style={styles.fiscalOk}>
        <View style={[styles.fiscalHeadRow, { justifyContent: 'flex-start' }]}>
          <View style={styles.fiscalOkBadge}>
            <Text style={styles.fiscalOkBadgeText} translate>{simulated ? 'Тестовый чек' : 'Фискальный чек'}</Text>
          </View>
          <Text style={styles.fiscalNumber}>№ {order.fiscalReceiptNumber}</Text>
        </View>
        {!simulated && order.fiscalSign ? <Text style={styles.fiscalSign}>{t('Фискальный признак')}: {order.fiscalSign}</Text> : null}
        {qr ? (
          isImage ? (
            <Image accessibilityLabel="QR ГНС" source={{ uri: qr }} style={styles.fiscalQr} resizeMode="contain" />
          ) : (
            <FastPressable accessibilityRole="link" onPress={() => void Linking.openURL(qr).catch((error) => push({ message: apiError(error), type: 'error', at: new Date().toISOString() }))} style={{ marginTop: 8 }}>
              <Text style={styles.fiscalLink}>{qr}</Text>
            </FastPressable>
          )
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.fiscalErr}>
      <View style={styles.fiscalHeadRow}>
        <View style={styles.fiscalErrBadge}>
          <Text style={styles.fiscalErrBadgeText} translate>Ошибка ККМ</Text>
        </View>
        {!readOnly && <FastPressable onPress={() => void onRetry()} disabled={retry.isPending} style={styles.retryBtn}>
          <Text style={styles.retryText} translate>{retry.isPending ? 'Повтор…' : 'Повторить'}</Text>
        </FastPressable>}
      </View>
      <Text style={styles.fiscalErrText}>{order.fiscalError}</Text>
    </View>
  );
}

function Total({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.totalRow}>
      <Text style={[styles.totalLabel, strong && styles.totalStrong]} translate>{label}</Text>
      <Text style={[styles.totalValue, strong && styles.totalStrong]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary, marginBottom: spacing.sm },
  infoBox: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  infoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: 12 },
  infoPair: { flexDirection: 'row' },
  infoCellHalf: { flex: 1, minWidth: 0 },
  infoCellSecond: { borderLeftWidth: 1, borderLeftColor: colors.border },
  infoCellStacked: { borderTopWidth: 1, borderTopColor: colors.border },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  infoLabel: { fontSize: fontSize.sm, color: colors.textMuted },
  infoValueWrap: { flexShrink: 1, alignItems: 'flex-end' },
  infoVal: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary, textAlign: 'right' },
  cancelItem: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },

  softBox: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 8 },
  softLabel: { fontSize: 11, fontWeight: '500', letterSpacing: 0.5, color: colors.textMuted },
  softRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: 6 },
  softRowLabel: { fontSize: fontSize.sm, color: colors.textSecondary },
  softRowValue: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  commentText: { marginTop: 4, fontSize: fontSize.sm, color: colors.textPrimary },

  dishesHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  dishesCount: { fontSize: fontSize.xs, color: colors.textMuted },
  dishRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: 10 },
  dishName: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  dishComment: { marginTop: 2, fontSize: fontSize.xs, color: colors.warning },
  dishReject: { marginTop: 2, fontSize: fontSize.xs, color: colors.danger },
  dishRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
  dishPrice: { fontSize: fontSize.sm, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  // ml-1.5 text-xs font-medium text-text-muted.
  dishStatus: { fontSize: fontSize.xs, fontWeight: '500', color: colors.textMuted },

  totals: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md, gap: 6 },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  totalLabel: { fontSize: fontSize.sm, color: colors.textSecondary },
  totalValue: { fontSize: fontSize.sm, color: colors.textSecondary },
  totalStrong: { fontSize: fontSize.md, fontWeight: '600', color: colors.textPrimary },

  fiscalOk: { borderWidth: 1, borderColor: 'rgba(22,163,74,0.3)', backgroundColor: 'rgba(22,163,74,0.05)', borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10 },
  fiscalErr: { borderWidth: 1, borderColor: 'rgba(239,68,68,0.3)', backgroundColor: 'rgba(239,68,68,0.05)', borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10 },
  fiscalHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  fiscalOkBadge: { borderRadius: radius.pill, backgroundColor: 'rgba(22,163,74,0.15)', paddingHorizontal: 10, paddingVertical: 2 },
  fiscalOkBadgeText: { fontSize: fontSize.xs, fontWeight: '500', color: colors.success },
  fiscalNumber: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  fiscalSign: { marginTop: 4, fontSize: fontSize.xs, color: colors.textMuted },
  fiscalQr: { marginTop: 8, width: 112, height: 112, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  fiscalLink: { marginTop: 8, fontSize: fontSize.xs, color: colors.primary, textDecorationLine: 'underline' },
  fiscalErrBadge: { borderRadius: radius.pill, backgroundColor: 'rgba(239,68,68,0.15)', paddingHorizontal: 10, paddingVertical: 2 },
  fiscalErrBadgeText: { fontSize: fontSize.xs, fontWeight: '500', color: colors.danger },
  fiscalErrText: { marginTop: 6, fontSize: fontSize.xs, color: colors.danger },
  retryBtn: { borderWidth: 1, borderColor: 'rgba(239,68,68,0.4)', borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 6 },
  retryText: { fontSize: fontSize.xs, fontWeight: '500', color: colors.danger },
});
