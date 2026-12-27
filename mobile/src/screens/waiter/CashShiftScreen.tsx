import React from 'react';
import { StyleSheet } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Field, Toggle } from '@/components/ui';
import { colors, fontSize } from '@/theme';
import { money } from '@/utils/format';
import { normalizeAmount } from './paymentAmounts';
import { PaymentKey, PaymentKeypad, useMoneyScreen } from './PaymentKeypad';

/**
 * Opening and closing a cash shift on the till, laid out as the payment screen: the keypad on the left, the counted cash
 * on the right. `expected` is set when the shift closes: the difference shows while the cash is typed in (PWA CashShiftScreen).
 */
export function CashShiftScreen({ title, expected, amount, onAmount, comment, onComment, employeeShifts, valid, busy, error, onClose, onSubmit }: {
  title: string;
  expected: number | null;
  amount: string;
  onAmount: (amount: string) => void;
  comment: string;
  onComment: (comment: string) => void;
  /** «Закрыть смены сотрудников», for those who may do it. */
  employeeShifts?: { checked: boolean; onChange: (checked: boolean) => void };
  valid: boolean;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const { vh, huge, large, roomy, rowHeight, checkoutSpace, actionText } = useMoneyScreen();
  const closing = expected !== null;
  const difference = closing && valid ? Math.round(Number(amount) * 100 - expected * 100) / 100 : null;
  const heading = [styles.heading, huge && styles.headingHuge];
  const boxed = { paddingHorizontal: roomy ? 20 : 12 };

  function change(value: string) {
    const next = normalizeAmount(value);
    if (next !== null) onAmount(next);
  }
  function pressKey(key: string) {
    if (key === 'C') onAmount('');
    else if (key === '⌫') onAmount(amount.slice(0, -1));
    else change((amount === '0' && key !== '.' ? '' : amount) + key);
  }

  return (
    <BottomSheet visible fullScreen dismissible={!busy} title={title} onClose={onClose} hideHandle draggable={false}
      panelStyle={styles.window} paddingBottomInset={0} bodyStyle={styles.body}>
      <SheetScrollView contentContainerStyle={styles.layout} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {/* The wide key: nothing in the drawer when the shift opens, as much as expected when it closes. */}
        <PaymentKeypad disabled={busy} onKey={pressKey} exactLabel={closing ? 'По расчёту' : 'Размена нет'}
          onExact={() => change(String(Math.max(0, expected ?? 0)))} />
        <View style={styles.column}>
          <View style={[styles.checkout, checkoutSpace]}>
            {closing ? <View style={styles.expected}>
              <Text style={heading} translate>По расчёту в кассе</Text>
              <Text style={[styles.total, huge && styles.totalHuge]}>{money(expected)}</Text>
            </View> : <Text style={heading} translate>Пересчитайте наличные в ящике</Text>}

            <View style={[styles.amount, boxed, { minHeight: vh(64, 10, 96) }]}>
              <View pointerEvents="none" style={styles.ring} />
              <PwaIcon name="cash" size={20} color={colors.primary} />
              <Text style={[styles.amountLabel, actionText]} translate>{closing ? 'Осталось в ящике' : 'Остаток в кассе'}</Text>
              <View style={styles.amountValue}>
                <TextInput autoFocus showSoftInputOnFocus={false} editable={!busy} value={amount} onChangeText={change} placeholder="0"
                  placeholderTextColor={colors.textLight} accessibilityLabel={closing ? 'Осталось в ящике' : 'Остаток в кассе'}
                  style={[styles.input, large && styles.inputLarge]} />
                <Text style={styles.currency}>с</Text>
              </View>
            </View>

            {closing ? <>
              <View accessibilityLiveRegion="polite" style={styles.difference}>
                <Text style={styles.differenceLabel} translate>{difference === null || difference === 0 ? 'Разница' : difference < 0 ? 'Недостача' : 'Излишек'}</Text>
                <Text style={[styles.differenceValue, { color: difference === null ? colors.textLight : difference === 0 ? colors.success
                  : difference < 0 ? colors.danger : colors.warning }]}>{difference === null ? '—' : money(Math.abs(difference))}</Text>
              </View>
              <Field label="Комментарий" value={comment} maxLength={500} editable={!busy} onChangeText={onComment} style={styles.comment} />
              {employeeShifts ? <View style={[styles.shifts, boxed]}>
                <Text style={styles.shiftsLabel} translate>Закрыть смены сотрудников</Text>
                <Toggle accessibilityLabel="Закрыть смены сотрудников" checked={employeeShifts.checked} disabled={busy} onChange={employeeShifts.onChange} />
              </View> : null}
              <Text style={styles.hint} translate>Если забираете выручку, сначала проведите инкассацию. При закрытии укажите сумму, которую оставили в ящике.</Text>
            </> : <Text style={styles.hint} translate>Если размена нет, введите 0.</Text>}

            {error ? <Text accessibilityRole="alert" style={[styles.hint, styles.error]}>{error}</Text> : null}

            <View style={[styles.actions, { paddingTop: vh(8, 1.5, 16) }]}>
              <PaymentKey height={rowHeight} label="Отмена" disabled={busy} onPress={onClose} textStyle={{ ...actionText, fontWeight: '500' }} />
              <PaymentKey height={rowHeight} accept label={closing ? 'Закрыть смену' : 'Открыть смену'} loading={busy} disabled={!valid || busy}
                onPress={onSubmit} textStyle={{ ...actionText, fontWeight: '600' }} />
            </View>
          </View>
        </View>
      </SheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  window: { width: '100%', maxWidth: undefined },
  body: { paddingHorizontal: 0, paddingVertical: 0 },
  // PWA: h-full min-h-[32rem] grid-cols-[9fr 11fr].
  layout: { flexDirection: 'row', flexGrow: 1, minHeight: 512 },
  column: { width: '55%', backgroundColor: colors.card },
  checkout: { flexGrow: 1, width: '100%', maxWidth: 1024, alignSelf: 'center' },
  expected: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 16, rowGap: 4 },
  heading: { fontSize: 20, lineHeight: 28, fontWeight: '500', color: colors.textSecondary },
  headingHuge: { fontSize: 24, lineHeight: 32 },
  total: { fontSize: 36, lineHeight: 40, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  totalHuge: { fontSize: 48, lineHeight: 52 },
  amount: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, borderWidth: 1, borderRadius: 12, borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  ring: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderWidth: 1, borderRadius: 11, borderColor: 'rgba(0, 91, 255, 0.3)' },
  amountLabel: { flex: 1, minWidth: 0, fontWeight: '500', color: colors.textPrimary },
  amountValue: { width: '50%', minWidth: 112, flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  input: { flex: 1, minWidth: 0, paddingVertical: 4, paddingHorizontal: 0, textAlign: 'right', fontSize: 30, lineHeight: 38,
    fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  inputLarge: { fontSize: 36, lineHeight: 44 },
  currency: { marginBottom: 8, fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  difference: { minHeight: 32, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  differenceLabel: { fontSize: 18, lineHeight: 26, color: colors.textMuted },
  differenceValue: { fontSize: 24, lineHeight: 32, fontWeight: '600', fontVariant: ['tabular-nums'] },
  comment: { height: 56, fontSize: 18 },
  shifts: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  shiftsLabel: { flex: 1, fontSize: 18, color: colors.textPrimary },
  hint: { fontSize: 16, lineHeight: 24, color: colors.textMuted },
  error: { color: colors.danger },
  actions: { marginTop: 'auto', flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: colors.border },
});
