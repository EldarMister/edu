import React from 'react';
import { StyleSheet } from 'react-native';
import * as Crypto from 'expo-crypto';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Field } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing } from '@/theme';
import { balanceMoney } from '@/utils/warehouseBalance';
import { newPaymentRow, paymentChanged, type PurchasePaymentRow } from '@/utils/warehousePurchasePayments';
import { WarehouseDateTimeField } from './WarehouseTimingField';

/** PWA PurchasePaymentFields: the payment rows of the supply form, saved together with the supply. */
export function WarehousePurchasePaymentFields({ rows, setRows, accounts, pending, loadError, onRetry, amountDue, disabled, errors, validationError }: {
  rows: PurchasePaymentRow[];
  setRows: React.Dispatch<React.SetStateAction<PurchasePaymentRow[]>>;
  accounts: { id: string; name: string }[];
  pending: boolean;
  loadError: boolean;
  onRetry: () => void;
  amountDue: number | null | undefined;
  disabled: boolean;
  errors?: ReadonlyMap<string, string>;
  validationError?: string;
}) {
  const t = useT();
  const accountId = accounts[0]?.id;
  const remaining = amountDue ?? 0;
  const canAdd = !!accountId && (remaining > 0 || !rows.length) && rows.filter(paymentChanged).length < 20;
  const update = (key: string, patch: Partial<PurchasePaymentRow>) =>
    setRows((current) => current.map((row) => row.key === key ? { ...row, ...patch } : row));

  return <View style={styles.group} accessibilityLabel="Платежи поставки">
    {rows.map((row, index) => {
      const number = index + 1;
      // A recorded payment without its account (older server) is shown but not changed here.
      const editable = !row.original || row.original.reversible && !!row.original.accountId;
      const locked = !editable || disabled;
      const options = accounts.map((account) => ({ value: account.id, label: account.name, translate: false }));
      if (row.original && !options.some((option) => option.value === row.accountId))
        options.push({ value: row.accountId, label: row.original.accountName, translate: false });
      const error = errors?.get(row.key);
      return <View key={row.key} style={styles.row} accessibilityHint={editable ? undefined : t('Платёж закрыт для изменений')}>
        <View style={styles.heading}>
          <View style={styles.flex}>
            <Text style={styles.label} translate>Счёт</Text>
            <Select title={`${t('Счёт')} ${number}`} value={row.accountId} options={options} disabled={locked}
              onChange={(value) => update(row.key, { accountId: value })} />
          </View>
          {editable ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Удалить платёж')} ${number}`} disabled={disabled}
            style={styles.remove} onPress={() => setRows((current) => current.filter((entry) => entry.key !== row.key))}>
            <PwaIcon name="trash" size={16} color={colors.textMuted} />
          </FastPressable> : null}
        </View>
        <WarehouseDateTimeField label="Дата оплаты" value={{ date: row.date, time: row.time }} disabled={locked} limitToToday
          dateLabel={`${t('Дата оплаты')} ${number}`} timeLabel={`${t('Время оплаты')} ${number}`}
          onChange={({ date, time }) => update(row.key, { date, time })} />
        <Field label="Сумма, с" accessibilityLabel={`${t('Сумма платежа')} ${number}`} value={row.amount} keyboardType="decimal-pad"
          editable={!locked} onChangeText={(amount) => update(row.key, { amount })} />
        {error ? <Text accessibilityRole="alert" style={styles.error} translate>{error}</Text> : null}
      </View>;
    })}
    {canAdd ? <View style={styles.actions}>
      <FastPressable accessibilityRole="button" disabled={disabled} style={rows.length ? styles.link : styles.add}
        onPress={() => setRows((current) => [...current, newPaymentRow(Crypto.randomUUID(), accountId, remaining)])}>
        <Text style={styles.linkText} translate>+ Добавить платёж</Text>
      </FastPressable>
      {rows.length && remaining > 0 ? <Text style={styles.muted}>{t('К оплате:')} <Text style={styles.strong}>{balanceMoney(remaining)}</Text></Text> : null}
    </View> : null}
    {pending ? <Text accessibilityRole="text" style={styles.muted} translate>Загрузка счетов…</Text> : null}
    {loadError ? <View style={styles.actions}>
      <Text accessibilityRole="alert" style={styles.error} translate>Не удалось загрузить счета.</Text>
      <FastPressable accessibilityRole="button" onPress={onRetry}><Text style={styles.linkText} translate>Повторить</Text></FastPressable>
    </View> : null}
    {!pending && !loadError && !accounts.length ? <Text style={styles.muted} translate>Доступных счетов нет.</Text> : null}
    {validationError ? <Text accessibilityRole="alert" style={styles.error} translate>{validationError}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  row: { gap: spacing.sm, padding: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: radius.md },
  heading: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0, gap: 4 },
  label: { fontSize: 13, color: colors.textSecondary },
  remove: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  link: { minHeight: 36, justifyContent: 'center' },
  add: { minHeight: 40, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.md, borderRadius: radius.md,
    borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
  linkText: { color: colors.primary, fontSize: 14 },
  muted: { color: colors.textMuted, fontSize: 13 },
  strong: { color: colors.textPrimary, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 13 },
});
