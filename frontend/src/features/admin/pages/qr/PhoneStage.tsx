import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** Экран среднего телефона в CSS-пикселях и толщина рамки вокруг него. */
const SCREEN_W = 393;
const SCREEN_H = 852;
const BEZEL = 9;
const PHONE_W = SCREEN_W + BEZEL * 2;
const PHONE_H = SCREEN_H + BEZEL * 2;
/** Сколько высоты окна занято шапкой кабинета, заголовком предпросмотра и подписью под телефоном. */
const RESERVED_H = 190;
const MIN_SCALE = 0.45;

/** Телефон предпросмотра: экран 393×852 в настоящем размере, уменьшенный целиком под место в кабинете. */
export function PhoneStage({ children }: { children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.8);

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

  return (
    <div ref={stage} className="qr-preview-stage">
      {/* zoom, а не transform: уменьшенный телефон и в раскладке занимает свой размер — без лишней прокрутки. */}
      <div className="qr-preview-phone" style={{ width: PHONE_W, height: PHONE_H, zoom: scale }}>{children}</div>
    </div>
  );
}
