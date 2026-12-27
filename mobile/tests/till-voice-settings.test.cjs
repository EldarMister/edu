// «Настройки озвучки» in the profile: tiles at the wide till, the sheet with switches on a phone.
const assert = require('node:assert/strict');
const test = require('node:test');
const { createScreen, load } = require('./helpers/screen.cjs');
const { appModules } = require('./helpers/opaque.cjs');

const speakers = [{ value: 'baya', label: 'Бая' }, { value: 'aidar', label: 'Айдар' }];

function sheet(till) {
  const screen = createScreen(), byUser = {}, cleared = [];
  const store = { byUser, patch: (id, next) => { byUser[id] = { ...byUser[id], ...next }; } };
  const modules = appModules(screen.hooks, {
    '@/theme/pos': { usePosPalette: () => till ? { muted: 'grey' } : null },
    '@/services/kitchenVoiceSettings': { KITCHEN_SPEAKERS: speakers, KITCHEN_SPEECH_RATES: [0.8, 1, 1.2], WAITER_VOICE_TEST_SCENARIOS: ['a'], KITCHEN_VOICE_TEST_SCENARIOS: ['b'] },
    '@/services/waiterVoiceSettings': { defaultWaiterVoice: { speaker: 'baya', speechRate: 1, notificationsEnabled: true, voiceEnabled: true }, useWaiterVoiceSettings: (select) => select(store) },
    '@/services/waiterVoice': { waiterVoice: { clear: async () => cleared.push(true) } },
    'react-native-reanimated': new Proxy({ __esModule: true, default: { View: 'AnimatedView' }, Easing: { bezier: () => 0 } },
      { get: (known, name) => known[name] ?? (name === 'useSharedValue' ? (value) => ({ value }) : name === 'useAnimatedStyle' ? () => ({}) : () => 0) }),
  });
  modules['react-native'].PanResponder = { create: () => ({ panHandlers: {} }) };
  screen.show(load('src/screens/kitchen/KitchenVoiceSettingsSheet.tsx', modules).WaiterVoiceSettingsSheet, { visible: true, onClose() {}, userId: 'u1' });
  const tiles = () => screen.all().filter((node) => node.type === 'Tile');
  return { ...screen, byUser, cleared, chosen: () => tiles().filter((node) => node.props.pressed).map(screen.text),
    press: (label) => screen.act(tiles().find((node) => screen.text(node) === label)) };
}

test('at the till every setting is a row of tiles, in the order of the PWA', () => {
  const screen = sheet(true);
  const text = screen.content();
  const order = ['Голос', 'Скорость озвучки', 'Звук уведомлений', 'Голосовая озвучка'].map((part) => text.indexOf(part));
  assert.ok(order.every((at, index) => at >= 0 && (!index || at > order[index - 1])), String(order));
  assert.deepEqual(screen.chosen(), ['Бая', '1.0x', 'Включён', 'Включена']);
  for (const label of ['Айдар', '1.2x', 'Выключен', 'Выключена']) screen.press(label);
  assert.deepEqual(screen.byUser.u1, { speaker: 'aidar', speechRate: 1.2, notificationsEnabled: false, voiceEnabled: false });
  assert.equal(screen.cleared.length, 1);
  assert.deepEqual(screen.chosen(), ['Айдар', '1.2x', 'Выключен', 'Выключена']);
});

test('a phone keeps the sheet with the switches', () => {
  const types = sheet(false).all().map((node) => node.type);
  assert.ok(types.includes('BottomSheet') && types.includes('Toggle'));
  assert.equal(types.includes('Tile') || types.includes('PosDialog'), false);
});
