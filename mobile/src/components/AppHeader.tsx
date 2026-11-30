import { View } from '@/components/themed';
import React from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import { colors, spacing } from '@/theme';

/** Верхняя шапка приложения: белый фон, нижняя граница (как в PWA header). */
export function AppHeader({
  left,
  center,
  right,
  style,
}: {
  left: React.ReactNode;
  center?: React.ReactNode;
  right?: React.ReactNode;
  style?: ViewStyle;
}) {
  return (
    <View style={[styles.header, style]}>
      <View style={styles.side}>{left}</View>
      {center}
      <View style={styles.right}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.lg,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: 8,
    paddingLeft: spacing.sm,
    paddingRight: spacing.lg,
    minHeight: 48,
  },
  side: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  right: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
