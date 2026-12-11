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

test('staff report views, columns, totals and CSV follow the PWA report', () => {
  const terminalReport = load('screens/waiter/terminalReportData.ts');
  const report = load('screens/admin/waiter-orders-report.ts', { '@/utils/format': format, '@/screens/waiter/terminalReportData': terminalReport });
  const t = (text) => text;
  assert.deepEqual([...report.REPORT_VIEWS.map(({ label }) => label)],
    ['Сводка', 'По сотрудникам', 'Чеки', 'Позиции заказов', 'По блюдам', 'По дням', 'По часам']);
  assert.deepEqual([...report.resolveWaiterReportColumns(['dishName', 'servedAt', 'unknown'])], ['dishName', 'paidAt']);
  assert.equal(report.resolveWaiterReportColumns([]).length, 10);
  const rows = [
    { id: '1', orderNumber: '0007', waiterName: 'Айбек', orderedAt: '2026-11-21T03:00:00Z', paidAt: '2026-11-21T03:30:00Z', tableNumber: 2,
      dishName: 'Плов', categoryName: 'Горячее', quantity: 2, unitPrice: 250.5, amount: 501 },
    { id: '2', orderNumber: '0008', waiterName: 'Айбек', orderedAt: '2026-11-21T04:00:00Z', paidAt: '2026-11-21T04:10:00Z', tableNumber: 3,
      dishName: 'Чай', categoryName: 'Напитки', quantity: 3, unitPrice: 50, amount: 150 },
  ];
  // Categories and dishes go by the money they brought, and the search narrows them.
  const categories = report.waiterReportCategories(rows);
  assert.equal(JSON.stringify(categories.map(({ name, quantity }) => [name, quantity])), JSON.stringify([['Горячее', 2], ['Напитки', 3]]));
  assert.deepEqual([...report.waiterReportCategories(rows, 'чай').map(({ name }) => name)], ['Напитки']);
  // Every table keeps its own choice of columns: the first one stays, the order is the user's, unknown keys go.
  assert.deepEqual([...report.shownColumnKeys(['share', 'name', 'gone', 'quantity'], ['name', 'quantity', 'amount', 'share'])], ['name', 'share', 'quantity']);
  assert.deepEqual([...report.shownColumnKeys([], ['name', 'quantity'])], ['name']);
  assert.deepEqual([...report.shownColumns(['amount', 'checks'], report.tallyColumns('День', 100)).map(({ key }) => key)], ['label', 'amount', 'checks']);
  assert.deepEqual([...report.dishesReportOutput(categories, false, t, ['name', 'amount']).headings], ['Категория', 'Блюдо', 'Сумма']);
  assert.equal(report.dishesReportOutput(categories, false, t).headings.length, 5);
  assert.equal(new Set(Object.values(report.REPORT_COLUMN_PREFERENCES)).size, 6);
  assert.equal(report.REPORT_COLUMN_PREFERENCES.items, 'waiter-orders-report');
  const csv = report.tableReportOutput(report.itemColumns(['dishName', 'orderNumber', 'paidAt', 'quantity', 'unitPrice', 'amount']), rows,
    report.DEFAULT_REPORT_SORT.items, true, t);
  assert.deepEqual([...csv.headings], ['Блюдо', '№ заказа', 'Время оплаты', 'Кол-во', 'Цена', 'Сумма']);
  // The newest order first.
  assert.equal(plain(csv.rows[0][2]), '21.11.2026, 10:10');
  assert.deepEqual([...csv.rows[1]].filter((_, index) => index !== 2), ['Плов', '7', '2', '250,50', '501,00']);
  assert.deepEqual([...csv.rows[2]], ['Итого', '', '', '5', '', '651,00']);
  const dishes = report.dishesReportOutput(categories, false, t);
  assert.deepEqual([...dishes.headings], ['Категория', 'Блюдо', 'Кол-во', 'Сумма', 'Доля']);
  assert.deepEqual([...dishes.rows[0]], ['Горячее', 'Плов', '2', '501 с', '77,0%']);
  assert.deepEqual([...dishes.rows.at(-1)], ['Итого', '', '5', '651 с', '']);

  const waiter = (id, name, checks, amount, share, seconds, other = 0) => ({ id, name, checks, amount, share, averageCheck: checks ? amount / checks : 0,
    dishes: checks, discount: 0, service: 0, refunded: 0, cash: amount - other, card: 0, qr: 0, other, averagePaymentSeconds: seconds,
    openOrders: 0, openAmount: 0, salary: 10 });
  const waiters = [waiter('a', 'Айбек', 3, 900, 60, 100), waiter('qr', 'QR-меню', 1, 600, 40, 300)];
  assert.equal(report.waiterColumns(waiters).some(({ key }) => key === 'other'), false);
  assert.equal(report.waiterColumns([waiter('b', 'Б', 1, 10, 100, 5, 4)]).some(({ key }) => key === 'other'), true);
  const staff = report.tableReportOutput(report.waiterColumns(waiters), waiters, report.DEFAULT_REPORT_SORT.waiters, false, t);
  assert.deepEqual([...staff.headings], ['Сотрудник', 'Чеков', 'Выручка', 'Доля', 'Средний чек', 'Блюд', 'Наличные', 'Карта', 'QR',
    'Скидки', 'Обслуживание', 'Возвраты', 'До оплаты', 'Открыто заказов', 'Открыто на сумму', 'ЗП с заказов']);
  assert.deepEqual([...staff.rows[0]].slice(0, 5), ['Айбек', '3', '900 с', '60,0%', '300 с']);
  // «Итого»: the average check and the time to payment are weighted by the checks.
  assert.deepEqual([...staff.rows.at(-1)].slice(0, 5), ['Итого', '4', '1500 с', '100,0%', '375 с']);
  assert.equal(staff.rows.at(-1)[12], '2 мин 30 сек');

  const check = { id: 'c1', orderNumber: '0007', waiterId: 'a', waiterName: 'Айбек', tableNumber: 2, kind: 'delivery',
    openedAt: '2026-11-21T03:00:00Z', paidAt: '2026-11-21T04:05:00Z', seconds: 3900, dishes: 2, discount: 0, service: 50, deliveryFee: 100,
    refunded: 0, amount: 651, method: 'mixed' };
  const checks = report.tableReportOutput(report.checkColumns(t), [check], report.DEFAULT_REPORT_SORT.checks, true, t);
  assert.deepEqual([...checks.headings], ['№ заказа', 'Сотрудник', 'Тип', 'Стол', 'Открыт', 'Оплачен', 'До оплаты', 'Блюд', 'Скидка',
    'Обслуживание', 'Доставка', 'Возврат', 'Сумма', 'Оплата']);
  assert.deepEqual([...checks.rows[0]].filter((_, index) => index !== 4 && index !== 5),
    ['7', 'Айбек', 'Доставка', '—', '1 ч 5 мин', '2', '0,00', '50,00', '100,00', '0,00', '651,00', 'Смешанная']);

  const hours = report.timeRows([{ hour: 23, checks: 1, amount: 500, dishes: 2, averageCheck: 500 }], 1000);
  assert.deepEqual([hours[0].label, hours[0].share, hours[0].order], ['23:00–00:00', 50, 23]);
  assert.match(report.timeRows([{ day: '2026-11-21', checks: 1, amount: 1, dishes: 1, averageCheck: 1 }], 0)[0].label, /^21 нояб\. 2026/);

  const data = {
    totals: { revenue: 1500, checks: 4, averageCheck: 375, dishes: 5, cash: 1000, card: 300, qr: 200, other: 0, discount: 20, service: 50,
      refunded: 0, deliveryFee: 100, salary: 20, averagePaymentSeconds: 150 },
    kinds: [{ kind: 'dine_in', checks: 4, amount: 1500, dishes: 5, averageCheck: 375 }, { kind: 'pickup', checks: 0, amount: 0, dishes: 0, averageCheck: 0 }],
    stations: [{ station: 'kitchen', amount: 900 }, { station: 'none', amount: 100 }],
    open: { orders: 1, amount: 80, waiters: [{ id: 'a', name: 'Айбек', orders: 1, amount: 80 }] },
  };
  const sections = report.summarySections(data, t, [{ id: 'kitchen', name: 'Горячий цех' }]);
  assert.deepEqual([...sections.map(({ title }) => title)], ['Выручка', 'Показатели', 'По типам заказов', 'По цехам', 'Сейчас открыто']);
  assert.deepEqual([...sections[0].rows[0]], ['Наличные', '1000 с', '66,7%']);
  assert.equal(sections[0].rows.length, 3);
  assert.deepEqual([...sections[1].rows[6]], ['Скидки', '−20 с']);
  assert.deepEqual([...sections[1].rows[7]], ['Возвраты', '0 с']);
  assert.deepEqual([...sections[2].rows[1]], ['Самовывоз', '0', '0 с', '—']);
  assert.deepEqual([...sections[3].rows.map(([name]) => name)], ['Горячий цех', 'Без цеха']);
  assert.deepEqual([...sections[4].footer], ['Итого', '1', '80 с']);
  const summary = report.summaryReportOutput(data, t, [], true);
  assert.deepEqual([...summary.headings], ['Показатель', 'Значение', '', '']);
  assert.deepEqual([...summary.rows[0]], ['ВЫРУЧКА', '', '', '']);
  assert.equal(summary.rows.every((row) => row.length === 4), true);
  assert.equal(summary.rows.some((row) => row[0] === 'Скидки' && row[1] === '-20,00'), true);

  assert.equal(report.reportCsv(['A'], [['=1+1'], ['-150,00 с'], ['a"b']]), '"A"\r\n"\'=1+1"\r\n"-150,00 с"\r\n"a""b"');
});
