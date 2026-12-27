import { create } from 'zustand';
import { isWideTerminal } from '@/lib/terminal-layout';
import type { Receipt, ReceiptPrintRequest, ReceiptPrintStatus } from '@/types';

/**
 * Состояние активного запроса официанта на печать чека.
 * Живёт отдельно от UI, чтобы realtime-обработчик (useWaiterRealtime) и
 * нижний лист (ReceiptPrintSheet) работали с одними и теми же данными.
 */
interface ReceiptPrintState {
  request: ReceiptPrintRequest | null;
  /** Что печатается: показываем в листе ожидания. */
  receipt: Receipt | null;
  /** pending → ожидание, printed → успех, rejected → отказ. */
  status: ReceiptPrintStatus;
  sheetOpen: boolean;

  /** Создан новый запрос: на кассе открываем лист ожидания, на телефоне работе не мешаем — о ходе печати говорят уведомления. */
  begin: (request: ReceiptPrintRequest, receipt: Receipt) => void;
  /** Касса ответила — меняем состояние листа. */
  resolve: (status: ReceiptPrintStatus) => void;
  /** «Подробнее» в уведомлении: лист с ходом печати. */
  openSheet: () => void;
  /** «Продолжить работу» в ожидании — закрываем лист, запрос остаётся активным. */
  closeSheet: () => void;
  /** «Готово» / закрытие после решения — полностью сбрасываем. */
  dismiss: () => void;
}

export const useReceiptPrint = create<ReceiptPrintState>((set) => ({
  request: null,
  receipt: null,
  status: 'pending',
  sheetOpen: false,

  begin: (request, receipt) => set({ request, receipt, status: 'pending', sheetOpen: isWideTerminal() }),
  resolve: (status) => set({ status, sheetOpen: true }),
  openSheet: () => set((state) => ({ sheetOpen: !!state.request })),
  closeSheet: () => set({ sheetOpen: false }),
  dismiss: () => set({ request: null, receipt: null, status: 'pending', sheetOpen: false }),
}));
