import { ActivityIndicator, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { colors, fontSize, spacing } from '@/theme';
import { money } from '@/utils/format';
import { useT } from '@/lib/i18n';
import type { Order, PaymentMethod } from '@/types';
import React from 'react';
import { StyleSheet, useWindowDimensions, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { orderLocation } from './orderRules';
import { normalizeAmount, quickCashAmounts, tenderTotals, type TenderAmounts, type TenderMethod } from './paymentAmounts';
import { PaymentQrPreview } from './PaymentQrPreview';
import { SplitBillMenu } from './SplitBillMenu';
import type { AmountSplitMode, SplitMode } from './splitBillModel';

const methods: { key: TenderMethod; label: string; icon: PwaIconName }[] = [
  { key: 'cash', label: 'Наличные', icon: 'cash' },
  { key: 'card', label: 'Карта', icon: 'card' },
  { key: 'qr', label: 'QR-код', icon: 'qr' },
];
const empty = { cash: '', card: '', qr: '' };
const rows = [['7', '8', '9'], ['4', '5', '6'], ['1', '2', '3'], ['.', '0', '⌫']];

export function WidePayment({ order, total, discount, ready, enabled, qrConfigured, qrUrl, served, busy, error, splitOpen = false, onSplitAmount, onSplitItems, onConfirm }: {
  order: Order;
  /** What the guest pays: the check with the chosen promotion. */
  total: number;
  /** «Скидки и акции» under the total. */
  discount?: React.ReactNode;
  /** The promotions are loaded and, for a birthday, confirmed. */
  ready: boolean;
  enabled: PaymentMethod[];
  qrConfigured: boolean;
  /** PWA FullScreenPayment shows the collapsed QR code while QR is selected or has an amount. */
  qrUrl?: string | null;
  served: boolean;
  busy: boolean;
  error: string;
  splitOpen?: boolean;
  onSplitAmount: (mode: AmountSplitMode) => void;
  onSplitItems?: () => void;
  onConfirm: (amounts: TenderAmounts, active: TenderMethod) => void;
}) {
  const t = useT();
  const { width, height } = useWindowDimensions();
  // PWA PaymentKeypad: digits and presets h-[clamp(50px,12dvh,128px)], the last row h-[clamp(56px,10dvh,80px)];
  // gaps 10 (lg 12); panel padding 16 / 28 from 900 / 40 from 1280; type steps up from 1024 (lg).
  const keyHeight = Math.min(128, Math.max(50, height * 0.12));
  const lastRowHeight = Math.min(80, Math.max(56, height * 0.1));
  const large = width >= 1024;
  const keypadLayout = { padding: width >= 1280 ? 40 : width >= 900 ? 28 : 16 };
  const rowGap = { gap: large ? 12 : 10 };
  // PWA checkout column: p-5, min-[900px]:p-8, xl:p-10; method rows px-3, min-[900px]:px-4.
  const checkoutPadding = { padding: width >= 1280 ? 40 : width >= 900 ? 32 : 20 };
  const methodPadding = { paddingHorizontal: width >= 900 ? 16 : 12 };
  const [draft, setDraft] = React.useState(empty);
  const [active, setActive] = React.useState<TenderMethod>();
  const replaceAmount = React.useRef(true);
  const available = methods.filter(({ key }) => enabled.includes(key));
  const selected = active && enabled.includes(active) ? active : undefined;
  const entered: TenderAmounts = {
    cash: enabled.includes('cash') ? Number(draft.cash) || 0 : 0,
    card: enabled.includes('card') ? Number(draft.card) || 0 : 0,
    qr: enabled.includes('qr') ? Number(draft.qr) || 0 : 0,
  };
  const { amounts, remaining, change, over } = tenderTotals(total, entered);
  const showQrWarning = !qrConfigured && (selected === 'qr' || entered.qr > 0);
  const qrMissing = !qrConfigured && (entered.qr > 0 || total === 0 && selected === 'qr');
  const presets = enabled.includes('cash') ? quickCashAmounts(amounts.cash + remaining) : [];
  const canConfirm = ready && !!selected && served && !busy && !remaining && !over && !qrMissing;
  // PWA FullScreenPayment: «Разделить» открывает меню режимов; недоступные режимы серые.
  const canSplitAmount = available.some(({ key }) => key !== 'qr' || qrConfigured) && Math.round(total * 100) >= 2;
  const availableSplitModes: SplitMode[] = [];
  if (served && canSplitAmount) availableSplitModes.push('amount', 'equal');
  if (served && onSplitItems) availableSplitModes.push('items');

  function activate(method: TenderMethod) {
    if (selected !== method) replaceAmount.current = true;
    setActive(method);
    if (entered[method] > 0) return;
    replaceAmount.current = true;
    if (remaining > 0) setDraft((current) => ({ ...current, [method]: String(remaining) }));
    else if (!over && available.filter(({ key }) => entered[key] > 0).length === 1) {
      setDraft({ ...empty, [method]: String(total) });
    }
  }

  function changeAmount(method: TenderMethod, value: string) {
    const next = normalizeAmount(value);
    if (next === null) return;
    setDraft((current) => ({ ...current, [method]: next }));
    replaceAmount.current = false;
  }

  function pressKey(key: string) {
    if (!selected) return;
    const value = draft[selected];
    if (key === 'C') changeAmount(selected, '');
    else if (key === '⌫') changeAmount(selected, value.slice(0, -1));
    else {
      const base = replaceAmount.current || value === '0' && key !== '.' ? '' : value;
      changeAmount(selected, base + key);
    }
  }

  function exactAmount() {
    if (!selected) return;
    const other = available.reduce((sum, { key }) => key === selected ? sum : sum + Math.round(entered[key] * 100), 0);
    changeAmount(selected, String(Math.max(0, Math.round(total * 100) - other) / 100));
    replaceAmount.current = true;
  }

  return (
    <View style={styles.layout}>
      {/* PWA PaymentKeypad: labelled groups for the amount keypad and the cash presets, at most 672 wide. */}
      <View style={[styles.keypadPanel, keypadLayout]}>
        <View style={[styles.keypad, rowGap]} accessibilityLabel={t('Клавиатура ввода суммы')}>
          {presets.length > 0 && <View style={[styles.buttonRow, rowGap]} accessibilityLabel={t('Быстрые суммы наличными')}>
            {presets.map((preset) => <PaymentKey key={preset} height={keyHeight} label={money(preset)}
              textStyle={{ fontSize: large ? 30 : 20, fontWeight: '600' }}
              disabled={busy || !!selected && selected !== 'cash'} onPress={() => {
                setActive('cash');
                changeAmount('cash', String(preset));
                replaceAmount.current = true;
              }} />)}
          </View>}
          {rows.map((row) => <View key={row[0]} style={[styles.buttonRow, rowGap]}>
            {row.map((key) => <PaymentKey key={key} height={keyHeight} label={key}
              textStyle={{ fontSize: large ? 36 : 24, fontWeight: '500' }}
              accessibilityLabel={key === '⌫' ? t('Стереть цифру') : undefined}
              disabled={busy || !selected} onPress={() => pressKey(key)} />)}
          </View>)}
          <View style={[styles.buttonRow, rowGap]}>
            <PaymentKey height={lastRowHeight} label="Точная сумма" disabled={busy || !selected} wide onPress={exactAmount}
              textStyle={{ fontSize: large ? 20 : 18, fontWeight: '600' }} />
            <PaymentKey height={lastRowHeight} label="C" accessibilityLabel={t('Очистить сумму')}
              textStyle={{ fontSize: large ? 30 : 24, fontWeight: '500' }}
              disabled={busy || !selected} onPress={() => pressKey('C')} />
          </View>
        </View>
      </View>
      <View style={styles.checkoutColumn}>
        <View style={[styles.checkout, checkoutPadding]}>
          <View>
            <Text style={styles.place}>{orderLocation(order)}</Text>
            <View style={styles.summary}>
              <Text style={styles.dueLabel} translate>К оплате</Text>
              <Text style={[styles.total, width >= 1280 && styles.totalXl]}>{money(total)}</Text>
            </View>
            {discount ? <View style={styles.discount}>{discount}</View> : null}
          </View>

          {!served && <Text style={styles.servedAlert} accessibilityRole="alert" translate>Нельзя принять оплату: есть неподанные блюда.</Text>}

          {available.length > 0 ? <View accessibilityLabel={t('Способ оплаты')}>
            <Text style={styles.legend} translate>Способ оплаты</Text>
            <View style={styles.methods}>
              {available.map(({ key, icon, label }) => {
                const isSelected = selected === key;
                return (
                  <View key={key} style={[styles.method, methodPadding, isSelected && styles.methodSelected]}>
                    {/* ring-1 ring-inset ring-primary/30 inside the primary border of the chosen method. */}
                    {isSelected && <View pointerEvents="none" style={styles.methodRing} />}
                    <View style={styles.methodRow}>
                      <FastPressable accessibilityRole="button" accessibilityState={{ selected: isSelected, disabled: busy }}
                        style={styles.methodLabel} disabled={busy} onPress={() => activate(key)}>
                        <PwaIcon size={20} name={icon} color={isSelected ? colors.primary : colors.textMuted} />
                        <Text style={styles.methodText} translate>{label}</Text>
                      </FastPressable>
                      <View style={styles.amount}>
                        <TextInput accessibilityLabel={label} value={draft[key]} placeholder="0" placeholderTextColor={colors.textLight}
                          showSoftInputOnFocus={false} style={[styles.input, large && styles.inputLarge]} editable={!busy}
                          onPressIn={() => activate(key)} onFocus={() => setActive(key)}
                          onChangeText={(value) => changeAmount(key, value)} />
                        <Text style={styles.currency}>с</Text>
                      </View>
                    </View>
                    {key === 'cash' && !over && change > 0 && <Text style={styles.change} translate>{`Сдача ${money(change)}`}</Text>}
                  </View>
                );
              })}
            </View>
          </View> : <Text style={styles.warning} accessibilityRole="alert" translate>Нет доступных способов оплаты</Text>}

          {showQrWarning && <Text style={styles.warning} accessibilityRole="alert" translate>QR-код не загружен. Добавьте его в настройках или выберите другой способ оплаты.</Text>}
          {qrUrl && (selected === 'qr' || entered.qr > 0) ? <PaymentQrPreview url={qrUrl} /> : null}

          <View style={styles.remaining}>
            {over ? <Text style={styles.danger} accessibilityRole="alert" translate>Сумма превышает итог заказа</Text> : (
              <View style={styles.remainingRow}>
                <Text style={styles.remainingLabel} translate>Осталось к оплате</Text>
                <Text style={styles.remainingValue}>{money(remaining)}</Text>
              </View>
            )}
            {!!error && <Text style={styles.danger} accessibilityRole="alert">{error}</Text>}
          </View>

          <View style={styles.actions}>
            <View style={styles.actionGrow}>
              <SplitBillMenu modes={['amount', 'items', 'equal']} availableModes={availableSplitModes}
                disabled={busy || splitOpen || !ready || !availableSplitModes.length} buttonStyle={[styles.actionButton, styles.secondaryButton]}
                trigger={() => <Text style={styles.secondaryText} numberOfLines={1} translate>Разделить</Text>}
                onSelect={(mode) => { if (mode === 'items') onSplitItems?.(); else onSplitAmount(mode); }} />
            </View>
            <PaymentKey height={48} label="Принять оплату" primary grow loading={busy} style={styles.actionButton}
              textStyle={styles.primaryActionText} disabled={!canConfirm}
              onPress={() => { if (canConfirm && selected) onConfirm(amounts, selected); }} />
          </View>
        </View>
      </View>
    </View>
  );
}

function PaymentKey({ label, height, wide, grow, primary, loading, disabled, accessibilityLabel, onPress, style, textStyle }: {
  label: string; height: number; wide?: boolean; grow?: boolean; primary?: boolean; loading?: boolean; style?: ViewStyle; textStyle?: TextStyle;
  disabled: boolean; accessibilityLabel?: string; onPress: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const motion = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={[grow ? styles.actionGrow : { flex: wide ? 2 : 1 }, motion]}>
      <FastPressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled, busy: !!loading }}
        disabled={disabled}
        style={({ pressed }) => [styles.key, { minHeight: height }, style, primary && styles.primary,
          disabled && styles.disabled, pressed && !primary && styles.pressed]}
        onPress={() => {
          // PWA animatePaymentButton: scale 1 → 0.96 → 1 over 160 ms.
          if (!reduceMotion) scale.value = withSequence(withTiming(0.96, { duration: 48 }), withTiming(1, { duration: 112 }));
          onPress();
        }}>
        {loading ? <ActivityIndicator color={colors.white} /> : (
          <Text style={[styles.keyText, textStyle, primary && styles.primaryText]} translate>{label}</Text>
        )}
      </FastPressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layout: { flexDirection: 'row', flexGrow: 1, minHeight: '100%' },
  keypadPanel: { flex: 2, minWidth: 0, alignItems: 'center', borderRightWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  keypad: { width: '100%', maxWidth: 672 },
  checkoutColumn: { flex: 3, minWidth: 0, backgroundColor: colors.card },
  // mx-auto w-full max-w-3xl flex-col gap-5.
  checkout: { flexGrow: 1, width: '100%', maxWidth: 768, alignSelf: 'center', gap: 20 },
  place: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  // mt-2 flex-wrap items-baseline justify-between gap-x-4 gap-y-1.
  summary: { marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 16, rowGap: 4 },
  dueLabel: { fontSize: fontSize.lg, lineHeight: 28, fontWeight: '500', color: colors.textSecondary },
  discount: { marginTop: spacing.sm },
  total: { fontSize: 30, lineHeight: 36, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  totalXl: { fontSize: 36, lineHeight: 40 },
  servedAlert: { borderRadius: 12, backgroundColor: colors.warningSoft, paddingHorizontal: 12, paddingVertical: 8, fontSize: fontSize.sm, lineHeight: 20, color: colors.warning },
  legend: { marginBottom: 8, fontSize: fontSize.sm, lineHeight: 20, fontWeight: '500', color: colors.textSecondary },
  methods: { gap: 8 },
  method: { minHeight: 56, justifyContent: 'center', paddingVertical: 8, borderWidth: 1, borderRadius: 12, borderColor: colors.border },
  methodSelected: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  methodRing: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderWidth: 1, borderRadius: 11, borderColor: 'rgba(0, 91, 255, 0.3)' },
  // grid-cols-[minmax(0,1fr)_minmax(5.5rem,40%)] gap-x-3.
  methodRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  methodLabel: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch' },
  methodText: { flexShrink: 1, fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  amount: { width: '40%', minWidth: 88, flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  input: { flex: 1, minWidth: 0, paddingVertical: 4, paddingHorizontal: 0, textAlign: 'right', fontSize: fontSize.xl, lineHeight: 28,
    fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  inputLarge: { fontSize: fontSize.xxl, lineHeight: 32 },
  // The «с» sits on the amount's baseline.
  currency: { marginBottom: 6, fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  change: { textAlign: 'right', fontSize: fontSize.sm, lineHeight: 20, color: colors.textSecondary },
  warning: { fontSize: fontSize.sm, lineHeight: 20, color: colors.warning },
  danger: { fontSize: fontSize.sm, lineHeight: 20, color: colors.danger },
  // space-y-2 border-t pt-4 text-sm.
  remaining: { gap: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16 },
  remainingRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  remainingLabel: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  remainingValue: { fontSize: fontSize.sm, lineHeight: 20, fontWeight: '500', color: colors.textPrimary },
  // mt-auto flex-wrap items-center gap-3 border-t pt-4; both buttons btn-lg grow.
  actions: { marginTop: 'auto', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16 },
  actionGrow: { flexGrow: 1 },
  actionButton: { height: 48, minHeight: 48, paddingHorizontal: 20 },
  secondaryButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.white },
  secondaryText: { fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  primaryActionText: { fontSize: fontSize.base, fontWeight: '600' },
  buttonRow: { flexDirection: 'row' },
  key: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  keyText: { textAlign: 'center', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  primary: { backgroundColor: colors.primary, borderColor: colors.primary },
  primaryText: { color: colors.white },
  // enabled:active:bg-background.
  pressed: { backgroundColor: colors.background },
  disabled: { opacity: 0.5 },
});
