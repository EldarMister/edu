const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(name, requireMock = require) {
  const source = fs.readFileSync(path.join(__dirname, '../src/lib', name), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: requireMock });
  return exports;
}
const { getDefaultPermissionsByRole, ...permissionExports } = load('permissions.ts');
const { accessForUser, canOpenWorkspace, homeForUser, workspaceForPath, workspacePermissions, workspaceRole } = load('workspaces.ts',
  (name) => name === './permissions' ? { getDefaultPermissionsByRole, ...permissionExports } : require(name));
const employee = (role, permissions, access) => ({ id: 'employee', name: 'Employee', phone: '+996700111222', role, permissions, access });

test('the administration panel closes the cashier terminal; the terminal alone stays open', () => {
  for (const terminalAccess of [false, true]) for (const adminAccess of [false, true]) {
    const permissions = getDefaultPermissionsByRole('ADMIN');
    permissions.terminalAccess = terminalAccess;
    permissions.adminAccess = adminAccess;
    const user = employee('ADMIN', permissions);
    assert.equal(canOpenWorkspace(user, 'terminal'), terminalAccess && !adminAccess);
    assert.equal(canOpenWorkspace(user, 'admin'), adminAccess);
    assert.equal(canOpenWorkspace(user, 'warehouse'), adminAccess, 'stored warehouse rights alone do not enable administration');
    assert.equal(homeForUser(user), adminAccess ? '/admin' : terminalAccess ? '/waiter' : '/access-denied');
  }
  const revoked = employee('WAITER', undefined, { terminal: false, admin: false, production: null });
  assert.equal(canOpenWorkspace(revoked, 'terminal'), false, 'fresh server access overrides legacy role defaults');
  const both = employee('ADMIN', undefined, { terminal: true, admin: true, production: null });
  assert.equal(canOpenWorkspace(both, 'terminal'), false, 'server access with the panel still keeps the PWA out of the cashier');
  assert.equal(homeForUser(both), '/admin');
  assert.equal(homeForUser(revoked), '/access-denied');
});

test('disabled or read-only administration sections do not disable an authorized terminal', () => {
  const permissions = getDefaultPermissionsByRole('ADMIN');
  permissions.terminalAccess = true;
  permissions.sections.orders = false;
  permissions.sections.menu = false;
  permissions.readOnlySections = ['staff', 'checks'];
  permissions.actions.financeCashShifts = true;
  const user = employee('ADMIN', permissions);
  const stored = JSON.stringify(user);
  const administration = workspacePermissions(user, 'admin');
  const terminal = workspacePermissions(user, 'terminal');
  assert.equal(administration.sections.orders, false);
  assert.ok(administration.readOnlySections.includes('staff'));
  assert.equal(terminal.sections.orders, true);
  assert.equal(terminal.sections.menu, true);
  assert.equal(terminal.sections.tables, true);
  assert.equal(terminal.sections.staff, false);
  assert.equal(terminal.sections.finance, false);
  assert.equal(terminal.actions.editMenu, false);
  assert.equal(terminal.actions.refundChecks, false);
  assert.equal(terminal.actions.financeCashShifts, true);
  assert.equal(terminal.readOnlySections, undefined);
  assert.equal(workspaceRole(user, 'terminal'), 'WAITER');
  assert.equal(JSON.stringify(user), stored, 'switching workspace cannot rewrite the account or its permissions');
});

test('owner terminal projection keeps cashier boundaries and preserves owner identity', () => {
  const user = employee('OWNER');
  assert.deepEqual({ ...accessForUser(user) }, { terminal: false, admin: true, production: null, office: false });
  assert.equal(canOpenWorkspace(user, 'terminal'), false, 'owners work in the administration panel, not the cashier');
  assert.equal(workspaceRole(user, 'admin'), 'OWNER');
  assert.equal(workspaceRole(user, 'terminal'), 'WAITER');
  const terminal = workspacePermissions(user, 'terminal');
  for (const section of ['staff', 'settings', 'warehouse', 'finance', 'checks']) assert.equal(terminal.sections[section], false, section);
  assert.equal(terminal.actions.manageStaff, false);
  assert.equal(terminal.actions.financeCashShifts, true);
  assert.equal(terminal.actions.closeShift, true);
  assert.equal(user.role, 'OWNER');
  assert.equal(homeForUser(user), '/owner');
});

test('legacy sessions retain the original workplace defaults without capability fields', () => {
  const expected = {
    WAITER: { terminal: true, admin: false, production: null, home: '/waiter' },
    ADMIN: { terminal: false, admin: true, production: null, home: '/admin' },
    OWNER: { terminal: false, admin: true, production: null, home: '/owner' },
    KITCHEN: { terminal: false, admin: false, production: 'kitchen', home: '/kitchen' },
    BAR: { terminal: false, admin: false, production: 'bar', home: '/bar' },
  };
  for (const [role, { home, ...access }] of Object.entries(expected)) {
    const legacyPermissions = getDefaultPermissionsByRole(role);
    delete legacyPermissions.terminalAccess;
    delete legacyPermissions.adminAccess;
    for (const permissions of [undefined, legacyPermissions]) {
      const user = employee(role, permissions);
      assert.deepEqual({ ...accessForUser(user) }, { ...access, office: false }, role);
      assert.equal(homeForUser(user), home, role);
    }
  }
});

test('production needs administration access before it can use read-only warehouse permissions', () => {
  for (const role of ['KITCHEN', 'BAR']) {
    const permissions = getDefaultPermissionsByRole(role);
    permissions.sections.warehouse = true;
    permissions.readOnlySections = ['warehouse'];
    permissions.actions.warehouseReceive = true;
    permissions.actions.warehouseCosts = true;
    permissions.actions.financeCashShifts = true;
    const user = employee(role, permissions);
    assert.equal(canOpenWorkspace(user, 'admin'), false);
    assert.equal(canOpenWorkspace(user, 'terminal'), false);
    assert.equal(canOpenWorkspace(user, 'warehouse'), false);
    assert.equal(canOpenWorkspace(user, role === 'BAR' ? 'kitchen' : 'bar'), false);
    assert.equal(workspacePermissions(user, 'production').sections.warehouse, false);
    assert.equal(workspacePermissions(user, 'production').actions.warehouseCosts, false);

    const authorized = employee(role, { ...permissions, adminAccess: true });
    assert.equal(canOpenWorkspace(authorized, 'warehouse'), true);
    const production = workspacePermissions(authorized, 'production');
    assert.equal(production.sections.orders, true);
    assert.equal(production.sections.warehouse, true);
    assert.deepEqual(Array.from(production.readOnlySections), ['warehouse']);
    assert.equal(production.actions.warehouseReceive, false);
    assert.equal(production.actions.warehouseCosts, true);
    assert.equal(production.actions.financeCashShifts, false);
    assert.equal(production.sections.staff, false);
    assert.equal(workspaceRole(user, 'production'), role);
  }
});

test('request workspace follows the selected interface for mixed and production accounts', () => {
  const mixed = employee('ADMIN', { ...getDefaultPermissionsByRole('ADMIN'), terminalAccess: true });
  assert.equal(workspaceForPath('/waiter/history', mixed), 'terminal');
  assert.equal(workspaceForPath('/admin/staff', mixed), 'admin');
  assert.equal(workspaceForPath('/kitchen', mixed), 'admin');
  assert.equal(workspaceForPath('/warehouse', mixed), 'admin');
  const production = employee('BAR', { ...getDefaultPermissionsByRole('BAR'), adminAccess: true, terminalAccess: true });
  assert.equal(workspaceForPath('/bar', production), 'production');
  assert.equal(workspaceForPath('/warehouse/recipes', production), 'production');
  assert.equal(workspaceForPath('/admin/menu', production), 'admin');
  assert.equal(workspaceForPath('/waiter', production), 'terminal');
});

test('the cash desk back office opens only what the position names, and only for a cashier', () => {
  const { officePermissions, resolvePermissions } = permissionExports;
  const cashier = (office) => employee('WAITER', { terminalAccess: true, office });
  const user = cashier({ supplies: 'full', cashShifts: 'view', statistics: 'full', settings: 'full' });
  assert.equal(workspaceForPath('/office', user), 'office');
  assert.equal(canOpenWorkspace(user, 'office'), true);
  assert.equal(canOpenWorkspace(user, 'admin'), false);
  assert.equal(canOpenWorkspace(cashier(undefined), 'office'), false);
  assert.equal(homeForUser(user), '/waiter', 'the terminal stays the home of a cashier');
  assert.equal(workspaceRole(user, 'office'), 'ADMIN');

  const { sections, actions, office, readOnlySections } = workspacePermissions(user, 'office');
  assert.deepEqual({ ...office }, { supplies: 'full', cashShifts: 'view', statistics: 'view' }, 'unknown parts are dropped, reports are read-only');
  assert.deepEqual(Object.keys(sections).filter((key) => sections[key]).sort(), ['statistics', 'warehouse']);
  assert.deepEqual(Object.keys(actions).filter((key) => actions[key]).sort(), ['financeCashShifts', 'warehouseCosts', 'warehouseReceive']);
  assert.deepEqual([...readOnlySections], []);
  assert.equal(workspacePermissions(user, 'terminal').office, undefined, 'the terminal itself is unchanged');

  const view = officePermissions(resolvePermissions('WAITER', { terminalAccess: true, office: { warehouse: 'view', menu: 'view' } }));
  assert.deepEqual([...view.readOnlySections].sort(), ['menu', 'warehouse']);
  assert.equal(view.actions.warehouseReceive || view.actions.editMenu, false);

  const manager = employee('ADMIN', { terminalAccess: true, adminAccess: true, office: { menu: 'full' } });
  assert.equal(canOpenWorkspace(manager, 'office'), false, 'the panel itself replaces the back office');
  assert.equal(resolvePermissions('WAITER', { terminalAccess: false, office: { menu: 'full' } }).office, undefined);
});

test('the print station works in the workspace of its employee: the panel for administrators, the till for cashiers', () => {
  const cashier = employee('WAITER', { terminalAccess: true, actions: { printReceipts: true } });
  const manager = employee('ADMIN', { terminalAccess: true, adminAccess: true });
  const owner = employee('OWNER');
  assert.equal(workspaceForPath('/print-station', cashier), 'terminal');
  assert.equal(workspaceForPath('/print-station', manager), 'admin');
  assert.equal(workspaceForPath('/print-station', owner), 'admin');
  assert.equal(workspacePermissions(cashier, 'terminal').actions.printReceipts, true, 'the cashier keeps the right to print requests there');
  assert.equal(workspaceForPath('/print-station', null), 'admin', 'before signing in the address alone decides nothing');
});
