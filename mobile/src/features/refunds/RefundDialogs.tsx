import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Select } from '@/components/Select';
import { Button, Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, radius } from '@/theme';
import { usePosPalette } from '@/theme/pos';
import { displayOrderNumber, money, orderItemDisplayName, paymentMethodLabel } from '@/utils/format';
import type { OrderRefund, RefundApproval, RefundQuote } from './api';
import { refundByMethod } from './refundRules';
import { TillRefundForm, TillRefundReview } from './TillRefund';
import { useRefundForm, useRefundReview, type RefundFormProps } from './useRefundForm';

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
  return (
    <View style={styles.amountCard}>
      <View style={styles.row}>
        <Text style={styles.strong} translate>К возврату</Text>
        <Text style={styles.strong}>{money(refund.amount)}</Text>
      </View>
      {refundByMethod(refund).map(([method, amount]) => (
        <View key={method} style={styles.row}>
          <Text style={styles.secondary} translate>{paymentMethodLabel(method)}</Text>
          <Text style={styles.secondary}>{money(amount)}</Text>
        </View>
      ))}
    </View>
  );
}

/** On the till the same dialogs are drawn in its flat tiles (PWA `data-pos`). */
export function OrderRefundForm(props: RefundFormProps) {
  return usePosPalette() ? <TillRefundForm {...props} /> : <PlainRefundForm {...props} />;
}

function PlainRefundForm(props: RefundFormProps) {
  const { label, requesting, eligible, itemId, maxQuantity, quantity, reason, setReason, refund, approval, canSubmit, submit,
    selectItem, changeQuantity, setApproval, calculating, quoteError, retryQuote, saving, saveError, close } = useRefundForm(props);

  return (
    <BottomSheet modal={512} till visible onClose={close} title={label}
      draggable={!saving} maxHeight="92%"
      footer={<View style={styles.footer}>
        <Button title="Отмена" size="md" variant="secondary" disabled={saving} onPress={close} />
        <Button title={saving ? 'Сохраняем…' : label} size="md" disabled={!canSubmit} onPress={() => void submit()} />
      </View>}>
      {/* PWA: space-y-4 around the fieldset (space-y-3 text-sm) and the quote. */}
      <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
        <View style={styles.fieldset}>
          <View style={styles.label}>
            <Text style={styles.text} translate>Что вернуть</Text>
            <Select value={itemId} title="Что вернуть" disabled={saving}
              options={[{ value: '', label: 'Весь остаток заказа' }, ...eligible.map((item) => ({
                value: item.id, label: orderItemDisplayName(item), translate: false,
              }))]}
              onChange={selectItem} />
          </View>
          {itemId ? (
            <View style={styles.label}>
              <Text style={styles.text} translate>Количество для возврата</Text>
              <Field accessibilityLabel="Количество для возврата" value={quantity} editable={!saving}
                keyboardType="number-pad" onChangeText={changeQuantity} />
              <Text style={styles.muted}><Text translate>Доступно для возврата</Text> · {maxQuantity}</Text>
            </View>
          ) : null}
          <View style={styles.label}>
            <Text style={styles.text} translate>Причина возврата</Text>
            <Field accessibilityLabel="Причина возврата" value={reason} maxLength={300} editable={!saving}
              multiline style={styles.reasonInput} onChangeText={setReason} />
          </View>
        </View>
        {calculating ? <Text style={styles.muted} translate>Рассчитываем сумму возврата…</Text> : null}
        {quoteError ? (
          <View style={styles.group}>
            <Text accessibilityRole="alert" style={styles.error}>{apiError(quoteError)}</Text>
            <Button title="Повторить" size="md" variant="secondary" onPress={retryQuote} />
          </View>
        ) : null}
        {refund ? (
          <>
            <RefundAmount refund={refund} />
            {!requesting ? <ConfirmationFields refund={refund} value={approval} onChange={setApproval} disabled={saving || calculating} /> : null}
          </>
        ) : null}
        {saveError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(saveError)}</Text> : null}
      </SheetScrollView>
    </BottomSheet>
  );
}

type RefundReviewProps = { refund: OrderRefund; onClose: () => void; onDone: () => void };

export function ReviewOrderRefund(props: RefundReviewProps) {
  return usePosPalette() ? <TillRefundReview {...props} /> : <PlainRefundReview {...props} />;
}

function PlainRefundReview({ refund, onClose, onDone }: RefundReviewProps) {
  const t = useT();
  const { approval, setApproval, decide, saving, deciding, saveError, canApprove, close } = useRefundReview(refund, onClose, onDone);

  return (
    <BottomSheet modal={512} till visible onClose={close} title={`${t('Заявка на возврат')} · ${displayOrderNumber(refund.orderNumber)}`}
      draggable={!saving} maxHeight="92%"
      footer={(
        <View style={styles.footer}>
          <Button title="Назад" size="md" variant="secondary" disabled={saving} onPress={close} />
          <Button title="Отклонить" size="md" variant="secondary" danger disabled={saving}
            loading={deciding === 'reject'} onPress={() => void decide('reject')} />
          <Button title="Подтвердить возврат" size="md" disabled={!canApprove}
            loading={deciding === 'approve'} onPress={() => void decide('approve')} />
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
        <ConfirmationFields refund={refund} value={approval} onChange={setApproval} disabled={saving} />
        {saveError ? <Text accessibilityRole="alert" style={styles.error}>{apiError(saveError)}</Text> : null}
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
