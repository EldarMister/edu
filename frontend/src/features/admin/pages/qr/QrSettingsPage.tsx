import { QR_LANGUAGES, type QrLanguage } from '@/features/qr/i18n';
import { QR_SOCIALS } from '@/features/qr/InfoSheet';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { QR_TEXT_FIELDS, useMenuChannel, type QrAdminSettings, type QrTextField } from './api';
import { useQrSettingsDraft } from './useQrSettingsDraft';

type Form = Record<QrTextField, string> & { language: QrLanguage };

function settingsForm(data: QrAdminSettings): Form {
  const form = { language: data.language } as Form;
  for (const field of QR_TEXT_FIELDS) form[field] = data[field] ?? '';
  return form;
}

const SOCIAL_PLACEHOLDERS: Record<string, string> = {
  instagram: '@edu_cafe',
  facebook: 'facebook.com/educafe',
  tiktok: '@edu_cafe',
  telegram: '@edu_cafe',
  twitter: '@edu_cafe',
  youtube: '@educafe',
};

/** «Настройки»: язык гостевой страницы, контакты, Wi-Fi и соцсети заведения. */
export function QrSettingsPage() {
  const t = useT();
  const online = useMenuChannel() === 'online';
  const draft = useQrSettingsDraft(settingsForm);
  const { form, set } = draft;
  // Из общих настроек: их гость видит, пока поле пустое.
  const general = draft.data?.defaults;
  const text = (field: QrTextField, placeholder: string, extra?: { inputMode?: 'tel' | 'email'; maxLength?: number }) => (
    <input
      className="input"
      value={form?.[field] ?? ''}
      placeholder={placeholder}
      maxLength={extra?.maxLength ?? 120}
      inputMode={extra?.inputMode}
      onChange={(event) => set(field, event.target.value)}
    />
  );
  return (
    <SettingsGate query={draft.query}>
      {() =>
        form && (
          <SettingsForm className="settings-page--general" editable={draft.editable} dirty={draft.dirty} saving={draft.saving} onSave={draft.save}>
            <SettingsSection title="Язык">
              <SettingsRow label="Язык меню" hint={t('На этом языке гость видит кнопки и подписи. Названия блюд показываются как в меню.')}>
                <select className="input" value={form.language} onChange={(event) => set('language', event.target.value as QrLanguage)}>
                  {QR_LANGUAGES.map(({ value, label }) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Контакты" intro={t('Гость видит заполненные поля в карточке заведения. Пустые телефон и адрес берутся из общих настроек.')}>
              <SettingsRow label="Номер телефона">{text('phone', general?.phone || '+996 500 123 456', { inputMode: 'tel', maxLength: 40 })}</SettingsRow>
              <SettingsRow label="Эл. почта">{text('email', 'hello@edu-cafe.kg', { inputMode: 'email' })}</SettingsRow>
              <SettingsRow label="Адрес">{text('address', general?.address || 'ул. Киевская 120', { maxLength: 200 })}</SettingsRow>
              <SettingsRow label="Город">{text('city', 'Бишкек', { maxLength: 80 })}</SettingsRow>
            </SettingsSection>

            {/* Онлайн-меню открыто всем по ссылке — пароль Wi-Fi показывается только в меню стола. */}
            {!online && (
              <SettingsSection title="Wi-Fi" intro={t('Гость увидит название сети и сможет скопировать пароль.')}>
                <SettingsRow label="Название сети">{text('wifiName', 'EDU_CAFE', { maxLength: 64 })}</SettingsRow>
                <SettingsRow label="Пароль">{text('wifiPassword', '', { maxLength: 64 })}</SettingsRow>
              </SettingsSection>
            )}

            <SettingsSection title="Социальные сети" intro={t('Можно вписать имя профиля или полную ссылку.')}>
              {QR_SOCIALS.map(({ key, label }) => (
                <SettingsRow key={key} label={label}>{text(key, (key === 'instagram' && general?.instagram) || SOCIAL_PLACEHOLDERS[key] || '', { maxLength: 200 })}</SettingsRow>
              ))}
            </SettingsSection>
          </SettingsForm>
        )
      }
    </SettingsGate>
  );
}
