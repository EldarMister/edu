const test = require('node:test');
const assert = require('node:assert/strict');
const { loadModule, plain } = require('./helpers/plain-module.cjs');

const { parsePoint } = loadModule('screens/admin/apps/ordoPoint.ts');
const dishUnitPrice = (dish, price) => {
  const unit = Number(price);
  const value = Number(dish.discountValue ?? 0);
  return { unit, final: dish.discountType === 'percent' ? unit - (unit * value) / 100 : unit - (dish.discountType === 'fixed' ? value : 0) };
};
const guest = loadModule('screens/admin/apps/ordoGuest.ts', {
  '@/services/api/qr': { dishUnitPrice },
  '../menuImage': { resolveApiImage: (url) => url },
});
const socials = [{ key: 'instagram', label: 'Instagram' }, { key: 'telegram', label: 'Telegram' }];
const contacts = ['phone', 'email', 'instagram', 'facebook', 'tiktok', 'telegram', 'twitter', 'youtube'];
const forms = loadModule('screens/admin/apps/ordoForm.ts', {
  '@/services/api/qrMenu': { QR_SOCIALS: socials },
  '@/services/api/ordo': { ORDO_CONTACTS: contacts },
  './ordoPoint': { parsePoint },
});

const empty = Object.fromEntries([...contacts, 'displayName', 'logo', 'cover', 'address', 'lat', 'lng'].map((key) => [key, null]));
const cabinet = {
  cafe: { ...empty, email: 'a@b.kg', telegram: '@cafe' },
  defaults: { name: 'EDU CAFE', phone: '+996 500', address: 'Киевская 120', instagram: '@edu', logo: 'data:logo', lat: 42.8, lng: 74.6 },
  promotions: [], group: { name: 'Гости', program: 'bonus', percent: 7.5 },
  totals: { clients: 0, fromApp: 0, balance: 0, earned: 0, spent: 0 },
};

test('the point on the map is read from coordinates and from the links of 2GIS and Google Maps', () => {
  assert.deepEqual(plain(parsePoint('42.874600, 74.569800')), { lat: 42.8746, lng: 74.5698 });
  assert.deepEqual(plain(parsePoint('https://2gis.kg/bishkek/geo/74.569800%2C42.874600')), { lat: 42.8746, lng: 74.5698 });
  assert.deepEqual(plain(parsePoint('https://www.google.com/maps/place/X/@42.1,74.1,17z/data=!3d42.874600!4d74.569800')), { lat: 42.8746, lng: 74.5698 });
  assert.equal(parsePoint('Киевская 120'), null);
  assert.equal(parsePoint('142.874600, 74.569800'), null);
});

test('the settings send only what was changed; the point goes as two numbers, an unreadable one is not saved', () => {
  assert.deepEqual(plain(forms.settingsInput({ phone: '' })), { phone: '' });
  assert.deepEqual(plain(forms.settingsInput({ point: '42.8746, 74.5698', email: 'x' })), { email: 'x', lat: 42.8746, lng: 74.5698 });
  assert.deepEqual(plain(forms.settingsInput({ point: ' ' })), { lat: null, lng: null });
  assert.equal(forms.settingsInput({ point: 'рядом с парком' }), null);
  assert.equal(forms.settingsForm({ ...cabinet, cafe: { ...cabinet.cafe, lat: 42.8, lng: 74.6 } }).point, '42.8, 74.6');
  assert.equal(forms.settingsForm(cabinet).point, '');
});

test('the design sends the pictures under the names of the server and null when a picture is removed', () => {
  assert.deepEqual(plain(forms.designInput({ logo: null })), { logoData: null });
  assert.deepEqual(plain(forms.designInput({ displayName: 'Кафе', cover: 'data:x' })), { displayName: 'Кафе', coverData: 'data:x' });
});

test('the preview takes what the cafe left empty from the general settings', () => {
  const page = forms.ordoGuestPage(cabinet, forms.designForm(cabinet), undefined);
  assert.equal(page.name, 'EDU CAFE');
  assert.equal(page.logo, 'data:logo');
  assert.equal(page.address, 'Киевская 120');
  assert.equal(page.reward, 'Кешбэк 7,5%');
  assert.deepEqual(plain(page.contacts), [
    { label: 'Адрес', value: 'Киевская 120' }, { label: 'Телефон', value: '+996 500' }, { label: 'Эл. почта', value: 'a@b.kg' },
    { label: 'Instagram', value: '@edu' }, { label: 'Telegram', value: '@cafe' },
  ]);
  const own = forms.ordoGuestPage(cabinet, { displayName: ' Своё ', logo: 'data:own', cover: 'data:cover' }, undefined);
  assert.deepEqual([own.name, own.logo, own.cover], ['Своё', 'data:own', 'data:cover']);
});

const dish = (id, extra = {}) => ({
  id, name: id, description: null, imageUrl: null, price: '100', variants: [], isSet: false, isAvailable: true, qrVisible: true,
  categoryId: 'food', discountType: 'none', discountValue: null, isWeighted: false, stock: null, ...extra,
});
const menu = (dishes) => ({
  categories: [{ id: 'food', name: 'Еда', qrVisible: true }, { id: 'secret', name: 'Скрытая', qrVisible: false }], dishes,
});

test('the guest sees the dishes on sale, the discounted ones first; an older server without stock hides nothing', () => {
  const content = menu([
    dish('Плов'), dish('Лагман', { discountType: 'percent', discountValue: 20 }), dish('Сет', { isSet: true }), dish('Стоп', { isAvailable: false }),
    dish('Кончился', { stock: 0 }), dish('Без остатка', { stock: undefined }), dish('Тайный', { categoryId: 'secret' }), dish('Убран', { qrVisible: false }),
    dish('Чай', { variants: [{ name: '0,5', price: '50', stock: 0 }, { name: '1', price: '90', stock: 3 }] }),
  ]);
  const sections = plain(guest.guestSections(content, ''));
  assert.deepEqual(sections.map(({ name, dishes }) => [name, dishes.map((one) => one.name)]),
    [['Со скидкой', ['Лагман']], ['Еда', ['Плов', 'Лагман', 'Без остатка', 'Чай']]]);
  assert.deepEqual([sections[0].dishes[0].price, sections[0].dishes[0].oldPrice, guest.percentOff(sections[0].dishes[0])], [80, 100, 20]);
  assert.deepEqual(sections[1].dishes[3].variants.map(({ name }) => name), ['1']);
  assert.deepEqual(plain(guest.guestSections(content, ' ПЛОВ ')).map(({ dishes }) => dishes.length), [1]);
});

test('a promotion says how much, on what and when', () => {
  const promotion = { id: '1', name: 'Обед', birthday: false, percent: 15, amount: null, until: null, weekdays: [1, 2, 3, 5],
    hours: { from: '12:00', to: '15:00' }, minAmount: 500, minQuantity: 0, only: [], except: ['Напитки'] };
  assert.equal(guest.promotionSize(promotion), '−15%');
  assert.equal(guest.promotionSize({ ...promotion, percent: null, amount: 300 }), '−300 сом');
  assert.deepEqual(plain(guest.promotionTerms(promotion)), ['На всё меню · кроме: Напитки · чек от 500 сом', 'пн–ср, пт · 12:00–15:00']);
});

test('without a logo the tile shows the first letter of the name, with colours of its own', () => {
  assert.equal(guest.tileOf('«Ала-Тоо»', 'light').letter, 'А');
  assert.equal(guest.tileOf('7 дней', 'light').letter, '7');
  assert.equal(guest.tileOf('***', 'light').letter, '');
  assert.notEqual(guest.tileOf('Кафе', 'light').background, guest.tileOf('Кафе', 'dark').background);
});

test('the preview follows the scroll: section in view, pinned tabs, the name under the buttons', () => {
  const marks = { who: 221, name: 270, tabs: 500, headings: [574, 1000, 1700] };
  const at = (top) => plain(guest.pagePosition(marks, { top, height: 883, content: 2000 }));
  assert.deepEqual(at(0), { section: 0, pinned: false, named: false, below: false });
  assert.deepEqual(at(215), { section: 0, pinned: false, named: true, below: true });
  assert.deepEqual(at(400), { section: 0, pinned: true, named: true, below: true });
  assert.equal(at(830).section, 1);
  // The last section may be too short to reach the tabs.
  assert.equal(at(1115).section, 2);
});

test('only a picture that may be transparent is drawn over a colour', () => {
  const { mayBeTransparent } = loadModule('screens/admin/imageAlpha.ts');
  const png = (colourType) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, colourType, 0, 0, 0, 0, 0, 0]);
  const webp = (kind, flags) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP' + kind, 'latin1'), Buffer.from([10, 0, 0, 0, flags, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])]);
  assert.equal(mayBeTransparent(png(6).toString('base64')), true);
  assert.equal(mayBeTransparent(png(3).toString('base64')), true);
  assert.equal(mayBeTransparent(png(2).toString('base64')), false);
  assert.equal(mayBeTransparent(webp('VP8X', 0x10).toString('base64')), true);
  assert.equal(mayBeTransparent(webp('VP8X', 0).toString('base64')), false);
  assert.equal(mayBeTransparent(webp('VP8 ', 0).toString('base64')), false);
  assert.equal(mayBeTransparent(Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64')), false);
});
