import { useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Field } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useSplitOrder } from '@/services/api/splitOrder';
import { colors, radius, spacing } from '@/theme';
import { posLayout, usePosPalette } from '@/theme/pos';
import { displayOrderNumber, money, orderItemDisplayName } from '@/utils/format';
import type { Order } from '@/types';
import { canSplitOrder, splitItemCanChangeQuantity, splitOrderItems, splitOrderLines } from './splitOrderPlan';

export function SplitOrderSheet({ order, onClose, onSplit }: {
  order: Order;
  onClose: () => void;
  onSplit: (source: Order, next: Order) => void;
}) {
  const { width } = useWindowDimensions();
  const tablet = width >= 768;
  const t = useT();
  const till = usePosPalette();
  const mutation = useSplitOrder();
  const [selected, setSelected] = useState<Record<string, string>>({});
  const request = useRef<{ payload: string; key: string } | undefined>(undefined);
  const submitting = useRef(false);
  const mounted = useRef(true);
  const items = splitOrderItems(order);
  const { lines, keepsSource } = splitOrderLines(items, selected);
  const valid = canSplitOrder(order) && lines.length > 0 && keepsSource;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function change(id: string, value?: string) {
    mutation.reset();
    setSelected((current) => {
      if (value !== undefined) return { ...current, [id]: value };
      const remaining = { ...current };
      delete remaining[id];
      return remaining;
    });
  }

  async function submit() {
    if (!valid || submitting.current || !order.updatedAt) return;
    const payload = JSON.stringify({ items: lines, updatedAt: order.updatedAt });
    if (request.current?.payload !== payload) request.current = { payload, key: randomUUID() };
    submitting.current = true;
    try {
      const result = await mutation.mutateAsync({
        orderId: order.id, items: lines, expectedUpdatedAt: order.updatedAt, idempotencyKey: request.current.key,
      });
      if (mounted.current) onSplit(result.sourceOrder, result.newOrder);
    } catch {
      // Keep the selection and request key for retry.
    } finally {
      submitting.current = false;
    }
  }

  const close = () => { if (!submitting.current) onClose(); };
  return <BottomSheet visible title="Разделить по позициям" modal={tablet ? 576 : undefined} dialogFrom={768} till
    panelStyle={styles.panel} onClose={close} dismissible={!mutation.isPending}
    footer={<View style={styles.actions}>
      <Button title="Отмена" size="md" variant="secondary" disabled={mutation.isPending} onPress={close} />
      <Button title="Создать отдельный чек" size="md" loading={mutation.isPending} disabled={!valid} onPress={() => void submit()} />
    </View>}>
    <SheetScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.hint}>{displayOrderNumber(order.orderNumber)}. {t('Отметьте позиции и количество для нового чека.')}</Text>
      <View style={till ? [styles.tillItems, { backgroundColor: till.bg }] : styles.items}>{items.map((item, index) => {
        const name = orderItemDisplayName(item);
        const value = selected[item.id];
        const checked = value !== undefined;
        return <View key={item.id} style={[styles.row, till ? [styles.tillRow, { backgroundColor: till.tile, borderColor: checked ? till.accent : till.tile }] : index > 0 && styles.divider]}>
          <FastPressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled: mutation.isPending }}
            accessibilityLabel={name} style={styles.selection} disabled={mutation.isPending}
            onPress={() => change(item.id, checked ? undefined : String(item.quantity))}>
            <View style={[styles.checkBox, till && [styles.tillCheckBox, { borderColor: till.muted }], checked && styles.checked]}>
              {checked && <PwaIcon name="check" size={14} color={colors.white} />}
            </View>
            <View style={styles.item}>
              <Text style={[styles.itemName, till && styles.tillItemName]}>{name}</Text>
              <Text style={styles.muted}>×{item.quantity} · {money(item.finalPrice)}</Text>
            </View>
          </FastPressable>
          {checked && splitItemCanChangeQuantity(item) ? <View style={styles.quantityRow}>
            <Text style={styles.hint} translate>Перенести</Text>
            <Field value={value} keyboardType="number-pad" selectTextOnFocus
              accessibilityLabel={`${t('Количество')} · ${name}`} editable={!mutation.isPending}
              onChangeText={(quantity) => change(item.id, quantity)} style={styles.quantity} />
          </View> : null}
        </View>;
      })}</View>
      {!keepsSource && <Text accessibilityRole="text" accessibilityLiveRegion="polite" style={styles.warning} translate>
        Оставьте хотя бы одну позицию в исходном чеке.
      </Text>}
      {mutation.isError && <Text accessibilityRole="alert" style={styles.error}>{apiError(mutation.error)}</Text>}
    </SheetScrollView>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  panel: { maxWidth: 576 },
  // The sheet body already has the PWA Modal px-4; no second inset.
  content: { gap: spacing.md },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: spacing.sm },
  items: { borderColor: colors.border, borderWidth: 1, borderRadius: radius.md },
  // pos.css .split-list: flat rows, the chosen one in a blue frame.
  tillItems: { gap: posLayout.joined, borderRadius: posLayout.radius, overflow: 'hidden' },
  tillRow: { borderWidth: 2, paddingVertical: 6 },
  tillCheckBox: { width: 24, height: 24 },
  tillItemName: { fontSize: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', minHeight: 64,
    paddingHorizontal: 12, paddingVertical: 10, columnGap: 16, rowGap: 8 },
  divider: { borderTopWidth: 1, borderColor: colors.border },
  selection: { flex: 1, minWidth: 104, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  item: { flex: 1, minWidth: 0 },
  itemName: { fontWeight: '500' },
  hint: { fontSize: 14, color: colors.textSecondary },
  muted: { fontSize: 14, color: colors.textMuted },
  checkBox: { width: 20, height: 20, borderRadius: 5, borderColor: colors.border, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center' },
  checked: { backgroundColor: colors.primary, borderColor: colors.primary },
  quantityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  quantity: { width: 72, paddingHorizontal: spacing.sm },
  warning: { fontSize: 14, color: colors.warning },
  error: { fontSize: 14, color: colors.danger },
});
