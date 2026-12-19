import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

/** The address the app moved to, and the old ones that are being shut down. */
const NEW_ORIGIN = 'https://edu-pos.com';
const OLD_HOSTS = ['edu-pos.up.railway.app'];
/** The day the old address stops working (10 days after the move was announced). */
const OLD_HOST_DEADLINE = '30 декабря';
const DISMISS_KEY = 'edu-domain-move-banner-hidden';

const onOldHost = OLD_HOSTS.includes(window.location.hostname)
  // Local check of the notice: open the dev server with ?domain-notice.
  || (import.meta.env.DEV && new URLSearchParams(window.location.search).has('domain-notice'));
/** Guest pages (table QR menu, online menu): guests cannot change anything, so they see no notice. */
const GUEST_PAGE = /^\/(menu|m)(\/|$)/;

/**
 * Notice for staff still on the old address: the app moved to edu-pos.com.
 * It takes its own row at the top of the screen (the app below gets shorter), so it covers no controls.
 * Closing it hides it until the tab is opened again.
 */
export function DomainMoveBanner() {
  const location = useLocation();
  const [hidden, setHidden] = useState(() => sessionStorage.getItem(DISMISS_KEY) === '1');
  const ref = useRef<HTMLDivElement>(null);
  // The floor editor's phone preview is a frame of the app itself: no notice inside it.
  const framed = window.self !== window.top;
  const visible = onOldHost && !hidden && !framed && !GUEST_PAGE.test(location.pathname);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const node = ref.current;
    if (!visible || !node) {
      root.style.removeProperty('--domain-notice-h');
      return;
    }
    const update = () => root.style.setProperty('--domain-notice-h', `${node.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--domain-notice-h');
    };
  }, [visible]);

  if (!visible) return null;

  const target = `${NEW_ORIGIN}${location.pathname}${location.search}${location.hash}`;
  const close = () => {
    sessionStorage.setItem(DISMISS_KEY, '1');
    setHidden(true);
  };

  return (
    <div
      ref={ref}
      role="alert"
      className="fixed inset-x-0 top-0 z-[130] bg-[#005BFF] pt-[env(safe-area-inset-top,0px)] text-white shadow-soft"
    >
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 px-3 py-2 text-[13px] leading-snug sm:text-sm">
        <p className="min-w-0 text-center">
          <b className="font-semibold">EDU POS переехал на новый адрес edu-pos.com.</b>{' '}
          Старый адрес перестанет работать {OLD_HOST_DEADLINE}. Перейдите, войдите заново и сохраните новую ссылку.
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <a
            href={target}
            // Fixed colours: in the dark theme bg-white is the dark card colour.
            style={{ background: '#ffffff', color: '#005BFF' }}
            className="inline-flex h-8 items-center rounded-lg px-3 text-[13px] font-semibold hover:opacity-90"
          >
            Перейти на edu-pos.com
          </a>
          <button
            type="button"
            onClick={close}
            aria-label="Скрыть уведомление"
            title="Скрыть"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-lg leading-none text-white/85 hover:bg-white/15 hover:text-white"
          >
            ×
          </button>
        </div>
      </div>
    </div>
  );
}
