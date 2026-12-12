import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dishUnitPrice, type QrDish, type QrMenu, type QrSession } from '@/features/qr/api';
import { QrCartProvider, type QrCart } from '@/features/qr/cart';
import { QrLanguageProvider } from '@/features/qr/i18n';
import { InfoSheet } from '@/features/qr/InfoSheet';
import { MenuScreen } from '@/features/qr/MenuScreen';
import { OrderScreen } from '@/features/qr/OrderScreen';
import { ProductSheet } from '@/features/qr/ProductSheet';
import { accentStyle, type QrTheme } from '@/features/qr/theme';

/** Экран среднего телефона в CSS-пикселях и толщина рамки вокруг него. */
const SCREEN_W = 393;
const SCREEN_H = 852;
const BEZEL = 9;
const PHONE_W = SCREEN_W + BEZEL * 2;
const PHONE_H = SCREEN_H + BEZEL * 2;
/** Сколько высоты окна занято шапкой кабинета, заголовком предпросмотра и подписью под телефоном. */
const RESERVED_H = 190;
const MIN_SCALE = 0.45;
const GUEST = { id: 'preview-guest', guestLabel: 'Гость 1', isOnline: true };
const PREVIEW_TABLE = { id: 'preview', number: 1, hall: null };

/** Строка корзины предпросмотра: блюдо, его вариант и количество. */
interface Line {
  id: string;
  dishId: string;
  variantId: string | null;
  quantity: number;
}

/**
 * Предпросмотр меню гостя: настоящие экраны QR-меню в размере телефона 393×852, уменьшенные под место в кабинете.
 * Листается, ищет, открывает блюда, «О заведении» и корзину; корзина живёт только здесь — заказ не отправляется.
 * Меню без стола (онлайн-меню) показывается как у гостя по ссылке: только просмотр, без корзины.
 */
export function QrPhonePreview({ menu, theme, onToggleTheme }: { menu: QrMenu; theme: QrTheme; onToggleTheme: () => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.8);
  const [dish, setDish] = useState<QrDish | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [comment, setComment] = useState('');

  useLayoutEffect(() => {
    const node = stage.current;
    if (!node) return;
    const fit = () => {
      const byWidth = node.clientWidth / PHONE_W;
      const byHeight = (window.innerHeight - RESERVED_H) / PHONE_H;
      setScale(Math.max(MIN_SCALE, Math.min(1, byWidth, byHeight)));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    window.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, []);

  const add = useCallback((dish: QrDish, quantity: number, variantId: string | null) => {
    setLines((current) => {
      const found = current.find((line) => line.dishId === dish.id && line.variantId === variantId);
      if (found) return current.map((line) => (line === found ? { ...line, quantity: line.quantity + quantity } : line));
      return [...current, { id: `${dish.id}:${variantId ?? ''}`, dishId: dish.id, variantId, quantity }];
    });
  }, []);
  const setQuantity = useCallback((id: string, quantity: number) => {
    setLines((current) => current.flatMap((line) => (line.id !== id ? [line] : quantity > 0 ? [{ ...line, quantity }] : [])));
  }, []);

  const viewOnly = menu.table === null;
  const cart = useMemo<QrCart>(
    () => ({
      viewOnly,
      quantityOf: (dishId) => lines.filter((line) => line.dishId === dishId).reduce((sum, line) => sum + line.quantity, 0),
      isBusy: () => false,
      open: setDish,
      // Блюдо с вариантами, как у гостя, сначала открывается: вариант выбирают в шторке.
      increase: (item) => (item.variants.length > 0 ? setDish(item) : add(item, 1, null)),
      decrease: (item) => {
        const line = [...lines].reverse().find((entry) => entry.dishId === item.id);
        if (line) setQuantity(line.id, line.quantity - 1);
      },
    }),
    [lines, add, setQuantity, viewOnly],
  );

  // Общий заказ стола из локальной корзины — в том же виде, что присылает сервер.
  const session = useMemo<QrSession>(() => {
    const dishes = new Map(menu.dishes.map((item) => [item.id, item]));
    const items = lines.flatMap((line) => {
      const item = dishes.get(line.dishId);
      if (!item) return [];
      const variant = line.variantId ? item.variants.find((entry) => entry.id === line.variantId) ?? null : null;
      const price = dishUnitPrice(item, variant?.price ?? item.price).final;
      return [{
        id: line.id, guestId: GUEST.id, guestLabel: GUEST.guestLabel, dishId: item.id, variantId: line.variantId,
        name: item.name, variantName: variant?.name ?? null, quantity: line.quantity,
        price: String(price), lineTotal: String(price * line.quantity), comment: null,
      }];
    });
    return {
      sessionId: 'preview', status: 'draft', table: menu.table ?? PREVIEW_TABLE, guests: [GUEST], items,
      itemCount: items.reduce((sum, item) => sum + item.quantity, 0), activeGuestCount: 1,
      totalAmount: String(items.reduce((sum, item) => sum + Number(item.lineTotal), 0)), submittedOrderId: null,
    };
  }, [lines, menu.dishes, menu.table]);
  const cartShown = cartOpen && session.items.length > 0;

  const design = menu.design;
  return (
    <div ref={stage} className="qr-preview-stage">
      {/* zoom, а не transform: уменьшенный телефон и в раскладке занимает свой размер — без лишней прокрутки. */}
      <div className="qr-preview-phone" style={{ width: PHONE_W, height: PHONE_H, zoom: scale }}>
        <QrLanguageProvider language={design?.language ?? 'ru'}>
          <QrCartProvider value={cart}>
            <div className="qr-root h-full" data-qr-theme={theme} style={accentStyle(design?.accentColor)}>
              {cartShown ? (
                <OrderScreen
                  token=""
                  menu={menu}
                  session={session}
                  guestId={GUEST.id}
                  comment={comment}
                  onCommentChange={setComment}
                  onBack={() => setCartOpen(false)}
                  onSubmitted={() => setCartOpen(false)}
                  preview={{ setQuantity, remove: (id) => setQuantity(id, 0) }}
                />
              ) : (
              <MenuScreen
                menu={menu}
                session={viewOnly ? undefined : session}
                theme={theme}
                onOpenOrder={() => setCartOpen(true)}
                onToggleTheme={onToggleTheme}
                onOpenInfo={() => setInfoOpen(true)}
                onOpenReview={viewOnly ? undefined : () => undefined}
              />
              )}
              <ProductSheet
                token=""
                dish={dish}
                menu={menu}
                onClose={() => setDish(null)}
                onAdd={add}
                viewOnly={viewOnly}
              />
              <InfoSheet open={infoOpen} menu={menu} onClose={() => setInfoOpen(false)} />
            </div>
          </QrCartProvider>
        </QrLanguageProvider>
      </div>
    </div>
  );
}
