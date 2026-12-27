// Что было в кафе до начала каждой съёмки. Блюда, цены, столы, заказы, имена и суммы выдуманы.
import fs from 'node:fs';
import path from 'node:path';
const d = (dishId, quantity = 1, more = {}) => ({ dishId, quantity, ...more });
const mid = { modifierSelections: [{ optionId: 'm2', quantity: 1 }] };
/** [стол, блюда, состояние заказа, состояние блюд, кто ведёт (1 — вы, 2 — Нурлан, 3 — Бегимай, 0 — никто), минут назад] */
const FIVE = [5, [d('plov', 2), d('manty'), d('tea')], 'served', 'served', 1, 35], COOK5 = [5, [d('plov', 2), d('manty'), d('tea')], 'cooking', 'cooking', 1, 12];
const OTHERS = [[2, [d('manty', 2)], 'served', 'served', 2, 30], [11, [d('boso', 2)], 'cooking', 'cooking', 3, 8]];
const HALL = [COOK5, [7, [d('steak', 1, mid), d('latte')], 'ready', 'ready', 1, 20], [9, [d('guiru', 2), d('tea')], 'waiting_payment', 'served', 1, 40], ...OTHERS];
const PROMO = { promotions: [{ id: 'pr1', name: 'Счастливые часы', value: 10 }] };
const qr = path.join(import.meta.dirname, 'qr.svg'), QR = { qrImageUrl: fs.existsSync(qr) ? `data:image/svg+xml;base64,${fs.readFileSync(qr).toString('base64')}` : null };
// Итоги прошедшего дня для кабинета и конца смены.
const DAY = { done: 13, earned: 12460, cancelled: 1 };
const REQ = (id, kind, status, orderNumber, tableNumber, amount, more = {}) => ({ id, kind, status, orderId: `x${id}`, orderNumber, source: 'pos', tableNumber, amount, itemName: null, quantity: null, reason: null, createdAt: '2026-12-24T09:10:00.000Z', decidedAt: null, ...more });
export const SETUPS = {
  first: { shift: false, out: true, first: true, orders: [] },
  day: { orders: HALL }, empty: { orders: [] }, off: { orders: OTHERS, off: ['caesar'] },
  guests: { orders: [], settings: { guestSystem: true } },
  sent: { orders: [[5, [d('plov', 2), d('manty'), d('tea')], 'sent_to_kitchen', 'new', 1, 2], ...OTHERS] },
  cook: { orders: [COOK5, ...OTHERS] }, warm: { orders: [COOK5, [9, [d('guiru', 2), d('tea')], 'ready', 'ready', 1, 20], ...OTHERS] },
  ready: { orders: [[7, [d('steak', 1, mid), d('latte')], 'ready', 'ready', 1, 20]] },
  served: { orders: [FIVE], settings: QR }, sale: { orders: [FIVE], settings: QR, ...PROMO },
  register: { orders: [FIVE], settings: { paymentTaker: 'register' } },
  join: { orders: [FIVE, [6, [d('boso'), d('latte')], 'served', 'served', 1, 25]] },
  paid: { orders: [[9, [d('guiru', 2), d('tea')], 'served', 'served', 1, 20], [5, [d('plov', 2), d('manty'), d('tea')], 'paid', 'served', 1, 55]] },
  cabinet: { orders: [[3, [d('guiru', 2), d('tea')], 'paid', 'served', 1, 90], [5, [d('plov', 2), d('manty'), d('tea')], 'paid', 'served', 1, 55]], ...DAY, requests: [REQ('q1', 'refund', 'approved', '38', 4, '180.00', { itemName: 'Картофель фри', quantity: 1 }), REQ('q2', 'preliminary', 'printed', '43', 5, '1000.00')] },
  finish: { orders: [], ...DAY, done: 15, earned: 14220, shiftMinutes: 562 },
};
