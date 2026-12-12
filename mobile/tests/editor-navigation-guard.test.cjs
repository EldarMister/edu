const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function harness() {
  let user = { id: 'qa-owner' };
  let current;
  function run(host, render) {
    current = host;
    current.index = 0;
    try { return render(); }
    finally { current = undefined; }
  }
  const host = () => ({ slots: [], dispose: [] });
  const useAuth = (selector) => selector({ user });
  useAuth.getState = () => ({ user });
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const { slots, index } = current;
      current.index++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], (value) => { slots[index] = value; }];
    },
    useRef(value) {
      return current.slots[current.index++] ??= { current: value };
    },
    useLayoutEffect(effect, dependencies) {
      if (dependencies?.length === 0) {
        const index = current.index++;
        if (index in current.slots) return;
        current.slots[index] = true;
        const cleanup = effect();
        if (cleanup) current.dispose.push(cleanup);
      } else {
        effect();
      }
    },
    useCallback: (callback) => callback,
  };
  const create = (init) => {
    let state = init();
    const store = (selector) => selector(state);
    store.getState = () => state;
    store.setState = (next) => { state = { ...state, ...next }; };
    return store;
  };
  const file = path.join(__dirname, '../src/components/EditorNavigationGuard.tsx');
  const source = fs.readFileSync(file, 'utf8');
  const compiled = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const bindings = {
    react, 'react-native': { StyleSheet: { create: (styles) => styles } }, zustand: { create },
    '@/components/themed': { View: 'View' }, '@/components/typography': { Text: 'Text' },
    '@/components/BottomSheet': { BottomSheet: 'BottomSheet', SheetScrollView: 'SheetScrollView' },
    '@/components/ui': { Button: 'Button' },
    '@/theme': { colors: {}, fontSize: {}, spacing: {} }, '@/store/auth': { useAuth },
  };
  vm.runInNewContext(compiled, {
    module, exports: module.exports,
    require: (name) => {
      if (!(name in bindings)) throw new Error('Unexpected module ' + name);
      return bindings[name];
    },
  });
  const guard = module.exports;
  const root = host();
  let dialog = host();
  function dialogElements() {
    const outer = run(root, guard.EditorNavigationGuard);
    if (!outer) {
      dialog = host();
      return [];
    }
    const tree = run(dialog, () => outer.type(outer.props));
    const flatten = (node) => Array.isArray(node) ? node.flatMap(flatten)
      : node?.props ? [node, ...flatten(node.props.children), ...flatten(node.props.footer)] : [];
    return flatten(tree);
  }
  const button = (title) => dialogElements().find((node) => node.type === 'Button' && node.props.title === title);
  const register = (dirty, save, prompt) => {
    const editor = host();
    return { ...run(editor, () => guard.useEditorDirty(dirty, save, prompt)), dispose: () => editor.dispose.forEach((stop) => stop()) };
  };
  return { ...guard, button, register, dialogElements, logout: () => { user = null; } };
}

const nextTick = () => new Promise(setImmediate);

test('nested editor dismissals guard the nested draft and preserve the parent draft', async () => {
  const app = harness();
  let parentSaved = 0, childSaved = 0, parentClosed = 0, childClosed = 0;
  const parent = app.register(true, async () => { parentSaved++; parent.markSaved(); return true; });
  const child = app.register(true, async () => { childSaved++; child.markSaved(); return true; });
  child.confirmClose(() => { childClosed++; child.dispose(); });
  app.button('Выйти без сохранения').props.onPress();
  assert.equal(childClosed, 1);
  assert.equal(childSaved, 0);
  assert.equal(parentSaved, 0);
  assert.equal(app.hasUnsavedEditors(), true);
  app.dialogElements();
  app.confirmEditorNavigation(() => { parentClosed++; parent.dispose(); });
  app.button('Сохранить и выйти').props.onPress();
  await nextTick();
  assert.equal(parentSaved, 1);
  assert.equal(parentClosed, 1);
  assert.equal(app.hasUnsavedEditors(), false);
});

test('only one save runs while a prompt is busy and an expired session cannot resume it', async () => {
  const app = harness();
  let saveCount = 0, navigated = 0, finish;
  const draft = app.register(true, () => {
    saveCount++;
    return new Promise((resolve) => { finish = resolve; });
  });
  draft.confirmClose(() => { navigated++; });
  const { onPress } = app.button('Сохранить и выйти').props;
  onPress();
  onPress();
  assert.equal(saveCount, 1);
  app.logout();
  assert.deepEqual(app.dialogElements(), []);
  finish(true);
  await nextTick();
  assert.equal(navigated, 0);
});

test('a rejected save keeps the dirty editor and shows an error before a retry', async () => {
  const app = harness();
  const draft = app.register(true, async () => { throw new Error('Offline'); });
  let navigated = false;
  draft.confirmClose(() => { navigated = true; });
  app.button('Сохранить и выйти').props.onPress();
  await nextTick();
  assert.ok(app.dialogElements().some((node) => node.props.accessibilityRole === 'alert'));
  assert.equal(navigated, false);
  app.button('Продолжить редактирование').props.onPress();
  assert.equal(app.hasUnsavedEditors(), true);
});

test('a supply is left through its own dialog: save the draft, leave without saving or keep editing', async () => {
  const prompt = { title: 'Сохранить поставку?', question: 'В поставке есть несохранённые изменения.', save: 'Сохранить черновик и выйти' };
  const app = harness();
  let saved = 0, closed = 0, online = false;
  const supply = app.register(true, async () => {
    if (!online) return false;
    saved++;
    supply.markSaved();
    return true;
  }, prompt);
  supply.confirmClose(() => { closed++; });
  const sheet = () => app.dialogElements().find((node) => node.type === 'BottomSheet');
  assert.equal(sheet().props.title, 'Сохранить поставку?');
  assert.ok(app.button('Сохранить черновик и выйти') && app.button('Выйти без сохранения') && app.button('Продолжить редактирование'));
  assert.equal(app.button('Сохранить и выйти'), undefined);

  // Keep editing: nothing is closed and nothing is lost.
  app.button('Продолжить редактирование').props.onPress();
  assert.deepEqual(app.dialogElements(), []);
  assert.equal(closed, 0);
  assert.equal(app.hasUnsavedEditors(), true);

  // A failed save keeps the editor open with its data.
  supply.confirmClose(() => { closed++; });
  app.button('Сохранить черновик и выйти').props.onPress();
  await nextTick();
  assert.equal(closed, 0);
  assert.equal(app.hasUnsavedEditors(), true);
  assert.ok(sheet(), 'the dialog stays to retry');

  online = true;
  app.button('Сохранить черновик и выйти').props.onPress();
  await nextTick();
  assert.deepEqual([saved, closed], [1, 1]);
  assert.equal(app.hasUnsavedEditors(), false);

  // Saved: the next close leaves at once, without a second question.
  supply.confirmClose(() => { closed++; });
  assert.equal(closed, 2);
  assert.deepEqual(app.dialogElements(), []);
});

test('leaving several unsaved editors at once keeps the common wording', () => {
  const app = harness();
  app.register(true, async () => true, { title: 'Сохранить поставку?', question: '…', save: 'Сохранить черновик и выйти' });
  app.register(true, async () => true);
  app.confirmEditorNavigation(() => {});
  assert.ok(app.button('Сохранить и выйти'));
  assert.equal(app.button('Сохранить черновик и выйти'), undefined);
});
