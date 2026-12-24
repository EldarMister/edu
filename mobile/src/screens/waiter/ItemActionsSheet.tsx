import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FormCheckbox } from '@/components/FormCheckbox';
import { Button } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { colors, fontSize, radius, spacing } from '@/theme';
import { money } from '@/utils/format';
import type { OrderItem } from '@/types';

export type ItemsAction = 'cancel' | 'pack' | 'status' | 'refund' | 'move';

function itemName(item: OrderItem) {
  return item.dishVariantNameSnapshot ? `${item.dishNameSnapshot} · ${item.dishVariantNameSnapshot}` : item.dishNameSnapshot;
}

/**
 * «Изменить» в заказе (порт PWA ItemActionsModal): как при разделении чека — отмечаются блюда, затем действие для всех сразу.
 * До оплаты: отменить, упаковать, поменять статус, изменить состав. После оплаты (последний закрытый заказ):
 * упаковать сразу, смена статуса и возврат — заявкой администратору.
 */
export function ItemActionsSheet({ open, items, closed, pending, canMove, canCancel = true, canPack = true, canChangeStatus = true, onEditComposition, onAction, onClose }: {
  open: boolean;
  items: OrderItem[];
  /** Заказ оплачен. */
  closed: boolean;
  /** Заявка по блюду, ожидающая администратора. */
  pending: (itemId: string) => 'cancel' | 'status' | undefined;
  /** Можно перенести отмеченные блюда на другой стол. */
  canMove?: boolean;
  /** Блюда можно отменять: у заказа Atlas состав меняют только в Atlas. */
  canCancel?: boolean;
  /** Упаковки не заведены — кнопки «Упаковать» нет (PWA). */
  canPack?: boolean;
  /** «С собой / в заведении»: в доставке и самовывозе все блюда уже с собой. */
  canChangeStatus?: boolean;
  onEditComposition?: () => void;
  onAction: (action: ItemsAction, items: OrderItem[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [selected, setSelected] = useState<string[]>([]);
  const chosen = items.filter((item) => selected.includes(item.id));
  const allChosen = items.length > 0 && chosen.length === items.length;
  // Возврат оформляется по одному блюду или на весь остаток заказа.
  const refundable = chosen.length === 1 || allChosen;
  const blockedCancel = chosen.some((item) => pending(item.id));
  // Упакованные блюда повторно не упаковываются: «Упаковать» берёт только неупакованные из отмеченных.
  const packable = chosen.some((item) => !item.packed);

  function toggle(id: string, on: boolean) {
    setSelected((current) => on ? [...current, id] : current.filter((value) => value !== id));
  }

  function run(action: ItemsAction) {
    if (!chosen.length) return;
    onAction(action, chosen);
    setSelected([]);
  }

  function close() {
    setSelected([]);
    onClose();
  }

  return (
    <BottomSheet
      visible={open}
      // PWA ItemActionsModal: Modal max-w-xl.
      modal={576}
      panelStyle={{ maxWidth: 576 }}
      onClose={close}
      title={closed ? 'Закрытый заказ' : 'Изменить заказ'}
      footer={<View style={styles.footer}>
        <View style={styles.actions}>
          {closed
            ? <ActionButton label="Возврат" disabled={!refundable}
              hint={refundable ? undefined : t('Возврат — по одному блюду или весь заказ')} onPress={() => run('refund')} />
            : <ActionButton label="Отменить" danger disabled={!canCancel || !chosen.length || blockedCancel}
              hint={canCancel ? undefined : t('Состав заказа Atlas меняют в Atlas')} onPress={() => run('cancel')} />}
          {canPack ? <ActionButton label="Упаковать" disabled={!packable}
            hint={chosen.length && !packable ? t('Уже упаковано') : undefined} onPress={() => run('pack')} /> : null}
          {canChangeStatus ? <ActionButton label="Статус" disabled={!chosen.length} onPress={() => run('status')} /> : null}
        </View>
        {canMove ? <Button title="Перенести на другой стол" variant="secondary" disabled={!chosen.length} onPress={() => run('move')} /> : null}
        {onEditComposition ? <Button title="Изменить состав" variant="secondary" onPress={() => { close(); onEditComposition(); }} /> : null}
      </View>}
    >
      <SheetScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.headRow}>
          <Text style={styles.hint} translate>{closed
            ? 'Заказ оплачен. Упаковка — сразу, смена статуса и возврат — заявкой администратору.'
            : 'Отметьте блюда и выберите действие.'}</Text>
          {items.length > 1 ? <FastPressable accessibilityRole="button" style={styles.selectAll}
            onPress={() => setSelected(allChosen ? [] : items.map((item) => item.id))}>
            <Text style={styles.selectAllText} translate>{allChosen ? 'Снять все' : 'Выбрать все'}</Text>
          </FastPressable> : null}
        </View>
        {!items.length ? <Text style={styles.empty} translate>В заказе нет блюд для изменения</Text> : null}
        <View style={[styles.list, !items.length && styles.listEmpty]}>
          {items.map((item, index) => {
            const request = pending(item.id);
            const name = itemName(item);
            return (
              <FormCheckbox key={item.id} accessibilityLabel={name} checked={selected.includes(item.id)} gap={12}
                onChange={(on) => toggle(item.id, on)} style={[styles.row, index > 0 && styles.rowDivider]}>
                <Text style={styles.name}>{name}</Text>
                <View style={styles.meta}>
                  <Text style={styles.metaText}>×{item.quantity} · {money(item.finalPrice)}</Text>
                  {item.takeaway ? <View style={styles.takeawayBadge}><Text style={styles.takeawayText} translate>С собой</Text></View> : null}
                  {item.packed ? <View style={styles.packedBadge}><Text style={styles.packedText} translate>Упаковано</Text></View> : null}
                  {request ? <Text style={styles.requested} translate>
                    {request === 'status' ? 'Смена статуса запрошена' : 'Отмена запрошена'}
                  </Text> : null}
                </View>
              </FormCheckbox>
            );
          })}
        </View>
      </SheetScrollView>
    </BottomSheet>
  );
}

/** PWA `btn btn-lg border bg-white`: обводка primary (или danger у «Отменить»). */
function ActionButton({ label, danger = false, disabled, hint, onPress }: {
  label: string;
  danger?: boolean;
  disabled: boolean;
  hint?: string;
  onPress: () => void;
}) {
  const tone = danger ? colors.danger : colors.primary;
  return (
    <FastPressable accessibilityRole="button" accessibilityHint={hint} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={[styles.action, { borderColor: danger ? 'rgba(239,68,68,0.6)' : colors.primary }, disabled && styles.off]}>
      <Text style={[styles.actionText, { color: tone }]} numberOfLines={1} translate>{label}</Text>
    </FastPressable>
  );
}

const styles = StyleSheet.create({
  footer: { gap: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1, minWidth: 0, height: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm,
    borderWidth: 1, borderRadius: radius.md, backgroundColor: colors.white },
  actionText: { fontSize: fontSize.base, fontWeight: '500' },
  off: { opacity: 0.5 },
  body: { gap: spacing.md },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  hint: { flex: 1, fontSize: fontSize.sm, color: colors.textSecondary },
  selectAll: { flexShrink: 0, minHeight: 32, justifyContent: 'center' },
  selectAllText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },
  empty: { borderRadius: 12, backgroundColor: colors.background, paddingHorizontal: spacing.md, paddingVertical: spacing.md,
    fontSize: fontSize.sm, color: colors.textMuted },
  list: { borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  listEmpty: { display: 'none' },
  // PWA: label min-h-14 px-3 py-2.5, checkbox h-5 w-5.
  row: { minHeight: 56, alignItems: 'center', paddingHorizontal: spacing.md, paddingVertical: 10 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  name: { fontSize: fontSize.base, fontWeight: '500', color: colors.textPrimary },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: 4, marginTop: 2 },
  metaText: { fontSize: fontSize.sm, color: colors.textMuted },
  takeawayBadge: { borderRadius: 6, backgroundColor: colors.primarySoft, paddingHorizontal: 6, paddingVertical: 2 },
  takeawayText: { fontSize: 11, fontWeight: '600', color: colors.primary },
  packedBadge: { borderRadius: 6, backgroundColor: '#F0FDF4', paddingHorizontal: 6, paddingVertical: 2 },
  packedText: { fontSize: 11, fontWeight: '600', color: colors.green600 },
  requested: { fontSize: 12, fontWeight: '500', color: colors.warning },
});
