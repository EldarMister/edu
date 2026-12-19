import type { ReactNode } from 'react';
import { Select } from '@/components/Select';
import { Toggle } from '@/components/Toggle';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/store/auth';
import { IconCard, IconCash, IconQr } from '../admin/components/icons';
import { usePaymentSettlementAccounts, type PaymentTaker, type Settings, type SettingsInput } from './api';
import { CashHandoverSetting, CashShiftSettings } from './CashShiftControls';
import { QrPaymentCard } from './QrPaymentCard';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection, useSettingsDraft } from './SettingsLayout';

function paymentForm(data: Settings) {
  return {
    payQr: data.payQr,
    payCash: data.payCash,
    payCard: data.payCard,
    paymentTaker: data.paymentTaker ?? 'waiter',
    cardProcessingFeeRate: String(data.cardProcessingFeeRate ?? 0),
    qrProcessingFeeRate: String(data.qrProcessingFeeRate ?? 0),
    cardSettlementAccountId: data.cardSettlementAccountId ?? '',
    qrSettlementAccountId: data.qrSettlementAccountId ?? '',
    cashCollectionAccountId: data.cashCollectionAccountId ?? '',
  };
}
type PaymentForm = ReturnType<typeof paymentForm>;

export function parseProcessingFeeRate(text: string) {
  const normalized = text.trim().replace(',', '.');
  if (!normalized) return 0;
  if (!/^\d{1,3}(?:\.\d{1,4})?$/.test(normalized)) return null;
  const rate = Number(normalized);
  return rate <= 100 ? rate : null;
}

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

/** «Оплата и касса»: способы оплаты, кто принимает оплату, расчётные счета с комиссией, QR-код, кассовые смены и наличные официантов. */
export function PaymentSettingsPage() {
  const t = useT();
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const settlementAccounts = usePaymentSettlementAccounts(isOwner);
  const draft = useSettingsDraft({
    read: paymentForm,
    patch: paymentPatch,
    validate: (next) => !next.payQr && !next.payCash && !next.payCard ? NO_METHOD : null,
  });
  const { form, set, data } = draft;
  return <SettingsGate query={draft.settings}>{() => {
    if (!form || !data) return null;
    const cardFee = parseProcessingFeeRate(form.cardProcessingFeeRate);
    const qrFee = parseProcessingFeeRate(form.qrProcessingFeeRate);
    const validFees = cardFee !== null && qrFee !== null;
    const noMethod = !form.payQr && !form.payCash && !form.payCard;
    const defaultSettlementName = settlementAccounts.data?.find(({ isDefault }) => isDefault)?.name;
    const settlementOptions = [
      { value: '', label: defaultSettlementName ? 'Основной: ' + defaultSettlementName : 'Основной расчётный счёт' },
      ...(settlementAccounts.data ?? []).map(({ id, name }) => ({ value: id, label: name })),
    ];
    const methods: { key: 'payQr' | 'payCash' | 'payCard'; icon: ReactNode; tone: string; title: string; desc: string }[] = [
      { key: 'payQr', icon: <IconQr className="h-5 w-5" />, tone: 'bg-primary/10 text-primary', title: 'QR-код', desc: 'Оплата через QR-код' },
      { key: 'payCash', icon: <IconCash className="h-5 w-5" />, tone: 'bg-success/10 text-success', title: 'Наличные', desc: 'Оплата наличными средствами' },
      { key: 'payCard', icon: <IconCard className="h-5 w-5" />, tone: 'bg-warning/10 text-warning', title: 'Карта', desc: 'Оплата банковской картой' },
    ];
    return <SettingsForm editable={draft.editable} dirty={draft.dirty} saving={draft.saving}
      canSave={draft.valid && validFees} onSave={draft.save}>
      <SettingsSection title="Способы оплаты">
        <div className="settings-payment">
          <div className="settings-payment__grid">
            <div className="min-w-0">
              <div className="settings-table-wrap">
                <table>
                  <thead><tr><th>{t('Способ оплаты')}</th><th className="w-px whitespace-nowrap sm:w-48">{t('Отображать на кассе')}</th></tr></thead>
                  <tbody>{methods.map(({ key, icon, tone, title, desc }) => <tr key={key}>
                    <td>
                      <div className="flex items-center gap-3 py-1">
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone}`}>{icon}</span>
                        <span className="min-w-0">
                          <span className="block font-medium text-text-primary">{t(title)}</span>
                          <span className="block text-xs text-text-muted">{t(desc)}</span>
                        </span>
                      </div>
                    </td>
                    <td><Toggle ariaLabel={t(title)} checked={form[key]} onChange={(value) => set(key, value)} /></td>
                  </tr>)}</tbody>
                </table>
              </div>
              <p className="settings-hint" data-tone={noMethod ? 'danger' : undefined}>
                {noMethod ? t(NO_METHOD) : t('Отключённые способы оплаты будут недоступны на экране оплаты')}
              </p>
              {form.payQr && !data.qrImageUrl && <p className="settings-hint" data-tone="warning">
                {t('QR-оплата включена, но QR-код не загружен — официанты не смогут принять оплату по QR.')}
              </p>}
            </div>
            <QrPaymentCard qrImageUrl={data.qrImageUrl} />
          </div>
        </div>
      </SettingsSection>

      {isOwner && <SettingsSection title="Приём оплаты">
        <SettingsRow label="Кто принимает оплату"
          hint={<>{t(PAYMENT_TAKERS.find(({ value }) => value === form.paymentTaker)?.hint ?? '')}<br />{t(CASHIER_NOTE)}</>}>
          <Select ariaLabel={t('Кто принимает оплату')} className="h-9 w-full" disabled={draft.saving}
            value={form.paymentTaker} onChange={(value) => set('paymentTaker', value as PaymentTaker)}
            options={PAYMENT_TAKERS.map(({ value, label }) => ({ value, label: t(label) }))} />
        </SettingsRow>
      </SettingsSection>}

      {isOwner && <SettingsSection title="Расчётные счета и комиссия">
        {settlementMethods.map(({ label, account, rate }) => {
          const invalid = (rate === 'cardProcessingFeeRate' ? cardFee : qrFee) === null;
          return <SettingsRow key={account} label={label}>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_128px]">
              <Select className="h-9 w-full" disabled={!settlementAccounts.isSuccess || draft.saving}
                value={form[account]} onChange={(value) => set(account, value)} options={settlementOptions}
                ariaLabel={label + ' · счёт'} placeholder={settlementAccounts.isPending ? 'Загрузка счетов…' : 'Выберите счёт'} />
              <span className="poster-value-unit">
                <input className="input" inputMode="decimal" maxLength={8} aria-label={label + ' · комиссия, %'}
                  aria-invalid={invalid || undefined} aria-describedby="payment-processing-fee-help"
                  value={form[rate]} onChange={(event) => set(rate, event.target.value)} />
                <span className="poster-value-unit__suffix">%</span>
              </span>
            </div>
          </SettingsRow>;
        })}
        <SettingsRow>
          {settlementAccounts.isError && <p role="alert" className="settings-hint" data-tone="danger">
            Не удалось загрузить счета. <button type="button" onClick={() => void settlementAccounts.refetch()}>Повторить</button>
          </p>}
          <p id="payment-processing-fee-help" className="settings-hint" data-tone={validFees ? undefined : 'danger'}>
            {validFees
              ? 'Счёт и ставка фиксируются при открытии смены. При закрытии комиссия с оплат за вычетом возвратов этой смены учитывается как расход по счёту оплаты. 0% отключает комиссию.'
              : 'Введите ставку от 0 до 100% с точностью до четырёх знаков после запятой.'}
          </p>
        </SettingsRow>
      </SettingsSection>}

      {isOwner && <CashShiftSettings collectionAccountId={form.cashCollectionAccountId}
        onCollectionAccountChange={(value) => set('cashCollectionAccountId', value)} />}
      {isOwner && <CashHandoverSetting />}
    </SettingsForm>;
  }}</SettingsGate>;
}
