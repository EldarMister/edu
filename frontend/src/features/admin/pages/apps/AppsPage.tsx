import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { QrLanguageProvider } from '@/features/qr/i18n';
import { MenuScreen } from '@/features/qr/MenuScreen';
import { accentStyle } from '@/features/qr/theme';
import { useT } from '@/lib/i18n';
import { firstMenuLink, qrPreviewMenu, useQrAdminSettings, useQrCodeTables, useQrMenuContent } from '../qr/api';
import menuShot from './app-menu.webp';
import tablesShot from './app-tables.webp';
import '@/features/qr/qr.css';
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

/** В телефоне на карточке хватает нескольких блюд из каждой категории. */
const DISHES_PER_CATEGORY = 4;
/** Высота липкой шапки гостевого меню с отступом: первый раздел встаёт сразу под ней. */
const STICKY_OFFSET = 111;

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

function Arrow() {
  return (
    <span className="apps-arrow" aria-hidden>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </span>
  );
}

/** Код на табличке настоящий: ведёт в меню первого стола, если столы уже заведены. */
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
  return src ? <img className="apps-tent-code" src={src} alt="" /> : <span className="apps-tent-code" />;
}

/**
 * Экран телефона на карточке QR-меню — настоящий экран гостя с меню и оформлением этого заведения,
 * прокрученный до блюд. Только картинка: нажатия и фокус внутрь не проходят.
 */
function GuestScreen() {
  const settings = useQrAdminSettings();
  const content = useQrMenuContent();
  const host = useRef<HTMLDivElement | null>(null);

  const menu = useMemo(() => {
    if (!settings.data || !content.data) return null;
    const full = qrPreviewMenu(settings.data, content.data);
    const taken = new Map<string, number>();
    const dishes = full.dishes.filter((dish) => {
      if (dish.isSet || !dish.isAvailable) return false;
      const count = taken.get(dish.categoryId) ?? 0;
      taken.set(dish.categoryId, count + 1);
      return count < DISHES_PER_CATEGORY;
    });
    return dishes.length > 0 ? { ...full, dishes } : null;
  }, [settings.data, content.data]);
  const look = settings.data;

  useEffect(() => {
    const scroller = host.current?.querySelector<HTMLElement>('.qr-scroll');
    const intro = scroller?.querySelector('header');
    if (!scroller || !intro) return;
    const place = () => {
      const first = scroller.querySelector<HTMLElement>('section');
      if (first) scroller.scrollTop = Math.max(0, first.offsetTop - STICKY_OFFSET);
    };
    place();
    // Шапка меняет высоту, когда догружаются шрифт и слайды, — блюда остаются на месте.
    const observer = new ResizeObserver(place);
    observer.observe(intro);
    return () => observer.disconnect();
  }, [menu]);

  return (
    <div
      className="apps-screen"
      ref={(node) => {
        host.current = node;
        if (node) node.inert = true;
      }}
    >
      {menu && look ? (
        <QrLanguageProvider language={look.language}>
          <div className="qr-root h-full" data-qr-theme="light" style={accentStyle(look.accentColor)}>
            <MenuScreen menu={menu} theme="light" />
          </div>
        </QrLanguageProvider>
      ) : (
        // Меню ещё грузится или в нём пока нет блюд — показываем контур экрана.
        <div className="apps-stub">
          <i className="apps-stub-title" />
          <i className="apps-stub-tabs" />
          <div><i /><i /></div>
          <div><i /><i /></div>
        </div>
      )}
    </div>
  );
}

/** «Все приложения»: мобильное приложение и QR-меню — карточками, как каталог приложений в Poster. */
export function AppsPage({ onOpen }: { onOpen: (view: AppsView) => void }) {
  const t = useT();
  return (
    <div className="apps-grid">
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

      <section className="apps-card apps-card--qr">
        <h2 className="apps-qr-title" id="apps-qr-title">{t('QR-меню, заказы, отзывы')}</h2>
        <Arrow />
        <div className="apps-qr-art" aria-hidden>
          <div className="apps-tent">
            <b>QR-МЕНЮ</b>
            <TentCode />
            <img className="apps-tent-brand" src="/brand/edupos-wordmark-light.svg" alt="" />
          </div>
          <div className="apps-phone apps-phone--menu">
            <div className="apps-status">
              <span>9:41</span>
              <i className="apps-island" />
              <i className="apps-battery" />
            </div>
            <div className="apps-screen-clip">
              <GuestScreen />
            </div>
          </div>
        </div>
        <button type="button" className="apps-card-hit" aria-labelledby="apps-qr-title" onClick={() => onOpen('qr')} />
      </section>
    </div>
  );
}
