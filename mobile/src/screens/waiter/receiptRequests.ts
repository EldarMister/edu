import { useEffect, useRef, useState } from 'react';
import { REQUEST_TOAST_MS, requestToastMessage } from '@/features/requests/requestToast';
import { useT } from '@/lib/i18n';
import { beep } from '@/lib/sound';
import { usePublicSettings } from '@/services/api/settings';
import { useReceiptPrintRequests } from '@/services/api/waiter';
import { waiterVoice } from '@/services/waiterVoice';
import { waiterNotificationSoundEnabled } from '@/services/waiterVoiceSettings';
import { useNotifications } from '@/store/notifications';
import type { ReceiptPrintRequest } from '@/types';

const NONE: ReceiptPrintRequest[] = [];
/** Automatic printing usually takes a few seconds: a request older than this has not been printed by itself. */
export const AUTO_PRINT_PATIENCE_MS = 25_000;

export const isPrintRequest = ({ source }: ReceiptPrintRequest) => source !== 'order';

/** «Счёт · Стол 4»: what is asked for and where it is taken. */
export function requestSubject(row: ReceiptPrintRequest, t: (text: string) => string) {
  const place = row.orderSource === 'delivery' ? t('Доставка') : row.orderSource === 'pickup' ? t('Самовывоз') : `${t('Стол')} ${row.tableNumber}`;
  return `${t(row.type === 'preliminary' ? 'Счёт' : 'Чек')} · ${place}`;
}

/**
 * The requests that wait for the cashier (PWA useWaitingPrintRequests): all of them, or — while a till prints them by
 * itself — those it has not printed. Each new one is announced with a message, a sound and the voice. The list itself
 * is refreshed by useRealtimeSync.
 */
export function useWaitingPrintRequests(enabled: boolean): ReceiptPrintRequest[] {
  const list = useReceiptPrintRequests(enabled);
  const settings = usePublicSettings();
  const push = useNotifications((state) => state.push);
  const t = useT();
  const automatic = !!settings.data?.receiptPrintRegister;
  const known = enabled && settings.isSuccess ? list.data : undefined;
  const firstSeen = useRef(new Map<string, number>());
  const announced = useRef<Set<string> | null>(null);
  // Null until the list is known. The till is drawn anew when a tablet turns and has the list at once then: what waited
  // in it before must not be taken for new.
  const [waiting, setWaiting] = useState<ReceiptPrintRequest[] | null>(null);

  useEffect(() => {
    if (!known) { setWaiting(null); return; }
    const requests = known.filter(isPrintRequest);
    // Counted from when this device saw it: its clock may differ from the server's.
    firstSeen.current = new Map(requests.map(({ id }) => [id, firstSeen.current.get(id) ?? Date.now()]));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const choose = () => {
      const left = ({ id }: ReceiptPrintRequest) => automatic ? firstSeen.current.get(id)! + AUTO_PRINT_PATIENCE_MS - Date.now() : 0;
      const late = requests.map(left).filter((ms) => ms > 0);
      setWaiting(requests.filter((request) => left(request) <= 0));
      if (late.length) timer = setTimeout(choose, Math.min(...late) + 50);
    };
    choose();
    return () => clearTimeout(timer);
  }, [known, automatic]);

  useEffect(() => {
    if (!waiting) return;
    const before = announced.current;
    announced.current = new Set(waiting.map(({ id }) => id));
    // What was there when the till opened is seen on the strip, not heard.
    if (!before) return;
    const fresh = waiting.filter(({ id, status }) => status === 'pending' && !before.has(id));
    if (!fresh.length) return;
    if (waiterNotificationSoundEnabled()) void beep('notify');
    for (const request of fresh) {
      push({
        message: requestToastMessage(t(request.type === 'preliminary' ? 'Заявка на печать счёта' : 'Заявка на печать чека'),
          { orderNumber: request.orderNumber, source: request.orderSource, tableNumber: request.tableNumber, requestedByName: request.waiterName }, t),
        type: 'info', at: new Date().toISOString(), durationMs: REQUEST_TOAST_MS,
      });
      waiterVoice.enqueue(request.voice?.text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  return waiting ?? NONE;
}
