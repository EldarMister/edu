const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const folder = path.join(__dirname, '../src/screens/public/qr');
const plain = (value) => JSON.parse(JSON.stringify(value));
function load(file, modules = {}) {
  const output = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, Intl, require: (name) => { if (!(name in modules)) throw new Error(`Unexpected import ${name}`); return modules[name]; } });
  return module.exports;
}
const api = load('services/api/qr.ts', {
  axios: { create: () => ({}) }, '@tanstack/react-query': {}, '@/config/env': { API_URL: 'https://test.invalid' }, './guest': {},
});
const i18n = load('screens/public/qr/i18n.ts');
const sections = load('screens/public/qr/sections.ts', { '@/services/api/qr': api });
const social = load('screens/public/qr/social.ts');
const status = load('screens/public/qr/order-status.ts');

const dish = (id, categoryId, extra = {}) => ({ id, categoryId, name: `Dish ${id}`, description: null, price: '100', imageUrl: null, isAvailable: true, isSet: false, variants: [], ...extra });
const menu = (extra = {}) => ({ cafe: { name: 'Cafe', address: '', phone: '' }, table: null, geo: { required: false, radius: 0 }, categories: [], dishes: [], ...extra });

test('dish prices take the dish discount as the server does', () => {
  assert.deepEqual(plain(api.dishUnitPrice({ discountType: 'percent', discountValue: '15' }, '99.90')), { unit: 99.9, final: 84.92, percent: 15 });
  assert.deepEqual(plain(api.dishUnitPrice({ discountType: 'fixed', discountValue: 150 }, 100)), { unit: 100, final: 0, percent: 100 });
  assert.deepEqual(plain(api.dishUnitPrice({}, '100')), { unit: 100, final: 100, percent: 0 });
  const variants = [{ id: 'l', price: '180' }, { id: 's', price: '80' }];
  assert.equal(api.dishFromPrice(dish('a', 'c', { variants, discountType: 'percent', discountValue: 50 })).final, 40);
});

test('a guest orders neither sets nor dishes on the stop list', () => {
  const list = [dish('a', 'c'), dish('b', 'c', { isSet: true }), dish('d', 'c', { isAvailable: false })];
  assert.deepEqual(plain(api.orderableDishes(list).map((item) => item.id)), ['a']);
});

test('an older server without design and contacts still gives a menu', () => {
  assert.deepEqual(plain(api.menuDesign(menu())), { name: 'Cafe', logoUrl: null, accentColor: '', language: 'ru', slides: [] });
  assert.equal(api.hasCafeInfo(menu()), false);
  assert.equal(api.hasCafeInfo(menu({ info: { socials: { instagram: 'cafe' } } })), true);
  const cafe = { name: 'Cafe', address: 'Street 1', phone: '+996' };
  assert.equal(api.menuInfo(menu({ cafe, info: { phone: '', address: 'Other' } })).phone, '+996');
  assert.equal(api.menuInfo(menu({ cafe, info: { phone: '', address: 'Other' } })).address, 'Other');
});

test('menu tabs: offers first, categories in their order, dishes without a category last', () => {
  const dishes = [dish('tea', 'drinks', { description: 'с мятой' }), dish('soup', 'soups', { discountType: 'percent', discountValue: 20 }), dish('lost', 'gone')];
  const categories = [{ id: 'soups', name: 'Супы' }, { id: 'empty', name: 'Пусто' }, { id: 'drinks', name: 'Чай' }];
  const t = (text) => text;
  assert.deepEqual(plain(sections.menuSections(categories, dishes, '', t).map((item) => [item.name, item.dishes.map((d) => d.id)])),
    [['Акции', ['soup']], ['Супы', ['soup']], ['Чай', ['tea']], ['Меню', ['lost']]]);
  assert.deepEqual(plain(sections.menuSections(categories, dishes, ' МЯТ', t).map((item) => item.id)), ['drinks']);
  assert.equal(sections.offerPercent(dishes), 20);
  assert.equal(sections.offerPercent([]), 0);
});

test('reviews are sorted without touching the server order', () => {
  const items = [{ id: 'a', rating: 3, createdAt: '2026-12-01' }, { id: 'b', rating: 5, createdAt: '2026-12-03' }, { id: 'c', rating: 1, createdAt: '2026-12-02' }];
  const ids = (sort) => plain(api.sortReviews(items, sort).map((item) => item.id)).join('');
  assert.deepEqual([ids('default'), ids('newest'), ids('highest'), ids('lowest')], ['abc', 'bca', 'bac', 'cab']);
});

test('a social network is given by its full address or by the name alone', () => {
  const base = 'https://instagram.com/';
  assert.equal(social.socialUrl(base, ' @cafe '), 'https://instagram.com/cafe');
  assert.equal(social.socialUrl(base, 'instagram.com/cafe'), 'https://instagram.com/cafe');
  assert.equal(social.socialUrl(base, 'https://instagram.com/cafe'), 'https://instagram.com/cafe');
  assert.equal(social.socialUrl(base, 'javascript:alert(1)'), 'https://instagram.com/javascript%3Aalert(1)');
  assert.equal(social.phoneUrl('+996 (555) 12-34'), 'tel:+9965551234');
});

test('the order steps follow the status of the till', () => {
  assert.deepEqual(['new', 'cooking', 'ready', 'served', 'picked_up', 'waiting_payment', 'paid'].map(status.orderStep), [0, 1, 2, 3, 3, 4, 5]);
  assert.equal(status.itemBadge('accepted').label, 'Готовится');
  assert.equal(status.itemBadge(undefined), null);
});

test('the guest menu speaks the language of the cafe', () => {
  const ru = i18n.createTranslator('ru');
  const ky = i18n.createTranslator('ky');
  const en = i18n.createTranslator('en');
  assert.deepEqual([1, 3, 11, 25].map(ru.items), ['1 позиция', '3 позиции', '11 позиций', '25 позиций']);
  assert.deepEqual([en.guests(1), en.guests(2), ky.guests(2)], ['1 guest', '2 guests', '2 конок']);
  assert.equal(ru.from('80 сом'), 'от 80 сом');
  assert.equal(ky.from('80 сом'), '80 сом баштап');
  assert.equal(ru.money('1444.15').replace(/\s/g, ' '), '1 444,15 сом');
  assert.equal(en.money(1444.15), '1,444.15 som');
  assert.equal(i18n.asQrLanguage('de'), 'ru');
});

test('every phrase of the guest screens is translated', () => {
  const english = i18n.createTranslator('en');
  const missing = [];
  for (const file of [...fs.readdirSync(folder).map((name) => path.join(folder, name)), ...['QrMenuScreen.tsx', 'OnlineMenuScreen.tsx'].map((name) => path.join(folder, '..', name))]) {
    if (file.endsWith('i18n.ts')) continue;
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
    const visit = (node) => {
      const text = ts.isStringLiteralLike(node) || ts.isJsxText(node) ? node.text.trim() : '';
      // An entry always holds both languages; some words are the same in Kyrgyz, so the English one is looked at.
      if (/[а-яё]/i.test(text) && english.t(text) === text) missing.push(text);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  assert.deepEqual(missing, []);
});
