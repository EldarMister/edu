import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NumberTicker } from '@/components/NumberTicker';
import { dishFromPrice, menuDesign, menuInfo, type QrDish, type QrMenu, type QrSession } from './api';
import { BannerSlider } from './BannerSlider';
import { CartDishCard, orderableDishes } from './cart';
import { useQrT } from './i18n';
import {
  IconBasketFilled,
  IconBowl,
  IconChevron,
  IconClose,
  IconDining,
  IconDots,
  IconPhone,
  IconPin,
  IconReceipt,
  IconSearch,
  IconStar,
} from './icons';
import type { QrTheme } from './theme';
import { CafeLogo, IconButton, ThemeToggleIcon } from './ui';

/** Закреплённая шапка: строка с названием (52) + вкладки (45) + отступ (8). */
const STICKY_H = 105;
const NAV_H = 52;
const OFFERS = 'offers';

interface Section {
  id: string;
  name: string;
  dishes: QrDish[];
}

export function hasCafeInfo(menu: QrMenu): boolean {
  const info = menuInfo(menu);
  return Boolean(
    info.address || info.city || info.phone || info.email || info.wifiName || Object.values(info.socials ?? {}).some(Boolean),
  );
}

/** Главный экран гостя: шапка заведения, акции, вкладки категорий и сетка блюд. */
export function MenuScreen({
  menu,
  session,
  theme,
  hasSubmittedOrder = false,
  onToggleTheme,
  onOpenOrder,
  onOpenSubmittedOrder,
  onOpenInfo,
  onOpenReviews,
}: {
  menu: QrMenu;
  session?: QrSession;
  theme: QrTheme;
  hasSubmittedOrder?: boolean;
  onToggleTheme?: () => void;
  onOpenOrder?: () => void;
  onOpenSubmittedOrder?: () => void;
  onOpenInfo?: () => void;
  /** Открыть экран «Отзывы» — оценка в шапке меню. */
  onOpenReviews?: () => void;
}) {
  const { t, guests, money } = useQrT();
  const design = menuDesign(menu);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [compact, setCompact] = useState(false);
  const [active, setActive] = useState<string | null>(null);

  const scroller = useRef<HTMLDivElement>(null);
  const intro = useRef<HTMLElement>(null);
  const inlineTabs = useRef<HTMLDivElement>(null);
  const stickyTabs = useRef<HTMLDivElement>(null);
  const sectionNodes = useRef(new Map<string, HTMLElement>());
  /** Пока идёт прокрутка по нажатию на вкладку, активную категорию не пересчитываем. */
  const lockUntil = useRef(0);

  const dishes = useMemo(() => orderableDishes(menu.dishes), [menu.dishes]);
  const offerPercent = useMemo(() => Math.max(0, ...dishes.map((dish) => dishFromPrice(dish).percent)), [dishes]);

  const sections = useMemo<Section[]>(() => {
    const query = search.trim().toLowerCase();
    const found = dishes.filter(
      (dish) => !query || dish.name.toLowerCase().includes(query) || (dish.description ?? '').toLowerCase().includes(query),
    );
    const byCategory = new Map<string, QrDish[]>();
    for (const dish of found) {
      const list = byCategory.get(dish.categoryId);
      if (list) list.push(dish);
      else byCategory.set(dish.categoryId, [dish]);
    }
    const result: Section[] = [];
    // «Акции» — первой вкладкой: все блюда со скидкой, как в каталоге.
    const offers = found.filter((dish) => dishFromPrice(dish).percent > 0);
    if (offers.length > 0) result.push({ id: OFFERS, name: t('Акции'), dishes: offers });
    for (const category of menu.categories) {
      const list = byCategory.get(category.id);
      if (!list) continue;
      result.push({ id: category.id, name: category.name, dishes: list });
      byCategory.delete(category.id);
    }
    const rest = [...byCategory.values()].flat();
    if (rest.length > 0) result.push({ id: 'other', name: t('Меню'), dishes: rest });
    return result;
  }, [menu.categories, dishes, search, t]);

  const sync = useCallback(() => {
    const node = scroller.current;
    if (!node) return;
    const top = node.scrollTop;
    setCompact(top > 0 && top >= (intro.current?.offsetHeight ?? 0) - NAV_H);
    if (Date.now() < lockUntil.current) return;
    const line = top + STICKY_H + 12;
    let current = sections[0]?.id ?? null;
    for (const section of sections) {
      const element = sectionNodes.current.get(section.id);
      if (element && element.offsetTop <= line) current = section.id;
    }
    // В самом низу активна последняя категория, даже если она короткая.
    if (sections.length > 0 && top > 0 && top + node.clientHeight >= node.scrollHeight - 4) current = sections[sections.length - 1].id;
    setActive(current);
  }, [sections]);

  useEffect(() => sync(), [sync]);

  // Активная вкладка всегда видна в обеих полосах категорий.
  useEffect(() => {
    for (const strip of [inlineTabs.current, stickyTabs.current]) {
      const tab = strip && active ? strip.querySelector<HTMLElement>(`[data-tab="${CSS.escape(active)}"]`) : null;
      if (strip && tab) strip.scrollTo({ left: Math.max(0, tab.offsetLeft - 40), behavior: 'smooth' });
    }
  }, [active, compact]);

  const jump = (id: string) => {
    const node = scroller.current;
    const element = sectionNodes.current.get(id);
    if (!node || !element) return;
    lockUntil.current = Date.now() + 700;
    setActive(id);
    node.scrollTo({ top: Math.max(0, element.offsetTop - STICKY_H - 6), behavior: 'smooth' });
  };

  const toggleSearch = () => {
    setSearching((value) => !value);
    setSearch('');
    scroller.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Пока гость ищет, акция и слайдер убраны: найденное видно сразу под полем, над клавиатурой.
  const querying = search.trim().length > 0;
  const itemCount = session?.itemCount ?? 0;
  const guestCount = Math.max(1, session?.activeGuestCount ?? 1);
  const showInfo = !!onOpenInfo && hasCafeInfo(menu);
  const rating = onOpenReviews ? menu.reviews ?? null : null;
  // Онлайн-меню: стола нет — под названием адрес заведения, внизу кнопка звонка.
  const table = menu.table;
  const info = menuInfo(menu);
  const place = [info.address, info.city].filter(Boolean).join(', ');
  const callHref = !table && info.phone ? `tel:${info.phone.replace(/[^\d+]/g, '')}` : null;

  const actions = (
    <div className="flex shrink-0 gap-[3px]">
      <IconButton label={t('Поиск по меню')} onClick={toggleSearch}>
        <IconSearch size={26} />
      </IconButton>
      {onToggleTheme && (
        <IconButton label={t(theme === 'dark' ? 'Светлая тема' : 'Тёмная тема')} onClick={onToggleTheme}>
          <ThemeToggleIcon dark={theme === 'dark'} size={26} />
        </IconButton>
      )}
    </div>
  );

  const logo = (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center">
      <CafeLogo src={design.logoUrl} size={36} />
    </span>
  );

  const tabButtons = sections.map((section) => {
    const selected = active === section.id;
    return (
      <button
        key={section.id}
        type="button"
        role="tab"
        data-tab={section.id}
        aria-selected={selected}
        onClick={() => jump(section.id)}
        className={`h-[38px] shrink-0 whitespace-nowrap border-b-2 text-[16px] leading-[23px] ${
          selected ? 'border-qr-ink font-medium text-qr-ink' : 'border-transparent text-qr-muted'
        }`}
      >
        {section.name}
      </button>
    );
  });
  const tabStrip = 'qr-scroll relative flex gap-[22px] overflow-x-auto px-4 pb-[7px]';

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-qr-bg">
      <div ref={scroller} onScroll={sync} className="qr-scroll relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <header ref={intro} className="rounded-b-[26px] bg-qr-surface pb-[22px]">
          <div className="flex min-h-[52px] items-center justify-between px-2.5 pt-[5px]">
            {logo}
            {actions}
          </div>
          <h1 className="qr-display mx-4 mb-3.5 mt-1.5 break-words text-[34px] leading-[42px] tracking-[-0.6px]">{design.name}</h1>

          {(table || showInfo || rating) && <div className="mx-4 flex min-h-[38px] items-center gap-2.5">
            {rating && (
              <MetaCell
                icon={<IconStar size={26} />}
                text={rating.ratings > 0 ? `${rating.average.toFixed(1)} (${rating.ratings})` : t('Отзывы')}
                caption={t('Смотреть')}
                onClick={onOpenReviews}
              />
            )}
            {rating && (table || showInfo) && <span className="h-[25px] w-px shrink-0 bg-qr-rule" />}
            {table ? (
              <MetaCell
                icon={<IconDining size={28} />}
                text={`${t('Стол')} ${table.number}${guestCount > 1 ? ` · ${guests(guestCount)}` : ''}`}
                caption={table.hall ?? t('Ваш стол')}
              />
            ) : showInfo ? (
              <MetaCell
                icon={<IconPin size={28} />}
                text={place || info.phone || t('О заведении')}
                caption={t('О заведении')}
                onClick={onOpenInfo}
                grow
              />
            ) : null}
            {table && showInfo && (
              <>
                <span className="h-[25px] w-px shrink-0 bg-qr-rule" />
                <button
                  type="button"
                  aria-label={t('О заведении')}
                  title={t('О заведении')}
                  onClick={onOpenInfo}
                  className="qr-press flex h-9 w-[30px] shrink-0 items-center justify-center"
                >
                  <IconDots size={23} />
                </button>
              </>
            )}
          </div>}

          {searching && (
            <label className="mx-4 mt-4 flex min-h-[48px] items-center gap-[9px] rounded-2xl bg-qr-soft px-3">
              <IconSearch size={22} className="shrink-0 text-qr-muted" />
              <input
                autoFocus
                type="search"
                enterKeyHint="search"
                autoCorrect="off"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('Поиск по меню')}
                aria-label={t('Поиск по меню')}
                className="qr-bare min-w-0 flex-1 bg-transparent py-[11px] text-[16px] leading-[22px] text-qr-ink outline-none placeholder:text-qr-muted [&::-webkit-search-cancel-button]:hidden"
              />
              {search && (
                <button type="button" aria-label={t('Очистить поиск')} onClick={() => setSearch('')} className="qr-press -mr-1 flex h-9 w-9 items-center justify-center">
                  <span className="flex h-[19px] w-[19px] items-center justify-center rounded-full bg-qr-muted text-qr-soft">
                    <IconClose size={12} strokeWidth={3} />
                  </span>
                </button>
              )}
            </label>
          )}

          {offerPercent > 0 && !querying && (
            <button
              type="button"
              onClick={() => jump(OFFERS)}
              className="qr-press mx-4 mt-3.5 flex h-[58px] w-[calc(100%-32px)] items-center gap-3 rounded-[22px] bg-qr-offer-soft pl-3.5 pr-3 text-left text-qr-offer"
            >
              <IconBowl size={30} className="shrink-0" />
              <span className="qr-display min-w-0 flex-1 truncate text-[22px] leading-[28px] tracking-[-0.3px]">
                −{offerPercent}% {t('ряд блюд')}
              </span>
              <IconChevron size={20} strokeWidth={2.6} className="shrink-0" />
            </button>
          )}

          {design.slides.length > 0 && !querying && <BannerSlider slides={design.slides} className="mx-4 mt-3.5" />}
        </header>

        <div className={`mt-1 min-h-full rounded-t-[26px] bg-qr-surface pt-3 ${itemCount > 0 || hasSubmittedOrder ? 'pb-[168px]' : 'pb-[100px]'}`}>
          {sections.length > 1 && (
            <div ref={inlineTabs} className={tabStrip} role="tablist" aria-hidden={compact}>
              {tabButtons}
            </div>
          )}

          {sections.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-7 py-16 text-center">
              <p className="text-[19px] font-semibold leading-6">{t(search.trim() ? 'Блюда не найдены' : 'Меню скоро появится.')}</p>
              {search.trim() && <p className="text-[15px] leading-[22px] text-qr-muted">{t('Измените запрос.')}</p>}
            </div>
          ) : (
            <>
              {sections.map((section) => (
                <section
                  key={section.id}
                  ref={(node) => {
                    if (node) sectionNodes.current.set(section.id, node);
                    else sectionNodes.current.delete(section.id);
                  }}
                  className="pb-1 pt-3"
                >
                  <h2 className="qr-display mx-4 mb-2.5 text-[25px] leading-8">{section.name}</h2>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-[18px] px-4">
                    {section.dishes.map((dish) => (
                      <CartDishCard key={dish.id} dish={dish} />
                    ))}
                  </div>
                </section>
              ))}
              <p className="px-6 pt-8 text-center text-[11px] leading-4 text-qr-muted">
                {t('Фото блюд могут незначительно отличаться от реального вида.')}
              </p>
            </>
          )}
        </div>
      </div>

      {compact && (
        <div className="qr-sticky-enter absolute inset-x-0 top-0 z-20 bg-qr-surface pb-2 shadow-[var(--qr-bar-shadow)]">
          <div className="flex h-[52px] items-center px-2.5">
            {logo}
            <p className={`min-w-0 flex-1 truncate text-center text-[17px] font-bold leading-6 ${onToggleTheme ? 'pl-[47px]' : ''}`}>{design.name}</p>
            {actions}
          </div>
          {sections.length > 1 && (
            <div ref={stickyTabs} className={tabStrip} role="tablist">
              {tabButtons}
            </div>
          )}
        </div>
      )}

      {callHref && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-end px-2 pb-[max(12px,env(safe-area-inset-bottom))]">
          <a
            href={callHref}
            className="qr-press pointer-events-auto flex min-h-[54px] items-center gap-[9px] rounded-[30px] bg-qr-accent px-[22px] text-[16px] font-semibold leading-5 text-qr-accent-ink shadow-[var(--qr-float-shadow)]"
          >
            <IconPhone size={22} />
            {t('Позвонить')}
          </a>
        </div>
      )}

      {(itemCount > 0 || hasSubmittedOrder) && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end justify-between gap-3 px-2 pb-[max(12px,env(safe-area-inset-bottom))]">
          {hasSubmittedOrder ? (
            <button
              type="button"
              onClick={onOpenSubmittedOrder}
              className="qr-press pointer-events-auto flex min-h-[54px] items-center gap-2 rounded-[30px] bg-qr-surface px-[18px] text-[15px] font-medium leading-5 shadow-[var(--qr-float-shadow)]"
            >
              <IconReceipt size={22} />
              {t('Мои заказы')}
            </button>
          ) : (
            <span />
          )}
          {itemCount > 0 && (
            <button
              type="button"
              onClick={onOpenOrder}
              aria-label={`${t('Корзина')}: ${money(session?.totalAmount ?? 0)}`}
              className="qr-press pointer-events-auto flex min-h-[54px] items-center gap-[9px] rounded-[30px] bg-qr-accent px-[22px] text-qr-accent-ink shadow-[var(--qr-float-shadow)]"
            >
              <NumberTicker value={Number(session?.totalAmount ?? 0)} format={money} className="text-[17px] font-semibold" />
              <IconBasketFilled size={24} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Ячейка под названием: крупный значок, строка и серая подпись (как «4.6 · Смотреть»). */
function MetaCell({ icon, text, caption, onClick, grow = false }: { icon: ReactNode; text: string; caption: string; onClick?: () => void; grow?: boolean }) {
  const body = (
    <>
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium leading-[18px]">{text}</span>
        <span className="flex items-center text-[12px] leading-[17px] text-qr-muted">
          <span className="truncate">{caption}</span>
          {onClick && <IconChevron size={14} className="shrink-0" />}
        </span>
      </span>
    </>
  );
  const frame = 'flex min-w-0 items-center gap-[5px] text-left';
  return onClick ? (
    <button type="button" onClick={onClick} className={`qr-press ${grow ? 'shrink' : 'shrink-0'} ${frame}`}>
      {body}
    </button>
  ) : (
    <div className={`shrink ${frame}`}>{body}</div>
  );
}
