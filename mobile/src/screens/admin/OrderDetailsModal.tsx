import { View } from '@/components/themed';
import React from 'react';
import { Image, Linking, StyleSheet } from 'react-native';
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
  hallSuffix,
  isSplitPayment,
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

/** PWA lib/format mixedPaymentBreakdown: cash, card and QR parts of a mixed payment. */
function mixedPaymentBreakdown(payments: readonly { method: string; amount: string }[] = []) {
  return ['cash', 'card', 'qr'].flatMap((method) => {
    const parts = payments.filter((payment) => payment.method === method);
    return parts.length ? [{ method, amount: parts.reduce((sum, part) => sum + Number(part.amount), 0) }] : [];
  });
}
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
  const cancel = useCancelOrderItem();
  const push = useNotifications((s) => s.push);
  const { effectiveRole, canSection } = usePermissions();
  const showStockMovements = !readOnly && (effectiveRole === 'ADMIN' || effectiveRole === 'OWNER') && canSection('orders') && canSection('warehouse');
  React.useEffect(() => { setCancelItem(null); }, [order?.id]);
  if (!order) return null;
  const refunded = Number(order.refundedAmount ?? 0);
  const date = new Date(order.createdAt);
  const isDelivery = order.source === 'delivery' || order.source === 'pickup';

  const infoRows: { label: string; value: React.ReactNode }[] = [
    { label: 'Статус', value: <OrderStatusBadges order={order} /> },
    { label: isDelivery ? 'Оформил' : 'Официант', value: <Text style={styles.infoVal}>{order.waiter?.name ?? (isDelivery ? t('Онлайн-заказ') : 'QR menu')}</Text> },
    { label: 'Дата', value: <Text style={styles.infoVal}>{`${date.toLocaleDateString('ru-RU')} ${timeHM(order.createdAt)}`}</Text> },
    { label: 'Сумма', value: <Text style={styles.infoVal}>{money(order.finalAmount)}</Text> },
    { label: isDelivery ? (order.externalOrderId ? 'Внешний заказ' : 'Тип заказа') : 'Стол', value: <Text style={styles.infoVal}>{isDelivery
      ? order.externalOrderId ?? t(order.source === 'pickup' ? 'Самовывоз' : 'Доставка')
      : `${order.table.name || `${t('Стол')} ${order.table.number}`}${hallSuffix(order.table)}`}</Text> },
    { label: 'Оплата', value: <Text style={styles.infoVal}>{order.paymentMethod ? paymentDisplayLabel(order) : '—'}</Text> },
  ];
  if (order.paymentMethod === 'mixed' && !isSplitPayment(order)) {
    infoRows.push(...mixedPaymentBreakdown(order.payments)
      .map(({ method, amount }) => ({ label: paymentMethodLabel(method), value: <Text style={styles.infoVal}>{money(amount)}</Text> })));
  }
  if (isDelivery) {
    infoRows.push(...[{ label: 'Клиент', value: order.deliveryCustomerName ?? '—' }, { label: 'Телефон', value: order.deliveryCustomerPhone ?? '—' },
      { label: order.source === 'pickup' ? 'Время самовывоза' : 'Адрес доставки', value: (order.source === 'pickup' ? order.pickupTime : order.deliveryAddress) ?? '—' }]
      .map((r) => ({ label: r.label, value: <Text style={styles.infoVal}>{r.value}</Text> })));
  }
  const itemCancellationAllowed = allowItemCancellation && order.paymentStatus !== 'paid' && order.paymentStatus !== 'refunded'
    && !['paid', 'cancelled', 'rejected'].includes(order.status);
  async function confirmItemCancellation(reason: string) {
    if (!cancelItem || !order) return;
    try { const updated = await cancel.mutateAsync({ orderId: order.id, itemId: cancelItem.id, reason }); onOrderChange?.(updated); setCancelItem(null); push({ message: 'Блюдо отменено', type: 'success', at: new Date().toISOString() }); }
    catch (error) { push({ message: apiError(error), type: 'error', at: new Date().toISOString() }); }
  }

  return (<>
    <BottomSheet visible={!!order} onClose={onClose} title={`Заказ ${displayOrderNumber(order.orderNumber)}`} maxHeight="90%">
      <SheetScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.md }}>
        {/* Информация */}
        <View>
          <Text style={styles.sectionTitle} translate>Информация</Text>
          <View style={styles.infoBox}>
            {infoRows.map((r, i) => (
              <View key={i} style={[styles.infoRow, i < infoRows.length - 1 && styles.rowBorder]}>
                <Text style={styles.infoLabel} translate>{r.label}</Text>
                <View style={styles.infoValueWrap}>{r.value}</View>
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
                  <Text style={styles.dishPrice}>{money(item.finalPrice)}</Text>
                  <Text style={styles.dishStatus}>{ITEM_STATUS[item.status]}</Text>
                  {itemCancellationAllowed && !['rejected', 'cancelled'].includes(item.status) ? <FastPressable accessibilityLabel={`${t('Отменить блюдо')} ${orderItemDisplayName(item)}`} onPress={() => setCancelItem(item)} hitSlop={6} style={styles.cancelItem}><AdminIcon name="x" size={16} color={colors.textLight} strokeWidth={2} /></FastPressable> : null}
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* Итоги */}
        <View style={styles.totals}>
          <Total label="Итого" value={money(order.totalAmount)} />
          {Number(order.discountAmount) > 0 ? <Total label="Скидка" value={money(order.discountAmount)} /> : null}
          {Number(order.deliveryFee) > 0 && <Total label="Доставка" value={money(order.deliveryFee ?? 0)} />}
          {Number(order.serviceChargeAmount) > 0 ? <Total label="Обслуживание" value={money(order.serviceChargeAmount)} /> : null}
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
  sectionTitle: { fontSize: fontSize.sm, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.sm },
  infoBox: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  infoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: 12 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  infoLabel: { fontSize: fontSize.sm, color: colors.textMuted },
  infoValueWrap: { alignItems: 'flex-end' },
  infoVal: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary, textAlign: 'right' },
  cancelItem: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },

  softBox: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10 },
  softLabel: { fontSize: 11, fontWeight: '500', letterSpacing: 0.5, color: colors.textMuted },
  softRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: 6 },
  softRowLabel: { fontSize: fontSize.sm, color: colors.textSecondary },
  softRowValue: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  commentText: { marginTop: 4, fontSize: fontSize.sm, color: colors.textPrimary },

  dishesHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  dishesCount: { fontSize: fontSize.xs, color: colors.textMuted },
  dishRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: 12 },
  dishName: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textPrimary },
  dishComment: { marginTop: 2, fontSize: fontSize.xs, color: colors.warning },
  dishReject: { marginTop: 2, fontSize: fontSize.xs, color: colors.danger },
  dishRight: { alignItems: 'flex-end', flexShrink: 0 },
  dishPrice: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  dishStatus: { marginTop: 2, fontSize: 11, color: colors.textMuted },

  totals: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md, gap: 6 },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  totalLabel: { fontSize: fontSize.sm, color: colors.textSecondary },
  totalValue: { fontSize: fontSize.sm, color: colors.textSecondary },
  totalStrong: { fontSize: fontSize.md, fontWeight: '700', color: colors.textPrimary },

  fiscalOk: { borderWidth: 1, borderColor: 'rgba(22,163,74,0.3)', backgroundColor: colors.successSoft, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10 },
  fiscalErr: { borderWidth: 1, borderColor: 'rgba(239,68,68,0.3)', backgroundColor: colors.dangerSoft, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10 },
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
