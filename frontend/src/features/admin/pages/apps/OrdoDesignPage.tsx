import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { QR_SOCIALS } from '@/features/qr/InfoSheet';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { downscaleToDataUrl } from '@/lib/image';
import { useQrMenuContent } from '../qr/api';
import { useQrNotify } from '../qr/useQrSettingsDraft';
import type { OrdoCabinet } from './ordo-api';
import { OrdoLogo, OrdoPhonePreview, type OrdoGuestPage } from './OrdoPhonePreview';
import { useOrdoDraft } from './useOrdoDraft';

interface Form {
  displayName: string;
  /** Свои картинки (data URL) или null. */
  logo: string | null;
  cover: string | null;
}

const designForm = ({ cafe }: OrdoCabinet): Form => ({ displayName: cafe.displayName ?? '', logo: cafe.logo, cover: cafe.cover });
const designInput = ({ displayName, logo, cover }: Partial<Form>) => ({ displayName, logoData: logo, coverData: cover });

/** «Дизайн»: название, логотип и шапка — с живым предпросмотром страницы заведения в рамке телефона. */
export function OrdoDesignPage() {
  const t = useT();
  const draft = useOrdoDraft(designForm, designInput);
  const { form, set, data } = draft;
  const content = useQrMenuContent();
  const notify = useQrNotify();
  const logoInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  const pick = (field: 'logo' | 'cover', side: number, quality: number) => async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      set(field, await downscaleToDataUrl(file, side, quality, '#fff'));
    } catch (failure) {
      notify.error(failure);
    }
  };

  const page = useMemo<OrdoGuestPage | null>(() => {
    if (!data || !form) return null;
    const { cafe, defaults, group } = data;
    const address = cafe.address || defaults.address || '', phone = cafe.phone || defaults.phone || '';
    const contacts = [
      { label: 'Адрес', value: address }, { label: 'Телефон', value: phone }, { label: 'Эл. почта', value: cafe.email },
      ...QR_SOCIALS.map(({ key, label }) => ({ label, value: cafe[key] || (key === 'instagram' ? defaults.instagram : null) })),
    ];
    return {
      name: form.displayName.trim() || defaults.name, logo: form.logo ?? defaults.logo, cover: form.cover, address, phone,
      reward: `${group.program === 'bonus' ? 'Кешбэк' : 'Скидка'} ${group.percent.toLocaleString('ru-RU')}%`,
      contacts: contacts.flatMap(({ label, value }) => (value ? [{ label, value }] : [])),
      promotions: data.promotions, menu: content.data,
    };
  }, [data, form, content.data]);

  return (
    <SettingsGate query={draft.query}>
      {() =>
        form && page && (
          <div className="qr-design">
            <SettingsForm className="settings-page--general" editable={draft.editable} dirty={draft.dirty} saving={draft.saving} onSave={draft.save}>
              <SettingsSection title="Заведение">
                <SettingsRow label="Название" hint={t('Так заведение подписано в приложении. Пустое поле — название из общих настроек.')}>
                  <input className="input" value={form.displayName} maxLength={80} placeholder={data?.defaults.name}
                    onChange={(event) => set('displayName', event.target.value)} />
                </SettingsRow>
                <SettingsRow label="Логотип" hint={t('Квадратная картинка PNG, JPG или WebP. Без своего логотипа берётся логотип из общих настроек.')}>
                  <div className="flex flex-wrap items-center gap-3">
                    <OrdoLogo src={page.logo} name={page.name} size={56} />
                    <button type="button" className="btn-secondary btn-md" onClick={() => logoInput.current?.click()}>{t(form.logo ? 'Заменить' : 'Загрузить')}</button>
                    {form.logo && <button type="button" className="btn-ghost btn-md text-danger" onClick={() => set('logo', null)}>{t('Убрать')}</button>}
                    <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick('logo', 384, 0.9)} />
                  </div>
                </SettingsRow>
              </SettingsSection>

              <SettingsSection title="Шапка" intro={t('Фотография вверху страницы заведения. Лучше горизонтальная, 16:9. Без неё страница начинается с названия.')}>
                <div className="qr-slides">
                  {form.cover ? (
                    <div className="qr-slide"><img src={form.cover} alt={t('Шапка')} /></div>
                  ) : (
                    <button type="button" className="qr-slide qr-slide--add" onClick={() => coverInput.current?.click()}>+ {t('Добавить фото')}</button>
                  )}
                </div>
                {form.cover && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button type="button" className="btn-secondary btn-md" onClick={() => coverInput.current?.click()}>{t('Заменить')}</button>
                    <button type="button" className="btn-ghost btn-md text-danger" onClick={() => set('cover', null)}>{t('Убрать')}</button>
                  </div>
                )}
                <input ref={coverInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick('cover', 1280, 0.84)} />
              </SettingsSection>
            </SettingsForm>

            <aside className="qr-preview" aria-label={t('Предпросмотр')}>
              <div className="qr-preview-head">
                <span>{t('Предпросмотр')}</span>
                <button type="button" className="settings-link" onClick={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}>
                  {t(theme === 'dark' ? 'Светлая тема' : 'Тёмная тема')}
                </button>
              </div>
              <OrdoPhonePreview page={page} theme={theme} />
              <p className="qr-preview-note">{t('Так страницу заведения увидит гость в приложении ordo +.')}</p>
            </aside>
          </div>
        )
      }
    </SettingsGate>
  );
}
