import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { SettingsRow, SettingsSection } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { onlineMenuLink, useOnlineMenuMutations, type OnlineMenuStatus } from './api';
import { useQrEditable, useQrNotify } from './useQrSettingsDraft';

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;

const PLACES: { title: string; text: string }[] = [
  { title: 'Instagram', text: '«Редактировать профиль» → «Ссылки» → «Добавить внешнюю ссылку».' },
  { title: 'TikTok', text: '«Изменить профиль» → «Веб-сайт».' },
  { title: 'Telegram', text: 'Описание канала или закреплённое сообщение.' },
  { title: 'WhatsApp Business', text: '«Профиль компании» → «Веб-сайт» — и в быстрые ответы на вопрос «Какое у вас меню?».' },
  { title: '2ГИС и карты', text: 'Поле «Сайт» или «Меню» в карточке заведения.' },
];

/** «Ссылка»: адрес онлайн-меню для соцсетей — скопировать, открыть, сменить и скачать QR-код. */
export function OnlineLinkPage({ status }: { status: OnlineMenuStatus }) {
  const t = useT();
  const editable = useQrEditable();
  const notify = useQrNotify();
  const { setSlug } = useOnlineMenuMutations();
  const link = onlineMenuLink(status.slug) ?? '';
  const [draft, setDraft] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  const slug = draft ?? status.slug ?? '';
  const dirty = slug !== (status.slug ?? '');
  const valid = SLUG_RE.test(slug);

  useEffect(() => {
    let alive = true;
    if (!link) return;
    QRCode.toDataURL(link, { width: 640, margin: 2, errorCorrectionLevel: 'M' }).then(
      (data) => { if (alive) setCode(data); },
      () => { if (alive) setCode(null); },
    );
    return () => { alive = false; };
  }, [link]);

  function copy() {
    navigator.clipboard?.writeText(link).then(
      () => notify.success(t('Ссылка скопирована')),
      () => notify.error(new Error(t('Не удалось скопировать'))),
    );
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!editable || !dirty || !valid || setSlug.isPending) return;
    setSlug.mutate(slug, {
      onSuccess: () => {
        setDraft(null);
        notify.success(t('Адрес страницы изменён'));
      },
      onError: notify.error,
    });
  }

  function download() {
    if (!code) return;
    const anchor = document.createElement('a');
    anchor.href = code;
    anchor.download = `online-menu-${status.slug ?? 'qr'}.png`;
    anchor.click();
  }

  return (
    <div className="settings-page settings-page--general">
      <SettingsSection
        title="Ссылка на меню"
        intro={t('По этой ссылке гости открывают меню в браузере — без приложений и регистрации. Поставьте её в профиль соцсети или отправьте в мессенджере.')}
      >
        <SettingsRow label="Ссылка">
          <div className="online-link">
            <a href={`${link}?preview=1`} target="_blank" rel="noopener noreferrer">{link.replace(/^https?:\/\//, '')}</a>
            <button type="button" className="btn-primary btn-md" onClick={copy}>{t('Скопировать')}</button>
          </div>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Адрес страницы">
        <SettingsRow
          label="Адрес"
          hint={dirty && !valid
            ? t('От 3 до 40 знаков: латинские буквы, цифры и дефис.')
            : t('Латинские буквы, цифры и дефис. После смены адреса старая ссылка перестанет открываться — обновите её в соцсетях.')}
          hintTone={dirty && !valid ? 'danger' : undefined}
        >
          <form className="online-slug" onSubmit={save}>
            <span className="online-slug-field">
              <span aria-hidden>{`${window.location.host}/m/`}</span>
              <input
                className="input"
                aria-label={t('Адрес страницы')}
                value={slug}
                maxLength={40}
                spellCheck={false}
                autoCapitalize="none"
                disabled={!editable}
                aria-invalid={dirty && !valid}
                onChange={(event) => setDraft(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
              />
            </span>
            {editable && (
              <button type="submit" className="btn-secondary btn-md" disabled={!dirty || !valid || setSlug.isPending}>
                {t(setSlug.isPending ? 'Сохраняем…' : 'Сохранить')}
              </button>
            )}
          </form>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="QR-код" intro={t('Тот же адрес кодом — для сторис, визиток, витрины и листовок.')}>
        <SettingsRow label="Код">
          <div className="online-code">
            {code ? <img src={code} alt={t('QR-код ссылки на меню')} /> : <span />}
            <button type="button" className="btn-secondary btn-md" disabled={!code} onClick={download}>{t('Скачать PNG')}</button>
          </div>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Куда поставить ссылку">
        <ul className="online-places">
          {PLACES.map((place) => (
            <li key={place.title}>
              <b>{place.title}</b>
              <span>{t(place.text)}</span>
            </li>
          ))}
        </ul>
      </SettingsSection>
    </div>
  );
}
