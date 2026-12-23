import assert from 'node:assert/strict';
import { test } from 'node:test';
import { birthdayMask, birthdayOf, birthdayText } from '../src/lib/birthday.ts';

const today = new Date(2026, 11, 23);

test('a birthday is typed as digits and checked as a day', () => {
  assert.deepEqual(['3', '310', '31052001', '31.05.2001x9'].map(birthdayMask), ['3', '31.0', '31.05.2001', '31.05.2001']);
  assert.equal(birthdayOf('29.02.1996', today), '1996-02-29');
  for (const wrong of ['', '31.05.20', '29.02.1995', '31.04.2000', '01.13.2000', '24.12.2026', '01.01.1899']) assert.equal(birthdayOf(wrong, today), null, wrong);
  assert.equal(birthdayText('2001-05-31'), '31.05.2001');
});
