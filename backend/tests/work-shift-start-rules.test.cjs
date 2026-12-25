require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { randomInt, randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { PrismaClient } = require('@prisma/client');
const { StaffService } = require('../src/admin/staff.service.ts');
const { PositionsController } = require('../src/admin/positions.controller.ts');
const { SettingsService } = require('../src/settings/settings.service.ts');
const { getDefaultPermissionsByRole, officePermissions, resolvePermissions, resolveUserPermissions } = require('../src/common/permissions.ts');
const { runWithTenant, tenantPrismaMiddleware } = require('../src/tenant/tenant-context.ts');
const {
  WaiterShiftsService, assertNearCafe, shiftNeedsApproval, WORK_SHIFT_LOCATION_REQUIRED, WORK_SHIFT_TOO_FAR,
} = require('../src/waiter-shifts/waiter-shifts.service.ts');

const databaseUrl = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (databaseUrl && (!['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)
  || !new URL(databaseUrl).pathname.includes('test'))) throw new Error('Only a dedicated local test database is allowed');

// A point in central Bishkek and two others: ~110 m north and ~5.5 km north.
const CAFE = { qrGeoLat: 42.8746, qrGeoLng: 74.6122 };
const NEAR = { latitude: 42.8756, longitude: 74.6122 };
const FAR = { latitude: 42.9246, longitude: 74.6122 };
const rules = (overrides = {}) => ({ workShiftApprovalRequired: false, workShiftGeoEnabled: true, workShiftGeoRadius: 150, ...CAFE, ...overrides });
const code = (fn) => { try { fn(); } catch (error) { return error.getResponse().code; } return null; };

test('a position keeps its own way of starting a shift, and «default» returns it to the common setting', () => {
  const base = getDefaultPermissionsByRole('WAITER');
  assert.equal(base.workShiftStart, undefined, 'existing positions follow the common setting');
  assert.equal(resolvePermissions('WAITER', { workShiftStart: 'self' }).workShiftStart, 'self');
  assert.equal(resolvePermissions('KITCHEN', { workShiftStart: 'approval' }).workShiftStart, 'approval');
  assert.equal(resolvePermissions('WAITER', { workShiftStart: 'always' }).workShiftStart, undefined, 'unknown values are dropped');
  const saved = resolvePermissions('WAITER', { workShiftStart: 'self' });
  assert.equal(resolvePermissions('WAITER', {}, saved).workShiftStart, 'self', 'a partial edit keeps the answer');
  assert.equal(resolvePermissions('WAITER', { workShiftStart: 'default' }, saved).workShiftStart, undefined);
  assert.equal(officePermissions({ ...saved, office: { cashShifts: 'view' } }).workShiftStart, 'self', 'the cash desk back office keeps it');
  const user = { role: 'BAR', position: { role: 'BAR', permissions: { workShiftStart: 'approval' } } };
  assert.equal(resolveUserPermissions(user).workShiftStart, 'approval');
});

test('the position answer wins over the common approval setting', () => {
  const plain = getDefaultPermissionsByRole('WAITER');
  assert.equal(shiftNeedsApproval(plain, { workShiftApprovalRequired: true }), true);
  assert.equal(shiftNeedsApproval(plain, { workShiftApprovalRequired: false }), false);
  assert.equal(shiftNeedsApproval(plain, null), false);
  assert.equal(shiftNeedsApproval({ ...plain, workShiftStart: 'self' }, { workShiftApprovalRequired: true }), false);
  assert.equal(shiftNeedsApproval({ ...plain, workShiftStart: 'approval' }, { workShiftApprovalRequired: false }), true);
  assert.equal(shiftNeedsApproval({ ...plain, workShiftStart: 'approval' }, null), true);
});

test('the location check refuses a start without a location or away from the cafe', () => {
  assert.doesNotThrow(() => assertNearCafe(null, undefined), 'no settings row — no check');
  assert.doesNotThrow(() => assertNearCafe(rules({ workShiftGeoEnabled: false }), undefined), 'off by default');
  assert.doesNotThrow(() => assertNearCafe(rules({ qrGeoLat: null }), undefined), 'nothing to compare with');
  assert.equal(code(() => assertNearCafe(rules(), undefined)), WORK_SHIFT_LOCATION_REQUIRED);
  assert.equal(code(() => assertNearCafe(rules(), { latitude: Number.NaN, longitude: 74 })), WORK_SHIFT_LOCATION_REQUIRED);
  assert.doesNotThrow(() => assertNearCafe(rules(), NEAR));
  assert.equal(code(() => assertNearCafe(rules({ workShiftGeoRadius: 100 }), NEAR)), WORK_SHIFT_TOO_FAR);
  assert.throws(() => assertNearCafe(rules(), FAR), (error) => {
    assert.equal(error.getStatus(), 400);
    assert.equal(error.getResponse().code, WORK_SHIFT_TOO_FAR);
    assert.match(error.getResponse().message, /примерно в 5,6 км от заведения.*не дальше 150 м/);
    return true;
  });
});

test('PostgreSQL: starting a shift follows the position rule and the location check on the server', { skip: !databaseUrl }, async (t) => {
  const db = new PrismaClient({ datasourceUrl: databaseUrl });
  db.$use(tenantPrismaMiddleware);
  const cafe = await db.cafe.create({ data: { name: 'Shift start rules ' + randomUUID() } });
  const audit = { log: async () => {} };
  const events = { emitToWaiter: () => {}, emitToAdmin: () => {}, emitBroadcast: () => {} };
  const pushes = [];
  const shifts = new WaiterShiftsService(db, events, { notifyUser: async (id, message) => { pushes.push({ id, message }); } });
  const staff = new StaffService(db, audit, events);
  const positions = new PositionsController(db, audit);
  const input = (positionId) => ({ name: 'Сотрудник', positionId, phone: '+996' + randomInt(100000000, 999999999), password: 'test-password' });
  try {
    await runWithTenant({ cafeId: cafe.id }, async () => {
      const owner = await db.user.create({ data: { name: 'Owner', role: 'OWNER', phone: randomUUID(), passwordHash: 'fixture' } });
      const ownerActor = { ...owner, cafeId: cafe.id, permissions: getDefaultPermissionsByRole('OWNER') };
      const settings = new SettingsService(db, { log: async () => {} }, events);
      await settings.ensure();
      const setRules = (data) => db.settings.update({ where: { cafeId: cafe.id }, data });
      const position = async (name, role, workShiftStart) => {
        const created = await positions.create(ownerActor, { name, role, permissions: workShiftStart ? { workShiftStart } : {} });
        return { position: created, employee: await staff.create(input(created.id), ownerActor) };
      };
      const cook = await position('Повар сам', 'KITCHEN', 'self');
      const waiter = await position('Официант по общей', 'WAITER');
      const bartender = await position('Бармен с подтверждением', 'BAR', 'approval');
      const close = async (id) => {
        const active = await shifts.current(id);
        if (active) await db.waiterShift.update({ where: { id: active.id }, data: { status: 'closed', endedAt: new Date() } });
        await db.workShiftRequest.deleteMany({ where: { userId: id } });
      };

      await t.test('positions store their answer, and saving «default» clears it', async () => {
        assert.equal(cook.position.permissions.workShiftStart, 'self');
        assert.equal(waiter.position.permissions.workShiftStart, undefined);
        const kept = await positions.update(ownerActor, cook.position.id, { name: cook.position.name, permissions: { sections: {} } });
        assert.equal(kept.permissions.workShiftStart, 'self');
        const cleared = await positions.update(ownerActor, cook.position.id, { name: cook.position.name, permissions: { workShiftStart: 'default' } });
        assert.equal(cleared.permissions.workShiftStart, undefined);
        const stored = await db.staffPosition.findUniqueOrThrow({ where: { id: cook.position.id } });
        assert.equal('workShiftStart' in stored.permissions, false, '«default» is not stored');
        await positions.update(ownerActor, cook.position.id, { name: cook.position.name, permissions: { workShiftStart: 'self' } });
      });

      await t.test('with approval required for everyone, a «self» position starts at once and the others send a request', async () => {
        await setRules({ workShiftApprovalRequired: true });
        const started = await shifts.startStaff(cook.employee.id, true);
        assert.equal(started.status, 'active');
        assert.equal(await shifts.startStaff(waiter.employee.id, true), null);
        assert.equal((await shifts.requestState(waiter.employee.id)).status, 'pending');
        assert.equal(await shifts.startStaff(bartender.employee.id, true), null);
        assert.ok(pushes.some(({ message }) => message.title === 'Заявка на начало смены'));
        for (const { employee } of [cook, waiter, bartender]) await close(employee.id);
      });

      await t.test('without the common approval, only an «approval» position waits for a manager', async () => {
        await setRules({ workShiftApprovalRequired: false });
        assert.equal((await shifts.startStaff(waiter.employee.id, true)).status, 'active');
        await assert.rejects(shifts.startStaff(bartender.employee.id), /Ожидайте подтверждения/);
        assert.equal((await shifts.requestState(bartender.employee.id)).status, 'pending');
        const request = (await shifts.manageList(cafe.id)).find(({ id }) => id === bartender.employee.id).request;
        assert.equal((await shifts.startManaged(ownerActor, bartender.employee.id, request.id)).status, 'active');
        for (const { employee } of [waiter, bartender]) await close(employee.id);
      });

      await t.test('a request left from before stops showing once the position starts on its own', async () => {
        await setRules({ workShiftApprovalRequired: true });
        assert.equal(await shifts.startStaff(waiter.employee.id, true), null);
        await positions.update(ownerActor, waiter.position.id, { name: waiter.position.name, permissions: { workShiftStart: 'self' } });
        assert.equal(await shifts.requestState(waiter.employee.id), null);
        assert.equal((await shifts.startStaff(waiter.employee.id, true)).status, 'active');
        assert.equal(await db.workShiftRequest.count({ where: { userId: waiter.employee.id } }), 0);
        await close(waiter.employee.id);
        await positions.update(ownerActor, waiter.position.id, { name: waiter.position.name, permissions: { workShiftStart: 'default' } });
        await setRules({ workShiftApprovalRequired: false });
      });

      await t.test('settings refuse the location check without the cafe coordinates', async () => {
        await assert.rejects(settings.update({ workShiftGeoEnabled: true }, ownerActor), /координаты заведения/);
        const saved = await settings.update({ workShiftGeoEnabled: true, workShiftGeoRadius: 150, ...CAFE }, ownerActor);
        assert.equal(saved.workShiftGeoEnabled, true);
        assert.equal(saved.workShiftGeoRadius, 150);
        await assert.rejects(settings.update({ qrGeoLat: null }, ownerActor), /координаты заведения/,
          'the coordinates cannot be cleared while the check is on');
      });

      await t.test('the server refuses a start without a location or away from the cafe, and lets a near one through', async () => {
        await assert.rejects(shifts.startStaff(cook.employee.id, true), (error) => error.getResponse().code === WORK_SHIFT_LOCATION_REQUIRED);
        await assert.rejects(shifts.startStaff(cook.employee.id, true, FAR), (error) => error.getResponse().code === WORK_SHIFT_TOO_FAR);
        await assert.rejects(shifts.start(waiter.employee.id, ['WAITER'], { allowPending: true, location: FAR }), { status: 400 },
          'the cash desk route is checked the same way');
        assert.equal(await shifts.current(cook.employee.id), null);
        assert.equal((await shifts.startStaff(cook.employee.id, true, NEAR)).status, 'active');
        await close(cook.employee.id);
      });

      await t.test('a far request is not even sent, and a manager may open a shift from anywhere', async () => {
        await setRules({ workShiftApprovalRequired: true });
        await assert.rejects(shifts.startStaff(waiter.employee.id, true, FAR), { status: 400 });
        assert.equal(await db.workShiftRequest.count({ where: { userId: waiter.employee.id } }), 0);
        assert.equal(await shifts.startStaff(waiter.employee.id, true, NEAR), null, 'a near employee still waits for approval');
        const request = (await shifts.manageList(cafe.id)).find(({ id }) => id === waiter.employee.id).request;
        assert.equal((await shifts.startManaged(ownerActor, waiter.employee.id, request.id)).status, 'active');
        await close(waiter.employee.id);
        assert.equal((await shifts.startManaged(ownerActor, bartender.employee.id)).status, 'active');
        await close(bartender.employee.id);
      });
    });
  } finally {
    await db.cafe.delete({ where: { id: cafe.id } }).catch(() => {});
    await db.$disconnect();
  }
});
