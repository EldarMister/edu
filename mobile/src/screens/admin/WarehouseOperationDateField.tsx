import React from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { colors } from '@/theme';
import { warehouseTimingError, type WarehouseTiming } from '@/utils/warehouseTiming';
import { WarehouseDateTimeField } from './WarehouseTimingField';

/**
 * PWA StockOperationDateField: ordinary documents (supplies, processing) have one operation date;
 * the «на момент проведения / на дату» modes belong to inventory only. Editing the field fixes the date.
 */
export function WarehouseOperationDateField({ label, value, onChange, disabled = false }: {
  label: string;
  value: WarehouseTiming;
  onChange: (value: WarehouseTiming) => void;
  disabled?: boolean;
}) {
  const error = warehouseTimingError(value);
  return <View style={styles.group}>
    <WarehouseDateTimeField label={label} value={value} limitToToday disabled={disabled}
      onChange={(next) => onChange({ mode: 'past', ...next })} />
    <Text style={styles.hint}>
      <Text translate>Время Бишкека</Text>{value.mode === 'current' ? <Text translate>{' · при сохранении'}</Text> : null}
    </Text>
    {error ? <Text accessibilityRole="alert" style={[styles.hint, styles.error]} translate>{error}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  group: { gap: 4 },
  hint: { color: colors.textMuted, fontSize: 12 },
  error: { color: colors.danger },
});
