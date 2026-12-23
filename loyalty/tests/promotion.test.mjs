import assert from 'node:assert/strict';
import { test } from 'node:test';
import { promotionSize, promotionTerms } from '../src/lib/promotion.ts';
import { strings } from '../src/lib/strings.ts';

const plain = { id: '1', name: 'Акция', birthday: false, percent: 10, amount: null, until: null, weekdays: [], hours: null, minAmount: 0, minQuantity: 1, only: [], except: [] };
const now = new Date(2026, 11, 23);
const terms = (patch, lang = 'ru') => promotionTerms({ ...plain, ...patch }, strings[lang], now).map((line) => line.replace(/\u00A0/g, ' '));

test('how much a promotion takes off', () => {
  assert.equal(promotionSize(plain), '−10%');
  assert.equal(promotionSize({ ...plain, percent: null, amount: 1500 }).replace(/\u00A0/g, ' '), '−1 500 сом');
});

test('what a promotion is for and when it works', () => {
  assert.deepEqual(terms({}), ['На всё меню']);
  assert.deepEqual(terms({ only: ['Напитки', 'Плов'], except: ['Кола'], minAmount: 500, minQuantity: 3 }), ['На: Напитки, Плов · кроме: Кола · чек от 500 сом · от 3 шт.']);
  assert.deepEqual(terms({ weekdays: [1, 2, 3, 5], hours: { from: '15:00', to: '17:00' }, until: '2026-12-31' }), ['На всё меню', 'пн–ср, пт · 15:00–17:00 · до 31 дек']);
  assert.deepEqual(terms({ weekdays: [6, 7], until: '2027-02-01' }), ['На всё меню', 'сб, вс · до 1 фев 2027']);
  assert.deepEqual(terms({ birthday: true, until: '2099-12-31' }), ['На всё меню', 'В день рождения']);
  assert.deepEqual(terms({ birthday: true, minAmount: 500 }, 'ky'), ['Бүт менюга · чек 500 сомдон', 'Туулган күнү']);
});
