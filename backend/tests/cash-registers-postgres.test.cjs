require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { JwtService } = require('@nestjs/jwt');
const { PrismaClient } = require('@prisma/client');
const { AuthService } = require('../src/auth/auth.service.ts');
const { CashRegistersService } = require('../src/cash-registers/cash-registers.module.ts');
const { resolveRegister } = require('../src/cash-registers/cash-registers.ts');
const { CashShiftsService } = require('../src/cash-shifts/cash-shifts.module.ts');
const { recordOrderReceipts } = require('../src/finance/order-receipts.ts');
const { FinanceService } = require('../src/finance/finance.service.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) {
  throw new Error('Only a dedicated local test database is allowed');
}

test('PostgreSQL: two tills keep their own drawers and cash shifts at the same time', { skip: !url }, async () => {
  process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-test-access-secret';
  process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret-test-refresh-secret';
  const db = new PrismaClient({ datasourceUrl: url });
  const cafe = await db.cafe.create({ data: { name: 'Registers ' + randomUUID() } });
  const cafeId = cafe.id;
  try {
    const [owner, cashier] = await Promise.all(['OWNER', 'WAITER'].map((role) => db.user.create({
      data: { cafeId, name: role, phone: randomUUID(), passwordHash: 'fixture', role,
        permissions: { actions: { financeCashShifts: true } } },
    })));
    const ownerUser = { id: owner.id, role: 'OWNER', identityRole: 'OWNER', cafeId, name: 'Owner', permissions: {} };
    const hall = await db.hall.create({ data: { cafeId, name: 'Registers' } });
    const table = await db.table.create({ data: { cafeId, hallId: hall.id, number: 1 } });
    const registers = new CashRegistersService(db, { log: async () => {} });
    const shifts = new CashShiftsService(db, { log: async () => {} }, { emitToWaiter() {}, emitToAdmin() {} });
    const auth = new AuthService(db, new JwtService());

    // A cafe starts with one till on its default cash account.
    const [main] = await registers.list(cafeId);
    assert.equal(main.number, 1);
    assert.equal(main.accountName, 'Касса');

    const { id: barId } = await registers.create(ownerUser, cafeId, { name: 'Бар' });
    const listed = await registers.list(cafeId);
    assert.deepEqual(listed.map(({ number, name }) => [number, name]), [[1, main.name], [2, 'Бар']]);
    assert.equal('login' in listed[1], false);
    const bar = await db.cashRegister.findUniqueOrThrow({ where: { id: barId } });
    const barAccount = await db.financeAccount.findUniqueOrThrow({ where: { id: bar.cashAccountId } });
    assert.deepEqual([barAccount.type, barAccount.isDefault, barAccount.name], ['cash', false, 'Бар']);

    // The till's staff with a PIN are on its lock screen: a waiter account with a cashier right and an administrator.
    // A plain waiter (no cashier right) and the owner never are, even with a PIN left from before.
    const waiterPosition = await db.staffPosition.create({ data: { cafeId, name: 'PIN waiter', role: 'WAITER',
      permissions: { terminalAccess: true, adminAccess: false, actions: { printReceipts: true } } } });
    const plainWaiterPosition = await db.staffPosition.create({ data: { cafeId, name: 'PIN plain waiter', role: 'WAITER',
      permissions: { terminalAccess: true, adminAccess: false, actions: { acceptOrderPayments: true } } } });
    const adminPosition = await db.staffPosition.create({ data: { cafeId, name: 'PIN admin', role: 'ADMIN',
      permissions: { terminalAccess: true, adminAccess: true } } });
    const kitchenPosition = await db.staffPosition.create({ data: { cafeId, name: 'PIN cook', role: 'KITCHEN',
      permissions: { terminalAccess: false, adminAccess: false } } });
    const [waiter, admin] = await Promise.all([['WAITER', waiterPosition], ['ADMIN', adminPosition], ['KITCHEN', kitchenPosition], ['WAITER', plainWaiterPosition]]
      .map(([role, position]) => db.user.create({ data: { cafeId, name: role + ' PIN', phone: randomUUID(), passwordHash: 'fixture',
        role, positionId: position.id, pinHash: 'fixture' } })));
    await db.user.update({ where: { id: owner.id }, data: { pinHash: 'fixture' } });
    assert.deepEqual((await auth['pinStaff'](cafeId)).map(({ id }) => id).sort(), [waiter.id, admin.id].sort());

    // Each till opens its own shift; both stay open at once.
    await shifts.setting(cafeId, true);
    const mainShift = await shifts.open(cafeId, cashier.id, 0);
    const barShift = await shifts.open(cafeId, cashier.id, 0, undefined, barId);
    await assert.rejects(shifts.open(cafeId, cashier.id, 0, undefined, barId), { status: 409 });
    assert.equal(mainShift.registerId, main.id);
    assert.equal(barShift.accountId, barAccount.id);

    async function pay(amount, registerId) {
      const order = await db.order.create({ data: { cafeId, tableId: table.id, orderNumber: randomUUID(), status: 'paid' } });
      await db.payment.create({ data: { cafeId, orderId: order.id, cashierId: cashier.id, method: 'cash', amount } });
      await db.$transaction((tx) => recordOrderReceipts(tx, cafeId, order.id, cashier.id, new Date(), registerId));
      return order;
    }
    await pay(50, barId);
    await pay(20);
    const barState = await shifts.list(cafeId, true, {}, barId);
    assert.equal(barState.current.id, barShift.id);
    assert.equal(barState.current.expectedAmount, 50);
    assert.equal(barState.register.name, 'Бар');
    assert.deepEqual(barState.open.map(({ registerName, expectedAmount }) => [registerName, expectedAmount]).sort(),
      [['Бар', 50], [main.name, 20]].sort());
    assert.equal((await shifts.list(cafeId, true)).current.id, mainShift.id);

    // The drawer of a till stays while the till does.
    const finance = new FinanceService(db, { log: async () => {} });
    await assert.rejects(finance.archiveAccount(ownerUser, barAccount.id), { status: 409 });

    // A till with an open shift cannot go; once closed it can, and a device bound to it falls back to the main till.
    await assert.rejects(registers.remove(ownerUser, cafeId, barId), { status: 409 });
    const open = (await shifts.list(cafeId, true, {}, barId)).current;
    await shifts.close(cafeId, cashier.id, { shiftId: open.id, amount: open.expectedAmount, expectedAmount: open.expectedAmount });
    await registers.remove(ownerUser, cafeId, barId);
    assert.equal((await db.$transaction((tx) => resolveRegister(tx, cafeId, barId))).id, main.id);
    await assert.rejects(registers.remove(ownerUser, cafeId, main.id), { status: 409 });
  } finally {
    await db.auditLog.deleteMany({ where: { cafeId } });
    await db.financeEntry.deleteMany({ where: { cafeId } });
    await db.cashShift.deleteMany({ where: { cafeId } });
    await db.cashRegister.deleteMany({ where: { cafeId } });
    await db.payment.deleteMany({ where: { cafeId } });
    await db.order.deleteMany({ where: { cafeId } });
    await db.hall.deleteMany({ where: { cafeId } });
    await db.user.deleteMany({ where: { cafeId } });
    await db.staffPosition.deleteMany({ where: { cafeId } });
    await db.settings.deleteMany({ where: { cafeId } });
    await db.cafe.delete({ where: { id: cafeId } });
    await db.$disconnect();
  }
});
