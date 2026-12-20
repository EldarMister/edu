// Port of PWA features/admin/pages/qr/QrSettingsPage.tsx.
import React from 'react';
import { TextInput } from '@/components/typography';
import { Select } from '@/components/Select';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection, settingsStyles } from '@/features/settings/SettingsLayout';
import {
  QR_LANGUAGES, QR_SOCIALS, QR_TEXT_FIELDS, useMenuChannel, type QrAdminSettings, type QrLanguage, type QrTextField,
} from '@/services/api/qrMenu';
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
  const online = useMenuChannel() === 'online';
  const draft = useQrSettingsDraft(settingsForm);
  const { form, set } = draft;
  const text = (field: QrTextField, label: string, placeholder: string,
    extra: { keyboardType?: 'phone-pad' | 'email-address'; maxLength?: number; plain?: boolean } = {}) => (
    <TextInput
      accessibilityLabel={label}
      style={settingsStyles.input}
      value={form?.[field] ?? ''}
      placeholder={placeholder}
      maxLength={extra.maxLength ?? 120}
      keyboardType={extra.keyboardType}
      autoCapitalize={extra.plain ? 'none' : undefined}
      autoCorrect={extra.plain ? false : undefined}
      onChangeText={(value) => set(field, value)}
    />
  );
  return (
    <SettingsGate query={draft.query}>
      {() =>
        form && (
          <SettingsForm editable={draft.editable} dirty={draft.dirty} saving={draft.saving} onSave={draft.save}>
            <SettingsSection title="Язык">
              <SettingsRow label="Язык меню" hint="На этом языке гость видит кнопки и подписи. Названия блюд показываются как в меню.">
                <Select<QrLanguage> title="Язык меню" style={settingsStyles.select} value={form.language}
                  onChange={(value) => set('language', value)}
                  options={QR_LANGUAGES.map(({ value, label }) => ({ value, label, translate: false }))} />
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Контакты" intro="Гость видит заполненные поля в карточке заведения. Пустые телефон и адрес берутся из общих настроек.">
              <SettingsRow label="Номер телефона">{text('phone', 'Номер телефона', '+996 500 123 456', { keyboardType: 'phone-pad', maxLength: 40 })}</SettingsRow>
              <SettingsRow label="Эл. почта">{text('email', 'Эл. почта', 'hello@edu-cafe.kg', { keyboardType: 'email-address', plain: true })}</SettingsRow>
              <SettingsRow label="Адрес">{text('address', 'Адрес', 'ул. Киевская 120', { maxLength: 200 })}</SettingsRow>
              <SettingsRow label="Город">{text('city', 'Город', 'Бишкек', { maxLength: 80 })}</SettingsRow>
            </SettingsSection>

            {/* Онлайн-меню открыто всем по ссылке — пароль Wi-Fi показывается только в меню стола. */}
            {!online ? (
              <SettingsSection title="Wi-Fi" intro="Гость увидит название сети и сможет скопировать пароль.">
                <SettingsRow label="Название сети">{text('wifiName', 'Название сети', 'EDU_CAFE', { maxLength: 64, plain: true })}</SettingsRow>
                <SettingsRow label="Пароль">{text('wifiPassword', 'Пароль', '', { maxLength: 64, plain: true })}</SettingsRow>
              </SettingsSection>
            ) : null}

            <SettingsSection title="Социальные сети" intro="Можно вписать имя профиля или полную ссылку.">
              {QR_SOCIALS.map(({ key, label }) => (
                <SettingsRow key={key} label={label}>{text(key, label, SOCIAL_PLACEHOLDERS[key] ?? '', { maxLength: 200, plain: true })}</SettingsRow>
              ))}
            </SettingsSection>
          </SettingsForm>
        )
      }
    </SettingsGate>
  );
}
