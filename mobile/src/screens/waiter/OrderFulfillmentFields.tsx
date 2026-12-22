import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { usePosOrderSources } from '@/services/api/orderSources';
import { useCart } from '@/store/cart';
import type { Order } from '@/types';
import { useT } from '@/lib/i18n';
import { colors, fontSize, radius, spacing } from '@/theme';
import { TERMINAL_ORDER_TYPES, orderTypeLabel, type TerminalOrderType } from './orderRules';

export function OrderTypeSelect({ value, disabled, onChange }: { value: TerminalOrderType; disabled?: boolean; onChange: (value: TerminalOrderType) => void }) {
  const [expanded, setExpanded] = useState(false);
  return <View style={{ gap: spacing.xs }}>
    <FastPressable accessibilityRole="button" accessibilityLabel="Тип заказа" accessibilityState={{ expanded, disabled }}
      disabled={disabled} onPress={() => setExpanded(!expanded)} style={styles.choice}>
      <PwaIcon name={value === 'dine_in' ? 'grid' : 'transfer'} size={15} color={colors.textSecondary} />
      <Text style={styles.label} translate>{orderTypeLabel(value)}</Text>
      <PwaIcon name="chevronDown" size={14} color={colors.textMuted} />
    </FastPressable>
    {expanded && TERMINAL_ORDER_TYPES.map(({ value: option, label }) =>
      <FastPressable key={option} accessibilityRole="button" accessibilityState={{ selected: value === option }}
        style={styles.choice} onPress={() => { setExpanded(false); onChange(option); }}>
        <Text style={styles.label} translate>{label}</Text>
      </FastPressable>)}
  </View>;
}

/** PWA sourceControl: «Источник заказа» above the menu. The source sets the prices and the dishes, so it is picked before the first dish. */
export function OrderSourceControl({ order, conflict, canChoose, disabled }: { order?: Order; conflict: boolean; canChoose: boolean; disabled?: boolean }) {
  const t = useT();
  const source = useCart((s) => s.orderSourceId);
  const setSource = useCart((s) => s.setOrderSource);
  const clear = useCart((s) => s.clear);
  const hasLines = useCart((s) => s.lines.length > 0);
  const sources = usePosOrderSources();
  const choices = sources.data ?? [];
  if (conflict) return <View style={styles.sourceRow}>
    <Text style={styles.sourceText} translate>У черновика и открытого заказа разные источники.</Text>
    <FastPressable accessibilityRole="button" disabled={disabled} onPress={clear}><Text style={styles.sourceAction} translate>Очистить черновик</Text></FastPressable>
  </View>;
  if (order?.orderSourceNameSnapshot) return <View style={styles.sourceRow}>
    <Text style={styles.sourceLabel}>{t('Источник заказа')} · {order.orderSourceNameSnapshot}</Text>
  </View>;
  if (order || !canChoose || (!choices.length && !source)) return null;
  return <View style={styles.sourceBlock}>
    <View style={styles.sourceField}>
      <Text style={styles.sourceLabel} translate>Источник заказа</Text>
      <Select title="Источник заказа" value={source ?? ''} disabled={hasLines || disabled} style={styles.sourceSelect}
        onChange={(value) => setSource(value || null)}
        options={[{ value: '', label: 'Без источника' },
          ...(source && !choices.some(({ id }) => id === source) ? [{ value: source, label: 'Выбранный источник' }] : []),
          ...choices.map(({ id, name }) => ({ value: id, label: name, translate: false }))]} />
    </View>
    {hasLines ? <Text style={styles.sourceHint} translate>Источник можно выбрать, пока заказ пуст.</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  sourceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  sourceBlock: { gap: spacing.xs, paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  sourceField: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  sourceText: { flex: 1, color: colors.textPrimary, fontSize: fontSize.sm },
  sourceLabel: { color: colors.textSecondary, fontSize: fontSize.sm },
  sourceAction: { color: colors.primary, fontSize: fontSize.sm },
  sourceSelect: { flex: 1, minHeight: 36 },
  sourceHint: { color: colors.textMuted, fontSize: fontSize.xs },
  choice: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, minHeight: 32,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm },
  label: { color: colors.textSecondary, fontSize: 13 },
});
