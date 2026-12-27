require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { getDefaultPermissionsByRole } = require('../src/common/permissions.ts');
const { PaymentsService } = require('../src/payments/payments.service.ts');
const { ReceiptPrintsService } = require('../src/receipt-prints/receipt-prints.service.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('PostgreSQL: a waiter\'s print request goes to the till and to nobody else', { skip: !url }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Print requests QA ' + randomUUID() } });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const makeUser = (name, role = 'WAITER') => db.user.create({ data: { role, phone: randomUUID(), name, passwordHash: 'fixture' } });
      const [waiter, cashier, owner] = [await makeUser('Айбек'), await makeUser('Кассир'), await makeUser('Владелец', 'OWNER')];
      const as = (user, registerId) => ({ ...user, role: 'WAITER', identityRole: user.role, registerId, permissions: getDefaultPermissionsByRole('WAITER') });
      const told = [], pushed = [];
      const events = new Proxy({}, { get: (_, scope) => (...args) => told.push({ scope, args }) });
      const push = new Proxy({}, { get: (_, whom) => async (...args) => { pushed.push({ whom, args }); } });
      const settings = new SettingsService(db, { log: async () => {} }, events);
      const prints = new ReceiptPrintsService(db, events, { fiscalizeOrder: async () => null }, push, new PaymentsService(db, {}, settings), settings);
      await settings.ensure();
      const [first, second] = [await db.cashRegister.create({ data: { number: 1, name: 'Касса 1' } }), await db.cashRegister.create({ data: { number: 2, name: 'Касса 2' } })];
      const hall = await db.hall.create({ data: { name: 'Зал' } });
      let number = 0;
      const served = async () => {
        const table = await db.table.create({ data: { hallId: hall.id, number: ++number } });
        return db.order.create({ data: { orderNumber: 'ORD-' + number, tableId: table.id, waiterId: waiter.id, status: 'served', totalAmount: 100, finalAmount: 100 } });
      };
      const ask = (order) => prints.create(as(waiter), order.id, 'preliminary');
      const waiting = async (actor) => (await prints.listPending(actor.id, true)).map(({ id, status }) => [id, status]);

      await t.test('the tills hear of it with the words to say, administrators get no push', async () => {
        const request = await ask(await served());
        const [created] = told.filter(({ args }) => args[0] === 'receipt_print_request_created');
        assert.equal(created.scope, 'emitToReceiptPrinters');
        assert.equal(created.args[1].voice.text, 'Заявка на печать счёта. Стол номер один. Айбек.');
        assert.equal((await prints.listPending(cashier.id, true))[0].voice.text, created.args[1].voice.text);
        assert.deepEqual(pushed, []);
        await prints.reject(as(cashier), request.id);
        assert.match(pushed[0].args[1].body, /^Касса отклонила печать счёта/);
        assert.ok(!JSON.stringify([told, pushed]).includes('дминистратор'));
      });

      await t.test('the owner turns automatic printing on at the till they stand at, the cashier may not', async () => {
        assert.deepEqual((await prints.station(as(cashier))).register, null);
        assert.equal((await prints.station(as(cashier))).till.id, first.id, 'a device without a till works at the main one');
        await assert.rejects(prints.setAutomatic(as(cashier, second.id), true), { status: 403 });
        const on = await prints.setAutomatic(as(owner, second.id), true);
        assert.deepEqual([on.register.id, on.till.id], [second.id, second.id]);
        const elsewhere = await prints.station(as(cashier));
        assert.deepEqual([elsewhere.register.id, elsewhere.till.id], [second.id, first.id]);
        assert.equal((await prints.setAutomatic(as(owner, second.id), false)).register, null);
        await prints.setAutomatic(as(owner), true);
      });

      await t.test('what did not come out of the printer waits again, only its taker may give it back', async () => {
        const request = await ask(await served());
        assert.deepEqual((await prints.station(as(cashier))).requests.map(({ id }) => id), [request.id]);
        await prints.approve(as(cashier), request.id);
        assert.deepEqual((await prints.station(as(cashier))).requests, []);
        assert.deepEqual(await waiting(owner), []);
        await assert.rejects(prints.release(as(owner), request.id), { status: 400 });
        told.length = 0;
        assert.equal((await prints.release(as(cashier), request.id)).status, 'pending');
        assert.deepEqual(told.map(({ scope, args }) => [scope, args[0]]), [['emitToReceiptPrinters', 'receipt_print_request_created']]);
        assert.deepEqual(await waiting(owner), [[request.id, 'pending']]);
        await assert.rejects(prints.release(as(cashier), request.id), { status: 400 });
        await prints.approve(as(owner), request.id);
        await prints.markPrinted(as(owner), request.id);
        await assert.rejects(prints.release(as(owner), request.id), { status: 400 });
      });

      await t.test('a request lost by the till that took it starts anew when the waiter asks again', async () => {
        const order = await served();
        const request = await ask(order);
        await prints.approve(as(cashier), request.id);
        assert.deepEqual([(await ask(order)).id, (await ask(order)).status], [request.id, 'approved'], 'it is being printed');
        await db.receiptPrintRequest.update({ where: { id: request.id }, data: { decidedAt: new Date(Date.now() - 4 * 60_000), createdAt: new Date(Date.now() - 40 * 60_000) } });
        told.length = 0;
        const again = await ask(order);
        assert.deepEqual([again.id, again.status, again.decidedById], [request.id, 'pending', null]);
        assert.equal(told.length, 1);
        assert.deepEqual((await prints.station(as(cashier))).requests.map(({ id }) => id), [request.id]);
      });
    });
  } finally {
    const where = { cafeId: cafe.id };
    await db.receiptPrintRequest.deleteMany({ where });
    await db.order.deleteMany({ where });
    await db.table.deleteMany({ where });
    await db.hall.deleteMany({ where });
    await db.settings.deleteMany({ where });
    await db.cashRegister.deleteMany({ where });
    await db.user.deleteMany({ where });
    await db.cafe.delete({ where: { id: cafe.id } });
    await db.$disconnect();
  }
});
