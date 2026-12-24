// «Маркетинг» of ordo +: clients, their import and report, groups, programmes and exclusions, as the PWA (dev) has them.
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
const values = load('features/marketing/loyaltyValues.ts');
const list = load('features/marketing/clientList.ts', { '@/features/finance/format': format, './loyaltyValues': values });
const rules = load('features/marketing/loyaltyRules.ts', { '@/features/finance/format': format });
const promotions = load('features/marketing/promotionRules.ts', { '@/features/finance/format': format });

const spaces = (text) => text.replace(/[\u00a0\u202f]/g, ' ');
const bytes = (text) => new Uint8Array(Buffer.from(text, 'utf8'));

test('percents and cards are written as on the web', () => {
  assert.equal(values.percentText(7.5), '7,5%');
  assert.equal(values.cardText('12345678'), '1234 5678');
  assert.equal(values.cardText('100245'), '100245');
  assert.equal(values.cardText(null), '');
  assert.equal(values.parsePercent(' 12,5 '), 12.5);
  assert.equal(values.parsePercent('100'), 100);
  for (const wrong of ['', '100,01', '5,555', '-1', 'пять']) assert.equal(values.parsePercent(wrong), null, wrong);
});

test('a table with clients is read by its headings', () => {
  const { rows, errors } = values.clientRows([
    ['№', ' Имя  клиента ', 'Штрихкод', 'Группа клиента', 'Бонусы, с'],
    ['1', 'Асанова Айгуль', '100245', 'Постоянные', '1\u00a0250,555 с'],
    ['', '', '', '', ''],
    ['2', 'Бакиров Азамат', '', '', '0'],
    ['', 'Итого', '', '', '1250'],
  ]);
  same(rows, [{ name: 'Асанова Айгуль', cardNumber: '100245', group: 'Постоянные', balance: 1250.56 }, { name: 'Бакиров Азамат' }]);
  same(errors, []);
});

test('mistakes of the table name its rows', () => {
  const { rows, errors } = values.clientRows([['ФИО', 'Номер карты', 'Бонусы'], ['', '100245', ''], ['Асанова', 'AB12', ''], ['Бакиров', '', '-5'], ['Омуров', '', '']]);
  same(rows, [{ name: 'Омуров' }]);
  same(errors, [{ row: 2, message: 'не указано имя' }, { row: 3, message: 'номер карты должен состоять из цифр' },
    { row: 4, message: 'бонусы — число не меньше нуля' }]);
  same(values.clientRows([['Телефон'], ['0555']]).errors, [{ row: 1, message: 'Нет столбца «ФИО». Скачайте шаблон и перенесите в него свой список' }]);
});

test('a CSV of Excel is read in both encodings, with its quotes and blank lines', () => {
  same(values.csvTable(bytes('\ufeff"ФИО";"Номер карты"\r\n"Асанова ""Айгуль""";"100245"\r\n\r\n"Өмүров;\nНурлан";\r\n')),
    [['ФИО', 'Номер карты'], ['Асанова "Айгуль"', '100245'], [''], ['Өмүров;\nНурлан', '']]);
  same(values.csvTable(bytes('ФИО,Бонусы\nАсанова,"1,5"')), [['ФИО', 'Бонусы'], ['Асанова', '1,5']]);
  same(values.csvTable(bytes('ФИО\tГруппа, вид\nАсанова\tГости')), [['ФИО', 'Группа, вид'], ['Асанова', 'Гости']]);
  // «ФИО;№ карты» as Windows-1251.
  same(values.csvTable(Uint8Array.from([0xd4, 0xc8, 0xce, 0x3b, 0xb9, 0x20, 0xea, 0xe0, 0xf0, 0xf2, 0xfb])), [['ФИО', '№ карты']]);
  const old = Uint8Array.from({ length: 128 }, (_, index) => index + 128);
  assert.equal(values.csvTable(old)[0][0], new TextDecoder('windows-1251').decode(old));
  same(values.csvTable(new Uint8Array()), []);
});

test('the template of the import comes back as a client', () => {
  // screens/admin/print shareCsv: a mark, quotes and semicolons.
  const file = '\ufeff' + [['ФИО', 'Номер карты', 'Группа', 'Бонусы'], ['Асанова Айгуль', '100245', 'Гости', '150']]
    .map((row) => row.map((cell) => `"${cell}"`).join(';')).join('\r\n');
  same(values.clientRows(values.csvTable(bytes(file))), { rows: [{ name: 'Асанова Айгуль', cardNumber: '100245', group: 'Гости', balance: 150 }], errors: [] });
});

test('the import stops at 2000 clients, an empty table and unknown groups', () => {
  const clients = (count) => ({ rows: Array.from({ length: count }, () => ({ name: 'Гость' })), errors: [] });
  assert.equal(values.importProblem(clients(2000)), '');
  assert.equal(values.importProblem(clients(2001)), 'В таблице 2001 клиентов. Загрузите её частями, до 2000 за раз');
  assert.equal(values.importProblem(clients(0)), 'В таблице нет клиентов');
  assert.equal(values.importProblem({ rows: [], errors: [{ row: 1, message: 'x' }] }), '');
  same(values.unknownGroups([{ name: 'А', group: 'ГОСТИ' }, { name: 'Б', group: 'Друзья' }, { name: 'В', group: 'Друзья' }, { name: 'Г' }], [{ name: 'Гости' }]), ['Друзья']);
});

test('the days of a report add up by weeks from Monday and by months', () => {
  const day = (date, revenue, checks, profit = null) => ({ day: date, revenue, profit, checks, spent: 1, earned: 2 });
  const days = [day('2026-11-29', 100, 1), day('2026-11-30', 300, 2), day('2026-12-06', 100, 2), day('2026-12-07', 0, 0)];
  same(values.grouped(days, 'week').map((row) => [row.day, row.revenue, row.checks, row.avgCheck, row.profit]),
    [['2026-11-23', 100, 1, 100, null], ['2026-11-30', 400, 4, 100, null], ['2026-12-07', 0, 0, 0, null]]);
  same(values.grouped(days, 'month').map((row) => [row.day, row.revenue, row.earned]), [['2026-11-01', 400, 4], ['2026-12-01', 100, 4]]);
  same(values.grouped([day('2026-12-01', 10, 1, 4), day('2026-12-02', 10, 1, 5)], 'month').map(({ profit }) => profit), [9]);
  assert.equal(days[0].revenue, 100, 'the answer of the server is left as it was');
  assert.equal(values.defaultStep({ from: '2026-12-01', to: '2026-12-30' }), 'day');
  assert.equal(values.defaultStep({ from: '2026-10-01', to: '2026-12-01' }), 'week');
  assert.equal(values.defaultStep({ from: '2026-01-01', to: '2026-12-01' }), 'month');
});

const groups = [
  { id: 'g1', name: 'Гости', program: 'bonus', percent: 5, isDefault: true, threshold: null, clients: 3 },
  { id: 'g2', name: 'Постоянные', program: 'bonus', percent: 10, isDefault: false, threshold: 10000.5, clients: 0 },
  { id: 'g3', name: 'Друзья', program: 'discount', percent: 7.5, isDefault: false, threshold: 500, clients: 1 },
];
const client = (id, name, rest = {}) => ({ id, name, cardNumber: null, birthday: null, comment: null, groupId: 'g1', fromApp: false, joined: false,
  balance: 0, totalPaid: 0, checks: 0, lastVisitAt: null, createdAt: '2026-12-01T05:00:00.000Z', archived: false, ...rest });
const now = Date.parse('2026-12-25T06:00:00Z');
const all = list.withGroups([
  client('a', 'Бакиров Азамат', { cardNumber: '100245', balance: 150.1, totalPaid: 3000, checks: 3, lastVisitAt: '2026-12-20T06:00:00Z' }),
  client('b', 'Асанова Айгуль', { cardNumber: '12345678', fromApp: true, groupId: 'g3', balance: 20.2, totalPaid: 9000, checks: 1, lastVisitAt: '2026-11-01T06:00:00Z' }),
  client('c', 'Омуров Нурлан', { birthday: '1990-05-09', lastVisitAt: '2026-08-01T06:00:00Z' }),
  client('d', 'Удалённый', { archived: true }),
  client('e', 'Жданов', { groupId: 'gone' }),
], groups);
const ids = (filters = {}, sort = { key: 'name', ascending: true }) => list.shownClients(all, { ...list.NO_FILTERS, ...filters }, sort, now).map(({ id }) => id).join('');

test('the list of clients is searched and filtered as on the web', () => {
  assert.equal(ids(), 'baec', 'without the trash, by name');
  assert.equal(ids({ search: 'асан' }), 'b');
  assert.equal(ids({ search: '1234 56' }), 'b', 'a part of the card');
  assert.equal(ids({ search: '12' }), '', 'two figures are not a card yet');
  assert.equal(ids({ groups: ['g3', 'gone'] }), 'be');
  assert.equal(ids({ source: 'app' }), 'b');
  assert.equal(ids({ source: 'cafe' }), 'aec');
  assert.equal(ids({ bonus: 'yes' }), 'ba');
  assert.equal(ids({ bonus: 'no' }), 'ec');
  assert.equal(ids({ visit: '30' }), 'a');
  assert.equal(ids({ visit: 'lost30' }), 'bc');
  assert.equal(ids({ visit: 'lost90' }), 'c');
  assert.equal(ids({ visit: 'never' }), 'e');
});

test('a column sorts from the largest and the latest, then the other way', () => {
  same(list.nextSort({ key: 'name', ascending: true }, 'total'), { key: 'total', ascending: false });
  same(list.nextSort({ key: 'total', ascending: false }, 'total'), { key: 'total', ascending: true });
  same(list.nextSort({ key: 'total', ascending: true }, 'visit'), { key: 'visit', ascending: false });
  same(list.nextSort({ key: 'total', ascending: true }, 'group'), { key: 'group', ascending: true });
  assert.equal(ids({}, { key: 'total', ascending: false }), 'baec', 'equal ones by name');
  assert.equal(ids({}, { key: 'visit', ascending: false }), 'abce');
});

test('the sums and the Excel sheet take every client found', () => {
  const rows = list.shownClients(all, list.NO_FILTERS, { key: 'name', ascending: true }, now);
  assert.equal(list.sumOf(rows, 'balance'), 170.3);
  assert.equal(list.sumOf(rows, 'checks'), 4);
  const columns = ['name', 'percent', 'balance', 'visit', 'birthday'].map((key) => list.COLUMNS.find((column) => column.key === key));
  const sheet = list.clientSheet(rows, columns);
  same(sheet.columns[2], { label: 'Бонусы', width: 17, format: '# ##0.##' });
  same(sheet.rows[0], ['Асанова Айгуль', 7.5, 20.2, '01.11.2026', '']);
  same(sheet.rows[3], ['Омуров Нурлан', 5, 0, '01.08.2026', '09.05.1990']);
  assert.equal(spaces(list.shownText(columns[2], rows[0])), '20,20 с');
  same(rows[2].group, '—', 'a group that is gone');
});

const programs = { maxBonusPercent: 50, welcomeBonus: 99.5, bonusLevels: true, discountLevels: false, groups };

test('the programmes form starts from the server and goes back unchanged', () => {
  const draft = rules.programsDraft(programs);
  same(draft, { maxBonusPercent: '50', welcomeBonus: '99,5', on: { bonus: true, discount: false },
    levels: { bonus: [{ groupId: 'g2', threshold: '10000,5' }], discount: [{ groupId: 'g3', threshold: '500' }] } });
  same(rules.programsInput(draft), { input: { maxBonusPercent: 50, welcomeBonus: 99.5, bonusLevels: true, discountLevels: false,
    levels: [{ groupId: 'g2', threshold: 10000.5 }, { groupId: 'g3', threshold: 500 }] } });
});

test('the programmes form says what is wrong with it', () => {
  const draft = rules.programsDraft(programs);
  const error = (patch) => rules.programsInput({ ...draft, ...patch }).error;
  assert.equal(error({ maxBonusPercent: '101' }), 'Оплата бонусами: целое число от 0 до 100%');
  assert.equal(error({ maxBonusPercent: '12,5' }), 'Оплата бонусами: целое число от 0 до 100%');
  assert.equal(error({ maxBonusPercent: '' }), 'Оплата бонусами: целое число от 0 до 100%');
  assert.equal(error({ welcomeBonus: '-1' }), 'Проверьте приветственный бонус');
  assert.equal(error({ levels: { bonus: [{ groupId: 'g2', threshold: '' }], discount: [] } }), 'В условиях перехода укажите сумму покупок и группу');
  assert.equal(error({ levels: { bonus: [{ groupId: '', threshold: '100' }], discount: [] } }), 'В условиях перехода укажите сумму покупок и группу');
  assert.equal(error({ levels: { bonus: [{ groupId: 'g2', threshold: '1' }, { groupId: 'g2', threshold: '2' }], discount: [] } }), 'Одна группа указана в условиях дважды');
  // An untouched row and an empty welcome bonus are not mistakes.
  const { input } = rules.programsInput({ ...draft, welcomeBonus: '', levels: { bonus: [{ groupId: '', threshold: ' ' }], discount: [] } });
  assert.equal(input.welcomeBonus, 0);
  same(input.levels, []);
});

test('what stands inside an excluded category is not offered again', () => {
  const data = {
    categories: [{ id: 'k', name: 'Кухня', parentId: null }, { id: 's', name: 'Супы', parentId: 'k' }, { id: 'l', name: 'Лапша', parentId: 's' },
      { id: 'b', name: 'Бар', parentId: null }],
    dishes: [{ id: '1', name: 'Борщ', categoryId: 's' }, { id: '2', name: 'Чай', categoryId: 'b' }, { id: '3', name: 'Кофе', categoryId: 'b' }],
    categoryIds: ['k'], dishIds: ['3'],
  };
  same(rules.insideCategory(data.categories, 'k'), ['Супы', 'Лапша']);
  same(rules.exclusionChoices(data, 'categories'), [{ id: 'b', name: 'Бар' }]);
  same(rules.exclusionChoices(data, 'dishes'), [{ id: '2', name: 'Чай', note: 'Бар' }]);
  same(rules.exclusionChoices({ ...data, categoryIds: [] }, 'categories').map(({ note }) => note ?? ''), ['', 'Кухня', 'Супы', '']);
});

test('guests of ordo + see a promotion as its kind says until it is set by hand', () => {
  assert.equal(promotions.guestsSee({ automatic: true, birthday: false }), true);
  assert.equal(promotions.guestsSee({ automatic: false, birthday: true, guestVisible: null }), true);
  assert.equal(promotions.guestsSee({ automatic: false, birthday: false }), false);
  assert.equal(promotions.guestsSee({ automatic: true, birthday: false, guestVisible: false }), false);
  assert.equal(promotions.guestsSee({ automatic: false, birthday: false, guestVisible: true }), true);
  // The choice is kept when the promotion is saved; an older server neither sends the field nor gets it.
  const saved = { ...promotions.template(), id: 'p', cafeId: 'c', updatedAt: 'x' };
  assert.equal(promotions.promotionBody(promotions.fields({ ...saved, guestVisible: false })).guestVisible, false);
  assert.equal('guestVisible' in promotions.promotionBody(promotions.fields(saved)), false);
});

test('the changes go to the loyalty addresses and say what happened', async () => {
  const calls = [], notes = [], refreshed = [];
  const call = (method) => async (url, body) => { calls.push(plain([method, url, body ?? null])); return { data: { added: 2, skipped: 1 } }; };
  const loyalty = load('services/api/loyalty.ts', {
    '@tanstack/react-query': { useQuery: (options) => options, useMutation: (options) => options,
      useQueryClient: () => ({ invalidateQueries: async ({ queryKey }) => { refreshed.push(plain(queryKey)); } }) },
    '@/lib/api': { api: { get: call('get'), post: call('post'), put: call('put'), patch: call('patch'), delete: call('delete') }, apiError: (error) => error.message },
    '@/lib/i18n': { useT: () => (text) => text },
    '@/store/notifications': { useNotifications: (pick) => pick({ push: ({ message }) => notes.push(message) }) },
  });
  const change = async (mutation, input) => { await mutation.onSuccess(await mutation.mutationFn(input), input); };
  const group = { name: 'Гости', program: 'bonus', percent: 5 };
  await change(loyalty.useSaveGroup(), { ...group, isDefault: false, id: 'g1' });
  await change(loyalty.useSaveGroup(), { ...group, isDefault: true });
  same(calls.splice(0), [['put', '/admin/loyalty/groups/g1', group], ['post', '/admin/loyalty/groups', { ...group, isDefault: true }]]);
  await change(loyalty.useArchiveClient(), { id: 'a', archived: false });
  await change(loyalty.useChangeBonuses(), { id: 'a', amount: -5, comment: 'ошибка' });
  await change(loyalty.useImportClients(), [{ name: 'Гость' }]);
  same(calls.splice(0), [['patch', '/admin/loyalty/clients/a/archive', { archived: false }],
    ['post', '/admin/loyalty/clients/a/bonuses', { amount: -5, comment: 'ошибка' }], ['post', '/admin/loyalty/clients/import', { rows: [{ name: 'Гость' }] }]]);
  same(notes, ['Группа сохранена', 'Группа сохранена', 'Клиент восстановлен', 'Бонусы списаны', 'Добавлено клиентов: 2, уже были: 1']);
  assert.equal(refreshed.length, 5);
  same(refreshed[0], ['admin', 'loyalty']);
  assert.equal(loyalty.failure(null, undefined, new Error('Нет связи')), 'Нет связи');
  assert.equal(loyalty.failure(null), '');
});
