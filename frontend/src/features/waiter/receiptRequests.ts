import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePublicSettings } from '@/features/settings/api';
import { REQUEST_TOAST_MS, requestToastMessage } from '@/features/requests/request-toast';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useSocketEvent } from '@/lib/socket';
import { beep } from '@/lib/sound';
import { waiterNotificationSoundEnabled } from '@/services/kitchenVoiceSettings';
import { waiterVoice } from '@/services/waiterVoice';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import type { ReceiptPrintRequest } from '@/types';

const printRequestsKey = ['terminal', 'receipt-prints'] as const;
/** Automatic printing usually takes a few seconds: a request older than this has not been printed by itself. */
export const AUTO_PRINT_PATIENCE_MS = 25_000;

/** What the till may print: the waiters' requests first, then the other bills and receipts. */
export function useReceiptPrintRequests(enabled = true) {
  return useQuery({
    queryKey: printRequestsKey,
    enabled,
    queryFn: async () => (await api.get<ReceiptPrintRequest[]>('/receipt-prints')).data,
    refetchInterval: 60_000,
  });
}

export function useReceiptPrintActions() {
  const cache = useQueryClient();
  const onSettled = () => cache.invalidateQueries({ queryKey: printRequestsKey });
  const send = (action: 'approve' | 'printed' | 'reject') => async (id: string) =>
    (await api.post<ReceiptPrintRequest>(`/receipt-prints/${id}/${action}`)).data;
  return {
    approve: useMutation({ mutationFn: send('approve'), onSettled }),
    printed: useMutation({ mutationFn: send('printed'), onSettled }),
    reject: useMutation({ mutationFn: send('reject'), onSettled }),
  };
}

/**
 * The requests that wait for the cashier: all of them, or — while a till prints them by itself — those it has not printed.
 * Each new one is announced with a message, a sound and the voice.
 */
export function useWaitingPrintRequests(enabled: boolean): ReceiptPrintRequest[] {
  const list = useReceiptPrintRequests(enabled);
  const settings = usePublicSettings();
  const cache = useQueryClient();
  const push = useNotifications((state) => state.push);
  const t = useT();
  const refresh = () => { if (enabled) void cache.invalidateQueries({ queryKey: printRequestsKey }); };
  useSocketEvent('receipt_print_request_created', refresh, [enabled, cache]);
  useSocketEvent('receipt_print_request_approved', refresh, [enabled, cache]);
  useSocketEvent('receipt_print_request_printed', refresh, [enabled, cache]);
  useSocketEvent('receipt_print_request_rejected', refresh, [enabled, cache]);

  const automatic = !!settings.data?.receiptPrintRegister;
  const known = enabled && settings.isSuccess ? list.data : undefined;
  const firstSeen = useRef(new Map<string, number>());
  const announced = useRef<Set<string> | null>(null);
  const [waiting, setWaiting] = useState<ReceiptPrintRequest[]>([]);

  useEffect(() => {
    if (!known) { setWaiting([]); return; }
    const requests = known.filter(({ source }) => source !== 'order');
    // Counted from when this device saw it: its clock may differ from the server's.
    firstSeen.current = new Map(requests.map(({ id }) => [id, firstSeen.current.get(id) ?? Date.now()]));
    let timer: number | undefined;
    const choose = () => {
      const left = ({ id }: ReceiptPrintRequest) => automatic ? firstSeen.current.get(id)! + AUTO_PRINT_PATIENCE_MS - Date.now() : 0;
      const late = requests.map(left).filter((ms) => ms > 0);
      setWaiting(requests.filter((request) => left(request) <= 0));
      if (late.length) timer = window.setTimeout(choose, Math.min(...late) + 50);
    };
    choose();
    return () => window.clearTimeout(timer);
  }, [known, automatic]);

  useEffect(() => {
    if (!known) return;
    const before = announced.current;
    announced.current = new Set(waiting.map(({ id }) => id));
    // What was there when the till opened is seen on the strip, not heard.
    if (!before) return;
    const fresh = waiting.filter(({ id, status }) => status === 'pending' && !before.has(id));
    if (!fresh.length) return;
    if (waiterNotificationSoundEnabled(useAuth.getState().user?.id)) beep('notify');
    for (const request of fresh) {
      push({
        message: requestToastMessage(t(request.type === 'preliminary' ? 'Заявка на печать счёта' : 'Заявка на печать чека'),
          { orderNumber: request.orderNumber, source: request.orderSource, tableNumber: request.tableNumber, requestedByName: request.waiterName }, t),
        type: 'info', at: new Date().toISOString(), durationMs: REQUEST_TOAST_MS,
      });
      waiterVoice.enqueue(request.voice?.text);
    }
  }, [waiting]);

  return waiting;
}
