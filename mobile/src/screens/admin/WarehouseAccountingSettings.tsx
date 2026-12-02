import React, { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { ActivityIndicator, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button, Card } from '@/components/ui';
import { FormCheckbox } from '@/components/FormCheckbox';
import { apiError } from '@/lib/api';
import { useWarehousePolicy, useUpdateWarehousePolicy, type WarehousePolicyInput } from '@/services/api/warehouse';
import { colors, spacing } from '@/theme';
import { FastPressable } from '@/components/FastPressable';
import { builtinWriteoffReasons } from './WarehouseWriteoffReasonField';

/**
 * `readOnly`: the settings are view-only and their whole form ignores touches, so the PWA <details> summary could
 * not be opened. The section is then shown expanded with its options disabled, keeping the values readable.
 */
export function WarehouseAccountingSettings({ readOnly = false }: { readOnly?: boolean } = {}) {
  const query = useWarehousePolicy();
  const mutation = useUpdateWarehousePolicy();
  const inFlight = useRef(false);
  const [error, setError] = useState('');
  const [expanded, setOpen] = useState(false);
  const open = expanded || readOnly;
  async function save(body: WarehousePolicyInput) {
    if (inFlight.current) return;
    inFlight.current = true;
    setError('');
    try {
      await mutation.mutateAsync(body);
    } catch (cause) {
      setError(apiError(cause));
    } finally {
      inFlight.current = false;
    }
  }

  const policy = query.data;
  // PWA SettingsPage: <details class="card p-5"><summary>Складской учёт</summary> around AccountingSettings.
  return <Card style={styles.card}>
    <FastPressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.summary}>
      <Text style={[styles.marker, open && styles.markerOpen]}>▶</Text>
      <Text style={styles.summaryText} translate>Складской учёт</Text>
    </FastPressable>
    {open ? <View style={styles.body}>
      {query.isPending ? <ActivityIndicator color={colors.primary} /> : null}
      {policy ? <>
        <View>
          <Text style={[styles.title, styles.titleGap]} translate>Операции склада</Text>
          {([
            { key: 'warehouseProductionEnabled' as const, label: 'Производство полуфабрикатов', inUse: policy.productionInUse },
            { key: 'warehouseProcessingEnabled' as const, label: 'Переработки и разделка', inUse: policy.processingInUse },
          ]).map((option) => <View key={option.key} style={styles.option}>
            <FormCheckbox checked={policy[option.key] || option.inUse} disabled={readOnly || mutation.isPending || option.inUse} accessibilityLabel={option.label}
              onChange={(value) => void save({ [option.key]: value })}>
              <Text style={styles.label} translate>{option.label}</Text>
            </FormCheckbox>
            {option.inUse ? <Text style={styles.inUse} translate>Раздел доступен для существующих рецептур и документов.</Text> : null}
          </View>)}
        </View>
        <View>
          <Text style={[styles.title, styles.titleTight]} translate>Списания в отчёте о прибылях и убытках</Text>
          <Text style={[styles.description, styles.descriptionGap]} translate>Выберите причины, которые нужно включить в расходы. Остальные списания войдут в себестоимость.</Text>
          {builtinWriteoffReasons.map(({ value, label }) => {
            const expenses = policy.expenseWriteoffReasons ?? [];
            const checked = expenses.includes(value);
            return <FormCheckbox key={value} checked={checked} disabled={readOnly || mutation.isPending} accessibilityLabel={label} style={styles.reason}
              onChange={() => void save({ expenseWriteoffReasons: checked ? expenses.filter((reason) => reason !== value) : [...expenses, value] })}>
              <Text style={styles.label} translate>{label}</Text>
            </FormCheckbox>;
          })}
        </View>
        <View>
          <Text style={[styles.title, styles.titleNegative]} translate>Отрицательные остатки</Text>
          <FormCheckbox checked={policy.allowNegativeIngredientStock} disabled={readOnly || mutation.isPending} alignTop
            accessibilityLabel="Разрешить продажи при нехватке товара" onChange={(value) => void save({ allowNegativeIngredientStock: value })}>
            <Text style={styles.label} translate>Разрешить продажи при нехватке товара</Text>
          </FormCheckbox>
          {policy.allowNegativeIngredientStock ? <Text style={[styles.description, styles.negativeNote]} translate>
            При отрицательном остатке себестоимость будет предварительной. Оформляйте поставки вовремя.
          </Text> : null}
        </View>
      </> : null}
      {error || query.isError ? <Text accessibilityRole="alert" style={styles.error}>{error || apiError(query.error)}</Text> : null}
      {query.isError ? <Button title="Повторить" size="md" variant="secondary" onPress={() => void query.refetch()} /> : null}
    </View> : null}
  </Card>;
}

const styles = StyleSheet.create({
  card: { padding: 20 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  marker: { fontSize: 10, color: colors.textPrimary },
  markerOpen: { transform: [{ rotate: '90deg' }] },
  summaryText: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  body: { marginTop: 16, gap: 16 },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: '600' },
  titleGap: { marginBottom: 12 },
  titleTight: { marginBottom: 4 },
  titleNegative: { marginBottom: 8 },
  option: { marginBottom: 12 },
  inUse: { marginLeft: 24, marginTop: 4, fontSize: 12, color: colors.textMuted },
  label: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  description: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  descriptionGap: { marginBottom: 12 },
  negativeNote: { marginTop: 8 },
  reason: { marginBottom: 8 },
  error: { color: colors.danger },
});
