import { Toggle } from '@/components/Toggle';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import type { Settings } from './api';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection, useSettingsDraft } from './SettingsLayout';

function orderForm(data: Settings) {
  return {
    queueDisplayEnabled: data.queueDisplayEnabled,
    queueDisplayMode: data.queueDisplayMode,
    qrGeoEnabled: data.qrGeoEnabled,
    qrGeoLat: data.qrGeoLat,
    qrGeoLng: data.qrGeoLng,
    qrGeoRadius: data.qrGeoRadius,
  };
}

const queueModes = [
  { value: 'table', label: 'Номера столов' },
  { value: 'number', label: 'Номера заказов' },
] as const;

/** «Заказы»: экран очереди в зале и гео-проверка заказов из QR-меню. */
export function OrderSettingsPage() {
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

  return <SettingsGate query={draft.settings}>{() => {
    if (!form || !data) return null;
    const queueUrl = data.queueDisplayCode ? `${window.location.origin}/q/${data.queueDisplayCode}` : '';
    const located = form.qrGeoLat != null && form.qrGeoLng != null;
    return <SettingsForm editable={draft.editable} dirty={draft.dirty} saving={draft.saving}
      canSave={draft.valid} onSave={draft.save}>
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
    </SettingsForm>;
  }}</SettingsGate>;
}
