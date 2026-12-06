import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDecimal, parseMoney } from './parse.js';

test('parseDecimal accepts dot or comma and rejects junk', () => {
  assert.equal(parseDecimal('0,389'), 0.389);
  assert.equal(parseDecimal(' 12.5 '), 12.5);
  assert.equal(parseDecimal(''), null);
  assert.equal(parseDecimal('abc'), null);
  assert.equal(parseDecimal('-1'), null);
});

test('parseMoney returns 1/100 units', () => {
  assert.equal(parseMoney('0,39'), 39);
  assert.equal(parseMoney('45.55'), 4555);
  assert.equal(parseMoney(''), null);
});
