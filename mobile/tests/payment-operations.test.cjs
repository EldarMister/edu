const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { nativeThemeModules } = require('./helpers/native-theme.cjs');

function loadSource(file, modules, timers = { setTimeout, clearTimeout }) {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, {
    module, exports: module.exports, ...timers,
    require: name => { assert.ok(name in modules, `Unexpected dependency: ${name}`); return modules[name]; },
  });
  return module.exports;
}
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const settle = () => new Promise(resolve => setImmediate(resolve));
const order = id => ({ id, orderNumber: id, finalAmount: '100', waiter: { id: 'staff' }, items: [{ status: 'served' }] });

// Preserve real hook state while controlling native boundaries and API completion order.
function paymentHarness({ width = 390, paymentMethods = ['cash'], canPrint = false, till = false, settings = {}, client = {}, print = async () => {} } = {}) {
  const cells = [], timers = [];
  let cursor = 0, effects = [], changed = false;
  const differs = (before, after) => !before || !after || before.length !== after.length || after.some((value, index) => !Object.is(value, before[index]));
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
      return (cells[index] ??= { value: { current: initial } }).value;
    },
    useMemo(factory, dependencies) {
      const index = cursor++;
      if (!cells[index] || differs(cells[index].dependencies, dependencies)) cells[index] = { value: factory(), dependencies };
      return cells[index].value;
    },
    useEffect(effect, dependencies) {
      const index = cursor++;
      if (!cells[index] || differs(cells[index].dependencies, dependencies)) {
        const previous = cells[index];
        cells[index] = { dependencies };
        effects.push(() => { previous?.cleanup?.(); cells[index].cleanup = effect(); });
      }
    },
  };
  const auth = { user: { id: 'staff' } };
  const payments = new Map(), receipts = new Map(), printing = deferred();
  const paymentCalls = [], printCalls = [], directPrints = [], begins = [], sounds = [], notices = [];
  const props = { order: order('a'), visible: true, onClose: () => { props.visible = false; }, onPaid() {} };
  const native = { ActivityIndicator: 'ActivityIndicator', Image: 'Image', ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: value => value } };
  const { PaymentSheet } = loadSource('src/screens/waiter/PaymentSheet.tsx', {
    react: hooks,
    '@/features/finance/CashShifts': {},
    '@/features/cash-shifts/CashShiftControls': { useCashShift: () => ({}) },
    './WidePayment': { WidePayment: 'WidePayment' }, './PaymentQrPreview': { PaymentQrPreview: 'PaymentQrPreview' }, '@/components/QrCodeImage': { QrCodeImage: 'QrCodeImage', prefetchQrCode() {} }, 
    './useReceiptPrinter': { useReceiptPrinter: () => (id, options) => { directPrints.push([id, options.nonFiscal]); return print(directPrints.length); } },
    '@/components/FormCheckbox': { FormCheckbox: 'FormCheckbox' },
    '@/theme/pos': { usePosPalette: () => till ? {} : null }, './pos/PosParts': { PosCheckbox: 'PosCheckbox' },
    '@/lib/receipt': {},
    '@/lib/i18n': { translate: String, useT: () => String },
    './CheckoutDiscount': { CheckoutDiscount: 'CheckoutDiscount', useCheckoutDiscount: () => ({ selected: undefined, ready: true, payload: {} }) },
    './CheckoutClient': { CheckoutClient: 'CheckoutClient', useCheckoutClient: () => ({ ready: true, payload: {}, ...client }) },
    '@/hooks/usePermissions': { usePermissions: () => ({ canAction: (key) => key !== 'printReceipts' || canPrint }) },
    '@/hooks/useTerminalRoles': { useCanTakePayment: () => true },
    'react-native': { ...native, useWindowDimensions: () => ({ width }) },
    'react-native-reanimated': {},
    '@/components/typography': { Text: 'Text', TextInput: 'TextInput' },
    '@/components/FastPressable': { FastPressable: 'FastPressable' },
    '@/components/ui': { Button: 'Button' }, '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' },
    '@/components/motion': {}, '@/components/PwaIcon': { PwaIcon: 'PwaIcon' },
    '@/components/AnchoredDropdown': { AnchoredDropdown: 'AnchoredDropdown' }, './PaymentSuccessModal': { PaymentSuccessModal: 'PaymentSuccessModal' },
    ...nativeThemeModules(native),
    '@/services/api/waiter': {
      usePay: () => ({ isPending: false, mutateAsync: payload => {
        paymentCalls.push(payload);
        const request = deferred(); payments.set(payload.orderId, request); return request.promise;
      } }),
      fetchReceipt: id => { const request = deferred(); receipts.set(id, request); return request.promise; },
      useCreateReceiptPrintRequest: () => ({ isPending: false, mutateAsync: payload => { printCalls.push(payload); return printing.promise; } }),
    },
    '@/services/api/settings': { usePublicSettings: () => ({ data: { paymentMethods, ...settings } }), resolveQrSrc: () => null },
    '@/lib/api': { apiError: error => error.message }, '@/lib/sound': { beep: async sound => sounds.push(sound) },
    '@/store/notifications': { useNotifications: selector => selector({ push: value => notices.push(value) }) },
    '@/store/receiptPrint': { useReceiptPrint: selector => selector({ begin: (...value) => begins.push(value) }) },
    '@/store/auth': { useAuth: { getState: () => auth } },
    '@/utils/format': { displayOrderNumber: String, money: String }, './orderRules': { orderLocation: value => value.id },
    './paymentAmounts': loadSource('src/screens/waiter/paymentAmounts.ts', {}),
    './mobilePaymentMethods': loadSource('src/screens/waiter/mobilePaymentMethods.ts', {}),
    './splitBillModel': loadSource('src/screens/waiter/splitBillModel.ts', {}),
  }, { setTimeout: callback => { timers.push(callback); return timers.length; }, clearTimeout() {} });
  let tree;
  const all = value => {
    if (!value) return [];
    if (Array.isArray(value)) return value.flatMap(all);
    if (typeof value !== 'object') return [];
    return [value, ...all(value.props?.children), ...all(value.props?.footer)];
  };
  return {
    directPrints, props, auth, payments, paymentCalls, receipts, printing, printCalls, begins, sounds, notices,
    render() {
      for (let count = 0; count < 10; count++) {
        cursor = 0; effects = []; changed = false;
        tree = PaymentSheet(props); effects.forEach(effect => effect());
        if (!changed) return tree;
      }
      assert.fail('Payment sheet did not settle');
    },
    find(type) { return all(tree).find(node => (typeof node.type === 'function' ? node.type.name : node.type) === type); },
    pay() { all(tree).find(node => node.type === 'Button' && node.props.title.startsWith('Принять оплату')).props.onPress(); },
    button(title) { return all(tree).find(node => node.type === 'Button' && node.props.title === title); },
    print() { all(tree).find(node => node.type === 'Button' && node.props.title === 'Печать чека').props.onPress(); },
    close() { all(tree).find(node => node.type === 'BottomSheet').props.onClose(); },
    finishAnimation() { timers.splice(0).forEach(callback => callback()); },
  };
}

test('tablet checkout uses the full screen and submits cash plus card directly', async () => {
  const env = paymentHarness({ width: 1024, paymentMethods: ['cash', 'card'] });
  env.render();
  assert.equal(env.find('BottomSheet').props.fullScreen, true);
  assert.equal(env.find('WidePayment').props.qrConfigured, false);
  env.find('WidePayment').props.onConfirm({ cash: 30, card: 70, qr: 0 }, 'card');
  assert.deepEqual(JSON.parse(JSON.stringify(env.paymentCalls[0])), {
    orderId: 'a', method: 'mixed', expectedAmount: 100, cashAmount: 30, cardAmount: 70, qrAmount: 0,
  });
  env.payments.get('a').resolve(order('a'));
  await settle();
  env.receipts.get('a').resolve({ orderNumber: 'receipt-a' });
  env.finishAnimation();
  await settle();
});

test('the cash desk asks about the goods receipt with its own checkbox', () => {
  const env = paymentHarness({ width: 1024, canPrint: true, till: true });
  env.render();
  const option = env.find('WidePayment').props.printOption;
  assert.equal(option.type, 'PosCheckbox');
  assert.equal(option.props.checked, true);
  option.props.onChange(false); env.render();
  assert.equal(env.find('WidePayment').props.printOption.props.checked, false);
});

test('a payment retry sends the refreshed amount after a simultaneous check split', async () => {
  const env = paymentHarness();
  env.render(); env.pay();
  assert.equal(env.paymentCalls[0].expectedAmount, 100);

  const message = 'Сумма заказа изменилась. Обновите заказ перед оплатой';
  env.payments.get('a').reject(new Error(message));
  await settle();
  assert.equal(env.notices[0].message, message);
  assert.equal(env.receipts.size, 0);

  env.props.order = { ...env.props.order, finalAmount: '37.50' };
  env.render(); env.pay();
  assert.equal(env.paymentCalls[1].expectedAmount, 37.5);
});

test('normal payment preserves success animation, receipt and print owner', async () => {
  const env = paymentHarness(); env.render(); env.pay();
  env.pay(); // A second press before React rerenders must not submit another payment.
  assert.equal(env.paymentCalls.length, 1);
  env.payments.get('a').resolve(order('a')); await settle(); env.render();
  assert.ok(env.find('PaymentSuccessContent'));
  assert.equal(env.find('PaymentSuccessModal').props.visible, true, 'Success appears in a centred modal');
  assert.equal(env.find('BottomSheet').props.visible, false, 'The payment sheet steps aside while the success card is up');
  assert.equal(env.find('BottomSheet').props.footer, undefined, 'Success animation has no payment or receipt buttons');
  env.receipts.get('a').resolve({ orderNumber: 'receipt-a' }); await settle(); env.render();
  assert.ok(env.find('PaymentSuccessContent'));
  env.finishAnimation(); await settle(); env.render();
  assert.equal(env.find('ReceiptContent').props.receipt.orderNumber, 'receipt-a');
  assert.equal(env.find('BottomSheet').props.visible, true, 'The sheet returns with the receipt');
  assert.equal(env.find('PaymentSuccessModal').props.visible, false);
  env.print(); env.printing.resolve({ id: 'request-a', orderId: 'a' }); await settle();
  assert.equal(env.begins.length, 1);
  assert.equal(env.printCalls[0].orderId, 'a');
  assert.equal(env.begins[0][1].orderNumber, 'receipt-a');
});

// Pays order «a» and plays the success card to its end.
async function paid(env) {
  env.pay(); env.payments.get('a').resolve(order('a')); await settle();
  env.receipts.get('a').resolve({ orderNumber: 'receipt-a' }); await settle();
  assert.deepEqual(env.directPrints, [], 'The print window waits for the success card');
  env.finishAnimation(); await settle(); env.render();
}

test('the goods receipt is printed after the payment, and a failed print stays on the receipt button', async () => {
  const env = paymentHarness({ canPrint: true, print: async (attempt) => { if (attempt === 1) throw new Error('Нет принтера'); } });
  env.render();
  assert.equal(env.find('FormCheckbox').props.checked, true, 'Ticked while the owner has not switched it off');
  await paid(env);
  assert.deepEqual(env.directPrints, [['a', true]]);
  assert.equal(env.find('ReceiptContent').props.error, 'Нет принтера');
  env.button('Напечатать товарный чек').props.onPress(); await settle();
  assert.deepEqual(env.directPrints, [['a', true], ['a', true]]);
  assert.equal(env.props.visible, false);
});

test('an unticked goods receipt is not printed, and the owner setting or a missing right leaves it off', async () => {
  const env = paymentHarness({ canPrint: true });
  env.render(); env.find('FormCheckbox').props.onChange(false); env.render();
  assert.equal(env.find('FormCheckbox').props.checked, false);
  await paid(env);
  assert.deepEqual(env.directPrints, []);
  env.button('Печать чека').props.onPress(); await settle();
  assert.deepEqual(env.directPrints, [['a', false]], 'The usual print keeps the fiscal check');

  const off = paymentHarness({ canPrint: true, settings: { receiptAutoPrint: false } });
  off.render();
  assert.equal(off.find('FormCheckbox').props.checked, false);
  const waiter = paymentHarness();
  waiter.render();
  assert.equal(waiter.find('FormCheckbox'), undefined);
  await paid(waiter);
  assert.deepEqual(waiter.directPrints, []);
});

test('closing during payment ignores late success and does not load a receipt', async () => {
  const env = paymentHarness(); env.render(); env.pay(); env.close(); env.render();
  env.payments.get('a').resolve(order('a')); await settle(); env.render();
  assert.equal(env.receipts.size, 0);
  assert.equal(env.sounds.length, 0);
  assert.equal(env.notices.length, 0);
  assert.equal(env.find('ReceiptContent'), undefined);
});

test('late receipt after close and order switch cannot replace the new order receipt', async () => {
  const env = paymentHarness(); env.render(); env.pay();
  env.payments.get('a').resolve(order('a')); await settle(); env.render();
  env.close(); env.render();
  env.props.order = order('b'); env.props.visible = true; env.render(); env.pay();
  env.payments.get('b').resolve(order('b')); await settle();
  env.receipts.get('a').resolve({ orderNumber: 'receipt-a' });
  env.finishAnimation(); await settle(); env.render();
  assert.equal(env.find('ReceiptContent'), undefined);
  assert.ok(env.find('PaymentSuccessContent'));
  env.receipts.get('b').resolve({ orderNumber: 'receipt-b' }); await settle(); env.render();
  assert.equal(env.find('ReceiptContent').props.receipt.orderNumber, 'receipt-b');
});

test('order change during receipt loading resets payment state without needing close', async () => {
  const env = paymentHarness(); env.render(); env.pay();
  env.payments.get('a').resolve(order('a')); await settle(); env.render();
  env.props.order = order('b'); env.render();
  env.receipts.get('a').resolve({ orderNumber: 'receipt-a' }); env.finishAnimation(); await settle(); env.render();
  assert.equal(env.find('ReceiptContent'), undefined);
  assert.equal(env.find('PaymentSuccessContent'), undefined);
  assert.equal(env.find('BottomSheet').props.title, 'Оплата заказа');
});

test('late print response cannot open old account receipt after close or logout', async () => {
  const env = paymentHarness(); env.render(); env.pay();
  env.payments.get('a').resolve(order('a')); await settle();
  env.receipts.get('a').resolve({ orderNumber: 'receipt-a' }); env.finishAnimation(); await settle(); env.render();
  env.print(); env.close(); env.auth.user = { id: 'different-user' }; env.render();
  env.printing.resolve({ id: 'request-a', orderId: 'a' }); await settle();
  assert.equal(env.begins.length, 0);
  assert.equal(env.notices.length, 1); // Only the completed original payment notification.
});

test('fast receipt rejection is handled immediately and keeps the success animation duration', async () => {
  const env = paymentHarness(); env.render(); env.pay();
  env.payments.get('a').resolve(order('a')); await settle();
  env.receipts.get('a').reject(new Error('receipt-offline')); await settle(); env.render();
  assert.ok(env.find('PaymentSuccessContent'));
  env.finishAnimation(); await settle(); env.render();
  assert.ok(env.find('PaymentReceiptErrorContent'));
});

test('account switch alone rejects a late payment result', async () => {
  const env = paymentHarness(); env.render(); env.pay();
  env.auth.user = { id: 'different-user' };
  env.payments.get('a').resolve(order('a')); await settle(); env.render();
  assert.equal(env.receipts.size, 0);
  assert.equal(env.sounds.length, 0);
  assert.equal(env.notices.length, 0);
});

test('a stale close handler from the previous order cannot close the current order', () => {
  const env = paymentHarness(); env.render();
  const oldClose = env.find('BottomSheet').props.onClose;
  env.props.order = order('b'); env.render(); oldClose();
  assert.equal(env.props.visible, true);
});

test('the receipt sheet says what the till does with the request, never the administrator', () => {
  const texts = (request, status, receiptPrintRegister, late = false) => {
    const timers = [];
    const native = { StyleSheet: { create: value => value }, View: 'View', useWindowDimensions: () => ({ width: 390, height: 844 }) };
    const { ReceiptPrintSheet } = loadSource('src/components/ReceiptPrintSheet.tsx', {
      react: { ...React, useRef: initial => ({ current: initial }), useEffect: effect => { effect(); }, useState: () => [late, () => {}] },
      'react-native': native,
      '@/components/typography': { Text: 'Text' }, '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' },
      '@/components/FastPressable': { FastPressable: 'FastPressable' }, '@/components/ui': { Button: 'Button' },
      '@/components/PwaIcon': { PwaIcon: 'PwaIcon' }, ...nativeThemeModules(native),
      '@/store/receiptPrint': { useReceiptPrint: () => ({ request, status, receipt: null, sheetOpen: true }) }, '@/utils/format': {},
      '@/lib/sound': { beep: () => {} }, '@/services/waiterVoiceSettings': { waiterNotificationSoundEnabled: () => false },
      '@/services/api/settings': { usePublicSettings: () => ({ data: { receiptPrintRegister } }) },
      '@/screens/waiter/receiptRequests': { AUTO_PRINT_PATIENCE_MS: 25_000 },
    }, { setTimeout: (_run, ms) => timers.push(ms), clearTimeout: () => {} });
    const found = [];
    const walk = node => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (typeof node === 'string') return found.push(node);
      if (!React.isValidElement(node)) return;
      if (typeof node.type === 'function' && /^(Waiting|Rejected)State$/.test(node.type.name)) return walk(node.type(node.props));
      walk(node.props.children);
    };
    walk(ReceiptPrintSheet());
    if (status === 'pending') assert.deepEqual(timers, [25_000]);
    return found;
  };
  const till = { id: 'till', number: 1, name: 'Касса 1' };
  const bill = { id: 'a', type: 'preliminary' }, receipt = { id: 'b', type: 'receipt' };
  assert.deepEqual(texts(bill, 'pending', till), ['Печатаем счёт на кассе']);
  assert.deepEqual(texts(receipt, 'pending', till), ['Печатаем чек на кассе']);
  assert.deepEqual(texts(receipt, 'pending', till, true), ['Касса пока не напечатала. Заявку видит кассир']);
  assert.deepEqual(texts(bill, 'pending', null), ['Заявка на кассе. Кассир напечатает счёт']);
  assert.deepEqual(texts(receipt, 'pending', undefined, true), ['Заявка на кассе. Кассир напечатает чек']);
  assert.deepEqual(texts(bill, 'rejected', till), ['Печать счёта отклонена', 'Касса отклонила заявку']);
});

test('printed realtime updates and the visible receipt sheet play exactly one acceptance sound', () => {
  const events = loadSource('src/services/socket/events.ts', {}).SERVER_EVENTS;
  const sounds = [], listeners = new Map();
  const noop = () => {};
  const request = { id: 'request-a', orderId: 'a', orderNumber: '001', type: 'receipt' };
  const state = { request, status: 'pending', sheetOpen: true, resolve(value) { state.status = value; }, dismiss: noop };
  const { useRealtimeSync } = loadSource('src/hooks/useRealtimeSync.ts', {
    react: { useRef: value => ({ current: value }), useEffect: effect => effect() },
    'react-native': { AppState: { currentState: 'active', addEventListener: () => ({ remove: noop }) }, Platform: { OS: 'android' } },
    '@tanstack/react-query': { useQueryClient: () => ({ invalidateQueries: noop }) },
    '@/services/socket': { getSocket: () => ({ on: (event, handler) => listeners.set(event, handler), off: noop }) },
    '@/services/socket/events': { SERVER_EVENTS: events }, '@/lib/sound': { beep: value => sounds.push(value) },
    '@/store/notifications': { useNotifications: selector => selector({ push: noop }) },
    '@/store/auth': { useAuth: selector => selector({ user: { id: 'staff' } }) },
    '@/hooks/useTerminalRoles': { useSeesAllOrders: () => false },
    '@/services/waiterVoice': {}, '@/services/realtimeVoice': {},
    '@/services/waiterVoiceSettings': { waiterNotificationSoundEnabled: () => true },
    '@/features/ptt/backgroundFlag': {},
    '@/services/push': { isRemotePushRegistered: () => false, notificationDeduper: { claim: () => true } },
    '@/store/receiptPrint': { useReceiptPrint: { getState: () => state } },
    '@/store/orderUpdates': { useOrderUpdates: { getState: () => ({ reset: () => {}, changed: () => {} }) } },
    '@/utils/format': { displayOrderNumber: String }, '@/utils/orderCache': {},
    '@/features/requests/itemCancellations': { itemCancellationKey: ['item-cancellations'], invalidateItemCancellation: noop },
    '@/lib/workspaces': {},
    '@/lib/i18n': {}, '@/store/locale': {}, '@/features/requests/requestToast': {},
  });
  useRealtimeSync(); listeners.get(events.RECEIPT_PRINT_REQUEST_PRINTED)(request);
  const refs = [];
  let refCursor = 0;
  const native = { StyleSheet: { create: value => value }, View: 'View', useWindowDimensions: () => ({ width: 390, height: 844 }) };
  const { ReceiptPrintSheet } = loadSource('src/components/ReceiptPrintSheet.tsx', {
    react: { ...React, useRef: initial => refs[refCursor++] ?? (refs[refCursor - 1] = { current: initial }), useEffect: effect => effect() },
    'react-native': native,
    '@/components/typography': { Text: 'Text' }, '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' },
    '@/components/FastPressable': { FastPressable: 'FastPressable' }, '@/components/ui': { Button: 'Button' },
    '@/components/PwaIcon': { PwaIcon: 'PwaIcon' }, ...nativeThemeModules(native),
    '@/store/receiptPrint': { useReceiptPrint: () => state }, '@/utils/format': {},
    '@/lib/sound': { beep: value => sounds.push(value) },
    '@/services/waiterVoiceSettings': { waiterNotificationSoundEnabled: () => true }, '@/services/api/settings': {}, '@/screens/waiter/receiptRequests': {},
  });
  ReceiptPrintSheet(); refCursor = 0; ReceiptPrintSheet();
  assert.deepEqual(sounds, ['accept']);
});


test('payment completion rejects disabled split methods before calling the payment API', async () => {
  const env = paymentHarness(); env.render();
  const split = env.find('SplitBillSheet');
  assert.deepEqual(split.props.paymentMethods, ['cash']);
  await assert.rejects(split.props.onComplete({ cash: 0, qr: 100, payments: [{ method: 'qr', amount: 50 }, { method: 'qr', amount: 50 }] }), /способ оплаты недоступен/);
  assert.equal(env.paymentCalls.length, 0);
  assert.equal(env.notices.length, 1);
});
