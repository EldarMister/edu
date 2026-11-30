import React from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { SlidingTabs } from '@/components/SlidingTabs';
import { colors } from '@/theme';

/** PWA admin tabs use a sliding underline for text labels and optional counters. */
export function WorkspaceTabs<T extends string>({ items, value, onChange, label }: {
  items: readonly { key: T; label: string; badge?: number }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return <SlidingTabs
    label={label}
    items={items.map(({ key, label: tabLabel, badge }) => ({
      key,
      label: tabLabel,
      accessory: badge ? <View style={styles.badge}><Text style={styles.badgeText}>{badge}</Text></View> : null,
    }))}
    value={value}
    onChange={onChange}
    scroll={{ style: styles.frame }}
    gap={20}
    pillStyle={styles.bar}
    itemStyle={() => styles.item}
    textStyle={(active) => [styles.text, active && styles.textActive]}
  />;
}

const styles = StyleSheet.create({
  frame: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: colors.border },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, paddingVertical: 8, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  text: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textSecondary },
  textActive: { color: colors.primary },
  bar: { borderBottomWidth: 2, borderBottomColor: colors.primary },
  badge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  badgeText: { fontSize: 11, fontWeight: '600', color: colors.white },
});
