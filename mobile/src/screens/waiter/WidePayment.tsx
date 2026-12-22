import { ActivityIndicator, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon, type PwaIconName } from '@/components/PwaIcon';
import { colors, fontSize, spacing } from '@/theme';
import { money } from '@/utils/format';
import { useT } from '@/lib/i18n';
import type { Order, PaymentMethod } from '@/types';
import React from 'react';
import { StyleSheet, useWindowDimensions, type TextStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { orderLocation } from './orderRules';
import { normalizeAmount, quickCashAmounts, tenderTotals, type TenderAmounts, type TenderMethod } from './paymentAmounts';
import { PaymentQrPreview } from './PaymentQrPreview';
import { SplitBillMenu } from './SplitBillMenu';
import { usePos } from '@/theme/pos';
import type { AmountSplitMode, SplitMode } from './splitBillModel';

const methods: { key: TenderMethod; label: string; icon: PwaIconName }[] = [
  { key: 'cash', label: 'Наличные', icon: 'cash' },
  { key: 'card', label: 'Карта', icon: 'card' },
  { key: 'qr', label: 'QR-код', icon: 'qr' },
];
const empty = { cash: '', card: '', qr: '' };
const rows = [['7', '8', '9'], ['4', '5', '6'], ['1', '2', '3'], ['.', '0', '⌫']];

export function WidePayment({ order, total, discount, ready, enabled, qrConfigured, qrUrl, served, busy, error, splitOpen = false, printOption, onSplitAmount, onSplitItems, onConfirm }: {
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
  /** «Напечатать товарный чек». */
  printOption?: React.ReactNode;
  onSplitAmount: (mode: AmountSplitMode) => void;
  onSplitItems?: () => void;
  onConfirm: (amounts: TenderAmounts, active: TenderMethod) => void;
}) {
  const t = useT();
  const { width, height } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  /** The panels reach the edge of the screen, their keys stay above the system bar. */
  const aboveBar = (padding: number) => ({ paddingBottom: Math.max(padding, bottom ? bottom + 8 : 0) });
  // Everything fits the screen: spacing and row heights follow the window height (vh of the PWA), so nothing scrolls.
  const vh = (least: number, share: number, most: number) => Math.min(most, Math.max(least, height * share / 100));
  const large = width >= 1024, huge = width >= 1280;
  const size = (base: number, onLarge: number, onHuge: number) => ({ fontSize: huge ? onHuge : large ? onLarge : base });
  const keypadSpace = huge ? 32 : width >= 900 ? 24 : 16;
  const keypadPadding = { padding: keypadSpace, ...aboveBar(keypadSpace) };
  const keyGap = { gap: huge ? 16 : 12 };
  const rowHeight = vh(56, 8.5, 80);
  const checkoutSpace = { gap: vh(12, 2.2, 24), paddingVertical: vh(16, 3, 40), paddingHorizontal: huge ? 48 : width >= 900 ? 32 : 20, ...aboveBar(vh(16, 3, 40)) };
  const methodSize = { minHeight: rowHeight, paddingHorizontal: width >= 900 ? 20 : 12 };
  const methodGap = vh(8, 1.2, 12);
  const actionText = { fontSize: huge ? 20 : 18 };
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
  const qrCode = qrUrl && (selected === 'qr' || entered.qr > 0) ? qrUrl : null;
  const qrMissing = !qrConfigured && (entered.qr > 0 || total === 0 && selected === 'qr');
  const cashDue = amounts.cash + remaining;
  // Shown from the order total when nothing is left for cash, so the row keeps its place and the keys never jump.
  const presets = enabled.includes('cash') ? quickCashAmounts(cashDue > 0 ? cashDue : total) : [];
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
      {/* PWA PaymentKeypad: quick cash sums, digits, then «Точная сумма» and C, all in equal rows that fill the column. */}
      <View style={[styles.keypadPanel, keypadPadding]}>
        <View style={[styles.keypad, keyGap]} accessibilityLabel={t('Клавиатура ввода суммы')}>
          {enabled.includes('cash') && <View style={[styles.buttonRow, keyGap]} accessibilityLabel={t('Быстрые суммы наличными')}>
            {[0, 1].map((index) => presets[index] === undefined ? <View key={index} style={styles.noPreset} />
              : <PaymentKey key={index} label={money(presets[index])} textStyle={{ ...size(24, 30, 36), fontWeight: '600' }}
                disabled={busy || cashDue <= 0 || !!selected && selected !== 'cash'} onPress={() => {
                  setActive('cash');
                  changeAmount('cash', String(presets[index]));
                  replaceAmount.current = true;
                }} />)}
          </View>}
          {rows.map((row) => <View key={row[0]} style={[styles.buttonRow, keyGap]}>
            {row.map((key) => <PaymentKey key={key} label={key} textStyle={{ ...size(30, 36, 48), fontWeight: '500' }}
              accessibilityLabel={key === '⌫' ? t('Стереть цифру') : undefined}
              disabled={busy || !selected} onPress={() => pressKey(key)} />)}
          </View>)}
          <View style={[styles.buttonRow, keyGap]}>
            <PaymentKey label="Точная сумма" disabled={busy || !selected} wide onPress={exactAmount} textStyle={{ ...size(20, 24, 24), fontWeight: '600' }} />
            <PaymentKey label="C" accessibilityLabel={t('Очистить сумму')} textStyle={{ ...size(30, 36, 36), fontWeight: '500' }}
              disabled={busy || !selected} onPress={() => pressKey('C')} />
          </View>
        </View>
      </View>
      <View style={styles.checkoutColumn}>
        <View style={[styles.checkout, checkoutSpace]}>
          <View>
            <Text style={styles.place}>{orderLocation(order)}</Text>
            <View style={styles.summary}>
              <Text style={[styles.dueLabel, huge && styles.dueLabelHuge]} translate>К оплате</Text>
              <Text style={[styles.total, huge && styles.totalHuge]}>{money(total)}</Text>
            </View>
            {discount ? <View style={styles.discount}>{discount}</View> : null}
          </View>

          {!served && <Text style={styles.servedAlert} accessibilityRole="alert" translate>Нельзя принять оплату: есть неподанные блюда.</Text>}

          {available.length > 0 ? <View accessibilityLabel={t('Способ оплаты')}>
            <Text style={[styles.legend, { marginBottom: methodGap }]} translate>Способ оплаты</Text>
            <View style={{ gap: methodGap }}>
              {available.map(({ key, icon, label }) => {
                const isSelected = selected === key;
                return (
                  <View key={key} style={[styles.method, methodSize, isSelected && styles.methodSelected]}>
                    {/* ring-1 ring-inset ring-primary/30 inside the primary border of the chosen method. */}
                    {isSelected && <View pointerEvents="none" style={styles.methodRing} />}
                    <View style={styles.methodRow}>
                      <FastPressable accessibilityRole="button" accessibilityState={{ selected: isSelected, disabled: busy }}
                        style={styles.methodLabel} disabled={busy} onPress={() => activate(key)}>
                        <PwaIcon size={20} name={icon} color={isSelected ? colors.primary : colors.textMuted} />
                        <View style={styles.methodName}>
                          <Text style={[styles.methodText, actionText]} translate>{label}</Text>
                          {/* The change sits under «Наличные», so the row keeps its height. */}
                          {key === 'cash' && !over && change > 0 ? <Text style={styles.change} translate>{`Сдача ${money(change)}`}</Text> : null}
                        </View>
                      </FastPressable>
                      <View style={styles.amount}>
                        <TextInput accessibilityLabel={label} value={draft[key]} placeholder="0" placeholderTextColor={colors.textLight}
                          showSoftInputOnFocus={false} style={[styles.input, large && styles.inputLarge]} editable={!busy}
                          onPressIn={() => activate(key)} onFocus={() => setActive(key)}
                          onChangeText={(value) => changeAmount(key, value)} />
                        <Text style={styles.currency}>с</Text>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          </View> : <Text style={styles.warning} accessibilityRole="alert" translate>Нет доступных способов оплаты</Text>}

          {showQrWarning && <Text style={styles.warning} accessibilityRole="alert" translate>QR-код не загружен. Добавьте его в настройках или выберите другой способ оплаты.</Text>}

          <View style={[styles.remaining, { paddingTop: vh(8, 1.5, 16) }]}>
            {over ? <Text style={styles.danger} accessibilityRole="alert" translate>Сумма превышает итог заказа</Text> : (
              <View style={styles.remainingRow}>
                <Text style={styles.remainingLabel} translate>Осталось к оплате</Text>
                <Text style={styles.remainingValue}>{money(remaining)}</Text>
              </View>
            )}
            {/* «Напечатать товарный чек» and the QR for the guest share one row. */}
            {printOption || qrCode ? <View style={styles.options}>
              {printOption}
              {qrCode ? <View style={styles.qrLink}><PaymentQrPreview modal url={qrCode} amount={entered.qr > 0 ? entered.qr : total} /></View> : null}
            </View> : null}
            {!!error && <Text style={styles.danger} accessibilityRole="alert">{error}</Text>}
          </View>

          <View style={[styles.actions, { paddingTop: vh(8, 1.5, 16) }]}>
            <View style={styles.actionGrow}>
              <SplitBillMenu modes={['amount', 'items', 'equal']} availableModes={availableSplitModes}
                disabled={busy || splitOpen || !ready || !availableSplitModes.length} buttonStyle={[styles.key, { height: rowHeight }]}
                trigger={() => <Text style={[styles.keyText, styles.secondaryText, actionText]} numberOfLines={1} translate>Разделить</Text>}
                onSelect={(mode) => { if (mode === 'items') onSplitItems?.(); else onSplitAmount(mode); }} />
            </View>
            <PaymentKey height={rowHeight} label="Принять оплату" accept loading={busy} textStyle={{ ...actionText, fontWeight: '600' }}
              disabled={!canConfirm} onPress={() => { if (canConfirm && selected) onConfirm(amounts, selected); }} />
          </View>
        </View>
      </View>
    </View>
  );
}

function PaymentKey({ label, height, wide, accept, loading, disabled, accessibilityLabel, onPress, textStyle }: {
  label: string;
  /** Without one the key fills its row. */
  height?: number;
  /** Two columns and the gap between them. */
  wide?: boolean;
  /** Taking the money is the one green button of the payment screens. */
  accept?: boolean;
  loading?: boolean; textStyle?: TextStyle;
  disabled: boolean; accessibilityLabel?: string; onPress: () => void;
}) {
  const till = usePos();
  const huge = useWindowDimensions().width >= 1280;
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const motion = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const green = disabled ? till.greenOff : till.green;
  const text = <Text style={[styles.keyText, textStyle, accept && { color: disabled ? till.greenOffInk : till.onColor }]} translate>{label}</Text>;
  return (
    <Animated.View style={[accept ? styles.actionGrow : wide ? { flexGrow: 2, flexBasis: huge ? 16 : 12 } : { flexGrow: 1, flexBasis: 0 }, motion]}>
      <FastPressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled, busy: !!loading }}
        disabled={disabled}
        style={({ pressed }) => [styles.key, height ? { height } : styles.keyFill, accept ? { backgroundColor: green, borderColor: green } : disabled && styles.disabled,
          pressed && !accept && styles.pressed]}
        onPress={() => {
          // PWA animatePaymentButton: scale 1 → 0.96 → 1 over 160 ms.
          if (!reduceMotion) scale.value = withSequence(withTiming(0.96, { duration: 48 }), withTiming(1, { duration: 112 }));
          onPress();
        }}>
        {loading ? <ActivityIndicator color={colors.white} /> : height ? text : <View style={styles.keyLabel}>{text}</View>}
      </FastPressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // PWA: h-full min-h-[36rem] grid-cols-[9fr 11fr].
  layout: { flexDirection: 'row', flexGrow: 1, minHeight: 576 },
  // In shares of the width: with flex the padding of a panel would be added on top of its part.
  keypadPanel: { width: '45%', alignItems: 'center', borderRightWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  keypad: { flex: 1, width: '100%', maxWidth: 896 },
  noPreset: { flex: 1, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 12 },
  checkoutColumn: { width: '55%', backgroundColor: colors.card },
  checkout: { flexGrow: 1, width: '100%', maxWidth: 1024, alignSelf: 'center' },
  place: { fontSize: 16, lineHeight: 24, color: colors.textMuted },
  summary: { marginTop: 4, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 16, rowGap: 4 },
  dueLabel: { fontSize: 20, lineHeight: 28, fontWeight: '500', color: colors.textSecondary },
  dueLabelHuge: { fontSize: 24, lineHeight: 32 },
  discount: { marginTop: spacing.sm },
  total: { fontSize: 36, lineHeight: 40, fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  totalHuge: { fontSize: 48, lineHeight: 52 },
  servedAlert: { borderRadius: 12, backgroundColor: colors.warningSoft, paddingHorizontal: 12, paddingVertical: 8, fontSize: fontSize.sm, lineHeight: 20, color: colors.warning },
  legend: { fontSize: 16, lineHeight: 24, fontWeight: '500', color: colors.textSecondary },
  method: { justifyContent: 'center', paddingVertical: 6, borderWidth: 1, borderRadius: 12, borderColor: colors.border },
  methodSelected: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  methodRing: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderWidth: 1, borderRadius: 11, borderColor: 'rgba(0, 91, 255, 0.3)' },
  // grid-cols-[minmax(0,1fr)_minmax(5.5rem,40%)] gap-x-3.
  methodRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  methodLabel: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch' },
  methodName: { flexShrink: 1, minWidth: 0 },
  methodText: { fontWeight: '500', color: colors.textPrimary },
  amount: { width: '40%', minWidth: 88, flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  input: { flex: 1, minWidth: 0, paddingVertical: 4, paddingHorizontal: 0, textAlign: 'right', fontSize: 24, lineHeight: 32,
    fontWeight: '600', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  inputLarge: { fontSize: 30, lineHeight: 36 },
  // The «с» sits on the amount's baseline.
  currency: { marginBottom: 6, fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted },
  change: { fontSize: fontSize.sm, lineHeight: 18, color: colors.textSecondary },
  warning: { fontSize: fontSize.sm, lineHeight: 20, color: colors.warning },
  danger: { fontSize: 16, lineHeight: 24, color: colors.danger },
  remaining: { gap: 8, borderTopWidth: 1, borderTopColor: colors.border },
  remainingRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  remainingLabel: { fontSize: 16, lineHeight: 24, color: colors.textMuted },
  remainingValue: { fontSize: 16, lineHeight: 24, fontWeight: '500', color: colors.textPrimary },
  options: { minHeight: 36, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 16 },
  qrLink: { marginLeft: 'auto' },
  actions: { marginTop: 'auto', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: colors.border },
  actionGrow: { flexGrow: 1 },
  secondaryText: { fontWeight: '500' },
  buttonRow: { flex: 1, minHeight: 52, flexDirection: 'row' },
  key: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  keyFill: { flex: 1, paddingHorizontal: 4 },
  // Out of the flow, so the size of the figures does not make one row of keys taller than another.
  keyLabel: { position: 'absolute', top: 0, right: 4, bottom: 0, left: 4, alignItems: 'center', justifyContent: 'center' },
  keyText: { textAlign: 'center', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  // enabled:active:bg-background.
  pressed: { backgroundColor: colors.background },
  disabled: { opacity: 0.5 },
});
