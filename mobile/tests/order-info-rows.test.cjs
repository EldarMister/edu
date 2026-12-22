// The «Информация» table of the waiter's cabinet against PWA OrderDetailsModal (waiterLayout).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function load(file, modules = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)((name) => {
    assert.ok(name in modules, `Unexpected dependency ${name}`);
    return modules[name];
  }, module, module.exports);
  return module.exports;
}
const { orderInfoRows } = load('src/screens/profile/orderInfoRows.ts', { '@/utils/format': load('src/utils/format.ts', { './set': {}, '@/utils/set': {} }) });

const order = (extra = {}) => ({ id: 'one', orderNumber: '7', createdAt: '2026-12-21T06:05:00Z', finalAmount: '250', paymentMethod: 'cash', payments: [],
  source: 'pos', waiter: { id: 'w', name: 'Асан' }, table: { number: 4, name: null, hall: { name: 'Терраса' } }, items: [], ...extra });
const rows = (extra) => orderInfoRows(order(extra), (value) => value).map((row) => row.map(({ label, value }) => value === undefined ? label : `${label}: ${value}`.replace(/\u00a0/g, ' ')));

test('a table order shows its place next to the date and the payment next to the amount', () => {
  const [status, place, sum, ...rest] = rows();
  assert.deepEqual(status, ['Статус', 'Официант: Асан']);
  assert.match(place[0], /^Дата: 21\.12\.2026 \d\d:\d\d$/);
  assert.match(place[1], /^Стол: Стол 4.*Терраса/);
  assert.deepEqual(sum, ['Сумма: 250 с', 'Оплата: Наличные']);
  assert.deepEqual(rest, []);
  assert.equal(rows({ waiter: null, paymentMethod: null })[0][1], 'Официант: QR menu');
  assert.equal(rows({ paymentMethod: null })[2][1], 'Оплата: —');
  assert.match(rows({ table: { number: 4, name: 'VIP' } })[1][1], /^Стол: VIP/);
});

test('the source and every part of a mixed payment have their cells', () => {
  const mixed = rows({ orderSourceNameSnapshot: 'Glovo', paymentMethod: 'mixed', payments: [
    { method: 'cash', amount: '100' }, { method: 'qr', amount: '100' }, { method: 'card', amount: '50' }] });
  assert.deepEqual(mixed.slice(3), [['Название источника: Glovo'], ['Наличные: 100 с', 'Карта: 50 с'], ['QR-код: 100 с']]);
});

test('a delivery shows who took it, its type or outer number, the client and the address', () => {
  const delivery = rows({ source: 'delivery', waiter: null, deliveryCustomerName: 'Нурлан', deliveryCustomerPhone: null, deliveryAddress: 'Чүй 1' });
  assert.equal(delivery[0][1], 'Оформил: Онлайн-заказ');
  assert.equal(delivery[1][1], 'Тип заказа: Доставка');
  assert.deepEqual(delivery.slice(3), [['Клиент: Нурлан', 'Телефон: —'], ['Адрес доставки: Чүй 1']]);
  assert.equal(rows({ source: 'delivery', externalOrderId: 'A-15' })[1][1], 'Внешний заказ: A-15');
  const pickup = rows({ source: 'pickup', pickupTime: '14:30' });
  assert.equal(pickup[1][1], 'Тип заказа: Самовывоз');
  assert.deepEqual(pickup.at(-1), ['Время самовывоза: 14:30']);
});
