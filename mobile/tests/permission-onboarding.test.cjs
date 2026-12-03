const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(relative) {
  const source = fs.readFileSync(path.join(__dirname, '../src/features/onboarding', relative), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const module = { exports: {} };
  vm.runInNewContext(outputText, { module, exports: module.exports, require: () => ({}) });
  return module.exports;
}

const model = load('model.ts');
const { ONBOARDING_CONTENT } = load('steps.ts');

test('system answers map to the real permission state', () => {
  const map = model.fromExpoPermission;
  assert.equal(map({ status: 'granted', granted: true, canAskAgain: true }), 'granted');
  assert.equal(map({ status: 'undetermined', granted: false, canAskAgain: true }), 'undetermined');
  assert.equal(map({ status: 'denied', granted: false, canAskAgain: true }), 'denied');
  assert.equal(map({ status: 'denied', granted: false, canAskAgain: false }), 'blocked');
  assert.equal(model.fromBatteryReading(true, true), 'granted');
  assert.equal(model.fromBatteryReading(false, true), 'denied');
  assert.equal(model.fromBatteryReading(null, true), 'unavailable');
  assert.equal(model.fromBatteryReading(undefined, false), 'unavailable', 'a build without the module cannot tell');
});

test('steps already in place are not shown, and nothing is shown when all are', () => {
  const next = model.nextStepIndex;
  assert.equal(next({ notifications: 'undetermined', microphone: 'undetermined', battery: 'denied' }, 0), 0);
  assert.equal(next({ notifications: 'granted', microphone: 'denied', battery: 'denied' }, 0), 1);
  assert.equal(next({ notifications: 'granted', microphone: 'granted', battery: 'denied' }, 0), 2);
  assert.equal(next({ notifications: 'granted', microphone: 'granted', battery: 'granted' }, 0), -1);
  assert.equal(next({ notifications: 'denied', microphone: 'granted', battery: 'unsupported' }, 1), -1, 'no battery screen where the platform has no such setting');
  assert.equal(next({ notifications: 'denied', microphone: 'error', battery: 'unavailable' }, 1), 1, 'a failed read still shows the step');
});

test('the main button asks the system, or opens the settings once only they can change it', () => {
  const action = model.primaryAction;
  assert.equal(action('notifications', 'undetermined'), 'request');
  assert.equal(action('notifications', 'denied'), 'request');
  assert.equal(action('notifications', 'blocked'), 'settings');
  assert.equal(action('microphone', 'error'), 'request');
  assert.equal(action('microphone', 'granted'), 'continue');
  assert.equal(action('battery', 'denied'), 'settings');
  assert.equal(action('battery', 'unavailable'), 'settings');
  assert.equal(action('battery', 'granted'), 'continue');
});

test('skipping is stored apart from a granted permission', () => {
  assert.equal(model.outcomeFor('granted', true), 'granted');
  assert.equal(model.outcomeFor('granted', false), 'already');
  assert.equal(model.outcomeFor('denied', true), 'skipped');
  assert.equal(model.outcomeFor('blocked', false), 'skipped');
  assert.equal(model.outcomeFor('unsupported', false), 'unsupported');
});

test('a note explains a refusal and what to do next', () => {
  const hint = model.stepHint;
  assert.equal(hint('notifications', 'undetermined', false), null);
  assert.equal(hint('notifications', 'denied', false), null, 'no note before the user tried');
  assert.match(hint('notifications', 'denied', true), /попробовать ещё раз/);
  assert.match(hint('notifications', 'blocked', false), /настройках телефона/);
  assert.match(hint('microphone', 'blocked', true), /микрофону запрещён/);
  assert.equal(hint('battery', 'denied', false), null);
  assert.match(hint('battery', 'denied', true), /не снято/, 'coming back from the settings is not a success by itself');
  assert.match(hint('battery', 'unavailable', true), /вручную/);
  assert.match(hint('microphone', 'error', true), /Не удалось/);
});

test('the three screens carry the reference texts and switch states', () => {
  assert.deepEqual([...model.ONBOARDING_STEPS], ['notifications', 'microphone', 'battery']);
  const view = (id) => {
    const step = ONBOARDING_CONTENT[id];
    return [step.icon, step.setting, step.title.join(' '), step.text.join(' '), step.action, step.switchOn];
  };
  assert.deepEqual(view('notifications'), ['bell', 'Уведомления', 'Разрешите уведомления',
    'Будьте в курсе новых заказов и сообщений.', 'Включить уведомления', true]);
  assert.deepEqual(view('microphone'), ['microphone', 'Микрофон', 'Разрешите доступ к микрофону',
    'Чтобы записывать и отправлять голосовые сообщения.', 'Разрешить доступ', true]);
  assert.deepEqual(view('battery'), ['battery', 'Энергосбережение', 'Отключите энергосбережение',
    'Чтобы приложение могло работать в фоне и сообщать о новых заказах.', 'Открыть настройки', false]);
});
