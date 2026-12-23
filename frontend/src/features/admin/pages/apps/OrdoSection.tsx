import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { SettingsForm, SettingsGate, SettingsRow, SettingsSection } from '@/features/settings/SettingsLayout';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { downscaleToDataUrl } from '@/lib/image';
import { useQrEditable, useQrNotify } from '../qr/useQrSettingsDraft';
import { WorkspaceHeaderActions, WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { AppInfoPage } from './AppInfoPage';
import type { AppKey } from './AppsPage';
import { useOrdoCabinet, useOrdoMutations, useOrdoStatus, type OrdoCabinet } from './ordo-api';
import { parsePoint } from './ordo-point';
import '../qr/qr-admin.css';
import './ordo.css';

const LINKS = [
  { view: 'clients', title: 'Клиенты', text: 'Кто приходит, сколько покупает и сколько бонусов накопил' },
  { view: 'clientGroups', title: 'Группы клиентов', text: 'Процент бонусов или скидки для каждой группы' },
  { view: 'programs', title: 'Программы лояльности', text: 'Оплата бонусами, приветственный бонус, переход между группами' },
  { view: 'exclusions', title: 'Исключения', text: 'Категории и блюда, которые не участвуют в программе' },
];

const draftOf = ({ cafe }: OrdoCabinet) => ({ displayName: cafe.displayName ?? '', address: cafe.address ?? '',
  point: cafe.lat != null && cafe.lng != null ? `${cafe.lat}, ${cafe.lng}` : '', 
  logoData: undefined as string | null | undefined, coverData: undefined as string | null | undefined });

/**
 * Приложение «ordo +»: как заведение выглядит у гостя и что сейчас с программой лояльности. Сами клиенты и условия — в «Маркетинге».
 * Пока приложение не подключено, вместо кабинета открывается его страница с кнопкой «Подключить».
 */
export function OrdoSection({ onApps, onOpenApp }: { onApps: () => void; onOpenApp: (app: AppKey, justConnected?: boolean) => void }) {
  const t = useT();
  const status = useOrdoStatus();
  const cabinet = useOrdoCabinet(!!status.data?.connected);
  if (status.data && !status.data.connected) return <AppInfoPage app="ordo" onBack={onApps} onOpen={onOpenApp} />;
  return (
    <div className="qr-admin">
      <WorkspaceHeaderTitle><div className="qr-head"><h1>ordo +</h1></div></WorkspaceHeaderTitle>
      <WorkspaceHeaderActions>
        <Link className="qr-my-menu" to="?section=apps&view=all&app=ordo">{t('О приложении')}</Link>
      </WorkspaceHeaderActions>
      <SettingsGate query={status.isError ? status : cabinet}>
        {() => cabinet.data && <Cabinet key={JSON.stringify(cabinet.data.cafe) + cabinet.data.logo + cabinet.data.cover} data={cabinet.data} />}
      </SettingsGate>
    </div>
  );
}

function Cabinet({ data }: { data: OrdoCabinet }) {
  const t = useT();
  const editable = useQrEditable();
  const marketing = usePermissions().canSection('marketing');
  const notify = useQrNotify();
  const { saveCafe } = useOrdoMutations();
  const picker = useRef<HTMLInputElement>(null);
  const coverPicker = useRef<HTMLInputElement>(null);
  const [initial] = useState(() => draftOf(data));
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || form.logoData !== undefined || form.coverData !== undefined;
  const point = form.point.trim() ? parsePoint(form.point) : null;
  const { shown } = data;

  function change(patch: Partial<typeof form>) {
    setError('');
    setForm((current) => ({ ...current, ...patch }));
  }
  async function save() {
    if (!editable || !dirty || saveCafe.isPending) return false;
    if (form.point.trim() && !point) {
      setError(t('Точка на карте: вставьте координаты «широта, долгота» или ссылку из 2ГИС или Google Карт'));
      return false;
    }
    try {
      await saveCafe.mutateAsync({ displayName: form.displayName.trim() || null, address: form.address.trim() || null, lat: point?.lat ?? null, lng: point?.lng ?? null,
        ...(form.logoData !== undefined && { logoData: form.logoData }), ...(form.coverData !== undefined && { coverData: form.coverData }) });
      notify.success(t('Карточка заведения сохранена'));
      return true;
    } catch (failure) {
      setError(apiError(failure));
      return false;
    }
  }
  useEditorDirty(editable && dirty, save);

  async function pickLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try { change({ logoData: await downscaleToDataUrl(file, 384, 0.9, '#fff') }); } catch (failure) { notify.error(failure); }
  }
  async function pickCover(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try { change({ coverData: await downscaleToDataUrl(file, 1280, 0.84, '#fff') }); } catch (failure) { notify.error(failure); }
  }
  function locate() {
    if (!('geolocation' in navigator)) return notify.error(new Error(t('Геолокация недоступна на этом устройстве')));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => change({ point: `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}` }),
      () => setError(t('Не удалось получить геолокацию. Разрешите доступ.')), { enableHighAccuracy: true, timeout: 10_000 });
  }

  const logo = form.logoData ?? (form.logoData === null && data.cafe.hasLogo ? null : data.logo);
  const cover = form.coverData === undefined ? data.cover : form.coverData;
  const name = form.displayName.trim() || (initial.displayName ? data.shown?.name : shown?.name) || t('Название заведения');
  const address = form.address.trim() || (initial.address ? '' : shown?.address) || '';
  const place = point ?? (form.point.trim() || initial.point ? null : shown?.lat != null && shown.lng != null ? { lat: shown.lat, lng: shown.lng } : null);
  const reward = `${data.group.program === 'bonus' ? t('бонусы') : t('скидка')} ${data.group.percent.toLocaleString('ru-RU')}%`;

  return (
    <div className="ordo-cabinet">
      <SettingsForm className="settings-page--general" editable={editable} dirty={dirty} saving={saveCafe.isPending} onSave={save} error={error}>
        <SettingsSection title="Карточка заведения" intro={t('Так заведение видит гость в приложении. Пустые поля берутся из общих настроек.')}>
          <SettingsRow label="Название">
            <input className="input" maxLength={80} value={form.displayName} placeholder={initial.displayName ? '' : shown?.name}
              onChange={(event) => change({ displayName: event.target.value })} />
          </SettingsRow>
          <SettingsRow label="Логотип" hint={t('Квадратная картинка PNG, JPG или WebP. Без своего логотипа берётся логотип из общих настроек.')}>
            <div className="flex flex-wrap items-center gap-3">
              <Logo src={logo} name={name} size={56} />
              <button type="button" className="btn-secondary btn-md" onClick={() => picker.current?.click()}>{t(logo ? 'Заменить' : 'Загрузить')}</button>
              {(form.logoData || (form.logoData === undefined && data.cafe.hasLogo)) && (
                <button type="button" className="btn-ghost btn-md text-danger" onClick={() => change({ logoData: data.cafe.hasLogo ? null : undefined })}>{t('Убрать')}</button>
              )}
              <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pickLogo} />
            </div>
          </SettingsRow>
          <SettingsRow label="Шапка" hint={t('Фотография вверху страницы заведения. Лучше горизонтальная, 16:9. Без неё страница начинается с названия.')}>
            {cover && <img className="ordo-cover" src={cover} alt="" />}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn-secondary btn-md" onClick={() => coverPicker.current?.click()}>{t(cover ? 'Заменить' : 'Загрузить')}</button>
              {cover && <button type="button" className="btn-ghost btn-md text-danger" onClick={() => change({ coverData: data.cover ? null : undefined })}>{t('Убрать')}</button>}
              <input ref={coverPicker} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pickCover} />
            </div>
          </SettingsRow>
          <SettingsRow label="Адрес">
            <input className="input" maxLength={200} value={form.address} placeholder={(!initial.address && shown?.address) || t('Город, улица, дом')}
              onChange={(event) => change({ address: event.target.value })} />
          </SettingsRow>
          <SettingsRow label="Точка на карте" hintTone={place ? undefined : 'warning'}
            hint={place ? <a href={`https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`} target="_blank" rel="noopener noreferrer">{t('Проверить точку на карте')}</a>
              : t('Точка не задана: заведение видно только в списке, на карте приложения его нет.')}>
            <div className="settings-inline">
              <input className="input min-w-0 max-w-[330px] flex-1" aria-label={t('Точка на карте')} value={form.point}
                placeholder={!initial.point && shown?.lat != null ? `${shown.lat}, ${shown.lng}` : t('Координаты или ссылка из 2ГИС')}
                onChange={(event) => change({ point: event.target.value })} />
              <button type="button" className="btn-secondary btn-md" onClick={locate}>{t('Я сейчас здесь')}</button>
            </div>
          </SettingsRow>
        </SettingsSection>
        {marketing && <SettingsSection title="Программа лояльности">
          <ul className="ordo-links">
            {LINKS.map((link) => <li key={link.view}><Link to={`?section=marketing&view=${link.view}`}>
              <span><b>{t(link.title)}</b>{t(link.text)}</span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 6 6 6-6 6" /></svg>
            </Link></li>)}
          </ul>
        </SettingsSection>}
      </SettingsForm>

      <aside className="ordo-side">
        <h2>{t('У гостя в приложении')}</h2>
        <div className="ordo-guest">
          <Logo src={logo} name={name} size={52} />
          <div><b>{name}</b><span>{address || t('Адрес не указан')}</span></div>
          <i>{reward}</i>
        </div>
        <h2>{t('За всё время')}</h2>
        <dl className="ordo-totals">
          <Total label={t('Клиентов')}>{data.totals.clients}</Total>
          <Total label={t('Из приложения')}>{data.totals.fromApp}</Total>
          <Total label={t('Начислено бонусов')}>{money(data.totals.earned)}</Total>
          <Total label={t('Оплачено бонусами')}>{money(data.totals.spent)}</Total>
          <Total label={t('На руках у клиентов')}>{money(data.totals.balance)}</Total>
        </dl>
      </aside>
    </div>
  );
}

function Total({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

/** Как в приложении: логотип или первая буква на спокойной плитке. */
function Logo({ src, name, size }: { src: string | null; name: string; size: number }) {
  return <span className="ordo-logo" style={{ width: size, height: size }}>{src ? <img src={src} alt="" /> : name.trim().charAt(0).toUpperCase()}</span>;
}
