// Port of PWA features/qr/OnlineMenuApp.tsx: the menu of a cafe by the link /m/<address> from its social network profile.
import React from 'react';
import { useRoute, type RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '@/navigation/types';
import { trackMenuVisit, useOnlineMenu, type QrDish, type QrMenu } from '@/services/api/qr';
import { QrCartProvider, type QrCart } from './qr/DishCard';
import { InfoSheet } from './qr/InfoSheet';
import { MenuScreen } from './qr/MenuScreen';
import { QrLoading, QrNotFound, QrPage } from './qr/Page';
import { ProductSheet } from './qr/ProductSheet';
import { ReviewsSheet } from './qr/ReviewsSheet';
import { useQrTheme } from './qr/theme';

const noop = () => undefined;

/** Те же экраны, что у QR-меню стола, но только просмотр: без стола, корзины и заказа. */
export function OnlineMenuScreen() {
  const { params: { slug, preview } } = useRoute<RouteProp<RootStackParamList, 'OnlineMenu'>>();
  const { theme, toggle } = useQrTheme();
  const menuQ = useOnlineMenu(slug);
  const menu = menuQ.data;
  return <QrPage theme={theme} menu={menu}>
    {menuQ.isLoading ? <QrLoading />
      : !menu ? <QrNotFound title="Меню не найдено или отключено." hint="Проверьте ссылку или спросите её у заведения." onRetry={() => void menuQ.refetch()} />
        : <ViewOnlyMenu key={slug} slug={slug} menu={menu} countVisit={preview === undefined} onToggleTheme={toggle} />}
  </QrPage>;
}

function ViewOnlyMenu({ slug, menu, countVisit, onToggleTheme }: { slug: string; menu: QrMenu; countVisit: boolean; onToggleTheme: () => void }) {
  const [dish, setDish] = React.useState<QrDish | null>(null);
  const [infoOpen, setInfoOpen] = React.useState(false);
  const [reviewsOpen, setReviewsOpen] = React.useState(false);
  // Один просмотр на открытие; меню, открытое владельцем из кабинета (?preview), в статистику не идёт.
  React.useEffect(() => { if (countVisit) void trackMenuVisit({ slug }); }, [countVisit, slug]);
  const cart = React.useMemo<QrCart>(() => ({ quantities: new Map(), busy: new Set(), open: setDish, increase: noop, decrease: noop, viewOnly: true }), []);
  return <QrCartProvider value={cart}>
    <MenuScreen menu={menu} onToggleTheme={onToggleTheme} onOpenInfo={() => setInfoOpen(true)} onOpenReviews={() => setReviewsOpen(true)} />
    <ProductSheet token="" dish={dish} menu={menu} onClose={() => setDish(null)} viewOnly />
    <InfoSheet open={infoOpen} menu={menu} onClose={() => setInfoOpen(false)} />
    {/* Только просмотр: отзыв оставляют в меню стола после заказа. */}
    <ReviewsSheet open={reviewsOpen} source={{ slug }} summary={menu.reviews} onClose={() => setReviewsOpen(false)} />
  </QrCartProvider>;
}
