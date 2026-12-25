import { SheetHandle } from '@/components/SheetHandle';
import { useDialogEscape } from './useDialogEscape';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

let openModalCount = 0;

/** The cash desk: every dialog there is flat, with the desk's own buttons (`.receipt-modal` in pos.css). */
const onTill = () => document.documentElement.hasAttribute('data-pos') && window.location.pathname.startsWith('/waiter');

export function Modal({
  open,
  onClose,
  title,
  contentClassName,
  titleActions,
  toolbar,
  children,
  footer,
  panelClassName = 'max-w-md',
  suspended = false,
  dismissible = true,
  bottomSheet = false,
  fullScreen = false,
  manageFocus = false,
  centered = false,
  aboveBottomNav = false,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  contentClassName?: string;
  titleActions?: ReactNode;
  toolbar?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  panelClassName?: string;
  suspended?: boolean;
  dismissible?: boolean;
  bottomSheet?: boolean;
  fullScreen?: boolean;
  manageFocus?: boolean;
  /** A short question: a card in the middle of a phone too, so the bottom tabs stay in sight. */
  centered?: boolean;
  /** A phone sheet that stops above the bottom tabs (`.bottom-nav`), so they stay in sight, as the cart does. */
  aboveBottomNav?: boolean;
}) {
  const [navHeight, setNavHeight] = useState(0);
  useLayoutEffect(() => {
    if (!open || !aboveBottomNav) return;
    const nav = document.querySelector<HTMLElement>('.bottom-nav');
    setNavHeight(nav && nav.getClientRects().length ? nav.getBoundingClientRect().height : 0);
  }, [open, aboveBottomNav]);
  const panel = useRef<HTMLDivElement>(null);
  useDialogEscape(panel, open && !suspended && dismissible, onClose);
  useEffect(() => {
    if (!open || !manageFocus) return;
    const opener = document.activeElement;
    const frame = window.requestAnimationFrame(() => {
      const target = panel.current?.querySelector<HTMLElement>('[data-dialog-initial-focus]:not(:disabled)');
      (target ?? focusable(panel.current)[0] ?? panel.current)?.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, manageFocus]);
  useEffect(() => {
    if (!open) return;
    openModalCount += 1;
    document.documentElement.classList.add('modal-open');
    document.body.classList.add('modal-open');
    return () => {
      openModalCount -= 1;
      if (openModalCount > 0) return;
      document.documentElement.classList.remove('modal-open');
      document.body.classList.remove('modal-open');
    };
  }, [open]);
  if (!open) return null;

  return (
    <div className={`modal-backdrop z-[60] flex justify-center ${centered ? 'items-center p-4' : `items-end p-0 ${bottomSheet || fullScreen ? '' : 'sm:items-center sm:p-4'}`}`} style={{ ...(suspended ? { visibility: 'hidden' as const } : {}), ...(navHeight ? { bottom: navHeight } : {}) }} aria-hidden={suspended || undefined}>
      <div
        className="absolute inset-0"
        onClick={dismissible ? onClose : undefined}
        aria-hidden
      />
      <div
        ref={panel}
        data-modal-panel
        role="dialog"
        aria-modal={!suspended}
        aria-label={title}
        tabIndex={manageFocus ? -1 : undefined}
        onKeyDown={manageFocus && !suspended ? (event) => {
          if (event.key !== 'Tab' || event.defaultPrevented ||
            event.currentTarget !== Array.from(document.querySelectorAll('[data-modal-panel]')).at(-1)) return;
          const targets = focusable(event.currentTarget);
          const first = targets[0];
          const last = targets.at(-1);
          if (!first || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
            event.preventDefault();
            ((event.shiftKey ? last : first) ?? event.currentTarget).focus();
          }
        } : undefined}
        className={fullScreen
          ? 'relative z-10 flex h-dvh w-full flex-col overflow-hidden bg-white'
          : `card relative z-10 flex w-full flex-col ${centered ? 'rounded-2xl' : `rounded-b-none ${bottomSheet ? 'motion-safe:animate-panel-open' : 'max-sm:motion-safe:animate-panel-open sm:rounded-2xl'}`} ${onTill() ? 'receipt-modal ' : ''}${panelClassName}`}
        // dvh (динамическая высота вьюпорта) учитывает адресную строку браузера —
        // иначе на низких телефонах низ модалки с кнопками уезжает за экран.
        style={fullScreen ? undefined : { maxHeight: 'calc(92dvh - env(safe-area-inset-bottom, 0px))' }}
      >
        {!fullScreen && !centered && <SheetHandle panel={panel} onClose={onClose} enabled={!suspended && dismissible} className={bottomSheet ? '' : 'sm:hidden'} />}
        {title && (
          <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
            <h3 className="text-base font-semibold text-text-primary">{title}</h3>
            <div className="flex items-center gap-2">
              {titleActions}
              <button type="button" disabled={!dismissible} onClick={onClose} className="text-text-light hover:text-text-secondary" aria-label="Закрыть">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        )}
        {toolbar && <div className="shrink-0 border-b border-border px-4">{toolbar}</div>}
        <div className={contentClassName ?? (fullScreen ? 'min-h-0 flex-1 overflow-y-auto' : 'min-h-0 flex-1 overflow-y-auto px-4 py-3')}>{children}</div>
        {footer && (
          <div className={`shrink-0 border-t border-border px-4 pt-3 ${navHeight ? 'pb-3' : 'pb-[calc(0.75rem+env(safe-area-inset-bottom))]'}`}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

function focusable(panel: HTMLElement | null) {
  return panel ? Array.from(panel.querySelectorAll<HTMLElement>(
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex]',
  )).filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0) : [];
}
