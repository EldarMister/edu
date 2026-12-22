import { useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Select } from '@/components/Select';
import { Button, Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { colors, radius } from '@/theme';
import { displayOrderNumber, money, orderItemDisplayName, paymentMethodLabel } from '@/utils/format';
import type { Order } from '@/types';
import {
  useCreateOrderRefund, useDecideOrderRefund, useRefundQuote,
  type OrderRefund, type RefundApproval, type RefundQuote,
} from './api';
import { canConfirmRefund, confirmedRefundApproval, refundableQuantity } from './refundRules';

/** PWA `<label class="flex items-start gap-2"><input type="checkbox" class="mt-0.5 h-4 w-4" />…</label>`. */
function ApprovalCheckbox({ label, hint, checked, onChange, disabled }: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled: boolean;
}) {
  const t = useT();
  return (
    <FormCheckbox alignTop checked={checked} onChange={onChange} disabled={disabled} accessibilityLabel={t(label)}>
      <Text style={styles.text} translate>{label}</Text>
      {hint ? <Text style={styles.muted} translate>{hint}</Text> : null}
    </FormCheckbox>
  );
}

/** PWA fieldset space-y-3 text-sm. */
function ConfirmationFields({ refund, value, onChange, disabled }: {
  refund: Pick<RefundQuote, 'requireFiscalReference' | 'paymentParts' | 'items'>;
  value: RefundApproval;
  onChange: (next: RefundApproval) => void;
  disabled: boolean;
}) {
  return (
    <View style={styles.fieldset}>
      {refund.paymentParts.length > 0 ? (
        <ApprovalCheckbox label="Деньги возвращены гостю указанными способами" checked={value.fundsReturned ?? false}
          onChange={(fundsReturned) => onChange({ ...value, fundsReturned })} disabled={disabled} />
      ) : null}
      {refund.requireFiscalReference ? (
        <View style={styles.label}>
          <Text style={styles.text} translate>Номер чека возврата ККМ</Text>
          <Field accessibilityLabel="Номер чека возврата ККМ" value={value.fiscalRefundReference ?? ''} maxLength={120}
            onChangeText={(fiscalRefundReference) => onChange({ ...value, fiscalRefundReference })} editable={!disabled} />
          <Text style={styles.muted} translate>Проведите фискальный возврат на ККМ и укажите номер полученного чека.</Text>
        </View>
      ) : null}
      {refund.items.length > 0 ? (
        <ApprovalCheckbox label="Вернуть на склад пригодные к продаже товары" checked={value.restockGoods ?? false}
          onChange={(restockGoods) => onChange({ ...value, restockGoods })} disabled={disabled} />
      ) : null}
      {refund.items.length > 0 ? (
        <ApprovalCheckbox label="Вернуть на склад и ингредиенты блюд" checked={value.restockIngredients ?? false}
          hint="Если блюдо не готовили или его не съели: склад вернётся как до продажи, по себестоимости момента продажи."
          onChange={(restockIngredients) => onChange({ ...value, restockIngredients })} disabled={disabled} />
      ) : null}
    </View>
  );
}

/** PWA: space-y-2 rounded-xl border border-border bg-background px-3 py-2 text-sm. */
function RefundAmount({ refund }: { refund: Pick<RefundQuote, 'amount' | 'paymentParts'> }) {
  const perMethod = new Map<string, number>();
  for (const part of refund.paymentParts) {
    perMethod.set(part.method, (perMethod.get(part.method) ?? 0) + Number(part.amount));
  }
  return (
    <View style={styles.amountCard}>
      <View style={styles.row}>
        <Text style={styles.strong} translate>К возврату</Text>
        <Text style={styles.strong}>{money(refund.amount)}</Text>
      </View>
      {[...perMethod].map(([method, amount]) => (
        <View key={method} style={styles.row}>
          <Text style={styles.secondary} translate>{paymentMethodLabel(method)}</Text>
          <Text style={styles.secondary}>{money(amount)}</Text>
        </View>
      ))}
    </View>
  );
}

export function OrderRefundForm({ order, mode, onClose, initialItemId }: {
  order: Order; mode: 'request' | 'manage'; onClose: () => void;
  /** Блюдо, выбранное заранее (панель «Изменить» у официанта); пусто — остаток заказа. */
  initialItemId?: string;
}) {
  const push = useNotifications((state) => state.push);
  const t = useT();
  const [requestId, setRequestId] = useState(randomUUID);
  const [reason, setReason] = useState('');
  const [itemId, setItemId] = useState(initialItemId ?? '');
  const [quantity, setQuantity] = useState('1');
  const [approvalDraft, setApprovalDraft] = useState<{ version: string; value: RefundApproval }>();
  const eligible = order.items.filter((item) => refundableQuantity(item) > 0);
  const selected = eligible.find((item) => item.id === itemId);
  const maxQuantity = selected ? refundableQuantity(selected) : 0;
  const enteredQuantity = Number(quantity);
  const validSelection = !itemId || (Number.isInteger(enteredQuantity) && enteredQuantity >= 1 && enteredQuantity <= maxQuantity);
  const selection = itemId ? { itemId, quantity: enteredQuantity } : {};
  const quote = useRefundQuote(order.id, selection, validSelection);
  const refund = quote.data;
  const mutation = useCreateOrderRefund(order.id, mode);
  const requesting = mode === 'request';
  const approval = approvalDraft && approvalDraft.version === refund?.version ? approvalDraft.value : {};
  const label = requesting ? 'Запросить возврат' : 'Оформить возврат';
  const canSubmit = validSelection && !mutation.isPending && !!reason.trim() && !!refund
    && !quote.isError && !quote.isFetching && (requesting || canConfirmRefund(refund, approval));

  function resetSelection() {
    setApprovalDraft(undefined);
    setRequestId(randomUUID());
    mutation.reset();
  }

  async function submit() {
    if (!canSubmit || !refund) return;
    try {
      await mutation.mutateAsync({
        ...selection,
        reason: reason.trim(),
        requestId,
        quoteVersion: refund.version,
        approval: requesting ? undefined : confirmedRefundApproval(approval),
      });
      const message = requesting ? 'Заявка на возврат отправлена' : 'Возврат оформлен';
      push({ message: t(message), type: 'success', at: new Date().toISOString() });
      onClose();
    } catch {
      void quote.refetch();
    }
  }

  return (
    <BottomSheet modal={512} till visible onClose={() => { if (!mutation.isPending) onClose(); }} title={label}
      draggable={!mutation.isPending} maxHeight="92%"
      footer={<View style={styles.footer}>
        <Button title="Отмена" size="md" variant="secondary" disabled={mutation.isPending} onPress={onClose} />
        <Button title={mutation.isPending ? 'Сохраняем…' : label} size="md" disabled={!canSubmit} onPress={() => void submit()} />
      </View>}>
      {/* PWA: space-y-4 around the fieldset (space-y-3 text-sm) and the quote. */}
      <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
        <View style={styles.fieldset}>
          <View style={styles.label}>
            <Text style={styles.text} translate>Что вернуть</Text>
            <Select value={itemId} title="Что вернуть" disabled={mutation.isPending}
              options={[{ value: '', label: 'Весь остаток заказа' }, ...eligible.map((item) => ({
                value: item.id, label: orderItemDisplayName(item), translate: false,
              }))]}
              onChange={(value) => { setItemId(value); setQuantity('1'); resetSelection(); }} />
          </View>
          {itemId ? (
            <View style={styles.label}>
              <Text style={styles.text} translate>Количество для возврата</Text>
              <Field accessibilityLabel="Количество для возврата" value={quantity} editable={!mutation.isPending}
                keyboardType="number-pad" onChangeText={(value) => { setQuantity(value); resetSelection(); }} />
              <Text style={styles.muted}><Text translate>Доступно для возврата</Text> · {maxQuantity}</Text>
            </View>
          ) : null}
          <View style={styles.label}>
            <Text style={styles.text} translate>Причина возврата</Text>
            <Field accessibilityLabel="Причина возврата" value={reason} maxLength={300} editable={!mutation.isPending}
              multiline style={styles.reasonInput} onChangeText={setReason} />
          </View>
        </View>
        {validSelection && quote.isFetching ? <Text style={styles.muted} translate>Рассчитываем сумму возврата…</Text> : null}
        {validSelection && quote.error ? (
          <View style={styles.group}>
            <Text accessibilityRole="alert" style={styles.error}>{apiError(quote.error)}</Text>
            <Button title="Повторить" size="md" variant="secondary" onPress={() => void quote.refetch()} />
          </View>
        ) : null}
        {validSelection && refund && !quote.error ? (
          <>
            <RefundAmount refund={refund} />
            {!requesting ? <ConfirmationFields refund={refund} value={approval}
              onChange={(value) => setApprovalDraft({ version: refund.version, value })}
              disabled={mutation.isPending || quote.isFetching} /> : null}
          </>
        ) : null}
        {mutation.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(mutation.error)}</Text> : null}
      </SheetScrollView>
    </BottomSheet>
  );
}

export function ReviewOrderRefund({ refund, onClose }: { refund: OrderRefund; onClose: () => void }) {
  const [approval, setApproval] = useState<RefundApproval>({});
  const mutation = useDecideOrderRefund(refund.id);
  const push = useNotifications((state) => state.push);
  const t = useT();
  const close = () => { if (!mutation.isPending) onClose(); };

  async function decide(decision: 'approve' | 'reject') {
    try {
      await mutation.mutateAsync({
        decision,
        approval: decision === 'approve' ? confirmedRefundApproval(approval) : undefined,
      });
      const message = decision === 'approve' ? 'Возврат оформлен' : 'Заявка на возврат отклонена';
      push({ message: t(message), type: 'success', at: new Date().toISOString() });
      onClose();
    } catch {
      // Keep the review open so the administrator can read the error.
    }
  }

  return (
    <BottomSheet modal={512} till visible onClose={close} title={`${t('Заявка на возврат')} · ${displayOrderNumber(refund.orderNumber)}`}
      draggable={!mutation.isPending} maxHeight="92%"
      footer={(
        <View style={styles.footer}>
          <Button title="Назад" size="md" variant="secondary" disabled={mutation.isPending} onPress={close} />
          <Button title="Отклонить" size="md" variant="secondary" danger disabled={mutation.isPending}
            loading={mutation.isPending && mutation.variables?.decision === 'reject'} onPress={() => void decide('reject')} />
          <Button title="Подтвердить возврат" size="md" disabled={!canConfirmRefund(refund, approval) || mutation.isPending}
            loading={mutation.isPending && mutation.variables?.decision === 'approve'} onPress={() => void decide('approve')} />
        </View>
      )}>
      {/* PWA: space-y-3 with text-sm lines. */}
      <SheetScrollView contentContainerStyle={styles.stack} keyboardShouldPersistTaps="handled">
        <Text style={styles.muted}>
          {refund.requestedByName} · {refund.source === 'delivery' ? t('Доставка') : `${t('Стол')} ${refund.tableNumber}`}
        </Text>
        <Text style={styles.text}>{refund.reason}</Text>
        <Text style={styles.medium} translate>{refund.itemId ? 'Возврат позиции' : 'Возврат остатка заказа'}</Text>
        {refund.items.length > 0 ? (
          <View style={styles.items}>
            {refund.items.map((item) => <Text key={item.itemId} style={styles.secondary}>{item.quantity} × {item.name}</Text>)}
          </View>
        ) : null}
        <RefundAmount refund={refund} />
        <ConfirmationFields refund={refund} value={approval} onChange={setApproval} disabled={mutation.isPending} />
        {mutation.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(mutation.error)}</Text> : null}
      </SheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  form: { gap: 16, paddingBottom: 8 },
  stack: { gap: 12, paddingBottom: 8 },
  fieldset: { gap: 12 },
  // PWA label grid gap-1.5.
  label: { gap: 6 },
  // footer: flex flex-wrap justify-end gap-2 with btn-md buttons.
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  group: { gap: 8 },
  items: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  amountCard: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.background,
    paddingHorizontal: 12, paddingVertical: 8, gap: 8 },
  text: { fontSize: 14, color: colors.textPrimary },
  medium: { fontSize: 14, fontWeight: '500', color: colors.textPrimary },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  secondary: { fontSize: 14, color: colors.textSecondary },
  muted: { fontSize: 14, color: colors.textMuted },
  // input min-h-20 py-2.
  reasonInput: { height: undefined, minHeight: 80, paddingTop: 8, paddingBottom: 8, textAlignVertical: 'top' },
  error: { fontSize: 14, color: colors.danger },
});
