import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { Toggle } from '@/components/ui';
import { Select } from '@/components/Select';
import { PwaIcon } from '@/components/PwaIcon';
import { useAuth } from '@/store/auth';
import { usePaymentSettlementAccounts, type PaymentTaker, type Settings, type SettingsInput } from '@/services/api/settings';
import { parseProcessingFeeRate } from '@/utils/settingsDraft';
import { colors } from '@/theme';
import { CashHandoverSetting, CashShiftSettings } from '@/features/cash-shifts/CashShiftControls';
import { QrPaymentCard } from './QrPaymentCard';
import {
  SettingsForm, SettingsGate, SettingsHint, SettingsRow, SettingsSection, SettingsValueUnit, settingsStyles, useSettingsDraft,
} from './SettingsLayout';

function paymentForm(data: Settings) {
  return {
    payQr: data.payQr,
    payCash: data.payCash,
    payCard: data.payCard,
    paymentTaker: data.paymentTaker ?? 'waiter' as PaymentTaker,
    cardProcessingFeeRate: String(data.cardProcessingFeeRate ?? 0),
    qrProcessingFeeRate: String(data.qrProcessingFeeRate ?? 0),
    cardSettlementAccountId: data.cardSettlementAccountId ?? '',
    qrSettlementAccountId: data.qrSettlementAccountId ?? '',
    cashCollectionAccountId: data.cashCollectionAccountId ?? '',
  };
}
type PaymentForm = ReturnType<typeof paymentForm>;

const settlementMethods = [
  { label: 'Карта', account: 'cardSettlementAccountId', rate: 'cardProcessingFeeRate' },
  { label: 'QR', account: 'qrSettlementAccountId', rate: 'qrProcessingFeeRate' },
] as const;

const NO_METHOD = 'Должен быть включён хотя бы один способ оплаты';

const PAYMENT_TAKERS: { value: PaymentTaker; label: string; hint: string }[] = [
  { value: 'waiter', label: 'Официант',
    hint: 'Официант сам принимает оплату за свои столы, если в его должности разрешён приём оплаты. Касса тоже принимает оплату.' },
  { value: 'register', label: 'Касса',
    hint: 'Счёт закрывают на кассе: кассир, администратор или владелец. Официанты принять оплату не смогут.' },
];
const CASHIER_NOTE = 'Кассиром считается сотрудник, у должности которого на вкладке «Касса» разрешено хотя бы одно: '
  + 'просматривать все заказы, печатать чеки, оформлять доставку или кассовые смены.';

function paymentPatch(changes: Partial<PaymentForm>): SettingsInput | null {
  const {
    cardProcessingFeeRate, qrProcessingFeeRate, cardSettlementAccountId, qrSettlementAccountId, cashCollectionAccountId, ...methods
  } = changes;
  const body: SettingsInput = { ...methods };
  for (const [key, text] of [['cardProcessingFeeRate', cardProcessingFeeRate], ['qrProcessingFeeRate', qrProcessingFeeRate]] as const) {
    if (text === undefined) continue;
    const rate = parseProcessingFeeRate(text);
    if (rate === null) return null;
    body[key] = rate;
  }
  if (cardSettlementAccountId !== undefined) body.cardSettlementAccountId = cardSettlementAccountId || null;
  if (qrSettlementAccountId !== undefined) body.qrSettlementAccountId = qrSettlementAccountId || null;
  if (cashCollectionAccountId !== undefined) body.cashCollectionAccountId = cashCollectionAccountId || null;
  return body;
}

const methods = [
  { key: 'payQr', icon: 'qr', background: colors.primarySoft, color: colors.primary, title: 'QR-код', desc: 'Оплата через QR-код' },
  { key: 'payCash', icon: 'cash', background: colors.successSoft, color: colors.success, title: 'Наличные', desc: 'Оплата наличными средствами' },
  { key: 'payCard', icon: 'card', background: colors.warningSoft, color: colors.warning, title: 'Карта', desc: 'Оплата банковской картой' },
] as const;

/**
 * PWA PaymentSettingsPage: «Оплата и касса» — способы оплаты, кто принимает оплату, расчётные счета с комиссией, QR-код,
 * кассовые смены и наличные официантов. `focusCashShifts` scrolls to the cash shifts (PWA #cash-shift-settings).
 */
export function PaymentSettingsPage({ focusCashShifts = false }: { focusCashShifts?: boolean }) {
  const cashShifts = React.useRef<View>(null);
  const { width } = useWindowDimensions();
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const settlementAccounts = usePaymentSettlementAccounts(isOwner);
  const draft = useSettingsDraft({
    read: paymentForm,
    patch: paymentPatch,
    validate: (next) => !next.payQr && !next.payCash && !next.payCard ? NO_METHOD : null,
  });
  const { form, set, data } = draft;
  // PWA: the «Отображать на кассе» column is as narrow as its heading on phones and 192 px from 640 px.
  const toggleColumn = width >= 640 ? 192 : 140;
  // PWA `.settings-payment` container query: the QR code panel sits to the right of the methods when there is room.
  const [methodsWidth, setMethodsWidth] = React.useState(0);
  const beside = methodsWidth >= 720;
  return <SettingsGate query={draft.settings}>{() => {
    if (!form || !data) return null;
    const cardFee = parseProcessingFeeRate(form.cardProcessingFeeRate);
    const qrFee = parseProcessingFeeRate(form.qrProcessingFeeRate);
    const validFees = cardFee !== null && qrFee !== null;
    const noMethod = !form.payQr && !form.payCash && !form.payCard;
    const defaultSettlementName = settlementAccounts.data?.find(({ isDefault }) => isDefault)?.name;
    const settlementOptions = [
      { value: '', label: defaultSettlementName ? 'Основной: ' + defaultSettlementName : 'Основной расчётный счёт', translate: !defaultSettlementName },
      ...(settlementAccounts.data ?? []).map(({ id, name }) => ({ value: id, label: name, translate: false })),
    ];
    return <SettingsForm editable={draft.editable} dirty={draft.dirty} saving={draft.saving}
      canSave={draft.valid && validFees} onSave={draft.save} focusRef={focusCashShifts && isOwner ? cashShifts : undefined}>
      <SettingsSection title="Способы оплаты">
        <View style={beside ? styles.paymentWide : styles.payment} onLayout={(event) => setMethodsWidth(event.nativeEvent.layout.width)}>
          <View style={beside ? styles.paymentMethods : undefined}>
            <View style={styles.table}>
              <View style={settingsStyles.tableHead}>
                <Text style={[settingsStyles.tableHeadCell, styles.methodColumn]} translate>Способ оплаты</Text>
                <Text style={[settingsStyles.tableHeadCell, { width: toggleColumn }]} numberOfLines={1} translate>Отображать на кассе</Text>
              </View>
              {methods.map(({ key, icon, background, color, title, desc }) => <View key={key} style={settingsStyles.tableRow}>
                <View style={[settingsStyles.tableCell, styles.methodColumn, styles.method]}>
                  <View style={[styles.methodIcon, { backgroundColor: background }]}><PwaIcon name={icon} size={20} color={color} /></View>
                  <View style={styles.methodText}>
                    <Text style={styles.methodTitle} translate>{title}</Text>
                    <Text style={styles.methodDesc} translate>{desc}</Text>
                  </View>
                </View>
                <View style={[settingsStyles.tableCell, { width: toggleColumn }]}>
                  <Toggle accessibilityLabel={title} checked={form[key]} onChange={(value) => set(key, value)} />
                </View>
              </View>)}
            </View>
            <SettingsHint tone={noMethod ? 'danger' : undefined}>
              {noMethod ? NO_METHOD : 'Отключённые способы оплаты будут недоступны на экране оплаты'}
            </SettingsHint>
            {form.payQr && !data.qrImageUrl ? <SettingsHint tone="warning">
              QR-оплата включена, но QR-код не загружен — официанты не смогут принять оплату по QR.
            </SettingsHint> : null}
          </View>
          <View style={beside ? styles.paymentQr : undefined}><QrPaymentCard qrImageUrl={data.qrImageUrl} /></View>
        </View>
      </SettingsSection>

      {/* A server older than the setting does not send it and would refuse it. */}
      {isOwner && data.paymentTaker !== undefined ? <SettingsSection title="Приём оплаты">
        <SettingsRow label="Кто принимает оплату"
          hint={<>{PAYMENT_TAKERS.find(({ value }) => value === form.paymentTaker)?.hint ?? ''}{'\n'}{CASHIER_NOTE}</>}>
          <Select title="Кто принимает оплату" value={form.paymentTaker} style={settingsStyles.select} disabled={draft.saving}
            options={PAYMENT_TAKERS.map(({ value, label }) => ({ value, label }))} onChange={(value) => set('paymentTaker', value)} />
        </SettingsRow>
      </SettingsSection> : null}

      {isOwner ? <SettingsSection title="Расчётные счета и комиссия">
        {settlementMethods.map(({ label, account, rate }) => {
          const invalid = (rate === 'cardProcessingFeeRate' ? cardFee : qrFee) === null;
          return <SettingsRow key={account} label={label}>
            <View style={[styles.settlement, width >= 640 && styles.settlementWide]}>
              <View style={styles.settlementAccount}>
                <Select title={label + ' · счёт'} value={form[account]} options={settlementOptions} style={settingsStyles.select}
                  disabled={!settlementAccounts.isSuccess || draft.saving}
                  placeholder={settlementAccounts.isPending ? 'Загрузка счетов…' : 'Выберите счёт'}
                  onChange={(value) => set(account, value)} />
              </View>
              <SettingsValueUnit suffix="%" invalid={invalid} accessibilityLabel={label + ' · комиссия, %'} keyboardType="decimal-pad"
                maxLength={8} value={form[rate]} onChangeText={(value) => set(rate, value)} style={width >= 640 ? styles.fee : undefined} />
            </View>
          </SettingsRow>;
        })}
        <SettingsRow>
          {settlementAccounts.isError ? <SettingsHint tone="danger" alert>
            {'Не удалось загрузить счета.'} <Text accessibilityRole="button" style={styles.retry} onPress={() => void settlementAccounts.refetch()} translate>Повторить</Text>
          </SettingsHint> : null}
          <SettingsHint tone={validFees ? undefined : 'danger'}>
            {validFees
              ? 'Счёт и ставка фиксируются при открытии смены. При закрытии комиссия с оплат за вычетом возвратов этой смены учитывается как расход по счёту оплаты. 0% отключает комиссию.'
              : 'Введите ставку от 0 до 100% с точностью до четырёх знаков после запятой.'}
          </SettingsHint>
        </SettingsRow>
      </SettingsSection> : null}

      {isOwner ? <View ref={cashShifts} collapsable={false}>
        <CashShiftSettings collectionAccountId={form.cashCollectionAccountId}
          onCollectionAccountChange={(value) => set('cashCollectionAccountId', value)} />
        <CashHandoverSetting />
      </View> : null}
    </SettingsForm>;
  }}</SettingsGate>;
}

const styles = StyleSheet.create({
  payment: { gap: 16 },
  paymentWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 24, maxWidth: 1191 },
  paymentMethods: { flex: 1, minWidth: 0, maxWidth: 903 },
  paymentQr: { width: 264 },
  table: { maxWidth: 903, marginTop: 8 },
  methodColumn: { flex: 1, minWidth: 0 },
  method: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  methodIcon: { width: 36, height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  methodText: { flex: 1, minWidth: 0 },
  methodTitle: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  methodDesc: { color: colors.textMuted, fontSize: 12, lineHeight: 16 },
  settlement: { gap: 8 },
  settlementWide: { flexDirection: 'row' },
  settlementAccount: { flex: 1, minWidth: 0 },
  fee: { width: 128 },
  retry: { color: colors.primary },
});
