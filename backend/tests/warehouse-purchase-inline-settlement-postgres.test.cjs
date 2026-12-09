require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const { AuditAction } = require('../src/audit/audit.constants.ts');
const { AuditService } = require('../src/audit/audit.service.ts');
const { IngredientsService } = require('../src/warehouse/ingredients.service.ts');
const { PurchasesService } = require('../src/warehouse/purchases.service.ts');
const { PurchaseSettlementService } = require('../src/warehouse/purchase-settlement.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('PostgreSQL: inline supply payments are atomic and retry-safe for new, draft and completed supplies', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Inline settlement ' + randomUUID() } });
  const cafeId = cafe.id;
  const purchases = new PurchasesService(db);
  const settlement = new PurchaseSettlementService(db);
  const ingredients = new IngredientsService(db);
  try {
    await runWithTenant({ cafeId }, async () => {
      const owner = await db.user.create({ data: { cafeId, name: 'Owner', role: 'OWNER', phone: randomUUID(), passwordHash: 'fixture' } });
      const unauthorized = { ...owner, role: 'ADMIN', permissions: { sections: { warehouse: true }, actions: { warehouseReceive: true, warehouseCosts: true } } };
      const flour = await ingredients.create({ name: 'Мука', unit: 'kg' });
      const accounts = await settlement.accounts(owner);
      const bank = accounts.find(({ type }) => type === 'noncash');
      const cash = accounts.find(({ type }) => type === 'cash');
      const item = { ingredientId: flour.id, quantity: 2, unit: 'kg', purchasePrice: 100 };
      const payment = (account, amount) => ({ accountId: account.id, amount });
      const receipt = { requestKey: randomUUID(), complete: true, items: [item], payments: [payment(bank, 40), payment(cash, 25)] };
      const invalid = { id: randomUUID() };
      const entries = (purchaseId) => db.financeEntry.count({ where: { cafeId, purchaseId } });
      const movements = (purchaseId) => db.stockMovement.count({ where: { sourceType: 'purchase', sourceId: purchaseId } });
      const version = (purchase) => ({ expectedUpdatedAt: purchase.updatedAt.toISOString(), paymentRequestKey: randomUUID() });

      await assert.rejects(purchases.create(receipt, unauthorized), { status: 403 });
      await assert.rejects(purchases.create({ ...receipt, complete: false }, owner), { status: 400 });
      await assert.rejects(purchases.create({ ...receipt, payments: [payment(bank, 40), payment(invalid, 25)] }, owner), { status: 404 });
      assert.equal(await db.purchase.count({ where: { requestKey: receipt.requestKey } }), 0);
      assert.equal(await entries(), 0, 'the first payment rolls back with a failure on the second line');
      assert.equal(await movements(), 0, 'the receipt also rolls back');
      assert.equal(Number((await db.ingredient.findUniqueOrThrow({ where: { id: flour.id } })).stock), 0);

      const [first, repeated] = await Promise.all([purchases.create(receipt, owner), purchases.create(receipt, owner)]);
      assert.equal(first.id, repeated.id);
      assert.equal(first.debtAmount, 135);
      assert.equal(first.payments.length, 2);
      assert.equal(await entries(first.id), 2);
      assert.equal(await movements(first.id), 1);
      assert.equal(Number((await db.ingredient.findUniqueOrThrow({ where: { id: flour.id } })).stock), 2000);
      await assert.rejects(purchases.create({ ...receipt, payments: [] }, owner), { status: 409 });
      await assert.rejects(purchases.create({ ...receipt, payments: [payment(bank, 42), payment(cash, 25)] }, owner), { status: 409 });
      assert.equal((await purchases.findOne(first.id)).payments, undefined);

      const bankPayment = first.payments.find(({ accountId }) => accountId === bank.id);
      const booked = { ...version(first), items: [{ ...item, quantity: 3 }], reversePayments: [bankPayment.id], payments: [payment(cash, 35)] };
      await assert.rejects(purchases.update(first.id, { ...booked, payments: [payment(invalid, 35)] }, owner), { status: 404 });
      assert.equal(await movements(first.id), 1, 'stock correction rolls back when replacement payment fails');
      assert.equal(await entries(first.id), 2, 'reversal rolls back when replacement payment fails');
      const corrected = await purchases.update(first.id, booked, owner);
      assert.equal(corrected.totalAmount, 300);
      assert.equal(corrected.debtAmount, 240);
      assert.equal(corrected.paidAmount, 60);
      assert.equal(corrected.payments.find(payment => payment.id === bankPayment.id).reversible, false);
      assert.equal(await movements(first.id), 2);
      assert.equal(await entries(first.id), 4);
      await purchases.update(first.id, booked, owner);
      await assert.rejects(purchases.update(first.id, { ...booked, note: 'Другая правка' }, owner), { status: 409 });
      assert.equal(await entries(first.id), 4);
      assert.equal(await movements(first.id), 2);

      const remove = { ...version(corrected), reversePayments: [corrected.payments.find(({ amount }) => amount === 35).id] };
      const removed = await purchases.update(first.id, remove, owner);
      assert.equal(removed.debtAmount, 275);
      assert.equal(removed.paidAmount, 25);
      assert.equal(await movements(first.id), 2);
      await db.auditLog.updateMany({ where: { cafeId, actionType: AuditAction.PURCHASE_SETTLEMENT_FORM_SAVED },
        data: { createdAt: new Date(Date.now() - 8 * 86400000) } });
      await new AuditService(db).purgeExpiredLogs();
      await purchases.update(first.id, remove, owner);
      await assert.rejects(purchases.update(first.id, { ...remove, paymentRequestKey: randomUUID() }, owner), { status: 409 });
      assert.equal(await entries(first.id), 5);
      assert.equal((await purchases.findOne(first.id)).corrections.length, 1);

      const draft = await purchases.create({ items: [item], complete: false }, owner);
      const final = { ...version(draft), complete: true, payments: [payment(bank, 200)] };
      await assert.rejects(purchases.update(draft.id, { ...final, complete: false }, owner), { status: 400 });
      const completed = await purchases.update(draft.id, final, owner);
      assert.equal(completed.paymentStatus, 'paid');
      assert.equal(completed.debtAmount, 0);
      await purchases.update(draft.id, final, owner);
      assert.equal(await entries(draft.id), 1);
      assert.equal(await movements(draft.id), 1);
      await assert.rejects(purchases.update(draft.id, { ...version(completed), reversePayments: [bankPayment.id] }, owner), { status: 404 });
    });
  } finally {
    await db.cafe.delete({ where: { id: cafeId } }).catch(() => {});
    await db.$disconnect();
  }
});
