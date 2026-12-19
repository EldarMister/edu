import { useRef, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { downscaleToDataUrl } from '@/lib/image';
import { useNotifications } from '@/store/notifications';
import type { Settings, SettingsInput } from './api';
import {
  SettingsSwitch, SettingsChecks, SettingsForm, SettingsGate, SettingsRow, SettingsSection, useSettingsDraft,
} from './SettingsLayout';

function generalForm(data: Settings) {
  return {
    cafeName: data.cafeName,
    logoData: data.logoData ?? '',
    address: data.address,
    phone: data.phone,
    phone2: data.phone2,
    instagram: data.instagram ?? '',
    website: data.website ?? '',
    roundOrderTotal: data.roundOrderTotal ?? false,
    taxesEnabled: data.taxesEnabled ?? false,
    workShiftApprovalRequired: data.workShiftApprovalRequired ?? false,
    workShiftGeoEnabled: data.workShiftGeoEnabled ?? false,
    workShiftGeoRadius: String(data.workShiftGeoRadius ?? 150),
    cafeLocation: data.qrGeoLat != null && data.qrGeoLng != null ? `${data.qrGeoLat}, ${data.qrGeoLng}` : '',
  };
}

type GeneralForm = ReturnType<typeof generalForm>;

/** «42.874600, 74.612200» as copied from a map; null when it is not a point on the Earth. */
function parseLocation(text: string) {
  const parts = text.trim().split(/[\s,;]+/).filter(Boolean).map(Number);
  if (parts.length !== 2 || parts.some((part) => !Number.isFinite(part))) return null;
  const [lat, lng] = parts;
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

function parseRadius(text: string) {
  const radius = Number(text.trim());
  return Number.isInteger(radius) && radius >= 20 && radius <= 5000 ? radius : null;
}

/** The cafe's coordinates are shared with the QR menu's check: one point for the whole cafe. */
function generalPatch(changes: Partial<GeneralForm>, data: Settings): SettingsInput | null {
  const { cafeLocation, workShiftGeoRadius, ...rest } = changes;
  const body: SettingsInput = { ...rest };
  if (workShiftGeoRadius !== undefined) {
    const radius = parseRadius(workShiftGeoRadius);
    if (radius === null) return null;
    body.workShiftGeoRadius = radius;
  }
  if (cafeLocation !== undefined) {
    const point = cafeLocation.trim() ? parseLocation(cafeLocation) : null;
    if (cafeLocation.trim() && !point) return null;
    body.qrGeoLat = point?.lat ?? null;
    body.qrGeoLng = point?.lng ?? null;
  }
  const located = cafeLocation !== undefined ? body.qrGeoLat != null : data.qrGeoLat != null && data.qrGeoLng != null;
  if ((changes.workShiftGeoEnabled ?? data.workShiftGeoEnabled) && !located) return null;
  return body;
}

/** «Общие» → «Настройки компании»: реквизиты кафе, общие правила кассы и рабочие смены. */
export function GeneralSettingsPage() {
  const t = useT();
  const draft = useSettingsDraft({ read: generalForm, patch: generalPatch });
  const { form, set } = draft;
  const push = useNotifications((state) => state.push);
  const logoInput = useRef<HTMLInputElement>(null);
  async function chooseLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      set('logoData', await downscaleToDataUrl(file, 480, 0.9, '#fff'));
    } catch (failure) {
      push({ message: apiError(failure), type: 'error', at: new Date().toISOString() });
    }
  }

  // The owner stands in the cafe and takes its point from this device (the browser needs HTTPS for it).
  const captureLocation = () => {
    if (!('geolocation' in navigator)) {
      push({ message: t('Геолокация недоступна на этом устройстве'), type: 'error', at: new Date().toISOString() });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        draft.edit((current) => ({ ...current, cafeLocation: `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}` }));
        push({ message: t('Координаты получены. Нажмите «Сохранить»'), type: 'success', at: new Date().toISOString() });
      },
      () => push({ message: t('Не удалось получить геолокацию. Разрешите доступ.'), type: 'error', at: new Date().toISOString() }),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };
  const receiptHint = <>
    {t('Название, адрес и телефоны печатаются на чеке, если это включено в')} <Link to="?section=settings&view=receipt">{t('настройках чека')}</Link>.
  </>;
  return <SettingsGate query={draft.settings}>{() => {
    if (!form) return null;
    const point = parseLocation(form.cafeLocation);
    const locationProblem = form.cafeLocation.trim() && !point ? t('Введите широту и долготу через запятую, например 42.874600, 74.612200.')
      : form.workShiftGeoEnabled && !point ? t('Без координат заведения проверку не включить.') : null;
    return <SettingsForm className="settings-page--general" editable={draft.editable}
    dirty={draft.dirty} saving={draft.saving} canSave={draft.valid} onSave={draft.save}>
    <SettingsSection>
      <SettingsRow label="Название кафе" hint={receiptHint}>
        <input className="input" value={form.cafeName} placeholder="EDU CAFE"
          onChange={(event) => set('cafeName', event.target.value)} />
      </SettingsRow>
      <SettingsRow label="Логотип" hint={t('Квадратная картинка PNG, JPG или WebP. Название, логотип и контакты отсюда берут чек, QR-меню, онлайн-меню, ordo + и Atlas, пока в них не указаны свои.')}>
        <div className="flex flex-wrap items-center gap-3">
          {form.logoData && <img src={form.logoData} alt={t('Логотип')} className="h-14 w-14 rounded-full border border-border bg-[#fff] object-cover" />}
          <input ref={logoInput} type="file" aria-label={t('Загрузить логотип')} className="hidden" accept="image/png,image/jpeg,image/webp" onChange={chooseLogo} />
          {draft.editable && <>
            <button type="button" className="btn-secondary btn-md" onClick={() => logoInput.current?.click()}>{t(form.logoData ? 'Заменить' : 'Загрузить')}</button>
            {form.logoData && <button type="button" className="btn-ghost btn-md text-danger" onClick={() => set('logoData', '')}>{t('Убрать')}</button>}
          </>}
        </div>
      </SettingsRow>
      <SettingsRow label="Адрес">
        <input className="input" value={form.address} placeholder="г. Бишкек, ул. Киевская 120"
          onChange={(event) => set('address', event.target.value)} />
      </SettingsRow>
      <SettingsRow label="Номер телефона">
        <input className="input" value={form.phone} placeholder="+996 500 123 456" inputMode="tel"
          onChange={(event) => set('phone', event.target.value)} />
      </SettingsRow>
      <SettingsRow label="Доп. номер">
        <input className="input" value={form.phone2} placeholder="+996 700 123 456" inputMode="tel"
          onChange={(event) => set('phone2', event.target.value)} />
      </SettingsRow>
      <SettingsRow label="Instagram">
        <input className="input" value={form.instagram} placeholder="@edu_cafe"
          onChange={(event) => set('instagram', event.target.value)} />
      </SettingsRow>
      <SettingsRow label="Сайт">
        <input className="input" value={form.website} placeholder="edu-cafe.kg"
          onChange={(event) => set('website', event.target.value)} />
      </SettingsRow>
    </SettingsSection>

    <SettingsSection title="Общие настройки">
      <SettingsRow label="Касса">
        <SettingsChecks>
          <SettingsSwitch label="Округлять сумму заказа" checked={form.roundOrderTotal}
            hint={t('Итог новых заказов округляется вниз до целого сома, например 10,60 → 10.')}
            onChange={(value) => set('roundOrderTotal', value)} />
          <SettingsSwitch label="Учитывать налоги" checked={form.taxesEnabled} disabled={draft.saving}
            hint={<>
              {t('Настройте ставки в разделе')} <Link className="settings-link" to="?section=settings&view=taxes">{t('«Налоги»')}</Link>{' '}
              {t('и назначьте их позициям или категориям меню.')}
            </>}
            onChange={(value) => set('taxesEnabled', value)} />
        </SettingsChecks>
      </SettingsRow>
    </SettingsSection>

    <SettingsSection title="Рабочие смены">
      <SettingsRow>
        <SettingsChecks>
          <SettingsSwitch label="Требовать подтверждения начала рабочей смены" checked={form.workShiftApprovalRequired}
            hint={<>
              {t('Владелец или сотрудник с правом управления сменами подтверждает запрос в разделе «Персонал → Смены».')}{' '}
              {t('Для отдельной должности правило можно изменить в')}{' '}
              <Link className="settings-link" to="?section=staff&view=positions">{t('«Персонал → Должности»')}</Link>.
            </>}
            onChange={(value) => set('workShiftApprovalRequired', value)} />
          <SettingsSwitch label="Проверять местоположение при начале смены" checked={form.workShiftGeoEnabled}
            hint={t('Сотрудник начнёт смену, только если его телефон или компьютер находится рядом с заведением. Браузер спросит разрешение на геолокацию.')}
            onChange={(value) => set('workShiftGeoEnabled', value)} />
        </SettingsChecks>
      </SettingsRow>
      {form.workShiftGeoEnabled && <>
        <SettingsRow label="Координаты заведения" hintTone={locationProblem ? 'danger' : undefined}
          hint={locationProblem ?? <>
            {t('Те же координаты использует гео-проверка QR-меню.')}{' '}
            {point && <a className="settings-link" target="_blank" rel="noreferrer"
              href={`https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=18/${point.lat}/${point.lng}`}>{t('Показать на карте')}</a>}
          </>}>
          <div className="settings-inline">
            <input className="input min-w-0 flex-1" value={form.cafeLocation} placeholder="42.874600, 74.612200" inputMode="decimal"
              aria-label={t('Координаты заведения')} onChange={(event) => set('cafeLocation', event.target.value)} />
            <button type="button" className="btn-secondary btn-md" onClick={captureLocation}>{t('Определить здесь')}</button>
          </div>
        </SettingsRow>
        <SettingsRow label="Допустимое расстояние" hintTone={parseRadius(form.workShiftGeoRadius) === null ? 'danger' : undefined}
          hint={parseRadius(form.workShiftGeoRadius) === null ? t('От 20 до 5000 метров.')
            : t('Внутри зданий геолокация ошибается на десятки метров: меньше 100 м ставить не стоит.')}>
          <span className="poster-number-unit">
            <input className="input" inputMode="numeric" value={form.workShiftGeoRadius} aria-label={t('Допустимое расстояние')}
              onChange={(event) => set('workShiftGeoRadius', event.target.value)} />
            <span>{t('м')}</span>
          </span>
        </SettingsRow>
      </>}
    </SettingsSection>
  </SettingsForm>;
  }}</SettingsGate>;
}
