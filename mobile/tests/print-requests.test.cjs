const test = require('node:test');
const assert = require('node:assert/strict');
const { createScreen, load } = require('./helpers/screen.cjs');
const { nativeThemeModules } = require('./helpers/native-theme.cjs');

const request = (id, patch = {}) => ({ id, source: 'request', status: 'pending', type: 'preliminary', orderId: `order-${id}`, orderNumber: id, orderSource: 'waiter',
  tableNumber: 4, waiterName: 'Официант', amount: '420', createdAt: '2026-12-28T10:00:00Z', voice: { text: `голос ${id}` }, ...patch });
const toast = load('src/features/requests/requestToast.ts', { '@/utils/format': { displayOrderNumber: (number) => `№${number}` } });
const native = { Platform: { OS: 'ios' }, StyleSheet: { create: (value) => value }, ActivityIndicator: 'ActivityIndicator', View: 'View', ScrollView: 'ScrollView' };

function requestsModule({ hooks, list, settings, sound = true, heard }) {
  return load('src/screens/waiter/receiptRequests.ts', {
    react: hooks, '@/features/requests/requestToast': toast, '@/lib/i18n': { useT: () => String },
    '@/lib/sound': { beep: async (kind) => heard.push(kind) },
    '@/services/api/settings': { usePublicSettings: () => settings },
    '@/services/api/waiter': { useReceiptPrintRequests: (enabled) => enabled ? list : { data: undefined } },
    '@/services/waiterVoice': { waiterVoice: { enqueue: (text) => heard.push(text) } },
    '@/services/waiterVoiceSettings': { waiterNotificationSoundEnabled: () => sound },
    '@/store/notifications': { useNotifications: (select) => select({ push: ({ message }) => heard.push(message) }) },
  });
}

/** The till with the list the server gives; `waiting` is what the strip counts, `heard` what the cashier was told. */
function till({ rows = [], register = null, enabled = true, ready = true, ...options } = {}) {
  const screen = createScreen();
  const heard = [], list = { data: rows }, settings = { isSuccess: ready, data: { receiptPrintRegister: register } }, props = { enabled };
  const { useWaitingPrintRequests } = requestsModule({ hooks: screen.hooks, list, settings, heard, ...options });
  let waiting;
  screen.show(function Till() { waiting = useWaitingPrintRequests(props.enabled); return null; }, props);
  return { heard, settings, props, draw: screen.draw, waiting: () => waiting.map(({ id }) => id), update: (next) => { list.data = next; screen.draw(); } };
}

test('a new request is told once, what waited before the till opened only stays on the strip', () => {
  const env = till({ rows: [request('1'), request('o', { source: 'order', status: null })] });
  assert.deepEqual(env.waiting(), ['1']);
  assert.deepEqual(env.heard, []);
  env.update([request('1'), request('2', { type: 'receipt', orderSource: 'pickup' })]);
  assert.deepEqual(env.waiting(), ['1', '2']);
  assert.deepEqual(env.heard, ['notify', 'Заявка на печать чека · Самовывоз · №2 · Официант', 'голос 2']);
  // Taken by another cashier, then printed: nothing is told again.
  env.update([request('2', { status: 'approved' })]);
  env.update([]);
  assert.deepEqual(env.waiting(), []);
  assert.equal(env.heard.length, 3);
});

test('two requests at once give one sound; a sound switched off keeps the message', () => {
  const both = [request('1'), request('2')];
  const env = till();
  env.update(both);
  assert.deepEqual(env.heard, ['notify', 'Заявка на печать счёта · Стол 4 · №1 · Официант', 'голос 1',
    'Заявка на печать счёта · Стол 4 · №2 · Официант', 'голос 2']);
  const silent = till({ sound: false });
  silent.update(both);
  assert.equal(silent.heard.includes('notify'), false);
  assert.equal(silent.heard.length, 4);
});

test('while a till prints by itself only what it has not printed in 25 seconds waits for the cashier', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000 });
  const env = till({ register: { id: 'r1', name: 'Касса 1' } });
  env.update([request('1')]);
  t.mock.timers.tick(10_000);
  env.update([request('1'), request('2')]);
  assert.deepEqual(env.waiting(), []);
  // The first one is printed in time and is never heard of.
  env.update([request('2')]);
  t.mock.timers.tick(20_000);
  env.draw();
  assert.deepEqual(env.waiting(), []);
  assert.deepEqual(env.heard, []);
  t.mock.timers.tick(5_100);
  env.draw();
  assert.deepEqual(env.waiting(), ['2']);
  assert.equal(env.heard.filter((entry) => entry === 'notify').length, 1);
  // The owner turns it off: a new request is the cashier's at once.
  env.settings.data = { receiptPrintRegister: null };
  env.update([request('2'), request('3')]);
  assert.deepEqual(env.waiting(), ['2', '3']);
  assert.equal(env.heard.filter((entry) => entry === 'notify').length, 2);
});

test('without the right to print, or before the settings are known, nothing waits', () => {
  const env = till({ rows: [request('1')], enabled: false });
  assert.deepEqual(env.waiting(), []);
  const early = till({ rows: [request('1')], ready: false });
  early.update([request('1'), request('2')]);
  assert.deepEqual(early.waiting(), []);
  early.settings.isSuccess = true;
  early.draw();
  assert.deepEqual(early.waiting(), ['1', '2']);
  assert.deepEqual(early.heard, []);
});

function printRequests({ rows, pos = null, settings = {}, permission = true, list = {} }) {
  const screen = createScreen();
  const notices = [], sent = [];
  const send = (action) => ({ mutateAsync: async (id) => { sent.push([action, id]); } });
  const publicSettings = { isSuccess: true, data: settings };
  const module = load('src/screens/waiter/PrintRequests.tsx', {
    react: screen.hooks, 'react-native': native, ...nativeThemeModules(native),
    '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' },
    '@/components/FastPressable': { FastPressable: 'FastPressable' }, '@/components/typography': { Text: 'Text' }, '@/components/ui': { Button: 'Button' },
    '@/hooks/usePermissions': { usePermissions: () => ({ canAction: () => permission }) }, '@/lib/api': { apiError: (error) => error.message },
    '@/lib/i18n': { useT: () => String }, '@/services/api/settings': { usePublicSettings: () => publicSettings },
    '@/services/api/waiter': {
      useReceiptPrintRequests: () => ({ data: rows, isPending: false, ...list }),
      useReceiptPrintActions: () => ({ approve: send('approve'), printed: send('printed'), reject: send('reject') }),
    },
    '@/store/notifications': { useNotifications: (select) => select({ push: ({ message, type }) => notices.push([message, type]) }) },
    '@/theme/pos': { posLayout: {}, usePosPalette: () => pos }, './pos/PosParts': { Tile: 'Tile' },
    '@/utils/format': { displayOrderNumber: (number) => `№${number}`, money: (value) => `${value} с`, timeHM: () => '16:00' },
    './receiptRequests': requestsModule({ hooks: screen.hooks, list: {}, settings: publicSettings, heard: [] }),
    './useReceiptPrinter': { useReceiptPrinter: () => async (orderId, { preliminary, requestId }) => { sent.push(['print', orderId, preliminary, requestId]); } },
  });
  return { ...module, ...screen, notices, sent };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('the strip names a single request, counts several and opens the list', () => {
  let opened = 0;
  const env = printRequests({ rows: [] });
  const show = (requests) => env.show(env.PrintRequestsStrip, { requests, onOpen: () => { opened += 1; } });
  show([]);
  assert.equal(env.content(), '');
  show([request('1')]);
  assert.equal(env.content(), 'Заявка на печать: Счёт · Стол 4 · №1 · Официант · Нажмите, чтобы напечатать');
  show([request('1', { type: 'receipt', orderSource: 'delivery' })]);
  assert.match(env.content(), /^Заявка на печать: Чек · Доставка · №1/);
  show([request('1'), request('2')]);
  assert.equal(env.content(), 'Заявки на печать: 2 · Нажмите, чтобы напечатать');
  env.act(env.all().find(({ type }) => type === 'FastPressable'));
  assert.equal(opened, 1);
});

for (const [place, pos, button] of [['a phone', null, 'Button'], ['the wide till', { tile: '#333333' }, 'Tile']]) {
  test(`${place}: requests first, then what may be printed; print and refuse`, async () => {
    const rows = [request('1'), request('2', { status: 'approved' }), request('3', { source: 'order', status: null, type: 'receipt', orderSource: 'pickup' })];
    const env = printRequests({ rows, pos, settings: { receiptPrintRegister: { name: 'Касса 1' } } });
    env.show(env.PrintRequestsWindow, { onClose() {} });
    const text = env.content();
    assert.match(text, /Заявки официантов сразу печатает «Касса 1»\. Здесь остаётся то, что не напечаталось\./);
    assert.ok(text.indexOf('Заявки официантов', 60) < text.indexOf('Счёт · Стол 4'));
    assert.ok(text.indexOf('Доступные к печати') < text.indexOf('Чек · Самовывоз'));
    assert.match(text, /№1 · Официант · 16:00/);
    const buttons = () => env.all().filter(({ type }) => type === button);
    const labels = buttons().map(({ props }) => props.accessibilityLabel ?? props.label);
    // An approved request is already taken by a till: it can only be printed again.
    assert.deepEqual(labels, ['Отклонить: Счёт · Стол 4', 'Напечатать: Счёт · Стол 4', 'Напечатать: Счёт · Стол 4', 'Напечатать: Чек · Самовывоз']);
    env.act(buttons()[1]);
    await settle(); env.draw();
    assert.deepEqual(env.sent, [['approve', '1'], ['print', 'order-1', true, '1'], ['printed', '1']]);
    assert.deepEqual(env.notices, [['Счёт №1 распечатан', 'success']]);
    env.sent.length = 0;
    env.act(buttons()[3]);
    await settle(); env.draw();
    assert.deepEqual(env.sent, [['print', 'order-3', false, undefined]]);
    env.sent.length = 0;
    env.act(buttons()[0]);
    await settle(); env.draw();
    assert.deepEqual(env.sent, [['reject', '1']]);
    assert.deepEqual(env.notices.at(-1), ['Заявка отклонена', 'success']);
  });
}

test('the owner may leave only the requests in the list; an error offers to try again', () => {
  const only = printRequests({ rows: [], settings: { receiptPrintRequestsOnly: true } });
  only.show(only.PrintRequestsWindow, { onClose() {} });
  assert.match(only.content(), /Заявок на печать нет/);
  assert.doesNotMatch(only.content(), /Доступные к печати/);
  let again = 0;
  const failed = printRequests({ rows: undefined, list: { isError: true, error: new Error('нет связи'), refetch: async () => { again += 1; } } });
  failed.show(failed.PrintRequestsWindow, { onClose() {} });
  assert.match(failed.content(), /нет связи/);
  failed.act(failed.all().find(({ props }) => props.title === 'Повторить'));
  assert.equal(again, 1);
});

for (const pos of [null, { muted: '#9B9B9B' }]) {
  test(`«Печать чека» in «Функции» counts the waiting requests on ${pos ? 'the wide till' : 'a phone'}`, () => {
    const screen = createScreen();
    const colors = { red: '#CC1000', onColor: '#FFFFFF' };
    const { TerminalFunctions } = load('src/screens/waiter/TerminalFunctions.tsx', {
      react: screen.hooks, 'react-native': { ...native, useWindowDimensions: () => ({ width: pos ? 1280 : 390 }) }, ...nativeThemeModules(native),
      '@tanstack/react-query': { useQueryClient: () => ({}) },
      '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' }, '@/components/FastPressable': { FastPressable: 'FastPressable' },
      '@/components/PwaIcon': { PwaIcon: 'PwaIcon' }, '@/components/typography': { Text: 'Text', Alert: {} },
      '@/features/cash-shifts/CashShiftControls': { cashRegisterName: () => null, useCashShift: () => ({}) },
      '@/hooks/usePermissions': { usePermissions: () => ({ canAction: () => false }) }, '@/store/auth': { useAuth: () => null },
      '@/store/terminalLock': { useTerminalLock: () => null }, '@/lib/workspaces': {}, '@/navigation/adminWorkspaceNavigation': {},
      '@/lib/i18n': { useT: () => String }, '@/theme/pos': { usePosPalette: () => pos },
      './lockTerminal': {}, './officeActions': { OFFICE_GROUP_LABEL: 'Офис', useOfficeActions: () => [] },
      './pos/PosParts': { PosDialog: 'PosDialog', Tile: 'Tile', TileGrid: 'TileGrid', tileText: () => ({ ...colors }), PosBadge: 'PosBadge' },
    });
    const props = { visible: true, canWork: true, onClose() {}, onPrintQueue() {}, onProfile() {}, onCashShift() {}, onWarehouse() {} };
    const count = () => pos ? screen.all().find(({ type }) => type === 'PosBadge' )?.props.count : screen.content().match(/Печать чека · (\d+)/)?.[1];
    screen.show(TerminalFunctions, { ...props, printRequests: 2 });
    assert.equal(Number(count()), 2);
    screen.show(TerminalFunctions, { ...props, printRequests: 0 });
    assert.ok(!Number(count() ?? 0));
    assert.match(screen.content(), /Печать чека/);
  });
}
