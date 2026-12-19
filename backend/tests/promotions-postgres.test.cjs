require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { OrdersService } = require('../src/orders/orders.service.ts');
const { OrdersController } = require('../src/orders/orders.controller.ts');
const { OrderRefundsService } = require('../src/orders/order-refunds.service.ts');
const { PaymentsService } = require('../src/payments/payments.service.ts');
const { PaymentsController } = require('../src/payments/payments.controller.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { IngredientStockService } = require('../src/warehouse/ingredient-stock.service.ts');
const { PromotionsController } = require('../src/admin/promotions.controller.ts');
const { buildTerminalReport, terminalReportOrderSelect } = require('../src/admin/terminal-report.ts');
const { getDefaultPermissionsByRole } = require('../src/common/permissions.ts');
const { projectWorkspaceUser } = require('../src/common/workspace-access.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

const ALL_DAY = { startDate: '2026-01-01', endDate: null, weekdays: [1, 2, 3, 4, 5, 6, 7], startTime: '00:00', endTime: '23:59' };
const rule = (patch) => ({
  enabled: true, type: 'percent', value: 10, access: 'both', birthday: false, automatic: false, ...ALL_DAY,
  minAmount: 0, minQuantity: 1, categoryIds: [], dishIds: [], excludedCategoryIds: [], excludedDishIds: [], ...patch,
});

test('PostgreSQL: «Скидки и акции» at payment — rights, repeated and split payments, refunds and the cash report', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Promotions QA ' + randomUUID() } });
  const otherCafe = await db.cafe.create({ data: { name: 'Promotions QA other ' + randomUUID() } });
  const auditLog = [];
  try {
    // A promotion of another cafe: its id must not work here.
    const foreign = await runWithTenant({ cafeId: otherCafe.id }, () =>
      db.promotion.create({ data: { ...rule({ name: 'Чужая акция', value: 50 }), cafeId: otherCafe.id } }));

    await runWithTenant({ cafeId: cafe.id }, async () => {
      const events = new Proxy({}, { get: () => () => {} });
      const audit = { log: async (entry) => { auditLog.push(entry); } };
      const push = { notifyRole: async () => {}, notifyUser: async () => {}, notifyWaiter: async () => {} };
      const settings = new SettingsService(db, audit, events);
      const orders = new OrdersService(db, events, { shiftForTerminalOrder: async () => null }, push, settings,
        { recalculateDishes: async () => {} }, audit, new IngredientStockService());
      const payments = new PaymentsController(new PaymentsService(db, orders, settings));
      const ordersController = new OrdersController(orders, settings);
      const refunds = new OrderRefundsService(db, audit, events, new IngredientStockService());
      await settings.ensure();

      // Terminal sessions as JwtStrategy builds them: a plain waiter and a cashier (the seeded «Касса» rights).
      const session = async (name, grant = () => {}) => {
        const user = await db.user.create({ data: { role: 'WAITER', phone: randomUUID(), name, passwordHash: 'fixture' } });
        const permissions = getDefaultPermissionsByRole('WAITER');
        grant(permissions);
        return projectWorkspaceUser({ id: user.id, role: 'WAITER', name, phone: user.phone, cafeId: cafe.id, permissions }, 'terminal');
      };
      const waiter = await session('Официант');
      const cashier = await session('Кассир', (p) => Object.assign(p.actions, { printReceipts: true, createDeliveryOrders: true, viewAllOrders: true }));
      const ownerUser = await db.user.create({ data: { role: 'OWNER', phone: randomUUID(), name: 'Владелец', passwordHash: 'fixture' } });
      const owner = { id: ownerUser.id, role: 'OWNER', name: 'Владелец', cafeId: cafe.id };
      const marketing = new PromotionsController(db, audit);

      const hall = await db.hall.create({ data: { name: 'Зал' } });
      const drinks = await db.category.create({ data: { name: 'Напитки', prepStation: 'none' } });
      const desserts = await db.category.create({ data: { name: 'Десерты', prepStation: 'none' } });
      const tea = await db.dish.create({ data: { name: 'Чай', categoryId: drinks.id, price: '60' } });
      const cake = await db.dish.create({ data: { name: 'Торт', categoryId: desserts.id, price: '150' } });
      const coffee = await db.dish.create({ data: { name: 'Кофе', categoryId: drinks.id, price: '100', discountType: 'percent', discountValue: 10 } });
      const water = await db.dish.create({ data: { name: 'Вода', categoryId: drinks.id, price: '40', excludeFromDiscounts: true } });
      let nextTable = 1;
      const servedOrder = async (items = [{ dishId: tea.id, quantity: 2 }, { dishId: cake.id, quantity: 1 }]) => {
        const table = await db.table.create({ data: { hallId: hall.id, number: nextTable++ } });
        const order = await orders.create(waiter, { tableId: table.id, idempotencyKey: randomUUID(), items });
        return orders.served(order.id, waiter.id);
      };
      const cash = (order, patch = {}) => ({ orderId: order.id, method: 'cash', expectedAmount: Number(order.finalAmount), ...patch });
      const state = async (order) => {
        const row = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true, payments: true } });
        return {
          status: row.status, finalAmount: row.finalAmount.toString(), discountAmount: row.discountAmount.toString(),
          promotionId: row.promotionId, promotionAmount: row.promotionAmount.toString(),
          lines: row.items.reduce((sum, item) => sum.add(item.finalPrice), row.finalAmount.mul(0)).toString(),
          payments: row.payments.map((payment) => `${payment.method}:${payment.amount.toFixed(2)}`).sort(),
        };
      };

      const happyHours = await marketing.create(owner, rule({ name: 'Счастливые часы', value: 10 }));
      const tillOnly = await marketing.create(owner, rule({ name: 'Только на кассе', value: 20, access: 'cashier' }));
      const waiterOnly = await marketing.create(owner, rule({ name: 'Только официант', value: 15, access: 'waiter', enabled: false }));
      assert.equal(auditLog.filter(({ actionType }) => actionType === 'PROMOTION_UPDATED').length, 3);

      await t.test('offers: the best for the guest first, the waiter sees till-only promotions marked', async () => {
        const order = await servedOrder();
        assert.equal(order.finalAmount.toString(), '270');
        const forWaiter = await payments.promotions(waiter, order.id);
        assert.equal(forWaiter.baseAmount, 270);
        assert.equal(forWaiter.blocked, null);
        assert.deepEqual(forWaiter.offers.map(({ name, finalAmount, restricted }) => [name, finalAmount, !!restricted]),
          [['Только на кассе', 216, true], ['Счастливые часы', 243, false]]);
        const forCashier = await payments.promotions(cashier, order.id);
        assert.deepEqual(forCashier.offers.map(({ restricted }) => restricted), [null, null]);
        // A disabled promotion and another cafe's promotion are not offered.
        assert.ok(!forCashier.offers.some(({ id }) => id === waiterOnly.id || id === foreign.id));
      });

      await t.test('the server refuses a promotion the employee may not use, and the check stays as it was', async () => {
        const order = await servedOrder();
        const before = await state(order);
        await assert.rejects(payments.pay(waiter, cash(order, { promotionId: tillOnly.id, expectedAmount: 216 })),
          { status: 403, message: /только кассир/ });
        await assert.rejects(payments.pay(waiter, cash(order, { promotionId: foreign.id, expectedAmount: 135 })), { status: 409 });
        await assert.rejects(payments.pay(waiter, cash(order, { promotionId: waiterOnly.id, expectedAmount: 229.5 })), { status: 409 });
        // The client never sets the discount: a wrong sum is refused, and a promotion needs the sum confirmed.
        await assert.rejects(payments.pay(waiter, cash(order, { promotionId: happyHours.id, expectedAmount: 200 })), { status: 409 });
        await assert.rejects(payments.pay(waiter, { orderId: order.id, method: 'cash', promotionId: happyHours.id }), { status: 400 });
        assert.deepEqual(await state(order), before);
        assert.equal(before.status, 'served');
        assert.deepEqual(before.payments, []);
      });

      await t.test('payment with a promotion: spread over the lines, on the receipt, and a repeat or double tap applies it once', async () => {
        const order = await servedOrder();
        const request = cash(order, { promotionId: happyHours.id, expectedAmount: 243 });
        const paid = await payments.pay(waiter, request);
        assert.equal(paid.status, 'paid');
        const after = await state(order);
        assert.deepEqual(after, {
          status: 'paid', finalAmount: '243', discountAmount: '27', promotionId: happyHours.id, promotionAmount: '27',
          lines: '243', payments: ['cash:243.00'],
        });
        const receipt = await payments.receipt(waiter, order.id);
        assert.equal(receipt.promotionName, 'Счастливые часы');
        assert.equal(receipt.promotionAmount.toString(), '27');
        assert.equal(receipt.finalAmount.toString(), '243');

        // The same request again: the paid check comes back, nothing is applied or paid twice.
        assert.equal((await payments.pay(waiter, request)).status, 'paid');
        assert.deepEqual(await state(order), after);
        // Without the promotion, or with the old sum, it is not the same payment.
        await assert.rejects(payments.pay(waiter, cash(order, { expectedAmount: 243 })), { status: 409 });
        await assert.rejects(payments.pay(waiter, cash(order, { expectedAmount: 270 })), { status: 409 });
        assert.deepEqual(await state(order), after);

        // Two taps at once: one payment, one discount, one audit record.
        const twice = await servedOrder();
        const tap = cash(twice, { promotionId: happyHours.id, expectedAmount: 243 });
        const results = await Promise.allSettled([payments.pay(waiter, tap), payments.pay(waiter, tap)]);
        assert.deepEqual(results.map(({ status }) => status), ['fulfilled', 'fulfilled']);
        assert.deepEqual(await state(twice), { ...after, promotionId: happyHours.id });
        assert.equal(auditLog.filter(({ actionType, orderId }) => actionType === 'ORDER_PAID' && orderId === twice.id).length, 1);
        assert.equal(auditLog.find(({ actionType, orderId }) => actionType === 'ORDER_PAID' && orderId === twice.id).newValue.discount, 27);
      });

      await t.test('split and mixed payments share the check with the promotion, not the check before it', async () => {
        const order = await servedOrder();
        const before = await state(order);
        await assert.rejects(payments.pay(waiter, { orderId: order.id, method: 'cash', promotionId: happyHours.id, expectedAmount: 243,
          splitPayments: [{ method: 'cash', amount: 170 }, { method: 'card', amount: 100 }] }), { status: 400 });
        assert.deepEqual(await state(order), before);
        await payments.pay(waiter, { orderId: order.id, method: 'cash', promotionId: happyHours.id, expectedAmount: 243,
          splitPayments: [{ method: 'cash', amount: 143 }, { method: 'card', amount: 100 }] });
        assert.deepEqual((await state(order)).payments, ['card:100.00', 'cash:143.00']);
        assert.equal((await state(order)).finalAmount, '243');

        const mixed = await servedOrder();
        await payments.pay(waiter, { orderId: mixed.id, method: 'mixed', cashAmount: 200, cardAmount: 43,
          promotionId: happyHours.id, expectedAmount: 243 });
        assert.deepEqual((await state(mixed)).payments, ['card:43.00', 'cash:200.00']);
      });

      await t.test('a check split by dishes: each new check takes its own promotion, the other stays at full price', async () => {
        const order = await servedOrder();
        const cakeLine = order.items.find(({ dishId }) => dishId === cake.id);
        const divided = await ordersController.split(order.id, waiter, { idempotencyKey: randomUUID(),
          expectedUpdatedAt: order.updatedAt.toISOString(), items: [{ itemId: cakeLine.id, quantity: 1 }] });
        assert.equal(divided.newOrder.finalAmount.toString(), '150');
        assert.equal(divided.sourceOrder.finalAmount.toString(), '120');
        await payments.pay(waiter, cash(divided.newOrder, { promotionId: happyHours.id, expectedAmount: 135 }));
        await payments.pay(waiter, cash(divided.sourceOrder));
        assert.equal((await state(divided.newOrder)).finalAmount, '135');
        assert.deepEqual(await state(divided.sourceOrder), {
          status: 'paid', finalAmount: '120', discountAmount: '0', promotionId: null, promotionAmount: '0', lines: '120',
          payments: ['cash:120.00'],
        });
      });

      await t.test('a birthday needs the employee to confirm it; a waiter-only promotion is refused at the till', async () => {
        const birthday = await marketing.create(owner, rule({ name: 'День рождения', value: 5, birthday: true }));
        const order = await servedOrder();
        const offer = (await payments.promotions(waiter, order.id)).offers.find(({ id }) => id === birthday.id);
        assert.equal(offer.birthday, true);
        assert.equal(offer.finalAmount, 256.5);
        await assert.rejects(payments.pay(waiter, cash(order, { promotionId: birthday.id, expectedAmount: 256.5 })), { status: 400 });
        await payments.pay(waiter, cash(order, { promotionId: birthday.id, expectedAmount: 256.5, birthdayConfirmed: true }));
        assert.equal((await state(order)).promotionAmount, '13.5');
        assert.equal(auditLog.find(({ actionType, orderId }) => actionType === 'ORDER_PAID' && orderId === order.id).newValue.birthdayConfirmed, true);

        await marketing.update(owner, waiterOnly.id, rule({ name: 'Только официант', value: 15, access: 'waiter' }));
        const atTill = await servedOrder();
        await assert.rejects(payments.pay(cashier, cash(atTill, { promotionId: waiterOnly.id, expectedAmount: 229.5 })),
          { status: 403, message: /оформляет только официант/ });
        await payments.pay(waiter, cash(atTill, { promotionId: waiterOnly.id, expectedAmount: 229.5 }));
        assert.equal((await state(atTill)).finalAmount, '229.5');

        // Switched off after the payment screen was opened: refused, the check keeps its sum.
        const late = await servedOrder();
        await marketing.update(owner, happyHours.id, rule({ name: 'Счастливые часы', value: 10, enabled: false }));
        await assert.rejects(payments.pay(waiter, cash(late, { promotionId: happyHours.id, expectedAmount: 243 })), { status: 409 });
        assert.equal((await state(late)).finalAmount, '270');
        await marketing.update(owner, happyHours.id, rule({ name: 'Счастливые часы', value: 10 }));
      });

      await t.test('«Скидки в меню»: with the till only, the waiter cannot take payment for a check with a dish discount', async () => {
        await marketing.menuAccess(owner, { access: 'cashier' });
        const order = await servedOrder([{ dishId: coffee.id, quantity: 1 }, { dishId: tea.id, quantity: 1 }]);
        assert.equal(order.discountAmount.toString(), '10');
        const offers = await payments.promotions(waiter, order.id);
        assert.match(offers.blocked, /только кассир/);
        assert.deepEqual(offers.offers, []);
        await assert.rejects(payments.pay(waiter, cash(order)), { status: 403 });
        assert.equal((await state(order)).status, 'served');
        // The till takes it, with a promotion on the dishes that have no discount of their own.
        const atTill = await payments.promotions(cashier, order.id);
        assert.equal(atTill.offers.find(({ id }) => id === happyHours.id).finalAmount, 144);
        await payments.pay(cashier, cash(order, { promotionId: happyHours.id, expectedAmount: 144 }));
        assert.deepEqual(await state(order), {
          status: 'paid', finalAmount: '144', discountAmount: '16', promotionId: happyHours.id, promotionAmount: '6', lines: '144',
          payments: ['cash:144.00'],
        });
        // A check without a dish discount is not touched.
        const plain = await servedOrder([{ dishId: tea.id, quantity: 1 }]);
        assert.equal((await payments.pay(waiter, cash(plain))).status, 'paid');
        await marketing.menuAccess(owner, { access: 'both' });
      });

      await t.test('a dish «Не участвует в скидках» keeps its price; the promotion counts only the other dishes', async () => {
        const order = await servedOrder([{ dishId: tea.id, quantity: 2 }, { dishId: water.id, quantity: 1 }]);
        assert.equal(order.finalAmount.toString(), '160');
        const offer = (await payments.promotions(cashier, order.id)).offers.find(({ id }) => id === happyHours.id);
        assert.deepEqual([offer.amount, offer.finalAmount], [12, 148]);
        // The whole-check sum would be 144: the server refuses it.
        await assert.rejects(payments.pay(cashier, cash(order, { promotionId: happyHours.id, expectedAmount: 144 })), { status: 409 });
        await payments.pay(cashier, cash(order, { promotionId: happyHours.id, expectedAmount: 148 }));
        const lines = await db.orderItem.findMany({ where: { orderId: order.id }, select: { dishId: true, finalPrice: true, discountAmount: true } });
        const own = lines.find(({ dishId }) => dishId === water.id);
        assert.deepEqual([own.finalPrice.toString(), own.discountAmount.toString()], ['40', '0']);
        assert.equal((await state(order)).promotionAmount, '12');
        // Only such dishes in the check: no promotion fits.
        const only = await servedOrder([{ dishId: water.id, quantity: 2 }]);
        assert.deepEqual((await payments.promotions(cashier, only.id)).offers, []);
      });

      await t.test('«Округлять до целых сом»: the check is paid in whole soms and the lines add up to it', async () => {
        const up = await marketing.create(owner, rule({ name: 'Округление вверх', value: 3.5, roundTotal: true }));
        const down = await marketing.create(owner, rule({ name: 'Округление вниз', value: 3.7, roundTotal: true }));
        const plain = await marketing.create(owner, rule({ name: 'Без округления', value: 3.5 }));
        assert.equal(up.roundTotal, true);
        assert.equal(plain.roundTotal, false);
        const order = await servedOrder();
        assert.equal(order.finalAmount.toString(), '270');
        const offers = (await payments.promotions(cashier, order.id)).offers;
        const amounts = (id) => { const offer = offers.find((item) => item.id === id); return [offer.amount, offer.finalAmount]; };
        assert.deepEqual(amounts(up.id), [9, 261]); // 260.55 → 261
        assert.deepEqual(amounts(down.id), [10, 260]); // 260.01 → 260
        assert.deepEqual(amounts(plain.id), [9.45, 260.55]);
        await payments.pay(cashier, cash(order, { promotionId: up.id, expectedAmount: 261 }));
        const after = await state(order);
        assert.deepEqual([after.finalAmount, after.promotionAmount, after.lines, after.payments],
          ['261', '9', '261', ['cash:261.00']]);
        for (const promotion of [up, down, plain]) await marketing.remove(owner, promotion.id);
      });

      await t.test('a partial refund returns the discounted price; the cash report shows the promotion', async () => {
        const order = await servedOrder();
        await payments.pay(waiter, cash(order, { promotionId: happyHours.id, expectedAmount: 243 }));
        const teaLine = (await db.orderItem.findFirstOrThrow({ where: { orderId: order.id, dishId: tea.id } }));
        assert.equal(teaLine.finalPrice.toString(), '108');
        const quote = await refunds.quote(owner, order.id, { itemId: teaLine.id, quantity: 1 });
        // One of two teas: 60 at the menu price, 54 after the 10% promotion.
        assert.equal(quote.amount, '54.00');
        await refunds.create(owner, order.id, { requestId: randomUUID(), quoteVersion: quote.version, reason: 'Гость отказался',
          itemId: teaLine.id, quantity: 1, approval: { fundsReturned: true } }, true);
        const refunded = await db.order.findUniqueOrThrow({ where: { id: order.id } });
        assert.equal(refunded.refundedAmount.toString(), '54');
        // What is left to return is the rest of what the guest paid, never the price before the discount.
        assert.equal((await refunds.quote(owner, order.id, {})).amount, '189.00');

        const paid = await db.order.findMany({ where: { id: order.id }, select: terminalReportOrderSelect });
        const report = buildTerminalReport(paid, []);
        assert.equal(report.totals.revenue, 189);
        assert.equal(report.totals.discount, 27);
        assert.equal(report.totals.refunded, 54);
        assert.deepEqual(report.promotions, [{ name: 'Счастливые часы', checks: 1, amount: 27 }]);
        // The station takes the returned tea's discount back with it: 270 − 60 before discounts, 27 − 6 off.
        assert.deepEqual(report.stations, [{ station: 'none', gross: 210, discount: 21, amount: 189 }]);
      });
    });
  } finally {
    await db.promotion.deleteMany({ where: { cafeId: { in: [cafe.id, otherCafe.id] } } }).catch(() => {});
    await db.$disconnect();
  }
});
