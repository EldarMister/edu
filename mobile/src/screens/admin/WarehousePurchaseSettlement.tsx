import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { ActivityIndicator, View } from '@/components/themed';
import { Alert, Text } from '@/components/typography';
import { Button, Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import type { Purchase } from '@/services/api/warehouse';
import { usePurchaseSettlementAccounts, usePurchaseSettlementMutations } from '@/services/api/warehousePurchasing';
import { useNotifications } from '@/store/notifications';
import { colors, spacing } from '@/theme';
import { balanceMoney } from '@/utils/warehouseBalance';
import { warehouseDateTimeIso, warehouseLocalTime, warehouseTimeDisplay, type WarehouseLocalTime } from '@/utils/warehouseTiming';
import { WarehouseDateTimeField } from './WarehouseTimingField';

type Payment = NonNullable<Purchase['payments']>[number];
type Action = { kind: 'pay' } | { kind: 'reconcile' } | { kind: 'reverse'; payment: Payment };

/** Settlement rights mirror the PWA: finance and warehouse editing plus receiving with costs. */
export function usePurchaseSettlementAllowed() {
  const { canEditSection, canAction } = usePermissions();
  return canEditSection('finance') && canEditSection('warehouse') && canAction('warehouseReceive') && canAction('warehouseCosts');
}

/** PWA PurchaseSettlementPanel: paid amount, debt, payments and the actions for a posted supply. */
export function WarehousePurchaseSettlement({ purchase, openPayment = false }: { purchase: Purchase; openPayment?: boolean }) {
  const allowed = usePurchaseSettlementAllowed();
  const [action, setAction] = useState<Action | null>(openPayment && allowed && (purchase.debtAmount ?? 0) > 0 ? { kind: 'pay' } : null);
  if (purchase.status !== 'completed') return null;
  const unknown = purchase.paymentStatus === 'untracked';
  return <View style={styles.section} accessibilityLabel="Оплата поставки">
    <View style={styles.header}>
      <Text style={styles.title} translate>Оплата</Text>
      <View style={styles.actions}>
        {allowed && unknown ? <Button title="Сверить оплату" size="md" variant="secondary" onPress={() => setAction({ kind: 'reconcile' })} /> : null}
        {allowed && (purchase.debtAmount ?? 0) > 0 ? <Button title="Добавить платёж" size="md" variant="secondary" onPress={() => setAction({ kind: 'pay' })} /> : null}
      </View>
    </View>
    {unknown ? <Text style={styles.muted} translate>По этой поставке нет подтверждённых данных об оплате.</Text> : <View style={styles.grid}>
      <Value label="Оплачено" value={purchase.paidAmount == null ? '—' : balanceMoney(purchase.paidAmount)} />
      <Value label="Задолженность" value={purchase.debtAmount == null ? '—' : balanceMoney(purchase.debtAmount)} />
      {(purchase.creditAmount ?? 0) > 0 ? <Value label="Переплата" value={balanceMoney(purchase.creditAmount!)} /> : null}
    </View>}
    {purchase.reconciliation ? <Text style={styles.muted}>Подтверждено при сверке {warehouseTimeDisplay(purchase.reconciliation.createdAt)}: {balanceMoney(purchase.reconciliation.paidAmount)}. {purchase.reconciliation.description}{purchase.reconciliation.userName ? ` · ${purchase.reconciliation.userName}` : ''}</Text> : null}
    {purchase.payments?.length ? <View style={styles.list}>
      {purchase.payments.map((payment) => <View key={payment.id} style={styles.payment}>
        <View style={styles.flex}>
          <Text style={styles.strong}>{payment.accountName} · {balanceMoney(payment.amount)}</Text>
          <Text style={styles.muted}>{warehouseTimeDisplay(payment.occurredAt)}{payment.actorName ? ` · ${payment.actorName}` : ''}</Text>
          {payment.note ? <Text style={styles.value}>{payment.note}</Text> : null}
          {payment.reversedAt ? <Text style={styles.muted}>Отменён {warehouseTimeDisplay(payment.reversedAt)}. {payment.reversalReason}</Text> : null}
        </View>
        {allowed && payment.reversible ? <FastPressable accessibilityRole="button" style={styles.textButton} onPress={() => setAction({ kind: 'reverse', payment })}>
          <Text style={styles.danger} translate>Отменить платёж</Text>
        </FastPressable> : null}
      </View>)}
    </View> : null}
    {action ? <SettlementDialog purchase={purchase} action={action} onClose={() => setAction(null)} /> : null}
  </View>;
}

function Value({ label, value }: { label: string; value: string }) {
  return <View style={styles.cell}><Text style={styles.muted} translate>{label}</Text><Text style={styles.value}>{value}</Text></View>;
}

type Line = { id: string; accountId: string; amount: string; date: WarehouseLocalTime; specifyDate: boolean; note: string };
const newLine = (amount = ''): Line => ({ id: randomUUID(), accountId: '', amount, date: warehouseLocalTime(), specifyDate: false, note: '' });
const parseAmount = (value: string) => Number(value.trim().replace(',', '.'));

function SettlementDialog({ purchase, action, onClose }: { purchase: Purchase; action: Action; onClose: () => void }) {
  const [requestKey] = useState(() => randomUUID());
  const [lines, setLines] = useState(() => [newLine(purchase.debtAmount ? String(purchase.debtAmount) : '')]);
  const [paid, setPaid] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const query = usePurchaseSettlementAccounts(action.kind === 'pay');
  const mutations = usePurchaseSettlementMutations(purchase.id);
  const notify = useNotifications((state) => state.push);
  const pending = mutations.pay.isPending || mutations.reconcile.isPending || mutations.reverse.isPending;
  const accounts = query.data ?? [];
  const total = lines.reduce((sum, line) => sum + Math.round((parseAmount(line.amount) || 0) * 100), 0) / 100;
  const title = action.kind === 'pay' ? 'Оплата поставки' : action.kind === 'reconcile' ? 'Сверка оплаты' : 'Отмена платежа';

  function close() {
    if (pending) return;
    if (!dirty) { onClose(); return; }
    Alert.alert('Закрыть форму и отменить изменения?', '', [
      { text: 'Продолжить', style: 'cancel' }, { text: 'Закрыть', style: 'destructive', onPress: onClose },
    ]);
  }
  function update(id: string, patch: Partial<Line>) {
    setDirty(true);
    setLines((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row));
  }
  async function submit() {
    if (pending) return;
    setError('');
    try {
      if (action.kind === 'pay') {
        if (!accounts.length || lines.some((line) => !(parseAmount(line.amount) > 0) || (line.specifyDate && !warehouseDateTimeIso(line.date)))) {
          setError('Проверьте счёт, сумму и дату каждого платежа.');
          return;
        }
        if (total > (purchase.debtAmount ?? 0)) {
          setError('Сумма платежей превышает задолженность.');
          return;
        }
        await mutations.pay.mutateAsync({ requestKey, payments: lines.map((line) => ({
          accountId: line.accountId || accounts[0].id, amount: parseAmount(line.amount),
          occurredAt: line.specifyDate ? warehouseDateTimeIso(line.date) : undefined, note: line.note.trim(),
        })) });
      } else if (action.kind === 'reconcile') {
        const amount = parseAmount(paid);
        if (!paid.trim() || !(amount >= 0) || amount > purchase.totalAmount || !reason.trim()) {
          setError('Проверьте сумму и основание сверки.');
          return;
        }
        await mutations.reconcile.mutateAsync({ paidAmount: amount, reason: reason.trim() });
      } else {
        if (!reason.trim()) { setError('Укажите причину отмены.'); return; }
        await mutations.reverse.mutateAsync({ paymentId: action.payment.id, reason: reason.trim() });
      }
      notify({ type: action.kind === 'reverse' ? 'danger' : 'success', at: new Date().toISOString(),
        message: action.kind === 'pay' ? 'Платёж сохранён' : action.kind === 'reconcile' ? 'Оплата сверена' : 'Платёж отменён' });
      onClose();
    } catch (failure) {
      setError(apiError(failure));
    }
  }

  return <BottomSheet visible title={title} presentation="center" hideHandle onClose={close}
    footer={<View style={styles.footer}>
      <Button title="Закрыть" size="md" variant="secondary" disabled={pending} onPress={close} />
      <Button title={pending ? 'Сохранение…' : action.kind === 'reverse' ? 'Отменить платёж' : 'Сохранить'} size="md"
        disabled={pending || (action.kind === 'pay' && !accounts.length)} onPress={() => void submit()} />
    </View>}>
    <AnchoredSelectScope>
    <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
      {action.kind === 'pay' ? <>
        <Text style={styles.value}>Задолженность: <Text style={styles.strong}>{balanceMoney(purchase.debtAmount ?? 0)}</Text></Text>
        {query.isPending ? <ActivityIndicator color={colors.primary} /> : query.isError ? <View style={styles.actions}>
          <Text accessibilityRole="alert" style={styles.danger}>{apiError(query.error)}</Text>
          <Button title="Повторить" size="md" variant="secondary" onPress={() => void query.refetch()} />
        </View> : !accounts.length ? <Text style={styles.value} translate>Доступных счетов нет.</Text> : <>
          {lines.map((line, index) => <View key={line.id} style={styles.fieldset}>
            <Text style={styles.muted}>Платёж {index + 1}</Text>
            <Select title={`Счёт ${index + 1}`} value={line.accountId || accounts[0].id} disabled={pending}
              options={accounts.map(({ id, name }) => ({ value: id, label: name, translate: false }))} onChange={(accountId) => update(line.id, { accountId })} />
            <Field accessibilityLabel={`Сумма платежа ${index + 1}`} placeholder="Сумма, сом" keyboardType="decimal-pad" value={line.amount}
              editable={!pending} onChangeText={(amount) => update(line.id, { amount })} />
            <Field accessibilityLabel={`Комментарий к платежу ${index + 1}`} placeholder="Комментарий" value={line.note} maxLength={500}
              editable={!pending} onChangeText={(note) => update(line.id, { note })} />
            <FastPressable accessibilityRole="checkbox" accessibilityState={{ checked: line.specifyDate }} style={styles.check}
              onPress={() => update(line.id, { specifyDate: !line.specifyDate })}>
              <View style={[styles.box, line.specifyDate && styles.boxChecked]}>{line.specifyDate ? <PwaIcon name="check" size={12} color={colors.white} /> : null}</View>
              <Text style={styles.value} translate>Указать дату и время оплаты</Text>
            </FastPressable>
            {line.specifyDate ? <WarehouseDateTimeField label={`Дата платежа ${index + 1}, Бишкек`} value={line.date} limitToToday
              disabled={pending} onChange={(date) => update(line.id, { date })} /> : null}
            {lines.length > 1 ? <FastPressable accessibilityRole="button" style={styles.textButton} onPress={() => {
              setDirty(true);
              setLines((current) => current.filter(({ id }) => id !== line.id));
            }}><Text style={styles.danger} translate>Убрать строку</Text></FastPressable> : null}
          </View>)}
          <View style={styles.header}>
            <FastPressable accessibilityRole="button" disabled={pending || lines.length >= 20} style={styles.textButton} onPress={() => {
              setDirty(true);
              setLines((current) => [...current, newLine()]);
            }}><Text style={styles.link} translate>Добавить счёт</Text></FastPressable>
            <Text style={styles.strong}>Всего {balanceMoney(total)}</Text>
          </View>
        </>}
      </> : <>
        {action.kind === 'reconcile' ? <>
          <Text style={styles.value} translate>Укажите, сколько уже оплатили по документам. Сверка фиксирует историю оплаты без движения денег по счетам.</Text>
          <Field label="Подтверждённая сумма, сом" keyboardType="decimal-pad" value={paid} editable={!pending}
            onChangeText={(value) => { setDirty(true); setPaid(value); }} />
        </> : <Text style={styles.value}>{action.payment.accountName} · {balanceMoney(action.payment.amount)}</Text>}
        <Field label={action.kind === 'reverse' ? 'Причина отмены' : 'Основание сверки'} multiline maxLength={500} value={reason}
          editable={!pending} style={styles.note} onChangeText={(value) => { setDirty(true); setReason(value); }} />
      </>}
      {error ? <Text accessibilityRole="alert" style={styles.danger}>{error}</Text> : null}
    </SheetScrollView>
    </AnchoredSelectScope>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  title: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  cell: { width: '33%', minWidth: 120, gap: 2 },
  list: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12 },
  payment: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  value: { fontSize: 14, color: colors.textPrimary },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  muted: { fontSize: 13, color: colors.textMuted },
  danger: { fontSize: 14, color: colors.danger },
  link: { fontSize: 14, color: colors.primary },
  textButton: { minHeight: 32, justifyContent: 'center' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
  body: { gap: spacing.sm },
  fieldset: { gap: 8, padding: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  check: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32 },
  box: { width: 18, height: 18, borderRadius: 4, borderWidth: 1, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  boxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  note: { minHeight: 80, textAlignVertical: 'top' },
});
