import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { QrMenuContent } from '../qr/api';
import { PhoneStage } from '../qr/PhoneStage';
import type { OrdoPromotion } from './ordo-api';
import { guestSections, percentOff, promotionSize, promotionTerms, som, tileOf, type GuestDish } from './ordo-guest';

type Theme = 'light' | 'dark';

export interface OrdoGuestPage {
  name: string;
  logo: string | null;
  cover: string | null;
  address: string;
  phone: string;
  /** «Кешбэк 5%». */
  reward: string;
  /** Строки окна «О заведении». */
  contacts: { label: string; value: string }[];
  promotions: OrdoPromotion[];
  menu: QrMenuContent | undefined;
}

const ICONS = {
  back: 'M14.5 5.5 8 12l6.5 6.5',
  next: 'M9.5 5.5 16 12l-6.5 6.5',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  search: 'M10.8 17.6a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6zM15.8 15.8l4.4 4.4',
  map: 'M12 21s6.8-6.2 6.8-11.2A6.8 6.8 0 0 0 5.2 9.8C5.2 14.8 12 21 12 21zM12 12.4a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z',
  phone: 'M8.6 4.2H6A1.8 1.8 0 0 0 4.2 6c0 7.6 6.2 13.8 13.8 13.8a1.8 1.8 0 0 0 1.8-1.8v-2.6l-4-1.7-1.8 1.9a12 12 0 0 1-5.6-5.6l1.9-1.8z',
  bowl: 'M3.8 11.5h16.4a8.2 8.2 0 0 1-5 7.5v1.2H8.8V19a8.2 8.2 0 0 1-5-7.5zM9 8.2c0-1.4 1.4-1.6 1.4-3M13.4 8.2c0-1.4 1.4-1.6 1.4-3',
};
function Icon({ name, size = 22, weight = 1.8 }: { name: keyof typeof ICONS; size?: number; weight?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** Логотип заведения, а без него — буква на цветной плитке, как в приложении. */
export function OrdoLogo({ src, name, size, theme = 'light' }: { src: string | null; name: string; size: number; theme?: Theme }) {
  const { letter, ...colours } = tileOf(name, theme);
  return (
    <span className="ordo-logo" style={{ width: size, height: size, fontSize: size * 0.36, ...(src ? null : colours) }}>
      {src ? <img src={src} alt="" /> : letter}
    </span>
  );
}

/** Где под парящими кнопками встают вкладки разделов: столько же в `.ordo-tabs { top }`. */
const PINNED = 100;
const TABS = 50;

/**
 * Предпросмотр страницы заведения в ordo +: тот же экран, что в приложении (`loyalty/src/screens/RestaurantScreen.tsx` в ветке
 * ordo), свёрстанный для кабинета. Листается, ищет, открывает блюда и «О заведении».
 */
export function OrdoPhonePreview({ page, theme }: { page: OrdoGuestPage; theme: Theme }) {
  const scroller = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState<string | null>(null);
  const [at, setAt] = useState({ section: 0, pinned: false, named: false, below: false });
  const [dish, setDish] = useState<GuestDish | null>(null);
  const [about, setAbout] = useState(false);
  const sections = useMemo(() => guestSections(page.menu, search ?? ''), [page.menu, search]);
  const cover = search === null ? page.cover : null;

  /** Насколько элемент ниже верха экрана. Рамка уменьшена через zoom, поэтому мерка — сам экран. */
  function below(node: Element | null | undefined) {
    const root = scroller.current;
    if (!root || !node) return Infinity;
    const box = root.getBoundingClientRect();
    return ((node.getBoundingClientRect().top - box.top) * root.clientHeight) / box.height;
  }
  const headings = () => [...(scroller.current?.querySelectorAll('[data-section]') ?? [])];
  function follow() {
    const root = scroller.current;
    if (!root) return;
    const end = root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 4;
    const passed = headings().filter((node) => below(node) <= PINNED + TABS + 24).length - 1;
    const section = end ? sections.length - 1 : Math.max(passed, 0);
    setAt({
      section, pinned: below(tabs.current) <= PINNED + 0.5, named: below(root.querySelector('.ordo-name')) < PINNED - 40,
      below: below(root.querySelector('.ordo-who')) < PINNED - 40,
    });
    // Выбранная вкладка остаётся на виду, соседние видны с обеих сторон.
    const row = tabs.current, tab = row?.children[section] as HTMLElement | undefined;
    if (row && tab) row.scrollLeft = tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
  }
  function jump(section: number) {
    scroller.current?.scrollBy({ top: below(headings()[section]) - PINNED - TABS, behavior: 'smooth' });
  }
  function toggleSearch() {
    setSearch(search === null ? '' : null);
    scroller.current?.scrollTo({ top: 0 });
  }

  return (
    <PhoneStage>
      <div className="ordo-app" data-theme={theme}>
        <div className="ordo-page" ref={scroller} onScroll={follow}>
          {cover && <div className="ordo-app-cover"><img src={cover} alt="" /></div>}
          <div className="ordo-who" data-covered={!!cover}>
            <OrdoLogo src={page.logo} name={page.name} size={cover ? 72 : 64} theme={theme} />
            <span className="ordo-pill">Выбрать</span>
          </div>
          <b className="ordo-name">{page.name}</b>
          <div className="ordo-facts">
            <b>{page.reward}</b>
            <i />
            <button type="button" onClick={() => setAbout(true)}>
              <Icon name="map" size={25} />
              <span>
                <b>{page.address || 'О заведении'}</b>
                {page.address && <small>О заведении</small>}
              </span>
              <Icon name="next" size={13} />
            </button>
          </div>
          {search !== null && (
            <input className="ordo-search" autoFocus aria-label="Поиск по меню" placeholder="Поиск по меню" maxLength={60} value={search}
              onChange={(event) => setSearch(event.target.value)} />
          )}
          {page.promotions.length > 0 && !search?.trim() && (
            <>
              <b className="ordo-heading">Акции</b>
              <div className="ordo-promotions" data-single={page.promotions.length === 1}>
                {page.promotions.map((promotion) => (
                  <div key={promotion.id}>
                    <strong>{promotionSize(promotion)}</strong>
                    <b>{promotion.name}</b>
                    {promotionTerms(promotion).map((line) => <small key={line}>{line}</small>)}
                  </div>
                ))}
              </div>
            </>
          )}
          {sections.length > 1 && (
            <div className="ordo-tabs" ref={tabs} data-pinned={at.pinned}>
              {sections.map(({ id, name }, index) => (
                <button key={id} type="button" aria-current={index === at.section || undefined} onClick={() => jump(index)}>{name}</button>
              ))}
            </div>
          )}
          {sections.map(({ id, name, dishes }) => (
            <section key={id}>
              <b className="ordo-heading" data-section={id}>{name}</b>
              <div className="ordo-dishes">{dishes.map((one) => <DishCard key={one.id} dish={one} onOpen={setDish} />)}</div>
            </section>
          ))}
          {sections.some(({ dishes }) => dishes.some(({ photo }) => photo)) && <small className="ordo-foot">Фото блюд могут немного отличаться от того, что подадут.</small>}
          {page.menu && sections.length === 0 && (
            <p className="ordo-none">{search?.trim() ? 'Ничего не нашлось. Измените запрос.' : 'Ресторан ещё не показал своё меню.'}</p>
          )}
        </div>

        <div className="ordo-bar" data-bare={!!cover && !at.below}>
          <span className="ordo-glass"><Icon name="back" weight={2} /></span>
          <b>{at.named && page.name}</b>
          <button type="button" className="ordo-glass" aria-label={search === null ? 'Поиск по меню' : 'Закрыть поиск'} onClick={toggleSearch}>
            <Icon name={search === null ? 'search' : 'close'} />
          </button>
        </div>
        {page.phone && search === null && <span className="ordo-glass ordo-call"><Icon name="phone" size={21} />Позвонить</span>}

        {dish && (
          <Sheet label={dish.name} onClose={() => setDish(null)}>
            {dish.photo && <img className="ordo-sheet-photo" src={dish.photo} alt="" />}
            <b className="ordo-sheet-title">{dish.name}</b>
            <Price dish={dish} />
            {dish.description && <p>{dish.description}</p>}
            {dish.variants.length > 0 && (
              <dl className="ordo-group">
                {dish.variants.map((one) => (
                  <div key={one.name}><dt>{one.name}</dt><dd>{one.oldPrice !== null && <s>{som(one.oldPrice)}</s>}<b>{som(one.price)}</b></dd></div>
                ))}
              </dl>
            )}
          </Sheet>
        )}
        {about && (
          <Sheet label="О заведении" onClose={() => setAbout(false)}>
            <OrdoLogo src={page.logo} name={page.name} size={64} theme={theme} />
            <b className="ordo-sheet-title">{page.name}</b>
            {page.contacts.length > 0 && (
              <dl className="ordo-group ordo-group--stacked">
                {page.contacts.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              </dl>
            )}
          </Sheet>
        )}
      </div>
    </PhoneStage>
  );
}

function DishCard({ dish, onOpen }: { dish: GuestDish; onOpen: (dish: GuestDish) => void }) {
  const off = percentOff(dish);
  return (
    <button type="button" className="ordo-dish" onClick={() => onOpen(dish)}>
      <span className="ordo-dish-photo">
        {dish.photo ? <img src={dish.photo} alt="" loading="lazy" /> : <Icon name="bowl" size={38} weight={1.5} />}
        {off > 0 && <i>−{off}%</i>}
      </span>
      <Price dish={dish} />
      <span className="ordo-dish-name">{dish.name}</span>
      {dish.description && <small>{dish.description}</small>}
    </button>
  );
}

function Price({ dish: { price, oldPrice, per, variants } }: { dish: GuestDish }) {
  return (
    <span className="ordo-price">
      <b>{variants.some((one) => one.price !== price) ? `от ${som(price)}` : som(price)}</b>
      {oldPrice !== null && <s>{som(oldPrice)}</s>}
      {per && <small>{per}</small>}
    </span>
  );
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="ordo-scrim" onClick={onClose}>
      <div className="ordo-sheet" role="dialog" aria-label={label} onClick={(event) => event.stopPropagation()}>
        <button type="button" className="ordo-glass ordo-sheet-close" aria-label="Закрыть" onClick={onClose}><Icon name="close" weight={2} /></button>
        {children}
      </div>
    </div>
  );
}
