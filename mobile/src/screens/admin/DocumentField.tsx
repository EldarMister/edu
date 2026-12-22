import React, { type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { colors } from '@/theme';

/** PWA warehouse/WarehouseUi DocumentField: the label above the control on a phone, to the left of it from 640 px. */
export function DocumentField({ label, labelWidth = 190, children }: { label: string; labelWidth?: number; children: ReactNode }) {
  const wide = useWindowDimensions().width >= 640;
  return <View style={[styles.field, wide && styles.fieldWide]}>
    <Text style={[styles.label, wide && [styles.labelWide, { width: labelWidth }]]} translate>{label}</Text>
    <View style={wide ? styles.control : undefined}>{children}</View>
  </View>;
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  fieldWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  label: { fontSize: 14, color: colors.textSecondary },
  labelWide: { paddingTop: 10 },
  control: { flex: 1, minWidth: 0 },
});
