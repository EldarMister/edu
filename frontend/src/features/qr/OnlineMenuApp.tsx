import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Spinner } from '@/components/Spinner';
import { SplashHold } from '@/features/splash/SplashGate';
import { menuDesign, trackOnlineMenuVisit, useOnlineMenu, type QrDish } from './api';
import { QrCartProvider, type QrCart } from './cart';
import { QrLanguageProvider, useQrT } from './i18n';
import { InfoSheet } from './InfoSheet';
import { MenuScreen } from './MenuScreen';
import { ProductSheet } from './ProductSheet';
import { ReviewsSheet } from './ReviewsSheet';
import { accentStyle, useQrTheme } from './theme';
import { CafeLogo } from './ui';
import './qr.css';

const noop = () => undefined;

/**
 * Онлайн-меню заведения по ссылке /m/<адрес> — её ставят в профиль соцсети.
 * Те же экраны, что у QR-меню стола, но только просмотр: без стола, корзины и заказа.
 */
export function OnlineMenuApp() {
  const { slug = '' } = useParams();
  const { theme, toggle: toggleTheme } = useQrTheme();
  const menuQ = useOnlineMenu(slug);
  const [dish, setDish] = useState<QrDish | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const visitRef = useRef(false);

  const menu = menuQ.data;
  const design = menu ? menuDesign(menu) : null;

  // Один просмотр на открытие страницы — для статистики в кабинете.
  useEffect(() => {
    if (!menu || visitRef.current) return;
    visitRef.current = true;
    // Владелец открыл меню из кабинета («Моё меню») — в статистику это не идёт.
    if (new URLSearchParams(window.location.search).has('preview')) return;
    trackOnlineMenuVisit(slug);
  }, [menu, slug]);

  // Во вкладке браузера — название заведения, а не кассы.
  const cafeName = design?.name;
  useEffect(() => {
    if (!cafeName) return;
    const previous = document.title;
    document.title = cafeName;
    return () => {
      document.title = previous;
    };
  }, [cafeName]);

  const cart = useMemo<QrCart>(
    () => ({ quantityOf: () => 0, isBusy: () => false, open: setDish, increase: noop, decrease: noop, viewOnly: true }),
    [],
  );

  if (menuQ.isLoading) {
    return (
      <div className="qr-root flex h-full items-center justify-center text-qr-muted" data-qr-theme={theme}>
        <SplashHold />
        <Spinner className="h-7 w-7" />
      </div>
    );
  }

  if (menuQ.isError || !menu || !design) {
    return (
      <QrLanguageProvider language={null}>
        <div className="qr-root h-full" data-qr-theme={theme}>
          <NotFound />
        </div>
      </QrLanguageProvider>
    );
  }

  return (
    <QrLanguageProvider language={design.language}>
      <QrCartProvider value={cart}>
        <div className="qr-root h-full" data-qr-theme={theme} style={accentStyle(design.accentColor)}>
          <div className="relative mx-auto flex h-full max-w-md flex-col overflow-hidden">
            <MenuScreen menu={menu} theme={theme} onToggleTheme={toggleTheme} onOpenInfo={() => setInfoOpen(true)} onOpenReviews={() => setReviewsOpen(true)} />
          </div>
          <ProductSheet token="" dish={dish} menu={menu} onClose={() => setDish(null)} viewOnly />
          <InfoSheet open={infoOpen} menu={menu} onClose={() => setInfoOpen(false)} />
          {/* Только просмотр: отзыв оставляют в меню стола после заказа. */}
          <ReviewsSheet open={reviewsOpen} source={{ slug }} summary={menu.reviews} onClose={() => setReviewsOpen(false)} />
        </div>
      </QrCartProvider>
    </QrLanguageProvider>
  );
}

function NotFound() {
  const { t } = useQrT();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 bg-qr-surface px-8 text-center">
      <CafeLogo src={null} size={56} />
      <p className="text-[16px] font-semibold leading-6">{t('Меню не найдено или отключено.')}</p>
      <p className="text-[14px] leading-5 text-qr-muted">{t('Проверьте ссылку или спросите её у заведения.')}</p>
    </div>
  );
}
