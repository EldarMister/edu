const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, modules = {}, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
  const module = { exports: {} };
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  });
  vm.runInNewContext(outputText, {
    module, exports: module.exports, AbortController, ...globals,
    require(name) {
      if (!(name in modules)) throw new Error('Unexpected import: ' + name);
      return modules[name];
    },
  }, { filename: file });
  return module.exports;
}

const plain = (value) => JSON.parse(JSON.stringify(value));
const idle = () => new Promise(setImmediate);
const file = { uri: 'file:///cache/invoice.png', name: 'invoice.png', mimeType: 'image/png', size: 1000 };
const preview = {
  lines: [{ name: 'Молоко', unit: 'л', quantity: 2, price: 14.5, total: 29 },
    { name: 'Мука', unit: 'кг', quantity: 3, price: 20, total: 60 }],
  supplier: 'Ферма', invoiceDate: '2026-11-23', total: 89, warnings: [],
};

function view(pick, upload, appliedFiles = new Set()) {
  const slots = [];
  const busy = [];
  const imported = [];
  let next;
  const { WarehousePurchaseInvoiceImport } = load('screens/admin/WarehousePurchaseInvoiceImport.tsx', {
    react: {
      createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
      useEffect() {},
      useRef: (value) => slots[next++] ??= { current: value },
      useState(value) {
        const index = next++;
        if (!(index in slots)) slots[index] = value;
        return [slots[index], (update) => { slots[index] = update; }];
      },
    },
    'react-native': { StyleSheet: { create: (styles) => styles } },
    'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digestStringAsync: (_algorithm, contents) => 'hash:' + contents },
    'expo-file-system/legacy': { EncodingType: { Base64: 'base64' }, readAsStringAsync: async (uri) => uri },
    '@/components/FastPressable': { FastPressable: 'Pressable' },
    '@/components/PwaIcon': { PwaIcon: 'Icon' },
    '@/components/themed': { View: 'View' },
    '@/components/typography': { Text: 'Text' },
    '@/components/ui': { Button: 'Button' },
    '@/lib/api': { apiError: (failure) => failure.message },
    '@/services/api/warehousePurchasing': { previewPurchaseInvoice: upload },
    '@/theme': { colors: {}, spacing: {}, radius: {} },
    './WarehouseWriteoffFileImport': { pickDocumentFiles: pick },
  });

  function elements() {
    next = 0;
    const tree = WarehousePurchaseInvoiceImport({ initialOpen: true, disabled: false, appliedFiles,
      onBusy: (value) => busy.push(value), onRead: (...args) => imported.push(args) });
    function flatten(nodes) {
      if (Array.isArray(nodes)) return nodes.flatMap(flatten);
      return nodes?.props ? [nodes, ...flatten(nodes.props.children)] : [];
    }
    return flatten(tree);
  }
  return {
    choose: () => elements().find((node) => node.props.title === 'Выбрать файл').props.onPress(),
    error: () => elements().find((node) => node.props.accessibilityRole === 'alert')?.props.children[0],
    busy, imported,
  };
}

test('Android picker errors appear in the invoice disclosure and the next pick can succeed', async () => {
  let calls = 0;
  const form = view(async (types) => {
    assert.ok(types.includes('text/plain'));
    if (++calls === 1) throw new Error('Системный выборщик недоступен');
    return [file];
  }, async () => preview);
  form.choose();
  await idle();
  assert.equal(form.error(), 'Системный выборщик недоступен');
  assert.deepEqual(form.busy, []);
  form.choose();
  await idle();
  assert.deepEqual(form.busy, [true, false]);
  assert.deepEqual(plain(form.imported), [[preview, 'invoice.png', ['hash:file:///cache/invoice.png']]]);
});

test('Only one native file chooser opens and a picker cancellation leaves the form unchanged', async () => {
  let finish;
  let calls = 0;
  const form = view(() => {
    calls++;
    return new Promise((resolve) => { finish = resolve; });
  }, () => assert.fail('Cancelled picker must not upload'));
  form.choose();
  form.choose();
  assert.equal(calls, 1);
  finish([]);
  await idle();
  assert.deepEqual(form.busy, []);
  assert.deepEqual(form.imported, []);
  form.choose();
  assert.equal(calls, 2);
  finish([]);
  await idle();
});

test('A generic text MIME is accepted for CSV while unsupported and duplicate files stay local', async () => {
  let uploads = 0;
  const documents = [{ ...file, name: 'notes.txt', mimeType: 'text/plain' }, file,
    { ...file, uri: 'file:///cache/invoice.csv', name: 'invoice.csv', mimeType: 'text/plain' }];
  const form = view(async () => [documents.shift()], async () => { uploads++; return preview; }, new Set(['hash:' + file.uri]));
  form.choose();
  await idle();
  assert.match(form.error(), /Поддерживаются/);
  form.choose();
  await idle();
  assert.match(form.error(), /уже выбран/);
  assert.equal(uploads, 0);
  form.choose();
  await idle();
  assert.equal(uploads, 1);
  assert.equal(form.imported[0][1], 'invoice.csv');
});

test('The native OCR transport sends repeated files to the preview endpoint with abort support', async () => {
  class NativeFormData {
    constructor() { this.parts = []; }
    append(key, value) { this.parts.push([key, value]); }
  }
  const controller = new AbortController();
  const second = { uri: 'file:///cache/second.jpeg', name: 'second.jpeg' };
  const { previewPurchaseInvoice } = load('services/api/warehousePurchasing.ts', {
    '@tanstack/react-query': {},
    '@/lib/api': { api: { post: async (url, body, options) => {
      assert.equal(url, '/admin/warehouse/purchases/import/preview');
      assert.equal(options.signal, controller.signal);
      assert.equal(options.timeout, 125_000);
      assert.equal(options.headers['Content-Type'], 'multipart/form-data');
      assert.deepEqual(plain(body.parts), [
        ['files', { uri: file.uri, name: file.name, type: file.mimeType }],
        ['files', { ...second, type: 'application/octet-stream' }],
      ]);
      return { data: preview };
    } } },
  }, { FormData: NativeFormData });
  assert.equal(await previewPurchaseInvoice([file, second], controller.signal), preview);
});
