import React from 'react';
import { StyleSheet } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { colors, spacing } from '@/theme';

/** PWA Modal `toolbar`: the sheet's title with «Закрыть», and the editor's tabs in a line under it. */
export function EditorTabsHeader<T extends string>({ title, label, tabs, value, onChange, onClose, disabled = false }: {
  title: string; label: string; tabs: readonly { key: T; label: string }[]; value: T;
  onChange: (key: T) => void; onClose: () => void; disabled?: boolean;
}) {
  return <View style={styles.frame}>
    <View style={styles.header}>
      <Text style={styles.title} translate>{title}</Text>
      <FastPressable onPress={onClose} disabled={disabled} accessibilityRole="button" accessibilityLabel="Закрыть" hitSlop={12} style={styles.close}>
        <PwaIcon name="close" size={20} color={colors.textLight} />
      </FastPressable>
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.scroll}
      contentContainerStyle={styles.tabs} accessibilityRole="tablist" accessibilityLabel={label}>
      {tabs.map((tab) => {
        const selected = tab.key === value;
        return <FastPressable key={tab.key} accessibilityRole="tab" accessibilityState={{ selected, disabled }} disabled={disabled}
          onPress={() => onChange(tab.key)} style={[styles.tab, selected && styles.tabActive]}>
          <Text style={[styles.tabText, selected && styles.tabTextActive]} translate>{tab.label}</Text>
        </FastPressable>;
      })}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  frame: { borderBottomWidth: 1, borderBottomColor: colors.border },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 },
  title: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  close: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 0 },
  tabs: { gap: 20, paddingHorizontal: 20 },
  tab: { minHeight: 44, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.primary },
  tabText: { fontSize: 14, fontWeight: '500', color: colors.textSecondary },
  tabTextActive: { color: colors.primary },
});
