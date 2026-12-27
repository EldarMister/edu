import React, { useRef, useState } from 'react';
import { Keyboard, StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { Button, Field } from '@/components/ui';
import { parseMoney } from '@/features/finance/format';
import { apiError } from '@/lib/api';
import type { Purchase } from '@/services/api/warehouse';
import { useReconcilePurchase } from '@/services/api/warehousePurchasing';
import { useNotifications } from '@/store/notifications';
import { colors, spacing } from '@/theme';
import { balanceMoney } from '@/utils/warehouseBalance';
import { warehouseTimeDisplay } from '@/utils/warehouseTiming';

/** PWA PurchaseSettlementPanel: reconciling an untracked supply and the history of its payments; the payments themselves are form rows. */
export function WarehousePurchaseSettlement({ purchase, canReconcile, onReconciled }: {
  purchase: Purchase;
  canReconcile: boolean;
  onReconciled: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const historical = purchase.payments?.filter((payment) => payment.reversedAt || payment.note) ?? [];
  const { reconciliation } = purchase;
  return <>
    {purchase.paymentStatus === 'untracked' ? <View style={styles.group}>
      <Text style={styles.muted} translate>По этой поставке нет подтверждённых данных об оплате.</Text>
      {canReconcile ? <FastPressable accessibilityRole="button" style={styles.add} onPress={() => setOpen(true)}>
        <Text style={styles.link} translate>Сверить оплату</Text>
      </FastPressable> : null}
    </View> : null}
    {purchase.returnedAmount ? <Text style={styles.muted}><Text translate>Возвращено поставщику на</Text> {balanceMoney(purchase.returnedAmount)}
      {purchase.creditAmount ? <>. <Text translate>Поставщик должен вам</Text> {balanceMoney(purchase.creditAmount)}</> : null}</Text> : null}
    {reconciliation ? <Text style={styles.small}><Text translate>Сверка</Text> {warehouseTimeDisplay(reconciliation.createdAt)} · {balanceMoney(reconciliation.paidAmount)}
      {' · '}{reconciliation.description}{reconciliation.userName ? ' · ' + reconciliation.userName : ''}</Text> : null}
    {historical.length ? <View style={styles.group}>
      <FastPressable accessibilityRole="button" accessibilityState={{ expanded: historyOpen }} style={styles.toggle} onPress={() => setHistoryOpen(!historyOpen)}>
        <Text style={styles.link} translate>История платежей</Text>
        <View style={historyOpen && styles.flipped}><PwaIcon name="chevronDown" size={14} color={colors.primary} /></View>
      </FastPressable>
      {historyOpen ? historical.map((payment) => <View key={payment.id}>
        <Text style={styles.small}>{warehouseTimeDisplay(payment.occurredAt)} · {payment.accountName} · {balanceMoney(payment.amount)}
          {payment.actorName ? ' · ' + payment.actorName : ''}</Text>
        {payment.note ? <Text style={styles.small}>{payment.note}</Text> : null}
        {payment.reversedAt ? <Text style={styles.small}><Text translate>Отменён</Text> {warehouseTimeDisplay(payment.reversedAt)}
          {payment.reversalReason ? ' · ' + payment.reversalReason : ''}</Text> : null}
      </View>) : null}
    </View> : null}
    {open ? <ReconcileDialog purchase={purchase} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onReconciled(); }} /> : null}
  </>;
}

function ReconcileDialog({ purchase, onClose, onSaved }: { purchase: Purchase; onClose: () => void; onSaved: () => void }) {
  const wide = useWindowDimensions().width >= 640;
  const submitting = useRef(false);
  const [paid, setPaid] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const dirty = !!paid || !!reason;
  const { markSaved } = useEditorDirty(dirty);
  const reconcile = useReconcilePurchase(purchase.id);
  const notify = useNotifications((state) => state.push);
  const pending = reconcile.isPending;

  function canClose() {
    if (pending || submitting.current) return false;
    if (!dirty) return true;
    Keyboard.dismiss();
    setConfirmDiscard(!confirmDiscard);
    return false;
  }
  async function submit() {
    if (pending || submitting.current) return;
    setError('');
    const amount = parseMoney(paid);
    if (amount == null || amount < 0 || Math.round(amount * 100) > Math.round(purchase.totalAmount * 100) || !reason.trim()) {
      setError('Проверьте сумму и основание сверки.');
      return;
    }
    submitting.current = true;
    try {
      await reconcile.mutateAsync({ paidAmount: amount, reason: reason.trim() });
      notify({ type: 'success', at: new Date().toISOString(), message: 'Оплата сверена' });
      markSaved();
      onSaved();
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      submitting.current = false;
    }
  }

  return <BottomSheet visible title="Сверка оплаты" presentation={wide ? 'dialog' : 'bottom'} centerInViewport={wide} hideHandle={wide} onClose={onClose}
    canClose={canClose} overlay={confirmDiscard ? <View style={styles.confirmOverlay} accessibilityViewIsModal
      onAccessibilityEscape={() => setConfirmDiscard(false)}>
      <View style={styles.confirmCard}>
        <Text style={styles.title} accessibilityRole="header" translate>Закрыть форму и отменить изменения?</Text>
        <View style={styles.footer}>
          <Button title="Продолжить" size="md" variant="secondary" onPress={() => setConfirmDiscard(false)} />
          <Button title="Закрыть" size="md" variant="danger" onPress={() => { markSaved(); onClose(); }} />
        </View>
      </View>
    </View> : null}
    maxHeight="92%" dismissible={!pending}
    panelStyle={wide ? { maxWidth: 448, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 } : undefined}
    footer={<View style={styles.footer}>
      <Button title="Закрыть" size="md" variant="secondary" disabled={pending} onPress={() => { if (canClose()) onClose(); }} />
      <Button title={pending ? 'Сохранение…' : 'Сохранить'} size="md" disabled={pending} onPress={() => void submit()} />
    </View>}>
    <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
      <Text style={styles.value} translate>Укажите, сколько уже оплатили по документам. Сверка фиксирует историю оплаты без движения денег по счетам.</Text>
      <Field label="Подтверждённая сумма, сом" keyboardType="decimal-pad" value={paid} editable={!pending} onChangeText={setPaid} />
      <Field label="Основание сверки" multiline maxLength={500} value={reason} editable={!pending} style={styles.note} onChangeText={setReason} />
      {error ? <Text accessibilityRole="alert" style={styles.danger} translate>{error}</Text> : null}
    </SheetScrollView>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  title: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  value: { fontSize: 14, color: colors.textPrimary },
  muted: { fontSize: 13, color: colors.textMuted },
  small: { fontSize: 12, color: colors.textMuted },
  danger: { fontSize: 14, color: colors.danger },
  link: { fontSize: 14, color: colors.primary },
  add: { minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 6, backgroundColor: colors.background },
  toggle: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 4 },
  flipped: { transform: [{ rotate: '180deg' }] },
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
  confirmOverlay: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center', padding: spacing.md,
    backgroundColor: 'rgba(0, 0, 0, 0.28)' },
  confirmCard: { width: '100%', maxWidth: 448, padding: spacing.md, gap: spacing.md, borderRadius: 16, backgroundColor: colors.card },
  body: { gap: spacing.sm },
  note: { minHeight: 80, textAlignVertical: 'top' },
});
