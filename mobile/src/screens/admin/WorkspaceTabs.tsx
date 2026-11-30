import React from 'react';
import { StyleSheet, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';

/**
 * PWA SlidingTabs in the underline variant (statistics reports, shift tabs):
 * `gap-x-5 border-b`, items `px-1 py-2 text-sm font-medium`, a 2px primary bar springs to the active tab.
 */
export function WorkspaceTabs<T extends string>({ items, value, onChange, label }: {
  items: readonly { key: T; label: string; badge?: number }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  const t = useT();
  const [slots, setSlots] = React.useState<Record<string, { x: number; width: number }>>({});
  const x = useSharedValue(0);
  const width = useSharedValue(0);
  const ready = useSharedValue(0);
  const slot = slots[value];

  React.useEffect(() => {
    if (!slot) return;
    const spring = { damping: 19, stiffness: 330, mass: 1 };
    if (!ready.value) {
      x.value = slot.x;
      width.value = slot.width;
      ready.value = 1;
    } else {
      x.value = withSpring(slot.x, spring);
      width.value = withSpring(slot.width, spring);
    }
  }, [ready, slot, width, x]);

  const bar = useAnimatedStyle(() => ({ opacity: ready.value, width: width.value, transform: [{ translateX: x.value }] }));
  const measure = (key: string) => (event: LayoutChangeEvent) => {
    const { x: left, width: size } = event.nativeEvent.layout;
    setSlots((current) => current[key]?.x === left && current[key]?.width === size ? current : { ...current, [key]: { x: left, width: size } });
  };

  return <View style={styles.frame} accessibilityRole="tablist" accessibilityLabel={t(label)}>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {items.map((item) => {
        const active = item.key === value;
        return <FastPressable key={item.key} onLayout={measure(item.key)} onPress={() => onChange(item.key)}
          accessibilityRole="tab" accessibilityState={{ selected: active }} style={styles.item}>
          <Text style={[styles.text, active && styles.textActive]} translate>{item.label}</Text>
          {item.badge ? <View style={styles.badge}><Text style={styles.badgeText}>{item.badge}</Text></View> : null}
        </FastPressable>;
      })}
      <Animated.View pointerEvents="none" style={[styles.bar, bar]} />
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  frame: { borderBottomWidth: 1, borderBottomColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', columnGap: 20 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, paddingVertical: 8, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  text: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textSecondary },
  textActive: { color: colors.primary },
  bar: { position: 'absolute', left: 0, bottom: 0, height: 2, backgroundColor: colors.primary },
  badge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  badgeText: { fontSize: 11, fontWeight: '600', color: colors.white },
});
