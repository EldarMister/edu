import { SheetHandle } from '@/components/SheetHandle';
import { useDialogEscape } from './useDialogEscape';
import { useT } from '@/lib/i18n';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

let openModalCount = 0;

/** The cash desk: every dialog there is flat, with the desk's own buttons (`.receipt-modal` in pos.css). */
const onTill = () => document.documentElement.hasAttribute('data-pos') && window.location.pathname.startsWith('/waiter');

/**
 * What the window is for, and so how it looks on a phone. On a wider screen all three are a card in the middle.
 * - `sheet`: a quick choice next to what is on the screen — sizes, a table, a discount, a reason;
 * - `dialog`: a short question that has to be answered — delete, close, leave without saving. At most two buttons;
 * - `screen`: a form or a list to work in — a bar with «Back» on top and the main button always at the bottom.
 */
export type ModalKind = 'sheet' | 'dialog' | 'screen';

export function Modal({
  open,
  kind,
  everywhere = false,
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
  manageFocus = false,
  aboveBottomNav = false,
}: {
  open: boolean;
  kind: ModalKind;
  /** The sheet or the screen keeps its look on a wide screen too, instead of becoming a card. */
  everywhere?: boolean;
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
  manageFocus?: boolean;
  /** A phone sheet that stops above the bottom tabs (`.bottom-nav`), so they stay in sight, as the cart does. */
  aboveBottomNav?: boolean;
}) {
  const t = useT();
  const [navHeight, setNavHeight] = useState(0);
  useLayoutEffect(() => {
    if (!open || !aboveBottomNav) return;
    const nav = document.querySelector<HTMLElement>('.bottom-nav');
    setNavHeight(nav && nav.getClientRects().length ? nav.getBoundingClientRect().height : 0);
  }, [open, aboveBottomNav]);
  const panel = useRef<HTMLDivElement>(null);
  useDialogEscape(panel, open && !suspended, () => { if (dismissible) onClose(); });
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

  const fullScreen = everywhere && kind === 'screen';
  const position = kind === 'dialog' ? 'items-center p-4' : `items-end p-0 ${everywhere ? '' : 'sm:items-center sm:p-4'}`;
  const shape = kind === 'dialog' ? 'rounded-2xl max-sm:max-w-[22rem] max-sm:motion-safe:animate-dialog-open'
    : kind === 'screen' ? 'max-sm:h-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:motion-safe:animate-screen-open'
      : `rounded-b-none ${everywhere ? 'motion-safe:animate-panel-open' : 'max-sm:motion-safe:animate-panel-open sm:rounded-2xl'}`;

  return (
    <div className={`modal-backdrop z-[60] flex justify-center ${position}`} style={{ ...(suspended ? { visibility: 'hidden' as const } : {}), ...(navHeight ? { bottom: navHeight } : {}) }} aria-hidden={suspended || undefined}>
      <div
        className="absolute inset-0 touch-none"
        onClick={dismissible ? onClose : undefined}
        aria-hidden
      />
      <div
        ref={panel}
        data-modal-panel
        data-kind={kind}
        role={kind === 'dialog' ? 'alertdialog' : 'dialog'}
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
          ? 'relative z-10 flex h-dvh w-full flex-col overflow-hidden bg-white max-sm:motion-safe:animate-screen-open'
          : `card modal-panel relative z-10 flex w-full flex-col ${shape} ${onTill() ? 'receipt-modal ' : ''}${panelClassName}`}
      >
        {kind === 'sheet' && <SheetHandle panel={panel} onClose={onClose} enabled={!suspended && dismissible} className={everywhere ? '' : 'sm:hidden'} />}
        {title && (
          <div className="modal-header flex shrink-0 items-center justify-between gap-2 border-b border-border px-5 py-3">
            {kind === 'screen' && (
              <button type="button" disabled={!dismissible} onClick={onClose} aria-label={t('Назад')}
                className="-my-2 -ml-3 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-text-secondary disabled:opacity-40 sm:hidden">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
            )}
            <h3 className="min-w-0 flex-1 text-base font-semibold text-text-primary">{title}</h3>
            <div className="flex shrink-0 items-center gap-2">
              {titleActions}
              <button type="button" disabled={!dismissible} onClick={onClose} aria-label={t('Закрыть')}
                className={`-my-3 -mr-3 grid h-11 w-11 place-items-center text-text-light hover:text-text-secondary ${
                  kind === 'screen' || (kind === 'dialog' && footer) ? 'max-sm:hidden' : ''}`}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        )}
        {toolbar && <div className="shrink-0 border-b border-border px-4">{toolbar}</div>}
        <div className={contentClassName ?? (fullScreen ? 'min-h-0 flex-1 overflow-y-auto' : 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3')}>{children}</div>
        {footer && (
          <div className={`modal-footer shrink-0 border-t border-border px-4 pt-3 ${navHeight || kind === 'dialog' ? 'pb-3' : 'pb-[calc(0.75rem+env(safe-area-inset-bottom))]'}`}>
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
