/**
 * Имена real-time событий и комнат Socket.IO.
 * Соответствуют ТЗ §22 (раздел «С сервера клиентам»).
 */
export const ROOMS = {
  cafeStaff: (cafeId: string | null | undefined) => `cafe:${cafeId ?? 'legacy'}:staff`,
  cafeKitchen: (cafeId: string | null | undefined) => `cafe:${cafeId ?? 'legacy'}:kitchen`,
  cafeWaiters: (cafeId: string | null | undefined) => `cafe:${cafeId ?? 'legacy'}:waiters`,
  cafeManagement: (cafeId: string | null | undefined) => `cafe:${cafeId ?? 'legacy'}:management`,
  cafeAdmins: (cafeId: string | null | undefined) => `cafe:${cafeId ?? 'legacy'}:admins`,
  cafeReceiptPrinters: (cafeId: string | null | undefined) => `cafe:${cafeId ?? 'legacy'}:receipt-printers`,
  // The till's cashiers who see every order: they follow the orders of all waiters, not only their own.
  cafeTills: (cafeId: string | null | undefined) => `cafe:${cafeId ?? 'legacy'}:tills`,
  // The till's cashiers who decide refund requests of the whole venue.
  cafeRefundTills: (cafeId: string | null | undefined) => `cafe:${cafeId ?? 'legacy'}:refund-tills`,
  waiter: (waiterId: string) => `waiter:${waiterId}`,
  // Комната QR-меню конкретного стола: все гости стола получают обновления общего заказа.
  qrTable: (tableId: string) => `qr-table:${tableId}`,
};

export const SERVER_EVENTS = {
  ORDER_NEW: 'order:new', // новый заказ ушёл на кухню
  ORDER_STATUS_CHANGED: 'order:status_changed',
  ORDER_REFUND_UPDATED: 'order:refund_updated',
  // The list of waiting refund requests on the till changed.
  ORDER_REFUND_QUEUE: 'order:refund_queue',
  ORDER_ITEM_CANCELLATION_UPDATED: 'order:item_cancellation_updated',
  KITCHEN_NEW_ORDER: 'kitchen:new_order',
  WAITER_ORDER_READY: 'waiter:order_ready',
  WAITER_ORDER_REJECTED: 'waiter:order_rejected',
  WAITER_SHIFT_STARTED: 'waiter:shift_started',
  WAITER_SHIFT_ENDED: 'waiter:shift_ended',
  WAITER_SHIFT_UPDATED: 'waiter:shift_updated',
  WORK_SHIFT_REQUEST_UPDATED: 'staff:shift_request_updated',
  TABLE_STATUS_CHANGED: 'table:status_changed',
  TABLES_UPDATED: 'tables:updated',
  MENU_UPDATED: 'menu:updated',
  SETTINGS_UPDATED: 'settings:updated',
  WAREHOUSE_UPDATED: 'warehouse:updated',
  NOTIFICATION_NEW: 'notification:new',
  ADMINISTRATOR_CALLED: 'administrator:called',
  // Печать чека: официант ⇄ администратор.
  RECEIPT_PRINT_REQUEST_CREATED: 'receipt_print_request_created',
  RECEIPT_PRINT_REQUEST_APPROVED: 'receipt_print_request_approved',
  RECEIPT_PRINT_REQUEST_REJECTED: 'receipt_print_request_rejected',
  RECEIPT_PRINT_REQUEST_PRINTED: 'receipt_print_request_printed',
  // Бегунки: у кухни могло появиться что печатать — программа печати спрашивает сервер сразу.
  KITCHEN_TICKETS_CHANGED: 'kitchen:tickets_changed',
  // Приложение «Atlas»: пришёл или изменился заказ доставки, изменилось состояние связи.
  ATLAS_UPDATED: 'atlas:updated',
  // ККМ: фискальный чек по заказу пробит или вернул ошибку.
  FISCAL_RECEIPT_UPDATED: 'fiscal_receipt_updated',
  // QR-меню стола: realtime для гостей одного стола.
  QR_GUEST_JOINED: 'qr:guest_joined',
  QR_GUEST_LEFT: 'qr:guest_left',
  QR_CART_UPDATED: 'qr:cart_updated',
  QR_ITEM_ADDED: 'qr:item_added',
  QR_ITEM_UPDATED: 'qr:item_updated',
  QR_ITEM_REMOVED: 'qr:item_removed',
  QR_ORDER_SUBMITTED: 'qr:order_submitted',
  QR_ORDER_STATUS_CHANGED: 'qr:order_status_changed',
  // Официант закрыл стол → визит завершён, гости больше не могут заказывать.
  QR_SESSION_CLOSED: 'qr:session_closed',
} as const;

/** Клиентские события, которые шлёт гость QR-меню (вход/выход в комнату стола). */
export const QR_CLIENT_EVENTS = {
  JOIN: 'qr:join',
  LEAVE: 'qr:leave',
} as const;
