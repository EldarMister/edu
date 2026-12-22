const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(name) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/features/admin/pages', name + '.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, decodeURIComponent });
  return exports;
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const { clientRows, grouped, parsePercent } = load('marketing/loyalty-values');
const { parsePoint } = load('apps/ordo-point');

test('a percent is a number from 0 to 100 with a comma or a point', () => {
  assert.deepEqual(['5', ' 12,5 ', '7.25', '0', '100'].map(parsePercent), [5, 12.5, 7.25, 0, 100]);
  for (const wrong of ['', '-5', '101', '5%', '1.234', 'пять', '1e1']) assert.equal(parsePercent(wrong), null, wrong);
});

test('the place of a cafe is read from coordinates and from links of the maps', () => {
  const town = { lat: 42.8746, lng: 74.5698 };
  for (const text of [
    '42.8746, 74.5698', '42.8746 74.5698', 'https://2gis.kg/bishkek/geo/70000001/74.5698,42.8746',
    'https://2gis.kg/bishkek/firm/1?m=74.5698%2C42.8746%2F16', 'https://www.google.com/maps/@42.8746,74.5698,17z',
    'https://www.google.com/maps/place/Cafe/@42.1,74.1,17z/data=!3d42.8746!4d74.5698',
  ]) assert.deepEqual(plain(parsePoint(text)), town, text);
  for (const wrong of ['', 'ул. Киевская, 95', 'Чуй 147, 12', 'https://go.2gis.com/abc12', '%E0%A4%A 1', '142.5, 74.5', '0.0, 0.0']) assert.equal(parsePoint(wrong), null, wrong);
});

test('a list of clients is read with the headings of another till, and mistakes are named by their row', () => {
  assert.deepEqual(plain(clientRows([
    ['Имя клиента', 'Номер карты', 'Телефон', 'Группа клиентов', 'Бонусы'],
    ['Айгуль Асанова', '1234 5678', '+996 555 12 34 56', 'Постоянные', '1 250,50 с'],
    ['', '', '', '', ''], ['Бекзат', '', 555123456, '', 0], ['', '9999', '', '', ''], ['Тимур', 'карта', '', '', ''], ['Нурай', '', '', '', '-5'], ['Итого', '', '', '', 1250.5],
  ])), {
    rows: [{ name: 'Айгуль Асанова', cardNumber: '1234 5678', phone: '+996 555 12 34 56', group: 'Постоянные', balance: 1250.5 }, { name: 'Бекзат', phone: '555123456' }],
    errors: [{ row: 5, message: 'не указано имя' }, { row: 6, message: 'номер карты должен состоять из цифр' }, { row: 7, message: 'бонусы — число не меньше нуля' }],
  });
  assert.match(clientRows([['Телефон'], ['555']]).errors[0].message, /ФИО/);
});

test('days of a report add up by weeks from Monday and by months', () => {
  const day = (date, revenue, checks) => ({ day: date, revenue, profit: revenue / 2, checks, spent: 1, earned: 2 });
  const days = [day('2026-11-29', 100, 1), day('2026-11-30', 200, 2), day('2026-12-06', 400, 2)];
  assert.deepEqual(plain(grouped(days, 'week')).map((row) => [row.day, row.revenue, row.checks, row.avgCheck]), [['2026-11-23', 100, 1, 100], ['2026-11-30', 600, 4, 150]]);
  assert.deepEqual(plain(grouped(days, 'month')).map((row) => [row.day, row.revenue, row.earned]), [['2026-11-01', 300, 4], ['2026-12-01', 400, 2]]);
  assert.equal(grouped([day('2026-12-01', 0, 0)], 'day')[0].avgCheck, 0);
});
