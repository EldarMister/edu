import assert from 'node:assert/strict';
import { test } from 'node:test';
import { birthdayText } from '../src/lib/birthday.ts';

test('a birthday is written the way people write it', () => assert.equal(birthdayText('2001-05-31'), '31.05.2001'));
