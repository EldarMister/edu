require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const test = require('node:test');
const { buildTerminalReport } = require('../src/admin/terminal-report.ts');

const paid = (overrides = {}) => ({
  source: 'pos', waiterId: 'aigul', waiter: { name: 'Айгуль' },
  finalAmount: 900, refundedAmount: 0, discountAmount: 100, serviceChargeAmount: 0, deliveryFee: 0, paymentMethod: 'cash',
  payments: [{ method: 'cash', amount: 900, status: 'paid', refundedAmount: 0 }],
  items: [
    { prepStation: 'kitchen', finalPrice: 600, discountAmount: 100, quantity: 2, refundedQuantity: 0 },
    { prepStation: 'bar', finalPrice: 300, discountAmount: 0, quantity: 1, refundedQuantity: 0 },
  ],
  ...overrides,
});

test('stations show the sum before discounts, the discount and what is left', () => {
  const report = buildTerminalReport([paid()], []);
  assert.deepEqual(report.stations, [
    { station: 'kitchen', gross: 700, discount: 100, amount: 600 },
    { station: 'bar', gross: 300, discount: 0, amount: 300 },
  ]);
});

test('a returned portion takes its share of the discount back', () => {
  const report = buildTerminalReport([paid({
    refundedAmount: 300,
    payments: [{ method: 'cash', amount: 900, status: 'paid', refundedAmount: 300 }],
    items: [
      { prepStation: 'kitchen', finalPrice: 600, discountAmount: 100, quantity: 2, refundedQuantity: 1 },
      { prepStation: 'bar', finalPrice: 300, discountAmount: 0, quantity: 1, refundedQuantity: 0 },
    ],
  })], []);
  assert.deepEqual(report.stations[0], { station: 'kitchen', gross: 350, discount: 50, amount: 300 });
  assert.equal(report.totals.revenue, 600);
});

test('promotions are a part of the discounts, by name, and a partial refund leaves both as they were', () => {
  const birthday = (overrides) => paid({ promotionName: 'День рождения', promotionAmount: 45, discountAmount: 145, ...overrides });
  const report = buildTerminalReport([
    birthday(),
    birthday({ refundedAmount: 300, payments: [{ method: 'cash', amount: 900, status: 'paid', refundedAmount: 300 }] }),
    paid({ promotionName: 'Праздник', promotionAmount: 120, discountAmount: 120 }),
    paid(),
  ], []);
  assert.deepEqual(report.promotions, [
    { name: 'Праздник', checks: 1, amount: 120 },
    { name: 'День рождения', checks: 2, amount: 90 },
  ]);
  // The discounts are counted before refunds, as the refunds have their own line.
  assert.equal(report.totals.discount, 145 + 145 + 120 + 100);
  assert.equal(report.totals.refunded, 300);
});

test('waiters carry their service charge', () => {
  const report = buildTerminalReport([
    paid({ finalAmount: 990, serviceChargeAmount: 90, payments: [{ method: 'card', amount: 990, status: 'paid', refundedAmount: 0 }] }),
    paid({ waiterId: 'bakyt', waiter: { name: 'Бакыт' } }),
  ], []);
  const aigul = report.waiters.find(({ id }) => id === 'aigul');
  const bakyt = report.waiters.find(({ id }) => id === 'bakyt');
  assert.equal(aigul.service, 90);
  assert.equal(bakyt.service, 0);
  assert.equal(report.totals.service, 90);
});

test('open orders split into those in work and those sent to payment', () => {
  const report = buildTerminalReport([], [
    { waiterId: 'aigul', waiter: { name: 'Айгуль' }, finalAmount: 440, status: 'cooking' },
    { waiterId: 'bakyt', waiter: { name: 'Бакыт' }, finalAmount: 580, status: 'served' },
    { waiterId: 'aigul', waiter: { name: 'Айгуль' }, finalAmount: 750, status: 'waiting_payment' },
  ]);
  assert.equal(report.open.orders, 3);
  assert.equal(report.open.amount, 1770);
  assert.deepEqual(report.open.working, {
    orders: 2, amount: 1020,
    waiters: [{ id: 'bakyt', name: 'Бакыт', orders: 1, amount: 580 }, { id: 'aigul', name: 'Айгуль', orders: 1, amount: 440 }],
  });
  assert.deepEqual(report.open.awaiting, { orders: 1, amount: 750, waiters: [{ id: 'aigul', name: 'Айгуль', orders: 1, amount: 750 }] });
});

test('cancellations list each cancelled line with its check, waiter and who cancelled it', () => {
  const order = { orderNumber: '000012', source: 'pos', waiter: { name: 'Айгуль' }, table: { number: 3, name: null } };
  const events = [
    { orderItemId: 'burger', createdAt: new Date('2026-12-16T05:58:00Z'), reason: ' Гость передумал ', createdBy: { name: 'Админ' }, order },
    { orderItemId: 'tea', createdAt: new Date('2026-12-16T08:08:00Z'), reason: null, createdBy: { name: 'Бакыт' },
      order: { orderNumber: '000013', source: 'delivery', waiter: null, table: { number: 99, name: null } } },
    // The line is gone (the order was deleted): there is nothing to show.
    { orderItemId: 'lost', createdAt: new Date('2026-12-16T09:00:00Z'), reason: null, createdBy: { name: 'Админ' }, order },
  ];
  const items = [
    { id: 'burger', dishNameSnapshot: 'Чизбургер', dishVariantNameSnapshot: null, quantity: 1, finalPrice: 350 },
    { id: 'tea', dishNameSnapshot: 'Чай', dishVariantNameSnapshot: 'Имбирный', quantity: 2, finalPrice: 240 },
  ];
  const { cancellations } = buildTerminalReport([], [], [], { events, items });
  assert.equal(cancellations.quantity, 3);
  assert.equal(cancellations.amount, 590);
  assert.deepEqual(cancellations.rows, [
    { at: '2026-12-16T05:58:00.000Z', orderNumber: '000012', kind: 'dine_in', table: { number: 3, name: null }, waiter: 'Айгуль',
      by: 'Админ', name: 'Чизбургер', quantity: 1, amount: 350, reason: 'Гость передумал' },
    { at: '2026-12-16T08:08:00.000Z', orderNumber: '000013', kind: 'delivery', table: null, waiter: 'QR-меню',
      by: 'Бакыт', name: 'Чай · Имбирный', quantity: 2, amount: 240, reason: '' },
  ]);
});

test('sales by dish: the menu price, how many were sold and their sum, returned portions taken off', () => {
  const plov = { prepStation: 'kitchen', dishNameSnapshot: 'Плов', dishVariantNameSnapshot: null, priceSnapshot: 390 };
  const tea = { prepStation: 'bar', dishNameSnapshot: 'Чай', dishVariantNameSnapshot: '1 л', priceSnapshot: 150 };
  const report = buildTerminalReport([
    paid({ items: [{ ...plov, finalPrice: 780, discountAmount: 0, quantity: 2, refundedQuantity: 0 }, { ...tea, finalPrice: 150, discountAmount: 0, quantity: 1, refundedQuantity: 0 }] }),
    paid({ items: [{ ...plov, finalPrice: 1170, discountAmount: 0, quantity: 3, refundedQuantity: 1 }] }),
    paid({ items: [{ ...tea, finalPrice: 150, discountAmount: 0, quantity: 1, refundedQuantity: 1 }] }),
  ], []);
  assert.deepEqual(report.products, [
    { name: 'Плов', quantity: 4, price: 390, amount: 1560 },
    { name: 'Чай · 1 л', quantity: 1, price: 150, amount: 150 },
  ]);
});
