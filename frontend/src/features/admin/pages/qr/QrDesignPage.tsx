import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { QrMenu } from '@/features/qr/api';
import { QrLanguageProvider } from '@/features/qr/i18n';
import { MenuScreen } from '@/features/qr/MenuScreen';
import { accentStyle, DEFAULT_QR_ACCENT, normalizeAccent, QR_ACCENT_PRESETS, type QrTheme } from '@/features/qr/theme';
import { CafeLogo } from '@/features/qr/ui';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection } from '@/features/settings/SettingsLayout';
import { downscaleToDataUrl, resolveApiImage } from '@/lib/image';
import { useT } from '@/lib/i18n';
import { useQrMenuContent, useQrSlideMutations, type QrAdminSettings, type QrSettingsInput } from './api';
import { useQrNotify, useQrSettingsDraft } from './useQrSettingsDraft';
import '@/features/qr/qr.css';
import './qr-admin.css';

const MAX_SLIDES = 8;
const HEX_RE = /^#[0-9a-f]{6}$/i;

interface Form {
  displayName: string;
  accentColor: string;
  /** Ссылка на сохранённый логотип, новый логотип (data URL) или null. */
  logo: string | null;
}

function designForm(data: QrAdminSettings): Form {
  return { displayName: data.displayName, accentColor: normalizeAccent(data.accentColor), logo: data.logoUrl };
}

function designInput({ logo, ...rest }: Partial<Form>): QrSettingsInput {
  return logo === undefined ? rest : { ...rest, logo };
}

/** «Дизайн»: название, логотип, акцентный цвет и слайдер — с живым предпросмотром в рамке телефона. */
export function QrDesignPage() {
  const t = useT();
  const draft = useQrSettingsDraft(designForm, designInput);
  const { form, set, data } = draft;
  const content = useQrMenuContent();
  const slides = useQrSlideMutations();
  const notify = useQrNotify();
  const logoInput = useRef<HTMLInputElement>(null);
  const slideInput = useRef<HTMLInputElement>(null);
  const [hex, setHex] = useState<string | null>(null);
  const [theme, setTheme] = useState<QrTheme>('light');
  const slidesBusy = slides.add.isPending || slides.remove.isPending || slides.reorder.isPending;

  async function pickLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      set('logo', await downscaleToDataUrl(file, 320, 0.9));
    } catch (failure) {
      notify.error(failure);
    }
  }

  async function pickSlides(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])].slice(0, Math.max(0, MAX_SLIDES - (data?.slides.length ?? 0)));
    event.target.value = '';
    try {
      for (const file of files) await slides.add.mutateAsync(await downscaleToDataUrl(file, 1280, 0.84));
    } catch (failure) {
      notify.error(failure);
    }
  }

  function moveSlide(index: number, delta: number) {
    if (!data) return;
    const ids = data.slides.map((slide) => slide.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    slides.reorder.mutate(ids, { onError: notify.error });
  }

  // Предпросмотр: настоящий экран гостя на текущем меню и несохранённом черновике.
  const previewMenu = useMemo<QrMenu | null>(() => {
    if (!data || !form) return null;
    const categories = (content.data?.categories ?? []).filter((category) => category.qrVisible);
    const shown = new Set(categories.map((category) => category.id));
    return {
      cafe: { name: data.cafeName, address: data.address, phone: data.phone },
      table: { id: 'preview', number: 1, hall: null },
      geo: { required: false, radius: 0 },
      categories: categories.map((category, index) => ({ ...category, sortOrder: index })),
      dishes: (content.data?.dishes ?? []).filter((dish) => dish.qrVisible && shown.has(dish.categoryId)),
      design: {
        name: form.displayName.trim() || data.cafeName,
        logoUrl: form.logo,
        accentColor: form.accentColor,
        language: data.language,
        slides: data.slides,
      },
      info: { address: data.address, phone: data.phone },
      reviewsEnabled: data.reviewsEnabled,
    };
  }, [data, form, content.data]);

  return (
    <SettingsGate query={draft.query}>
      {() =>
        form && data && (
          <div className="qr-design">
            <SettingsForm className="settings-page--general" editable={draft.editable} dirty={draft.dirty} saving={draft.saving} onSave={draft.save}>
              <SettingsSection title="Заведение">
                <SettingsRow label="Название" hint={t('Показывается гостю в шапке меню. Пустое поле — название из общих настроек.')}>
                  <input
                    className="input"
                    value={form.displayName}
                    maxLength={60}
                    placeholder={data.cafeName}
                    onChange={(event) => set('displayName', event.target.value)}
                  />
                </SettingsRow>
                <SettingsRow label="Логотип" hint={t('Квадратная картинка PNG, JPG или WebP. Без логотипа показывается первая буква названия.')}>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="qr-root rounded-full bg-transparent" style={accentStyle(form.accentColor)}>
                      <CafeLogo src={form.logo} name={form.displayName || data.cafeName} size={56} />
                    </div>
                    <button type="button" className="btn-secondary btn-md" onClick={() => logoInput.current?.click()}>
                      {t(form.logo ? 'Заменить' : 'Загрузить')}
                    </button>
                    {form.logo && (
                      <button type="button" className="btn-ghost btn-md text-danger" onClick={() => set('logo', null)}>
                        {t('Убрать')}
                      </button>
                    )}
                    <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pickLogo} />
                  </div>
                </SettingsRow>
              </SettingsSection>

              <SettingsSection title="Цвет">
                <SettingsRow label="Акцентный цвет" hint={t('Цвет основных кнопок, корзины и активной категории на странице гостя.')}>
                  <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t('Акцентный цвет')}>
                    {QR_ACCENT_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        role="radio"
                        aria-checked={form.accentColor === color}
                        aria-label={color}
                        title={color}
                        className="qr-swatch"
                        style={{ backgroundColor: color }}
                        onClick={() => {
                          setHex(null);
                          set('accentColor', color);
                        }}
                      />
                    ))}
                    <label className="qr-swatch qr-swatch--custom" title={t('Свой цвет')}>
                      <input
                        type="color"
                        aria-label={t('Свой цвет')}
                        value={form.accentColor}
                        onChange={(event) => {
                          setHex(null);
                          set('accentColor', event.target.value.toLowerCase());
                        }}
                      />
                    </label>
                    <input
                      className="input !w-28"
                      aria-label="HEX"
                      value={hex ?? form.accentColor}
                      maxLength={7}
                      spellCheck={false}
                      aria-invalid={hex !== null && !HEX_RE.test(hex)}
                      onChange={(event) => {
                        const value = event.target.value.trim();
                        setHex(value);
                        if (HEX_RE.test(value)) set('accentColor', value.toLowerCase());
                      }}
                      onBlur={() => setHex(null)}
                    />
                    {form.accentColor !== DEFAULT_QR_ACCENT && (
                      <button type="button" className="settings-link text-sm" onClick={() => { setHex(null); set('accentColor', DEFAULT_QR_ACCENT); }}>
                        {t('Сбросить')}
                      </button>
                    )}
                  </div>
                </SettingsRow>
              </SettingsSection>

              <SettingsSection
                title="Слайдер"
                intro={t('Баннеры сверху меню: акции, новинки, фото зала. Лучше горизонтальные картинки 16:9. Слайды сохраняются сразу.')}
              >
                <div className="qr-slides">
                  {data.slides.map((slide, index) => (
                    <div key={slide.id} className="qr-slide">
                      <img src={resolveApiImage(slide.imageUrl) ?? undefined} alt={`${t('Слайд')} ${index + 1}`} />
                      <div className="qr-slide-actions">
                        <button type="button" aria-label={t('Сдвинуть влево')} title={t('Сдвинуть влево')} disabled={index === 0 || slidesBusy} onClick={() => moveSlide(index, -1)}>
                          ←
                        </button>
                        <button
                          type="button"
                          aria-label={t('Сдвинуть вправо')}
                          title={t('Сдвинуть вправо')}
                          disabled={index === data.slides.length - 1 || slidesBusy}
                          onClick={() => moveSlide(index, 1)}
                        >
                          →
                        </button>
                        <button
                          type="button"
                          aria-label={t('Удалить слайд')}
                          title={t('Удалить слайд')}
                          disabled={slidesBusy}
                          onClick={() => slides.remove.mutate(slide.id, { onError: notify.error })}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                  {data.slides.length < MAX_SLIDES && (
                    <button type="button" className="qr-slide qr-slide--add" disabled={slidesBusy} onClick={() => slideInput.current?.click()}>
                      {slides.add.isPending ? t('Загружаем…') : `+ ${t('Добавить слайд')}`}
                    </button>
                  )}
                  <input ref={slideInput} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={pickSlides} />
                </div>
              </SettingsSection>
            </SettingsForm>

            <aside className="qr-preview" aria-label={t('Предпросмотр')}>
              <div className="qr-preview-head">
                <span>{t('Предпросмотр')}</span>
                <button type="button" className="settings-link" onClick={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}>
                  {t(theme === 'dark' ? 'Светлая тема' : 'Тёмная тема')}
                </button>
              </div>
              <div className="qr-preview-phone">
                {previewMenu && (
                  <QrLanguageProvider language={data.language}>
                    <div className="qr-root h-full" data-qr-theme={theme} style={accentStyle(form.accentColor)}>
                      <MenuScreen
                        menu={previewMenu}
                        theme={theme}
                        onToggleTheme={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
                        onOpenReview={() => undefined}
                      />
                    </div>
                  </QrLanguageProvider>
                )}
              </div>
              <p className="qr-preview-note">{t('Так меню увидит гость. Кнопки в предпросмотре ничего не заказывают.')}</p>
            </aside>
          </div>
        )
      }
    </SettingsGate>
  );
}
