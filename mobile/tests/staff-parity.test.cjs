const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, modules = {}) {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { exports: module.exports, module, Intl, Date, require: (name) => {
    if (!(name in modules)) throw new Error('unexpected import ' + name);
    return modules[name];
  } });
  return module.exports;
}

const plain = (text) => String(text).replace(/\s/g, ' ');
const warehouseTiming = load('utils/warehouseTiming.ts');
const format = { money: (value) => `${value} с`, displayOrderNumber: (value) => value.replace(/^(\D*)0+(\d+)$/, '$1$2') };

test('phone input keeps +996 / +7 codes and validates account phones like the PWA', () => {
  const stub = {};
  const phone = load('components/PhoneInput.tsx', {
    react: { createElement: () => null, useState: (value) => [value, () => {}] },
    'react-native': { StyleSheet: { create: (styles) => styles } },
    '@/components/themed': stub, '@/components/Select': stub, '@/components/typography': stub,
    '@/theme': { colors: {}, radius: {} },
  });
  assert.equal(phone.ACCOUNT_PHONE_ERROR, 'Введите 9 цифр после +996 или 10 цифр после +7.');
  assert.equal(phone.isAccountPhone('+996555123456'), true);
  assert.equal(phone.isAccountPhone('+79123456789'), true);
  assert.equal(phone.isAccountPhone('+99655512345'), false);
  assert.equal(phone.isAccountPhone('555123456'), false);
  assert.deepEqual({ ...phone.splitPhone('+996 (555) 12-34-56') }, { code: '+996', number: '555123456' });
  assert.deepEqual({ ...phone.splitPhone('89123456789') }, { code: '+7', number: '9123456789' });
  assert.deepEqual({ ...phone.splitPhone('0555123456') }, { code: '+996', number: '555123456' });
  assert.equal(phone.nextPhoneValue('555 12', '+996'), '+99655512');
  assert.equal(phone.nextPhoneValue('912', '+7'), '+7912');
  assert.equal(phone.nextPhoneValue('55a', '+996'), null);
  assert.equal(phone.nextPhoneValue('+79123456789', '+996'), '+79123456789');
});

test('staff shift labels, durations and Bishkek edit times follow the PWA staff page', () => {
  const staff = load('screens/admin/staff-format.ts', { '@/utils/warehouseTiming': warehouseTiming });
  assert.equal(staff.durationLabel(45), '0 ч 45 мин');
  assert.equal(staff.durationLabel(545), '9 ч 5 мин');
  assert.equal(staff.shiftLabel({ shiftStart: null, shiftEnd: null, durationMin: null }), '—');
  assert.equal(staff.shiftLabel({ shiftStart: '2026-11-21T03:00:00Z', shiftEnd: '2026-11-21T12:05:00Z', durationMin: 545 }), '09:00 — 18:05 (9 ч 5 мин)');
  assert.equal(staff.shiftLabel({ shiftStart: '2026-11-21T03:00:00Z', shiftEnd: null, durationMin: null, shiftOpen: true }), '09:00 — … (в смене)');
  assert.equal(staff.shiftStatusLabel('unclosed'), 'Не закрыта');
  assert.equal(staff.shiftTimeIso('2026-11-21T09:30'), '2026-11-21T03:30:00.000Z');
  assert.equal(staff.shiftTimeIso('2026-11-21T25:30'), undefined);
  assert.equal(staff.shiftTimeIso(''), undefined);
});

test('position access summary lists the PWA access parts', () => {
  const permissions = load('lib/permissions.ts', {});
  const summary = load('screens/admin/position-permissions.ts', { '@/lib/permissions': permissions });
  assert.equal(summary.positionAccessSummary('OWNER'), 'Полный доступ');
  const kitchen = permissions.getDefaultPermissionsByRole('KITCHEN');
  kitchen.terminalAccess = false;
  kitchen.adminAccess = false;
  assert.equal(summary.positionAccessSummary('KITCHEN', kitchen), 'Экран кухни');
  const none = permissions.getDefaultPermissionsByRole('ADMIN');
  none.terminalAccess = false;
  none.adminAccess = false;
  assert.equal(summary.positionAccessSummary('ADMIN', none), 'Доступ не назначен');
  assert.equal(summary.POSITION_SECTIONS.includes('paymentReconciliation'), false);
  assert.equal(summary.SECTION_HELP.finance, 'Счета, движение денег, кассовые смены и зарплата.');
});

test('waiter report columns, totals and CSV follow the dev PWA report', () => {
  const report = load('screens/admin/waiter-orders-report.ts', { '@/utils/format': format });
  assert.deepEqual([...report.resolveWaiterReportColumns(['dishName', 'servedAt', 'unknown'])], ['dishName', 'paidAt']);
  assert.equal(report.resolveWaiterReportColumns([]).length, 10);
  const rows = [
    { id: '1', orderNumber: '0007', waiterName: 'Айбек', orderedAt: '2026-11-21T03:00:00Z', paidAt: '2026-11-21T03:30:00Z', tableNumber: 2,
      dishName: 'Плов', categoryName: 'Горячее', quantity: 2, unitPrice: 250.5, amount: 501 },
    { id: '2', orderNumber: '0008', waiterName: 'Айбек', orderedAt: '2026-11-21T04:00:00Z', paidAt: '2026-11-21T04:10:00Z', tableNumber: 3,
      dishName: 'Чай', categoryName: 'Напитки', quantity: 3, unitPrice: 50, amount: 150 },
  ];
  const categories = report.waiterReportCategories(rows);
  assert.equal(JSON.stringify(categories.map(({ name, quantity }) => [name, quantity])), JSON.stringify([['Напитки', 3], ['Горячее', 2]]));
  const csv = report.waiterReportOutput({ view: 'orders', columns: ['dishName', 'orderNumber', 'paidAt', 'quantity', 'amount'], rows, categories,
    summary: { ordersCount: 2, dishesCount: 5, amount: 651 }, format: 'csv' });
  assert.deepEqual([...csv.headings], ['Блюдо', '№ заказа', 'Время оплаты', 'Кол-во', 'Сумма']);
  assert.equal(plain(csv.rows[0][2]), '21.11.2026, 09:30');
  assert.deepEqual([...csv.rows[0]].filter((_, index) => index !== 2), ['Плов', '7', '2', '501,00']);
  assert.deepEqual([...csv.rows[2]], ['Итого', '', '', '5', '651,00']);
  const dishes = report.waiterReportOutput({ view: 'dishes', columns: [], rows, categories, summary: { ordersCount: 2, dishesCount: 5, amount: 651 }, format: 'print' });
  assert.deepEqual([...dishes.headings], ['Категория', 'Блюдо', 'Кол-во', 'Сумма']);
  assert.deepEqual([...dishes.rows.at(-1)], ['Итого', '', '5', '651 с']);
  assert.equal(report.reportCsv(['A'], [['=1+1'], ['-150,00 с'], ['a"b']]), '"A"\r\n"\'=1+1"\r\n"-150,00 с"\r\n"a""b"');
});
