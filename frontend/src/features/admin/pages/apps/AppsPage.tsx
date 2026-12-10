import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useT } from '@/lib/i18n';
import { firstMenuLink, useQrCodeTables } from '../qr/api';
import './apps.css';

export type AppsView = 'all' | 'qr';

/** Пункты раздела «Приложения» в боковом меню. */
export const APPS_NAV: { key: AppsView; label: string }[] = [
  { key: 'all', label: 'Все приложения' },
  { key: 'qr', label: 'QR-меню' },
];

const APP_STORE_URL = 'https://apps.apple.com/kg/app/edu-pos/id6843497085';

const APP_FEATURES = [
  'Официант принимает заказы у стола',
  'Кухня и бар видят заказы сразу',
  'Уведомления приходят на телефон',
];

const HALL_TABLES = ['busy', 'free', 'busy', 'free', 'bill', 'free', 'busy', 'free', 'free'];

function Check() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="10" fill="currentColor" />
      <path d="m7.5 12.3 3 3 6-6.4" fill="none" stroke="#e6dff7" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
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

/** Код на картинке настоящий: ведёт в меню первого стола, если столы уже заведены. */
function TentCode() {
  const tables = useQrCodeTables();
  const link = firstMenuLink(tables.data) ?? window.location.origin;
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(link, { width: 192, margin: 0, errorCorrectionLevel: 'M' }).then(
      (data) => { if (alive) setSrc(data); },
      () => { if (alive) setSrc(null); },
    );
    return () => { alive = false; };
  }, [link]);
  return src ? <img src={src} alt="" /> : <span className="apps-tent-blank" />;
}

/** «Все приложения»: мобильное приложение и QR-меню — карточками, как в каталоге приложений Poster. */
export function AppsPage({ onOpen }: { onOpen: (view: AppsView) => void }) {
  const t = useT();
  return (
    <div className="apps-grid">
      <section className="apps-card apps-card--hero">
        <div className="apps-hero-copy">
          <h2>{t('EDU POS в телефоне')}</h2>
          <ul>
            {APP_FEATURES.map((feature) => (
              <li key={feature}><Check />{t(feature)}</li>
            ))}
          </ul>
          <div className="apps-stores">
            <a className="apps-store" href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">
              <small>{t('Загрузите в')}</small>
              App Store
            </a>
            <span className="apps-store apps-store--soon" aria-disabled="true">
              <small>{t('Скоро')}</small>
              Google Play
            </span>
          </div>
        </div>
        <div className="apps-hero-art" aria-hidden>
          <div className="apps-phone apps-phone--splash">
            <img src="/brand/edupos-app-icon.svg" alt="" />
          </div>
          <div className="apps-phone apps-phone--hall">
            <b>{t('Зал')}</b>
            <div className="apps-hall">
              {HALL_TABLES.map((state, index) => <span key={index} data-state={state}>{index + 1}</span>)}
            </div>
            <i />
          </div>
        </div>
      </section>

      <button type="button" className="apps-card apps-card--qr" onClick={() => onOpen('qr')}>
        <span className="apps-qr-title">{t('QR-меню, заказы, отзывы')}</span>
        <Arrow />
        <span className="apps-qr-art" aria-hidden>
          <span className="apps-tent">
            <b>QR-МЕНЮ</b>
            <TentCode />
            <small>edupos</small>
          </span>
          <span className="apps-phone apps-phone--menu">
            <span className="apps-dish">
              <span><b>Лагман</b><em>320 сом</em><small>Тянутая лапша, говядина, овощи</small></span>
              <i data-tone="warm" />
            </span>
            <span className="apps-menu-banner">{t('Завтраки с 10:00 до 14:00')}</span>
            <span className="apps-dish">
              <span><b>Сырники</b><em>240 сом</em><small>Со сметаной и ягодным соусом</small></span>
              <i data-tone="berry" />
            </span>
          </span>
        </span>
      </button>
    </div>
  );
}
