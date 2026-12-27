import { useEffect, useRef } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { getSocket } from '@/services/socket';
import { SERVER_EVENTS } from '@/services/socket/events';
import { beep } from '@/lib/sound';
import { useNotifications } from '@/store/notifications';
import { useAuth } from '@/store/auth';
import { useSeesAllOrders } from '@/hooks/useTerminalRoles';
import { waiterVoice } from '@/services/waiterVoice';
import { waiterNotificationSoundEnabled } from '@/services/waiterVoiceSettings';
import { waiterVoiceKey, waiterVoiceText, type WaiterVoicedOrder } from '@/services/realtimeVoice';
import { isPttBackgroundRuntimeActive } from '@/features/ptt/backgroundFlag';
import { notificationDeduper, isRemotePushRegistered } from '@/services/push';
import { useReceiptPrint } from '@/store/receiptPrint';
import { useOrderUpdates } from '@/store/orderUpdates';
import { displayOrderNumber } from '@/utils/format';
import { applyOrderStatusToCache } from '@/utils/orderCache';
import { invalidateItemCancellation, itemCancellationKey, type ItemCancellationEvent } from '@/features/requests/itemCancellations';
import { workspacePermissions } from '@/lib/workspaces';
import { translate } from '@/lib/i18n';
import { useLocale } from '@/store/locale';
import { REQUEST_TOAST_MS, requestToastMessage } from '@/features/requests/requestToast';
import type { NotificationType } from '@/store/notifications';
import type { Order, ReceiptPrintRequest } from '@/types';

type RealtimeNotification = {
  notificationId?: string;
  message: string;
  type?: NotificationType;
  orderId?: string;
  orderNumber?: string;
  at: string;
};

function backgroundRuntimeHandlesAudio() {
  return Platform.OS === 'android' && AppState.currentState !== 'active' && isPttBackgroundRuntimeActive();
}

/**
 * Глобальная синхронизация React Query кэша по realtime-событиям (ТЗ §21).
 * Монтируется один раз внутри авторизованной области.
 * При reconnect — рефетч активных данных (invalidateQueries резолвит активные наблюдатели).
 */
export function useRealtimeSync() {
  const qc = useQueryClient();
  const push = useNotifications((s) => s.push);
  const userId = useAuth((s) => s.user?.id);
  // The till's cashier keeps every waiter's orders on his board (PWA useWaiterRealtime seesAllOrders).
  const seesAllOrders = useSeesAllOrders();
  const seesAllRef = useRef(seesAllOrders);
  seesAllRef.current = seesAllOrders;
  const voicedRef = useRef<Map<string, string>>(new Map());
  const lastSyncAtRef = useRef(0);

  useEffect(() => {
    const sock = getSocket();
    // Unseen order changes belong to the account that received them.
    useOrderUpdates.getState().reset();
    const orderChanged = useOrderUpdates.getState().changed;

    const invalidateOrders = () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['kitchen'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['waiter', 'shift'] });
      qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
      qc.invalidateQueries({ queryKey: ['terminal', 'receipt-prints'] });
      qc.invalidateQueries({ queryKey: ['admin', 'tables'] });
    };
    const invalidateTables = () => {
      qc.invalidateQueries({ queryKey: ['audit'] });
      qc.invalidateQueries({ queryKey: ['halls'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['admin', 'halls'] });
      qc.invalidateQueries({ queryKey: ['admin', 'tables'] });
    };
    const invalidateMenu = () => {
      qc.invalidateQueries({ queryKey: ['dishes'] });
      qc.invalidateQueries({ queryKey: ['categories'] });
      qc.invalidateQueries({ queryKey: ['order-sources', 'pos'] });
      qc.invalidateQueries({ queryKey: ['admin', 'menu'] });
      qc.invalidateQueries({ queryKey: ['admin', 'categories'] });
      qc.invalidateQueries({ queryKey: ['admin', 'dishes'] });
      qc.invalidateQueries({ queryKey: ['admin', 'sets'] });
      qc.invalidateQueries({ queryKey: ['admin', 'warehouse'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    };
    const invalidateSettings = () => {
      qc.invalidateQueries({ queryKey: ['settings'] });
      qc.invalidateQueries({ queryKey: ['prep-stations'] });
      qc.invalidateQueries({ queryKey: ['admin', 'warehouse', 'locations'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['kitchen'] });
      qc.invalidateQueries({ queryKey: ['admin', 'stats'] });
      qc.invalidateQueries({ queryKey: ['audit'] });
    };
    const syncVisibleData = () => {
      const now = Date.now();
      if (now - lastSyncAtRef.current < 1_500) return;
      lastSyncAtRef.current = now;
      void qc.refetchQueries({ queryKey: ['orders'], type: 'active' });
      void qc.refetchQueries({ queryKey: ['halls'], type: 'active' });
      void qc.refetchQueries({ queryKey: ['waiter', 'shift'], type: 'active' });
      void qc.refetchQueries({ queryKey: ['categories'], type: 'active' });
      void qc.refetchQueries({ queryKey: ['dishes'], type: 'active' });
      void qc.refetchQueries({ queryKey: ['order-sources', 'pos'], type: 'active' });
      void qc.refetchQueries({ queryKey: ['admin'], type: 'active' });
      void qc.refetchQueries({ queryKey: ['terminal'], type: 'active' });
      void qc.refetchQueries({ queryKey: ['settings'], type: 'active' });
      void qc.refetchQueries({ queryKey: ['prep-stations'], type: 'active' });
      void qc.refetchQueries({ queryKey: itemCancellationKey, type: 'active' });
    };
    const onNotificationNew = (n: RealtimeNotification) => {
      // Counted on the «Заказы» tab even when the system shows the push instead of a toast.
      orderChanged(n.orderId, n.notificationId);
      if (AppState.currentState !== 'active' && isRemotePushRegistered()) return;
      if (backgroundRuntimeHandlesAudio()) return;
      if (!notificationDeduper.claim(n, n.message)) return;
      const orderNumber = n.orderNumber ? displayOrderNumber(n.orderNumber) : undefined;
      const message = n.orderNumber && orderNumber ? n.message.replace(n.orderNumber, orderNumber) : n.message;
      push({ message, type: n.type ?? 'info', orderId: n.orderId, orderNumber, at: n.at });
      if (waiterNotificationSoundEnabled()) void beep('notify');
    };
    // The till has taken the request: the paper is not out yet.
    const onReceiptApproved = (req: ReceiptPrintRequest) => {
      invalidateOrders();
      const st = useReceiptPrint.getState();
      if (st.request?.id !== req.id) return;
      if (st.sheetOpen) st.resolve('pending');
    };
    const onReceiptPrinted = (req: ReceiptPrintRequest) => {
      invalidateOrders();
      const st = useReceiptPrint.getState();
      if (st.request?.id !== req.id) return;
      const label = req.type === 'preliminary' ? 'Счёт' : 'Чек';
      const shouldNotify = !(AppState.currentState !== 'active' && isRemotePushRegistered()) && notificationDeduper.claim({
        notificationId: `receipt:${req.id}:printed`, orderId: req.orderId, type: 'success',
      }, `${label} ${req.orderNumber} распечатан. Заберите ${label.toLowerCase()}.`);
      if (st.sheetOpen) {
        st.resolve('printed');
        // The visible receipt sheet owns its confirmation sound.
        return;
      }
      orderChanged(req.orderId, `receipt:${req.id}:printed`);
      if (shouldNotify) push({
        message: `${label} ${displayOrderNumber(req.orderNumber)} распечатан. Заберите ${label.toLowerCase()}.`,
        type: 'success',
        at: new Date().toISOString(),
      });
      st.dismiss();
      if (shouldNotify && waiterNotificationSoundEnabled()) void beep('notify');
    };
    const onReceiptRejected = (req: ReceiptPrintRequest) => {
      invalidateOrders();
      const st = useReceiptPrint.getState();
      if (st.request?.id !== req.id) return;
      const message = req.type === 'preliminary' ? 'Касса отклонила печать счёта' : 'Касса отклонила печать чека';
      const shouldNotify = !(AppState.currentState !== 'active' && isRemotePushRegistered()) && notificationDeduper.claim({
        notificationId: `receipt:${req.id}:rejected`, orderId: req.orderId, type: 'error',
      }, message);
      if (st.sheetOpen) {
        st.resolve('rejected');
      } else {
        orderChanged(req.orderId, `receipt:${req.id}:rejected`);
        if (shouldNotify) push({
          message,
          type: 'error',
          at: new Date().toISOString(),
        });
        st.dismiss();
      }
      if (shouldNotify && waiterNotificationSoundEnabled()) void beep('notify');
    };
    const speakWaiterOrder = (order: WaiterVoicedOrder) => {
      if (!order.waiter?.id || order.waiter.id !== userId) return;
      if (backgroundRuntimeHandlesAudio()) return;
      const text = waiterVoiceText(order);
      const voiceKey = waiterVoiceKey(order, text);
      if (!text || !voiceKey || voicedRef.current.get(order.id) === voiceKey) return;
      voicedRef.current.set(order.id, voiceKey);
      waiterVoice.enqueue(text);
    };
    const onOrderStatusChanged = (order: WaiterVoicedOrder) => {
      if (!seesAllRef.current && order.source === 'qr' && order.waiter?.id && order.waiter.id !== userId) {
        qc.setQueryData<Order[]>(['orders', 'active'], (current) => current?.filter((item) => item.id !== order.id));
        invalidateOrders();
        return;
      }
      applyOrderStatusToCache(qc, order);
      invalidateOrders();
      speakWaiterOrder(order);
    };
    const onWaiterOrderChanged = (order: WaiterVoicedOrder) => {
      invalidateOrders();
      speakWaiterOrder(order);
    };

    const onItemCancellation = (event: ItemCancellationEvent) => {
      void invalidateItemCancellation(qc, event.status);
      // Закрытые без решения (оплата, возврат) — только обновить списки.
      if (event.status === 'closed') return;
      const { user, workspace } = useAuth.getState();
      // The back office has no orders of its own: neither the requests nor the answers to them are announced there.
      if (!user || !workspace || workspace === 'production' || workspace === 'office') return;
      if ((workspace === 'admin') !== (event.status === 'pending')) return;
      const permissions = workspacePermissions(user, workspace);
      if (workspace === 'admin' && (!permissions.sections.orders || permissions.readOnlySections?.includes('orders'))) return;
      // PWA canManageCancellations: владелец, запретивший себе отмену блюд, заявок не получает.
      if (workspace === 'admin' && user.role === 'OWNER' && user.permissions?.ownerOperations?.cancelItems === false) return;
      const status = event.kind === 'status';
      const message = event.status === 'pending' ? (status ? 'Новая заявка на смену статуса' : 'Новая заявка на отмену блюда')
        : event.status === 'approved' ? (status ? 'Смена статуса подтверждена' : 'Блюдо отменено')
          : (status ? 'Заявка на смену статуса отклонена' : 'Заявка на отмену блюда отклонена');
      if (workspace === 'terminal') orderChanged(event.orderId);
      // Новая заявка администратору: со столом и именем официанта, как в PWA.
      const pending = event.status === 'pending';
      const t = (text: string) => translate(text, useLocale.getState().locale);
      push({ message: pending ? requestToastMessage(message, event, t) : message + ' · ' + displayOrderNumber(event.orderNumber),
        orderId: event.orderId, durationMs: pending ? REQUEST_TOAST_MS : undefined,
        type: 'info', at: new Date().toISOString() });
    };
    const handlers: Array<[string, () => void]> = [
      [SERVER_EVENTS.ORDER_NEW, invalidateOrders],
      [SERVER_EVENTS.KITCHEN_NEW_ORDER, invalidateOrders],
      [SERVER_EVENTS.WAITER_SHIFT_STARTED, invalidateOrders],
      [SERVER_EVENTS.WAITER_SHIFT_ENDED, invalidateOrders],
      [SERVER_EVENTS.TABLE_STATUS_CHANGED, invalidateTables],
      [SERVER_EVENTS.TABLES_UPDATED, invalidateTables],
      [SERVER_EVENTS.MENU_UPDATED, invalidateMenu],
      [SERVER_EVENTS.SETTINGS_UPDATED, invalidateSettings],
      [SERVER_EVENTS.RECEIPT_PRINT_REQUEST_CREATED, () => { void qc.invalidateQueries({ queryKey: ['terminal', 'receipt-prints'] }); }],
      [SERVER_EVENTS.WAREHOUSE_UPDATED, () => { void qc.invalidateQueries({ queryKey: ['admin', 'warehouse'] }); }],
    ];

    handlers.forEach(([event, fn]) => sock.on(event, fn));
    sock.on(SERVER_EVENTS.NOTIFICATION_NEW, onNotificationNew);
    sock.on(SERVER_EVENTS.ORDER_STATUS_CHANGED, onOrderStatusChanged);
    sock.on(SERVER_EVENTS.ORDER_ITEM_CANCELLATION_UPDATED, onItemCancellation);
    sock.on(SERVER_EVENTS.WAITER_ORDER_READY, onWaiterOrderChanged);
    sock.on(SERVER_EVENTS.WAITER_ORDER_REJECTED, onWaiterOrderChanged);
    sock.on(SERVER_EVENTS.RECEIPT_PRINT_REQUEST_APPROVED, onReceiptApproved);
    sock.on(SERVER_EVENTS.RECEIPT_PRINT_REQUEST_PRINTED, onReceiptPrinted);
    sock.on(SERVER_EVENTS.RECEIPT_PRINT_REQUEST_REJECTED, onReceiptRejected);

    // При восстановлении соединения или возврате в приложение — обновляем активные данные.
    const onReconnect = () => syncVisibleData();
    const onAppState = (next: AppStateStatus) => {
      if (next === 'active') syncVisibleData();
    };
    sock.on('connect', onReconnect);
    const appStateSub = AppState.addEventListener('change', onAppState);

    return () => {
      handlers.forEach(([event, fn]) => sock.off(event, fn));
      sock.off(SERVER_EVENTS.NOTIFICATION_NEW, onNotificationNew);
      sock.off(SERVER_EVENTS.ORDER_STATUS_CHANGED, onOrderStatusChanged);
      sock.off(SERVER_EVENTS.ORDER_ITEM_CANCELLATION_UPDATED, onItemCancellation);
      sock.off(SERVER_EVENTS.WAITER_ORDER_READY, onWaiterOrderChanged);
      sock.off(SERVER_EVENTS.WAITER_ORDER_REJECTED, onWaiterOrderChanged);
      sock.off(SERVER_EVENTS.RECEIPT_PRINT_REQUEST_APPROVED, onReceiptApproved);
      sock.off(SERVER_EVENTS.RECEIPT_PRINT_REQUEST_PRINTED, onReceiptPrinted);
      sock.off(SERVER_EVENTS.RECEIPT_PRINT_REQUEST_REJECTED, onReceiptRejected);
      sock.off('connect', onReconnect);
      appStateSub.remove();
    };
  }, [push, qc, userId]);
}
