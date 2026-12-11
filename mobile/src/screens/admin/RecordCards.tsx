import React, { type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { colors, spacing } from '@/theme';

/**
 * On a phone a long table is hard to read sideways, so its records are shown as blocks, as «Остатки» of the
 * warehouse does: the name on top and every column under it as a labelled value, two in a row.
 */
export function useRecordCards() {
  return useWindowDimensions().width < 640;
}

export function RecordCard({ title, trailing, onPress, accessibilityLabel, first = false, children }: {
  /** The record's name: a string, or the cell that names it in the table. */
  title: ReactNode;
  /** Row actions, at the right of the name. */
  trailing?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  first?: boolean;
  children?: ReactNode;
}) {
  const heading = typeof title === 'string' || typeof title === 'number'
    ? <Text style={styles.title}>{title}</Text> : <View style={styles.titleNode}>{title}</View>;
  const body = <>
    <View style={styles.head}>
      {heading}
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
    </View>
    {children ? <View style={styles.metrics}>{children}</View> : null}
  </>;
  const style = [styles.card, first && styles.first];
  return onPress ? <FastPressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={style}>{body}</FastPressable>
    : <View style={style} accessibilityLabel={accessibilityLabel}>{body}</View>;
}

/** The table's sortable headings, kept above the blocks as chips. */
export function RecordSort<K extends string>({ columns, active, descending, onSort }: {
  columns: { key: K; label: string }[];
  active?: K;
  descending: boolean;
  onSort: (key: K) => void;
}) {
  return <View style={styles.sort} accessibilityLabel="Сортировка">
    {columns.map(({ key, label }) => {
      const selected = key === active;
      return <FastPressable key={key} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onSort(key)}
        style={[styles.chip, selected && styles.chipActive]}>
        <Text style={[styles.chipText, selected && styles.chipTextActive]} translate>{label}</Text>
        {selected ? <Text style={[styles.chipText, styles.chipTextActive]}>{descending ? '↓' : '↑'}</Text> : null}
      </FastPressable>;
    })}
  </View>;
}

export function RecordMetric({ label, value, translateLabel = true, translateValue = false, wide = false, children }: {
  label?: ReactNode;
  value?: string | number;
  translateLabel?: boolean;
  translateValue?: boolean;
  /** The whole row, for long text. */
  wide?: boolean;
  children?: ReactNode;
}) {
  return <View style={[styles.metric, wide && styles.metricWide]}>
    {typeof label === 'string' ? <Text style={styles.label} translate={translateLabel}>{label}</Text> : label}
    {children ?? <Text style={styles.value} translate={translateValue}>{value}</Text>}
  </View>;
}

export const recordText = StyleSheet.create({
  title: { flexShrink: 1, color: colors.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  value: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
});

const styles = StyleSheet.create({
  card: { paddingHorizontal: spacing.md, paddingVertical: 14, gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  first: { borderTopWidth: 0 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  title: { flexShrink: 1, color: colors.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  titleNode: { flexShrink: 1, minWidth: 0 },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm },
  metric: { width: '50%', paddingRight: spacing.sm, alignItems: 'flex-start' },
  metricWide: { width: '100%' },
  label: { color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  sort: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 30, paddingHorizontal: 10, borderRadius: 15,
    borderWidth: 1, borderColor: colors.border },
  chipActive: { borderColor: colors.primary },
  chipText: { color: colors.textMuted, fontSize: 12 },
  chipTextActive: { color: colors.primary, fontWeight: '600' },
  value: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
});
