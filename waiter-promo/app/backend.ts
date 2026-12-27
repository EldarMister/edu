// Подставной сервер EDU POS для съёмки: хранит залы, меню и заказы в памяти страницы и отвечает так же, как настоящий. Всё, что здесь есть, выдумано.
import type { Socket } from './shims/socket';
import { networkOnline } from './bridge';

type Any = Record<string, any>;
const setup = ((window as unknown as { __SETUP?: Any }).__SETUP ?? {}) as Any;
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString(), minutes = (n: number) => iso(-n * 60_000);
const som = (n: number) => n.toFixed(2);
let serial = 0; const uid = (p: string) => `${p}${++serial}`;

export const ME = { id: 'w1', name: 'Айгерим' }, NURLAN = { id: 'w2', name: 'Нурлан' }, BEGIMAI = { id: 'w3', name: 'Бегимай' };
const sections = { statistics: false, finance: false, orders: true, tables: true, menu: true, marketing: false, warehouse: false, staff: false, journal: false, paymentReconciliation: false, checks: false, settings: false };
const actions = { acceptOrderPayments: true, printReceipts: false, requestReceiptPrints: true };
const user = { ...ME, phone: '+996700000001', role: 'WAITER', positionId: 'p1', positionName: 'Официант', access: { terminal: true, admin: false, production: null, office: false },
  permissions: { sections, actions, terminalAccess: true, adminAccess: false, workShiftRequired: true, office: {}, cashier: false, readOnlySections: [] } };

// --- Меню ---
const flickr = (p: string) => `https://live.staticflickr.com/${p}_z.jpg`, commons = (p: string) => `https://upload.wikimedia.org/wikipedia/commons/thumb/${p}/960px-${p.split('/')[2]}`;
const PHOTO: Record<string, string> = {
  steak: 'https://images.rawpixel.com/editor_1024/czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvdXB3azYxNjY2NjEzLXdpa2ltZWRpYS1pbWFnZS1rb3diNTZqdS5qcGc.jpg',
  fries: commons('2/2f/French_fries_and_spices.jpg'), tea: commons('5/5b/Teapot_2010_G1.jpg'), plov: flickr('65535/51668055761_3d5b8e21c7'), chicken: flickr('1442/24244253091_6203731590'),
  manty: 'https://pd.w.org/2025/01/2986790d9d29c9a47.10830959-768x1024.jpeg', achik: 'https://cdn.stocksnap.io/img-thumbs/960w/2033C482D4.jpg', bread: 'https://pd.w.org/2025/04/383680fd2d7e78282.86511398-768x1024.jpg',
  guiru: flickr('65535/51668073866_5c9167eb37'), boso: 'https://pd.w.org/2026/01/100696db549a95517.10715569-1024x768.jpg', dumplings: flickr('1744/40970284160_35f76338cb'),
};
const categories = [['c1', 'Горячее', 'kitchen'], ['c2', 'Лапша', 'kitchen'], ['c3', 'Салаты', 'kitchen'], ['c4', 'Закуски', 'kitchen'], ['c5', 'Напитки', 'bar'], ['c6', 'Сеты', 'kitchen']].map(([id, name, prepStation], i) => ({ id, name, prepStation, sortOrder: i, imageUrl: null, ancestorIds: [] }));
const dish = (id: string, categoryId: string, name: string, price: number, more: Any = {}) => ({ id, categoryId, name, description: null, price: som(price), imageUrl: PHOTO[id] ?? null, discountType: 'none', discountValue: '0', isAvailable: true, trackInventory: false,
  prepStation: categoryId === 'c5' ? 'bar' : 'kitchen', isSet: false, isWeighted: false, hasModifiers: false, allowIngredientExclusions: false, setComponents: [], variants: [], ...more });
const size = (id: string, name: string, price: number, i: number) => ({ id, name, price: som(price), sortOrder: i });
const DISHES: Any[] = [
  dish('steak', 'c1', 'Стейк из говядины', 690, { hasModifiers: true, allowIngredientExclusions: true }), dish('plov', 'c1', 'Плов праздничный', 320), dish('manty', 'c1', 'Манты', 260), dish('chicken', 'c1', 'Шашлык из курицы', 210),
  dish('dumplings', 'c1', 'Пельмени домашние', 290), dish('trout', 'c1', 'Форель на гриле', 180, { isWeighted: true, weightedMeasure: 'weight', weightedPriceBase: 100 }),
  dish('guiru', 'c2', 'Гюро-лагман', 330), dish('boso', 'c2', 'Босо-лагман', 350), dish('achik', 'c3', 'Салат «Ачик-чучук»', 140), dish('caesar', 'c3', 'Салат «Цезарь»', 380),
  dish('fries', 'c4', 'Картофель фри', 180), dish('bread', 'c4', 'Лепёшка тандырная', 40), dish('tea', 'c5', 'Чай зелёный, чайник', 100), dish('latte', 'c5', 'Латте', 190),
  dish('lemonade', 'c5', 'Лимонад домашний', 220, { variants: [size('lem1', 'Стакан, 0,4 л', 220, 0), size('lem2', 'Кувшин, 1 л', 480, 1)] }),
];
for (const d of DISHES) if (setup.off?.includes(d.id)) d.isAvailable = false;
const part = (id: string, removable = true, replaceable = true, quantity = 1) => { const d = DISHES.find((x) => x.id === id)!; return { id: `sc-${id}`, quantity, removable, replaceable, dishVariantId: null, dish: { id, name: d.name, price: d.price }, dishVariant: null }; };
DISHES.push(dish('lunch', 'c6', 'Бизнес-ланч', 450, { isSet: true, setComponents: [part('guiru'), part('achik'), part('tea', false)] }));
const MODIFIERS: Record<string, Any> = { steak: { groups: [
  { id: 'g1', name: 'Прожарка', selectionMode: 'single', minSelections: 1, maxSelections: 1, options: [['m1', 'С кровью', 0], ['m2', 'Средняя', 0], ['m3', 'Полная', 0]].map(([id, name, price]) => ({ id, name, price, maxQuantity: 1 })) },
  { id: 'g2', name: 'Добавки', selectionMode: 'multiple', minSelections: 0, maxSelections: 2, options: [['m4', 'Соус демиглас', 40], ['m5', 'Печёный перец', 60]].map(([id, name, price]) => ({ id, name, price, maxQuantity: 1 })) }],
  excludableIngredients: [{ id: 'i1', name: 'Лук' }, { id: 'i2', name: 'Чеснок' }] } };

// --- Залы и столы ---
const halls: Any[] = [['h1', 'Зал', 1, 12], ['h2', 'Терраса', 13, 18]].map(([id, name, a, b]: any) => ({ id, name, useFloorPlan: null, floorPlan: null, tables: Array.from({ length: b - a + 1 }, (_, i) => ({ id: `t${a + i}`, number: a + i, name: null, seats: 4, status: 'free', hallId: id, occupiedBy: null })) }));
const table = (n: number | string) => halls.flatMap((h) => h.tables).find((t) => t.id === n || t.number === n)!;
const settings: Any = { receiptAutoPrint: false, paymentTaker: 'waiter', cafeName: 'Кафе', address: '', phone: '', phone2: '', instagram: null, website: null, receiptText: '', language: 'ru', paymentMethods: ['cash', 'card', 'qr'],
  qrImageUrl: null, printerConnected: true, fiscalEnabled: false, serviceChargeAmount: '0', vatEnabled: false, useFloorPlan: false, roundOrderTotal: false, receiptPrintRequestsOnly: true, receiptPrintRegister: null, guestSystem: false, hasPackaging: true,
  waiterOrderPermissions: Object.fromEntries(['draft', 'sent_to_kitchen', 'accepted_by_kitchen', 'cooking', 'ready', 'picked_up', 'served', 'waiting_payment'].map((k, i) => [k, { cancel: i < 4, edit: i < 4 }])), ...setup.settings };

// --- Заказы ---
let number = 41;
const orders: Any[] = [], requests: Any[] = [], itemRequests: Any[] = [], refunds: Any[] = [], prints: Any[] = [];
let shift: Any = null, startRequest: Any = null;
const OPEN = ['sent_to_kitchen', 'accepted_by_kitchen', 'cooking', 'ready', 'picked_up', 'served', 'waiting_payment', 'partially_rejected', 'rejected', 'draft'];
const isOpen = (o: Any) => OPEN.includes(o.status);
function item(l: Any, status = 'new'): Any {
  const d = DISHES.find((x) => x.id === l.dishId)!, v = d.variants.find((x: Any) => x.id === l.variantId), mods = (l.modifierSelections ?? []).map((m: Any) => { const o = MODIFIERS[d.id].groups.flatMap((g: Any) => g.options).find((x: Any) => x.id === m.optionId); return { optionId: o.id, name: o.name, quantity: m.quantity, price: o.price }; });
  const unit = (d.isWeighted ? Number(d.price) * (l.weightGrams ?? 100) / d.weightedPriceBase : Number(v?.price ?? d.price)) + mods.reduce((s: number, m: Any) => s + Number(m.price) * m.quantity, 0);
  return { id: uid('i'), createdAt: iso(), dishId: d.id, dishVariantId: v?.id ?? null, dishNameSnapshot: d.name, dishVariantNameSnapshot: v?.name ?? null, weightGrams: l.weightGrams ?? null, priceSnapshot: som(unit), quantity: l.quantity, discountAmount: '0', finalPrice: som(unit * l.quantity), refundedQuantity: 0,
    status, prepStation: d.prepStation, modifierSelections: mods, excludedIngredientIds: l.excludedIngredientIds ?? [], excludedIngredientNames: (l.excludedIngredientIds ?? []).map((x: string) => MODIFIERS[d.id]?.excludableIngredients.find((i: Any) => i.id === x)?.name), comment: l.comment ?? null,
    takeaway: !!l.takeaway, packed: false, guestNumber: l.guestNumber ?? null, rejectReason: null, rejectionDecision: null,
    setComponents: d.isSet ? (l.setComponents ?? d.setComponents.map((c: Any) => ({ originalDishId: c.dish.id, action: 'default' }))).map((c: Any) => { const from = DISHES.find((x) => x.id === c.originalDishId)!, to = DISHES.find((x) => x.id === (c.finalDishId ?? c.originalDishId))!; return { id: uid('sc'), action: c.action, status, originalDishId: from.id, originalNameSnapshot: from.name, finalDishId: c.action === 'removed' ? null : to.id, finalNameSnapshot: c.action === 'removed' ? null : to.name, quantity: 1 }; }) : [] };
}
const LIVE = (i: Any) => !['cancelled', 'rejected'].includes(i.status);
const TABLE_OF: Record<string, string> = { sent_to_kitchen: 'sent_to_kitchen', accepted_by_kitchen: 'accepted', cooking: 'cooking', ready: 'ready', picked_up: 'served', served: 'served', waiting_payment: 'waiting_payment', partially_rejected: 'cooking', rejected: 'occupied' };
function sync(o: Any) {
  const total = o.items.filter(LIVE).reduce((s: number, i: Any) => s + Number(i.finalPrice), 0) - Number(o.discountAmount) + Number(o.packagingFee);
  o.totalAmount = som(o.items.filter(LIVE).reduce((s: number, i: Any) => s + Number(i.finalPrice), 0)); o.finalAmount = som(total); o.updatedAt = iso();
  const t = table(o.table.id), open = orders.find((x) => x.table.id === t.id && isOpen(x));
  t.status = open ? TABLE_OF[open.status] ?? 'occupied' : 'free'; t.occupiedBy = open?.waiter ?? null; for (const x of orders) if (x.table.id === t.id) x.table.status = t.status;
  return o;
}
function newOrder(n: number | string, lines: Any[], more: Any = {}, status = 'sent_to_kitchen', itemStatus = 'new'): Any {
  const t = table(n), hall = halls.find((h) => h.id === t.hallId)!;
  const o: Any = { id: uid('o'), orderNumber: String(++number), status, totalAmount: '0', discountAmount: '0', promotionName: null, promotionAmount: '0', serviceChargeAmount: '0', deliveryFee: '0', packagingFee: '0', packagingCharges: [], roundOrderTotal: false, roundingAmount: '0', taxes: [], finalAmount: '0',
    paymentMethod: null, paymentStatus: 'pending', refundedAmount: '0', comment: null, requiresWaiterDecision: false, createdAt: iso(), updatedAt: iso(), closedAt: null, table: { id: t.id, number: t.number, name: null, seats: 4, hallId: t.hallId, status: t.status, hall: { name: hall.name } },
    waiter: ME, source: 'pos', orderSourceId: null, orderSourceNameSnapshot: null, externalPayment: null, items: lines.map((l) => item(l, itemStatus)), payments: [], ...more };
  orders.push(o); return sync(o);
}
const byId = (id: string) => { const o = orders.find((x) => x.id === id); if (!o) throw fail(404, 'Заказ не найден'); return o; };

// --- Живая связь ---
const sockets = new Set<Socket>();
export function connectSocket(s: Socket, on = true) { if (on) { sockets.add(s); if (networkOnline()) s.setConnected(true); } else sockets.delete(s); }
const tell = (event: string, payload?: unknown) => sockets.forEach((s) => s.receive(event, payload));
const changed = (o: Any) => { sync(o); tell('order:status_changed', o); tell('table:status_changed', { tableId: o.table.id }); };
const notice = (message: string, type: string, o?: Any) => tell('notification:new', { notificationId: uid('n'), message, type, orderId: o?.id, orderNumber: o?.orderNumber, at: iso() });

/** Что сервер отвечает на сообщения самого приложения: здесь это рация. */
let speaker = 0;
export function reply(event: string, body: any): Any {
  if (event === 'ptt_join') return { ok: true, channel: body?.channel, onlineCount: 4 };
  if (event === 'ptt_livekit_connect') return { ok: true, url: 'wss://film.invalid', channels: [...new Set([body.channel, 'general'])].map((channel) => ({ channel, token: 'film' })) };
  if (event === 'ptt_livekit_ready') return { ok: true, warm: !!body?.warm };
  if (event === 'ptt_start_talk') return { ok: true, codec: 'livekit' };
  return { ok: true };
}

// --- Ответы ---
const fail = (status: number, message: string) => Object.assign(new Error(message), { reply: { status, data: { statusCode: status, message } } });
type Call = { body: Any; query: Any; id: string; id2: string };
const routes: [string, RegExp, (c: Call) => unknown][] = [];
const on = (method: string, path: string, run: (c: Call) => unknown) => routes.push([method, new RegExp(`^${path.replace(/:id2/, '([^/]+)').replace(/:id/, '([^/]+)')}$`), run]);
on('post', '/auth/login', () => ({ accessToken: 'film', refreshToken: 'film', user })); on('get', '/auth/me', () => user); on('get', '/settings', () => settings); on('get', '/app/version', () => null); on('post', '/push/devices', () => ({ ok: true })); on('delete', '/push/devices', () => ({ ok: true }));
on('get', '/halls', () => halls); on('get', '/categories', () => categories); on('get', '/dishes', () => DISHES); on('get', '/dishes/:id/modifiers', ({ id }) => MODIFIERS[id] ?? { groups: [], excludableIngredients: [] });
on('get', '/order-sources/pos', () => []); on('get', '/prep-stations', () => [{ id: 'kitchen', name: 'Кухня', isActive: true, isBuiltIn: true }, { id: 'bar', name: 'Бар', isActive: true, isBuiltIn: true }]);
const mine = () => orders.filter((o) => o.waiter?.id === ME.id);
const shiftNow = () => shift && { ...shift, stats: { ordersCount: (setup.done ?? 0) + mine().filter((o) => o.status === 'paid').length, totalAmount: som((setup.earned ?? 0) + mine().filter((o) => o.status === 'paid').reduce((s, o) => s + Number(o.finalAmount), 0)), activeOrdersCount: mine().filter(isOpen).length } };
on('get', '/waiter/shifts/current', shiftNow); on('get', '/staff/shifts/start-request', () => startRequest);
const begin = (at = iso()) => { shift = { id: 's1', waiterId: ME.id, startedAt: at, endedAt: null, status: 'active', createdAt: at, updatedAt: at }; startRequest = null; };
on('post', '/waiter/shifts/start', () => { if (setup.approval) { startRequest = { status: 'pending' }; return null; } begin(); return shiftNow(); });
on('post', '/waiter/shifts/end', () => { const s = { ...shiftNow(), endedAt: iso(), status: 'closed' }; s.stats.earnings = setup.earnings ?? null; shift = null; return s; });
on('get', '/orders/active', () => orders.filter((o) => isOpen(o) && (o.waiter?.id === ME.id || (o.source === 'qr' && !o.waiter))));
on('get', '/orders/last-closed', () => mine().filter((o) => o.status === 'paid').at(-1) ?? '');
on('get', '/orders/my-requests', () => [...(setup.requests ?? []), ...requests].reverse());
on('get', '/orders/item-cancellation-requests', () => []); on('get', '/order-refunds/pending', () => []);
const recent = (o: Any) => ({ id: o.id, orderNumber: o.orderNumber, source: o.source, tableNumber: o.table.number, finalAmount: o.finalAmount, refundedAmount: o.refundedAmount, paymentStatus: o.paymentStatus, status: o.status, createdAt: o.createdAt, closedAt: o.closedAt, items: o.items });
on('get', '/orders/cabinet', () => { const paid = mine().filter((o) => o.status === 'paid').reverse(); return { stats: { completed: (setup.done ?? 0) + paid.length, cancelled: setup.cancelled ?? 0, revenue: som((setup.earned ?? 0) + paid.reduce((s, o) => s + Number(o.finalAmount), 0)) }, recentOrders: paid.map(recent), reprintableOrderIds: paid.slice(0, 5).map((o) => o.id) }; });
on('get', '/orders/history', () => ({ items: mine().filter((o) => !isOpen(o)).reverse().map(recent), nextCursor: null }));
on('post', '/orders', ({ body }) => { const o = newOrder(body.tableId, body.items, { comment: body.comment ?? null }); setTimeout(() => tell('table:status_changed', { tableId: o.table.id }), 30); return o; });
on('get', '/orders/:id', ({ id }) => byId(id));
on('patch', '/orders/:id', ({ id, body }) => { const o = byId(id); const old = new Map(o.items.map((i: Any) => [i.id, i])); o.comment = body.comment || null; o.items = body.items.map((l: Any) => { const was = l.id && old.get(l.id) as Any; const next = item(l, was?.status ?? 'new'); return was ? { ...next, id: was.id, status: was.status } : next; }); return sync(o); });
on('post', '/orders/:id/items', ({ id, body }) => { const o = byId(id); o.items.push(...body.items.map((l: Any) => item(l))); if (['ready', 'served', 'picked_up', 'waiting_payment', 'cooking', 'accepted_by_kitchen'].includes(o.status)) o.status = 'sent_to_kitchen'; return sync(o); });
const step = (status: string, items?: string) => ({ id }: Call) => { const o = byId(id); o.status = status; if (items) for (const i of o.items) if (LIVE(i)) i.status = items; return sync(o); };
on('post', '/orders/:id/picked-up', step('picked_up')); on('post', '/orders/:id/served', step('served', 'served')); on('post', '/orders/:id/to-payment', step('waiting_payment'));
on('post', '/orders/:id/claim-qr', ({ id }) => { const o = byId(id); o.waiter = ME; return sync(o); });
on('post', '/orders/:id/cancel', ({ id }) => { const o = byId(id); o.status = 'cancelled'; for (const i of o.items) i.status = 'cancelled'; return sync(o); });
on('post', '/orders/:id/items/:id2/cancel', ({ id, id2 }) => { const o = byId(id); o.items.find((i: Any) => i.id === id2).status = 'cancelled'; return sync(o); });
on('post', '/orders/:id/items/:id2/cancellation-request', ({ id, id2, body }) => { itemRequests.push({ orderId: id, itemId: id2, kind: 'cancel' }); const o = byId(id), i = o.items.find((x: Any) => x.id === id2); requests.push(request('cancellation', o, { itemName: i.dishNameSnapshot, quantity: i.quantity, reason: body.reason })); return {}; });
on('get', '/orders/:id/item-cancellation-requests', ({ id }) => itemRequests.filter((r) => r.orderId === id));
on('post', '/orders/:id/item-status-requests', ({ id, body }) => { for (const itemId of body.itemIds) itemRequests.push({ orderId: id, itemId, kind: 'status' }); return {}; });
on('post', '/orders/:id/rejected-items/:id2/remove', ({ id, id2 }) => decide(byId(id), id2, 'removed'));
on('post', '/orders/:id/rejected-items/:id2/replace', ({ id, id2, body }) => { const o = byId(id); o.items.push({ ...item(body.item), replacementForItemId: id2 }); return decide(o, id2, 'replaced'); });
on('post', '/orders/:id/resolve-partial-rejection', ({ id }) => { const o = byId(id); o.requiresWaiterDecision = false; o.status = 'cooking'; return sync(o); });
function decide(o: Any, itemId: string, decision: string) { o.items.find((i: Any) => i.id === itemId).rejectionDecision = decision; if (!o.items.some((i: Any) => i.status === 'rejected' && i.rejectionDecision === 'pending')) { o.requiresWaiterDecision = false; o.status = o.items.some((i: Any) => i.status === 'new') ? 'sent_to_kitchen' : 'cooking'; } return sync(o); }
on('get', '/orders/:id/items-packaging', () => ({ options: [{ id: 'pk1', name: 'Контейнер', unit: 'шт' }, { id: 'pk2', name: 'Пакет', unit: 'шт' }], selected: [{ ingredientId: 'pk1', quantity: 1 }] }));
on('patch', '/orders/:id/items-service', ({ id, body }) => { const o = byId(id); for (const i of o.items) if (body.itemIds.includes(i.id)) { if (body.takeaway !== undefined) i.takeaway = body.takeaway; if (body.packed !== undefined) i.packed = body.packed; } return sync(o); });
on('post', '/orders/:id/move-items', ({ id, body }) => {
  const from = byId(id); let to = orders.find((o) => o.table.id === body.targetTableId && isOpen(o)); if (!to) to = newOrder(body.targetTableId, [], {}, from.status);
  for (const { itemId, quantity } of body.items) { const i = from.items.find((x: Any) => x.id === itemId), unit = Number(i.priceSnapshot); if (quantity >= i.quantity) from.items = from.items.filter((x: Any) => x !== i); else { i.quantity -= quantity; i.finalPrice = som(unit * i.quantity); } to.items.push({ ...i, id: uid('i'), quantity, finalPrice: som(unit * quantity) }); }
  if (!from.items.length) from.status = 'cancelled'; sync(from); return { sourceOrder: from, targetOrder: sync(to) };
});
on('post', '/orders/:id/split', ({ id, body }) => {
  const from = byId(id), to = newOrder(from.table.id, [], { splitFromOrderId: from.id }, from.status);
  for (const { itemId, quantity } of body.items) { const i = from.items.find((x: Any) => x.id === itemId), unit = Number(i.priceSnapshot); if (quantity >= i.quantity) from.items = from.items.filter((x: Any) => x !== i); else { i.quantity -= quantity; i.finalPrice = som(unit * i.quantity); } to.items.push({ ...i, id: uid('i'), quantity, finalPrice: som(unit * quantity) }); }
  return { sourceOrder: sync(from), newOrder: sync(to) };
});
on('post', '/orders/:id/call-administrator', ({ id }) => { const o = byId(id); return { orderId: id, orderNumber: o.orderNumber, hallName: 'Зал', tableNumber: o.table.number, waiterId: ME.id, waiterName: ME.name, createdAt: iso(), message: '' }; });
on('get', '/tables/available-waiters', () => [NURLAN, BEGIMAI]);
const openAt = (id: string) => { const o = orders.find((x) => x.table.id === id && isOpen(x)); if (!o) throw fail(400, 'На столе нет активного заказа'); return o; };
on('post', '/tables/:id/move', ({ id, body }) => { const o = openAt(id), t = table(body.targetTableId), old = o.table.id; o.table = { ...o.table, id: t.id, number: t.number, hallId: t.hallId, hall: { name: halls.find((h) => h.id === t.hallId)!.name } }; Object.assign(table(old), { status: 'free', occupiedBy: null }); return sync(o); });
on('post', '/tables/:id/transfer', ({ id, body }) => { const o = openAt(id); o.waiter = [NURLAN, BEGIMAI].find((w) => w.id === body.waiterId); return sync(o); });
on('post', '/tables/:id/close', ({ id }) => { const o = orders.find((x) => x.table.id === id && isOpen(x)); if (o) throw fail(400, 'На столе есть активный заказ'); return table(id); });
on('post', '/payments', ({ body }) => {
  const o = byId(body.orderId), sum = Number(body.expectedAmount), before = o.payments.reduce((s: number, p: Any) => s + Number(p.amount), 0);
  const parts = body.splitPayments ?? (body.method === 'mixed' ? [['cash', body.cashAmount], ['card', body.cardAmount], ['qr', body.qrAmount]].filter(([, a]) => a).map(([method, amount]) => ({ method, amount })) : [{ method: body.method, amount: sum }]);
  if (body.promotionId) { const p = PROMOTIONS.find((x) => x.id === body.promotionId)!; o.promotionName = p.name; o.promotionAmount = som(Number(o.totalAmount) - sum); o.discountAmount = o.promotionAmount; }
  o.payments.push(...parts.map((p: Any) => ({ method: p.method, amount: som(p.amount), source: body.splitPayments ? 'split' : 'normal' }))); sync(o);
  if (before + parts.reduce((s: number, p: Any) => s + Number(p.amount), 0) >= Number(o.finalAmount) - 0.01) Object.assign(o, { status: 'paid', paymentStatus: 'paid', paymentMethod: body.method, closedAt: iso() });
  return sync(o);
});
const PROMOTIONS: Any[] = setup.promotions ?? [];
on('get', '/payments/:id/promotions', ({ id }) => { const o = byId(id), base = Number(o.totalAmount); return { baseAmount: base, blocked: null, offers: PROMOTIONS.map((p) => { const amount = Math.round(base * p.value / 100); return { id: p.id, name: p.name, type: 'percent', value: p.value, birthday: !!p.birthday, automatic: !p.birthday, amount, finalAmount: base - amount, restricted: null }; }) }; });
on('get', '/payments/:id/receipt', ({ id }) => { const o = byId(id); return { ...settings, orderNumber: o.orderNumber, tableNumber: o.table.number, waiter: ME.name, date: o.closedAt ?? iso(), items: o.items.filter(LIVE), comment: null, totalAmount: o.totalAmount, discountAmount: o.discountAmount, promotionName: o.promotionName, promotionAmount: o.promotionAmount, serviceChargeAmount: '0', packagingFee: o.packagingFee, packagingCharges: o.packagingCharges, finalAmount: o.finalAmount, paymentMethod: o.paymentMethod, payments: o.payments, thanks: 'Спасибо, что были у нас!' }; });
const request = (kind: string, o: Any, more: Any = {}) => ({ id: uid('r'), kind, status: 'pending', orderId: o.id, orderNumber: o.orderNumber, source: 'pos', tableNumber: o.table.number, amount: o.finalAmount, itemName: null, quantity: null, reason: null, createdAt: iso(), decidedAt: null, ...more });
on('post', '/receipt-prints', ({ body }) => { const o = byId(body.orderId), type = body.type ?? 'receipt'; const p = { id: uid('p'), source: 'request', orderSource: 'pos', orderId: o.id, orderNumber: o.orderNumber, tableNumber: o.table.number, type, waiterId: ME.id, waiterName: ME.name, amount: o.finalAmount, status: 'pending', createdAt: iso(), decidedAt: null }; prints.push(p); requests.push(request(type === 'preliminary' ? 'preliminary' : 'receipt', o)); return p; });
on('get', '/order-refunds/orders/:id', ({ id }) => refunds.filter((r) => r.orderId === id));
const quote = (o: Any, body: Any) => { const lines = o.items.filter((i: Any) => LIVE(i) && (!body.itemId || i.id === body.itemId)).map((i: Any) => ({ itemId: i.id, name: i.dishNameSnapshot, quantity: body.itemId ? body.quantity ?? i.quantity : i.quantity, amount: som(Number(i.priceSnapshot) * (body.itemId ? body.quantity ?? i.quantity : i.quantity)) })); const amount = som(lines.reduce((s: number, l: Any) => s + Number(l.amount), 0)); return { amount, items: lines, paymentParts: [{ method: o.paymentMethod ?? 'cash', amount }], requireFiscalReference: false, version: 'film' }; };
on('post', '/order-refunds/orders/:id/quote', ({ id, body }) => quote(byId(id), body));
on('post', '/order-refunds/orders/:id/request', ({ id, body }) => { const o = byId(id), q = quote(o, body), r = { ...q, id: uid('rf'), orderId: id, orderNumber: o.orderNumber, source: 'pos', tableNumber: o.table.number, itemId: body.itemId ?? null, reason: body.reason, status: 'pending', requestedByName: ME.name, decidedByName: null, createdAt: iso(), decidedAt: null, fiscalRefundReference: null, restockedGoods: false }; refunds.push(r); requests.push(request('refund', o, { amount: q.amount, reason: body.reason })); return r; });

const net = (config: Any) => ({ data: undefined, status: 200, statusText: 'OK', headers: {}, config, request: {} });
export async function answer(config: Any) {
  const url = String(config.url).replace(/^https:\/\/film\.invalid(\/api)?/, ''), [path, search = ''] = url.split('?'), method = String(config.method).toLowerCase();
  await new Promise((r) => setTimeout(r, 90));
  if (!networkOnline()) throw Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK', config });
  const body = typeof config.data === 'string' ? JSON.parse(config.data || '{}') : config.data ?? {}, query = { ...Object.fromEntries(new URLSearchParams(search)), ...config.params };
  const hit = routes.find(([m, re]) => m === method && re.test(path)), found = hit && path.match(hit[1])!;
  const refuse = (status: number, data: Any) => Object.assign(new Error(data.message), { isAxiosError: true, config, response: { ...net(config), status, data } });
  if (!hit) { ((window as unknown as Any).__MISSING ??= []).push(`${method} ${path}`); throw refuse(404, { statusCode: 404, message: 'Нет такого адреса' }); }
  try { const data = hit[2]({ body, query, id: found![1], id2: found![2] }); return { ...net(config), data: data == null ? data : structuredClone(data) }; } catch (e: any) { if (e.reply) throw refuse(e.reply.status, e.reply.data); throw e; }
}

// --- Что происходит вокруг официанта: этим управляет съёмка ---
const last = () => mine().filter(isOpen).at(-1)!, pick = (n?: number) => n == null ? last() : orders.find((o) => o.table.number === n && isOpen(o))!;
export const film = {
  /** Кухня взяла заказ, готовит, приготовила. Бар отвечает за свои напитки. */
  kitchen(status: 'accepted' | 'cooking' | 'ready', n?: number, station?: string) {
    const o = pick(n); for (const i of o.items) if (LIVE(i) && i.status !== 'served' && (!station || i.prepStation === station)) i.status = status;
    const live = o.items.filter(LIVE); o.status = live.every((i: Any) => ['ready', 'served'].includes(i.status)) ? 'ready' : live.some((i: Any) => i.status === 'cooking' || i.status === 'ready') ? 'cooking' : 'accepted_by_kitchen'; changed(o);
    if (o.status === 'ready') { tell('waiter:order_ready', o); notice(`Заказ ${o.orderNumber} готов`, 'success', o); }
  },
  reject(dishId: string, reason: string, n?: number) { const o = pick(n), i = o.items.find((x: Any) => x.dishId === dishId); Object.assign(i, { status: 'rejected', rejectReason: reason, rejectionDecision: 'pending' }); o.status = 'partially_rejected'; o.requiresWaiterDecision = true; changed(o); tell('waiter:order_rejected', o); notice(`Кухня отказала: ${i.dishNameSnapshot}`, 'error', o); },
  approveShift() { begin(); tell('waiter:shift_started', {}); },
  printed() { const p = prints.at(-1); p.status = 'printed'; requests.at(-1)!.status = 'printed'; tell('receipt_print_request_printed', p); },
  guestOrder(n: number, lines: Any[]) { const o = newOrder(n, lines, { source: 'qr', waiter: null }); tell('order:new', o); notice(`Новый QR-заказ: стол ${n}`, 'info', o); },
  /** По рации говорит коллега. */
  radio(name: string, on = true) { if (on) speaker++; tell(on ? 'ptt_channel_busy' : 'ptt_channel_free', { channel: 'waiters', talkId: `talk${speaker}`, codec: 'livekit', speaker: { id: 'w2', role: 'WAITER', name } }); },
  notice, tell, orders: () => orders, settings,
};
export function startBackend() {
  if (setup.shift !== false) begin(iso(-(setup.shiftMinutes ?? 95) * 60_000));
  number = setup.number ?? number;
  // [стол, блюда, состояние заказа, состояние блюд, чей, сколько минут назад]
  for (const [n, lines, status, items, who, ago, more] of setup.orders ?? []) { const waiter = who === 2 ? NURLAN : who === 3 ? BEGIMAI : who === 0 ? null : ME; const o = newOrder(n, lines, { waiter, createdAt: minutes(ago ?? 10), ...more }, status, items); if (status === 'paid') Object.assign(o, { paymentStatus: 'paid', paymentMethod: more?.paymentMethod ?? 'cash', closedAt: minutes((ago ?? 10) - 5), payments: [{ method: more?.paymentMethod ?? 'cash', amount: o.finalAmount, source: 'normal' }] }); sync(o); }
}
