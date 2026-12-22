import React, { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import * as Crypto from 'expo-crypto';
import { DateField } from '@/components/DateField';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Field } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing } from '@/theme';
import { parseIsoDate } from '@/utils/calendarDate';
import { balanceMoney } from '@/utils/warehouseBalance';
import { newPaymentRow, paymentChanged, type PurchasePaymentRow } from '@/utils/warehousePurchasePayments';
import { warehouseLocalTime } from '@/utils/warehouseTiming';
import { useRecordCards } from './RecordCards';
import { warehouseClockText } from './WarehouseTimingField';

/** PWA PurchasePaymentFields: the payment rows of the supply form, saved together with the supply. */
export function WarehousePurchasePaymentFields({ rows, setRows, accounts, pending, loadError, onRetry, amountDue, disabled, editing, autoAdd,
  errors, validationError }: {
  rows: PurchasePaymentRow[];
  setRows: React.Dispatch<React.SetStateAction<PurchasePaymentRow[]>>;
  accounts: { id: string; name: string }[];
  pending: boolean;
  loadError: boolean;
  onRetry: () => void;
  amountDue: number | null | undefined;
  disabled: boolean;
  /** A posted supply shows its payments locked until «+ Добавить платёж». */
  editing: boolean;
  /** Starts with a new row for the debt. */
  autoAdd: boolean;
  errors?: ReadonlyMap<string, string>;
  validationError?: string;
}) {
  const t = useT();
  const cards = useRecordCards();
  const accountId = accounts[0]?.id;
  const remaining = amountDue ?? 0;
  const canAdd = editing && !!accountId && (remaining > 0 || !rows.length) && rows.filter(paymentChanged).length < 20;
  const maximumDate = parseIsoDate(warehouseLocalTime().date) ?? undefined;
  const update = (key: string, patch: Partial<PurchasePaymentRow>) =>
    setRows((current) => current.map((row) => row.key === key ? { ...row, ...patch } : row));

  const autoAdded = useRef(false);
  useEffect(() => {
    if (!autoAdd || autoAdded.current || !canAdd || !accountId || disabled) return;
    autoAdded.current = true;
    setRows((current) => [...current, newPaymentRow(Crypto.randomUUID(), accountId, remaining)]);
  }, [autoAdd, canAdd, accountId, disabled, remaining, setRows]);

  if (!rows.length && !editing) return <Text style={styles.value} translate>Без оплаты</Text>;
  return <View style={styles.group} accessibilityLabel="Платежи поставки">
    {rows.map((row, index) => {
      const number = index + 1;
      // A recorded payment without its account (older server) is shown but not changed here.
      const editable = editing && (!row.original || row.original.reversible && !!row.original.accountId);
      const locked = !editable || disabled;
      const options = accounts.map((account) => ({ value: account.id, label: account.name, translate: false }));
      if (row.original && !options.some((option) => option.value === row.accountId))
        options.push({ value: row.accountId, label: row.original.accountName, translate: false });
      const error = errors?.get(row.key);
      // A tablet names the columns once, a phone names every field.
      const label = (text: string) => cards || !index ? <Text style={styles.label} numberOfLines={1} translate>{text}</Text> : null;
      const account = <View style={cards ? styles.account : styles.accountCell}>
        {label('Счёт')}
        <Select title={`${t('Счёт')} ${number}`} value={row.accountId} options={options} disabled={locked} style={styles.select}
          onChange={(value) => update(row.key, { accountId: value })} />
      </View>;
      return <View key={row.key} style={[styles.row, cards && styles.card]} accessibilityHint={editable || !editing ? undefined : t('Платёж закрыт для изменений')}>
        {cards ? account : null}
        <View style={styles.fields}>
          {cards ? null : account}
          <View style={styles.date}>
            {label('Дата оплаты')}
            <DateField value={row.date} maximumDate={maximumDate} required editable={!locked} style={styles.input}
              accessibilityLabel={`${t('Дата оплаты')} ${number}`} onChangeText={(date) => update(row.key, { date })} />
          </View>
          <View style={styles.time}>
            {label('Время')}
            <Field value={row.time} editable={!locked} placeholder="ЧЧ:ММ" keyboardType="number-pad" maxLength={5} style={styles.input}
              accessibilityLabel={`${t('Время оплаты')} ${number}`} onChangeText={(text) => update(row.key, { time: warehouseClockText(text) })} />
          </View>
          <View style={styles.amount}>
            {label('Сумма, с')}
            <Field value={row.amount} keyboardType="decimal-pad" editable={!locked} style={styles.input}
              accessibilityLabel={`${t('Сумма платежа')} ${number}`} onChangeText={(amount) => update(row.key, { amount })} />
          </View>
          {editable ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Удалить платёж')} ${number}`} disabled={disabled}
            style={styles.remove} onPress={() => setRows((current) => current.filter((entry) => entry.key !== row.key))}>
            <PwaIcon name="trash" size={16} color={colors.danger} />
          </FastPressable> : null}
        </View>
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
    {editing && pending ? <Text accessibilityRole="text" style={styles.muted} translate>Загрузка счетов…</Text> : null}
    {editing && loadError ? <View style={styles.actions}>
      <Text accessibilityRole="alert" style={styles.error} translate>Не удалось загрузить счета.</Text>
      <FastPressable accessibilityRole="button" onPress={onRetry}><Text style={styles.linkText} translate>Повторить</Text></FastPressable>
    </View> : null}
    {editing && !pending && !loadError && !accounts.length ? <Text style={styles.muted} translate>Доступных счетов нет.</Text> : null}
    {validationError ? <Text accessibilityRole="alert" style={styles.error} translate>{validationError}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  row: { gap: 7 },
  card: { paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  fields: { flexDirection: 'row', alignItems: 'flex-end', gap: 7 },
  account: { gap: 3 },
  accountCell: { flex: 1.4, minWidth: 0, gap: 3 },
  date: { flex: 1.1, minWidth: 0, gap: 3 },
  time: { flex: 0.6, minWidth: 0, gap: 3 },
  amount: { flex: 0.8, minWidth: 0, gap: 3 },
  label: { fontSize: 12, color: colors.textMuted },
  select: { height: 40, borderRadius: radius.sm, paddingHorizontal: 9 },
  input: { height: 40, borderRadius: radius.sm, paddingHorizontal: 7, paddingVertical: 0, fontSize: 13 },
  remove: { width: 28, height: 40, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  link: { minHeight: 32, justifyContent: 'center' },
  add: { width: '100%', minHeight: 40, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.md, borderRadius: radius.sm,
    backgroundColor: colors.background },
  linkText: { color: colors.primary, fontSize: 14 },
  value: { color: colors.textPrimary, fontSize: 14 },
  muted: { color: colors.textMuted, fontSize: 13 },
  strong: { color: colors.textPrimary, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 13 },
});
