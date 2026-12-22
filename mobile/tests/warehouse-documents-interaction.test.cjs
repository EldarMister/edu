const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true };
function pure(file) {
  const result = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), { compilerOptions }).outputText, {
    module: result, exports: result.exports, require(name) {
      if (name === 'expo-crypto') return require('node:crypto');
      if (name === '@/services/api/warehouseUnits') return pure('services/api/warehouseUnits.ts');
      throw new Error(`Unexpected runtime dependency: ${name}`);
    },
  });
  return result.exports;
}

/** Renders function components recursively; each component instance keeps hook state by its position in the tree. */
function harness({ canApprove = true } = {}) {
  const stores = new Map(); let current; let saveBody; const transitions = []; const notices = [];
  let pendingClose; let closes = 0;
  const state = { doc: undefined };
  const hook = () => current.cursor++;
  const react = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const store = current; const index = hook();
      if (!(index in store.slots)) store.slots[index] = typeof initial === 'function' ? initial() : initial;
      return [store.slots[index], (value) => { store.slots[index] = typeof value === 'function' ? value(store.slots[index]) : value; }];
    },
    useRef(initial) { const store = current; const index = hook(); return store.slots[index] ??= { current: initial }; },
    useEffect() {},
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/admin/WarehouseDocumentsTab.tsx'), 'utf8');
  const module = { exports: {} };
  const named = (names) => Object.fromEntries(names.map((name) => [name, name]));
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions }).outputText, {
    module, exports: module.exports, require(name) {
      if (name === 'react') return react;
      if (name === 'react-native') return { StyleSheet: { create: (value) => value, hairlineWidth: 1 } };
      if (name === 'expo-crypto') return require('node:crypto');
      if (name === '@/components/EditorNavigationGuard') return { useEditorDirty: (dirty, save) => ({ markSaved() {},
        confirmClose(next) { if (dirty) pendingClose = { save, next }; else next(); },
      }) };
      if (name === '@/components/typography') return { Text: 'Text', TextInput: 'TextInput', Alert: { alert(_title, _text, actions) { actions.at(-1)?.onPress?.(); } } };
      if (name === '@/hooks/usePermissions') return { usePermissions: () => ({ canAction: (key) => key === 'warehouseApprove' ? canApprove : true, can: () => false }) };
      if (name === '@/lib/api') return { apiError: (error) => String(error?.message ?? error) };
      if (name === '@/lib/i18n') return { useT: () => (value) => value };
      if (name === '@/services/api/stockDocuments') return {
        stockDocumentWorkbook: () => ({}),
        useWriteoffReasons: () => ({}),
        useStockDocument: () => ({ data: state.doc, isPending: false, refetch: async () => ({ data: state.doc }) }),
        useStockDocumentMutations: () => ({
          save: { isPending: false, mutateAsync: async (body) => {
            saveBody = JSON.parse(JSON.stringify(body));
            const saved = { ...state.doc, revision: state.doc.revision + 1, countedAt: body.countedAt === undefined ? state.doc.countedAt : body.countedAt,
              status: body.finalize === 'post' ? 'posted' : body.finalize === 'submit' ? 'submitted' : 'draft',
              items: state.doc.items.map((row) => ({ ...row, quantity: body.items.find((item) => item.ingredientId === row.ingredientId).quantity })) };
            state.doc = saved;
            return saved;
          } },
          transition: { isPending: false, mutateAsync: async (body) => {
            transitions.push(body);
            if (body.action === 'reopen' && state.doc.status === 'posted') state.doc = { ...state.doc, status: 'draft', reopenedAt: '2026-11-03T10:00:00Z', revision: state.doc.revision + 1 };
            return state.doc;
          } },
          editPostedWriteoff: { isPending: false },
        }),
      };
      if (name === '@/services/api/warehouse') return {
        purchaseNumber: String, qty: (value, unit) => `${value} ${unit}`, useWarehousePackages: () => ({}),
        useIngredients: () => ({ data: [], isSuccess: true, isPending: false, isError: false, refetch() {} }),
        usePurchase: () => ({ data: undefined, isSuccess: false, isPending: false }),
      };
      if (name === '@/store/notifications') return { useNotifications: (select) => select({ push: (notice) => notices.push(notice.message) }) };
      if (name === '@/theme') return { colors: {}, spacing: {}, fontSize: {} };
      if (name === '@/utils/format') return { money: String };
      if (name === '@/utils/warehouseBalance') return { balanceMoney: String };
      if (name === '@/utils/warehouseDocumentForm') return pure('utils/warehouseDocumentForm.ts');
      if (name === '@/utils/warehouseStockShortages') return pure('utils/warehouseStockShortages.ts');
      if (name === '@/utils/warehouseTiming') return pure('utils/warehouseTiming.ts');
      if (name === '@/utils/warehouseWriteoffForm') return pure('utils/warehouseWriteoffForm.ts');
      if (name === './WarehouseWriteoffLines') return { WarehouseWriteoffLines: 'WarehouseWriteoffLines',
        useWarehouseWriteoffLines: () => ({ ready: true, dirty: false, adopt() {}, input: () => [], lines: [], rows: [], issues: new Map(), options: {} }) };
      if (name === './WarehouseWriteoffReasonField') return { WarehouseWriteoffReasonField: 'ReasonField', writeoffReasonInput: () => ({}), writeoffReasonLabel: () => '' };
      if (name === './WarehouseWriteoffFileImport') return { WarehouseWriteoffFileImport: 'FileImport', exportWriteoffLines() {} };
      if (name === './RecordCards') return { useRecordCards: () => true };
      if (name === './warehouseMovementPrint') return { printWarehouseTable: async () => {} };
      return named(['FlatList', 'ScrollView', 'View', 'FastPressable', 'PwaIcon', 'Select', 'Button', 'Card', 'Field', 'WarehouseTimingField',
        'WarehouseOperationDateField', 'WarehouseWorkspace', 'WarehouseDocumentRegister', 'WarehouseDocumentProductPicker', 'WarehouseDocumentStockWarnings',
        'WarehouseInventoryScope', 'WarehouseWriteoffReasonsPage', 'WarehouseConfirmDialog', 'WarehouseStatusChip', 'WarehouseToolButton', 'WarehouseTextTool', 'WarehouseWorkbook', 'WorkspaceSearch',
        'WarehouseInventoryFlow', 'WorkspaceTabs']);
    },
  });

  function renderNode(node, key) {
    if (Array.isArray(node)) return node.map((child, index) => renderNode(child, `${key}.${index}`));
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') {
      const id = `${key}/${node.type.name}`;
      const store = stores.get(id) ?? { slots: [] };
      stores.set(id, store);
      store.cursor = 0;
      const previous = current; current = store;
      const output = node.type(node.props);
      current = previous;
      return renderNode(output, id);
    }
    const props = { ...node.props };
    for (const slot of ['children', 'footer', 'headerActions', 'ListHeaderComponent', 'ListFooterComponent', 'ListEmptyComponent'])
      if (slot in props) props[slot] = renderNode(props[slot], `${key}/${slot}`);
    if (props.renderItem) props.rendered = props.data.map((item) => renderNode(props.renderItem({ item }), `${key}/item:${props.keyExtractor(item)}`));
    return { type: node.type, props };
  }
  function render(document) {
    if (document) state.doc = document;
    return renderNode({ type: module.exports.DocumentSheet, props: { id: state.doc.id, locations: [{ id: 'warehouse', name: 'Основной' }], onClose() { closes++; } } }, 'root');
  }
  function flatten(tree, result = []) {
    if (!tree || typeof tree !== 'object') return result;
    if (Array.isArray(tree)) { tree.forEach((value) => flatten(value, result)); return result; }
    result.push(tree);
    for (const slot of ['children', 'footer', 'headerActions', 'ListHeaderComponent', 'ListFooterComponent', 'ListEmptyComponent', 'rendered'])
      flatten(tree.props?.[slot], result);
    return result;
  }
  return { render, flatten, state, notices, transitions,
    get pendingClose() { return pendingClose; }, get closes() { return closes; }, get body() { return saveBody; },
  };
}

const doc = () => ({ id: 'inventory', warehouseId: 'warehouse', kind: 'inventory', mode: 'partial', reason: null, note: null, status: 'draft', revision: 7,
  createdAt: '2026-11-01T10:00:00Z', submittedAt: null, postedAt: null, countedAt: null, effectiveAt: null, varianceValue: null, itemsCount: 2,
  items: [{ ingredientId: 'rice', name: 'Рис', unit: 'кг', expected: 5, quantity: 2, difference: -3, value: null }, { ingredientId: 'oil', name: 'Масло', unit: 'л', expected: 1, quantity: null, difference: null, value: null }] });
const wait = () => new Promise((resolve) => setImmediate(resolve));
const fields = (h, tree) => h.flatten(tree).filter((node) => node.type === 'Field' && node.props.label?.startsWith('Фактический остаток'));
const button = (h, tree, title) => h.flatten(tree).find((node) => node.type === 'Button' && node.props.title === title);
const link = (h, tree, text) => h.flatten(tree).find((node) => node.type === 'FastPressable'
  && h.flatten(node.props.children).some((child) => child.type === 'Text' && child.props.children.join('') === text));
const texts = (h, tree) => h.flatten(tree).filter((node) => node.type === 'Text').map((node) => node.props.children.flat().join(''));

test('native partial draft sends zero and selected null without silently dropping a position', async () => {
  const h = harness(); let tree = h.render(doc());
  fields(h, tree)[0].props.onChangeText('0'); tree = h.render();
  assert.equal(button(h, tree, 'Провести инвентаризацию').props.disabled, true);
  button(h, tree, 'Сохранить черновик').props.onPress(); await wait();
  assert.deepEqual(h.body.items, [{ ingredientId: 'rice', quantity: 0 }, { ingredientId: 'oil', quantity: null }]);
  assert.equal(h.body.revision, 7); assert.equal(h.body.finalize, undefined); assert.equal(h.transitions.length, 0);
  assert.deepEqual(h.notices, ['Черновик сохранён']);
});

// PWA StockDocumentModal registers useEditorDirty(dirty) without a save callback: leaving only offers
// «Продолжить редактирование» / «Выйти без сохранения», and nothing is sent to the server.
test('closing a changed inventory asks first and leaves without saving like the PWA', async () => {
  const h = harness();
  let tree = h.render(doc());
  fields(h, tree)[1].props.onChangeText('0');
  link(h, tree, 'Изменить параметры').props.onPress();
  tree = h.render();
  h.flatten(tree).find((node) => node.type === 'WarehouseTimingField').props.onChange({ mode: 'past', date: '2026-11-01', time: '10:25' });
  tree = h.render();
  h.flatten(tree).find((node) => node.type === 'WarehouseWorkspace').props.onClose();
  assert.equal(h.closes, 0);
  assert.equal(h.pendingClose.save, undefined);
  h.pendingClose.next();
  await wait();
  assert.equal(h.closes, 1);
  assert.equal(h.body, undefined);
});

test('native finalize sends the current revision and all counts atomically', async () => {
  const h = harness(); let tree = h.render(doc());
  assert.ok(texts(h, tree).includes('Посчитано: 1 из 2'));
  fields(h, tree)[1].props.onChangeText('0'); tree = h.render();
  assert.equal(button(h, tree, 'Провести инвентаризацию').props.disabled, false);
  button(h, tree, 'Провести инвентаризацию').props.onPress(); await wait();
  assert.equal(h.body.finalize, 'post'); assert.equal(h.body.revision, 7);
  assert.deepEqual(h.body.items, [{ ingredientId: 'rice', quantity: 2 }, { ingredientId: 'oil', quantity: 0 }]);
  assert.deepEqual(h.notices, ['Документ проведён']);
});

test('filtering uncounted products leaves hidden counts intact when saving the draft', async () => {
  const h = harness(); let tree = h.render(doc());
  h.flatten(tree).find((node) => node.type === 'Select' && node.props.title === 'Позиции инвентаризации').props.onChange('uncounted');
  tree = h.render();
  assert.equal(fields(h, tree).length, 1);
  fields(h, tree)[0].props.onFocus();
  fields(h, tree)[0].props.onChangeText('0');
  tree = h.render();
  assert.equal(fields(h, tree).length, 1);
  fields(h, tree)[0].props.onBlur();
  tree = h.render();
  assert.equal(fields(h, tree).length, 0);
  assert.ok(texts(h, tree).includes('Все продукты посчитаны.'));
  button(h, tree, 'Сохранить черновик').props.onPress(); await wait();
  assert.deepEqual(h.body.items, [{ ingredientId: 'rice', quantity: 2 }, { ingredientId: 'oil', quantity: 0 }]);
});

test('staff without approval submits instead of posting', async () => {
  const h = harness({ canApprove: false }); let tree = h.render(doc());
  fields(h, tree)[1].props.onChangeText('1'); tree = h.render();
  button(h, tree, 'Отправить на утверждение').props.onPress(); await wait();
  assert.equal(h.body.finalize, 'submit'); assert.equal(h.transitions.length, 0);
  assert.deepEqual(h.notices, ['Документ отправлен на утверждение']);
});

test('posted inventory opens at the original date and corrects only the saved positions', async () => {
  const h = harness();
  const document = { ...doc(), status: 'posted', postedAt: '2026-11-02T10:00:00Z', countedAt: '2026-11-01T10:25:00Z' };
  document.items[1].quantity = 1;
  let tree = h.render(document);
  assert.ok(texts(h, tree).some((text) => text.includes('Расхождение рассчитано на')));
  button(h, tree, 'Открыть период и редактировать').props.onPress();
  tree = h.render();
  h.flatten(tree).find((node) => node.type === 'WarehouseConfirmDialog' && node.props.title === 'Открыть период инвентаризации').props.onConfirm();
  await wait();
  tree = h.render();
  assert.equal(h.transitions.length, 1);
  assert.deepEqual(h.notices, ['Инвентаризация открыта для редактирования']);
  assert.ok(!h.flatten(tree).some((node) => node.type === 'WarehouseTimingField'
    || node.type === 'WarehouseDocumentProductPicker' || node.type === 'FastPressable' && node.props.accessibilityState?.expanded !== undefined && link(h, tree, 'Изменить параметры') === node));
  fields(h, tree)[0].props.onChangeText('0');
  tree = h.render();
  button(h, tree, 'Провести инвентаризацию').props.onPress();
  await wait();
  assert.equal(h.body.revision, 8);
  assert.equal(h.body.finalize, 'post');
  assert.equal(h.body.countedAt, undefined);
  assert.equal(h.body.recount, undefined);
  assert.deepEqual(h.body.items, [{ ingredientId: 'rice', quantity: 0 }, { ingredientId: 'oil', quantity: 1 }]);
  assert.equal(h.notices.at(-1), 'Инвентаризация проведена повторно');
});

test('posting is cancelled only with a reason', async () => {
  const h = harness();
  let tree = h.render({ ...doc(), status: 'posted', postedAt: '2026-11-02T10:00:00Z' });
  button(h, tree, 'Отменить проведение').props.onPress();
  tree = h.render();
  const dialog = () => h.flatten(tree).find((node) => node.type === 'WarehouseConfirmDialog' && node.props.title === 'Отменить проведение');
  dialog().props.onConfirm();
  tree = h.render();
  assert.equal(h.transitions.length, 0);
  assert.equal(h.flatten(dialog()).find((node) => node.type === 'Field').props.error, 'Укажите причину отмены проведения');
  h.flatten(dialog()).find((node) => node.type === 'Field').props.onChangeText(' Ошибка подсчёта ');
  tree = h.render();
  dialog().props.onConfirm(); await wait();
  assert.deepEqual(JSON.parse(JSON.stringify(h.transitions[0])), { id: 'inventory', action: 'reverse', revision: 7, note: 'Ошибка подсчёта' });
  assert.deepEqual(h.notices, ['Проведение отменено']);
});

test('concurrent revision preserves typed values and blocks a stale save', () => {
  const h = harness(); let tree = h.render(doc());
  fields(h, tree)[0].props.onChangeText('9'); tree = h.render({ ...doc(), revision: 8 });
  assert.equal(fields(h, tree)[0].props.value, '9');
  assert.equal(button(h, tree, 'Сохранить черновик').props.disabled, true);
  assert.ok(texts(h, tree).includes('Документ изменился. Загрузите актуальную версию перед сохранением.'));
  assert.ok(button(h, tree, 'Загрузить изменения'));
});

test('historical count date must be applied before posting and retains actual counts', async () => {
  const h = harness(); let tree = h.render(doc());
  fields(h, tree)[1].props.onChangeText('0');
  link(h, tree, 'Изменить параметры').props.onPress();
  tree = h.render();
  h.flatten(tree).find((node) => node.type === 'WarehouseTimingField').props.onChange({ mode: 'past', date: '2026-11-01', time: '10:25' });
  tree = h.render();
  assert.equal(button(h, tree, 'Провести инвентаризацию').props.disabled, true);
  assert.equal(button(h, tree, 'Сохранить черновик').props.disabled, true);
  assert.ok(texts(h, tree).includes('Примените параметры'));
  assert.ok(texts(h, tree).includes('Обновите учётные остатки для расчёта расхождений.'));
  assert.equal(button(h, tree, 'Применить параметры').props.disabled, false);
  button(h, tree, 'Применить параметры').props.onPress(); await wait();
  assert.equal(h.body.countedAt, '2026-11-01T04:25:00.000Z');
  assert.equal(h.body.finalize, undefined);
  assert.deepEqual(h.body.items, [{ ingredientId: 'rice', quantity: 2 }, { ingredientId: 'oil', quantity: 0 }]);
  assert.deepEqual(h.notices, ['Время проверки применено. Фактические количества сохранены.']);
  tree = h.render();
  assert.equal(button(h, tree, 'Провести инвентаризацию').props.disabled, false);
});

test('an own save advances the base revision for the next save', async () => {
  const h = harness(); let tree = h.render(doc());
  fields(h, tree)[0].props.onChangeText('4'); tree = h.render();
  button(h, tree, 'Сохранить черновик').props.onPress(); await wait();
  tree = h.render();
  fields(h, tree)[0].props.onChangeText('5'); tree = h.render();
  assert.equal(button(h, tree, 'Сохранить черновик').props.disabled, false);
  button(h, tree, 'Сохранить черновик').props.onPress(); await wait();
  assert.equal(h.body.revision, 8);
});
