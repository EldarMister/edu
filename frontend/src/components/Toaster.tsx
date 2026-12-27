import { useEffect, useState } from 'react';
import { useNotifications } from '@/store/notifications';
import type { AppNotification, NotificationType } from '@/types';
import { useT } from '@/lib/i18n';

const TOAST_EXIT_MS = 340;

type RenderedToast = AppNotification & { exiting?: boolean };
const symbols: Record<NotificationType, { d: string; width: number }> = {
  info: { d: 'M12 11v6 M12 7h.01', width: 2.6 },
  success: { d: 'm7 12 3.5 3.5L17 9', width: 2.6 },
  error: { d: 'M12 7v6 M12 17h.01', width: 2.6 },
  // Deletions and cancellations: a trash can.
  danger: { d: 'M7.2 8.6h9.6 M10.2 8.6V7h3.6v1.6 M8.6 8.6l.6 8.4h5.6l.6-8.4 M11 11.2v3.6 M13 11.2v3.6', width: 1.7 },
};

function Toast({
  id,
  message,
  type = 'info',
  durationMs,
  action,
  exiting = false,
}: {
  id: string;
  message: string;
  type?: NotificationType;
  durationMs?: number;
  action?: AppNotification['action'];
  exiting?: boolean;
}) {
  const dismiss = useNotifications((s) => s.dismiss);
  const t = useT();
  useEffect(() => {
    if (exiting) return;
    const ms = durationMs ?? (action ? 6000 : type === 'error' || type === 'danger' ? 4000 : 2800);
    const t = setTimeout(() => dismiss(id), ms);
    return () => clearTimeout(t);
  }, [id, dismiss, exiting, type, durationMs, action]);

  return (
    <div
      className={`toast-shell ${exiting ? 'toast-shell-exit' : ''}`}
      aria-hidden={exiting}
    >
      <div className="toast-card pointer-events-auto flex w-fit max-w-full items-center gap-2 rounded-xl py-0.5 pl-2.5 pr-0.5 sm:gap-2.5 sm:rounded-2xl sm:py-1 sm:pl-3 sm:pr-1" data-tone={type}>
        <svg aria-hidden="true" className="h-5 w-5 shrink-0 sm:h-7 sm:w-7" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="11" fill="currentColor" />
          <path d={symbols[type].d} fill="none" className="toast-symbol" strokeWidth={symbols[type].width} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <p className="min-w-0 break-words py-1.5 text-[13px] font-semibold leading-[18px] sm:py-2 sm:text-sm sm:leading-5" role={type === 'error' ? 'alert' : 'status'}>{message}</p>
        {action && <button
          type="button"
          className="ml-1 h-11 shrink-0 rounded-lg px-3 text-[13px] font-semibold underline underline-offset-4 hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white sm:text-sm"
          disabled={exiting}
          onClick={() => {
            dismiss(id);
            action.run();
          }}
        >{t(action.label)}</button>}
        <button
          type="button"
          className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white sm:h-10 sm:w-10 sm:rounded-xl"
          aria-label={t('Закрыть уведомление')}
          disabled={exiting}
          onClick={() => dismiss(id)}
        >
          <svg aria-hidden="true" className="h-4 w-4 sm:h-[18px] sm:w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/** Стек тостов поверх интерфейса. */
export function Toaster() {
  const toasts = useNotifications((s) => s.toasts);
  const [rendered, setRendered] = useState<RenderedToast[]>([]);

  useEffect(() => {
    setRendered((prev) => {
      const nextById = new Map(toasts.map((t) => [t.id, t]));
      const prevIds = new Set(prev.map((t) => t.id));
      const next: RenderedToast[] = [];

      for (const item of prev) {
        const active = nextById.get(item.id);
        if (active) next.push({ ...active, exiting: false });
        else next.push({ ...item, exiting: true });
      }

      for (const item of toasts) {
        if (!prevIds.has(item.id)) next.push({ ...item, exiting: false });
      }

      return next;
    });
  }, [toasts]);

  useEffect(() => {
    if (!rendered.some((t) => t.exiting)) return;
    const timer = setTimeout(() => {
      setRendered((items) => items.filter((t) => !t.exiting));
    }, TOAST_EXIT_MS);
    return () => clearTimeout(timer);
  }, [rendered]);

  return (
    <div className="pointer-events-none fixed right-2 top-[max(8px,env(safe-area-inset-top,0px))] z-[120] flex max-w-[calc(100vw-16px)] flex-col items-end sm:right-3 sm:top-[max(12px,env(safe-area-inset-top,0px))] sm:max-w-sm">
      {rendered.map((t) => (
        <Toast key={t.id} id={t.id} message={t.message} type={t.type} durationMs={t.durationMs} action={t.action} exiting={t.exiting} />
      ))}
    </div>
  );
}
