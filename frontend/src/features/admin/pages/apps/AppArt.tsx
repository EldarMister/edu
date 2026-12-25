import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { QrCartProvider, type QrCart } from '@/features/qr/cart';
import { QrLanguageProvider } from '@/features/qr/i18n';
import { SOCIAL_ICONS } from '@/features/qr/icons';
import { MenuScreen } from '@/features/qr/MenuScreen';
import { accentStyle } from '@/features/qr/theme';
import {
  firstMenuLink, MenuChannelProvider, onlineMenuLink, qrPreviewMenu, useOnlineMenuStatus, useQrAdminSettings,
  useQrCodeTables, useQrMenuContent, type MenuChannel,
} from '../qr/api';
import atlasIcon from './app-atlas.png';
import tillShot from './app-till.webp';
import '@/features/qr/qr.css';

/** В телефоне на карточке хватает нескольких блюд из каждой категории. */
const DISHES_PER_CATEGORY = 4;
/** Высота липкой шапки гостевого меню с отступом: первый раздел встаёт сразу под ней. */
const STICKY_OFFSET = 111;
const noop = () => undefined;
const VIEW_ONLY_CART: QrCart = { quantityOf: () => 0, isBusy: () => false, open: noop, increase: noop, decrease: noop, viewOnly: true };

/** Знак ordo +: кольцо и плюс, как на значке приложения. */
export function OrdoMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 96 96" fill="none" stroke="currentColor" aria-hidden>
      <circle cx="37" cy="58" r="16.4" strokeWidth="11" />
      <path d="M68.500 20.200v17M60 28.700h17" strokeWidth="7.300" strokeLinecap="round" />
    </svg>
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
 * Экран телефона на карточке приложения — настоящий экран гостя с меню и оформлением этого заведения,
 * прокрученный до блюд. Только картинка: нажатия и фокус внутрь не проходят.
 * mode — как меню видит гость: со столом и «+» (qr) или только просмотр (online).
 */
function GuestScreenView({ mode }: { mode: MenuChannel }) {
  const settings = useQrAdminSettings();
  const content = useQrMenuContent();
  const host = useRef<HTMLDivElement | null>(null);

  const menu = useMemo(() => {
    if (!settings.data || !content.data) return null;
    const full = qrPreviewMenu(settings.data, content.data, undefined, mode);
    const taken = new Map<string, number>();
    const dishes = full.dishes.filter((dish) => {
      if (dish.isSet || !dish.isAvailable) return false;
      const count = taken.get(dish.categoryId) ?? 0;
      taken.set(dish.categoryId, count + 1);
      return count < DISHES_PER_CATEGORY;
    });
    return dishes.length > 0 ? { ...full, dishes } : null;
  }, [settings.data, content.data, mode]);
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

  const screen = menu && look ? (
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
  );

  return (
    <div
      className="apps-screen"
      ref={(node) => {
        host.current = node;
        if (node) node.inert = true;
      }}
    >
      {mode === 'online' ? <QrCartProvider value={VIEW_ONLY_CART}>{screen}</QrCartProvider> : screen}
    </div>
  );
}

/** Телефон с гостевым меню. source — из какого кабинета брать меню и оформление. */
function MenuPhone({ source, mode }: { source: MenuChannel; mode: MenuChannel }) {
  return (
    <div className="apps-phone apps-phone--menu">
      <div className="apps-status">
        <span>9:41</span>
        <i className="apps-island" />
        <i className="apps-battery" />
      </div>
      <div className="apps-screen-clip">
        <MenuChannelProvider value={source}>
          <GuestScreenView mode={mode} />
        </MenuChannelProvider>
      </div>
    </div>
  );
}

/** Рисунок приложения «QR-меню»: табличка с кодом стола и телефон с меню гостя. */
export function QrMenuArt() {
  return (
    <div className="apps-art" aria-hidden>
      <div className="apps-tent">
        <b>QR-МЕНЮ</b>
        <TentCode />
        <img className="apps-tent-brand" src="/brand/edupos-wordmark-light.svg" alt="" />
      </div>
      <MenuPhone source="qr" mode="qr" />
    </div>
  );
}

const ART_SOCIALS = ['instagram', 'tiktok', 'telegram'] as const;

/**
 * Рисунок приложения «Онлайн-меню»: карточка со ссылкой для соцсетей и телефон с меню.
 * Пока приложение не подключено, в телефоне меню из QR-меню — именно оно скопируется при подключении.
 */
export function OnlineMenuArt() {
  const status = useOnlineMenuStatus();
  const connected = !!status.data?.connected;
  const link = (onlineMenuLink(connected ? status.data?.slug : null) ?? `${window.location.origin}/m/vashe-kafe`).replace(/^https?:\/\//, '');
  return (
    <div className="apps-art" aria-hidden>
      <div className="apps-linkcard">
        <b>ОНЛАЙН-МЕНЮ</b>
        <span className="apps-linkcard-url">{link}</span>
        <span className="apps-linkcard-socials">
          {ART_SOCIALS.map((key) => {
            const Icon = SOCIAL_ICONS[key];
            return <i key={key}><Icon size={15} /></i>;
          })}
        </span>
      </div>
      <MenuPhone source={connected ? 'online' : 'qr'} mode="online" />
    </div>
  );
}

const BOARD_PREPARING = [['4 мин', 'Готовится', '12'], ['2 мин', 'Принят', '07'], ['сейчас', 'Новый', '15']] as const;
const BOARD_READY = [['сейчас', '09'], ['1 мин', '04']] as const;

/** Рисунок приложения «Табло заказов»: монитор в зале с колонками «Готовятся» и «Готовы». */
export function QueueBoardArt() {
  return (
    <div className="apps-art" aria-hidden>
      <div className="apps-tv">
        <div className="apps-tv-screen">
          <div className="apps-tv-head"><b>Готовятся</b><span>12:45</span><b>Готовы</b></div>
          <div className="apps-tv-cols">
            <div>
              {BOARD_PREPARING.map(([time, status, number]) => <p key={number}><i>{time}</i><span>{status}</span><b>{number}</b></p>)}
            </div>
            <div>
              {BOARD_READY.map(([time, number], index) => (
                <p key={number} className={index === 0 ? 'apps-tv-new' : undefined}><i>{time}</i><span>Готов</span><b>{number}</b></p>
              ))}
            </div>
          </div>
          <div className="apps-tv-foot">Очередь заказов</div>
        </div>
        <i className="apps-tv-stand" />
      </div>
    </div>
  );
}

const ATLAS_ITEMS = [['Борщ', '×2', '360 с'], ['Плов с говядиной', '×1', '400 с']] as const;
const ATLAS_STEPS = [['Принят', 'done'], ['Готовится', 'done'], ['В пути', 'now'], ['У вас', 'next']] as const;

/** Карта доставки в телефоне гостя: путь от кафе до дома, пройденная часть бледнее, курьер на дороге. */
function AtlasMap() {
  return (
    <svg className="apps-track-map" viewBox="0 0 361 380" aria-hidden>
      <rect width="361" height="380" fill="#e9edf2" />
      <rect x="268" y="74" width="80" height="112" rx="18" fill="#d3ecd6" />
      <rect x="14" y="214" width="84" height="94" rx="18" fill="#d3ecd6" />
      <g fill="none" stroke="#fff" strokeLinecap="round">
        <path d="M0 58H361M0 200H361M0 336H361M110 0V380M250 0V380" strokeWidth="18" />
        <path d="M180 0V200M0 130H110M0 262H361M310 200V380" strokeWidth="9" />
      </g>
      <path d="M60 58H250V112" fill="none" stroke="#087fff" strokeOpacity="0.35" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M250 112V262H310" fill="none" stroke="#087fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <g transform="translate(60 58)">
        <circle r="18" fill="#111318" stroke="#fff" strokeWidth="4" />
        <path d="M-8-2h16a8 8 0 0 1-16 0zM-3-6v-4M3-6v-4" fill="#fff" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <g transform="translate(310 262)">
        <circle r="16" fill="#fff" stroke="#087fff" strokeWidth="5" />
        <circle r="5" fill="#087fff" />
      </g>
      <g transform="translate(250 112)">
        <circle r="32" fill="#087fff" fillOpacity="0.16" />
        <circle r="19" fill="#087fff" stroke="#fff" strokeWidth="4" />
        <path d="M0 9 7-8 0-4-7-8z" fill="#fff" />
      </g>
      <g transform="translate(140 94)">
        <rect width="78" height="34" rx="17" fill="#111318" />
        <text x="39" y="23" fill="#fff" fontSize="16" fontWeight="700" textAnchor="middle">12 мин</text>
      </g>
    </svg>
  );
}

/**
 * Рисунок приложения «Atlas»: заказ доставки пришёл в EDU POS (чек со знаком Atlas),
 * а гость в приложении Atlas видит на карте, как курьер везёт его заказ.
 * Экран телефона нарисован в настоящую ширину телефона и уменьшен до рамки, как экран меню.
 */
export function AtlasArt() {
  return (
    <div className="apps-art" aria-hidden>
      <div className="apps-atlas-ticket">
        <span className="apps-atlas-ticket-head"><img src={atlasIcon} alt="" /><b>ДОСТАВКА</b></span>
        <span className="apps-atlas-ticket-no">№A33FB0</span>
        {ATLAS_ITEMS.map(([name, count, price]) => (
          <span key={name} className="apps-atlas-ticket-line"><i>{name} {count}</i><i>{price}</i></span>
        ))}
        <span className="apps-atlas-ticket-foot"><b>760 с</b><i>Принять</i></span>
      </div>
      <div className="apps-phone apps-phone--menu apps-phone--atlas">
        <div className="apps-status">
          <span>9:41</span>
          <i className="apps-island" />
          <i className="apps-battery" />
        </div>
        <div className="apps-screen-clip">
          <div className="apps-screen apps-track">
            <div className="apps-track-bar">
              <img src={atlasIcon} alt="" />
              <b>Заказ №A33FB0</b>
              <i>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </i>
            </div>
            <div className="apps-track-copy">
              <b>Курьер везёт заказ</b>
              <span>Будет у вас через 12 мин</span>
            </div>
            <ol className="apps-track-steps">
              {ATLAS_STEPS.map(([label, state]) => <li key={label} data-state={state}>{label}</li>)}
            </ol>
            <AtlasMap />
            <div className="apps-track-courier">
              <i className="apps-track-avatar">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                  <circle cx="12" cy="8" r="4.5" />
                  <path d="M3.5 21a8.5 8.5 0 0 1 17 0z" />
                </svg>
              </i>
              <span><b>Азамат</b>Курьер Atlas · скутер</span>
              <i className="apps-track-call">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M6.6 10.8a15.2 15.2 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" />
                </svg>
              </i>
            </div>
            <div className="apps-track-order">
              <b>Ваш заказ</b>
              {ATLAS_ITEMS.map(([name, count, price]) => <p key={name}><span>{name}</span><i>{count}</i><em>{price}</em></p>)}
              <p className="apps-track-total"><span>Итого</span><em>760 с</em></p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Код в телефоне только нарисован: карту гостя он не открывает. */
function CardCode() {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL('ordo +', { width: 264, margin: 0, errorCorrectionLevel: 'M', color: { dark: '#181818' } })
      .then((data) => { if (alive) setSrc(data); }, () => undefined);
    return () => { alive = false; };
  }, []);
  return src ? <img src={src} alt="" /> : <i />;
}

const ORDO_LINES = [['Вчера, 19:40', '+38 с'], ['12 декабря, 13:05', '+24 с'], ['8 декабря, 20:15', '−150 с']] as const;

/**
 * Рисунок приложения «ordo +»: главный экран гостя с картой этого заведения и чек, оплаченный частью бонусами.
 * Экран телефона нарисован в настоящую ширину телефона и уменьшен до рамки, как экран меню.
 */
export function OrdoArt() {
  const settings = useQrAdminSettings();
  const name = settings.data?.cafeName || 'Ваше кафе';
  return (
    <div className="apps-art" aria-hidden>
      <div className="apps-ordo-check">
        <b>Чек №128</b>
        <span><i>Сумма</i><i>910 с</i></span>
        <span><i>Бонусами</i><i>−150 с</i></span>
        <span className="apps-ordo-total"><b>К оплате</b><b>760 с</b></span>
        <em>+38 бонусов</em>
      </div>
      <div className="apps-phone apps-phone--menu apps-phone--ordo">
        <div className="apps-status">
          <span>9:41</span>
          <i className="apps-island" />
          <i className="apps-battery" />
        </div>
        <div className="apps-screen-clip">
          <div className="apps-screen apps-ordo">
            <div className="apps-ordo-top"><span><OrdoMark size={30} />Айгуль</span></div>
            <div className="apps-ordo-sum"><span>Бонусы в {name}</span><b>412 с</b></div>
            <div className="apps-ordo-card">
              <CardCode />
              <div><b>Моя карта</b><span>Покажите код на кассе</span><u>Показать QR</u></div>
            </div>
            <b className="apps-ordo-title">Этот месяц</b>
            <div className="apps-ordo-list">
              {ORDO_LINES.map(([when, amount]) => <p key={when}><span>{name}<small>{when}</small></span><b>{amount}</b></p>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Значки приложений — плитки, как в каталоге приложений. */
/** Чат EDU AI: запрос владельца и превью изменения с кнопкой «Подтвердить». */
export function AiArt() {
  return (
    <div className="apps-art" aria-hidden>
      <div className="apps-ai-chat">
        <p className="apps-ai-ask">Добавь в «Пиццу Пепперони» 50 г пепперони</p>
        <div className="apps-ai-card">
          <span>Изменение техкарты</span>
          <b>Пицца Пепперони</b>
          <p><i>Пепперони</i><i>50 г</i><em>добавлено</em></p>
          <p><i>Сыр моцарелла</i><i>120 г</i></p>
          <p className="apps-ai-cost"><i>Фудкост</i><i>31,4%</i></p>
          <u>Подтвердить</u>
        </div>
      </div>
    </div>
  );
}

/** Баннер каталога: ноутбук с отчётом в чате и телефон с превью накладной. */
export function AiHeroArt() {
  return (
    <div className="apps-hero-art apps-ai-hero" aria-hidden>
      <div className="apps-ai-laptop">
        <div className="apps-ai-screen">
          <div className="apps-ai-bar"><i /><i /><i /><b /></div>
          <div className="apps-ai-app">
            <div className="apps-ai-nav"><i /><i /><i /><i /><i /><i /><i /><i className="on" /><i /></div>
            <div className="apps-ai-main">
              <b>Что принесло больше всего выручки за прошлую неделю?</b>
              <div className="apps-ai-input">Спросите EDU AI…<u>Спросить</u></div>
              <div className="apps-ai-answer">
                <p><b>Пицца Пепперони принесла больше всего</b>9 880 сом — 52,8% выручки недели. На втором месте Пицца Маргарита: 4 500 сом.</p>
                <div className="apps-ai-chart">
                  <s style={{ height: '38%' }} /><s style={{ height: '52%' }} /><s style={{ height: '30%' }} /><s style={{ height: '92%' }} />
                  <s style={{ height: '46%' }} /><s style={{ height: '64%' }} /><s style={{ height: '58%' }} /><s style={{ height: '78%' }} />
                </div>
              </div>
              <div className="apps-ai-results">Продажи по блюдам<span>сом · прошлая неделя</span></div>
            </div>
          </div>
        </div>
        <div className="apps-ai-base" />
      </div>
      <div className="apps-ai-phone">
        <div>
          <b>Чем помочь?</b>
          <span>Изменения сохраняются после подтверждения</span>
          <p>Распознать накладную<span>Фото или PDF</span><u>Начать</u></p>
          <p>Добавить блюдо<span>Блюдо и техкарта</span><u>Начать</u></p>
          <p>Показать отчёт<span>Выручка, фудкост</span><u>Начать</u></p>
          <u>Спросите EDU AI…</u>
        </div>
      </div>
    </div>
  );
}

/** Касса для Windows: монитор с настоящей кассой без интернета и бегунок, который она напечатала. */
export function TillArt() {
  return (
    <div className="apps-till" aria-hidden>
      <div className="apps-till-monitor"><img src={tillShot} alt="" width={1280} height={719} /></div>
      <div className="apps-till-ticket">
        <span>Кухня</span>
        <b>Стол 3</b>
        <span>№А1 · 12:45</span>
        <hr />
        <p>2 × Борщ</p>
        <p>1 × Стейк</p>
        <p>1 × Паста Карбонара</p>
      </div>
    </div>
  );
}

export function AppIcon({ app, size = 96 }: { app: 'qr' | 'online' | 'queue' | 'atlas' | 'ordo' | 'ai' | 'till'; size?: number }) {
  // Тот же значок, что у программы на рабочем столе.
  if (app === 'till') return <img className="apps-icon-img" src="/brand/edupos-app-icon.svg" width={size} height={size} alt="" />;
  if (app === 'ordo') {
    return <span className="apps-icon-ordo" style={{ width: size, height: size }}><OrdoMark size={size} /></span>;
  }
  if (app === 'ai') {
    return (
      <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden>
        <defs>
          <linearGradient id="apps-ai-icon" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#2f6bff" />
            <stop offset="1" stopColor="#7a5af8" />
          </linearGradient>
        </defs>
        <rect width="96" height="96" rx="22" fill="url(#apps-ai-icon)" />
        <text x="45" y="61" textAnchor="middle" fill="#fff" fontFamily="Inter, system-ui, sans-serif" fontSize="38" fontWeight="700" letterSpacing="-1">AI</text>
        <path fill="#fff" d="M73 15c.8 5.6 5.2 10 10.8 10.8C78.2 26.6 73.8 31 73 36.600c-.8-5.6-5.2-10-10.8-10.800C67.8 25 72.2 20.6 73 15Z" />
        <path fill="#fff" opacity=".8" d="M21 64c.5 3.6 3.4 6.5 7 7-3.6.5-6.5 3.4-7 7-.5-3.6-3.4-6.5-7-7 3.6-.5 6.5-3.4 7-7Z" />
        <path fill="#fff" opacity=".7" d="M24 17c.4 2.6 2.4 4.6 5 5-2.6.4-4.6 2.4-5 5-.4-2.6-2.4-4.6-5-5 2.6-.4 4.6-2.4 5-5Z" />
      </svg>
    );
  }
  // У Atlas свой знак — словесный, на чёрной плитке.
  if (app === 'atlas') return <img className="apps-icon-img" src={atlasIcon} width={size} height={size} alt="" />;
  if (app === 'queue') {
    return (
      <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden>
        <rect width="96" height="96" rx="22" fill="#12a15a" />
        <g fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="20" y="24" width="56" height="38" rx="6" />
          <path d="M48 62v10M36 72h24M48 24v38" />
        </g>
        <g fill="#fff">
          <rect x="27" y="33" width="14" height="5" rx="2.5" />
          <rect x="27" y="44" width="14" height="5" rx="2.5" />
          <rect x="55" y="33" width="14" height="5" rx="2.5" />
        </g>
      </svg>
    );
  }
  return app === 'qr' ? (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden>
      <rect width="96" height="96" rx="22" fill="#111114" />
      <g fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M24 38V30a6 6 0 0 1 6-6h8M58 24h8a6 6 0 0 1 6 6v8M72 58v8a6 6 0 0 1-6 6h-8M38 72h-8a6 6 0 0 1-6-6v-8" />
      </g>
      <g fill="#fff">
        <rect x="35" y="35" width="11" height="11" rx="2.5" />
        <rect x="50" y="35" width="11" height="11" rx="2.5" />
        <rect x="35" y="50" width="11" height="11" rx="2.5" />
        <rect x="50" y="50" width="4.5" height="4.5" rx="1" />
        <rect x="56.5" y="56.5" width="4.5" height="4.5" rx="1" />
      </g>
    </svg>
  ) : (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden>
      <rect width="96" height="96" rx="22" fill="#ff7a2f" />
      <g fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="48" cy="48" r="24" />
        <path d="M24 48h48M48 24c7 6.5 10.5 14.5 10.5 24S55 65.5 48 72c-7-6.5-10.5-14.5-10.5-24S41 30.5 48 24Z" />
      </g>
    </svg>
  );
}
