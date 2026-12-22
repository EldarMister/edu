import React from 'react';
import { Image, StyleSheet } from 'react-native';
import { isAxiosError } from 'axios';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { SheetPortal } from '@/components/SheetPortal';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useCallAdministrator, useCancelOrder } from '@/services/api/waiter';
import { usePublicSettings } from '@/services/api/settings';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { colors, fontSize, spacing } from '@/theme';
import type { Order } from '@/types';
import { displayOrderNumber } from '@/utils/format';
import { InsufficientPermissionsSheet } from './InsufficientPermissionsSheet';
import { canWaiterCancelOrder, orderLocation } from './orderRules';

/** Кастомная PNG-иконка отмены действия (красный круг) — как на PWA. */
const UNDO_ACTION_ICON = require('../../../assets/undo-action-icon.png');

const CANCEL_UNDO_SECONDS = 6;
const CANCEL_REASONS = ['Клиент передумал', 'Ошибка официанта', 'Другое'] as const;
const DEFAULT_CANCEL_REASON = CANCEL_REASONS[0];

type PendingCancel = { order: Order; reason: string; deadline: number };

/**
 * PWA requestOrderCancellation: «Отменить заказ» of the orders list and of the cash desk. The reason is asked first, then
 * the order can be taken back for a few seconds; without the right the administrator is called.
 */
export function useOrderCancellation(onConfirmed?: () => void) {
  const t = useT();
  const policies = usePublicSettings().data?.waiterOrderPermissions;
  const owner = useAuth((state) => state.user?.role === 'OWNER');
  const canCancelOrder = usePermissions().canOwnerOperation('cancelOrders');
  const push = useNotifications((s) => s.push);
  const cancel = useCancelOrder();
  const administratorCall = useCallAdministrator();
  const [cancelTarget, setCancelTarget] = React.useState<Order | null>(null);
  const [administratorTarget, setAdministratorTarget] = React.useState<Order | null>(null);
  const [cancelReason, setCancelReason] = React.useState<string>(DEFAULT_CANCEL_REASON);
  const [cancelOther, setCancelOther] = React.useState('');
  const [pendingCancel, setPendingCancel] = React.useState<PendingCancel | null>(null);
  const [now, setNow] = React.useState(Date.now());

  const commitCancel = React.useCallback((pending: PendingCancel) => {
    setPendingCancel((current) => (
      current?.order.id === pending.order.id && current.deadline === pending.deadline ? null : current
    ));
    cancel.mutate(
      { orderId: pending.order.id, reason: pending.reason || undefined },
      {
        onSuccess: () => push({ message: 'Заказ отменён', type: 'danger', at: new Date().toISOString() }),
        onError: (e: unknown) => {
          if (isAxiosError(e) && e.response?.status === 403) setAdministratorTarget(pending.order);
          else push({ message: apiError(e), type: 'error', at: new Date().toISOString() });
        },
      },
    );
  }, [cancel, push]);

  React.useEffect(() => {
    if (!pendingCancel) return undefined;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 250);
    const timeout = setTimeout(() => commitCancel(pendingCancel), Math.max(0, pendingCancel.deadline - Date.now()));
    return () => {
      clearInterval(tick);
      clearTimeout(timeout);
    };
  }, [commitCancel, pendingCancel]);

  const requestCancelOrder = React.useCallback((order: Order) => {
    // PWA requestOrderCancellation: без права отмены — экран «Недостаточно прав».
    if (!canCancelOrder || (!owner && !canWaiterCancelOrder(order, policies))) {
      setAdministratorTarget(order);
      return;
    }
    setCancelReason(DEFAULT_CANCEL_REASON);
    setCancelOther('');
    setCancelTarget(order);
  }, [canCancelOrder, owner, policies]);

  const confirmCancelOrder = React.useCallback(() => {
    if (!cancelTarget) return;
    if (pendingCancel) commitCancel(pendingCancel);
    const finalReason = cancelReason === 'Другое' ? cancelOther.trim() || 'Другое' : cancelReason;
    setPendingCancel({
      order: cancelTarget,
      reason: finalReason,
      deadline: Date.now() + CANCEL_UNDO_SECONDS * 1000,
    });
    setCancelTarget(null);
    setCancelReason(DEFAULT_CANCEL_REASON);
    setCancelOther('');
    onConfirmed?.();
  }, [cancelOther, cancelReason, cancelTarget, commitCancel, onConfirmed, pendingCancel]);

  const undoCancel = React.useCallback(() => {
    setPendingCancel(null);
    push({ message: 'Отмена заказа отменена', type: 'info', at: new Date().toISOString() });
  }, [push]);

  const node = <>
      {/* PWA pendingCancel: the countdown stays above every tab until the cancellation is sent. */}
      {pendingCancel ? <SheetPortal>
        <View pointerEvents="box-none" style={styles.undoOuter}>
          <View style={styles.undoCard}>
            <Image source={UNDO_ACTION_ICON} style={styles.undoIcon} resizeMode="contain" />

            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.undoTitle} numberOfLines={1}>
                {displayOrderNumber(pendingCancel.order.orderNumber)} · {orderLocation(pendingCancel.order, t)} — {t('отмена заказа')}
              </Text>
              <Text style={styles.undoSub} translate>
                Отменится через{' '}
                <Text style={styles.undoSeconds} translate>
                  {String(Math.max(0, Math.ceil((pendingCancel.deadline - now) / 1000))).padStart(2, '0')} сек
                </Text>
              </Text>
            </View>
            <FastPressable onPress={undoCancel} style={styles.undoBtn}>
              <Text style={styles.undoBtnText} translate>Вернуть</Text>
            </FastPressable>
          </View>
        </View>
      </SheetPortal> : null}
      <CancelOrderSheet
        order={cancelTarget}
        reason={cancelReason}
        other={cancelOther}
        submitting={cancel.isPending}
        onReasonChange={setCancelReason}
        onOtherChange={setCancelOther}
        onClose={() => setCancelTarget(null)}
        onConfirm={confirmCancelOrder}
      />
      <InsufficientPermissionsSheet visible={!!administratorTarget} pending={administratorCall.isPending}
        onClose={() => setAdministratorTarget(null)} onCall={() => {
          if (!administratorTarget) return;
          administratorCall.mutate(administratorTarget.id, {
            onSuccess: () => {
              setAdministratorTarget(null);
              push({ message: 'Администратор вызван', type: 'success', at: new Date().toISOString() });
            },
            onError: (e) => push({ message: apiError(e), type: 'error', at: new Date().toISOString() }),
          });
        }} />
  </>;

  return { requestCancelOrder, node };
}

function CancelOrderSheet({
  order,
  reason,
  other,
  submitting,
  onReasonChange,
  onOtherChange,
  onClose,
  onConfirm,
}: {
  order: Order | null;
  reason: string;
  other: string;
  submitting: boolean;
  onReasonChange: (value: string) => void;
  onOtherChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const t = useT();
  return (
    <BottomSheet
      visible={!!order}
      onClose={onClose}
      title="Отменить заказ?"
      panelStyle={{ maxWidth: 448 }}
      footer={
        <View style={styles.cancelFooter}>
          <Button title="Назад" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
          <Button title="Отменить заказ" variant="danger" fontWeight="600" loading={submitting} onPress={onConfirm} style={{ flex: 1 }} />
        </View>
      }
    >
      {order ? (
        <>
          <Text style={styles.cancelText}>
            {displayOrderNumber(order.orderNumber)} · {orderLocation(order, t)}
          </Text>
          <Text style={styles.cancelHint} translate>Заказ ещё не принят кухней, поэтому он будет отменён сразу.</Text>
        </>
      ) : null}
      <Text style={styles.cancelReasonTitle} translate>Причина</Text>
      <View style={styles.cancelReasonList}>
        {CANCEL_REASONS.map((item) => {
          const active = reason === item;
          return (
            <FastPressable
              key={item}
              onPress={() => onReasonChange(item)}
              style={[styles.cancelReasonRow, active && styles.cancelReasonRowActive]}
            >
              <View style={[styles.cancelRadio, active && styles.cancelRadioActive]}>
                {active ? <View style={styles.cancelRadioDot} /> : null}
              </View>
              <Text style={[styles.cancelReasonText, active && styles.cancelReasonTextActive]} translate>{item}</Text>
            </FastPressable>
          );
        })}
      </View>
      {reason === 'Другое' ? (
        <TextInput
          value={other}
          onChangeText={onOtherChange}
          autoFocus
          placeholder="Укажите причину"
          placeholderTextColor={colors.textLight}
          style={styles.cancelInput}
        />
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  undoOuter: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.lg,
    alignItems: 'center',
  },
  undoCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  undoIcon: {
    width: 48,
    height: 48,
  },
  undoTitle: { fontSize: fontSize.base, fontWeight: '700', color: colors.textPrimary },
  undoSub: { marginTop: 2, fontSize: fontSize.sm, color: colors.textMuted },
  undoSeconds: { fontWeight: '600', color: colors.danger },
  undoBtn: {
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  undoBtnText: { color: colors.primary, fontSize: fontSize.sm, fontWeight: '700' },
  cancelFooter: { flexDirection: 'row', gap: spacing.sm },
  // PWA CancelOrderModal: order line mb-1 text-sm muted, hint mb-4 text-sm secondary, «Причина» mb-2 font-medium.
  cancelText: { marginBottom: 4, fontSize: fontSize.sm, color: colors.textMuted },
  cancelHint: { fontSize: fontSize.sm, color: colors.textSecondary },
  cancelReasonTitle: { marginTop: 16, marginBottom: spacing.sm, fontSize: fontSize.sm, fontWeight: '500', color: colors.textSecondary },
  cancelReasonList: { gap: spacing.sm },
  cancelReasonRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  cancelReasonRowActive: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  cancelRadio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.slate300,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelRadioActive: { borderColor: colors.primary },
  cancelRadioDot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: colors.primary },
  cancelReasonText: { fontSize: fontSize.base, color: colors.textSecondary },
  cancelReasonTextActive: { color: colors.textPrimary },
  cancelInput: {
    height: 44,
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    fontSize: fontSize.base,
    color: colors.textPrimary,
  },
});
