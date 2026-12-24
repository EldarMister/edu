import { Link } from 'react-router-dom';
import { QR_SOCIALS } from '@/features/qr/InfoSheet';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection } from '@/features/settings/SettingsLayout';
import { usePermissions } from '@/hooks/usePermissions';
import { UserFacingError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { SOCIAL_PLACEHOLDERS } from '../qr/api';
import { useQrNotify } from '../qr/useQrSettingsDraft';
import { ORDO_CONTACTS, type OrdoCabinet, type OrdoContact } from './ordo-api';
import { parsePoint } from './ordo-point';
import { useOrdoDraft } from './useOrdoDraft';

const LINKS = [
  { view: 'clients', title: 'Клиенты', text: 'Кто приходит, сколько покупает и сколько бонусов накопил' },
  { view: 'clientGroups', title: 'Группы клиентов', text: 'Процент бонусов или скидки для каждой группы' },
  { view: 'programs', title: 'Программы лояльности', text: 'Оплата бонусами, приветственный бонус, переход между группами' },
  { view: 'exclusions', title: 'Исключения', text: 'Категории и блюда, которые не участвуют в программе' },
];

type Form = Record<OrdoContact | 'address' | 'point', string>;

function settingsForm({ cafe }: OrdoCabinet): Form {
  const form = { address: cafe.address ?? '', point: cafe.lat !== null && cafe.lng !== null ? `${cafe.lat}, ${cafe.lng}` : '' } as Form;
  for (const field of ORDO_CONTACTS) form[field] = cafe[field] ?? '';
  return form;
}

/** Точку, которую не удалось прочитать, сохранить нельзя. */
function settingsInput({ point, ...rest }: Partial<Form>) {
  if (point === undefined) return rest;
  if (!point.trim()) return { ...rest, lat: null, lng: null };
  const place = parsePoint(point);
  return place && { ...rest, ...place };
}

/** «Настройки»: контакты, точка на карте и соцсети заведения, внизу — разделы программы лояльности. */
export function OrdoSettingsPage() {
  const t = useT();
  const notify = useQrNotify();
  const marketing = usePermissions().canSection('marketing');
  const draft = useOrdoDraft(settingsForm, settingsInput);
  const { form, set } = draft;
  // Из общих настроек: их гость видит, пока поле пустое.
  const general = draft.data?.defaults;
  const text = (field: OrdoContact | 'address', placeholder: string, maxLength: number, inputMode?: 'tel' | 'email') => (
    <input className="input" value={form?.[field] ?? ''} placeholder={placeholder} maxLength={maxLength} inputMode={inputMode}
      onChange={(event) => set(field, event.target.value)} />
  );

  function locate() {
    const failed = (message: string) => notify.error(new UserFacingError(t(message)));
    if (!('geolocation' in navigator)) return failed('Геолокация недоступна на этом устройстве');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => set('point', `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`),
      () => failed('Не удалось получить геолокацию. Разрешите доступ.'), { enableHighAccuracy: true, timeout: 10_000 });
  }

  const generalPoint = general?.lat != null && general.lng != null ? { lat: general.lat, lng: general.lng } : null;
  const place = form?.point.trim() ? parsePoint(form.point) : generalPoint;
  return (
    <SettingsGate query={draft.query}>
      {() =>
        form && (
          <SettingsForm className="settings-page--general" editable={draft.editable} dirty={draft.dirty} saving={draft.saving} canSave={draft.valid} onSave={draft.save}>
            <SettingsSection title="Контакты" intro={t('Гость видит заполненные поля в карточке заведения. Пустые телефон и адрес берутся из общих настроек.')}>
              <SettingsRow label="Номер телефона">{text('phone', general?.phone || '+996 500 123 456', 40, 'tel')}</SettingsRow>
              <SettingsRow label="Эл. почта">{text('email', 'hello@edu-cafe.kg', 120, 'email')}</SettingsRow>
              <SettingsRow label="Адрес">{text('address', general?.address || t('Город, улица, дом'), 200)}</SettingsRow>
              <SettingsRow label="Точка на карте" hintTone={place ? undefined : form.point.trim() ? 'danger' : 'warning'}
                hint={place ? <a href={`https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`} target="_blank" rel="noopener noreferrer">{t('Проверить точку на карте')}</a>
                  : t(form.point.trim() ? 'Вставьте координаты «широта, долгота» или ссылку из 2ГИС или Google Карт.'
                    : 'Точка не задана: заведение видно только в списке, на карте приложения его нет.')}>
                <div className="settings-inline">
                  <input className="input min-w-0 max-w-[330px] flex-1" aria-label={t('Точка на карте')} value={form.point}
                    placeholder={generalPoint ? `${generalPoint.lat}, ${generalPoint.lng}` : t('Координаты или ссылка из 2ГИС')}
                    onChange={(event) => set('point', event.target.value)} />
                  <button type="button" className="btn-secondary btn-md" onClick={locate}>{t('Я сейчас здесь')}</button>
                </div>
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Социальные сети" intro={t('Можно вписать имя профиля или полную ссылку.')}>
              {QR_SOCIALS.map(({ key, label }) => (
                <SettingsRow key={key} label={label}>{text(key, (key === 'instagram' && general?.instagram) || SOCIAL_PLACEHOLDERS[key], 200)}</SettingsRow>
              ))}
            </SettingsSection>

            {marketing && (
              <SettingsSection title="Программа лояльности">
                <ul className="ordo-links">
                  {LINKS.map((link) => (
                    <li key={link.view}>
                      <Link to={`?section=marketing&view=${link.view}`}>
                        <span><b>{t(link.title)}</b>{t(link.text)}</span>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 6 6 6-6 6" /></svg>
                      </Link>
                    </li>
                  ))}
                </ul>
              </SettingsSection>
            )}
          </SettingsForm>
        )
      }
    </SettingsGate>
  );
}
