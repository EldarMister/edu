import { useEffect, useRef, useState } from 'react';
import { resolveApiImage } from '@/lib/image';

const AUTO_MS = 5000;

/** Слайдер баннеров сверху меню: листается свайпом, сам переключается раз в 5 секунд. */
export function BannerSlider({ slides, className = '' }: { slides: { id: string; imageUrl: string }[]; className?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const touchedAt = useRef(0);
  const identity = slides.map((slide) => slide.id).join(':');

  useEffect(() => {
    setPage(0);
    scroller.current?.scrollTo({ left: 0 });
  }, [identity]);

  useEffect(() => {
    if (slides.length < 2) return;
    const timer = window.setInterval(() => {
      const node = scroller.current;
      if (!node || document.hidden || Date.now() - touchedAt.current < AUTO_MS) return;
      const next = (Math.round(node.scrollLeft / node.clientWidth) + 1) % slides.length;
      node.scrollTo({ left: next * node.clientWidth, behavior: 'smooth' });
    }, AUTO_MS);
    return () => window.clearInterval(timer);
  }, [slides.length, identity]);

  if (slides.length === 0) return null;

  const go = (index: number) => {
    const node = scroller.current;
    touchedAt.current = Date.now();
    node?.scrollTo({ left: index * node.clientWidth, behavior: 'smooth' });
  };

  return (
    <div className={`relative overflow-hidden rounded-[23px] bg-qr-soft ${className}`}>
      <div
        ref={scroller}
        className="qr-scroll flex snap-x snap-mandatory overflow-x-auto"
        onPointerDown={() => { touchedAt.current = Date.now(); }}
        onScroll={(event) => {
          const node = event.currentTarget;
          setPage(Math.min(slides.length - 1, Math.max(0, Math.round(node.scrollLeft / Math.max(1, node.clientWidth)))));
        }}
      >
        {slides.map((slide, index) => (
          <img
            key={slide.id}
            src={resolveApiImage(slide.imageUrl) ?? undefined}
            alt=""
            loading={index === 0 ? 'eager' : 'lazy'}
            draggable={false}
            className="aspect-[16/9] w-full shrink-0 snap-center object-cover"
          />
        ))}
      </div>
      {slides.length > 1 && (
        <div className="absolute bottom-1.5 left-1/2 flex min-h-[26px] -translate-x-1/2 items-center gap-[7px] rounded-[15px] bg-white/75 px-[11px]">
          {slides.map((slide, index) => (
            <button
              key={slide.id}
              type="button"
              aria-label={`${index + 1} / ${slides.length}`}
              aria-current={page === index}
              onClick={() => go(index)}
              className={`h-[7px] rounded-full transition-all duration-200 ${page === index ? 'w-5 bg-qr-accent' : 'w-[7px] bg-[#c8cbcf]'}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
