const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, modules = {}) {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }, fileName: file,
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

const workspaces = load('src/lib/workspaces.ts', { './permissions': permissions });
const navigation = load('src/navigation/adminWorkspaceNavigation.ts');
const cashier = (office, extra = {}) => ({ id: 'cashier', role: 'WAITER', permissions: { terminalAccess: true, adminAccess: false, office, ...extra } });

test('the back office opens only for staff of the cash desk with a granted part', () => {
  const user = cashier({ menu: 'view' });
  assert.equal(workspaces.accessForUser(user).office, true);
  assert.equal(workspaces.canOpenWorkspace(user, 'office'), true);
  assert.equal(workspaces.homeWorkspace(user), 'terminal');
  assert.equal(workspaces.activeWorkspace(user, 'office'), 'office');
  assert.equal(workspaces.workspaceRole(user, 'office'), 'ADMIN');
  // Nothing granted, a revoked right, the panel itself and the owner: no back office, the usual workspace instead.
  assert.equal(workspaces.activeWorkspace(cashier({}), 'office'), 'terminal');
  assert.equal(workspaces.canOpenWorkspace(cashier(undefined), 'office'), false);
  const admin = { id: 'a', role: 'ADMIN', permissions: { terminalAccess: true, adminAccess: true, office: { menu: 'full' } } };
  assert.equal(workspaces.canOpenWorkspace(admin, 'office'), false);
  assert.equal(workspaces.activeWorkspace(admin, 'office'), 'admin');
  assert.equal(workspaces.canOpenWorkspace({ id: 'o', role: 'OWNER' }, 'office'), false);
  // The server's own workplace flags decide the till, the office follows from the rights.
  assert.equal(workspaces.canOpenWorkspace({ ...user, access: { terminal: false, admin: false, production: 'kitchen' } }, 'office'), false);
  assert.equal(workspaces.canOpenWorkspace({ ...user, access: { terminal: true, admin: false, production: null } }, 'office'), true);
});

test('the back office gives the granted parts and none of the rights of the till or the panel', () => {
  const rights = (office) => {
    const { sections, actions, readOnlySections } = workspaces.workspacePermissions(cashier(office, { actions: { acceptOrderPayments: true, refundChecks: true } }), 'office');
    const on = (group) => Object.keys(group).filter((key) => group[key]);
    return plain({ sections: on(sections), actions: on(actions), readOnly: readOnlySections });
  };
  assert.deepEqual(rights({ cashShifts: 'view' }), { sections: [], actions: ['financeCashShifts'], readOnly: [] });
  assert.deepEqual(rights({ menu: 'view', tables: 'full' }), { sections: ['tables', 'menu'], actions: [], readOnly: ['menu'] });
  assert.deepEqual(rights({ menu: 'full' }).actions, ['editMenu']);
  assert.deepEqual(rights({ statistics: 'view', journal: 'view' }), { sections: ['statistics', 'journal'], actions: [], readOnly: [] });
  assert.deepEqual(rights({ supplies: 'view' }), { sections: ['warehouse'], actions: ['warehouseCosts'], readOnly: ['warehouse'] });
  assert.deepEqual(rights({ supplies: 'full' }).actions.sort(), ['warehouseCosts', 'warehouseReceive']);
  const mixed = rights({ supplies: 'full', warehouse: 'view' });
  assert.deepEqual(mixed.actions.sort(), ['warehouseCosts', 'warehouseReceive', 'warehouseReports']);
  assert.deepEqual(mixed.readOnly, []);
  const warehouse = rights({ warehouse: 'full' }).actions;
  for (const action of ['warehouseReceive', 'warehouseTransfer', 'warehouseWriteoff', 'warehouseCount', 'warehouseRecipes', 'warehouseProduce', 'warehouseReports']) {
    assert.ok(warehouse.includes(action), action);
  }
  // Approvals and the warehouse's settings stay with the administrator.
  assert.ok(!warehouse.includes('warehouseApprove') && !warehouse.includes('warehouseSettings'));
  // The shifts right alone opens «Смены»; with the staff list it lifts the list's read-only mark, as on the server.
  assert.deepEqual(rights({ shifts: 'full' }), { sections: ['staff'], actions: ['closeShift'], readOnly: [] });
  assert.deepEqual(rights({ staff: 'view' }), { sections: ['staff'], actions: [], readOnly: ['staff'] });
  assert.deepEqual(rights({ staff: 'view', shifts: 'full' }).readOnly, []);
});

test('the bar of pages has one «Категории», no «Цехи» and nothing for «Приложения»', () => {
  const labels = (entries) => plain(entries).map(({ label }) => label);
  assert.deepEqual(labels(navigation.officeViews('menu', navigation.menuNavigation(true, true))),
    ['Товары', 'Техкарты', 'Полуфабрикаты', 'Ингредиенты', 'Упаковки', 'Категории']);
  assert.deepEqual(labels(navigation.officeViews('menu', navigation.menuNavigation(false, false))), ['Товары', 'Техкарты', 'Категории']);
  assert.deepEqual(labels(navigation.officeViews('tables', navigation.tablesNavigation)), ['Редактор столов', 'Список столов']);
  assert.deepEqual(labels(navigation.officeViews('apps', navigation.appsNav(true, true, true, true))), []);
  assert.deepEqual(labels(navigation.officeViews('audit', undefined)), []);
});

function tiles(user) {
  const calls = [];
  const auth = { user, setWorkspace: (workspace) => calls.push(['workspace', workspace]) };
  const module = load('src/screens/waiter/officeActions.ts', {
    react: { useMemo: (make) => make() },
    '@/components/EditorNavigationGuard': { confirmEditorNavigation: (next) => { calls.push(['guard']); next(); } },
    '@/lib/permissions': permissions,
    '@/lib/workspaces': workspaces,
    '@/store/auth': { useAuth: Object.assign((select) => select(auth), { getState: () => auth }) },
    '@/store/terminal': { useTerminalUi: { setState: (state) => calls.push(['target', state.officeTarget]) } },
  });
  return { actions: module.useOfficeActions(), calls };
}

test('«Функции» offer a tile for every granted part in the order of the PWA and open its page', () => {
  const all = Object.fromEntries(OFFICE_KEYS.map((key) => [key, 'full']));
  const { actions, calls } = tiles(cashier(all));
  assert.deepEqual(plain(actions.map(({ key }) => key)), plain(OFFICE_KEYS));
  assert.deepEqual(plain(actions.map(({ label }) => label)), plain(OFFICE_KEYS.map((key) => OFFICE_LABELS[key])));
  const pages = {};
  for (const action of actions) {
    calls.length = 0;
    action.open();
    assert.deepEqual(plain(calls.map(([kind]) => kind)), ['guard', 'target', 'workspace']);
    assert.equal(calls[2][1], 'office');
    const { userId, section, view } = calls[1][1];
    assert.equal(userId, 'cashier');
    pages[action.key] = view ? section + '/' + view : section;
  }
  assert.deepEqual(pages, { cashShifts: 'finance/cashShifts', transactions: 'finance/transactions', supplies: 'warehouse/supplies',
    warehouse: 'warehouse/balances', menu: 'menu/goods', tables: 'tables', staff: 'staff/employees', shifts: 'staff/shifts',
    statistics: 'stats/overview', journal: 'audit' });
  assert.deepEqual(plain(tiles(cashier({ journal: 'view', menu: 'view' })).actions.map(({ key }) => key)), ['menu', 'journal']);
  assert.equal(tiles(cashier({})).actions.length, 0);
  assert.equal(tiles({ id: 'o', role: 'OWNER' }).actions.length, 0);
  assert.equal(tiles(null).actions.length, 0);
});

function bars(props, mode = 'dark') {
  const back = [];
  const element = (type, attributes) => typeof type === 'function' ? type(attributes) : { type, attributes };
  const { OfficeBars } = load('src/navigation/OfficeBars.tsx', {
    react: { useRef: (current) => ({ current }), useEffect: (run) => { run(); } },
    'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
    'react-native': { View: 'View', ScrollView: 'ScrollView', StyleSheet: { create: (value) => value },
      BackHandler: { addEventListener: (_event, handler) => { back.push(handler); return { remove() {} }; } } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24 }) },
    '@/components/FastPressable': { FastPressable: 'FastPressable' },
    '@/components/typography': { Text: 'Text' },
    '@/theme/runtime': { useThemeMode: () => mode },
  });
  const tiles = [];
  const visit = (node) => {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FastPressable') tiles.push(node.attributes); else visit(node.attributes.children);
  };
  const tree = OfficeBars({ onSection() {}, onView() {}, onBack() {}, views: [], sections: [], section: '', ...props });
  visit(tree);
  const fill = (tile) => tile.children({ pressed: false }).attributes.style.at(-1).backgroundColor;
  return { tree, tiles, back, fill };
}

test('the bars lead back to the till, to the sections and to the pages of the open one', () => {
  const calls = [];
  const props = { section: 'menu', view: 'recipes', onSection: (key) => calls.push('section ' + key), onView: (key) => calls.push('view ' + key),
    onBack: () => calls.push('back'), sections: [{ key: 'menu', label: 'Меню' }, { key: 'warehouse', label: 'Поставки' }],
    views: [{ key: 'goods', label: 'Товары' }, { key: 'recipes', label: 'Техкарты' }] };
  const { tree, tiles, back, fill } = bars(props);
  assert.equal(tree.attributes.style.paddingTop, 24);
  assert.deepEqual(plain(tiles.map((tile) => tile.accessibilityLabel)), ['Назад', 'Меню', 'Поставки', 'Товары', 'Техкарты']);
  assert.deepEqual(plain(tiles.map((tile) => tile.accessibilityState?.selected ?? null)), [null, true, false, false, true]);
  // PWA pos.css: the open tile is blue, the second row darker than the first.
  assert.deepEqual(plain(tiles.map(fill)), ['#333333', '#2664D8', '#333333', '#1F1F1F', '#2664D8']);
  tiles.forEach((tile) => tile.onPress());
  assert.equal(back.length, 1);
  assert.equal(back[0](), true);
  assert.deepEqual(calls, ['back', 'section menu', 'section warehouse', 'view goods', 'view recipes', 'back']);
  const light = bars({ ...props, views: props.views.slice(0, 1) }, 'light');
  assert.equal(light.tiles.length, 3, 'a single page needs no bar');
  assert.equal(light.fill(light.tiles[0]), '#FFFFFF');
});
