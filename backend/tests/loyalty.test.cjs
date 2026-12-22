require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPublicKey, generateKeyPairSync } = require('node:crypto');
const { createServer } = require('node:http2');
const { sign, verify } = require('jsonwebtoken');
const { Prisma } = require('@prisma/client');
const { plainToInstance } = require('class-transformer');
const { validateSync } = require('class-validator');
const { cardDigits, isOrdoCard, newCardNumber } = require('../src/loyalty/card-number.ts');
const { keptBonuses, quoteLoyalty } = require('../src/loyalty/loyalty-rules.ts');
const { newsText, tellGuest, useSenders } = require('../src/loyalty/guest-push.ts');
const { phoneNumber, phoneSearch } = require('../src/loyalty/phone.ts');
const { GuestIdentity } = require('../src/loyalty/guest/guest-identity.ts');
const { GuestNameDto } = require('../src/loyalty/guest/guest.dto.ts');
const { LoyaltyClientDto } = require('../src/loyalty/loyalty.dto.ts');

const D = (value) => new Prisma.Decimal(value);
const item = (id, price, patch = {}) => ({ id, dishId: `dish-${id}`, status: 'served', discountAmount: D(0), finalPrice: D(price), ...patch });
const order = (items, patch = {}) => {
  const dishes = items.filter(({ status }) => status !== 'cancelled').reduce((sum, { finalPrice }) => sum.add(finalPrice), D(0));
  const fees = { roundOrderTotal: false, deliveryFee: D(0), packagingFee: D(0), ...patch };
  const payable = fees.roundOrderTotal ? dishes.floor() : dishes;
  return { items, ...fees, roundingAmount: dishes.sub(payable), finalAmount: payable.add(fees.deliveryFee).add(fees.packagingFee) };
};
const bonus = (patch = {}) => ({ program: 'bonus', percent: D(5), balance: D(1000), maxBonusPercent: 50, ...patch });
const none = () => false;
const sums = (quote) => ['discount', 'spent', 'maxSpend', 'earned', 'final', 'rounding'].map((key) => Number(quote[key]));

test('card: eight digits, a mistyped or swapped digit is not somebody else\'s card', () => {
  for (let i = 0; i < 500; i += 1) {
    const card = newCardNumber();
    assert.match(card, /^[1-9]\d{7}$/);
    assert.ok(isOrdoCard(card));
    for (let at = 0; at < 8; at += 1) assert.ok(!isOrdoCard(card.slice(0, at) + ((Number(card[at]) + 1 + (i % 9)) % 10) + card.slice(at + 1)));
  }
  assert.equal(cardDigits('4182 0937'), '41820937');
  assert.ok(isOrdoCard('41820937'));
  assert.ok(!isOrdoCard('4182093'));
});

test('notifications: what the guest reads, in both languages', () => {
  const facts = { paid: 1110, earned: 36.5, spent: 290, balance: 186.25, discount: false };
  const text = (language, news, patch) => newsText(language, news, { ...facts, ...patch }).replace(/\u00A0/g, ' ');
  const purchase = { kind: 'purchase', orderId: '1' };
  assert.equal(text('ru', purchase), 'Покупка на 1 110 сом. Списано 290 сом, кешбэк +36,5 сом.');
  assert.equal(text('ru', { ...purchase, level: 7.5 }, { spent: 0 }), 'Покупка на 1 110 сом. Кешбэк +36,5 сом. Теперь ваш кешбэк 7,5%.');
  assert.equal(text('ru', purchase, { spent: 0, earned: 0, discount: true }), 'Покупка на 1 110 сом.');
  assert.equal(text('ru', { kind: 'refund', orderId: '1', amount: 380 }), 'Возврат 380 сом. На карте 186,25 сом.');
  assert.equal(text('ru', { kind: 'refund', orderId: '1', amount: 380 }, { discount: true }), 'Возврат 380 сом.');
  assert.equal(text('ru', { kind: 'bonuses', clientId: '1', amount: -50 }), 'Списано 50 сом. На карте 186,25 сом.');
  assert.equal(text('ru', { kind: 'welcome', clientId: '1', amount: 100 }), 'Дарим 100 сом за знакомство.');
  assert.equal(text('ky', purchase), '1 110 сом сатып алуу. 290 сом жумшалды, кешбэк +36,5 сом.');
});

test('notifications: iPhone gets them from Apple; the address of a phone without the app is dropped', async (t) => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const seen = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; }).on('end', () => {
      seen.push({ headers: request.headers, body: JSON.parse(body) });
      const gone = request.url.endsWith('gone');
      response.writeHead(gone ? 410 : 200).end(gone ? '{"reason":"Unregistered"}' : '');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const keys = { ORDO_APPLE_TEAM_ID: 'TEAM', ORDO_APNS_KEY_ID: 'KEY', ORDO_APNS_URL: `http://127.0.0.1:${server.address().port}`,
    ORDO_APNS_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/\n/g, '\\n') };
  const before = Object.fromEntries(Object.keys(keys).map((key) => [key, process.env[key]]));
  Object.assign(process.env, keys);
  t.after(() => { for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    useSenders(); server.close(); });
  useSenders();
  const dropped = [];
  const device = (token) => ({ token, platform: 'ios', language: 'ru' });
  await tellGuest({
    loyaltyClient: { findUnique: async () => ({ cafeId: 'cafe', balance: new Prisma.Decimal(20), group: { program: 'bonus' }, guest: { devices: [device('here'), device('gone')] } }) },
    loyaltySettings: { findMany: async () => [{ cafeId: 'cafe', displayName: 'Маанай Mood', updatedAt: new Date() }] },
    settings: { findMany: async () => [] }, qrMenuSettings: { findMany: async () => [] },
    loyaltyDevice: { deleteMany: async ({ where }) => { dropped.push(...where.token.in); } },
  }, { kind: 'bonuses', clientId: '1', amount: 20 });
  assert.deepEqual(dropped, ['gone']);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].headers['apns-topic'], 'ordo.plus');
  assert.equal(verify(seen[0].headers.authorization.slice(7), createPublicKey(privateKey), { algorithms: ['ES256'] }).iss, 'TEAM');
  assert.deepEqual(seen[0].body, { aps: { alert: { title: 'Маанай Mood', body: 'Вам начислено 20\u00A0сом. На карте 20\u00A0сом.' }, sound: 'default' },
    body: { kind: 'bonuses', restaurantId: 'cafe' } });
});

test('bonuses: earned from money, spent up to the limit and the balance', () => {
  const check = order([item('a', 120), item('b', 150)]);
  assert.deepEqual(sums(quoteLoyalty(check, bonus(), none)), [0, 0, 135, 13.5, 270, 0]);
  // Bonuses do not earn bonuses: 5 % of the 170 paid with money.
  const spent = quoteLoyalty(check, bonus(), none, 100);
  assert.deepEqual(sums(spent), [0, 100, 135, 8.5, 170, 0]);
  assert.equal(spent.lines.reduce((sum, { taken }) => sum + taken, 0), 10_000);
  assert.equal(spent.lines.reduce((sum, { earned }) => sum + earned, 0), 850);
  assert.equal(Number(quoteLoyalty(check, bonus({ balance: D('20.55') }), none).maxSpend), 20.55);
  assert.equal(Number(quoteLoyalty(check, bonus({ balance: D(-30) }), none).maxSpend), 0);
  assert.throws(() => quoteLoyalty(check, bonus(), none, 135.01), /нельзя/);
  assert.throws(() => quoteLoyalty(check, bonus({ balance: D(0) }), none, 1), /нельзя/);
  assert.deepEqual(sums(quoteLoyalty(check, bonus({ maxBonusPercent: 100 }), none, 270)), [0, 270, 270, 0, 0, 0]);
});

test('bonuses: excluded, cancelled and free dishes stay out; delivery and packaging earn nothing', () => {
  const check = order([item('a', 100), item('b', 200), item('c', 50, { status: 'cancelled' }), item('d', 0)], { deliveryFee: D(80), packagingFee: D(20) });
  const quote = quoteLoyalty(check, bonus({ percent: D(10) }), (id) => id === 'dish-b', 50);
  assert.deepEqual(sums(quote), [0, 50, 50, 5, 350, 0]);
  assert.deepEqual(quote.lines.map(({ item: { id } }) => id), ['a']);
});

test('discount group: whole soms, only the dishes without another discount, no bonuses', () => {
  const check = order([item('a', 255), item('b', 90, { discountAmount: D(10) })]);
  const quote = quoteLoyalty(check, bonus({ program: 'discount', percent: D(10) }), none);
  assert.deepEqual(sums(quote), [26, 0, 0, 0, 319, 0]);
  assert.equal(quote.lines.find(({ item: { id } }) => id === 'b').taken, 0);
  assert.deepEqual(sums(quoteLoyalty(order([item('a', 200)]), bonus({ program: 'discount', percent: D(100) }), none)), [200, 0, 0, 0, 0, 0]);
});

test('a check rounded to whole soms is rounded again after the bonuses', () => {
  const check = order([item('a', '100.70')], { roundOrderTotal: true });
  assert.equal(Number(check.finalAmount), 100);
  assert.deepEqual(sums(quoteLoyalty(check, bonus(), none)), [0, 0, 50.35, 5.03, 100, 0.7]);
  assert.deepEqual(sums(quoteLoyalty(check, bonus(), none, 20)), [0, 20, 50.35, 4.03, 80, 0.7]);
});

test('returns: parts add up to the whole, whatever the order of returning', () => {
  const stored = { a: [100, 1000], b: [7, 0] };
  const at = (a, b) => keptBonuses(stored, [{ id: 'a', quantity: 3, refundedQuantity: a }, { id: 'b', quantity: 1, refundedQuantity: b }]);
  assert.deepEqual(at(0, 0), { earned: 107, spent: 1000 });
  assert.deepEqual(at(1, 0), { earned: 74, spent: 667 });
  assert.deepEqual(at(3, 1), { earned: 0, spent: 0 });
  assert.deepEqual(keptBonuses(null, [{ id: 'a', quantity: 1, refundedQuantity: 0 }]), { earned: 0, spent: 0 });
});

test('sign-in: only a fresh token of Google made out to this app', async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  let loads = 0;
  t.mock.method(globalThis, 'fetch', async () => { loads += 1; return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' }] }); });
  const before = process.env.ORDO_GOOGLE_CLIENT_ID;
  process.env.ORDO_GOOGLE_CLIENT_ID = 'web.apps.googleusercontent.com';
  t.after(() => { if (before === undefined) delete process.env.ORDO_GOOGLE_CLIENT_ID; else process.env.ORDO_GOOGLE_CLIENT_ID = before; });
  const token = (claims = {}, options = {}, key = privateKey) => sign({ email: 'guest@example.com', email_verified: true, ...claims }, key,
    { algorithm: 'RS256', keyid: 'k1', issuer: 'https://accounts.google.com', audience: 'web.apps.googleusercontent.com', subject: '42', expiresIn: '1h', ...options });
  const identity = new GuestIdentity();
  assert.deepEqual(await identity.google(token()), { id: '42', email: 'guest@example.com' });
  assert.equal((await identity.google(token({ email_verified: false }))).email, null);
  for (const bad of [
    token({}, { audience: 'somebody-else' }), token({}, { issuer: 'https://evil.example' }), token({}, { expiresIn: '-1h' }),
    token({}, {}, other.privateKey), token({}, { keyid: 'unknown' }), 'not-a-token',
    sign({ sub: '42' }, 'secret', { algorithm: 'HS256', keyid: 'k1', issuer: 'https://accounts.google.com', audience: 'web.apps.googleusercontent.com' }),
  ]) await assert.rejects(identity.google(bad), { status: 401 });
  // A token for Google is no sign-in with Apple.
  await assert.rejects(identity.apple(token()), { status: 401 });
  assert.ok(loads <= 2, `the keys are kept, loaded ${loads} times`);
  // Without a setting it is the app itself that is waited for, and not anybody at all.
  delete process.env.ORDO_GOOGLE_CLIENT_ID;
  await assert.rejects(identity.google(token()), { status: 401 });
});

test('one phone number — one spelling', () => {
  for (const phone of ['0555 12-34-56', '555123456', '996555123456', '+996 (555) 123 456']) assert.equal(phoneNumber(phone), '+996555123456', phone);
  assert.equal(phoneNumber('+7 701 123 45 67'), '+77011234567');
  assert.equal(phoneNumber(' '), null);
  assert.deepEqual(['0555', '996555', '555'].map(phoneSearch), ['555', '555', '555']);
});

test('what a guest and a cafe type in is cleaned and checked', () => {
  const read = (type, data) => { const dto = plainToInstance(type, data); return { dto, errors: validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }).map(({ property }) => property) }; };
  assert.deepEqual(read(GuestNameDto, { firstName: '  Айбек\u202e \n', lastName: '' }).dto, Object.assign(new GuestNameDto(), { firstName: 'Айбек', lastName: '' }));
  assert.deepEqual(read(GuestNameDto, { firstName: '   ', lastName: 'x' }).errors, ['firstName']);
  const client = { name: 'Асель', groupId: '3b9a6a4e-3d7e-4a59-9a5e-0a8f0f7a1c11' };
  assert.deepEqual(read(LoyaltyClientDto, { ...client, cardNumber: '4182 0937', birthday: '1990-05-31', phone: null }).errors, []);
  assert.deepEqual(read(LoyaltyClientDto, { ...client, cardNumber: 'abc', birthday: '1990-02-31' }).errors.sort(), ['birthday', 'cardNumber']);
  assert.deepEqual(read(LoyaltyClientDto, { ...client, balance: 5 }).errors, ['balance']);
});
