import assert from 'node:assert/strict';
import { test } from 'node:test';
import { at, cashbackLines, group, totals } from '../src/lib/history.ts';
import { hasLater, KINDS, periodName, periodOf, stepPeriod } from '../src/lib/period.ts';
import { strings } from '../src/lib/strings.ts';

const { ru, ky } = strings;
/** Tuesday. */
const now = new Date(2026, 11, 22, 23, 59);
const span = ({ from, to }) => `${from} ${to}`;
const custom = (from, to) => ({ kind: 'custom', from, to });

test('periods around today', () => {
  const spans = Object.fromEntries(KINDS.map((kind) => [kind, span(periodOf(kind, now))]));
  assert.deepEqual(spans, {
    day: '2026-12-22 2026-12-22',
    week: '2026-12-21 2026-12-27',
    twoWeeks: '2026-12-14 2026-12-27',
    month: '2026-12-01 2026-12-31',
    year: '2026-01-01 2026-12-31',
    last7: '2026-12-16 2026-12-22',
    last30: '2026-11-23 2026-12-22',
    all: 'null null',
  });
  assert.equal(span(periodOf('week', new Date(2026, 11, 27))), '2026-12-21 2026-12-27', 'Sunday ends the week');
});

test('stepping goes by whole periods and comes back', () => {
  const back = (kind, day = now) => span(stepPeriod(periodOf(kind, day), -1));
  assert.equal(back('month'), '2026-11-01 2026-11-30');
  assert.equal(back('month', new Date(2026, 0, 31)), '2025-12-01 2025-12-31');
  assert.equal(back('month', new Date(2028, 2, 31)), '2028-02-01 2028-02-29');
  assert.equal(back('year'), '2025-01-01 2025-12-31');
  assert.equal(back('week'), '2026-12-14 2026-12-20');
  assert.equal(back('last30'), '2026-10-24 2026-11-22');
  assert.equal(span(stepPeriod(custom('2026-12-05', '2026-12-09'), -1)), '2026-11-30 2026-12-04');
  for (const kind of KINDS) {
    const period = periodOf(kind, now);
    assert.deepEqual(stepPeriod(stepPeriod(period, -1), 1), period, kind);
    assert.equal(hasLater(period, now), false, kind);
    assert.equal(hasLater(stepPeriod(period, -1), now), kind !== 'all', kind);
  }
});

test('names of periods', () => {
  const name = (period, t = ru) => periodName(period, t, now);
  const before = (kind) => name(stepPeriod(periodOf(kind, now), -1));
  assert.deepEqual(KINDS.map((kind) => name(periodOf(kind, now))), [
    'Сегодня', 'Эта неделя', 'Эти 2 недели', 'Этот месяц', 'Этот год', 'Последние 7 дней', 'Последние 30 дней', 'Всё время',
  ]);
  assert.deepEqual(['day', 'week', 'twoWeeks', 'month', 'year', 'last7', 'last30'].map(before), [
    'Вчера', '14–20 декабря', '30 ноя – 13 дек', 'Ноябрь', '2025', '9–15 декабря', '24 окт – 22 ноя',
  ]);
  assert.equal(name(periodOf('month', new Date(2025, 11, 1))), 'Декабрь 2025');
  assert.equal(name(custom('2026-05-03', '2026-05-03')), '3 мая');
  assert.equal(name(custom('2025-05-03', '2025-05-09')), '3–9 мая 2025');
  assert.equal(name(custom('2025-12-28', '2026-01-03')), '28.12.25 – 03.01.26');
  assert.equal(name(custom('2025-10-28', '2025-11-03')), '28.10.25 – 03.11.25');
  assert.equal(name(custom('2025-05-03', '2025-05-09'), ky), '2025-ж. 3–9-май');
  assert.equal(name(custom('2026-11-30', '2026-12-13'), ky), '30-ноя. – 13-дек.');
});

test('purchases and the cashback in them', () => {
  const purchase = (id, total, earned, spent) => ({ id, total, earned, spent });
  const list = [purchase('a', 3150, 220, 300), purchase('b', 500, 0, 0), purchase('c', 100, 5, 0)];
  assert.deepEqual(totals(list), { total: 3750, earned: 225, spent: 300 });
  assert.deepEqual(cashbackLines(list).map((line) => [line.id, line.amount]), [['a+', 220], ['a-', -300], ['c+', 5]]);
  assert.deepEqual(group([1, 3, 2, 5], (n) => (n % 2 ? 'odd' : 'even')), [
    { title: 'odd', items: [1, 3] }, { title: 'even', items: [2] }, { title: 'odd', items: [5] },
  ]);
});

test('purchases of one restaurant, or of all', () => {
  const list = [{ id: '1', restaurantId: 'a' }, { id: '2', restaurantId: 'b' }, { id: '3', restaurantId: 'a' }];
  assert.deepEqual(at(list, 'a').map((p) => p.id), ['1', '3']);
  assert.deepEqual(at(list, 'c'), []);
  assert.equal(at(list), list);
});
