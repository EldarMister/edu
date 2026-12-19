import { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { api, apiError } from '@/lib/api';
import { getSocket, useSocketEvent } from '@/lib/socket';
import { useAuth } from '@/store/auth';
import type { ReceiptPrintRequest } from '@/types';
import { useOrderReceiptPrinter } from '@/features/waiter/useOrderReceiptPrinter';
import { printInHiddenFrame } from './hiddenFramePrint';

/** Requests missed while the station was offline are printed only if they are this fresh: older ones were surely handled otherwise. */
const CATCH_UP_WINDOW_MS = 15 * 60 * 1000;
/** Besides the live events the station asks for waiting requests this often, in case an event was lost. */
const POLL_INTERVAL_MS = 30_000;
const JOURNAL_SIZE = 30;
const INTERRUPTED = 'Печать прервалась: окно станции закрыли или компьютер выключился. Проверьте, вышел ли документ.';

export type StationJobStatus = 'printing' | 'printed' | 'failed';

export interface StationJob {
  request: ReceiptPrintRequest;
  status: StationJobStatus;
  /** Whether this station took the request: a failed one is then printed again without taking it anew. */
  accepted: boolean;
  error?: string;
  at: string;
}

/**
 * The print station: a waiter's request for a receipt or a bill is accepted and printed here by itself.
 * Requests go strictly one by one, in the order the waiters sent them. Two stations are safe: the backend gives
 * a request to whichever accepts it first, and the other one skips it.
 */
export function usePrintStation(enabled: boolean) {
  const print = useOrderReceiptPrinter();
  const accessToken = useAuth((s) => s.accessToken);
  const userId = useAuth((s) => s.user?.id);
  const [jobs, setJobs] = useState<StationJob[]>([]);
  const [pending, setPending] = useState(0);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  const printRef = useRef(print);
  printRef.current = print;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const seen = useRef(new Set<string>());
  const queue = useRef<Promise<void>>(Promise.resolve());

  const record = useCallback((job: Omit<StationJob, 'at'>) => {
    setJobs((list) => [{ ...job, at: new Date().toISOString() }, ...list.filter((item) => item.request.id !== job.request.id)]
      .slice(0, JOURNAL_SIZE));
  }, []);

  const handleRef = useRef(async (request: ReceiptPrintRequest, accept: boolean) => {
    if (accept) {
      if (!enabledRef.current) {
        // Paused while it waited in the queue: resuming picks it up.
        seen.current.delete(request.id);
        return;
      }
      try {
        await api.post<ReceiptPrintRequest>(`/receipt-prints/${request.id}/approve`);
      } catch (error) {
        // Another station or the cashier has already taken it: it is not this station's job.
        if (isAxiosError(error) && error.response?.status === 400) {
          setJobs((list) => list.filter((item) => item.request.id !== request.id));
          return;
        }
        // Without an answer the request is still waiting: the next check tries again.
        if (isAxiosError(error) && !error.response) {
          seen.current.delete(request.id);
          return;
        }
        record({ request, status: 'failed', accepted: false, error: apiError(error) });
        return;
      }
    }
    record({ request, status: 'printing', accepted: true });
    try {
      await printInHiddenFrame((target, onAfterPrint) => printRef.current(request.orderId, target, {
        preliminary: request.type === 'preliminary',
        requestId: request.id,
        onAfterPrint,
      }));
      await api.post<ReceiptPrintRequest>(`/receipt-prints/${request.id}/printed`);
      record({ request, status: 'printed', accepted: true });
    } catch (error) {
      // The request stays with this station: «Повторить» prints it again, the cashier can print it from «Печать чека».
      record({ request, status: 'failed', accepted: true, error: apiError(error) });
    }
  });

  const run = useCallback((request: ReceiptPrintRequest, accept: boolean) => {
    setPending((count) => count + 1);
    queue.current = queue.current
      .then(() => handleRef.current(request, accept))
      .catch(() => undefined)
      .finally(() => setPending((count) => count - 1));
  }, []);

  const enqueueRef = useRef((request: ReceiptPrintRequest) => {
    if ((request.source ?? 'request') !== 'request' || request.status !== 'pending') return;
    if (seen.current.has(request.id)) return;
    seen.current.add(request.id);
    run(request, true);
  });

  useSocketEvent<ReceiptPrintRequest>('receipt_print_request_created', (request) => {
    if (enabledRef.current) enqueueRef.current(request);
  });

  // A fresh token reaches the socket too: after a lost connection it comes back as the same employee.
  useEffect(() => {
    if (accessToken) getSocket();
  }, [accessToken]);

  // When the station starts printing, after every reconnect and every half a minute: pick up requests that came meanwhile.
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const catchUp = async () => {
      try {
        const rows = (await api.get<ReceiptPrintRequest[]>('/receipt-prints', { params: { only: 'requests' } })).data;
        if (cancelled) return;
        setCheckedAt(new Date().toISOString());
        if (!enabledRef.current) return;
        const since = Date.now() - CATCH_UP_WINDOW_MS;
        const fresh = rows
          .filter((row) => (row.source ?? 'request') === 'request' && new Date(row.createdAt).getTime() >= since)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        fresh.forEach((row) => enqueueRef.current(row));
        // Taken by this employee but never finished: the station was closed or the computer went off mid-print.
        // Printing it by itself could give a second copy, so it waits for «Повторить».
        fresh
          .filter((row) => row.status === 'approved' && !!row.decidedById && row.decidedById === userIdRef.current
            && !seen.current.has(row.id))
          .forEach((row) => {
            seen.current.add(row.id);
            record({ request: row, status: 'failed', accepted: true, error: INTERRUPTED });
          });
      } catch {
        // The next check or the next request will try again.
      } finally {
        // The request above has renewed an expired session if it had to; a dropped socket reconnects with it.
        if (!cancelled) getSocket();
      }
    };
    void catchUp();
    const socket = getSocket();
    socket.on('connect', catchUp);
    const timer = window.setInterval(catchUp, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      socket.off('connect', catchUp);
      window.clearInterval(timer);
    };
  }, [enabled, record]);

  /** Prints a failed job again; one the station never took is taken first. */
  const retry = useCallback((job: StationJob) => {
    if (job.status !== 'failed') return;
    run(job.request, !job.accepted);
  }, [run]);

  return { jobs, busy: pending > 0, checkedAt, retry };
}
