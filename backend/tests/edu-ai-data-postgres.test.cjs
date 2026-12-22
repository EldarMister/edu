require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { tenantPrismaMiddleware, runWithTenant } = require('../src/tenant/tenant-context.ts');
const { resolvePermissions } = require('../src/common/permissions.ts');
const { aiCapabilities } = require('../src/edu-ai/ai-access.ts');
const { AiDataService, AiWorkspace } = require('../src/edu-ai/ai-data.service.ts');
const { DATASETS, DATASET_NAMES, TIME_PART_NAMES, compileQuery, describeDatasets, openDatasets } = require('../src/edu-ai/ai-datasets.ts');

const url = process.env.ORDER_FEATURE_TEST_DATABASE_URL;
if (url && (!['localhost', '127.0.0.1'].includes(new URL(url).hostname) || !new URL(url).pathname.includes('test'))) throw new Error('Use an isolated local test database');

const query = (dataset, extra = {}) => ({ dataset, period: null, from: null, to: null, fields: null, groupBy: null, metrics: null, filters: null, orderBy: null, limit: null, ...extra });
const admin = (cafeId, sections, actions = {}) => {
  const all = resolvePermissions('ADMIN', null);
  return { id: randomUUID(), name: 'Админ', role: 'ADMIN', cafeId, permissions: { ...all,
    sections: Object.fromEntries(Object.keys(all.sections).map((key) => [key, sections.includes(key)])),
    actions: Object.fromEntries(Object.keys(all.actions).map((key) => [key, actions[key] === true])) } };
};

async function cafeWithSales(db, name) {
  const cafe = await db.cafe.create({ data: { name: `${name} ${randomUUID().slice(0, 6)}` } });
  const user = (role, title) => db.user.create({ data: { cafeId: cafe.id, name: title, role, phone: `+996${Math.floor(1e8 + Math.random() * 9e8)}`, passwordHash: 'x' } });
  const owner = await user('OWNER', 'Владелец'), aida = await user('WAITER', 'Айда'), bek = await user('WAITER', 'Бек');
  const category = await db.category.create({ data: { cafeId: cafe.id, name: 'Пицца' } });
  const dish = await db.dish.create({ data: { cafeId: cafe.id, name: 'Пицца Пёпперони', price: 500, categoryId: category.id } });
  const hall = await db.hall.create({ data: { cafeId: cafe.id, name: 'Зал' } });
  const table = await db.table.create({ data: { cafeId: cafe.id, hallId: hall.id, number: 1 } });
  const account = await db.financeAccount.create({ data: { cafeId: cafe.id, name: 'Касса', type: 'cash', openingBalance: 1000 } });
  const order = async (number, waiter, quantity, closedAt, extra = {}) => {
    const total = 500 * quantity;
    return db.order.create({ data: { cafeId: cafe.id, orderNumber: String(number), tableId: table.id, waiterId: waiter.id, status: 'paid', totalAmount: total, finalAmount: total, createdAt: new Date(closedAt.getTime() - 30 * 60000), closedAt, ...extra,
      items: { create: [{ cafeId: cafe.id, dishId: dish.id, dishNameSnapshot: dish.name, priceSnapshot: 500, quantity, finalPrice: total, status: 'served' }] },
      payments: { create: [{ cafeId: cafe.id, method: number % 2 ? 'cash' : 'card', amount: total, status: 'paid', cashierId: owner.id, paidAt: closedAt }] } } });
  };
  // 21:30 UTC 20 декабря — это уже 03:30 21 декабря в Бишкеке.
  await order(1, aida, 1, new Date('2026-12-20T10:00:00Z'));
  await order(2, aida, 3, new Date('2026-12-20T21:30:00Z'));
  await order(3, bek, 2, new Date('2026-12-21T09:00:00Z'), { refundedAmount: 500 });
  await order(4, bek, 9, new Date('2026-12-21T09:30:00Z'), { status: 'cancelled' });
  const entry = (amount, kind, note, sourceKey) => db.financeEntry.create({ data: { cafeId: cafe.id, accountId: account.id, amount, kind, note, actorId: owner.id, sourceKey, occurredAt: new Date('2026-12-21T05:00:00Z') } });
  const rent = await entry(-7000, 'expense', 'Аренда');
  await entry(-300, 'expense', 'Такси');
  await entry(7000, 'adjustment', 'Отмена', `void:${rent.id}`);
  return { cafe, owner: { id: owner.id, name: owner.name, role: 'OWNER', cafeId: cafe.id }, dish };
}

test('every dataset, field, time part and filter compiles into SQL the database accepts', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    const { cafe, owner } = await cafeWithSales(db, 'Поля');
    const data = new AiDataService(db);
    const can = aiCapabilities(owner);
    await Promise.all(DATASET_NAMES.map(async (name) => {
      const { fields, time } = DATASETS[name];
      const keys = Object.keys(fields);
      for (let at = 0; at < keys.length; at += 20) await data.query(owner, new AiWorkspace(), query(name, { fields: keys.slice(at, at + 20), ...(time ? { period: 'last_30_days' } : {}) }));
      for (const key of [...keys, ...(time ? TIME_PART_NAMES : [])]) {
        const kind = fields[key]?.kind ?? (['hour', 'weekday'].includes(key) ? 'number' : 'text');
        const numeric = ['number', 'money', 'percent'].includes(kind);
        const value = numeric ? '1' : kind === 'bool' ? 'true' : kind === 'datetime' ? '2026-12-01' : 'а';
        const filters = ['eq', 'ne', 'in', 'not_in', 'gt', 'lte', 'is_empty', 'not_empty', ...(numeric || kind === 'bool' ? [] : ['contains'])].map((op) => ({ field: key, op, values: [value] }));
        const metrics = [{ op: 'count', field: null, as: 'n' }, { op: 'count_distinct', field: key, as: 'd' }, ...(numeric ? ['sum', 'avg', 'min', 'max', 'median'] : kind === 'bool' ? [] : ['min', 'max']).map((op) => ({ op, field: key, as: op }))];
        try { await data.query(owner, new AiWorkspace(), query(name, { groupBy: [key], metrics, filters: filters.slice(0, 12), orderBy: [{ by: 'n', desc: true }] })); } catch (error) {
          assert.fail(`${name}.${key}: ${error.message}`);
        }
      }
    }));
    assert.ok(describeDatasets(can).includes('finance_transactions — Транзакции'));
    await db.cafe.delete({ where: { id: cafe.id } }).catch(() => undefined);
  } finally { await db.$disconnect(); }
});

test('numbers follow the cafe day, exclude cancelled operations and never cross into another cafe', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  db.$use(tenantPrismaMiddleware);
  try {
    const [mine, other] = await Promise.all([cafeWithSales(db, 'Наше'), cafeWithSales(db, 'Чужое')]);
    const data = new AiDataService(db), workspace = new AiWorkspace();
    const ask = (args) => runWithTenant({ cafeId: mine.cafe.id }, () => data.query(mine.owner, workspace, args));
    const day = await ask(query('orders', { period: 'custom', from: '2026-12-21', to: '2026-12-21', groupBy: ['waiter'], filters: [{ field: 'status', op: 'eq', values: ['paid'] }],
      metrics: [{ op: 'sum', field: 'net_amount', as: 'revenue' }, { op: 'count', field: null, as: 'checks' }], orderBy: [{ by: 'revenue', desc: true }] }));
    assert.deepEqual(day.rows, [['Айда', 1500, 1], ['Бек', 500, 1]], 'a check closed at 03:30 local time belongs to that day; the refund is subtracted');
    assert.equal(day.totals.revenue.sum, 2000);
    assert.equal(day.result, 'q1');

    const found = await ask(query('order_items', { fields: ['dish', 'quantity'], filters: [{ field: 'dish', op: 'contains', values: ['пепперони'] }, { field: 'order_status', op: 'eq', values: ['paid'] }] }));
    assert.equal(found.totalRows, 3, '«ё» and letter case do not matter');

    const money = await ask(query('finance_transactions', { fields: ['note', 'amount', 'cancelled'], filters: [{ field: 'cancelled', op: 'eq', values: ['false'] }] }));
    assert.deepEqual(money.rows, [['Такси', -300, false]], 'a cancelled expense and its reversal are both marked');
    const accounts = await ask(query('finance_accounts', { fields: ['name', 'balance'] }));
    assert.deepEqual(accounts.rows, [['Касса', 700]]);

    const all = await ask(query('orders', { fields: ['number'] }));
    assert.equal(all.totalRows, 4, 'only this cafe is read although the other one has the same data');
    const injected = await ask(query('orders', { fields: ['number'], filters: [{ field: 'comment', op: 'eq', values: ["x' OR '1'='1"] }] }));
    assert.equal(injected.totalRows, 0, 'values are parameters, not SQL');
    await assert.rejects(ask(query('orders', { fields: ['number; DROP TABLE orders'] })), /нет поля/);
    await assert.rejects(ask(query('orders', { groupBy: ['constructor'] })), /нет поля/);
    await assert.rejects(ask(query('users')), /Раздела «users» нет/);
    await assert.rejects(ask(query('orders', { fields: ['number'], orderBy: [{ by: 'amount', desc: true }] })), /Сортировать можно только/);

    // Расчёт поверх данных и таблица для пользователя.
    const items = await ask(query('orders', { fields: ['number', 'waiter', 'net_amount'], filters: [{ field: 'status', op: 'eq', values: ['paid'] }] }));
    const sums = await data.calculate(workspace, { code: `return sortBy(group(${items.result}, 'waiter').map(g => ({ waiter: g.key, total: sum(g.rows, 'net_amount'), share: round(sum(g.rows, 'net_amount') / sum(${items.result}, 'net_amount') * 100, 1) })), 'total', true)` });
    assert.deepEqual(sums, { result: 'r1', value: [{ waiter: 'Айда', total: 2000, share: 80 }, { waiter: 'Бек', total: 500, share: 20 }] });
    const table = data.table(workspace, { source: 'r1', title: 'Доли официантов', limit: null, totals: [{ label: 'Всего', column: 'total' }], chart: { type: 'bar', x: 'waiter', y: 'total' },
      columns: [{ key: 'waiter', label: 'Официант', kind: 'text' }, { key: 'total', label: 'Выручка', kind: 'money' }, { key: 'share', label: 'Доля', kind: 'percent' }] });
    assert.deepEqual(table.totals, [{ label: 'Всего', value: 2500, kind: 'money' }]);
    assert.deepEqual(table.chart, { type: 'bar', x: 'waiter', y: 'total' });
    assert.ok(table.link.href, 'installed apps without the new screen still get a link');
    await assert.rejects(data.calculate(workspace, { code: 'return q99' }), /Расчёт не выполнен/);
    await assert.rejects(data.calculate(workspace, { code: 'return require("fs").readdirSync(".")' }), /Расчёт не выполнен/);
    assert.throws(() => data.table(workspace, { source: 'q77', title: 'x', columns: [] }), /Нет результата/);
    for (const { cafe } of [mine, other]) await db.cafe.delete({ where: { id: cafe.id } }).catch(() => undefined);
  } finally { await db.$disconnect(); }
});

test('the reading transaction cannot write', { skip: !url }, async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    const { Prisma } = require('@prisma/client');
    await assert.rejects(new AiDataService(db).read(Prisma.sql`UPDATE cafes SET name = name RETURNING 1 AS "__total"`), /read-only/i);
  } finally { await db.$disconnect(); }
});

test('datasets and cost columns follow the rights of the employee', () => {
  const can = (sections, actions) => aiCapabilities(admin(randomUUID(), sections, actions));
  assert.deepEqual(openDatasets(can([])), []);
  assert.deepEqual(openDatasets(can(['journal'])), ['journal']);
  assert.ok(!openDatasets(can(['orders'])).includes('finance_transactions'));
  const warehouse = can(['warehouse']);
  assert.ok(openDatasets(warehouse).includes('ingredients'));
  assert.ok(!describeDatasets(warehouse).includes('stock_value'), 'costs are not even described without the right');
  assert.throws(() => compileQuery(query('ingredients', { fields: ['stock_value'] }), warehouse, 'cafe', null), /нет права видеть себестоимость/);
  assert.throws(() => compileQuery(query('finance_transactions', { fields: ['amount'] }), warehouse, 'cafe', null), /не открыт/);
  // Без явного списка полей скрытые колонки просто не попадают в ответ.
  assert.ok(!compileQuery(query('ingredients'), warehouse, 'cafe', null).columns.some(({ key }) => key === 'stock_value'));
});
