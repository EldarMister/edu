import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { api, apiError } from '@/lib/api';
import { displayOrderNumber } from '@/lib/format';
import { getSocket, useSocketEvent } from '@/lib/socket';
import { useNotifications } from '@/store/notifications';
import { useTerminalLock } from '@/store/terminalLock';
import { usePublicSettings } from '@/features/settings/api';
import type { ReceiptPrintRequest } from '@/types';
import { useOrderReceiptPrinter } from './useOrderReceiptPrinter';

/** Requests missed while the device was offline are printed only if they are this fresh: older ones were surely handled otherwise. */
const CATCH_UP_WINDOW_MS = 15 * 60 * 1000;
/** If the browser never reports the end of printing, the request is closed anyway so the queue does not stall. */
const AFTER_PRINT_FALLBACK_MS = 20_000;

/** Whether this device is the till the owner chose in «Чек и ККМ» to print waiters' requests by itself. */
export function useIsAutoPrintRegister() {
  const chosen = usePublicSettings().data?.receiptPrintRegister?.id;
  const own = useTerminalLock((s) => s.register?.id);
  return !!chosen && chosen === own;
}

/**
 * Auto print on the computer of the cash desk: a waiter's request for a receipt or a bill is accepted
 * and printed here by itself. Printing goes through a hidden frame, so no window opens; Chrome started with
 * `--kiosk-printing` sends it to the default printer without the print dialog.
 * The device must be signed in as the chosen till. Two devices of one till are safe: the backend gives
 * a request to whichever accepts it first.
 */
export function useAutoReceiptPrinter(allowed: boolean) {
  const enabled = useIsAutoPrintRegister() && allowed;
  const print = useOrderReceiptPrinter();
  const queryClient = useQueryClient();
  const push = useNotifications((s) => s.push);

  const printRef = useRef(print);
  printRef.current = print;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const seen = useRef(new Set<string>());
  const queue = useRef<Promise<void>>(Promise.resolve());

  const handleRef = useRef(async (request: ReceiptPrintRequest) => {
    if (!enabledRef.current) {
      // Switched off while it waited in the queue: switching back on picks it up.
      seen.current.delete(request.id);
      return;
    }
    const label = request.type === 'preliminary' ? 'Счёт' : 'Чек';
    const number = displayOrderNumber(request.orderNumber);
    try {
      await api.post<ReceiptPrintRequest>(`/receipt-prints/${request.id}/approve`);
    } catch (error) {
      // Another cash desk or an administrator has already taken it.
      if (isAxiosError(error) && error.response?.status === 400) return;
      push({ message: `Автопечать: ${apiError(error)}`, type: 'error', at: new Date().toISOString() });
      return;
    }
    try {
      await printInHiddenFrame((target, onAfterPrint) => printRef.current(request.orderId, target, {
        preliminary: request.type === 'preliminary',
        requestId: request.id,
        onAfterPrint,
      }));
      await api.post<ReceiptPrintRequest>(`/receipt-prints/${request.id}/printed`);
      push({ message: `${label} ${number} распечатан автоматически`, type: 'success', at: new Date().toISOString() });
    } catch (error) {
      // The request stays accepted by this device: it can be printed again from «Печать чека».
      push({
        message: `${label} ${number} не распечатан автоматически: ${apiError(error)}`,
        type: 'error',
        at: new Date().toISOString(),
      });
    } finally {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'receipt-prints'] });
    }
  });

  const enqueueRef = useRef((request: ReceiptPrintRequest) => {
    if ((request.source ?? 'request') !== 'request' || request.status !== 'pending') return;
    if (seen.current.has(request.id)) return;
    seen.current.add(request.id);
    // One at a time: the printer gets the documents in the order the waiters asked for them.
    queue.current = queue.current.then(() => handleRef.current(request)).catch(() => undefined);
  });

  useSocketEvent<ReceiptPrintRequest>('receipt_print_request_created', (request) => {
    if (enabledRef.current) enqueueRef.current(request);
  });

  // When auto print is switched on and after every reconnect: pick up the fresh requests that came meanwhile.
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const catchUp = async () => {
      try {
        const rows = (await api.get<ReceiptPrintRequest[]>('/receipt-prints')).data;
        if (cancelled || !enabledRef.current) return;
        const since = Date.now() - CATCH_UP_WINDOW_MS;
        rows
          .filter((row) => new Date(row.createdAt).getTime() >= since)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .forEach((row) => enqueueRef.current(row));
      } catch {
        // The next reconnect or the next request will try again.
      }
    };
    void catchUp();
    const socket = getSocket();
    socket.on('connect', catchUp);
    return () => {
      cancelled = true;
      socket.off('connect', catchUp);
    };
  }, [enabled]);

  return enabled;
}

/** Prints into an invisible frame instead of a popup: a popup without a click is blocked by the browser. */
function printInHiddenFrame(
  run: (target: Window, onAfterPrint: () => void) => Promise<void>,
): Promise<void> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';
  document.body.appendChild(frame);
  const target = frame.contentWindow;
  if (!target) {
    frame.remove();
    return Promise.reject(new Error('Не удалось подготовить печать'));
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let fallback = 0;
    const cleanup = () => window.setTimeout(() => frame.remove(), 1000);
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(fallback);
      cleanup();
      resolve();
    };
    // The receipt is ready and printing has started once `run` resolves; fetching and the fiscal register come before.
    run(target, done).then(() => {
      if (!settled) fallback = window.setTimeout(done, AFTER_PRINT_FALLBACK_MS);
    }, (error: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(fallback);
      cleanup();
      reject(error);
    });
  });
}
