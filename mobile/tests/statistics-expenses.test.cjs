// «Расходы» of the statistics and the main expenses inside «Обзор», drawn with the real shared blocks.
const assert = require('node:assert/strict');
const test = require('node:test');
const { createScreen, load } = require('./helpers/screen.cjs');

const DIR = 'src/screens/admin/';
const plain = (value) => value.replace(/[\u00a0\u202f]/g, ' ');
const theme = new Proxy({}, { get: (_, name) => String(name) });
const sizes = new Proxy({}, { get: () => 8 });
const viz = Array.from({ length: 8 }, (_, index) => `viz${index}`);

const operation = (id, occurredAt, amount, rest) => ({ id, occurredAt, amount, note: null, account: 'Наличные', party: null, purchaseNumber: null, ...rest });
const group = (name, amount, rest) => ({ name, amount, previous: null, count: 0, parts: [], operations: [], ...rest });
const expenses = (rest) => ({
  range: { from: '2026-12-01', to: '2026-12-25', days: 25, allTime: false }, previousRange: { from: '2026-11-01', to: '2026-11-25', days: 25, cutAt: '14:30' },
  total: 1000, previousTotal: 800, revenue: 4000, pending: 0, unpaidSalary: 300, supplies: { count: 1, received: 700, debt: 200, untracked: 0 }, hasCategories: true,
  groups: [
    group('Продукты и товары', 700, { previous: 800, count: 9, operations: [operation('p1', '2026-12-24T19:30:00Z', 500, { party: 'Ферма', purchaseNumber: 12 })] }),
    group('Аренда', 300, { count: 1, parts: [{ name: 'Зал', amount: 200 }, { name: null, amount: 100 }], operations: [operation('r1', '2026-12-20T05:00:00Z', 300, { note: 'за декабрь' })] }),
    group('Реклама', 0, { previous: 50 }),
  ],
  series: [{ date: '2026-12-01', amount: 300, revenue: 1000 }, { week: '2026-12-07', amount: 700, revenue: 3000 }], ...rest,
});

function setup({ width = 390, data = expenses(), editable = true, sections = ['finance'], overview, failed = false, post } = {}) {
  const screen = createScreen(), went = [], asked = [], posted = [], refreshed = [], opened = [];
  const preferences = {};
  let hiddenChanged = () => {};
  const known = {
    react: screen.hooks,
    'react-native': { StyleSheet: { create: (value) => value }, useWindowDimensions: () => ({ width, height: 800 }) },
    'react-native-svg': { __esModule: true, default: 'Svg', Path: 'Path' },
    '@react-navigation/native': { useNavigation: () => ({ navigate: (...args) => went.push(args) }) },
    '@tanstack/react-query': { useQueryClient: () => ({ invalidateQueries: async ({ queryKey }) => { refreshed.push(queryKey); } }) },
    axios: { isAxiosError: (error) => !!error?.isAxiosError },
    '@/lib/i18n': { useT: () => (text) => text },
    '@/lib/api': { apiError: (error) => error.message, api: { post: async (url, body) => { posted.push([url, body.name, body.kind, body.showOnPos]); await post?.(body.name); } } },
    '@/theme': { colors: theme, spacing: sizes, radius: sizes, fontSize: sizes, useThemeColor: () => (color) => color, useThemeColors: () => theme },
    '@/utils/format': load('src/utils/format.ts', { '@/types': {} }),
    '@/utils/warehouseTiming': load('src/utils/warehouseTiming.ts', {}),
    '@/hooks/usePermissions': { usePermissions: () => ({ canEditSection: () => editable, canSection: (name) => sections.includes(name), canAction: () => true }) },
    '@/hooks/useColumnPreference': { useColumnPreference: (page, initial) => [preferences[page] ?? initial, (next) => { preferences[page] = next; hiddenChanged(); }] },
    '@/services/api/admin': {
      useStatisticsExpenses: (range, enabled = true) => { asked.push([range, enabled]); return { data: failed || !enabled ? undefined : data, isError: failed, error: new Error('Нет связи'), refetch() {} }; },
      useStatisticsOverview: () => ({ data: overview, isPending: false, isError: false }), useStatistics: () => ({}), useStatisticsReports: () => ({}),
    },
    '@/services/api/warehousePurchasing': { useBalances: () => ({}) },
    './StatisticsPeriodContext': {
      useStatsPeriod: (preset) => ({ preset, range: { dateFrom: '2026-12-01', dateTo: '2026-12-25' }, today: '2026-12-25', onPreset() {}, onRange() {} }),
      useStatsProduct: () => ({ openExpenses: (period) => opened.push(period) }),
    },
    './StatisticsCharts': { ...Object.fromEntries(['ChartTouchScope', 'ColumnChart', 'DonutChart', 'LegendToggle', 'RankBars', 'TrendChart'].map((name) => [name, name])),
      useViz: () => ({ viz, other: 'grey' }) },
    './reportSurface': { useRoom: () => ({ room: 300, onLayout() {} }) },
    './ReportPeriodFilter': { ReportPeriodFilter: 'ReportPeriodFilter', REPORT_PERIODS: [] },
    './ColumnPopover': { ColumnMenu: 'ColumnMenu', ColumnCheckbox: 'ColumnCheckbox' },
    './AdminLoadingSkeleton': { AdminLoadingSkeleton: 'Skeleton' },
  };
  const own = {};
  const modules = new Proxy({}, { has: () => true, get(_, name) {
    if (name in known) return known[name];
    const file = { './StatisticsBlocks': 'StatisticsBlocks.tsx', './statisticsExpenses': 'statisticsExpenses.ts', './statisticsOverview': 'statisticsOverview.ts', './tableLayout': 'tableLayout.ts' }[name];
    if (file) return own[file] ??= load(DIR + file, modules);
    // Any other part of the app stays a node with its own name.
    return new Proxy({}, { get: (_target, part) => String(part) });
  } });
  const open = (file, name, props = {}) => {
    const type = load(DIR + file, modules)[name];
    screen.show(type, props);
    hiddenChanged = () => screen.draw();
  };
  const all = () => screen.all();
  return { ...screen, went, asked, posted, refreshed, opened, preferences, open,
    page: () => open('StatisticsExpensesScreen.tsx', 'StatisticsExpensesScreen'),
    texts: () => all().filter(({ type }) => type === 'Text').map((node) => plain(screen.text(node))),
    named: (type) => all().filter((node) => node.type === type),
    press: (label) => screen.act(all().filter((node) => node.props.onPress && screen.text(node) === label).at(-1)) };
}

test('the share, the date of a payment, the parts of the ring and the newest payments', () => {
  const pure = load(DIR + 'statisticsExpenses.ts', { '@/utils/warehouseTiming': load('src/utils/warehouseTiming.ts', {}), './statisticsOverview': load(DIR + 'statisticsOverview.ts', {}) });
  assert.deepEqual([pure.expenseShare(125, 1000), pure.expenseShare(1, 3), pure.expenseShare(5, 0)], ['12,5%', '33,3%', '—']);
  // Half past one at night in Bishkek is already the next day.
  assert.equal(pure.operationDate('2026-12-24T19:30:00Z'), '25 дек. 2026');
  const many = (count) => Array.from({ length: count }, (_, index) => group(`Статья ${index + 1}`, 10));
  const parts = (groups) => pure.expenseParts(groups, (text) => text, { viz, other: 'grey' });
  assert.deepEqual(parts([group('Аренда', 5), group('Реклама', 0), group('Возврат', -3)]), [{ name: 'Аренда', value: 5, color: 'viz0' }]);
  assert.equal(parts(many(8)).length, 8);
  const folded = parts(many(10));
  assert.deepEqual([folded.length, folded.at(-1)], [8, { name: 'Другие', value: 30, color: 'grey' }]);
  assert.deepEqual(pure.latestExpenses(expenses().groups, 1).map(({ id, group: name }) => [id, name]), [['p1', 'Продукты и товары']]);
});

test('the page shows the figures, compares with the same dates of the month before and opens an article', () => {
  const app = setup();
  app.page();
  const texts = app.texts();
  for (const text of ['Расходы за период', '1 000 с', '+25%', '25%', '40 с', 'начислена, но не выдана', 'поставки этого периода',
    'Прошлый период: 1 нояб. — 25 нояб. (до 14:30) · 800 с', '25 дек. 2026 · Ферма', '20 дек. 2026 · за декабрь']) assert.ok(texts.includes(text), text);
  assert.equal(texts.includes('войдут после закрытия смены'), false);
  assert.equal(texts.includes('Заведите статьи расходов'), false);
  // A phone has no room for the share of the revenue and the month before.
  assert.deepEqual(['От выручки', 'Было'].filter((text) => texts.includes(text)), []);
  assert.deepEqual(app.named('TrendChart')[0].props.labels, ['1 дек.', 'нед. 7 дек.']);
  assert.deepEqual(app.named('TrendChart')[0].props.series.map(({ name, color }) => [name, color]), [['Расходы', 'viz1'], ['Выручка', 'viz0']]);
  assert.equal(app.texts().includes('Без подкатегории'), false);
  app.press('Аренда');
  assert.ok(app.texts().includes('Без подкатегории'));
  assert.ok(app.texts().includes('за декабрь · Наличные'));
  assert.equal(app.texts().includes('Все операции — в транзакциях'), false, 'every payment of rent is already listed');
  app.press('Продукты и товары');
  assert.equal(app.texts().includes('Без подкатегории'), false, 'one article is open at a time');
  assert.ok(app.texts().includes('Ферма · поставка № 12 · Наличные'));
  app.press('Все операции — в транзакциях');
  app.press('Добавить расход');
  assert.deepEqual(app.went, [['Admin', { section: 'finance', view: 'transactions' }], ['Admin', { section: 'finance', view: 'transactions', editor: 'financeTransaction' }]]);

  const wide = setup({ width: 1280 });
  wide.page();
  for (const text of ['От выручки', 'Было', '17,5%', '50 с']) assert.ok(wide.texts().includes(text), text);
});

test('blocks and lines switch off and stay so; the last line of the chart cannot be hidden; no supplies — no debt', () => {
  const app = setup({ data: expenses({ supplies: null }) });
  app.page();
  assert.equal(app.texts().includes('Долг за поставки'), false);
  const box = (label) => app.named('ColumnCheckbox').find((node) => app.text(node) === label);
  assert.equal(box('Долг за поставки'), undefined);
  box('Последние расходы').props.onChange(false);
  assert.deepEqual(app.preferences['statistics-expenses'], ['latest']);
  assert.equal(app.texts().includes('25 дек. 2026 · Ферма'), false);
  const toggle = (key) => app.named('LegendToggle')[0].props.onToggle(key);
  toggle('series:revenue');
  toggle('series:expenses');
  assert.deepEqual(app.named('TrendChart')[0].props.series.map(({ name }) => name), ['Расходы']);
  app.named('ColumnMenu')[0].props.onReset();
  assert.equal(app.named('TrendChart')[0].props.series.length, 2);
});

test('an empty period, a failed load and a reader without the right to add', () => {
  const empty = setup({ editable: false, data: expenses({ total: 0, previousTotal: null, previousRange: null, groups: [], series: [], hasCategories: false }) });
  empty.page();
  assert.equal(empty.texts().filter((text) => text === 'Расходов за период нет').length, 2);
  assert.ok(empty.texts().includes('Расходов за период нет. Сюда попадают траты из финансов и кассы, выплаты зарплаты и оплаты поставок.'));
  assert.equal(empty.texts().includes('Заведите статьи расходов'), false);
  assert.equal(empty.named('Button').some(({ props }) => props.title === 'Добавить расход'), false);
  const broken = setup({ failed: true });
  broken.page();
  assert.ok(broken.texts().includes('Нет связи'));
  assert.ok(broken.named('Button').some(({ props }) => props.title === 'Повторить'));
});

test('the usual articles are added one by one; one that is there already is passed over, another failure is shown', async () => {
  const known = Object.assign(new Error('Уже есть'), { isAxiosError: true, response: { status: 409 } });
  const app = setup({ data: expenses({ hasCategories: false }), post: async (name) => { if (name === 'Аренда') throw known; } });
  app.page();
  app.press('Добавить эти статьи');
  await new Promise(setImmediate);
  assert.equal(app.posted.length, 8);
  assert.deepEqual(app.posted[0], ['/admin/finance/categories', 'Аренда', 'expense', true]);
  assert.deepEqual(app.refreshed, [['admin']]);
  const cut = setup({ data: expenses({ hasCategories: false }), post: async (name) => { if (name === 'Электричество') throw new Error('Нет сети'); } });
  cut.page();
  cut.press('Добавить эти статьи');
  await new Promise(setImmediate);
  cut.draw();
  assert.deepEqual([cut.posted.length, cut.refreshed.length], [2, 0]);
  assert.ok(cut.texts().includes('Нет сети'));
});

const overview = {
  access: { costs: true }, previousRange: { from: '2026-12-11', to: '2026-12-17', cutAt: null },
  totals: { revenue: { receipts: 4000, products: 4000 }, salesCost: { value: 1000, partial: true }, salesProfit: { value: 3000, partial: true }, netProfit: null, salesTax: 0,
    checks: 5, avgCheck: 800, itemsSold: 12, discounts: 0, refunds: { amount: 0, checks: 0 } },
  previous: { revenue: { receipts: 2000 }, checks: 5, avgCheck: 400, itemsSold: 12, discounts: 0, refunds: { amount: 0 } },
  categories: [], payments: [], topProducts: [], series: { days: [], hours: [], weekdays: [] },
};

test('the overview shows the main expenses and where the money went, and opens them for the same period', () => {
  const app = setup({ overview });
  app.open('StatisticsScreen.tsx', 'StatisticsScreen', { view: 'overview' });
  const texts = app.texts();
  for (const text of ['25% от выручки · оплачено', 'Главные расходы', 'На что ушли деньги', 'Изменение — к предыдущему периоду: 11 дек. — 17 дек.',
    'Расходы — к тем же числам прошлого месяца: 1 нояб. — 25 нояб.',
    '* У части товара нет подтверждённой цены: он посчитан по последней известной']) assert.ok(texts.includes(text), text);
  assert.equal(texts.includes('Реклама'), false, 'an article without spending is not a main one');
  const ring = app.named('DonutChart')[0].props;
  assert.deepEqual([ring.total, ring.parts.map(({ value }) => value)], ['Потрачено', [700, 300]]);
  app.press('Все расходы');
  app.press('Подробнее');
  assert.deepEqual(app.opened, [{ preset: 'week' }, { preset: 'week' }]);
  // Nobody asks the server for what is switched off.
  for (const label of ['Расходы за период', 'Главные расходы', 'На что ушли деньги']) {
    app.named('ColumnCheckbox').find((node) => app.text(node) === label).props.onChange(false);
  }
  assert.equal(app.asked.at(-1)[1], false);
});

test('without the finances the overview neither asks for the expenses nor offers them', () => {
  const app = setup({ overview, sections: [] });
  app.open('StatisticsScreen.tsx', 'StatisticsScreen', { view: 'overview' });
  assert.ok(app.asked.every(([, enabled]) => !enabled));
  assert.deepEqual(app.texts().filter((text) => ['Расходы за период', 'Главные расходы', 'На что ушли деньги'].includes(text)), []);
  assert.equal(app.named('ColumnCheckbox').some((node) => app.text(node) === 'Главные расходы'), false);
});

test('the overview hands its period over to «Расходы»', () => {
  const screen = createScreen(), views = [];
  const { StatisticsPeriodProvider } = load(DIR + 'StatisticsPeriodContext.tsx', { react: { ...screen.hooks, createContext: () => ({ Provider: 'Provider' }) },
    '@/utils/warehouseTiming': {}, './statsPeriod': {} });
  screen.show(StatisticsPeriodProvider, { view: 'overview', onView: (view) => views.push(view), children: null });
  const context = () => screen.all()[0].props.value;
  context().openExpenses({ preset: 'custom', from: '2026-12-01', to: '2026-12-10' });
  screen.draw();
  assert.deepEqual(context().choice, { preset: 'custom', from: '2026-12-01', to: '2026-12-10' });
  assert.deepEqual(views, ['expenses']);
});
