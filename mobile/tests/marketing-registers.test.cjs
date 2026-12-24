// «Маркетинг → Скидки и акции», «Персонал → Кассы» and the cash shifts per till, as the PWA (dev) has them.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

// Values made in the module's own context: compare their contents.
const plain = (value) => JSON.parse(JSON.stringify(value));
const same = (actual, expected) => assert.deepEqual(plain(actual), expected);

function load(file, modules = {}) {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, {
    exports: module.exports, module,
    require: (name) => {
      if (name in modules) return modules[name];
      throw new Error('Unexpected dependency: ' + name);
    },
  });
  return module.exports;
}

const format = load('features/finance/format.ts');
const promotions = load('features/marketing/promotionRules.ts', { '@/features/finance/format': format });
const rules = load('features/finance/rules.ts', { './format': format });
const navigation = load('navigation/adminWorkspaceNavigation.ts');
const permissions = load('lib/permissions.ts');

const saved = (rule, id = 'p1') => ({ ...promotions.template(undefined, '2026-12-20'), name: 'Счастливые часы', ...rule, id, cafeId: 'cafe', updatedAt: 'x' });

test('templates fill the editor as the PWA ones do', () => {
  const birthday = promotions.template('birthday', '2026-12-20');
  assert.equal(birthday.name, 'День рождения');
  assert.equal(birthday.value, '5');
  assert.equal(birthday.birthday, true);
  assert.equal(birthday.automatic, false);
  assert.equal(birthday.endDate, null);
  const holiday = promotions.template('holiday', '2026-12-20');
  same([holiday.name, holiday.value, holiday.automatic, holiday.endDate], ['Праздничная скидка', '10', true, '2026-12-20']);
  same(promotions.template(undefined, '2026-12-20').weekdays, [1, 2, 3, 4, 5, 6, 7]);
});

test('a saved promotion becomes the editor fields with the amounts as text', () => {
  const rule = promotions.fields({ ...saved({}), value: 12.5, minAmount: 1000 });
  assert.equal('id' in rule || 'cafeId' in rule || 'updatedAt' in rule, false);
  assert.equal(rule.value, '12.5');
  assert.equal(rule.minAmount, '1000');
  same(promotions.promotionBody({ ...rule, value: '7,5', minAmount: '150,25' }).value, 7.5);
  assert.equal(promotions.promotionBody({ ...rule, minAmount: '150,25' }).minAmount, 150.25);
});

test('the list shows the status, period, schedule and discount of a promotion', () => {
  const today = '2026-12-20';
  assert.equal(promotions.promotionStatus({ enabled: false, startDate: '2026-01-01', endDate: null }, today), 4);
  assert.equal(promotions.promotionStatus({ enabled: true, startDate: '2026-12-21', endDate: null }, today), 2);
  assert.equal(promotions.promotionStatus({ enabled: true, startDate: '2026-12-01', endDate: '2026-12-19' }, today), 3);
  assert.equal(promotions.promotionStatus({ enabled: true, startDate: '2026-12-01', endDate: '2026-12-20' }, today), 1);
  assert.equal(promotions.promotionStatuses[3], 'Завершена');
  assert.equal(promotions.promotionPeriod({ startDate: '2026-12-01', endDate: '2026-12-31' }), '01.12.2026 – 31.12.2026');
  assert.equal(promotions.promotionPeriod({ startDate: '2026-12-31', endDate: '2026-12-31' }), '31.12.2026');
  assert.equal(promotions.promotionPeriod({ startDate: '2026-12-01', endDate: null }, 'мөөнөтсүз'), '01.12.2026 · мөөнөтсүз');
  same(promotions.promotionDays({ weekdays: [1, 2, 3, 4, 5, 6, 7] }), ['Ежедневно']);
  same(promotions.promotionDays({ weekdays: [6, 7] }), ['Сб', 'Вс']);
  assert.equal(promotions.discountLabel('percent', '10'), '−10%');
  assert.equal(promotions.discountLabel('fixed', '150.5'), '−150,5 с');
});

test('the search and status filter pick promotions', () => {
  const list = [saved({ name: 'Счастливые часы' }, 'a'), saved({ name: 'Обед', enabled: false }, 'b'), saved({ name: 'Новый год', startDate: '2026-12-31' }, 'c')];
  const ids = (items) => items.map(({ id }) => id);
  same(ids(promotions.visiblePromotions(list, '', 0, '2026-12-20')), ['a', 'b', 'c']);
  same(ids(promotions.visiblePromotions(list, '  счаст ', 0, '2026-12-20')), ['a']);
  same(ids(promotions.visiblePromotions(list, '', 4, '2026-12-20')), ['b']);
  same(ids(promotions.visiblePromotions(list, '', 2, '2026-12-20')), ['c']);
});

test('the editor checks the promotion before saving', () => {
  const rule = promotions.template(undefined, '2026-12-20');
  const error = (patch) => promotions.promotionError({ ...rule, name: 'Акция', ...patch });
  assert.equal(promotions.promotionError(rule), 'Введите название акции');
  assert.equal(error({}), '');
  assert.equal(error({ value: '0' }), 'Укажите скидку от 0,01 до 100%');
  assert.equal(error({ value: '100,5' }), 'Укажите скидку от 0,01 до 100%');
  assert.equal(error({ type: 'fixed', value: '' }), 'Укажите положительную сумму скидки');
  assert.equal(error({ type: 'fixed', value: '250' }), '');
  assert.equal(error({ endDate: '2026-12-19' }), 'Проверьте даты акции');
  assert.equal(error({ weekdays: [] }), 'Выберите хотя бы один день недели');
  assert.equal(error({ startTime: '24:00' }), 'Укажите время в формате ЧЧ:ММ');
  assert.equal(error({ minAmount: '-1' }), 'Проверьте минимальную сумму чека');
  assert.equal(error({ minQuantity: 0 }), 'Укажите количество блюд от 1 до 99999');
  assert.equal(promotions.typedTime('1830'), '18:30');
  assert.equal(promotions.typedTime('9'), '9');
  assert.equal(promotions.typedTime('18:305'), '18:30');
});

test('the item picker leaves out dishes that take no discount and keeps the two lists apart', () => {
  const catalog = {
    categories: [{ id: 'hot', name: 'Горячее' }],
    dishes: [
      { id: 'plov', name: 'Плов', categoryId: 'hot', discountType: 'none', discountValue: '0' },
      { id: 'water', name: 'Вода', categoryId: 'hot', discountType: 'none', discountValue: '0', excludeFromDiscounts: true },
    ],
  };
  same(promotions.itemOptions(catalog, 'Категория').map(({ value, label }) => [value, label]),
    [['chot', 'Категория · Горячее'], ['dplov', 'Плов · Горячее']]);
  const rule = { categoryIds: ['hot'], dishIds: [], excludedCategoryIds: [], excludedDishIds: ['plov'] };
  const chosen = promotions.chosenItems(rule, false);
  same(chosen.selected, ['chot']);
  same([...chosen.used].sort(), ['chot', 'dplov']);
  same(promotions.chosenItems(rule, true).selected, ['dplov']);
  same(promotions.toggleItem(rule, true, 'dplov'), { excludedDishIds: [] });
  same(promotions.toggleItem(rule, false, 'dplov'), { dishIds: ['plov'] });
  same(promotions.toggleItem(rule, false, 'chot'), { categoryIds: [] });
});

test('only the till takes payment: «Официант и кассир» works as the cashier', () => {
  assert.equal(promotions.effectiveAccess('both', 'register'), 'cashier');
  assert.equal(promotions.effectiveAccess('waiter', 'register'), 'waiter');
  assert.equal(promotions.effectiveAccess('both', 'waiter'), 'both');
});

test('«Маркетинг» is a section with read-only access and is off for a new administrator', () => {
  assert.ok(permissions.SECTION_KEYS.includes('marketing'));
  assert.ok(permissions.READ_ONLY_SECTION_KEYS.includes('marketing'));
  assert.equal(permissions.SECTION_LABELS.marketing, 'Маркетинг');
  same(navigation.marketingNavigation(false).map(({ key, label }) => [key, label]), [['promotions', 'Скидки и акции']]);
  // ordo + adds the clients and the loyalty programme.
  same(navigation.marketingNavigation(true).map(({ key }) => key), ['clients', 'clientGroups', 'programs', 'exclusions', 'promotions']);
  same(navigation.appsNav(true, false, false, false, true).map(({ key }) => key), ['all', 'qr', 'ordo']);
});

test('«Кассы» in «Персонал» is the owner\'s', () => {
  same(navigation.staffNavigation(true).map(({ key }) => key).includes('registers'), true);
  same(navigation.staffNavigation(false).map(({ key }) => key).includes('registers'), false);
});

test('cash shifts: each till keeps its own shift, an older server its one shift', () => {
  const shift = (id, registerId, openedAt, closedAt = null) => ({ id, registerId, registerName: registerId === 'r2' ? 'Бар' : 'Касса', openedAt, closedAt });
  const registers = [{ id: 'r1', number: 1, name: 'Касса' }, { id: 'r2', number: 2, name: 'Бар' }];
  const openBar = shift('s2', 'r2', '2026-12-20T03:00:00.000Z');
  const old = shift('s1', 'r1', '2026-12-19T03:00:00.000Z', '2026-12-19T15:00:00.000Z');
  const tills = rules.cashShiftTills({ enabled: true, current: null, open: [openBar], registers, history: [openBar, old] }, '2026-12-01', '2026-12-20');
  assert.equal(tills.several, true);
  same(tills.closedTills.map(({ id }) => id), ['r1']);
  same(tills.rows.map(({ id }) => id), ['s2', 's1']);
  assert.equal(tills.tillOf(openBar).name, 'Бар');
  assert.equal(tills.canOpen, true);
  assert.equal(tills.tillOf(shift('s9', 'gone', '2026-12-20T03:00:00.000Z')).name, 'Касса');

  const outside = rules.cashShiftTills({ enabled: true, current: null, open: [openBar], registers, history: [old] }, '2026-12-01', '2026-12-19');
  same(outside.rows.map(({ id }) => id), ['s1']);
  assert.equal(outside.open.length, 1);

  const allOpen = rules.cashShiftTills({ enabled: true, current: null, open: [openBar, shift('s3', 'r1', '2026-12-20T04:00:00.000Z')], registers, history: [] }, '2026-12-01', '2026-12-20');
  assert.equal(allOpen.canOpen, false);

  const older = rules.cashShiftTills({ enabled: true, current: shift('s1', undefined, '2026-12-20T03:00:00.000Z'), history: [] }, '2026-12-01', '2026-12-20');
  assert.equal(older.several, false);
  same(older.open.map(({ id }) => id), ['s1']);
  assert.equal(older.canOpen, false);
  assert.equal(rules.cashShiftTills({ enabled: true, current: null, history: [] }, '2026-12-01', '2026-12-20').canOpen, true);
});
