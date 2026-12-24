import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { posLayout, usePos } from '@/theme/pos';
import { money } from '@/utils/format';
import { Tile } from './PosParts';

/**
 * The tiles of a choice on the cash desk (PWA pos/PosPick.tsx, pos.css .pos-pick): the sizes, additions and composition
 * of a dish. They stand in a TileGrid, flat as the menu, blue when picked, with − N + under the name.
 */

/** A tile to pick: a touch adds one. The picked one is blue and, unless it is taken only once, carries − N +. */
export function PosPickTile({ name, note, photo, count, once = false, counted = !once, full = false, disabled = false, onChange }: {
  name: string;
  note?: React.ReactNode;
  photo?: string | null;
  count: number;
  once?: boolean;
  /** The tiles of its grid carry counters: it keeps the room for one, so the grid does not jump. */
  counted?: boolean;
  full?: boolean;
  disabled?: boolean;
  onChange: (delta: 1 | -1) => void;
}) {
  const t = useT();
  const c = usePos();
  const picked = count > 0;
  const off = disabled || (picked && !once && full);
  const ink = picked ? c.onColor : off ? c.off : c.ink;
  return (
    <View style={[styles.tile, { minHeight: counted ? 124 : 76, backgroundColor: picked ? c.accent : c.pick }]}>
      <FastPressable accessibilityRole="button" accessibilityState={{ selected: picked, disabled: off }} disabled={off}
        onPress={() => onChange(once && picked ? -1 : 1)} style={({ pressed }) => [styles.hit, pressed && styles.held]}>
        {photo ? <Image source={{ uri: photo }} resizeMode="cover" style={styles.photo} /> : null}
        <Text numberOfLines={3} style={[styles.name, { color: ink }]}>{name}</Text>
        {note ? <Text style={[styles.note, { color: picked ? 'rgba(255, 255, 255, 0.78)' : c.muted }]}>{note}</Text> : null}
      </FastPressable>
      {picked && !once ? <PosPickCount name={name} count={count} full={full} onChange={onChange}
        labels={[`${t('Уменьшить количество')}: ${name}`, `${t('Увеличить количество')}: ${name}`]} /> : null}
    </View>
  );
}

/** A part of the dish the guest does not want: red and crossed out once it is touched. */
export function PosPickRemove({ name, removed, onPress }: { name: string; removed: boolean; onPress: () => void }) {
  const c = usePos();
  return (
    <View style={[styles.tile, { minHeight: 60, backgroundColor: removed ? c.red : c.pick }]}>
      <FastPressable accessibilityRole="button" accessibilityState={{ selected: removed }} onPress={onPress}
        style={({ pressed }) => [styles.hit, pressed && styles.held]}>
        <Text numberOfLines={3} style={[styles.name, { color: removed ? c.onColor : c.ink }, removed && styles.crossed]}>{name}</Text>
      </FastPressable>
    </View>
  );
}

/** − N +: on a picked tile, white over its blue; `free` — on its own among the buttons under the choice. */
export function PosPickCount({ name, count, min = 0, full, labels, free = false, onChange }: {
  name: string; count: number; min?: number; full: boolean; labels: [string, string]; free?: boolean; onChange: (delta: 1 | -1) => void;
}) {
  const c = usePos();
  const ink = { color: free ? c.ink : c.onColor };
  const button = (sign: string, delta: 1 | -1, off: boolean) => (
    <FastPressable accessibilityRole="button" accessibilityLabel={labels[delta > 0 ? 1 : 0]} accessibilityState={{ disabled: off }} disabled={off}
      onPress={() => onChange(delta)} style={({ pressed }) => [styles.countCell, pressed && styles.countHeld, off && styles.countOff]}>
      <Text style={[styles.sign, ink]}>{sign}</Text>
    </FastPressable>
  );
  return (
    <View style={[styles.count, free && [styles.countFree, { backgroundColor: c.pick }]]}>
      {button('−', -1, count <= min)}
      <View style={styles.countCell}>
        <Text accessibilityLabel={`${name}: ${count}`} accessibilityLiveRegion="polite" numberOfLines={1} style={[styles.number, ink]}>{count}</Text>
      </View>
      {button('+', 1, full)}
    </View>
  );
}

export function PosPickFooter({ total, label, disabled, onCancel, onConfirm, children }: {
  total: number | null; label: string; disabled: boolean; onCancel: () => void; onConfirm: () => void; children?: React.ReactNode;
}) {
  const c = usePos();
  return (
    <View style={styles.footer}>
      <View style={styles.total}>
        <Text translate style={[styles.totalLabel, { color: c.muted }]}>Итого</Text>
        <Text accessibilityLiveRegion="polite" numberOfLines={1} style={[styles.totalValue, { color: c.ink }]}>{total == null ? '—' : money(total)}</Text>
      </View>
      {children}
      <Tile kind="red" style={styles.action} onPress={onCancel}>Отменить</Tile>
      <Tile kind="green" style={[styles.action, styles.confirm]} translate={false} disabled={disabled} onPress={onConfirm}>{label}</Tile>
    </View>
  );
}

const styles = StyleSheet.create({
  // The cells of a row share its height, so the tile grows to it.
  tile: { flexGrow: 1 },
  hit: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 8 },
  held: { backgroundColor: 'rgba(0, 0, 0, 0.14)' },
  photo: { width: '100%', height: 80, borderRadius: 4 },
  name: { fontSize: 15, lineHeight: 18, fontWeight: '500', textAlign: 'center' },
  crossed: { textDecorationLine: 'line-through' },
  note: { fontSize: 14, lineHeight: 17, textAlign: 'center' },
  count: { flexDirection: 'row', height: 48, backgroundColor: 'rgba(0, 0, 0, 0.2)' },
  countFree: { width: 156, height: undefined, minHeight: posLayout.bar, borderRadius: posLayout.radius, overflow: 'hidden' },
  countCell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  countHeld: { backgroundColor: 'rgba(0, 0, 0, 0.16)' },
  countOff: { opacity: 0.4 },
  sign: { fontSize: 24, lineHeight: 28, fontWeight: '600' },
  number: { fontSize: 18, lineHeight: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
  footer: { flexDirection: 'row', alignItems: 'stretch', gap: posLayout.gap },
  total: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  totalLabel: { fontSize: 16 },
  totalValue: { fontSize: 18, fontWeight: '600' },
  action: { minWidth: 150 },
  confirm: { flexShrink: 1 },
});
