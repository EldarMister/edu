// The guest of ordo + on the payment screen (PWA CheckoutClient), the bonuses in a receipt, an Atlas order handed over by
// its code, and the start of a work shift with the device's location.
const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { nativeThemeModules } = require('./helpers/native-theme.cjs');
const { loadPosModel } = require('./helpers/pos-model.cjs');
const { createScreen, load } = require('./helpers/screen.cjs');

const format = load('src/utils/format.ts');
const money = (value) => format.money(value);
const order = { id: 'order', updatedAt: 'now', finalAmount: '1000' };
const guest = { id: 'aida', name: 'Аида', cardNumber: '12345678', group: 'Гости', program: 'bonus', percent: 5, balance: 300, birthdayToday: false };
const friend = { ...guest, id: 'bek', name: 'Бек', cardNumber: '87654321', program: 'discount', group: 'Друзья', percent: 10, balance: 0, birthdayToday: true };

/** The payment screen with the row of the guest; the server counts the check as the backend does. */
function checkout({ till = false, loyalty = true, promotion = 0, broken } = {}) {
  const screen = createScreen();
  const native = { ActivityIndicator: 'ActivityIndicator', View: 'View', StyleSheet: { create: (x) => x } };
  const clients = { aida: guest, bek: friend };
  const asked = [];
  const quote = ({ clientId, bonuses, promotionId }) => {
    asked.push({ clientId, bonuses, promotionId });
    const client = clients[clientId], price = 1000 - promotion;
    const discount = client.program === 'discount' ? price * client.percent / 100 : 0;
    const spent = client.program === 'bonus' ? Math.min(client.balance, bonuses ?? client.balance) : 0;
    const finalAmount = price - discount - spent;
    return { baseAmount: 1000, promotionAmount: promotion, finalAmount, loyalty: { client, program: client.program, discount, spent, spendable: client.balance,
      earned: client.program === 'bonus' ? finalAmount * client.percent / 100 : 0, balance: client.balance } };
  };
  const query = {
    keepPreviousData: Symbol('previous'),
    useQuery({ queryKey, enabled }) {
      if (!enabled) return { data: undefined, isError: false, isSuccess: false, isFetching: false, isPlaceholderData: false, refetch() {} };
      if (broken?.()) return { data: undefined, isError: true, error: new Error('Нет связи'), isSuccess: false, isFetching: false, isPlaceholderData: false, refetch: () => screen.draw() };
      const data = queryKey[0] === 'till-clients' ? Object.values(clients).filter(({ name }) => name.toLowerCase().includes(queryKey[1].toLowerCase()))
        : quote({ promotionId: queryKey[3] ?? undefined, clientId: queryKey[5], bonuses: queryKey[6] === 'all' ? undefined : queryKey[6] });
      return { data, isError: false, isSuccess: true, isFetching: false, isPlaceholderData: false, refetch() {} };
    },
    useMutation({ onSuccess }) {
      const [error, setError] = screen.hooks.useState(null);
      return { isPending: false, isError: !!error, error, reset: () => setError(null), mutate(code) {
        const found = Object.values(clients).find(({ cardNumber }) => cardNumber === code);
        if (found) onSuccess(found); else setError(new Error('Карта не найдена'));
      } };
    },
  };
  const Field = 'Field';
  const { CheckoutClient, useCheckoutClient } = load('src/screens/waiter/CheckoutClient.tsx', {
    react: screen.hooks, 'react-native': native, ...nativeThemeModules(native), 'react-native-svg': { default: 'Svg', Circle: 'Circle', Path: 'Path' },
    '@tanstack/react-query': query, '@/theme/pos': { usePosPalette: () => till ? { ink: 'ink', muted: 'muted', green: 'green', accent: 'accent', bg: 'bg' } : null },
    '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' }, '@/components/typography': { Text: 'Text' },
    '@/components/FastPressable': { FastPressable: 'FastPressable' }, '@/components/PwaIcon': { PwaIcon: 'PwaIcon' }, '@/components/ui': { Button: 'Button', Field },
    '@/lib/api': { api: {}, apiError: (error) => error.message }, '@/lib/i18n': { useT: () => (value) => value }, '@/utils/format': format,
    './CardScanner': { CardScanner: 'CardScanner' }, './pos/PosParts': { DialogList: 'DialogList', PosDialog: 'PosDialog', PosRow: 'PosRow', Tile: 'Tile' },
  });
  let state, changes = 0;
  function Payment({ order: current = order, open = true }) {
    const discount = { payload: promotion ? { promotionId: 'promo' } : {}, query: { data: { loyalty } } };
    state = useCheckoutClient(current, open, discount);
    return React.createElement(CheckoutClient, { state, busy: false, onChange: () => { changes++; } });
  }
  screen.show(Payment, {});
  const { all, text, act } = screen;
  const touch = (name) => all().find((node) => ['FastPressable', 'Button', 'Tile'].includes(node.type) && (node.props.accessibilityLabel ?? node.props.label ?? text(node)).startsWith(name));
  return { ...screen, asked, state: () => state, changes: () => changes, touch, press: (name) => act(touch(name)),
    pay: (props) => screen.show(Payment, props),
    type(value) { all().find(({ type }) => type === Field).props.onChangeText(value); screen.draw(); },
    enter() { all().find(({ type }) => type === Field).props.onSubmitEditing(); screen.draw(); },
    scan(code) { all().find(({ type }) => type === 'CardScanner').props.onCode(code); screen.draw(); },
    sheet: () => all().find(({ type }) => type === 'BottomSheet' || type === 'PosDialog'),
  };
}

test('without ordo + the payment screen has no guest and the check is paid as before', () => {
  const s = checkout({ loyalty: false });
  assert.equal(s.content(), '');
  assert.equal(s.state().ready, true);
  assert.equal(s.state().total, undefined);
  assert.deepEqual(s.state().payload, {});
  assert.deepEqual(s.asked, []);
});

for (const till of [false, true]) {
  const where = till ? 'cash desk' : 'phone';

  test(`${where}: a guest is found by the card, and their bonuses are spent whole or not at all`, () => {
    const s = checkout({ till });
    s.press('Клиент ordo +');
    assert.equal(s.sheet().type, till ? 'PosDialog' : 'BottomSheet');
    s.type('1234 5678');
    s.enter();
    assert.match(s.content(), /Бонусов у клиента/);
    assert.ok(s.content().includes(money(300)));
    s.press(`Списать ${money(300)}. К оплате ${money(700)}`);
    assert.equal(s.sheet(), undefined);
    assert.equal(s.state().total, 700);
    assert.deepEqual(s.state().payload, { clientId: 'aida', bonuses: 300 });
    assert.equal(s.changes(), 1);
    assert.ok(s.content().includes(`−${money(300)} · +${money(35)}`), s.content());
    // The same guest again, this time the bonuses are kept.
    s.press('Клиент ordo +: Аида');
    s.press(`Не списывать. К оплате ${money(1000)}`);
    assert.equal(s.state().total, 1000);
    assert.deepEqual(s.state().payload, { clientId: 'aida', bonuses: 0 });
    s.press('Убрать клиента');
    assert.deepEqual([s.state().total, s.state().ready, s.changes()], [undefined, true, 3]);
    assert.deepEqual(s.state().payload, {});
  });

  test(`${where}: a guest with a discount has one answer, counted after the promotion`, (context) => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const s = checkout({ till, promotion: 100 });
    s.press('Клиент ordo +');
    s.type('бе');
    assert.ok(!s.content().includes('Бек'), 'the search waits until the typing stops');
    context.mock.timers.tick(250);
    s.draw();
    s.press('Бек');
    assert.match(s.content(), /Сегодня день рождения/);
    assert.ok(s.content().includes('Скидка клиента'));
    assert.ok(s.content().includes(money(810)));
    s.press('Применить');
    assert.deepEqual(s.state().payload, { clientId: 'bek', bonuses: 0 });
    assert.equal(s.state().total, 810);
    assert.ok(s.asked.every(({ promotionId }) => promotionId === 'promo'));
  });
}

test('the scanned card chooses the guest, an unknown one is told and can be typed again', () => {
  const s = checkout();
  s.press('Клиент ordo +');
  s.press('Сканировать QR');
  s.scan('00000000');
  assert.match(s.content(), /Карта не найдена/);
  s.type('8765');
  assert.doesNotMatch(s.content(), /Карта не найдена/);
  s.press('Сканировать QR');
  s.scan('87654321');
  assert.match(s.content(), /Друзья · Скидка 10%/);
});

test('without the guest\'s conditions the check cannot be paid, and another order starts without a guest', () => {
  let broken = false;
  const s = checkout({ broken: () => broken });
  s.press('Клиент ordo +');
  s.type('12345678');
  s.enter();
  s.press('Списать');
  broken = true;
  s.draw();
  assert.equal(s.state().ready, false);
  assert.deepEqual(s.state().payload, {});
  assert.match(s.content(), /Нет связи Повторить/);
  broken = false;
  s.draw();
  assert.equal(s.state().ready, true);
  s.pay({ order: { ...order, id: 'next' } });
  assert.equal(s.state().client, undefined);
});

test('a receipt names the dish discounts, the promotion, the guest\'s discount and the bonuses, and they add up', () => {
  const lines = (values) => format.discountLines(values).map(({ name, label, amount }) => [name ?? label, amount]);
  assert.deepEqual(lines({ discountAmount: '470.50', promotionAmount: '100', promotionName: 'Обед', loyaltyDiscount: '50', loyaltySpent: '300' }),
    [['Скидка', 20.5], ['Обед', 100], ['Скидка клиента', 50], ['Бонусами', 300]]);
  assert.deepEqual(lines({ discountAmount: '100', promotionAmount: '100' }), [['Скидка', 100]]);
  assert.deepEqual(lines({ discountAmount: '0' }), []);
  // A server without ordo + sends neither of them.
  assert.deepEqual(lines({ discountAmount: '15' }), [['Скидка', 15]]);
});

test('until Atlas hands orders over by a code, a ready delivery is closed with «Курьер оплатил»', () => {
  const { awaitsAtlasCourier, courierMayPay } = load('src/lib/atlasOrder.ts');
  const atlas = { externalOrderId: 'atlas:1', source: 'delivery', externalPayment: 'courier' };
  for (const status of ['sent_to_kitchen', 'accepted_by_kitchen', 'cooking', 'partially_rejected', 'ready', 'picked_up', 'served', 'waiting_payment']) {
    // Any code would be refused: nothing asks the cashier for it.
    assert.equal(awaitsAtlasCourier({ ...atlas, status }), false, status);
    assert.equal(courierMayPay({ ...atlas, status }), ['ready', 'picked_up', 'served', 'waiting_payment'].includes(status), status);
  }
  assert.equal(awaitsAtlasCourier({ ...atlas, status: 'ready', source: 'pickup' }), false);
  assert.equal(awaitsAtlasCourier({ status: 'ready', source: 'delivery', externalOrderId: null }), false);
  assert.equal(courierMayPay({ status: 'served', externalPayment: 'online' }), false);
});

test('a delivery has no «С собой» on its dishes', () => {
  const tiles = (offsite) => loadPosModel().detailTiles({ chosen: [], actionable: 2, closed: false, offsite, canPack: true, canMove: false, fixedComposition: false, cancelPending: false })
    .map(({ key }) => key).join();
  assert.equal(tiles(false), 'takeaway,pack,cancel,all,none');
  assert.equal(tiles(true), 'pack,cancel,all,none');
});

function handover(answer) {
  const screen = createScreen();
  const native = { View: 'View', StyleSheet: { create: (x) => x } };
  const sent = [];
  const { useAtlasHandoverDialog } = load('src/screens/waiter/AtlasHandoverDialog.tsx', {
    react: screen.hooks, 'react-native': native, ...nativeThemeModules(native), '@/components/typography': { Text: 'Text' },
    '@/components/FastPressable': { FastPressable: 'FastPressable' }, '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' },
    '@/components/ui': { Button: 'Button' }, '@/lib/api': { apiError: (error) => error.message }, '@/lib/i18n': { useT: () => (value) => value },
    '@/utils/format': format, 'react-native-svg': { default: 'Svg', Path: 'Path' },
    '@/services/api/waiter': { useAtlasHandover() {
      const [state, setState] = screen.hooks.useState({});
      return { isPending: false, isError: !!state.error, ...state, reset: () => setState({}), mutate(code, { onError }) {
        sent.push(code);
        const result = answer(code);
        if (result instanceof Error) { setState({ error: result }); onError(result); } else setState({ data: result });
      } };
    } },
  });
  let dialog;
  screen.show(function Orders() { dialog = useAtlasHandoverDialog(); return dialog.node; });
  dialog.show(); screen.draw();
  const key = (label) => screen.all().find((node) => node.type === 'FastPressable' && node.props.accessibilityLabel === label);
  return { ...screen, sent, keys: (labels) => labels.forEach((label) => screen.act(key(label))),
    button: () => screen.all().find(({ type }) => type === 'Button'), again: () => { dialog.show(); screen.draw(); } };
}

test('the courier\'s code is four digits; a wrong one is told and typed again, a right one names the order and the cash', () => {
  const result = { order: { number: 'A-7', paymentMethod: 'CASH', kitchen: { orderNumber: '0012', status: 'picked_up' } }, tillOrderId: 'o', cash: 640, paymentError: null };
  const s = handover((code) => code === '4321' ? result : new Error('Код не подходит'));
  s.keys(['1', '2', 'Стереть', '3', '4']);
  assert.equal(s.button().props.disabled, true);
  s.keys(['5', '6']);
  s.act(s.button());
  assert.deepEqual(s.sent, ['1345']);
  assert.match(s.content(), /Код не подходит/);
  s.keys(['9', 'Очистить', '4', '3', '2', '1']);
  assert.doesNotMatch(s.content(), /Код не подходит/);
  s.act(s.button());
  assert.match(s.content(), /Курьер оплатил/);
  assert.ok(s.content().includes(money(640)));
  assert.equal(s.button().props.title, 'Готово');
  s.act(s.button());
  assert.equal(s.content(), '');
  s.again();
  assert.equal(s.button().props.title, 'Выдать заказ');
});

test('an order given away without the money says how to take it', () => {
  const s = handover(() => ({ order: { number: 'A-7', paymentMethod: 'CASH', kitchen: null }, tillOrderId: null, cash: null, paymentError: 'Кассовая смена не открыта' }));
  s.keys(['1', '2', '3', '4']);
  s.act(s.button());
  assert.match(s.content(), /Деньги не приняты: Кассовая смена не открыта\. Примите их кнопкой «Курьер оплатил» в заказе\./);
});

function shifts({ requires = false, granted = true, recent = null, current = async () => ({ coords: { latitude: 42.87, longitude: 74.6 } }) }) {
  const calls = [];
  let prompts = 0;
  class UserFacingError extends Error {}
  const { startWorkShift } = load('src/services/api/startWorkShift.ts', {
    axios: { default: { isAxiosError: (error) => !!error.response }, isAxiosError: (error) => !!error.response },
    'expo-location': { Accuracy: { High: 4 }, requestForegroundPermissionsAsync: async () => { prompts++; return { granted }; },
      getLastKnownPositionAsync: async () => recent, getCurrentPositionAsync: current },
    '@/lib/api': { UserFacingError, api: { post: async (url, body) => {
      calls.push(body);
      if (requires && !body) throw Object.assign(new Error('409'), { response: { data: { code: 'WORK_SHIFT_LOCATION_REQUIRED' } } });
      return { data: { id: 'shift' } };
    } } },
  });
  return { calls, prompts: () => prompts, start: () => startWorkShift('/staff/shifts/start'), UserFacingError };
}

test('the location is asked for only in a cafe that checks where a shift starts', async () => {
  const free = shifts({});
  assert.deepEqual(await free.start(), { id: 'shift' });
  assert.deepEqual([free.calls, free.prompts()], [[undefined], 0]);
  const strict = shifts({ requires: true });
  assert.deepEqual(await strict.start(), { id: 'shift' });
  assert.deepEqual(strict.calls, [undefined, { latitude: 42.87, longitude: 74.6 }]);
  const known = shifts({ requires: true, recent: { coords: { latitude: 1, longitude: 2 } }, current: () => assert.fail('a fresh location is enough') });
  await known.start();
  assert.deepEqual(known.calls[1], { latitude: 1, longitude: 2 });
});

test('without the location the employee is told what to do, and nothing is sent', async () => {
  const denied = shifts({ requires: true, granted: false });
  await assert.rejects(denied.start(), (error) => error instanceof denied.UserFacingError && /Разрешите приложению доступ/.test(error.message));
  assert.equal(denied.calls.length, 1);
  const off = shifts({ requires: true, current: async () => { throw new Error('gps'); } });
  await assert.rejects(off.start(), (error) => error instanceof off.UserFacingError && /геолокация включена/.test(error.message));
});

test('a position keeps how its employees start a shift; anything unknown means the cafe\'s own rule', () => {
  const { resolvePermissions } = load('src/lib/permissions.ts');
  const rule = (workShiftStart) => resolvePermissions('WAITER', { terminalAccess: true, workShiftStart })?.workShiftStart;
  assert.deepEqual([rule('self'), rule('approval'), rule('default'), rule(undefined)], ['self', 'approval', undefined, undefined]);
});

test('a product hands its stock item to its first modification and takes a shared one back', () => {
  const { returningVariantId, stockHeirKey } = load('src/screens/admin/menuGoodsStock.ts');
  const row = (key, name = '', price = '', id) => ({ key, id, name, price });
  const cola = { stockIngredientId: 'cola', variants: [] };
  assert.equal(stockHeirKey(cola, [row('a'), row('b', '0,5 л'), row('c', '1 л')]), 'b');
  assert.equal(stockHeirKey(cola, [row('a'), row('b')]), 'a');
  assert.equal(stockHeirKey({ stockIngredientId: 'cola', variants: [{ id: 'v' }] }, [row('a', '1 л')]), undefined);
  assert.equal(stockHeirKey(null, [row('a', '1 л')]), undefined);
  const variants = (...items) => ({ stockIngredientId: null, variants: items.map((stockIngredientId, index) => ({ id: `v${index}`, stockIngredientId })) });
  assert.equal(returningVariantId(variants(null, 'cola', 'cola')), 'v1');
  assert.equal(returningVariantId(variants('cola', 'fanta')), undefined);
  assert.equal(returningVariantId(variants(null)), undefined);
});

test('the new words are in the Kyrgyz dictionary', () => {
  const { translate } = load('src/lib/i18n.ts', { '@/store/locale': {} });
  for (const word of ['Не выбран', 'Убрать клиента', 'Бонусы', 'Скидка клиента', 'Бонусами', 'Не списывать', 'Списать', 'К оплате', 'Другой клиент',
    'Сегодня день рождения', 'Сумма заказа', 'Бонусов у клиента', 'Можно списать на этот чек', 'Начислим бонусов', 'Номер карты или имя', 'Найти',
    'Сканировать QR', 'Закрыть камеру', 'Применить', 'Клиент', 'Начислено бонусов', 'Выдать по коду', 'Выдать заказ', 'Заказ выдан курьеру', 'Код выдачи',
    'Очистить', 'Стереть', 'Сброс', 'Курьер оплатил', 'наличными', 'Деньги не приняты', 'Начало смены', 'Как в настройках заведения', 'Начинает смену сам',
    'Только с подтверждением', 'После сохранения появится отдельная складская позиция.', 'Показать ещё', 'из', 'Клиенты', 'Группы клиентов',
    'Программы лояльности', 'Исключения', 'Скидки и акции']) assert.notEqual(translate(word, 'ky'), word, word);
});

test('the receipt lists what the guest paid extra under the dish', () => {
  const lines = format.receiptModifierLines({ modifiers: [{ name: 'Сироп', quantity: 2, amount: '80' }, { name: 'Сыр', quantity: 1, amount: '45.5' }] });
  assert.deepEqual(lines.map((line) => line.replace(/\u00a0/g, ' ')), ['+ Сироп ×2 80 с', '+ Сыр 45,50 с']);
  assert.deepEqual(format.receiptModifierLines({}), []);
});
