require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { ValidationPipe } = require('@nestjs/common');
const { promotionActive, quotePromotion, checkoutOffers, discountAccessError } = require('../src/orders/promotions.ts');
const { PayDto } = require('../src/payments/dto/pay.dto.ts');
const { PromotionDto } = require('../src/admin/promotions.controller.ts');
const { resolvePermissions } = require('../src/common/permissions.ts');
const { PermissionsGuard } = require('../src/common/guards/permissions.guard.ts');
const { PromotionsController } = require('../src/admin/promotions.controller.ts');
const { Reflector } = require('@nestjs/core');

const decimal = n => new Prisma.Decimal(n);
const rule = {
  id: 'p', name: 'Утро', enabled: true, type: 'percent', value: decimal(5), minAmount: decimal(0),
  weekdays: [1,2,3,4,5,6,7], startDate: '2026-01-01', endDate: null, startTime: '00:00', endTime: '23:59',
  birthday: false, automatic: true, access: 'both', minQuantity: 1, categoryIds: [], dishIds: [],
  excludedCategoryIds: [], excludedDishIds: [],
};
const line = (id, n, discount = 0) => ({ id, dishId: id, status: 'served', quantity: 1,
  finalPrice: decimal(n), discountAmount: decimal(discount) });
const order = { cafeId: 'test', finalAmount: decimal(290), discountAmount: decimal(10), roundingAmount: decimal(0),
  deliveryFee: decimal(0), packagingFee: decimal(0),
  items: [line('a', 100), line('b', 100), line('c', 90, 10),
    { ...line('d', 40), status: 'cancelled' }, { ...line('e', 50), status: 'rejected' }] };

test('Bishkek dates are inclusive and a night shift belongs to its starting weekday', () => {
  const night = { ...rule, startDate: '2026-12-19', endDate: '2026-12-19', weekdays: [6], startTime: '20:00', endTime: '02:00' };
  for (const [iso, ok] of [['2026-12-18T20:00Z', false], ['2026-12-19T13:59Z', false], ['2026-12-19T14:00Z', true],
    ['2026-12-19T20:00:59Z', true], ['2026-12-19T20:01Z', false], ['2026-12-20T14:00Z', false]]) {
    assert.equal(promotionActive(night, new Date(iso)), ok, iso);
  }
  assert.equal(promotionActive({ ...night, enabled: false }, new Date('2026-12-19T14:01Z')), false);
});

test('selection, exclusions, minimums, no double discount, fixed cap and rounding', () => {
  const categories = new Map([['a','drinks'], ['b','drinks']]);
  const get = (patch, data = order) => quotePromotion({ ...rule, ...patch }, data, categories);
  assert.equal(String(get({}).final), '280');
  assert.equal(String(get({ categoryIds: ['drinks'], excludedDishIds: ['a'] }).final), '285');
  assert.equal(get({ excludedCategoryIds: ['drinks'] }), null);
  assert.equal(get({ minAmount: decimal(291) }), null);
  assert.equal(get({ minQuantity: 3 }), null);
  assert.equal(get({ dishIds: ['removed'] }), null);
  assert.equal(String(get({ type: 'fixed', value: decimal(120), dishIds: ['a'] }).final), '190');
  const rounded = get({ type: 'fixed', value: decimal('2.13') }, { ...order, roundOrderTotal: true });
  assert.equal(String(rounded.final), '287');
  assert.equal(String(rounded.rounding), '0.87');
  // «Не участвует в скидках»: the dish keeps its price and does not count towards the minimum quantity.
  assert.equal(String(quotePromotion(rule, order, categories, new Set(['a'])).final), '285');
  assert.equal(quotePromotion({ ...rule, minQuantity: 2 }, order, categories, new Set(['a'])), null);
  assert.equal(quotePromotion(rule, order, categories, new Set(['a', 'b'])), null);
});

test('the waiter and the till are told apart as for «Кто принимает оплату», and marketing read-only grants no write access', async () => {
  const actions = (extra = {}) => ({ actions: { acceptOrderPayments: true, ...extra } });
  // A waiter at the terminal, a cashier (one of the till's rights), the owner and an administrator signed in at the terminal.
  const waiter = { role: 'WAITER', identityRole: 'WAITER', permissions: actions() };
  const cashier = { role: 'WAITER', identityRole: 'WAITER', permissions: actions({ viewAllOrders: true }) };
  const owner = { role: 'OWNER', identityRole: 'OWNER' };
  const admin = { role: 'WAITER', identityRole: 'ADMIN', permissions: actions() };
  assert.equal(discountAccessError('both', waiter), null);
  for (const [actor, isWaiter] of [[waiter, true], [cashier, false], [owner, false], [admin, false]]) {
    assert.equal(discountAccessError('cashier', actor) !== null, isWaiter);
    assert.equal(discountAccessError('waiter', actor) !== null, !isWaiter);
  }

  let menuDiscountAccess = 'both';
  const db = { settings: { findFirst: async () => ({ menuDiscountAccess }) },
    dish: { findMany: async () => [] },
    promotion: { findMany: async () => ['waiter','both','cashier'].map(access => ({ ...rule, id: access, startDate: '2000-01-01', access })) } };
  for (const [actor, isWaiter] of [[waiter, true], [cashier, false]]) {
    const { offers, blocked } = await checkoutOffers(db, order, actor);
    assert.equal(blocked, null);
    assert.deepEqual(offers.map(o => !!o.restricted), [!isWaiter, false, isWaiter]);
  }
  // «Скидки в меню»: the check has a dish discount, so only the till may take it, and no promotion is offered to the waiter.
  menuDiscountAccess = 'cashier';
  const blocked = await checkoutOffers(db, order, waiter);
  assert.match(blocked.blocked, /только кассир/);
  assert.deepEqual(blocked.offers, []);
  assert.equal((await checkoutOffers(db, order, cashier)).blocked, null);
  // A check without a dish discount is not touched by «Скидки в меню».
  const plain = { ...order, discountAmount: decimal(0), items: order.items.filter(item => item.id !== 'c') };
  assert.equal((await checkoutOffers(db, plain, waiter)).blocked, null);

  const guard = new PermissionsGuard(new Reflector());
  const user = { role: 'ADMIN', permissions: resolvePermissions('ADMIN', { sections: { marketing: true }, readOnlySections: ['marketing'] }) };
  const check = method => guard.canActivate({ getClass: () => PromotionsController,
    getHandler: () => PromotionsController.prototype[method === 'GET' ? 'list' : 'create'],
    switchToHttp: () => ({ getRequest: () => ({ method, user }) }) });
  assert.equal(check('GET'), true);
  assert.throws(() => check('POST'), { status: 403 });
});

test('«Округлять до целых сом»: up to 50 tyiyn down, above 50 up, the difference in the discount', () => {
  const get = (patch, data = order) => quotePromotion({ ...rule, roundTotal: true, ...patch }, data, new Map());
  const check = (patch, final, discount, data) => {
    const quote = get(patch, data);
    assert.equal(String(quote.final), final, JSON.stringify(patch));
    assert.equal(String(quote.discount), discount, JSON.stringify(patch));
  };
  check({ type: 'percent', value: decimal('3.75') }, '282', '8'); // 282.50 → 282
  check({ type: 'fixed', value: decimal('1.50') }, '288', '2'); // 288.50 → 288
  check({ type: 'fixed', value: decimal('1.40') }, '289', '1'); // 288.60 → 289
  check({ type: 'fixed', value: decimal('1.51') }, '288', '2'); // 288.49 → 288
  check({}, '280', '10'); // already whole
  // Off: the check keeps its tyiyn.
  check({ roundTotal: false, type: 'fixed', value: decimal('1.50') }, '288.5', '1.5');
  // Rounding up would leave no discount: the promotion keeps its own amount.
  check({ type: 'fixed', value: decimal('0.30') }, '289.7', '0.3');
  // Never more than the dishes it is for: a whole-price check of fractional dishes stays as it is.
  const odd = { ...order, finalAmount: decimal('100.6'), discountAmount: decimal(0), items: [line('a', '100.6')] };
  check({ type: 'percent', value: decimal(100) }, '0', '100.6', odd);
  // Delivery and packaging are part of the check that is rounded.
  check({ type: 'fixed', value: decimal(10) }, '350', '10.5',
    { ...order, finalAmount: decimal('360.5'), deliveryFee: decimal('50.5'), packagingFee: decimal(20) });
});

test('delivery and paid packaging are added after the promotion, as the order totals do', () => {
  const withFees = { ...order, finalAmount: decimal(360), deliveryFee: decimal(50), packagingFee: decimal(20) };
  const quote = quotePromotion(rule, withFees, new Map());
  // 5% of the two dishes without a menu discount (200) is 10; delivery and packaging are not discounted.
  assert.equal(String(quote.discount), '10');
  assert.equal(String(quote.final), '350');
  assert.deepEqual(quote.items.map(item => item.id), ['a', 'b']);
});

test('validation forbids client-supplied discount amounts, fake birthday confirmation, invalid dates and duplicate weekdays', async () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true,
    transformOptions: { enableImplicitConversion: true } });
  const pay = { orderId: 'a', method: 'cash' };
  for (const data of [{ ...pay, discountAmount: 5 }, { ...pay, birthdayConfirmed: 'false' }]) {
    await assert.rejects(pipe.transform(data, { metatype: PayDto, type: 'body' }), { status: 400 });
  }
  const { id, ...dto } = { ...rule, value: 5, minAmount: 0 };
  await pipe.transform(dto, { metatype: PromotionDto, type: 'body' });
  for (const patch of [{ weekdays: [1,1] }, { startDate: '2026-02-30' }, { value: -5 }, { automatic: 'false' }]) {
    await assert.rejects(pipe.transform({ ...dto, ...patch }, { metatype: PromotionDto, type: 'body' }), { status: 400 });
  }
});
