import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alsoLike, DISCOUNTED, discountOf, menuRows, menuSections, socialLink } from '../src/lib/menu.ts';

const dish = (id, patch = {}) => ({ id, name: id, description: null, photo: null, price: 100, oldPrice: null, per: null, variants: [], ...patch });
const menu = [
  { id: 'hot', name: 'Горячее', dishes: [dish('Плов', { description: 'Рис и баранина' }), dish('Манты', { price: 75, oldPrice: 100 }), dish('Лагман')] },
  { id: 'drinks', name: 'Напитки', dishes: [dish('Чай')] },
];
const names = (sections) => sections.map(({ id, dishes }) => [id, dishes.map(({ name }) => name).join(' ')]);

test('the cheaper dishes come first in a section of their own; the search looks in names and descriptions', () => {
  assert.deepEqual(names(menuSections(menu, '', 'Со скидкой')), [[DISCOUNTED, 'Манты'], ['hot', 'Плов Манты Лагман'], ['drinks', 'Чай']]);
  assert.deepEqual(names(menuSections(menu, ' БАРАН ', 'Со скидкой')), [['hot', 'Плов']]);
  assert.deepEqual(menuSections(menu, 'суши', 'Со скидкой'), []);
  assert.equal(discountOf(menu[0].dishes[1]), 25);
  assert.equal(discountOf(menu[0].dishes[0]), 0);
});

test('a row holds two dishes and knows its height before it is drawn', () => {
  const rows = menuRows(menu, { title: 50, photo: 100, words: 40, description: 20, gap: 10 });
  assert.deepEqual(rows.map(({ height, section, title, dishes }) => [section, height, title ?? dishes.length]), [
    [0, 50, 'Горячее'], [0, 170, 2], [0, 150, 1], [1, 50, 'Напитки'], [1, 150, 1],
  ]);
  assert.equal(new Set(rows.map(({ key }) => key)).size, rows.length);
});

test('with a dish go its neighbours, then the rest, never itself', () => {
  assert.deepEqual(alsoLike({ categories: menu }, menu[0].dishes[1], 3).map(({ id }) => id), ['Плов', 'Лагман', 'Чай']);
  assert.deepEqual(alsoLike({ categories: menu }, menu[1].dishes[0], 1).map(({ id }) => id), ['Плов']);
});

test('an account becomes a link whether it is an address or a name', () => {
  const link = (kind, account) => { const { url, shown } = socialLink({ kind, account }); return [url, shown]; };
  assert.deepEqual(link('instagram', '@mood.kg'), ['https://instagram.com/mood.kg', '@mood.kg']);
  assert.deepEqual(link('instagram', 'instagram.com/mood/'), ['https://instagram.com/mood/', 'instagram.com/mood']);
  assert.deepEqual(link('telegram', 'https://www.t.me/mood'), ['https://www.t.me/mood', 't.me/mood']);
  assert.equal(link('tiktok', 'javascript:alert(1)')[0], 'https://www.tiktok.com/@javascript%3Aalert(1)');
});
