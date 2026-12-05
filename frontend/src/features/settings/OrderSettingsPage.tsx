import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Toggle } from '@/components/Toggle';
import { API_URL, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { DEFAULT_WAITER_PERMISSIONS } from '@/lib/order-permissions';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { useGenerateDeliveryApiKey, type Settings } from './api';
import { OrderPermissionsSettings } from './OrderPermissionsSettings';
import { OrderSourceEditor, OrderSourceSettings } from './OrderSourceSettings';
import { useEditorRoute } from '../admin/pages/warehouse/workspace-route';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection, useSettingsDraft } from './SettingsLayout';

function orderForm(data: Settings) {
  return {
    queueDisplayEnabled: data.queueDisplayEnabled,
    queueDisplayMode: data.queueDisplayMode,
    qrGeoEnabled: data.qrGeoEnabled,
    qrGeoLat: data.qrGeoLat,
    qrGeoLng: data.qrGeoLng,
    qrGeoRadius: data.qrGeoRadius,
    waiterOrderPermissions: data.waiterOrderPermissions ?? DEFAULT_WAITER_PERMISSIONS,
  };
}

const queueModes = [
  { value: 'table', label: 'Номера столов' },
  { value: 'number', label: 'Номера заказов' },
] as const;

/** «Заказы»: экран очереди в зале, гео-проверка QR-меню и права официантов. */
export function OrderSettingsPage() {
  const { editor, openEditor, closeEditor } = useEditorRoute();
  const t = useT();
  const push = useNotifications((state) => state.push);
  const draft = useSettingsDraft({ read: orderForm });
  const { form, set, data } = draft;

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
        draft.edit((current) => ({ ...current, qrGeoLat: lat, qrGeoLng: lng }));
        push({ message: t('Координаты получены. Нажмите «Сохранить»'), type: 'success', at: new Date().toISOString() });
      },
      () => push({ message: t('Не удалось получить геолокацию. Разрешите доступ.'), type: 'error', at: new Date().toISOString() }),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  if (editor?.type === 'order-source') return <OrderSourceEditor id={editor.id} editable={draft.editable} close={closeEditor}/>;
  return <SettingsGate query={draft.settings}>{() => {
    if (!form || !data) return null;
    const queueUrl = data.queueDisplayCode ? `${window.location.origin}/q/${data.queueDisplayCode}` : '';
    const located = form.qrGeoLat != null && form.qrGeoLng != null;
    return <SettingsForm editable={draft.editable} dirty={draft.dirty} saving={draft.saving}
      canSave={draft.valid} onSave={draft.save}>
      <OrderSourceSettings editable={draft.editable} open={id => openEditor({ type: 'order-source', id })}/>
      <SettingsSection title="Экран очереди заказов">
        <SettingsRow label="Показывать экран очереди" toggle
          hint={t('Табло «Готовятся / Готовы» для монитора в зале. Откройте /queue на отдельном экране.')}>
          <Toggle ariaLabel={t('Показывать экран очереди')} checked={form.queueDisplayEnabled}
            onChange={(value) => set('queueDisplayEnabled', value)} />
        </SettingsRow>
        {form.queueDisplayEnabled && <>
          <SettingsRow label="Что показывать">
            <div className="flex max-w-sm rounded-lg bg-background p-1" role="radiogroup" aria-label={t('Что показывать')}>
              {queueModes.map((mode) => <button key={mode.value} type="button" role="radio"
                aria-checked={form.queueDisplayMode === mode.value}
                onClick={() => set('queueDisplayMode', mode.value)}
                className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${form.queueDisplayMode === mode.value
                  ? 'bg-card text-primary shadow-sm' : 'text-text-muted hover:text-text-secondary'}`}>
                {t(mode.label)}
              </button>)}
            </div>
          </SettingsRow>
          <SettingsRow label="Ссылка для монитора"
            hint={data.queueDisplayCode ? t('Откройте эту ссылку на мониторе или ТВ в зале.') : t('Сохраните изменения — появится ссылка для монитора.')}>
            {data.queueDisplayCode && <div className="space-y-2">
              <div className="settings-inline">
                <code className="settings-code min-w-0 flex-1 truncate">{queueUrl}</code>
                <button type="button" className="btn-secondary btn-md" onClick={() => {
                  void navigator.clipboard?.writeText(queueUrl);
                  push({ message: t('Ссылка скопирована'), type: 'success', at: new Date().toISOString() });
                }}>{t('Копировать')}</button>
              </div>
              <a href={`/q/${data.queueDisplayCode}`} target="_blank" rel="noopener noreferrer" className="settings-link inline-block text-sm">
                {t('Открыть экран очереди')} ↗
              </a>
            </div>}
          </SettingsRow>
        </>}
      </SettingsSection>

      <SettingsSection title="QR-меню">
        <SettingsRow label="Гео-проверка QR-заказа" toggle
          hint={t('Заказ из QR-меню примут, только если гость рядом с кафе. Проверка работает, когда заданы координаты.')}>
          <Toggle ariaLabel={t('Гео-проверка QR-заказа')} checked={form.qrGeoEnabled}
            onChange={(value) => set('qrGeoEnabled', value)} />
        </SettingsRow>
        {form.qrGeoEnabled && <>
          <SettingsRow label="Координаты кафе">
            <div className="settings-inline">
              <span className={`min-w-0 flex-1 truncate py-2 font-medium ${located ? 'text-text-primary' : 'text-warning'}`}>
                {located ? `${form.qrGeoLat}, ${form.qrGeoLng}` : t('не заданы')}
              </span>
              <button type="button" className="btn-secondary btn-md" onClick={captureLocation}>
                {located ? t('Обновить') : t('Задать')}
              </button>
            </div>
          </SettingsRow>
          <SettingsRow label="Радиус">
            <span className="poster-value-unit w-32">
              <input type="number" className="input text-center" min={20} max={5000} aria-label={t('Радиус')}
                value={form.qrGeoRadius} onChange={(event) => set('qrGeoRadius', Number(event.target.value))} />
              <span className="poster-value-unit__suffix">{t('м')}</span>
            </span>
          </SettingsRow>
        </>}
      </SettingsSection>

      <SettingsSection title="Доставка">
        <Link to="?section=settings&view=delivery" className="text-sm font-medium text-primary hover:underline">
          {t('Настройки доставки')}
        </Link>
      </SettingsSection>

      <OrderPermissionsSettings permissions={form.waiterOrderPermissions} disabled={draft.saving}
        onPermissions={(value) => set('waiterOrderPermissions', value)} />
    </SettingsForm>;
  }}</SettingsGate>;
}

const deliveryForm = (data: Settings) => ({ deliveryEnabled: data.deliveryEnabled });

export function DeliverySettingsPage() {
  const t = useT();
  const push = useNotifications((state) => state.push);
  const isOwner = useAuth((state) => state.user?.role === 'OWNER');
  const generateDeliveryKey = useGenerateDeliveryApiKey();
  const [generatedKey, setGeneratedDeliveryKey] = useState<string | null>(null);
  const generatedDeliveryKey = isOwner ? generatedKey : null;
  const draft = useSettingsDraft({ read: deliveryForm });
  const { form, set, data, dirty } = draft;

  const createDeliveryKey = async () => {
    try {
      const result = await generateDeliveryKey.mutateAsync();
      setGeneratedDeliveryKey(result.apiKey);
      push({ message: t('Новый API-ключ создан. Скопируйте его сейчас.'), type: 'success', at: new Date().toISOString() });
    } catch (err) {
      push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  };

  return <SettingsGate query={draft.settings}>{() => {
    if (!form || !data) return null;
    return <SettingsForm editable={draft.editable} dirty={dirty} saving={draft.saving} canSave={draft.valid} onSave={draft.save}>
      <SettingsSection>
        <SettingsRow label="Работать с доставкой" toggle
          hint={t('Приём заказов с внешнего сайта или приложения через API EDU POS.')}>
          <Toggle ariaLabel={t('Работать с доставкой')} checked={form.deliveryEnabled} onChange={(value) => {
            setGeneratedDeliveryKey(null);
            set('deliveryEnabled', value);
          }} />
        </SettingsRow>
        {form.deliveryEnabled && <>
          <SettingsRow label="Адрес API">
            <code className="settings-code">{API_URL}/api/integration/v1</code>
          </SettingsRow>
          <SettingsRow label="API-ключ"
            hint={generatedDeliveryKey ? t('Сохраните ключ сейчас: повторно полный ключ показан не будет.')
              : !isOwner ? t('Создавать и перевыпускать API-ключ может только владелец.')
                : dirty || !data.deliveryEnabled ? t('Сначала сохраните включение доставки, затем создайте ключ.') : undefined}
            hintTone={generatedDeliveryKey ? 'warning' : undefined}>
            <code className="settings-code">{generatedDeliveryKey ?? data.deliveryApiKeyPrefix ?? t('Ключ ещё не создан')}</code>
            {(generatedDeliveryKey || isOwner) && <div className="mt-2 flex flex-wrap gap-2">
              {generatedDeliveryKey && <button type="button" className="btn-secondary btn-md" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(generatedDeliveryKey);
                  push({ message: t('Ключ скопирован'), type: 'success', at: new Date().toISOString() });
                } catch {
                  push({ message: t('Выделите ключ и скопируйте его вручную.'), type: 'error', at: new Date().toISOString() });
                }
              }}>{t('Копировать ключ')}</button>}
              {isOwner && <button type="button" className="btn-secondary btn-md" onClick={() => void createDeliveryKey()}
                disabled={dirty || !data.deliveryEnabled || generateDeliveryKey.isPending}>
                {generateDeliveryKey.isPending ? t('Создаём…')
                  : data.deliveryApiKeyConfigured ? t('Перевыпустить ключ') : t('Создать API-ключ')}
              </button>}
            </div>}
          </SettingsRow>
        </>}
      </SettingsSection>
    </SettingsForm>;
  }}</SettingsGate>;
}
