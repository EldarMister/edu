import { useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Text } from '@/components/typography';
import { Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { PosPickCount } from '@/screens/waiter/pos/PosPick';
import { PosDialog, Tile, TileGrid } from '@/screens/waiter/pos/PosParts';
import { posLayout, usePos } from '@/theme/pos';
import type { Order } from '@/types';
import { displayOrderNumber, money, orderItemDisplayName, paymentMethodLabel, timeHM } from '@/utils/format';
import { useRefundHistory, useTillRefundMode, type OrderRefund, type RefundApproval, type RefundQuote } from './api';
import { canRefundOrder, isWaiterRefundDay, refundableQuantity, refundByMethod, REFUND_STATUS_LABELS } from './refundRules';
import { useRefundForm, useRefundReview, type RefundFormProps } from './useRefundForm';

const REASONS = ['Гость отказался', 'Ошибка в заказе', 'Гостю не понравилось', 'Другое'] as const;
const WIDTH = 672;

/** «Возврат» of a check on the till: the form at once, or what was already returned and asked for (PWA TillRefund.tsx). */
export function TillRefunds({ order, onClose }: { order: Order; onClose: () => void }) {
  const t = useT();
  const c = usePos();
  const mode = useTillRefundMode() ?? 'request';
  const history = useRefundHistory(order.id);
  const [step, setStep] = useState<'list' | 'form' | 'review'>('list');
  const pending = history.data?.find((refund) => refund.status === 'pending');
  const refundable = history.isSuccess && !pending && canRefundOrder(order) && (mode === 'manage' || isWaiterRefundDay(order));
  if (refundable && (step === 'form' || !history.data.length)) return <TillRefundForm order={order} mode={mode} onClose={onClose} />;
  if (step === 'review' && pending) return <TillRefundReview refund={pending} onClose={() => setStep('list')} onDone={onClose} />;

  return <PosDialog translate={false} title={`${t('Возврат')} · ${displayOrderNumber(order.orderNumber)}`} width={WIDTH} onClose={onClose}
    footer={<Actions>
      <Action onPress={onClose}>Закрыть</Action>
      {refundable ? <Action kind="accent" onPress={() => setStep('form')}>
        {mode === 'request' ? 'Запросить ещё возврат' : 'Оформить ещё возврат'}</Action> : null}
      {pending && mode === 'manage' ? <Action kind="accent" onPress={() => setStep('review')}>Рассмотреть заявку</Action> : null}
    </Actions>}>
    {history.isPending ? <ActivityIndicator color={c.accent} style={styles.loading} /> : null}
    {history.error ? <LoadError message={apiError(history.error)} retry={() => void history.refetch()} /> : null}
    {history.data?.length ? <View style={styles.list}>
      {history.data.map((refund) => <RefundCard key={refund.id} state={REFUND_STATUS_LABELS[refund.status]} status={refund.status} amount={refund.amount}
        notes={[
          refundSubject(refund, t), refund.reason,
          `${refund.requestedByName} · ${timeHM(refund.createdAt)}${refund.decidedByName && refund.decidedAt && refund.decidedByName !== refund.requestedByName
            ? ` → ${refund.decidedByName} · ${timeHM(refund.decidedAt)}` : ''}`,
          ...(refund.fiscalRefundReference ? [`${t('Номер чека возврата ККМ')} · ${refund.fiscalRefundReference}`] : []),
        ]} />)}
    </View> : null}
  </PosDialog>;
}

function refundSubject(refund: OrderRefund, t: (text: string) => string) {
  const [item] = refund.items;
  return refund.itemId && item ? `${item.quantity} × ${item.name}` : t('Возврат остатка заказа');
}

export function TillRefundForm(props: RefundFormProps) {
  const t = useT();
  const c = usePos();
  const { order } = props;
  const form = useRefundForm(props);
  const { requesting, eligible, itemId, maxQuantity, refund, approval, saving } = form;
  const [choice, setChoice] = useState<(typeof REASONS)[number]>();
  const count = Number(form.quantity);
  const missing = !form.reason.trim() ? choice === 'Другое' ? 'Укажите причину' : 'Выберите причину возврата'
    : !requesting && refund && !form.canSubmit && !form.calculating && !saving
      ? refund.requireFiscalReference && !approval.fiscalRefundReference?.trim() ? 'Укажите номер чека возврата ККМ' : 'Отметьте, что деньги возвращены гостю'
      : undefined;

  return <PosDialog translate={false} title={`${t(form.label)} · ${displayOrderNumber(order.orderNumber)}`} width={WIDTH} onClose={form.close}
    footer={<View>
      {form.saveError ? <Text accessibilityRole="alert" style={[styles.missing, { color: c.itemRejected }]}>{apiError(form.saveError)}</Text>
        : missing && refund ? <Text translate style={[styles.missing, { color: c.soft }]}>{missing}</Text> : null}
      <Actions>
        <Action disabled={saving} onPress={form.close}>Отмена</Action>
        <Action kind={requesting ? 'accent' : 'green'} disabled={!form.canSubmit} onPress={() => void form.submit()}>
          {saving ? 'Сохраняем…' : requesting ? 'Отправить заявку' : 'Вернуть деньги'}</Action>
      </Actions>
    </View>}>
    <Group title="Что вернуть">
      <TileGrid>
        <Pick chosen={!itemId} disabled={saving} translate onPress={() => { if (itemId) form.selectItem(''); }}>Весь остаток заказа</Pick>
        {eligible.map((item) => {
          const left = refundableQuantity(item);
          return <Pick key={item.id} chosen={item.id === itemId} disabled={saving} onPress={() => { if (item.id !== itemId) form.selectItem(item.id); }}>
            {`${orderItemDisplayName(item)}${left > 1 ? ` × ${left}` : ''}`}</Pick>;
        })}
      </TileGrid>
    </Group>
    {itemId && maxQuantity > 1 ? <View style={styles.count}>
      <Text translate style={[styles.countLabel, { color: c.ink }]}>Количество для возврата</Text>
      <PosPickCount free name={t('Количество для возврата')} count={count} min={1} full={count >= maxQuantity} labels={[t('Меньше'), t('Больше')]}
        onChange={(delta) => { if (!saving) form.changeQuantity(String(count + delta)); }} />
    </View> : null}

    <Group title="Причина возврата">
      <TileGrid minWidth={140}>
        {REASONS.map((reason) => <Pick key={reason} chosen={choice === reason} disabled={saving} translate
          onPress={() => { if (choice !== reason) { setChoice(reason); form.setReason(reason === 'Другое' ? '' : reason); } }}>{reason}</Pick>)}
      </TileGrid>
    </Group>
    {choice === 'Другое' ? <Field autoFocus accessibilityLabel="Укажите причину" placeholder="Укажите причину" maxLength={300} editable={!saving}
      value={form.reason} onChangeText={form.setReason} /> : null}

    {form.quoteError ? <LoadError message={apiError(form.quoteError)} retry={form.retryQuote} /> : <Amount refund={refund} />}
    {!requesting && refund ? <Confirmation refund={refund} value={approval} onChange={form.setApproval} disabled={saving || form.calculating} /> : null}
    {requesting ? <Text translate style={[styles.note, { color: c.muted }]}>Деньги возвращают гостю после подтверждения администратора.</Text> : null}
  </PosDialog>;
}

export function TillRefundReview({ refund, onClose, onDone }: { refund: OrderRefund; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const c = usePos();
  const { approval, setApproval, decide, saving, saveError, canApprove, close } = useRefundReview(refund, onClose, onDone);
  return <PosDialog translate={false} title={`${t('Заявка на возврат')} · ${displayOrderNumber(refund.orderNumber)}`} width={WIDTH} onClose={close}
    footer={<View>
      {saveError ? <Text accessibilityRole="alert" style={[styles.missing, { color: c.itemRejected }]}>{apiError(saveError)}</Text> : null}
      <Actions>
        <Action disabled={saving} onPress={close}>Назад</Action>
        <Action kind="red" disabled={saving} onPress={() => void decide('reject')}>Отклонить</Action>
        <Action kind="green" disabled={!canApprove} onPress={() => void decide('approve')}>Вернуть деньги</Action>
      </Actions>
    </View>}>
    <View style={styles.list}>
      <RefundCard state={refundSubject(refund, t)} status="pending" amount={refund.amount}
        notes={[refund.reason, `${refund.requestedByName} · ${timeHM(refund.createdAt)}`]} />
    </View>
    <Amount refund={refund} />
    <Confirmation refund={refund} value={approval} onChange={setApproval} disabled={saving} />
  </PosDialog>;
}

/** One refund or request in a list: what it is and how much, the rest in quiet lines under it. */
export function RefundCard({ state, status, amount, notes, onPress }: {
  state: string; status: OrderRefund['status']; amount: string; notes: string[]; onPress?: () => void;
}) {
  const c = usePos();
  const content = <>
    <View style={styles.cardTop}>
      <Text translate style={[styles.cardState, { color: status === 'approved' ? c.green : status === 'rejected' ? c.muted : c.ink }]}>{state}</Text>
      <Text numberOfLines={1} style={[styles.cardSum, { color: c.ink }]}>{money(amount)}</Text>
    </View>
    {notes.map((note, index) => <Text key={index} style={[styles.note, { color: c.muted }]}>{note}</Text>)}
  </>;
  const card = [styles.card, { backgroundColor: c.tile }];
  return onPress
    ? <FastPressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [card, pressed && { backgroundColor: c.press }]}>{content}</FastPressable>
    : <View style={card}>{content}</View>;
}

function Amount({ refund }: { refund: Pick<RefundQuote, 'amount' | 'paymentParts'> | undefined }) {
  const c = usePos();
  return <View style={[styles.totals, { backgroundColor: c.bg }]}>
    {refund ? refundByMethod(refund).map(([method, amount]) => <View key={method} style={styles.total}>
      <Text translate style={[styles.totalLabel, { color: c.muted }]}>{paymentMethodLabel(method)}</Text>
      <Text style={[styles.totalValue, { color: c.ink }]}>{money(amount)}</Text>
    </View>) : null}
    <View style={styles.total}>
      <Text translate style={[styles.totalLabel, styles.medium, { color: c.ink }]}>К возврату</Text>
      <Text style={[styles.totalValue, styles.totalMain, { color: c.ink }]}>{refund ? money(refund.amount) : '…'}</Text>
    </View>
  </View>;
}

/** What is confirmed with the money: it was handed over, and what goes back to the stock. */
function Confirmation({ refund, value, onChange, disabled }: {
  refund: Pick<RefundQuote, 'requireFiscalReference' | 'paymentParts' | 'items'>;
  value: RefundApproval;
  onChange: (next: RefundApproval) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const c = usePos();
  const check = (key: 'fundsReturned' | 'restockGoods' | 'restockIngredients', label: string, note?: string) => {
    const checked = value[key] ?? false;
    return <FastPressable accessibilityRole="checkbox" accessibilityLabel={t(label)} accessibilityState={{ checked, disabled }} disabled={disabled}
      onPress={() => onChange({ ...value, [key]: !checked })}
      style={[styles.check, { backgroundColor: c.tile, borderColor: checked ? c.accent : c.tile }, disabled && styles.off]}>
      <View style={[styles.checkBox, checked ? { backgroundColor: c.accent, borderColor: c.accent } : { borderColor: c.muted }]}>
        {checked ? <PwaIcon name="check" size={16} strokeWidth={3} color={c.onColor} /> : null}
      </View>
      <View style={styles.checkText}>
        <Text translate style={[styles.checkLabel, { color: c.ink }]}>{label}</Text>
        {note ? <Text translate style={[styles.note, { color: c.muted }]}>{note}</Text> : null}
      </View>
    </FastPressable>;
  };
  return <View style={styles.checks}>
    {refund.paymentParts.length ? check('fundsReturned', 'Деньги возвращены гостю указанными способами') : null}
    {refund.requireFiscalReference ? <View style={styles.fiscal}>
      <Text translate style={[styles.group, { color: c.muted }]}>Номер чека возврата ККМ</Text>
      <Field accessibilityLabel="Номер чека возврата ККМ" value={value.fiscalRefundReference ?? ''} maxLength={120} editable={!disabled}
        onChangeText={(fiscalRefundReference) => onChange({ ...value, fiscalRefundReference })} />
      <Text translate style={[styles.note, { color: c.muted }]}>Проведите фискальный возврат на ККМ и укажите номер полученного чека.</Text>
    </View> : null}
    {refund.items.length ? check('restockGoods', 'Вернуть на склад пригодные к продаже товары') : null}
    {refund.items.length ? check('restockIngredients', 'Вернуть на склад и ингредиенты блюд', 'Если блюдо не готовили или его не съели.') : null}
  </View>;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const c = usePos();
  return <View style={styles.section}>
    <Text translate style={[styles.group, { color: c.muted }]}>{title}</Text>
    {children}
  </View>;
}

function Pick({ chosen, disabled, translate = false, onPress, children }: {
  chosen: boolean; disabled: boolean; translate?: boolean; onPress: () => void; children: string;
}) {
  return <Tile square kind={chosen ? 'accent' : 'plain'} pressed={chosen} disabled={disabled} translate={translate} lines={3} minHeight={60} style={styles.pick}
    onPress={onPress}>{children}</Tile>;
}

/** The answers at the foot of a window: large tiles in a row, the main one wider. */
export const Actions = ({ children }: { children: ReactNode }) => <View style={styles.actions}>{children}</View>;
export function Action({ kind = 'plain', disabled, onPress, children }: {
  kind?: 'plain' | 'accent' | 'green' | 'red'; disabled?: boolean; onPress: () => void; children: string;
}) {
  return <Tile kind={kind === 'accent' && disabled ? 'plain' : kind} minHeight={56} disabled={disabled} onPress={onPress}
    style={[styles.action, (kind === 'accent' || kind === 'green') && styles.actionMain]} textStyle={styles.actionText}>{children}</Tile>;
}

export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  const c = usePos();
  return <View style={styles.section}>
    <Text accessibilityRole="alert" style={[styles.totalLabel, { color: c.itemRejected }]}>{message}</Text>
    <Tile onPress={retry} style={styles.retry}>Повторить</Tile>
  </View>;
}

const styles = StyleSheet.create({
  loading: { marginVertical: 24 },
  section: { gap: 10 },
  group: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  pick: { flex: 1 },
  count: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  countLabel: { flexShrink: 1, fontSize: 16, lineHeight: 22 },
  note: { fontSize: 14, lineHeight: 19 },
  missing: { marginBottom: 10, fontSize: 15, lineHeight: 20, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: posLayout.gap },
  action: { flex: 1 },
  actionMain: { flex: 1.6 },
  actionText: { fontSize: 17 },
  retry: { alignSelf: 'flex-start' },
  list: { gap: posLayout.joined, borderRadius: posLayout.radius, overflow: 'hidden' },
  card: { gap: 3, paddingVertical: 12, paddingHorizontal: 14 },
  cardTop: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  cardState: { flex: 1, minWidth: 0, fontSize: 17, lineHeight: 23, fontWeight: '500' },
  cardSum: { flexShrink: 0, fontSize: 17, lineHeight: 23, fontWeight: '500', fontVariant: ['tabular-nums'] },
  totals: { gap: 8, paddingVertical: 14, paddingHorizontal: 16, borderRadius: posLayout.radius },
  total: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  totalLabel: { flexShrink: 1, fontSize: 16, lineHeight: 22 },
  medium: { fontWeight: '500' },
  totalValue: { flexShrink: 0, fontSize: 16, lineHeight: 22, fontVariant: ['tabular-nums'] },
  totalMain: { fontSize: 28, lineHeight: 36, fontWeight: '500' },
  checks: { gap: posLayout.joined },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, paddingHorizontal: 14, borderWidth: 2, borderRadius: posLayout.radius },
  checkBox: { width: 24, height: 24, borderRadius: 5, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  checkText: { flex: 1, minWidth: 0 },
  checkLabel: { fontSize: 16, lineHeight: 22 },
  fiscal: { gap: 6, paddingVertical: 8 },
  off: { opacity: 0.6 },
});
