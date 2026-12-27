const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { nativeThemeModules } = require('./helpers/native-theme.cjs');

function loadSource(file, modules) {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, {
    module, exports: module.exports, setTimeout, clearTimeout,
    require: name => {
      assert.ok(name in modules, `Unexpected dependency: ${name}`);
      return modules[name];
    },
  });
  return module.exports;
}

// Execute the actual screen with persistent hook state and controlled query
// snapshots. Native child components stay opaque: this tests the React element
// boundary that owns PaymentSheet's payment/receipt state, not its internals.
function screenHarness(options = {}) {
  const cells = [];
  let cursor = 0, pendingEffects = [], changed = false;
  const dependenciesChanged = (previous, next) => !previous || !next
    || previous.length !== next.length || next.some((value, index) => !Object.is(value, previous[index]));
  const hooks = {
    ...React,
    useState(initial) {
      const index = cursor++;
      if (!cells[index]) cells[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [cells[index].value, value => {
        const next = typeof value === 'function' ? value(cells[index].value) : value;
        if (!Object.is(next, cells[index].value)) { cells[index].value = next; changed = true; }
      }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!cells[index]) cells[index] = { value: { current: initial } };
      return cells[index].value;
    },
    useCallback(callback, dependencies) {
      const index = cursor++;
      if (!cells[index] || dependenciesChanged(cells[index].dependencies, dependencies)) {
        cells[index] = { value: callback, dependencies };
      }
      return cells[index].value;
    },
    useEffect(effect, dependencies) {
      const index = cursor++;
      if (!cells[index] || dependenciesChanged(cells[index].dependencies, dependencies)) {
        pendingEffects.push(effect);
        cells[index] = { dependencies };
      }
    },
  };
  const queries = {
    active: { data: undefined, isLoading: true, isFetched: false },
    detail: { data: undefined, isLoading: false },
  };
  const navigations = [];
  const navigation = {
    getParent: () => ({ navigate: value => navigations.push(value) }),
    replace: (name, params) => navigations.push({ name, params }),
  };
  const mutation = () => ({ isPending: false, mutate() {}, mutateAsync() {} });
  const api = Object.fromEntries([
    'usePickedUp', 'useServed', 'useAtlasComplete', 'useAtlasCourierPaid', 'useToPayment', 'useResolvePartialRejection',
    'useRemoveRejectedItem', 'useCancelReadyItem', 'useCancelOrder', 'useClaimQrOrder',
    'useCreateReceiptPrintRequest', 'useTicketsReady', 'useCallAdministrator', 'useUpdateItemsService', 'useRequestItemStatus',
  ].map(name => [name, mutation]));
  const cart = { selectTable() {}, clear() {}, startEditing() {}, begin() {}, setTarget() {}, push() {}, ...options.cart };
  const store = selector => selector(cart);
  store.getState = () => ({ ...cart });
  const cancellations = [];
  api.useCancelOrder = () => ({ isPending: false, mutate: (payload, callbacks) => cancellations.push({ payload, callbacks }) });
  api.useLastClosedOrder = () => ({ data: options.lastClosed ?? null });
  const native = {
    ActivityIndicator: 'ActivityIndicator', InteractionManager: {}, Linking: { openURL() {} }, ScrollView: 'ScrollView',
    StyleSheet: { create: styles => styles }, View: 'View', useWindowDimensions: () => ({ width: 390, height: 844 }),
  };
  const safeArea = { SafeAreaView: 'SafeAreaView' };
  const { OrderDetailScreen } = loadSource('src/screens/waiter/OrderDetailScreen.tsx', {
    react: hooks,
    '@/store/terminal': { useTerminalCheckoutOpen: () => {} },
    '@/utils/floorPlan': { tableLabel: (table, prefix = 'Стол') => table.name || prefix + ' ' + table.number },
    'react-native': native,
    'react-native-safe-area-context': safeArea,
    '@react-navigation/native': {
      useRoute: () => ({ params: { orderId: 'order-102' } }),
      useNavigation: () => navigation,
      useFocusEffect() {},
    },
    'react-native-svg': { default: 'Svg', Path: 'Path', __esModule: true },
    '@/components/typography': { Text: 'Text', TextInput: 'TextInput' },
    '@/components/FastPressable': { FastPressable: 'FastPressable' },
    '@/components/ui': { Button: 'Button', EmptyState: 'EmptyState', Loading: 'Loading' },
    '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' },
    '@/components/PwaIcon': { PwaIcon: 'PwaIcon' },
    '@/components/Select': { Select: 'Select' },
    '@/components/StatusBadge': { OrderStatusBadges: 'OrderStatusBadges' },
    '@/components/NumberTicker': { NumberTicker: 'NumberTicker' },
    ...nativeThemeModules(native, safeArea),
    '@/theme/status': { ORDER_STATUS: { paid: { label: 'Оплачен' } } },
    '@/store/notifications': { useNotifications: store },
    '@/store/cart': loadSource('src/store/cart.ts', {
      zustand: { create: () => store },
      '@/utils/format': {},
      '@/utils/set': {},
    }),
    '@/store/receiptPrint': { useReceiptPrint: store },
    '@/store/replacement': { useReplacement: store },
    '@/services/api/waiter': {
      ...api,
      useActiveOrders: () => queries.active,
      useOrderDetails: () => queries.detail,
      useHalls: () => ({ data: [] }),
      fetchReceipt() {},
    },
    '@/services/api/settings': { usePublicSettings: () => ({ data: undefined }) },
    '@/services/api/prepStations': { ...loadSource('src/services/api/prepStations.ts', {
      '@tanstack/react-query': {}, '@/lib/api': {}, '@/store/auth': {},
    }), usePrepStations: () => ({ data: options.stations }) },
    '@/hooks/useOrderPolicies': { useOrderPolicies: () => undefined },
    '@/features/refunds/api': { useTillRefundMode: () => undefined },
    './ReasonList': { ReasonList: 'ReasonList' },
    '@/lib/order-permissions': loadSource('src/lib/order-permissions.ts', {}),
    '@/lib/api': { apiError: String },
    '@/features/refunds/OrderRefunds': { TerminalOrderRefunds: 'TerminalOrderRefunds' },
    '@/features/requests/itemCancellations': {
      useRequestItemCancellation: () => ({ reset() {} }), usePendingItemCancellations: () => ({}),
    },
    '@/store/auth': { useAuth: (selector) => selector({ user: { role: 'WAITER' } }) },
    axios: { isAxiosError: () => false },
    '@/utils/format': { displayOrderNumber: String, money: String },
    './useStartOrderEdit': { useStartOrderEdit: () => async () => false },
    './useReceiptPrinter': { useReceiptPrinter: () => async () => {} },
    '@/components/ModifierSummary': { ModifierSummary: 'ModifierSummary' },
    '@/hooks/usePermissions': { usePermissions: () => ({ canAction: () => true, canOwnerOperation: () => true }) },
    '@/hooks/useTerminalRoles': { useCanTakePayment: () => true },
    '@/lib/atlasOrder': { isAtlasOrder: () => false, externalPaymentLabel: () => null, courierMayPay: () => false, awaitsAtlasCourier: () => false },
    './AtlasHandoverDialog': { useAtlasHandoverDialog: () => ({ show() {}, node: null }) },
    './MoveItemsSheet': { MoveItemsSheet: 'MoveItemsSheet' },
    './pos/PosMoveItems': { PosMoveItems: 'PosMoveItems' }, './pos/PosParts': { StateTile: 'StateTile', StepTile: 'StepTile' },
    './PaymentSheet': { PaymentSheet: 'PaymentSheet' },
    './SplitOrderSheet': { SplitOrderSheet: 'SplitOrderSheet' },
    './splitOrderPlan': loadSource('src/screens/waiter/splitOrderPlan.ts', {}),
    './splitBillModel': loadSource('src/screens/waiter/splitBillModel.ts', {}),
    './SplitBillMenu': { SplitBillMenu: 'SplitBillMenu' },
    './InsufficientPermissionsSheet': { InsufficientPermissionsSheet: 'InsufficientPermissionsSheet' },
    '@/lib/i18n': { useT: () => value => value },
    '@/features/refunds/RefundDialogs': { OrderRefundForm: 'OrderRefundForm' },
    './RadialMenu': { RadialMenu: 'RadialMenu' },
    './GuestParts': { guestGroups: () => null },
    './PackagingSheet': { PackagingSheet: 'PackagingSheet' },
    './ItemActionsSheet': { ItemActionsSheet: 'ItemActionsSheet' },
    './orderRules': {
      isOffsite: source => source === 'delivery' || source === 'pickup',
      canRequestPreliminaryBill: () => false, orderLocation: () => 'Стол 2',
    },
  });
  return {
    queries, navigations, cart, cancellations,
    render(pos) {
      for (let iteration = 0; iteration < 10; iteration++) {
        cursor = 0; changed = false; pendingEffects = [];
        const tree = OrderDetailScreen({ pos });
        pendingEffects.forEach(effect => effect());
        if (!changed) return tree;
      }
      assert.fail('Screen did not settle after effects');
    },
  };
}

function findPaymentButton(node) {
  if (node?.type === 'Button' && node.props.title === 'Перейти к оплате') return node;
  for (const child of React.Children.toArray(node?.props?.children)) {
    const match = findPaymentButton(child);
    if (match) return match;
  }
}

function paymentSlot(tree) {
  assert.equal(tree.type, 'SafeAreaView', 'Screen wrapper must survive query transitions');
  const sheet = tree.props.children[0];
  assert.equal(sheet.type, 'PaymentSheet', 'PaymentSheet must remain in the first child slot');
  assert.equal(sheet.key, null);
  return sheet;
}

test('payment sheet survives active-order removal, detail loading, fallback and paid detail', () => {
  const env = screenHarness();
  const waiting = {
    id: 'order-102', orderNumber: 102, status: 'waiting_payment', source: 'pos',
    waiter: { id: 'waiter-1' }, table: { id: 'table-2', number: 2 }, items: [], finalAmount: 420,
  };
  env.queries.active = { data: [waiting], isLoading: false, isFetched: true };
  const closed = env.render();
  assert.equal(paymentSlot(closed).props.visible, false, 'Like PWA, opening a waiting order does not auto-open payment');
  findPaymentButton(closed).props.onPress();
  const original = paymentSlot(env.render());
  assert.equal(original.props.visible, true);
  assert.equal(original.props.order, waiting);

  // The payment mutation invalidates active orders before the detail request
  // resolves; success animation and receipt fetch are still running in sheet.
  env.queries.active = { data: [], isLoading: false, isFetched: true };
  env.queries.detail = { data: undefined, isLoading: true };
  const loading = paymentSlot(env.render());
  assert.equal(loading.props.visible, true);
  assert.equal(loading.props.order, waiting, 'Keep the payment snapshot while fetching paid details');

  env.queries.detail = { data: undefined, isLoading: false };
  const fallback = paymentSlot(env.render());
  assert.equal(fallback.props.visible, true);
  assert.equal(fallback.props.order, waiting);

  const paid = { ...waiting, status: 'paid' };
  env.queries.detail = { data: paid, isLoading: false };
  const completed = paymentSlot(env.render());
  assert.equal(completed.props.visible, true, 'Receipt stays open until the user closes it');
  assert.equal(completed.props.order, paid);
  completed.props.onPaid();
  assert.equal(paymentSlot(env.render()).props.visible, false);
  assert.deepEqual(env.navigations, ['Tables']);
});

test('item split selects the source cart, then opens the sibling cart after payment', () => {
  const selections = [];
  const env = screenHarness({ cart: { selectTable: (table, check) => selections.push([table.id, check]) } });
  const waiting = {
    id: 'order-102', orderNumber: 102, status: 'waiting_payment', source: 'pos',
    waiter: { id: 'waiter-1' }, table: { id: 'table-2', number: 2 }, finalAmount: 420,
    updatedAt: '2026-11-22T14:00:00.000Z',
    items: [{ id: 'line', status: 'served', quantity: 2, finalPrice: '420', dishNameSnapshot: 'Суп' }],
  };
  env.queries.active = { data: [waiting], isLoading: false, isFetched: true };
  findPaymentButton(env.render()).props.onPress();
  const original = paymentSlot(env.render());
  assert.equal(original.props.visible, true);
  original.props.onSplitItems(waiting);
  const opened = env.render();
  assert.equal(paymentSlot(opened).props.visible, false);
  const split = React.Children.toArray(opened.props.children).find((child) => child.type === 'SplitOrderSheet');
  assert.ok(split);

  const source = { ...waiting, updatedAt: '2026-11-22T14:01:00.000Z', finalAmount: '210',
    items: [{ ...waiting.items[0], quantity: 1, finalPrice: '210' }] };
  const other = { ...source, id: 'order-103', orderNumber: 103, splitFromOrderId: source.id };
  env.queries.active = { data: [source, other], isLoading: false, isFetched: true };
  split.props.onSplit(source, other);
  assert.equal(paymentSlot(env.render()).props.order, source);
  assert.equal(paymentSlot(env.render()).props.visible, false);
  assert.deepEqual(selections, [['table-2', 'order-102']]);

  paymentSlot(env.render()).props.onPaid();
  assert.deepEqual(selections, [['table-2', 'order-102'], ['table-2', 'order-103']]);
  assert.deepEqual(JSON.parse(JSON.stringify(env.navigations)), [
    { name: 'OrderDetail', params: { orderId: 'order-103', fromSplitFamily: true } },
  ]);
});

test('closing the last paid check lets its empty table go; a draft keeps the table without the closed check', () => {
  for (const draft of [false, true]) {
    const selections = [], left = [];
    const env = screenHarness({ cart: {
      activeOrderId: 'order-102',
      selectTable: (table, check) => selections.push([table.id, check]),
      leaveClosedOrder: (orderId) => { left.push(orderId); return !draft; },
    } });
    env.queries.active = { data: [{
      id: 'order-102', orderNumber: 102, status: 'paid', source: 'pos',
      waiter: { id: 'waiter-1' }, table: { id: 'table-2', number: 2 }, items: [],
    }], isLoading: false, isFetched: true };

    paymentSlot(env.render()).props.onPaid();
    assert.deepEqual(left, ['order-102']);
    assert.deepEqual(selections, draft ? [['table-2', undefined]] : []);
    assert.deepEqual(env.navigations, ['Tables']);
  }
});

/** What the screen draws under its windows: the payment comes first, a closed window leaves an empty slot. */
const content = (screen) => screen.props.children.filter(Boolean)[1];

test('initial loading and missing order keep the same payment slot and show their fallback', () => {
  const env = screenHarness();
  const initial = env.render();
  assert.equal(paymentSlot(initial).props.visible, false);
  assert.equal(content(initial).type, 'Loading');
  env.queries.active = { data: [], isLoading: false, isFetched: true };
  const missing = env.render();
  assert.equal(paymentSlot(missing).props.visible, false);
  assert.equal(content(missing).type, 'EmptyState');
});

test('a waiting order can reopen payment after cashier dismisses the sheet', () => {
  const env = screenHarness();
  const waiting = {
    id: 'order-102', orderNumber: 102, status: 'waiting_payment', table: { id: 'table-2', number: 2 },
    waiter: { id: 'waiter-1' }, items: [], finalAmount: 420,
  };
  env.queries.active = { data: [waiting], isLoading: false, isFetched: true };
  findPaymentButton(env.render()).props.onPress();
  const original = paymentSlot(env.render());
  assert.equal(original.props.visible, true);
  original.props.onClose();
  const closed = env.render();
  assert.equal(paymentSlot(closed).props.visible, false);

  const button = findPaymentButton(closed);
  assert.ok(button);
  button.props.onPress();
  const reopened = paymentSlot(env.render());
  assert.equal(reopened.props.visible, true);
  assert.equal(reopened.props.order, waiting);
});


test('cancelling a partially rejected order leaves another table draft and a newer draft untouched', () => {
  const rejected = { id: 'order-102', status: 'partially_rejected', requiresWaiterDecision: true, items: [{ id: 'line', status: 'new', quantity: 1 }], table: { id: 'table-a', number: 1 } };
  for (const newerDraft of [false, true]) {
    let clears = 0;
    const env = screenHarness({ cart: { tableId: newerDraft ? 'table-a' : 'table-b', activeOrderId: newerDraft ? rejected.id : 'other-order', lines: [{ quantity: 1 }], clear() { clears++; } } });
    env.queries.active = { data: [rejected], isLoading: false, isFetched: true };
    env.render().props.onCancel();
    if (newerDraft) env.cart.lines = [{ quantity: 2 }];
    env.cancellations[0].callbacks.onSuccess();
    assert.equal(clears, 0);
  }
});

test('cancelling a partially rejected order clears its unchanged selected draft', () => {
  let clears = 0;
  const rejected = { id: 'order-102', status: 'partially_rejected', requiresWaiterDecision: true, items: [{ id: 'line', status: 'new', quantity: 1 }], table: { id: 'table-a', number: 1 } };
  const env = screenHarness({ cart: { tableId: 'table-a', activeOrderId: rejected.id, lines: [{ quantity: 1 }], clear() { clears++; } } });
  env.queries.active = { data: [rejected], isLoading: false, isFetched: true };
  env.render().props.onCancel();
  env.cancellations[0].callbacks.onSuccess();
  assert.equal(clears, 1);
});

test('the wide cash desk draws the order itself; its payment waits for the own cash shift and outlives the closed order', () => {
  const env = screenHarness();
  const waiting = {
    id: 'order-103', orderNumber: 103, status: 'waiting_payment', source: 'pos',
    waiter: { id: 'waiter-1' }, table: { id: 'table-2', number: 2 }, items: [], finalAmount: 420,
  };
  let detail, foreignShift = true;
  const closed = [];
  const host = { orderId: 'order-103', empty: 'nothing', render: (api) => { detail = api; return 'till'; },
    onClose: () => closed.push(true), paymentBlocked: () => foreignShift };
  env.queries.active = { data: [], isLoading: false, isFetched: true };
  assert.equal(content(env.render(host)), 'nothing');
  env.queries.active = { data: [waiting], isLoading: false, isFetched: true };
  assert.equal(content(env.render(host)), 'till');
  assert.equal(detail.order, waiting, 'the order comes from the till, not from the route');
  assert.equal(detail.step.type, 'StateTile', 'the till pays with its own tile');

  detail.pay();
  assert.equal(paymentSlot(env.render(host)).props.visible, false, 'no payment into the shift of another cashier');
  foreignShift = false;
  detail.pay();
  assert.equal(paymentSlot(env.render(host)).props.visible, true);
  env.queries.active = { data: [], isLoading: false, isFetched: true };
  env.queries.detail = { data: { ...waiting, status: 'paid' }, isLoading: false };
  const success = paymentSlot(env.render(host));
  assert.equal(success.props.visible, true);
  success.props.onPaid();
  assert.deepEqual(closed, [true]);
  assert.deepEqual(env.navigations, []);
});
