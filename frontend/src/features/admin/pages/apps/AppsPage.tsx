import { useT } from '@/lib/i18n';
import { TILL_PROGRAM } from '@/features/print-station/program';
import { useProgramDownload } from '@/features/print-station/useProgramDownload';
import { AiHeroArt, AtlasArt, OnlineMenuArt, OrdoArt, QrMenuArt, QueueBoardArt, TillArt } from './AppArt';
import menuShot from './app-menu.webp';
import tablesShot from './app-tables.webp';
import './apps.css';

export type AppsView = 'all' | 'qr' | 'online' | 'queue' | 'atlas' | 'ordo';
/** Приложения со своей страницей «О приложении»; у всех, кроме кассы для Windows, есть и кабинет. */
export type AppKey = 'qr' | 'online' | 'queue' | 'atlas' | 'ordo' | 'ai' | 'till';

export function asAppKey(value: string | null): AppKey | null {
  return value === 'qr' || value === 'online' || value === 'queue' || value === 'atlas' || value === 'ordo' || value === 'ai' || value === 'till' ? value : null;
}

/** Пункты раздела «Приложения» в боковом меню. Приложения появляются в нём после подключения. */
export const APPS_NAV: { key: AppsView; label: string }[] = [
  { key: 'all', label: 'Все приложения' },
];
const QR_NAV_ITEM: { key: AppsView; label: string } = { key: 'qr', label: 'QR-меню' };
const ONLINE_NAV_ITEM: { key: AppsView; label: string } = { key: 'online', label: 'Онлайн-меню' };
const QUEUE_NAV_ITEM: { key: AppsView; label: string } = { key: 'queue', label: 'Табло заказов' };
export const ATLAS_NAV_ITEM: { key: AppsView; label: string } = { key: 'atlas', label: 'Atlas' };
const ORDO_NAV_ITEM: { key: AppsView; label: string } = { key: 'ordo', label: 'ordo +' };

export function appsNav(qrConnected: boolean | undefined, onlineConnected: boolean | undefined, queueConnected: boolean | undefined,
  atlasConnected?: boolean, ordoConnected?: boolean) {
  return [...APPS_NAV, ...(qrConnected ? [QR_NAV_ITEM] : []), ...(onlineConnected ? [ONLINE_NAV_ITEM] : []),
    ...(queueConnected ? [QUEUE_NAV_ITEM] : []), ...(atlasConnected ? [ATLAS_NAV_ITEM] : []), ...(ordoConnected ? [ORDO_NAV_ITEM] : [])];
}

const APP_STORE_URL = 'https://apps.apple.com/kg/app/edu-pos/id6843497085';

const AI_FEATURES = [
  'Переносит меню с фото по категориям',
  'Составляет техкарты и поставки по накладной',
  'Отвечает на вопросы о вашем заведении',
];

const APP_FEATURES = [
  'Официант принимает заказы у стола',
  'Кухня и бар видят заказы сразу',
  'Уведомления приходят на телефон',
];

const TILL_FEATURES = [
  'Продаёт, даже когда нет интернета',
  'Печатает чеки и бегунки без окна печати',
  'Открывается на весь экран вместе с Windows',
];

function Check() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="10" fill="currentColor" />
      <path d="m7.5 12.3 3 3 6-6.4" fill="none" stroke="#e6dff7" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AppleLogo() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function GooglePlayLogo() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285f4" d="M1.337.924a1.486 1.486 0 0 0-.112.568v21.017c0 .217.045.419.124.6l11.155-11.087L1.337.924z" />
      <path fill="#ea4335" d="m13.544 10.989 3.258-3.238L3.45.195a1.466 1.466 0 0 0-.946-.179l11.04 10.973z" />
      <path fill="#34a853" d="m13.544 13.056-11 10.933c.298.036.612-.016.906-.183l13.324-7.54-3.23-3.21z" />
      <path fill="#fbbc04" d="m22.018 13.298-3.919 2.218-3.515-3.493 3.543-3.521 3.891 2.202a1.49 1.49 0 0 1 0 2.594z" />
    </svg>
  );
}

function WindowsLogo() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M2 2h9.500v9.500H2zM12.500 2H22v9.500h-9.500zM2 12.500h9.500V22H2zM12.500 12.500H22V22h-9.500z" />
    </svg>
  );
}

export function DownloadIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
    </svg>
  );
}

/** Касса для Windows: скачивается прямо с карточки; не на Windows — только страница с адресом для компьютера кассы. */
function TillCard({ onInfo }: { onInfo: () => void }) {
  const t = useT();
  const { onWindows, loading, error, download } = useProgramDownload(TILL_PROGRAM);
  return (
    <section className="apps-card apps-card--hero apps-card--till">
      <div className="apps-hero-copy">
        <h2 id="apps-till-title">{t('Касса для Windows')}</h2>
        <ul>
          {TILL_FEATURES.map((feature) => (
            <li key={feature}><Check />{t(feature)}</li>
          ))}
        </ul>
        <div className="apps-stores">
          {onWindows && (
            <button type="button" className="apps-store" aria-describedby="apps-till-title" disabled={loading} onClick={() => void download()}>
              <WindowsLogo />
              <span><small>{t(loading ? 'Скачиваем…' : 'Скачать для')}</small>Windows</span>
            </button>
          )}
          <button type="button" className="apps-more" aria-describedby="apps-till-title" onClick={onInfo}>{t('Чем она лучше браузера')}</button>
        </div>
        {error && <p role="alert" className="apps-hero-error">{error}</p>}
      </div>
      <TillArt />
    </section>
  );
}

function Arrow() {
  return (
    <span className="apps-arrow" aria-hidden>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </span>
  );
}

/**
 * «Все приложения»: мобильное приложение, касса для Windows, QR-меню, онлайн-меню, табло заказов, доставка Atlas и бонусы ordo + — карточками, как каталог приложений в Poster.
 * Карточка открывает страницу «О приложении».
 */
export function AppsPage({ onInfo }: { onInfo: (app: AppKey) => void }) {
  const t = useT();
  return (
    <div className="apps-grid">
      <section className="apps-card apps-card--hero apps-card--ai-hero">
        <div className="apps-hero-copy">
          <h2 id="apps-ai-title">EDU AI</h2>
          <ul>
            {AI_FEATURES.map((feature) => (
              <li key={feature}><Check />{t(feature)}</li>
            ))}
          </ul>
          <div className="apps-stores">
            <button type="button" className="apps-more" aria-describedby="apps-ai-title" onClick={() => onInfo('ai')}>{t('Узнать больше')}</button>
          </div>
        </div>
        <AiHeroArt />
      </section>

      <section className="apps-card apps-card--link apps-card--qr">
        <h2 className="apps-card-title" id="apps-qr-title">{t('QR-меню, заказы, отзывы')}</h2>
        <Arrow />
        <QrMenuArt />
        <button type="button" className="apps-card-hit" aria-labelledby="apps-qr-title" onClick={() => onInfo('qr')} />
      </section>

      <section className="apps-card apps-card--hero">
        <div className="apps-hero-copy">
          <h2>
            <img className="apps-logo" src="/brand/edupos-wordmark-light.svg" alt="EDU POS" /> {t('в телефоне')}
          </h2>
          <ul>
            {APP_FEATURES.map((feature) => (
              <li key={feature}><Check />{t(feature)}</li>
            ))}
          </ul>
          <div className="apps-stores">
            <a className="apps-store" href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">
              <AppleLogo />
              <span><small>{t('Загрузите в')}</small>App Store</span>
            </a>
            <span className="apps-store apps-store--soon" aria-disabled="true">
              <GooglePlayLogo />
              <span><small>{t('Скоро в')}</small>Google Play</span>
            </span>
          </div>
        </div>
        <div className="apps-hero-art" aria-hidden>
          <div className="apps-phone apps-phone--back"><img src={menuShot} alt="" /></div>
          <div className="apps-phone apps-phone--front"><img src={tablesShot} alt="" /></div>
        </div>
      </section>

      <section className="apps-card apps-card--link apps-card--online">
        <h2 className="apps-card-title" id="apps-online-title">{t('Онлайн-меню для соцсетей')}</h2>
        <Arrow />
        <OnlineMenuArt />
        <button type="button" className="apps-card-hit" aria-labelledby="apps-online-title" onClick={() => onInfo('online')} />
      </section>

      <TillCard onInfo={() => onInfo('till')} />

      <section className="apps-card apps-card--link apps-card--queue">
        <h2 className="apps-card-title" id="apps-queue-title">{t('Табло заказов для зала')}</h2>
        <Arrow />
        <QueueBoardArt />
        <button type="button" className="apps-card-hit" aria-labelledby="apps-queue-title" onClick={() => onInfo('queue')} />
      </section>

      <section className="apps-card apps-card--link apps-card--atlas">
        <h2 className="apps-card-title" id="apps-atlas-title">{t('Доставка еды через Atlas')}</h2>
        <Arrow />
        <AtlasArt />
        <button type="button" className="apps-card-hit" aria-labelledby="apps-atlas-title" onClick={() => onInfo('atlas')} />
      </section>

      <section className="apps-card apps-card--link apps-card--ordo">
        <h2 className="apps-card-title" id="apps-ordo-title">{t('Бонусы и скидки гостям')}</h2>
        <Arrow />
        <OrdoArt />
        <button type="button" className="apps-card-hit" aria-labelledby="apps-ordo-title" onClick={() => onInfo('ordo')} />
      </section>
    </div>
  );
}
