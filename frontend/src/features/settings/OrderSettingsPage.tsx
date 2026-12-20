import { Link } from 'react-router-dom';
import { Toggle } from '@/components/Toggle';
import { useT } from '@/lib/i18n';
import { DEFAULT_WAITER_PERMISSIONS } from '@/lib/order-permissions';
import { useNotifications } from '@/store/notifications';
import type { Settings } from './api';
import { OrderPermissionsSettings } from './OrderPermissionsSettings';
import { OrderSourceEditor, OrderSourceSettings } from './OrderSourceSettings';
import { useEditorRoute } from '../admin/pages/warehouse/workspace-route';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection, useSettingsDraft } from './SettingsLayout';

function orderForm(data: Settings) {
  return {
    qrGeoEnabled: data.qrGeoEnabled,
    qrGeoLat: data.qrGeoLat,
    qrGeoLng: data.qrGeoLng,
    qrGeoRadius: data.qrGeoRadius,
    waiterOrderPermissions: data.waiterOrderPermissions ?? DEFAULT_WAITER_PERMISSIONS,
    guestSystem: data.guestSystem ?? false,
  };
}

/** «Заказы»: источники заказов, гео-проверка QR-меню и права официантов. Табло заказов — в «Приложениях». */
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
    const located = form.qrGeoLat != null && form.qrGeoLng != null;
    return <SettingsForm editable={draft.editable} dirty={draft.dirty} saving={draft.saving}
      canSave={draft.valid} onSave={draft.save}>
      <OrderSourceSettings editable={draft.editable} open={id => openEditor({ type: 'order-source', id })}/>
      <SettingsSection title="Касса">
        <SettingsRow label="Гостевая система" toggle
          hint={t('На кассе блюда заказа записываются на гостей стола: «Гость 1», «Гость 2»… Гостя можно добавить одной кнопкой, счёт печатается с блюдами каждого гостя. Выключена — заказ без гостей, как раньше.')}>
          <Toggle ariaLabel={t('Гостевая система')} checked={form.guestSystem}
            onChange={(value) => set('guestSystem', value)} />
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Табло заказов"
        intro={<>{t('Экран очереди «Готовятся / Готовы» подключается и настраивается в разделе «Приложения».')}{' '}
          <Link to="?section=apps&view=all&app=queue" className="settings-link">{t('Открыть «Табло заказов»')}</Link></>}>
        {null}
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
