// The position editor: what an employee does at the till without the administrator, and the «?» of the percents.
const assert = require('node:assert/strict');
const test = require('node:test');
const React = require('react');
const { createScreen, load } = require('./helpers/screen.cjs');
const { appModules } = require('./helpers/opaque.cjs');

const permissions = load('src/lib/permissions.ts');
const POWERS = ['Отменять блюда и заказы', 'Менять заказ на любом этапе', 'Оформлять возвраты'];

function editor(stored) {
  const screen = createScreen(), sent = [];
  const position = { id: 'p1', name: 'Кассир', role: 'WAITER', employees: 1, permissions: stored, salary: null, categoryRates: [{ categoryId: 'c1', personalPercent: 3 }] };
  const query = (data) => () => ({ data, isSuccess: true, isPending: false, isError: false });
  const modules = appModules(screen.hooks, {
    '@/lib/permissions': permissions,
    '@/store/auth': { useAuth: (select) => select({ user: { role: 'OWNER' }, updateUser() {} }) },
    '@/store/notifications': { useNotifications: (select) => select({ push() {} }) },
    '@/hooks/usePermissions': { usePermissions: () => ({ canAction: () => true }) },
    '@/hooks/useColumnPreference': { useColumnPreference: () => [['name', 'access', 'employees'], () => {}] },
    '@/services/api/settings': { useAdminSettings: query({ workShiftApprovalRequired: false }) },
    '@/services/api/waiter': { useCategories: query([{ id: 'c1', name: 'Бар' }]) },
    '@/services/api/positions': { useStaffPositions: query([position]),
      useStaffPositionMutations: () => ({ save: { isPending: false, mutateAsync: async (input) => { sent.push(input); } }, remove: { isPending: false } }) },
    './RecordCards': { RecordCard: ({ title, trailing, children }) => React.createElement('RecordCard', null, title, trailing, children), RecordMetric: 'RecordMetric', useRecordCards: () => true },
  }, { './position-permissions': 'src/screens/admin/position-permissions.ts', './CommissionLabel': 'src/screens/admin/CommissionLabel.tsx',
    '@/features/finance/format': 'src/features/finance/format.ts', '@/utils/calendarDate': 'src/utils/calendarDate.ts' });
  screen.show(load('src/screens/admin/PositionsPanel.tsx', modules).PositionsPanel, {});
  // The first card is the owner's.
  const summary = screen.all().filter((node) => node.type === 'RecordMetric' && node.props.label === 'Права доступа')[1].props.value;
  screen.act(screen.all().find((node) => node.props.onPress && screen.text(node) === 'Кассир'));
  const tab = (key) => { const sheet = screen.all().find((node) => node.type === 'BottomSheet'); sheet.props.headerContent.props.onChange(key); screen.draw(); };
  return { ...screen, sent, summary, tab };
}
const till = { terminalAccess: true, adminAccess: false, sections: {}, actions: { acceptOrderPayments: true, tillRefunds: true } };

test('the summary of a position names the powers of the till', () => {
  assert.ok(editor(till).summary.includes('Возвраты без администратора'));
  assert.equal(editor({ ...till, actions: {} }).summary.includes('без администратора'), false);
});

test('the powers are a group of their own between the rights of the till and the back office', async () => {
  const screen = editor(till);
  screen.tab('terminal');
  const text = screen.content();
  const order = ['Просматривать все заказы', 'Без администратора', 'Каждое действие записывается в журнал.', ...POWERS, 'Разделы админ-панели в кассе'].map((part) => text.indexOf(part));
  assert.ok(order.every((at, index) => at >= 0 && (!index || at > order[index - 1])), String(order));
  const choose = (label, answer) => {
    const groups = screen.all().filter((node) => node.children.some((child) => child.props?.accessibilityRole === 'radiogroup') && screen.text(node).startsWith(label));
    screen.act(groups.at(-1).children.flatMap((child) => child.children ?? []).find((node) => node.props?.accessibilityRole === 'radio' && screen.text(node) === answer));
  };
  choose(POWERS[0], 'Разрешено');
  choose(POWERS[2], 'Запрещено');
  screen.act(screen.all().find((node) => node.type === 'Button' && node.props.title === 'Сохранить'));
  await new Promise(setImmediate);
  const { actions } = screen.sent[0].permissions;
  assert.deepEqual([actions.tillCancel, actions.tillEdit, actions.tillRefunds], [true, false, false]);
});

test('the admin panel does not repeat the powers of the till among its separate rights', () => {
  const screen = editor({ ...till, adminAccess: true, sections: { orders: true } });
  screen.tab('admin');
  screen.act(screen.all().find((node) => node.type === 'FastPressable' && screen.text(node) === 'Отдельные действия и ограничения'));
  const checks = screen.all().filter((node) => node.type === 'FormCheckbox').map((node) => node.props.accessibilityLabel);
  assert.ok(checks.length > 0);
  assert.deepEqual(checks.filter((label) => POWERS.includes(label)), []);
});

test('both percents explain whose sales they count; the money rates and the category percents have no «?»', () => {
  const hints = editor(till).all().filter((node) => node.type === 'InfoHint');
  assert.deepEqual(hints.map((node) => node.props.label), ['Процент от личных продаж: подробнее', 'Процент от продаж за смену: подробнее']);
});
