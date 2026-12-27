// «Персонал → Станции»: how a station takes its orders, and the warning when nothing prints its tickets.
const assert = require('node:assert/strict');
const test = require('node:test');
const { createScreen, load } = require('./helpers/screen.cjs');
const { appModules } = require('./helpers/opaque.cjs');

const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const station = (id, name, patch) => ({ id, name, isActive: true, isBuiltIn: false, ...patch });

function page(data, width = 1280) {
  const screen = createScreen(), sent = [];
  const mutation = (name) => ({ isPending: false, mutateAsync: async (input) => { sent.push([name, input]); } });
  const modules = appModules(screen.hooks, {
    '@/store/auth': { useAuth: (select) => select({ user: { role: 'OWNER' } }) },
    '@/services/api/prepStations': { usePrepStations: () => ({ data, isSuccess: true }),
      usePrepStationMutations: () => ({ create: mutation('create'), update: mutation('update'), remove: mutation('remove') }) },
    './RecordCards': { RecordCard: 'RecordCard', RecordMetric: 'RecordMetric', useRecordCards: () => width < 640 },
  }, {}, width);
  const { PrepStationsPage } = load('src/screens/admin/PrepStationsPage.tsx', modules);
  screen.show(PrepStationsPage, {});
  const find = (type, label) => screen.all().find((node) => node.type === type && [node.props.accessibilityLabel, node.props.title].includes(label));
  return { ...screen, sent, has: (text) => screen.content().includes(text),
    open: (name) => screen.act(find('FastPressable', `Редактировать станцию: ${name}`)),
    add: () => screen.act(find('Button', 'Добавить станцию')), choose: (label) => screen.act(find('FastPressable', label)),
    checked: () => screen.all().filter((node) => node.props.accessibilityState?.checked).map((node) => node.props.accessibilityLabel),
    type: (value) => { find('Field', 'Название станции').props.onChangeText(value); screen.draw(); },
    save: async () => { screen.act(find('Button', 'Сохранить')); await new Promise(setImmediate); screen.draw(); } };
}
const WARNING = 'Бегунки сейчас никто не печатает.';

test('the list says how every station takes orders and which tickets nobody prints', () => {
  const data = [station('1', 'Бар', { orderMode: 'both', ticketsAskedAt: ago(1) }), station('2', 'Гриль', { orderMode: 'tickets', ticketsAskedAt: ago(4) }),
    station('3', 'Кухня'), station('4', 'Суши', { orderMode: 'tickets', isActive: false })];
  for (const width of [1280, 390]) {
    const screen = page(data, width);
    const modes = screen.all().map((node) => node.type === 'Text' ? screen.text(node) : '').filter((text) => /^(Планшет|Только бегунки)/.test(text));
    assert.deepEqual(modes, ['Планшет и бегунки', 'Только бегунки · не печатаются', 'Планшет', 'Только бегунки']);
  }
});

test('a changed mode is sent with the station; the warning stands until a printer takes the tickets', async () => {
  const screen = page([station('1', 'Гриль', { orderMode: 'screen' })]);
  screen.open('Гриль');
  assert.deepEqual(screen.checked(), ['Планшет']);
  assert.equal(screen.has(WARNING), false);
  screen.choose('Только бегунки');
  assert.deepEqual(screen.checked(), ['Только бегунки']);
  assert.ok(screen.has(WARNING));
  await screen.save();
  assert.deepEqual(screen.sent, [['update', { id: '1', name: 'Гриль', isActive: true, orderMode: 'tickets' }]]);
  const printed = page([station('1', 'Гриль', { orderMode: 'tickets', ticketsAskedAt: ago(0) })]);
  printed.open('Гриль');
  assert.equal(printed.has(WARNING), false);
});

test('an unchanged mode is not sent: a server before the tickets refuses the field', async () => {
  const screen = page([station('1', 'Гриль')]);
  screen.open('Гриль');
  screen.type('Мангал');
  await screen.save();
  screen.add();
  screen.type('Суши');
  await screen.save();
  screen.add();
  screen.type('Пицца');
  screen.choose('Планшет и бегунки');
  await screen.save();
  assert.deepEqual(screen.sent, [['update', { id: '1', name: 'Мангал', isActive: true }], ['create', { name: 'Суши' }],
    ['create', { name: 'Пицца', orderMode: 'both' }]]);
});
