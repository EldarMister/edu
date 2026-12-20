import React from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { SlidingTabs, type EdgeScroller } from '@/components/SlidingTabs';
import { Button } from '@/components/ui';
import { colors, fontSize, spacing, waiterLayout } from '@/theme';
import { useT } from '@/lib/i18n';
import { money } from '@/utils/format';
import type { CartLine } from '@/types';

/**
 * PWA GuestParts: the guest system on a waiter's phone (Настройки → Заказы → «Гостевая система»). The menu adds
 * dishes to the guest picked in the strip above it; the cart shows the new dishes guest by guest, as the till does.
 */
export interface PhoneGuests {
  /** Guests of the table, «Гость 1» at the least: with dishes sent or picked, and those just added. */
  list: number[];
  current: number;
  /** Guests with dishes already sent: they stay until those dishes are cancelled, so they have no bin here. */
  sent: ReadonlySet<number>;
  select: (guest: number) => void;
  add: () => void;
  remove: (guest: number) => void;
}

export const lineGuestNumber = (line: { guestNumber?: number | null }) => line.guestNumber ?? 1;

/**
 * The strip above the menu: whom the dishes go to, with each guest's count, and a new guest at the end. The picked
 * guest slides and can be dragged like the halls and the categories (SlidingTabs).
 */
export function GuestStrip({ guests, lines, disabled }: { guests: PhoneGuests; lines: CartLine[]; disabled?: boolean }) {
  const t = useT();
  const row = React.useRef<React.ElementRef<typeof SheetScrollView>>(null);
  const view = React.useRef<{ x: number; width: number; content?: number }>({ x: 0, width: 0 });
  // A new guest lands at the end of the row: keep the picked one in sight, as the halls do.
  const reveal = React.useCallback(({ left, width }: { left: number; width: number }) => {
    const box = view.current;
    if (!box.width) return;
    const margin = spacing.lg;
    if (left - margin < box.x) row.current?.scrollTo({ x: Math.max(0, left - margin), animated: true });
    else if (left + width + margin > box.x + box.width) row.current?.scrollTo({ x: left + width + margin - box.width, animated: true });
  }, []);
  return (
    <SheetScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} style={styles.stripScroll}
      contentContainerStyle={styles.strip} accessibilityLabel={t('Гости')} keyboardShouldPersistTaps="handled" scrollEventThrottle={32}
      pointerEvents={disabled ? 'none' : 'auto'}
      onLayout={(event) => { view.current.width = event.nativeEvent.layout.width; }}
      onScroll={(event) => { view.current.x = event.nativeEvent.contentOffset.x; }}
      onContentSizeChange={(width) => { view.current.content = width; }}>
      <View style={disabled ? styles.off : undefined}>
        <SlidingTabs
          label="Гости"
          translate={false}
          items={guests.list.map((number) => {
            const count = lines.filter((line) => lineGuestNumber(line) === number).reduce((sum, line) => sum + line.quantity, 0);
            return {
              key: String(number),
              label: `${t('Гость')} ${number}`,
              accessory: count > 0 ? (active: boolean) => <View style={[styles.count, active && styles.countActive]}>
                <Text style={[styles.countText, active && styles.chipTextActive]}>{count}</Text>
              </View> : undefined,
            };
          })}
          value={String(guests.current)}
          onChange={(key) => guests.select(Number(key))}
          pressed
          draggable
          pillStyle={styles.pill}
          itemStyle={(active) => [styles.chip, active && styles.chipActive]}
          textStyle={(active) => [styles.chipText, active && styles.chipTextActive]}
          onActiveSlot={reveal}
          edgeScroller={{ ref: row as unknown as EdgeScroller['ref'], view }}
        />
      </View>
      <FastPressable accessibilityRole="button" accessibilityLabel={t('Добавить гостя')} disabled={disabled} onPress={guests.add}
        style={[styles.chip, styles.addChip, disabled && styles.off]}>
        <PwaIcon name="plus" size={14} color={colors.primary} strokeWidth={2} />
        <Text style={styles.addText}>{t('Гость')}</Text>
      </FastPressable>
    </SheetScrollView>
  );
}

/** The guest's bar in the cart: a tap adds the next dishes to this guest; the bin removes a guest with nothing sent. */
export function GuestCartBar({ guests, number, sum, disabled, onRemove }: {
  guests: PhoneGuests;
  number: number;
  sum: number;
  disabled?: boolean;
  onRemove: (guest: number) => void;
}) {
  const t = useT();
  const current = number === guests.current;
  const removable = guests.list.length > 1 && !guests.sent.has(number);
  return (
    <View style={[styles.bar, current && styles.barCurrent]}>
      <FastPressable accessibilityRole="button" accessibilityState={{ selected: current, disabled }} disabled={disabled}
        onPress={() => guests.select(number)} style={styles.barMain}>
        <Text style={[styles.barText, current && styles.barTextCurrent]}>{t('Гость')} {number}</Text>
        <Text style={[styles.barText, current && styles.barTextCurrent]}>{money(sum)}</Text>
      </FastPressable>
      {removable ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Удалить гостя')} ${number}`} disabled={disabled}
        onPress={() => onRemove(number)} style={styles.barRemove} hitSlop={6}>
        <PwaIcon name="trash" size={18} color={current ? colors.white : colors.textSecondary} strokeWidth={1.7} />
      </FastPressable> : null}
    </View>
  );
}

export function AddGuestButton({ guests, disabled }: { guests: PhoneGuests; disabled?: boolean }) {
  const t = useT();
  return (
    <FastPressable accessibilityRole="button" disabled={disabled} onPress={guests.add} style={[styles.addRow, disabled && styles.off]}>
      <PwaIcon name="plus" size={16} color={colors.primary} strokeWidth={2} />
      <Text style={styles.addText}>{t('Добавить гостя')}</Text>
    </FastPressable>
  );
}

/** PWA «Удаление гостя»: the guest and the dishes picked for them go together; a centred dialog on a phone too, above the tabs. */
export function RemoveGuestSheet({ guest, onClose, onConfirm }: { guest: number | null; onClose: () => void; onConfirm: (guest: number) => void }) {
  const t = useT();
  return (
    <BottomSheet visible={guest !== null} modal={384} dialogFrom={0} panelStyle={{ maxWidth: 384 }} onClose={onClose} title="Удаление гостя">
      {guest !== null ? <View style={styles.confirm}>
        <Text style={styles.confirmText}>{`${t('Уверены, что хотите удалить гостя')} ${guest} ${t('вместе с блюдами, которые он заказал?')}`}</Text>
        <View style={styles.confirmActions}>
          <Button title="Отменить" variant="secondary" onPress={onClose} style={styles.confirmButton} />
          <Button title="Удалить" variant="danger" fontWeight="600" onPress={() => onConfirm(guest)} style={styles.confirmButton} />
        </View>
      </View> : null}
    </BottomSheet>
  );
}

/** A sent table order guest by guest: each guest's number and sum above their dishes; null when taken without guests. */
export function guestGroups<T extends { guestNumber?: number | null; finalPrice: string | number; status: string }>(items: T[]) {
  if (!items.some((item) => item.guestNumber != null)) return null;
  const numbers = [...new Set(items.map(lineGuestNumber))].sort((left, right) => left - right);
  return numbers.map((number) => {
    const own = items.filter((item) => lineGuestNumber(item) === number);
    const sum = own.reduce((total, item) => total + (item.status === 'cancelled' || item.status === 'rejected' ? 0 : Number(item.finalPrice)), 0);
    return { number, sum, items: own };
  });
}

const styles = StyleSheet.create({
  stripScroll: { flexGrow: 0, flexShrink: 0, marginBottom: spacing.md },
  strip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, gap: spacing.sm },
  chip: { flexDirection: 'row', gap: 6, height: waiterLayout.pillHeight, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 12, borderRadius: waiterLayout.pillRadius, borderWidth: 1, borderColor: colors.border },
  chipActive: { borderColor: 'transparent' },
  pill: { borderRadius: waiterLayout.pillRadius, backgroundColor: colors.primary },
  chipText: { fontSize: fontSize.tab, color: colors.textSecondary, fontWeight: '500' },
  chipTextActive: { color: colors.white },
  count: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  countActive: { backgroundColor: 'rgba(255, 255, 255, 0.25)' },
  countText: { fontSize: 12, fontWeight: '600', color: colors.primary },
  addChip: { borderStyle: 'dashed', borderColor: 'rgba(0, 91, 255, 0.5)' },
  addText: { fontSize: fontSize.tab, color: colors.primary, fontWeight: '500' },
  off: { opacity: 0.5 },
  bar: { flexDirection: 'row', alignItems: 'center', borderRadius: 8, backgroundColor: colors.background, marginTop: spacing.md },
  barCurrent: { backgroundColor: colors.primary },
  barMain: { flex: 1, minWidth: 0, flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  barText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textPrimary },
  barTextCurrent: { color: colors.white },
  barRemove: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 40, marginTop: spacing.sm, alignSelf: 'flex-start' },
  confirm: { gap: spacing.lg, paddingBottom: spacing.sm },
  confirmText: { fontSize: fontSize.sm, color: colors.textSecondary, lineHeight: 20 },
  confirmActions: { flexDirection: 'row', gap: spacing.sm },
  confirmButton: { flex: 1 },
});
