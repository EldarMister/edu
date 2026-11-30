import { useRef, useState } from 'react';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { WorkspacePending } from '../admin/components/WorkspacePending';
import { Toggle } from '@/components/Toggle';
import { Select } from '@/components/Select';
import { CashHandoverSetting, CashShiftSettings } from './CashShiftControls';
import { API_URL, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { useAuth } from '@/store/auth';
import {
  IconQr,
  IconCash,
  IconCard,
} from '../admin/components/icons';
import {
  useAdminSettings,
  useGenerateDeliveryApiKey,
  usePaymentSettlementAccounts,
  useUpdateSettings,
} from './api';
import { OrderPermissionsSettings } from './OrderPermissionsSettings';
import { DEFAULT_WAITER_PERMISSIONS, type WaiterOrderPermissions } from '@/lib/order-permissions';
import { QrPaymentCard } from './QrPaymentCard';
import { AccountingSettings } from '../admin/pages/warehouse/WarehouseSettingsPanels';
import { usePermissions } from '@/hooks/usePermissions';

interface Form {
  taxesEnabled: boolean;
  roundOrderTotal: boolean;
  workShiftApprovalRequired: boolean;
  waiterOrderPermissions: WaiterOrderPermissions;
  cafeName: string;
  address: string;
  phone: string;
  phone2: string;
  instagram: string;
  website: string;
  payQr: boolean;
  payCash: boolean;
  payCard: boolean;
  cardProcessingFeeRate: string;
  qrProcessingFeeRate: string;
  cardSettlementAccountId: string;
  qrSettlementAccountId: string;
  cashCollectionAccountId: string;
  deliveryEnabled: boolean;
  qrGeoEnabled: boolean;
  qrGeoLat: number | null;
  qrGeoLng: number | null;
  qrGeoRadius: number;
  queueDisplayEnabled: boolean;
  queueDisplayMode: 'table' | 'number';
}

function parseProcessingFeeRate(text: string) {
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

export function SettingsPage() {
  const { canSection, canEditSection } = usePermissions();
  return canSection('settings') ? <>
    {!canEditSection('settings') && <p className="mb-3 text-sm text-text-muted">Настройки доступны только для просмотра.</p>}
    <fieldset className="min-w-0" disabled={!canEditSection('settings')}><CafeSettings /></fieldset>
  </> : null;
}

function CafeSettings() {
  const permissions = usePermissions();
  const { data, isLoading, isError, error } = useAdminSettings();
  const update = useUpdateSettings();
  const generateDeliveryKey = useGenerateDeliveryApiKey();
  const push = useNotifications((s) => s.push);
  const isOwner = useAuth((s) => s.user?.role === 'OWNER');
  const settlementAccounts = usePaymentSettlementAccounts(isOwner);
  const t = useT();
  const [generatedDeliveryKey, setGeneratedDeliveryKey] = useState<string | null>(null);

  const [draft, setDraft] = useState<Form | null>(null);
  const draftVersion = useRef(0);
  const baseline: Form | null = data ? {
    waiterOrderPermissions: data.waiterOrderPermissions ?? DEFAULT_WAITER_PERMISSIONS,
    cafeName: data.cafeName,
    taxesEnabled: data.taxesEnabled ?? false,
    roundOrderTotal: data.roundOrderTotal ?? false,
    workShiftApprovalRequired: data.workShiftApprovalRequired ?? false,
    address: data.address,
    phone: data.phone,
    phone2: data.phone2,
    instagram: data.instagram ?? '',
    website: data.website ?? '',
    payQr: data.payQr,
    payCash: data.payCash,
    payCard: data.payCard,
    cardProcessingFeeRate: String(data.cardProcessingFeeRate ?? 0),
    qrProcessingFeeRate: String(data.qrProcessingFeeRate ?? 0),
    cardSettlementAccountId: data.cardSettlementAccountId ?? '',
    qrSettlementAccountId: data.qrSettlementAccountId ?? '',
    cashCollectionAccountId: data.cashCollectionAccountId ?? '',
    deliveryEnabled: data.deliveryEnabled,
    qrGeoEnabled: data.qrGeoEnabled,
    qrGeoLat: data.qrGeoLat,
    qrGeoLng: data.qrGeoLng,
    qrGeoRadius: data.qrGeoRadius,
    queueDisplayEnabled: data.queueDisplayEnabled,
    queueDisplayMode: data.queueDisplayMode,
  } : null;
  const form = draft ?? baseline;
  const dirty = draft !== null && (update.isPending || JSON.stringify(draft) !== JSON.stringify(baseline));
  const cardFee = parseProcessingFeeRate(form?.cardProcessingFeeRate ?? '');
  const qrFee = parseProcessingFeeRate(form?.qrProcessingFeeRate ?? '');
  const validFees = cardFee !== null && qrFee !== null;
  useEditorDirty(permissions.canEditSection('settings') && dirty, saveSettings);

  if (isLoading) return <WorkspacePending />;

  if (isError || !form || !data) {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-danger/20 bg-danger/5 px-4 py-3 text-sm text-danger">
          {apiError(error)}
        </div>
      </div>
    );
  }

  async function saveSettings() {
    if (!permissions.canEditSection('settings') || !dirty || !draft || update.isPending) return false;
    if (!validFees) return false;
    const version = draftVersion.current;
    try {
      const { cardProcessingFeeRate: _card, qrProcessingFeeRate: _qr,
        cardSettlementAccountId, qrSettlementAccountId, cashCollectionAccountId, ...changes } = draft;
      await update.mutateAsync({
        ...changes,
        ...(isOwner && cardFee !== (data?.cardProcessingFeeRate ?? 0) ? { cardProcessingFeeRate: cardFee } : {}),
        ...(isOwner && qrFee !== (data?.qrProcessingFeeRate ?? 0) ? { qrProcessingFeeRate: qrFee } : {}),
        ...(isOwner && cardSettlementAccountId !== (data?.cardSettlementAccountId ?? '') ? { cardSettlementAccountId: cardSettlementAccountId || null } : {}),
        ...(isOwner && qrSettlementAccountId !== (data?.qrSettlementAccountId ?? '') ? { qrSettlementAccountId: qrSettlementAccountId || null } : {}),
        ...(isOwner && cashCollectionAccountId !== (data?.cashCollectionAccountId ?? '') ? { cashCollectionAccountId: cashCollectionAccountId || null } : {}),
      });
      if (draftVersion.current !== version) return false;
      setDraft((current) => current === draft ? null : current);
      push({ message: t('Настройки сохранены'), type: 'success', at: new Date().toISOString() });
      return true;
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
      return false;
    }
  }

  const set = <K extends keyof Form>(k: K, v: Form[K], _mode: 'debounce' | 'instant' = 'debounce') => {
    if (!form) return;
    const next = { ...form, [k]: v };
    if (!next.payQr && !next.payCash && !next.payCard) {
      push({
        message: t('Должен быть включён хотя бы один способ оплаты'),
        type: 'error',
        at: new Date().toISOString(),
      });
      return;
    }
    draftVersion.current++;
    setDraft(next);
  };

  const noMethod = !form.payQr && !form.payCash && !form.payCard;
  const defaultSettlementName = settlementAccounts.data?.find(({ isDefault }) => isDefault)?.name;
  const settlementOptions = [
    { value: '', label: defaultSettlementName ? 'Основной: ' + defaultSettlementName : 'Основной расчётный счёт' },
    ...(settlementAccounts.data ?? []).map(({ id, name }) => ({ value: id, label: name })),
  ];
  const queueUrl = data.queueDisplayCode ? `${window.location.origin}/q/${data.queueDisplayCode}` : '';

  // Зафиксировать координаты кафе из геолокации устройства владельца (нужен HTTPS).
  const captureLocation = () => {
    if (!('geolocation' in navigator)) {
      push({ message: t('Геолокация недоступна на этом устройстве'), type: 'error', at: new Date().toISOString() });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        draftVersion.current++;
        setDraft((current) => ({ ...(current ?? form), qrGeoLat: lat, qrGeoLng: lng }));
        push({ message: t('Координаты получены. Нажмите «Сохранить изменения»'), type: 'success', at: new Date().toISOString() });
      },
      () => push({ message: t('Не удалось получить геолокацию. Разрешите доступ.'), type: 'error', at: new Date().toISOString() }),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const createDeliveryKey = async () => {
    try {
      const result = await generateDeliveryKey.mutateAsync();
      setGeneratedDeliveryKey(result.apiKey);
      push({
        message: t('Новый API-ключ создан. Скопируйте его сейчас.'),
        type: 'success',
        at: new Date().toISOString(),
      });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  };

  return (
    <div className="workspace-stagger space-y-4">
      <section className="card space-y-4 p-5">
        <h2 className="font-semibold text-text-primary">{t('Настройки кассы')}</h2>
        <label className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" aria-label={t('Округлять сумму заказа')} checked={form.roundOrderTotal}
            onChange={(event) => set('roundOrderTotal', event.target.checked)} />
          <span className="text-sm">
            {t('Округлять сумму заказа')}
            <span className="mt-1 block text-text-muted">{t('Итог новых заказов округляется вниз до целого сома, например 10,60 → 10.')}</span>
          </span>
        </label>
        <label className="flex cursor-pointer items-center gap-3">
          <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.taxesEnabled}
            disabled={update.isPending || !permissions.canEditSection('settings')}
            onChange={(event) => set('taxesEnabled', event.target.checked)} />
          <span className="font-semibold">Учитывать налоги</span>
        </label>
        <p className="mt-1 text-sm text-text-muted">Настройте ставки в разделе «Налоги» и назначьте их позициям или категориям меню.</p>
      </section>
      {permissions.can('sections.warehouse') && permissions.can('actions.warehouseSettings') && (
        <details className="card p-5"><summary className="cursor-pointer font-semibold">Складской учёт</summary>
          <div className="mt-4"><AccountingSettings /></div>
        </details>
      )}
      <OrderPermissionsSettings permissions={form.waiterOrderPermissions}
        disabled={update.isPending} onPermissions={(value) => set('waiterOrderPermissions', value)} />
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Левая большая карточка — информация о кафе */}
        <div className="card p-5 lg:col-span-2">
          <h3 className="mb-4 text-[17px] font-semibold text-text-primary">{t('Информация о кафе')}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('Название кафе')} className="sm:col-span-2">
              <input
                className="input"
                value={form.cafeName}
                onChange={(e) => set('cafeName', e.target.value)}
                placeholder="EDU CAFE"
              />
            </Field>
            <Field label={t('Адрес')} className="sm:col-span-2">
              <input
                className="input"
                value={form.address}
                onChange={(e) => set('address', e.target.value)}
                placeholder="г. Бишкек, ул. Киевская 120"
              />
            </Field>
            <Field label={t('Номер телефона')}>
              <input
                className="input"
                value={form.phone}
                onChange={(e) => set('phone', e.target.value)}
                placeholder="+996 500 123 456"
              />
            </Field>
            <Field label={t('Доп. номер')}>
              <input
                className="input"
                value={form.phone2}
                onChange={(e) => set('phone2', e.target.value)}
                placeholder="+996 700 123 456"
              />
            </Field>
            <Field label="Instagram">
              <input
                className="input"
                value={form.instagram}
                onChange={(e) => set('instagram', e.target.value)}
                placeholder="@edu_cafe"
              />
            </Field>
            <Field label={t('Сайт')}>
              <input
                className="input"
                value={form.website}
                onChange={(e) => set('website', e.target.value)}
                placeholder="edu-cafe.kg"
              />
            </Field>
            {isOwner && <CashShiftSettings collectionAccountId={form.cashCollectionAccountId}
              onCollectionAccountChange={(value) => set('cashCollectionAccountId', value)} />}
            {isOwner && <CashHandoverSetting />}
            <div className="space-y-1 py-2">
              <label className="flex items-center gap-2 font-medium">
                <input type="checkbox" checked={form.workShiftApprovalRequired}
                  onChange={(event) => set('workShiftApprovalRequired', event.target.checked)} />
                Требовать подтверждения начала рабочей смены
              </label>
              <p className="text-xs text-text-muted">Владелец или сотрудник с правом управления сменами подтверждает запрос в разделе «Персонал → Смены».</p>
            </div>

            {/* Гео-проверка QR-заказа — рядом со статусом принтера */}
            <div className="pt-2">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <IconPin className="h-5 w-5 shrink-0 text-text-secondary" />
                  <h3 className="truncate text-[15px] font-semibold text-text-primary">{t('Гео-проверка QR-заказа')}</h3>
                </div>
                <Toggle checked={form.qrGeoEnabled} onChange={(v) => set('qrGeoEnabled', v, 'instant')} />
              </div>

              {form.qrGeoEnabled && (
                <div className="space-y-2.5 rounded-xl border border-border p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-text-muted">{t('Координаты кафе')}</p>
                      {form.qrGeoLat != null && form.qrGeoLng != null ? (
                        <p className="truncate text-sm font-medium text-text-primary">
                          {form.qrGeoLat}, {form.qrGeoLng}
                        </p>
                      ) : (
                        <p className="text-sm font-medium text-warning">{t('не заданы')}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={captureLocation}
                      className="shrink-0 rounded-lg border border-primary/40 px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-primary/10"
                    >
                      {form.qrGeoLat != null && form.qrGeoLng != null ? t('Обновить') : t('Задать')}
                    </button>
                  </div>
                  <div className="flex items-center gap-2 border-t border-border pt-2.5">
                    <span className="text-sm text-text-secondary">{t('Радиус')}</span>
                    <input
                      type="number"
                      className="input h-9 w-20 px-2.5 text-center"
                      min={20}
                      max={5000}
                      value={form.qrGeoRadius}
                      onChange={(e) => set('qrGeoRadius', Number(e.target.value))}
                    />
                    <span className="text-sm text-text-muted">{t('м')}</span>
                  </div>
                </div>
              )}
            </div>

          </div>
        </div>

        {/* Правая колонка */}
        <div className="space-y-4">
          {/* Способы оплаты */}
          <div className="card p-5">
            <h3 className="mb-3 text-[15px] font-semibold text-text-primary">{t('Способы оплаты')}</h3>
            <div className="space-y-1">
              <PayRow
                icon={<IconQr className="h-5 w-5" />}
                tone="primary"
                title={t('QR-код')}
                desc={t('Оплата через QR-код')}
                checked={form.payQr}
                onChange={(v) => set('payQr', v, 'instant')}
              />
              <PayRow
                icon={<IconCash className="h-5 w-5" />}
                tone="success"
                title={t('Наличные')}
                desc={t('Оплата наличными средствами')}
                checked={form.payCash}
                onChange={(v) => set('payCash', v, 'instant')}
              />
              <PayRow
                icon={<IconCard className="h-5 w-5" />}
                tone="warning"
                title={t('Карта')}
                desc={t('Оплата банковской картой')}
                checked={form.payCard}
                onChange={(v) => set('payCard', v, 'instant')}
              />
            </div>
            <p className={`mt-3 text-xs ${noMethod ? 'text-danger' : 'text-text-muted'}`}>
              {noMethod
                ? t('Должен быть включён хотя бы один способ оплаты')
                : t('Отключённые способы оплаты будут недоступны на экране оплаты')}
            </p>
            {form.payQr && !data.qrImageUrl && (
              <p className="mt-2 text-xs text-warning">
                {t('QR-оплата включена, но QR-код не загружен — официанты не смогут принять оплату по QR.')}
              </p>
            )}
            {isOwner && <fieldset className="mt-4 space-y-3 border-t border-border pt-4">
              <legend className="sr-only">Расчётные счета и комиссия</legend>
              <h4 className="text-sm font-semibold text-text-primary">Расчётные счета и комиссия</h4>
              {settlementMethods.map(({ label, account, rate }) => <div key={account} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_96px]">
                <div className="grid min-w-0 gap-1 text-sm text-text-secondary">
                  <span>{label} · счёт</span>
                  <Select className="h-9 w-full" disabled={!settlementAccounts.isSuccess || update.isPending}
                    value={form[account]} onChange={(value) => set(account, value)} options={settlementOptions}
                    ariaLabel={label + ' · счёт'} placeholder={settlementAccounts.isPending ? 'Загрузка счетов…' : 'Выберите счёт'} />
                </div>
                <label className="grid gap-1 text-sm text-text-secondary">
                  Комиссия, %
                  <input className="input h-9 w-full" inputMode="decimal" maxLength={8} aria-label={label + ' · комиссия, %'}
                    aria-invalid={(rate === 'cardProcessingFeeRate' ? cardFee === null : qrFee === null) || undefined}
                    aria-describedby="payment-processing-fee-help"
                    value={form[rate]} onChange={(event) => set(rate, event.target.value)} />
                </label>
              </div>)}
              {settlementAccounts.isError && <p role="alert" className="text-xs text-danger">
                Не удалось загрузить счета. <button type="button" className="underline" onClick={() => void settlementAccounts.refetch()}>Повторить</button>
              </p>}
              <p id="payment-processing-fee-help" className={validFees ? 'text-xs text-text-muted' : 'text-xs text-danger'}>
                {validFees
                  ? 'Счёт и ставка фиксируются при открытии смены. При закрытии комиссия с оплат за вычетом возвратов этой смены учитывается как расход по счёту оплаты. 0% отключает комиссию.'
                  : 'Введите ставку от 0 до 100% с точностью до четырёх знаков после запятой.'}
              </p>
            </fieldset>}
          </div>

          {/* QR-оплата */}
          <QrPaymentCard qrImageUrl={data.qrImageUrl} />

          {/* Экран очереди заказов (табло в зале) */}
          <div className="card p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <IconMonitor className="h-5 w-5 shrink-0 text-text-secondary" />
                <h3 className="truncate text-[15px] font-semibold text-text-primary">
                  {t('Экран очереди заказов')}
                </h3>
              </div>
              <Toggle
                checked={form.queueDisplayEnabled}
                onChange={(v) => set('queueDisplayEnabled', v, 'instant')}
              />
            </div>
            <p className="mb-3 text-xs text-text-muted">
              {t('Табло «Готовятся / Готовы» для монитора в зале. Откройте /queue на отдельном экране.')}
            </p>

            {form.queueDisplayEnabled && (
              <div className="space-y-3">
                <div>
                  <p className="mb-1.5 text-sm font-medium text-text-secondary">{t('Что показывать')}</p>
                  <div className="flex rounded-xl bg-background p-1">
                    {(
                      [
                        { value: 'table', label: t('Номера столов') },
                        { value: 'number', label: t('Номера заказов') },
                      ] as { value: 'table' | 'number'; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.value}
                        onClick={() => set('queueDisplayMode', m.value, 'instant')}
                        className={`flex-1 rounded-lg py-2 text-sm font-medium transition-colors ${
                          form.queueDisplayMode === m.value
                            ? 'bg-white text-primary shadow-sm'
                            : 'text-text-muted hover:text-text-secondary'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                {data.queueDisplayCode ? (
                  <div className="space-y-2 rounded-xl border border-border p-3">
                    <p className="text-xs text-text-muted">
                      {t('Откройте эту ссылку на мониторе/ТВ:')}
                    </p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 truncate rounded-lg bg-background px-3 py-2 text-sm font-medium text-text-primary">
                        {queueUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(queueUrl);
                          push({ message: t('Ссылка скопирована'), type: 'success', at: new Date().toISOString() });
                        }}
                        className="shrink-0 rounded-lg border border-primary/40 px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/10"
                      >
                        {t('Копировать')}
                      </button>
                    </div>
                    <a
                      href={`/q/${data.queueDisplayCode}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-2 rounded-lg border border-primary/40 px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/10"
                    >
                      <IconMonitor className="h-4 w-4" />
                      {t('Открыть экран очереди')}
                    </a>
                  </div>
                ) : (
                  <p className="rounded-lg border border-border bg-background px-3 py-2 text-xs text-text-muted">
                    {t('Сохраните изменения — появится ссылка для монитора.')}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Интеграция сайта/приложения доставки */}
          <div className="card p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold text-text-primary">{t('Онлайн-заказы / Доставка')}</h3>
                <p className="mt-1 text-xs text-text-muted">
                  {t('Приём заказов с внешнего сайта или приложения через API EDU POS.')}
                </p>
              </div>
              <Toggle
                checked={form.deliveryEnabled}
                onChange={(value) => {
                  setGeneratedDeliveryKey(null);
                  set('deliveryEnabled', value, 'instant');
                }}
              />
            </div>

            {form.deliveryEnabled && (
              <div className="space-y-3 rounded-xl border border-border p-3">
                <div>
                  <p className="text-xs text-text-muted">{t('Адрес API')}</p>
                  <code className="mt-1 block break-all rounded-lg bg-background px-3 py-2 text-xs text-text-primary">
                    {API_URL}/api/integration/v1
                  </code>
                </div>
                <div>
                  <p className="text-xs text-text-muted">{t('API-ключ')}</p>
                  <code className="mt-1 block break-all rounded-lg bg-background px-3 py-2 text-xs text-text-primary">
                    {generatedDeliveryKey ?? data.deliveryApiKeyPrefix ?? t('Ключ ещё не создан')}
                  </code>
                  {generatedDeliveryKey && (
                    <p className="mt-1.5 text-xs font-medium text-warning">
                      {t('Сохраните ключ сейчас: повторно полный ключ показан не будет.')}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {generatedDeliveryKey && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(generatedDeliveryKey);
                        push({ message: t('Ключ скопирован'), type: 'success', at: new Date().toISOString() });
                      }}
                      className="rounded-lg border border-primary/40 px-3 py-2 text-sm font-medium text-primary hover:bg-primary/10"
                    >
                      {t('Копировать ключ')}
                    </button>
                  )}
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => void createDeliveryKey()}
                      disabled={dirty || !data.deliveryEnabled || generateDeliveryKey.isPending}
                      className="rounded-lg border border-primary/40 px-3 py-2 text-sm font-medium text-primary hover:bg-primary/10 disabled:opacity-50"
                    >
                      {generateDeliveryKey.isPending
                        ? t('Создаём…')
                        : data.deliveryApiKeyConfigured
                          ? t('Перевыпустить ключ')
                          : t('Создать API-ключ')}
                    </button>
                  )}
                </div>
                {isOwner && (dirty || !data.deliveryEnabled) && (
                  <p className="text-xs text-text-muted">
                    {t('Сначала сохраните включение доставки, затем создайте ключ.')}
                  </p>
                )}
                {!isOwner && (
                  <p className="text-xs text-text-muted">
                    {t('Создавать и перевыпускать API-ключ может только владелец.')}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Сохранение — статичная панель внизу страницы */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <p className={`text-sm ${dirty ? 'text-warning' : 'text-text-muted'}`}>
          {dirty ? t('Есть несохранённые изменения') : t('Все изменения сохранены')}
        </p>
        <button
          type="button"
          onClick={() => void saveSettings()}
          disabled={!dirty || !validFees || update.isPending}
          className="btn-primary h-10 rounded-lg px-5 text-sm font-semibold disabled:opacity-50"
        >
          {update.isPending ? t('Сохраняем…') : t('Сохранить изменения')}
        </button>
      </div>
    </div>
  );
}

function IconMonitor({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

function IconPin({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

function Field({
  label,
  children,
  className = '',
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="mb-1.5 block text-sm font-medium text-text-secondary">{label}</label>
      {children}
    </div>
  );
}

function PayRow({
  icon,
  tone,
  title,
  desc,
  checked,
  onChange,
}: {
  icon: React.ReactNode;
  tone: 'primary' | 'success' | 'warning';
  title: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const tones: Record<string, string> = {
    primary: 'bg-primary/10 text-primary',
    success: 'bg-success/10 text-success',
    warning: 'bg-warning/10 text-warning',
  };
  return (
    <div className="flex items-center gap-3 rounded-xl px-1 py-2.5">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}>
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-medium text-text-primary">{title}</p>
        <p className="text-xs text-text-muted">{desc}</p>
      </div>
      <Toggle checked={checked} onChange={onChange} />
    </div>
  );
}
