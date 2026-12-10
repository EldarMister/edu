import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { QrDish, QrMenu } from '@/features/qr/api';
import { QrCartProvider, type QrCart } from '@/features/qr/cart';
import { QrLanguageProvider } from '@/features/qr/i18n';
import { InfoSheet } from '@/features/qr/InfoSheet';
import { MenuScreen } from '@/features/qr/MenuScreen';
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

/**
 * Предпросмотр меню гостя: настоящие экраны QR-меню в размере телефона 393×852, уменьшенные под место в кабинете.
 * Листается, ищет, открывает блюда и «О заведении»; счётчики блюд живут только здесь — заказ не создаётся.
 */
export function QrPhonePreview({ menu, theme, onToggleTheme }: { menu: QrMenu; theme: QrTheme; onToggleTheme: () => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.8);
  const [dish, setDish] = useState<QrDish | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});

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

  const change = useCallback((dishId: string, delta: number) => {
    setCounts((current) => ({ ...current, [dishId]: Math.max(0, (current[dishId] ?? 0) + delta) }));
  }, []);

  const cart = useMemo<QrCart>(
    () => ({
      quantityOf: (dishId) => counts[dishId] ?? 0,
      isBusy: () => false,
      open: setDish,
      // Блюдо с вариантами, как у гостя, сначала открывается: вариант выбирают в шторке.
      increase: (item) => (item.variants.length > 0 ? setDish(item) : change(item.id, 1)),
      decrease: (item) => change(item.id, -1),
    }),
    [counts, change],
  );

  const design = menu.design;
  return (
    <div ref={stage} className="qr-preview-stage">
      {/* zoom, а не transform: уменьшенный телефон и в раскладке занимает свой размер — без лишней прокрутки. */}
      <div className="qr-preview-phone" style={{ width: PHONE_W, height: PHONE_H, zoom: scale }}>
        <QrLanguageProvider language={design?.language ?? 'ru'}>
          <QrCartProvider value={cart}>
            <div className="qr-root h-full" data-qr-theme={theme} style={accentStyle(design?.accentColor)}>
              <MenuScreen
                menu={menu}
                theme={theme}
                onToggleTheme={onToggleTheme}
                onOpenInfo={() => setInfoOpen(true)}
                onOpenReview={() => undefined}
              />
              <ProductSheet
                token=""
                dish={dish}
                menu={menu}
                onClose={() => setDish(null)}
                onAdd={(item, quantity) => change(item.id, quantity)}
              />
              <InfoSheet open={infoOpen} menu={menu} onClose={() => setInfoOpen(false)} />
            </div>
          </QrCartProvider>
        </QrLanguageProvider>
      </div>
    </div>
  );
}
