const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, modules = {}) {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(source, { module, exports: module.exports, require(name) {
    if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`);
    return modules[name];
  } });
  return module.exports;
}
const plain = value => JSON.parse(JSON.stringify(value));
const permissions = load('src/lib/permissions.ts');
const { positionAccessParts } = load('src/screens/admin/position-permissions.ts', { '@/lib/permissions': permissions });
const { resolvePermissions, OFFICE_KEYS, OFFICE_LABELS } = permissions;

test('the register back office has the ten parts of the PWA', () => {
  assert.deepEqual(plain(OFFICE_KEYS), ['cashShifts', 'transactions', 'supplies', 'warehouse', 'menu', 'tables', 'staff', 'shifts', 'statistics', 'journal']);
  assert.equal(OFFICE_LABELS.shifts, 'Смены сотрудников');
  assert.equal(OFFICE_LABELS.warehouse, 'Склад целиком');
  assert.equal(OFFICE_LABELS.journal, 'Журнал действий');
});

test('a position keeps its back-office rights and the cashier mark through the phone', () => {
  const stored = { terminalAccess: true, adminAccess: false, cashier: true,
    office: { cashShifts: 'full', supplies: 'view', statistics: 'full', unknown: 'full', menu: 'edit' } };
  const resolved = resolvePermissions('WAITER', stored);
  // Reports are view-only; unknown parts and levels are dropped.
  assert.deepEqual(plain(resolved.office), { cashShifts: 'full', supplies: 'view', statistics: 'view' });
  assert.equal(resolved.cashier, true);
});

test('the cashier mark follows the stored answer, or the back office when it was never asked', () => {
  const terminal = { terminalAccess: true, adminAccess: false };
  assert.equal(resolvePermissions('WAITER', { ...terminal, office: { menu: 'view' } }).cashier, true);
  assert.equal(resolvePermissions('WAITER', { ...terminal, cashier: false, office: { menu: 'view' } }).cashier, false);
  assert.equal(resolvePermissions('WAITER', terminal).cashier, undefined);
  // A position with the admin panel, or without the register, is never a cashier's and has no back office of the register.
  const admin = resolvePermissions('ADMIN', { terminalAccess: true, adminAccess: true, cashier: true, office: { menu: 'full' } });
  assert.equal(admin.cashier, undefined);
  const noRegister = resolvePermissions('ADMIN', { terminalAccess: false, adminAccess: true, cashier: true, office: { menu: 'full' } });
  assert.equal(noRegister.cashier, undefined);
  assert.equal(noRegister.office, undefined);
});

test('the position summary names the till and the back-office parts as the PWA does', () => {
  const parts = plain(positionAccessParts('WAITER', { terminalAccess: true, adminAccess: false, cashier: true,
    office: { cashShifts: 'full', supplies: 'view', statistics: 'view' } }));
  // The «Должность кассира» mark no longer exists for the user (dev 80a7e054): every till position is «Касса».
  assert.equal(parts[0], 'Касса');
  assert.ok(parts.includes('Кассовые смены в кассе'));
  assert.ok(parts.includes('Поставки в кассе (просмотр)'));
  // A report has no other level, so «(просмотр)» is not repeated.
  assert.ok(parts.includes('Статистика в кассе'));
  assert.equal(plain(positionAccessParts('WAITER', { terminalAccess: true, adminAccess: false }))[0], 'Касса');
});
