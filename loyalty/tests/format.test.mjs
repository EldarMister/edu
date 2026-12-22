import assert from 'node:assert/strict';
import { test } from 'node:test';
import { day, monthKey, monthName, number, shiftMonth, signed } from '../src/lib/format.ts';
import { strings } from '../src/lib/strings.ts';

const { ru, ky } = strings;

const plain = (s) => s.replace(/\u00A0/g, ' ');

test('numbers', () => {
  assert.equal(plain(number(0)), '0');
  assert.equal(plain(number(1240)), '1 240');
  assert.equal(plain(number(1234567.5)), '1 234 567,5');
  assert.equal(plain(number(0.1 + 0.2)), '0,3');
  assert.equal(plain(signed(92)), '+92 сом');
  assert.equal(plain(signed(-300)), '−300 сом');
});

test('days', () => {
  const now = new Date(2026, 0, 2, 0, 5);
  assert.equal(day(new Date(2026, 0, 2, 0, 1).toISOString(), ru, now), 'Сегодня');
  assert.equal(day(new Date(2026, 0, 1, 23, 59).toISOString(), ru, now), 'Вчера');
  assert.equal(day(new Date(2025, 11, 31, 12).toISOString(), ru, now), 'ср, 31 декабря 2025');
  assert.equal(day(new Date(2026, 0, 2, 12).toISOString(), ru, new Date(2026, 4, 1)), 'пт, 2 января');
  assert.equal(day(new Date(2026, 0, 1, 23, 59).toISOString(), ky, now), 'Кечээ');
  assert.equal(day(new Date(2025, 11, 31, 12).toISOString(), ky, now), 'шарш., 2025-ж. 31-декабрь');
});

test('months', () => {
  assert.equal(monthKey(new Date(2026, 0, 31, 23, 59)), '2026-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2025-12', 1), '2026-01');
  assert.equal(monthName('2026-01', ru, new Date(2026, 5, 1)), 'Январь');
  assert.equal(monthName('2025-12', ru, new Date(2026, 5, 1)), 'Декабрь 2025');
});
