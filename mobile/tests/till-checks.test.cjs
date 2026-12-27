// The checks of the till against PWA pos/PosArchive, OrderArchiveParts, refunds/TillRefund and TillRefundQueue: whose checks
// are shown, what may be printed and returned, and the powers «Без администратора».
const assert = require('node:assert/strict');
const test = require('node:test');
const React = require('react');
const { createScreen, load } = require('./helpers/screen.cjs');
const { appModules } = require('./helpers/opaque.cjs');

const palette = new Proxy({}, { get: (_, name) => String(name) });
const today = new Date().toISOString();
const paid = { id: 'one', orderNumber: '000012', source: 'pos', status: 'paid', paymentStatus: 'paid', table: { number: 4 }, waiter: { name: 'Асан' }, paymentMethod: 'cash',
  createdAt: today, closedAt: today, finalAmount: '500', totalAmount: '500', refundedAmount: '0',
  items: [{ id: 'plov', dishNameSnapshot: 'Плов', quantity: 2, priceSnapshot: '250', finalPrice: '500', status: 'served' }] };

const parts = new Proxy({ tileText: () => ({}) }, { get: (own, name) => own[name] ?? String(name) });

function till({ actions = [], refunds = true, orders = [paid], history = [], queue = [], quote, width = 1280, till: wide = true } = {}) {
  const screen = createScreen(), calls = [], asked = [], toasts = [];
  const query = (data) => ({ data, isPending: data === undefined, isSuccess: data !== undefined, isFetching: false, error: null, refetch() {} });
  const api = {
    ...load('src/features/refunds/api.ts', {
      '@tanstack/react-query': { useQuery: () => ({}), useMutation: () => ({}), useQueryClient: () => ({}) }, '@/lib/api': {},
      '@/hooks/usePermissions': { usePermissions: () => ({ canAction: (key) => actions.includes(key), canOwnerOperation: () => refunds }) },
    }),
    useTillRefundRequests: () => actions.includes('tillRefunds') ? queue.length : undefined,
    useRefundHistory: () => query(history), usePendingRefunds: () => query(queue),
    useRefundQuote: (_id, selection) => query(quote?.(selection)),
    useCreateOrderRefund: (id, mode) => ({ isPending: false, error: null, reset() {}, mutateAsync: async (input) => { calls.push([mode, id, input]); return { status: mode === 'manage' ? 'approved' : 'pending' }; } }),
    useDecideOrderRefund: (id) => ({ isPending: false, error: null, mutateAsync: async (input) => calls.push(['decide', id, input]) }),
  };
  const modules = appModules(screen.hooks, {
    'expo-crypto': { randomUUID: () => 'request' },
    '@/theme/pos': { usePos: () => palette, usePosPalette: () => wide ? palette : null, posLayout: {} },
    '@/theme/status': { ORDER_STATUS: { paid: { label: 'Оплачен' }, cancelled: { label: 'Отменён' } } },
    '@/hooks/usePermissions': { usePermissions: () => ({ canAction: (key) => actions.includes(key), canOwnerOperation: () => refunds }) },
    '@tanstack/react-query': { useQueryClient: () => ({ isMutating: () => 0 }) },
    '@/store/locale': { useLocale: (select) => select({ locale: 'ru' }) },
    '@/store/notifications': { useNotifications: (select) => select({ push: ({ message }) => toasts.push(message) }) },
    '@/services/api/waiter': {
      useOrderArchive: (filter, range, person) => { asked.push({ filter, person }); return { ...query({ pages: [{ items: orders }] }), isError: false, hasNextPage: false }; },
      useArchiveEmployees: (_range, enabled) => query(enabled ? { waiters: [{ id: 'w', name: 'Асан' }], cashiers: [{ id: 'c', name: 'Нургуль' }] } : undefined),
      useOrderDetails: (id) => query(orders.find((order) => order.id === id)),
    },
    '@/utils/floorPlan': { tableLabel: (table, prefix) => `${prefix} ${table.number}` },
    '@/screens/admin/ReportPeriodFilter': { ReportPeriodFilter: 'ReportPeriodFilter', REPORT_PERIODS: [], reportPeriodRange: () => ({}) },
    '@/components/AnchoredDropdown': { AnchoredDropdown: ({ label, children }) => React.createElement('Dropdown', { label }, children(() => {})) },
    './PosParts': parts, '@/screens/waiter/pos/PosParts': parts, './PosBar': { PosBar: 'PosBar' }, './api': api, '@/features/refunds/api': api,
  }, {
    '@/utils/format': 'src/utils/format.ts', '@/utils/warehouseTiming': 'src/utils/warehouseTiming.ts', './refundRules': 'src/features/refunds/refundRules.ts',
    './useRefundForm': 'src/features/refunds/useRefundForm.ts', './TillRefund': 'src/features/refunds/TillRefund.tsx',
    '@/features/refunds/OrderArchiveParts': 'src/features/refunds/OrderArchiveParts.tsx', '@/features/refunds/TillRefundQueue': 'src/features/refunds/TillRefundQueue.tsx',
    './PosPeople': 'src/screens/waiter/pos/PosPeople.tsx',
  }, width);
  const tiles = () => screen.all().filter(({ type }) => type === 'Tile');
  const tile = (label) => tiles().find((node) => screen.text(node) === label);
  return { ...screen, calls, asked, toasts, modules, tile, labels: () => tiles().map(screen.text), press: (label) => screen.act(tile(label)),
    line: (name) => screen.all().filter(({ type }) => type === 'FastPressable').find((node) => screen.text(node).includes(name)),
    async settle() { await new Promise((resolve) => setImmediate(resolve)); screen.draw(); } };
}

function archive(options, props) {
  const s = till(options), printed = [];
  function Archive() {
    const [person, onPerson] = s.hooks.useState(null);
    return React.createElement(load('src/screens/waiter/pos/PosArchive.tsx', s.modules).PosArchive, { person, onPerson, everyone: true, canWork: true, printing: false,
      onView() {}, onPrint: (order, type) => printed.push([order.id, type]), ...props });
  }
  s.show(Archive, {});
  return { ...s, printed };
}

test('the archive opens the newest check; whoever sees every order picks an employee and prints the bill too', () => {
  const s = archive({ actions: ['viewAllOrders', 'tillRefunds'], queue: [{ id: 'r' }] });
  assert.match(s.content(), /Чек № 12/);
  assert.match(s.content(), /Официанты: кто обслуживал.*Асан.*Кассиры: кто принял оплату.*Нургуль/);
  s.press('Печать чека'); s.press('Печать счёта');
  assert.deepEqual(s.printed, [['one', 'receipt'], ['one', 'preliminary']]);
  s.act(s.line('Нургуль'));
  assert.deepEqual(s.asked.at(-1), { filter: 'all', person: { kind: 'cashier', id: 'c', name: 'Нургуль' } });
  s.press('Возвраты');
  assert.equal(s.asked.at(-1).filter, 'refunds');
  assert.ok(s.labels().some((label) => label.startsWith('Заявки на возврат')));
});

test('a waiter has only their own checks, asks for the check alone and sees no queue of requests', () => {
  const s = archive({}, { everyone: false });
  assert.ok(s.tile('Мои чеки'));
  assert.equal(s.all().some(({ type }) => type === 'Dropdown'), false);
  assert.ok(s.tile('Печать чека'));
  assert.equal(s.tile('Печать счёта'), undefined);
  assert.equal(s.labels().some((label) => label.startsWith('Заявки на возврат')), false);
});

test('a refund is asked for only on the day of the check; the power of the till lifts it', () => {
  const old = { ...paid, createdAt: '2026-12-01T06:00:00Z', closedAt: '2026-12-01T07:00:00Z' };
  const asks = archive({ orders: [old] });
  assert.equal(asks.tile('Возврат').props.disabled, true);
  assert.match(asks.content(), /Возврат можно запросить только по заказам за сегодня/);
  assert.equal(!!archive({ orders: [old], actions: ['tillRefunds'] }).tile('Возврат').props.disabled, false);
  assert.equal(archive({ refunds: false }).tile('Возврат'), undefined);
});

const quote = ({ quantity }) => ({ amount: quantity ? String(250 * quantity) : '500', items: [{ itemId: 'plov', name: 'Плов', quantity: quantity ?? 2, amount: '500' }],
  paymentParts: [{ method: 'cash', amount: quantity ? String(250 * quantity) : '500' }], requireFiscalReference: false, version: 'v' + (quantity ?? 0) });
const refundForm = (options) => {
  const s = till({ quote, ...options }), closed = [];
  s.show(load('src/features/refunds/TillRefund.tsx', s.modules).TillRefunds, { order: paid, onClose: () => closed.push(true) });
  return { ...s, closed };
};

test('without the power the till sends a request with a reason picked by a tile', async () => {
  const s = refundForm();
  assert.equal(s.tile('Отправить заявку').props.disabled, true);
  assert.match(s.content(), /Выберите причину возврата/);
  s.press('Плов × 2');
  s.all().find(({ type }) => type === 'PosPickCount').props.onChange(1);
  s.draw();
  s.press('Гость отказался');
  assert.match(s.content(), /Деньги возвращают гостю после подтверждения администратора/);
  s.press('Отправить заявку');
  await s.settle();
  const [mode, id, input] = s.calls[0];
  assert.deepEqual([mode, id, input.itemId, input.quantity, input.reason, input.quoteVersion, input.approval], ['request', 'one', 'plov', 2, 'Гость отказался', 'v2', undefined]);
  assert.deepEqual(s.closed, [true]);
});

test('with the power the till returns the money itself, once it says the money is handed over', async () => {
  const s = refundForm({ actions: ['tillRefunds'] });
  s.press('Другое');
  assert.match(s.content(), /Укажите причину/);
  s.all().find(({ type }) => type === 'Field').props.onChangeText('Остыло');
  s.draw();
  assert.match(s.content(), /Отметьте, что деньги возвращены гостю/);
  assert.equal(s.tile('Вернуть деньги').props.disabled, true);
  s.act(s.line('Деньги возвращены гостю'));
  s.press('Вернуть деньги');
  await s.settle();
  assert.equal(s.calls[0][0], 'manage');
  assert.deepEqual([s.calls[0][2].reason, s.calls[0][2].approval.fundsReturned], ['Остыло', true]);
});

test('a pending request blocks a second one; in the queue it is approved or rejected', async () => {
  const request = { ...quote({ quantity: 1 }), id: 'r1', orderId: 'one', orderNumber: '000012', source: 'pos', tableNumber: 4, itemId: 'plov', reason: 'Остыло',
    status: 'pending', requestedByName: 'Асан', decidedByName: null, createdAt: today, decidedAt: null, fiscalRefundReference: null };
  const waiter = refundForm({ history: [request] });
  assert.equal(waiter.tile('Запросить ещё возврат'), undefined);
  assert.match(waiter.content(), /Ожидает подтверждения/);

  const s = till({ actions: ['tillRefunds'], queue: [request] }), closed = [];
  s.show(load('src/features/refunds/TillRefundQueue.tsx', s.modules).TillRefundQueue, { onClose: () => closed.push(true) });
  s.act(s.line('Остыло'));
  assert.equal(s.tile('Вернуть деньги').props.disabled, true);
  s.act(s.line('Деньги возвращены гостю'));
  s.press('Вернуть деньги');
  await s.settle();
  assert.deepEqual([s.calls[0][1], s.calls[0][2].decision, s.calls[0][2].approval.fundsReturned, closed.length], ['r1', 'approve', true, 1]);
});

test('a power of the till lifts the venue\'s stages for its owner only', () => {
  const permissions = load('src/lib/order-permissions.ts');
  const policies = (...actions) => load('src/hooks/useOrderPolicies.ts', { react: { useMemo: (create) => create() }, '@/lib/order-permissions': permissions,
    '@/services/api/settings': { usePublicSettings: () => ({ data: { waiterOrderPermissions: { cooking: { cancel: false, edit: true } } } }) },
    './usePermissions': { usePermissions: () => ({ canAction: (key) => actions.includes(key) }) } }).useOrderPolicies();
  assert.deepEqual(policies(), { cooking: { cancel: false, edit: true } });
  const lifted = policies('tillCancel');
  assert.ok(Object.values(lifted).every(({ cancel }) => cancel));
  assert.deepEqual([lifted.cooking.edit, Object.values(lifted).every(({ edit }) => edit)], [true, false]);
});
