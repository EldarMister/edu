// The pages of ordo + in «Маркетинг» at work: the import of clients, the programmes, the exclusions, the list with its report and trash.
const assert = require('node:assert/strict');
const test = require('node:test');
const { createScreen, load } = require('./helpers/screen.cjs');

const DIR = 'src/features/marketing/';
const groups = [
  { id: 'g1', name: 'Гости', program: 'bonus', percent: 5, isDefault: true, threshold: null, clients: 1 },
  { id: 'g2', name: 'Постоянные', program: 'bonus', percent: 10, isDefault: false, threshold: 10000, clients: 0 },
];
const client = (id, name, rest) => ({ id, name, cardNumber: '12345678', birthday: null, comment: null, groupId: 'g1', fromApp: false, joined: false, balance: 100,
  totalPaid: 900, checks: 3, lastVisitAt: null, createdAt: '2026-12-01T05:00:00.000Z', archived: false, ...rest });
const figures = { revenue: 900, profit: null, checks: 3, avgCheck: 300, spent: 50, earned: 45 };
const report = { client: { ...client('a', 'Асанова Айгуль'), group: groups[0] }, range: { from: '2026-12-01', to: '2026-12-02' }, today: { ...figures, checks: 0 }, total: figures,
  days: [{ ...figures, day: '2026-12-01' }, { ...figures, day: '2026-12-02', revenue: 0, checks: 0 }],
  methods: { cash: { amount: 600, checks: 2 }, card: { amount: 0, checks: 0 }, qr: { amount: 250, checks: 1 }, bonuses: { amount: 50, checks: 1 }, other: { amount: 0, checks: 0 } },
  dishes: [{ name: 'Борщ', quantity: 2, revenue: 500 }],
  recentChecks: [{ id: 'o1', orderNumber: 17, closedAt: '2026-12-01T09:00:00Z', total: 300, refunded: true, discount: 0, spent: 50, earned: 15 }],
  entries: [{ id: 'e1', kind: 'manual', amount: -20, balance: 80, comment: 'ошибка', actorName: 'Админ', createdAt: '2026-12-01T09:00:00Z', orderNumber: null }] };

/** The section with the real pages, rules and tables around opaque parts of the app; `sent` collects what is saved. */
function section({ wide = false, editable = true, data = {}, file, workbook } = {}) {
  const screen = createScreen(), sent = [], shared = [];
  const answers = {
    useClients: { clients: [client('a', 'Асанова Айгуль', { fromApp: true }), client('b', 'Бакиров Азамат', { archived: true })], groups },
    useClientGroups: groups, usePrograms: { maxBonusPercent: 50, welcomeBonus: 0, bonusLevels: false, discountLevels: false, groups },
    useExclusions: { categories: [{ id: 'k', name: 'Кухня', parentId: null }, { id: 's', name: 'Супы', parentId: 'k' }, { id: 'r', name: 'Бар', parentId: null }],
      dishes: [{ id: '1', name: 'Борщ', categoryId: 's', price: 250, excludeFromDiscounts: false }, { id: '2', name: 'Чай', categoryId: 'r', price: 40, excludeFromDiscounts: true }],
      categoryIds: ['k'], dishIds: ['2', 'gone'] },
    useClientReport: report,
    ...data,
  };
  const query = (name) => () => ({ data: answers[name], isPending: !answers[name], isError: false, error: null, isFetching: false, refetch() {} });
  const mutation = (name) => () => ({ isPending: false, error: null, reset() {}, mutate(input, options) { sent.push([name, input]); options?.onSuccess?.(); } });
  const known = {
    react: screen.hooks,
    'react-native': { StyleSheet: { create: (value) => value }, useWindowDimensions: () => ({ width: wide ? 1280 : 390, height: 800 }), ActivityIndicator: 'ActivityIndicator' },
    buffer: require('node:buffer'),
    axios: { isAxiosError: (error) => !!error?.isAxiosError },
    'expo-document-picker': { getDocumentAsync: async () => ({ canceled: !file, assets: file && [file] }) },
    'expo-file-system/legacy': { EncodingType: { Base64: 'base64' }, readAsStringAsync: async () => Buffer.from(file.text).toString('base64') },
    '@/lib/i18n': { useT: () => (text) => text, translate: (text) => text, useLocale: () => 'ru' },
    '@/lib/api': { api: { post: async (...args) => { sent.push([args[0]]); return { data: await workbook() }; } }, apiError: (error) => error.message },
    '@/theme': { colors: new Proxy({}, { get: (_, name) => String(name) }), spacing: new Proxy({}, { get: () => 8 }), radius: new Proxy({}, { get: () => 8 }),
      fontSize: new Proxy({}, { get: () => 14 }), shadow: {} },
    '@/hooks/usePermissions': { usePermissions: () => ({ canEditSection: () => editable, canSection: () => true, canAction: () => true }) },
    '@/hooks/useColumnPreference': { useColumnPreference: () => [[], () => {}] },
    '@/components/EditorNavigationGuard': { useEditorDirty: () => ({ markSaved() {}, confirmClose: (next) => next() }), confirmEditorNavigation: (next) => next() },
    '@/components/useGuardedEditorClose': { useGuardedEditorClose: (_, close) => ({ close, markSaved() {} }) },
    '@/screens/admin/RecordCards': { RecordCard: 'RecordCard', RecordMetric: 'RecordMetric', recordText: {}, useRecordCards: () => !wide },
    '@/screens/admin/StatisticsCharts': new Proxy({}, { get: (_, name) => name === 'useViz' ? () => ({ viz: ['1', '2', '3', '4', '5'] }) : String(name) }),
    get '@/screens/admin/ReportPeriodFilter'() { return { ReportPeriodFilter: 'ReportPeriodFilter', ...load('src/screens/admin/reportPeriod.ts', modules) }; },
    '@/screens/admin/WarehouseFilters': { visibleWarehouseColumns: (saved, defaults) => saved.length ? saved : defaults },
    '@/screens/admin/print': { shareCsv: async (...args) => { shared.push(args); } },
    '@/features/finance/output': { useReportOutput: () => ({ busy: false, error: '', print() {}, exportFile() {} }), shareFinanceWorkbook: async () => {} },
    '@/features/finance/register-output': { registerHtml: () => '' }, '@/features/finance/workbook': { financeWorkbook: () => '' },
    '@/services/api/menuWorkspace': { useMenuCostRows: () => ({ rows: [{ dishId: '2', variantId: null, foodCost: 7 }] }) },
    '@/services/api/loyalty': { programLabels: { bonus: 'Бонусы', discount: 'Скидка' }, failure: (...errors) => errors.find(Boolean)?.message ?? '',
      ...Object.fromEntries(['useClients', 'useClientGroups', 'usePrograms', 'useExclusions', 'useClientReport'].map((name) => [name, query(name)])),
      ...Object.fromEntries(['useSaveGroup', 'useRemoveGroup', 'useSavePrograms', 'useSaveExclusions', 'useSaveClient', 'useArchiveClient', 'useChangeBonuses', 'useImportClients']
        .map((name) => [name, mutation(name)])) },
  };
  const own = {};
  const modules = new Proxy({}, { has: () => true, get(_, name) {
    if (name in known) return known[name];
    const real = { '@/features/finance/format': 'src/features/finance/format.ts', '@/utils/format': 'src/utils/format.ts', '@/utils/calendarDate': 'src/utils/calendarDate.ts' }[name]
      ?? (name.startsWith('./') && [name + '.tsx', name + '.ts'].map((file) => DIR + file.slice(2)).find((path) => require('node:fs').existsSync(require('node:path').join(__dirname, '..', path))));
    if (real) return own[real] ??= load(real, modules);
    // Any other part of the app stays a node with its own name.
    return new Proxy({}, { get: (_target, part) => String(part) });
  } });
  const named = (type, title) => screen.all().find((node) => node.type === type && (node.props.title === title || node.props.label === title || node.props.accessibilityLabel === title));
  return { ...screen, sent, shared, named, open: (page, props) => screen.show(modules['./' + page][page], props),
    press: async (title) => { screen.act(named('Button', title) ?? screen.all().find((node) => node.type === 'FastPressable' && (node.props.accessibilityLabel === title || screen.text(node) === title)));
      await new Promise((done) => setTimeout(done)); screen.draw(); },
    fill: (label, value) => { named('TextInput', label).props.onChangeText(value); screen.draw(); } };
}

test('a CSV of clients is shown before it is sent, and unknown groups stop it', async () => {
  const props = { groups, onClose() {} };
  const file = (text) => ({ uri: 'file://1', name: 'Клиенты.csv', text });
  const good = section({ file: file('ФИО;Номер карты;Группа;Бонусы\nОмуров Нурлан;100245;постоянные;150\nГость;;;') });
  good.open('ClientImport', props);
  assert.equal(good.named('Button', 'Добавить').props.disabled, true);
  await good.press('Выбрать файл');
  assert.equal(good.all().filter(({ type }) => type === 'RecordCard').length, 2);
  await good.press('Добавить: 2');
  assert.deepEqual(good.sent, [['useImportClients', [{ name: 'Омуров Нурлан', cardNumber: '100245', group: 'постоянные', balance: 150 }, { name: 'Гость' }]]]);
  await good.press('Скачать шаблон');
  assert.deepEqual(good.shared, [['Шаблон клиентов', [['ФИО', 'Номер карты', 'Группа', 'Бонусы'], ['Асанова Айгуль', '100245', 'Гости', '150']]]]);

  const wrong = section({ file: file('ФИО;Группа\nОмуров Нурлан;Друзья') });
  wrong.open('ClientImport', props);
  await wrong.press('Выбрать файл');
  assert.match(wrong.content(), /Нет таких групп: Друзья\./);
  assert.equal(wrong.named('Button', 'Добавить: 1').props.disabled, true);

  const empty = section({ file: { uri: 'file://2', name: 'photo.png', mimeType: 'image/png', text: '' } });
  empty.open('ClientImport', props);
  await empty.press('Выбрать файл');
  assert.match(empty.content(), /Подойдёт таблица CSV, XLS или XLSX/);
});

test('an Excel table is read by the server, and a refusal asks for a CSV', async () => {
  const file = { uri: 'file://1', name: 'Клиенты.XLSX', text: '' };
  const read = section({ wide: true, file, workbook: () => ({ headings: ['ФИО', 'Карта'], rows: [['Омуров Нурлан', '100245']] }) });
  read.open('ClientImport', { groups, onClose() {} });
  await read.press('Выбрать файл');
  assert.deepEqual(read.sent, [['/admin/warehouse/ingredients/import/read']]);
  await read.press('Добавить: 1');
  assert.deepEqual(read.sent[1], ['useImportClients', [{ name: 'Омуров Нурлан', cardNumber: '100245' }]]);

  const fail = async (error) => {
    const screen = section({ file, workbook: () => { throw Object.assign(new Error('Нет связи'), { isAxiosError: true }, error); } });
    screen.open('ClientImport', { groups, onClose() {} });
    await screen.press('Выбрать файл');
    return screen.content();
  };
  assert.match(await fail({ response: { status: 403 } }), /Сохраните таблицу в формате CSV/);
  assert.match(await fail({}), /Нет связи/);
});

test('the programmes: a new condition is checked and saved, a reader only looks', async () => {
  const screen = section({ wide: true });
  screen.open('LoyaltyProgramsPage');
  assert.equal(screen.named('Button', 'Сохранить').props.disabled, true);
  await screen.press('Есть');
  await screen.press('Сохранить');
  assert.match(screen.content(), /Есть несохранённые изменения/);
  screen.draw();
  assert.deepEqual(screen.sent, [['useSavePrograms', { maxBonusPercent: 50, welcomeBonus: 0, bonusLevels: true, discountLevels: false,
    levels: [{ groupId: 'g2', threshold: 10000 }] }]]);
  await screen.press('Убрать условие');
  await screen.press('Добавить');
  screen.fill('Сумма покупок', '5000');
  await screen.press('Сохранить');
  assert.match(screen.content(), /В условиях перехода укажите сумму покупок и группу/);
  assert.equal(screen.sent.length, 1);
  screen.named('Select', 'Группа').props.onChange('g1');
  screen.draw();
  await screen.press('Сохранить');
  assert.deepEqual(screen.sent[1][1].levels, [{ groupId: 'g1', threshold: 5000 }]);

  const reader = section({ editable: false });
  reader.open('LoyaltyProgramsPage');
  assert.equal(reader.named('Button', 'Сохранить'), undefined);
  assert.equal(reader.named('TextInput', 'Приветственный бонус').props.editable, false);
});

test('the exclusions add and take away without touching the other list', async () => {
  const screen = section({ wide: true });
  screen.open('LoyaltyExclusionsPage');
  assert.match(screen.content(), /Кухня/);
  assert.match(screen.content(), /Супы/);
  assert.match(screen.content(), /Товар удалён/);
  assert.match(screen.content(), /без этого списка: 1\./);
  await screen.press('Убрать из исключений: Чай');
  assert.deepEqual(screen.sent.pop(), ['useSaveExclusions', { categoryIds: ['k'], dishIds: ['gone'] }]);
  await screen.press('Добавить');
  assert.equal(screen.all().filter(({ type }) => type === 'FormCheckbox').length, 1, 'only the bar is left');
  screen.named('FormCheckbox', 'Бар').props.onChange();
  screen.draw();
  await screen.press('Добавить: 1');
  assert.deepEqual(screen.sent.pop(), ['useSaveExclusions', { categoryIds: ['k', 'r'], dishIds: ['2', 'gone'] }]);
});

test('every page draws on a phone and on a tablet, also while loading', () => {
  for (const wide of [false, true]) {
    for (const page of ['ClientsPage', 'ClientGroupsPage', 'LoyaltyProgramsPage', 'LoyaltyExclusionsPage']) {
      const full = section({ wide });
      full.open(page);
      assert.ok(!full.all().some(({ type }) => type === 'AdminLoadingSkeleton') && full.all().length > 2, page);
      const loading = section({ wide, data: { useClients: undefined, useClientGroups: undefined, usePrograms: undefined, useExclusions: undefined } });
      loading.open(page);
      assert.ok(loading.all().some(({ type }) => type === 'AdminLoadingSkeleton'), page);
    }
  }
});

test('the report of a client: his figures, checks and bonuses; his check opens from it', async () => {
  const screen = section({ wide: true });
  screen.open('ClientReportPage', { id: 'a', onClose() {} });
  assert.match(screen.content(), /покупок не было/);
  assert.match(screen.content(), /№17возврат/);
  assert.match(screen.content(), /Изменено вручнуюошибка · Админ/);
  assert.doesNotMatch(screen.content(), /Прибыль|Скидка клиента/, 'no right to see costs, no discounts given');
  assert.deepEqual(screen.all().find(({ type }) => type === 'DonutChart').props.parts.map(({ name, value }) => [name, value]), [['Наличные', 600], ['QR-код', 250], ['Бонусы', 50]]);
  await screen.press('Чеки');
  assert.deepEqual(screen.all().find(({ type }) => type === 'DonutChart').props.parts.map(({ value }) => value), [2, 1, 1]);
  await screen.press('Неделя');
  assert.deepEqual(screen.all().find(({ type }) => type === 'TrendChart').props.series[0].values, [900]);
  await screen.press('№17');
  assert.equal(screen.all().find(({ type }) => type === 'MovementSourcePage').props.movement.sourceId, 'o1');

  const bare = section({ data: { useClientReport: { ...report, days: [], dishes: [], recentChecks: [], entries: [], methods: {} } } });
  bare.open('ClientReportPage', { id: 'a', onClose() {} });
  assert.match(bare.content(), /Бонусов пока не было/);
});

test('the list opens the editor of a client, the bonuses and the trash', async () => {
  const screen = section({ wide: true });
  screen.open('ClientsPage');
  const register = () => screen.all().find(({ type }) => type === 'FinanceRegister');
  assert.deepEqual(register().props.rows.map(({ id }) => id), ['a'], 'the trash is apart');
  const menu = register().props.rows[0].action.props.children[1].props.actions;
  assert.deepEqual(menu.map(({ label }) => label), ['Отчёт', 'Изменить бонусы', 'Удалить']);
  menu[1].onAction();
  screen.draw();
  assert.match(screen.content(), /Сейчас бонусов/);
  menu[2].onAction();
  screen.draw();
  screen.all().find(({ type }) => type === 'WarehouseConfirmDialog').props.onConfirm();
  assert.deepEqual(screen.sent, [['useArchiveClient', { id: 'a', archived: true }]]);
  const [, , buttons] = register().props.tools.props.children;
  buttons.props.children.find(({ props }) => props.label === 'Корзина').props.onPress();
  screen.draw();
  assert.ok(screen.named('WarehouseWorkspace', 'Корзина клиентов'));
});

test('a new group goes with its percent, and the group of newcomers cannot give that up', async () => {
  const screen = section();
  screen.open('ClientGroupsPage', { create: true });
  screen.fill('Процент', '7,5');
  await screen.press('Добавить');
  assert.match(screen.content(), /Введите название группы/);
  screen.all().find(({ type, props }) => type === 'TextInput' && props.placeholder === 'Например, Постоянные гости').props.onChangeText(' Друзья ');
  screen.draw();
  await screen.press('Добавить');
  assert.deepEqual(screen.sent, [['useSaveGroup', { name: 'Друзья', program: 'bonus', percent: 7.5, isDefault: false, id: undefined }]]);
  const rows = screen.all().find(({ type }) => type === 'FinanceRegister').props.rows;
  rows[0].action.props.children[0].props.onPress();
  screen.draw();
  assert.equal(screen.named('Switch', 'Попадают в эту группу').props.disabled, true);
});
