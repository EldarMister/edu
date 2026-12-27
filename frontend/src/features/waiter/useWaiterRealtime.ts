import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getSocket, useSocketEvent } from '@/lib/socket';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuth } from '@/store/auth';
import { useNotifications } from '@/store/notifications';
import { beep } from '@/lib/sound';
import { displayOrderNumber } from '@/lib/format';
import { applyOrderStatusToCache } from '@/lib/order-cache';
import { waiterVoice } from '@/services/waiterVoice';
import { waiterNotificationSoundEnabled } from '@/services/kitchenVoiceSettings';
import type { AppNotification, Order, ReceiptPrintRequest } from '@/types';
import { useReceiptPrint } from './receiptPrint';

type VoicedOrder = Order & {
  voice?: { text?: string | null; waiterText?: string | null; suppressWaiter?: boolean } | null;
};

const UNITS = ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const TEENS = [
  'десять',
  'одиннадцать',
  'двенадцать',
  'тринадцать',
  'четырнадцать',
  'пятнадцать',
  'шестнадцать',
  'семнадцать',
  'восемнадцать',
  'девятнадцать',
];
const TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];

function numberToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1000) return String(n);
  if (n === 0) return UNITS[0];
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(HUNDREDS[h]);
  if (rest >= 10 && rest < 20) {
    parts.push(TEENS[rest - 10]);
  } else {
    const t = Math.floor(rest / 10);
    const u = rest % 10;
    if (t) parts.push(TENS[t]);
    if (u) parts.push(UNITS[u]);
  }
  return parts.join(' ');
}

function tableNumberVoice(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  return /^\d+$/.test(raw) ? numberToWords(Number(raw)) : raw;
}

function waiterLocationText(order: Order): string {
  if (order.source === 'delivery' || order.source === 'pickup') return order.source === 'pickup' ? 'Самовывоз.' : 'Доставка.';
  const hall = order.table?.hall?.name?.trim();
  const tableNumber = order.table?.number;
  const tableNumberText =
    typeof tableNumber === 'number' || typeof tableNumber === 'string'
      ? tableNumberVoice(tableNumber)
      : '';
  const table = tableNumberText ? `Стол номер ${tableNumberText}.` : 'Стол не указан.';
  return [hall ? `Зал ${hall}` : null, table].filter(Boolean).join('. ');
}

function itemName(item: Order['items'][number]): string {
  return item.dishVariantNameSnapshot
    ? `${item.dishNameSnapshot} ${item.dishVariantNameSnapshot}`
    : item.dishNameSnapshot;
}

function uniqueNames(names: string[]): string[] {
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))];
}

function componentName(component: NonNullable<Order['items'][number]['setComponents']>[number]): string {
  return component.action === 'replaced' && component.finalNameSnapshot
    ? [component.finalNameSnapshot, component.finalVariantNameSnapshot].filter(Boolean).join(' ')
    : component.originalNameSnapshot;
}

function itemNamesByStatus(order: Order, statuses: Order['items'][number]['status'][]): string[] {
  const wanted = new Set(statuses);
  const names: string[] = [];
  for (const item of order.items ?? []) {
    if (item.prepStation !== 'none' && wanted.has(item.status)) names.push(itemName(item));
    for (const component of item.setComponents ?? []) {
      if (wanted.has(component.status)) names.push(componentName(component));
    }
  }
  return uniqueNames(names);
}

function rejectedDishNames(order: Order): string[] {
  const names: string[] = [];
  for (const item of order.items ?? []) {
    if (item.status === 'rejected') names.push(itemName(item));
    for (const component of item.setComponents ?? []) {
      if (component.status !== 'rejected') continue;
      names.push(
        component.action === 'replaced' && component.finalNameSnapshot
          ? [component.finalNameSnapshot, component.finalVariantNameSnapshot].filter(Boolean).join(' ')
          : component.originalNameSnapshot,
      );
    }
  }
  return uniqueNames(names);
}

/** Текст голосового уведомления официанту по статусу заказа (с номером стола). */
function waiterVoiceText(order: VoicedOrder): string | null {
  if (order.voice?.suppressWaiter) return null;
  if (order.voice?.waiterText) return order.voice.waiterText;

  const location = waiterLocationText(order);
  const readyNames = itemNamesByStatus(order, ['ready']);
  const readyText = readyNames.length ? `Готово: ${readyNames.join(', ')}. ` : '';
  const cancelledNames = itemNamesByStatus(order, ['cancelled']);
  const cancelledText = cancelledNames.length ? `: ${cancelledNames.join(', ')}` : '';
  const rejectedNames = rejectedDishNames(order);
  const rejectedText = rejectedNames.length ? `: ${rejectedNames.join(', ')}` : '';
  switch (order.status) {
    case 'accepted_by_kitchen':
    case 'cooking':
      return readyNames.length ? `${readyText}${location} Заберите.` : null;
    case 'ready':
      return readyNames.length ? `${readyText}${location} Заберите.` : null;
    case 'cancelled':
      return `Заказ отменён${cancelledText}. ${location}`;
    case 'rejected':
      return `Кухня отказала${rejectedText}. ${location}`;
    case 'partially_rejected':
      return `Кухня отказала блюдо${rejectedText}. ${location}`;
    default:
      // В остальных статусах отмена уже была озвучена отдельным realtime-событием.
      // Не повторяем старую фразу при замене, переносе или других обновлениях заказа.
      return null;
  }
}

function waiterVoiceKey(order: VoicedOrder, text: string | null): string | null {
  if (!text) return null;
  return `${order.status}:${text}`;
}

/** Подписки официанта на real-time события сервера. */
export function useWaiterRealtime() {
  const qc = useQueryClient();
  const push = useNotifications((s) => s.push);
  const userId = useAuth((s) => s.user?.id);
  // The till's cashier keeps every waiter's orders on his board.
  const seesAllOrders = usePermissions().canAction('viewAllOrders');
  // Защита от повторной озвучки одного и того же статуса заказа.
  const voicedRef = useRef<Map<string, string>>(new Map());
  const lastSyncAtRef = useRef(0);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['orders'] });
    qc.invalidateQueries({ queryKey: ['halls'] });
    qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
  };
  const syncVisibleData = () => {
    const now = Date.now();
    if (now - lastSyncAtRef.current < 1_500) return;
    lastSyncAtRef.current = now;
    void qc.refetchQueries({ queryKey: ['orders'], type: 'active' });
    void qc.refetchQueries({ queryKey: ['halls'], type: 'active' });
    void qc.refetchQueries({ queryKey: ['waiter', 'shift'], type: 'active' });
    void qc.refetchQueries({ queryKey: ['categories'], type: 'active' });
    void qc.refetchQueries({ queryKey: ['order-sources', 'pos'], type: 'active' });
    void qc.refetchQueries({ queryKey: ['dishes'], type: 'active' });
  };

  const speakWaiterOrder = (order: VoicedOrder) => {
    if (!order.waiter?.id || order.waiter.id !== userId) return;
    const text = waiterVoiceText(order);
    const voiceKey = waiterVoiceKey(order, text);
    if (!text || !voiceKey || voicedRef.current.get(order.id) === voiceKey) return;
    voicedRef.current.set(order.id, voiceKey);
    waiterVoice.enqueue(text);
  };

  useSocketEvent<AppNotification>('notification:new', (n) => {
    const orderNumber = n.orderNumber ? displayOrderNumber(n.orderNumber) : undefined;
    const message = n.orderNumber && orderNumber ? n.message.replace(n.orderNumber, orderNumber) : n.message;
    push({ message, type: n.type ?? 'info', orderId: n.orderId, orderNumber, at: n.at });
    if (waiterNotificationSoundEnabled(userId)) beep('notify');
  });

  useSocketEvent<VoicedOrder>('order:status_changed', (order) => {
    if (!seesAllOrders && order.source === 'qr' && order.waiter?.id && order.waiter.id !== userId) {
      qc.setQueryData<Order[]>(['orders', 'active'], (current) => current?.filter((item) => item.id !== order.id));
      invalidate();
      return;
    }
    applyOrderStatusToCache(qc, order);
    invalidate();

    // Голосовое уведомление — только по своим заказам и только на новый статус.
    speakWaiterOrder(order);
  });
  useSocketEvent<VoicedOrder>('waiter:order_ready', (order) => {
    invalidate();
    speakWaiterOrder(order);
  });
  useSocketEvent<VoicedOrder>('waiter:order_rejected', (order) => {
    invalidate();
    speakWaiterOrder(order);
  });
  useSocketEvent('waiter:shift_started', () =>
    qc.invalidateQueries({ queryKey: ['waiter', 'shift'] }),
  );
  useSocketEvent('waiter:shift_ended', () =>
    qc.invalidateQueries({ queryKey: ['waiter', 'shift'] }),
  );
  const invalidateTables = () => {
    qc.invalidateQueries({ queryKey: ['halls'] });
    qc.invalidateQueries({ queryKey: ['orders'] });
  };
  useSocketEvent('table:status_changed', invalidateTables);
  useSocketEvent('tables:updated', invalidateTables);
  // Админ изменил меню/категории/сеты — обновляем меню официанта без перезагрузки.
  useSocketEvent('menu:updated', () => {
    qc.invalidateQueries({ queryKey: ['order-sources', 'pos'] });
    qc.invalidateQueries({ queryKey: ['dish-modifiers'] });
    qc.invalidateQueries({ queryKey: ['categories'] });
    qc.invalidateQueries({ queryKey: ['dishes'] });
  });
  // Владелец изменил QR, способы оплаты или другие публичные настройки.
  useSocketEvent('settings:updated', () => {
    qc.invalidateQueries({ queryKey: ['order-sources', 'pos'] });
    void qc.invalidateQueries({ queryKey: ['prep-stations'] });
    qc.invalidateQueries({ queryKey: ['settings'] });
  });

  useEffect(() => {
    const sock = getSocket();

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      syncVisibleData();
    };
    const onFocus = () => syncVisibleData();
    const onPageShow = () => syncVisibleData();
    const onOnline = () => syncVisibleData();
    const onSocketConnect = () => syncVisibleData();

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', onOnline);
    sock.on('connect', onSocketConnect);

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('online', onOnline);
      sock.off('connect', onSocketConnect);
    };
  }, [qc]);

  // Печать чека/счёта: касса взяла заявку — это ещё не вышедшая бумага.
  useSocketEvent<ReceiptPrintRequest>('receipt_print_request_approved', (req) => {
    const st = useReceiptPrint.getState();
    if (st.request?.id !== req.id) return;
    if (st.sheetOpen) st.resolve('pending');
  });

  useSocketEvent<ReceiptPrintRequest>('receipt_print_request_printed', (req) => {
    const st = useReceiptPrint.getState();
    if (st.request?.id !== req.id) return;
    if (st.sheetOpen) {
      st.resolve('printed');
    } else {
      const label = req.type === 'preliminary' ? 'Счёт' : 'Чек';
      push({
        message: `${label} ${displayOrderNumber(req.orderNumber)} распечатан. Заберите ${label.toLowerCase()}.`,
        type: 'success',
        at: new Date().toISOString(),
      });
      st.dismiss();
      if (waiterNotificationSoundEnabled(userId)) beep('notify');
    }
  });

  useSocketEvent<ReceiptPrintRequest>('receipt_print_request_rejected', (req) => {
    const st = useReceiptPrint.getState();
    if (st.request?.id !== req.id) return;
    if (st.sheetOpen) {
      st.resolve('rejected');
    } else {
      push({
        message: req.type === 'preliminary' ? 'Касса отклонила печать счёта' : 'Касса отклонила печать чека',
        type: 'error',
        at: new Date().toISOString(),
      });
      st.dismiss();
    }
    if (waiterNotificationSoundEnabled(userId)) beep('notify');
  });
}
