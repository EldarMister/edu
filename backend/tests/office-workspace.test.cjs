require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolvePermissions, officePermissions } = require('../src/common/permissions.ts');
const { projectWorkspaceUser, workspaceAccess } = require('../src/common/workspace-access.ts');
const { assertFinanceTransactionWrite, canViewFinance, officeTransactions } = require('../src/finance/finance-access.ts');
const { canManagePosition } = require('../src/admin/staff-access.ts');

function cashier(office, change = {}) {
  const permissions = resolvePermissions('WAITER', { terminalAccess: true, office, ...change });
  return { id: 'cashier', cafeId: 'cafe', role: 'WAITER', name: 'Касса', phone: '', positionId: 'position', permissions };
}

test('office rights are kept only as known keys and levels of a terminal position', () => {
  const stored = { cashShifts: 'view', transactions: 'full', statistics: 'full', journal: 'view', settings: 'full', menu: 'all' };
  assert.deepEqual(cashier(stored).permissions.office, { cashShifts: 'view', transactions: 'full', statistics: 'view', journal: 'view' });
  assert.equal(resolvePermissions('WAITER', { terminalAccess: false, office: stored }).office, undefined);
  assert.equal(cashier({}).permissions.office, undefined);
  // A partial update keeps the rights it does not mention and clears them when given an empty set.
  const before = cashier({ supplies: 'full' }).permissions;
  assert.deepEqual(resolvePermissions('WAITER', { terminalAccess: true }, before).office, { supplies: 'full' });
  assert.equal(resolvePermissions('WAITER', { terminalAccess: true, office: {} }, before).office, undefined);
});

test('the office workspace exists only for a cashier with office rights', () => {
  assert.equal(workspaceAccess('WAITER', cashier({ supplies: 'view' }).permissions).office, true);
  assert.equal(workspaceAccess('WAITER', cashier(undefined).permissions).office, false);
  assert.equal(workspaceAccess('ADMIN', resolvePermissions('ADMIN', { terminalAccess: true, adminAccess: true, office: { menu: 'full' } })).office, false);
  assert.throws(() => projectWorkspaceUser(cashier(undefined), 'office'), { status: 403 });
  assert.throws(() => projectWorkspaceUser(cashier({ menu: 'view' }), 'admin'), { status: 403 });
});

test('the office projection grants nothing but what the rights name', () => {
  const user = projectWorkspaceUser(cashier({ supplies: 'full', cashShifts: 'view', statistics: 'view' }), 'office');
  assert.equal(user.role, 'ADMIN');
  assert.equal(user.identityRole, 'WAITER');
  assert.equal(user.workspace, 'office');
  const { sections, actions, readOnlySections } = user.permissions;
  assert.deepEqual(Object.keys(sections).filter((key) => sections[key]).sort(), ['statistics', 'warehouse']);
  assert.deepEqual(Object.keys(actions).filter((key) => actions[key]).sort(), ['financeCashShifts', 'warehouseCosts', 'warehouseReceive']);
  assert.deepEqual(readOnlySections, []);
  // The terminal's own section defaults (menu, tables, orders) and cashier actions never reach the panel.
  assert.equal(sections.menu || sections.tables || sections.orders || sections.finance, false);
  assert.equal(actions.acceptOrderPayments || actions.printReceipts || actions.editPermissions || actions.manageStaff, false);
  assert.equal(canViewFinance(user), false);
  // Code that resolves the projected rights again must not bring back administrator defaults.
  assert.deepEqual(resolvePermissions('ADMIN', user.permissions), user.permissions);
});

test('levels: view is read-only, the whole warehouse adds daily operations but never approval or settings', () => {
  const view = officePermissions(cashier({ supplies: 'view', menu: 'view', staff: 'view', tables: 'view' }).permissions);
  assert.deepEqual(view.readOnlySections.sort(), ['menu', 'staff', 'tables', 'warehouse']);
  assert.equal(view.actions.warehouseReceive || view.actions.editMenu || view.actions.manageStaff, false);
  assert.equal(view.actions.warehouseCosts, true);

  const full = officePermissions(cashier({ warehouse: 'full', menu: 'full', staff: 'full' }).permissions);
  assert.deepEqual(full.readOnlySections, []);
  for (const action of ['warehouseReceive', 'warehouseTransfer', 'warehouseWriteoff', 'warehouseCount', 'warehouseRecipes',
    'warehouseProduce', 'warehouseCosts', 'warehouseReports', 'editMenu', 'manageStaff']) assert.equal(full.actions[action], true, action);
  for (const action of ['warehouseApprove', 'warehouseSettings', 'editPermissions', 'refundChecks', 'closeShift', 'exportReports']) {
    assert.equal(full.actions[action], false, action);
  }

  // Supplies with a read-only warehouse: receiving is the only warehouse operation.
  const mixed = officePermissions(cashier({ supplies: 'full', warehouse: 'view' }).permissions);
  assert.deepEqual(mixed.readOnlySections, []);
  assert.equal(mixed.actions.warehouseReceive && mixed.actions.warehouseReports, true);
  assert.equal(mixed.actions.warehouseWriteoff || mixed.actions.warehouseTransfer || mixed.actions.warehouseCount, false);
});

test('transactions in the office need their own right', () => {
  const without = projectWorkspaceUser(cashier({ cashShifts: 'full' }), 'office');
  assert.equal(officeTransactions(without), undefined);
  assert.throws(() => assertFinanceTransactionWrite(without), { status: 403 });
  const viewer = projectWorkspaceUser(cashier({ transactions: 'view' }), 'office');
  assert.equal(officeTransactions(viewer), 'view');
  assert.throws(() => assertFinanceTransactionWrite(viewer), { status: 403 });
  assert.doesNotThrow(() => assertFinanceTransactionWrite(projectWorkspaceUser(cashier({ transactions: 'full' }), 'office')));
  // The terminal itself never posts finance transactions.
  assert.throws(() => assertFinanceTransactionWrite(projectWorkspaceUser(cashier({ transactions: 'full' }), 'terminal')), { status: 403 });
});

test('only the owner assigns positions that open parts of the panel to a cashier', () => {
  const manager = { id: 'manager', cafeId: 'cafe', role: 'ADMIN', name: '', phone: '',
    permissions: resolvePermissions('ADMIN', { actions: { manageStaff: true } }) };
  assert.equal(canManagePosition(manager, { role: 'WAITER', permissions: { terminalAccess: true } }), true);
  assert.equal(canManagePosition(manager, { role: 'WAITER', permissions: { terminalAccess: true, office: { menu: 'view' } } }), false);
  assert.equal(canManagePosition({ ...manager, role: 'OWNER' }, { role: 'WAITER', permissions: { terminalAccess: true, office: { menu: 'view' } } }), true);
});

test('employees\' shifts in the office: start and end them, nothing else of the staff section', () => {
  assert.deepEqual(cashier({ shifts: 'view' }).permissions.office, { shifts: 'full' });
  assert.equal(workspaceAccess('WAITER', cashier({ shifts: 'full' }).permissions).office, true);
  const { sections, actions, readOnlySections } = projectWorkspaceUser(cashier({ shifts: 'full' }), 'office').permissions;
  assert.deepEqual(Object.keys(sections).filter((key) => sections[key]), ['staff']);
  assert.deepEqual(Object.keys(actions).filter((key) => actions[key]), ['closeShift']);
  assert.deepEqual(readOnlySections, []);
  // With the list on view the shifts stay writable, the employees themselves do not.
  const both = projectWorkspaceUser(cashier({ staff: 'view', shifts: 'full' }), 'office').permissions;
  assert.equal(both.readOnlySections.includes('staff'), false);
  assert.equal(both.actions.manageStaff, false);
  assert.equal(both.actions.closeShift, true);
  assert.equal(officePermissions(cashier({ staff: 'full' }).permissions).actions.closeShift, false);
});
