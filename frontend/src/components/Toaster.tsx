import { useEffect, useState } from 'react';
import { useNotifications } from '@/store/notifications';
import type { AppNotification, NotificationType } from '@/types';
import { useT } from '@/lib/i18n';

const TOAST_EXIT_MS = 260;

type RenderedToast = AppNotification & { exiting?: boolean };
const paths: Record<NotificationType, string> = {
  info: 'M12 11v6 M12 7h.01',
  success: 'm7 12 3.5 3.5L17 9',
  error: 'M12 7v6 M12 17h.01',
  danger: 'M12 7v6 M12 17h.01',
};

function Toast({
  id,
  message,
  type = 'info',
  durationMs,
  exiting = false,
}: {
  id: string;
  message: string;
  type?: NotificationType;
  durationMs?: number;
  exiting?: boolean;
}) {
  const dismiss = useNotifications((s) => s.dismiss);
  const t = useT();
  useEffect(() => {
    if (exiting) return;
    const ms = durationMs ?? (type === 'error' || type === 'danger' ? 4000 : 2800);
    const t = setTimeout(() => dismiss(id), ms);
    return () => clearTimeout(t);
  }, [id, dismiss, exiting, type, durationMs]);

  return (
    <div
      className={`toast-shell ${exiting ? 'toast-shell-exit' : ''}`}
      aria-hidden={exiting}
    >
      <div className="toast-card pointer-events-auto flex w-fit max-w-full items-center gap-2.5 rounded-2xl py-1 pl-3 pr-1" data-tone={type}>
        <svg aria-hidden="true" className="h-7 w-7 shrink-0" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="11" fill="currentColor" />
          <path d={paths[type]} fill="none" className="toast-symbol" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <p className="min-w-0 break-words py-2 text-sm font-semibold leading-5" role={type === 'error' ? 'alert' : 'status'}>{message}</p>
        <button
          type="button"
          className="ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-xl hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
          aria-label={t('Закрыть уведомление')}
          disabled={exiting}
          onClick={() => dismiss(id)}
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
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
    <div className="pointer-events-none fixed right-3 top-[max(12px,env(safe-area-inset-top,0px))] z-[120] flex max-w-[calc(100vw-24px)] flex-col items-end sm:max-w-sm">
      {rendered.map((t) => (
        <Toast key={t.id} id={t.id} message={t.message} type={t.type} durationMs={t.durationMs} exiting={t.exiting} />
      ))}
    </div>
  );
}
