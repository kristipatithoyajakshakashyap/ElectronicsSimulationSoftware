import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResistance, formatResistance, resistorBands } from '../src/parts/resistor-code.js';

test('parses common notations', () => {
  assert.equal(parseResistance('220'), 220);
  assert.equal(parseResistance('4.7k'), 4700);
  assert.equal(parseResistance('4k7'), 4700);
  assert.equal(parseResistance('1M'), 1e6);
  assert.equal(parseResistance('10R'), 10);
  assert.equal(parseResistance('2.2 kΩ'), 2200);
  assert.equal(parseResistance('100 ohms'), 100);
  assert.ok(Number.isNaN(parseResistance('abc')));
  assert.ok(Number.isNaN(parseResistance('')));
});

test('formats values', () => {
  assert.equal(formatResistance(220), '220 Ω');
  assert.equal(formatResistance(4700), '4.7 kΩ');
  assert.equal(formatResistance(1e6), '1 MΩ');
});

test('4-band codes', () => {
  assert.deepEqual(resistorBands(220, 5).bands, ['red', 'red', 'brown', 'gold']);
  assert.deepEqual(resistorBands(4700, 5).bands, ['yellow', 'violet', 'red', 'gold']);
  assert.deepEqual(resistorBands(1e6, 5).bands, ['brown', 'black', 'green', 'gold']);
  assert.deepEqual(resistorBands(10, 10).bands, ['brown', 'black', 'black', 'silver']);
  assert.deepEqual(resistorBands(4.7, 5).bands, ['yellow', 'violet', 'gold', 'gold']);
  assert.deepEqual(resistorBands(0.1, 5).bands, ['brown', 'black', 'silver', 'gold']);
});

test('5-band codes for 1 % and 2 %', () => {
  assert.deepEqual(resistorBands(10000, 1).bands, ['brown', 'black', 'black', 'red', 'brown']);
  assert.deepEqual(resistorBands(4750, 1).bands, ['yellow', 'violet', 'green', 'brown', 'brown']);
  assert.deepEqual(resistorBands(220, 2).bands, ['red', 'red', 'black', 'black', 'red']);
});

test('rounds to the digits the code can express', () => {
  assert.equal(resistorBands(4750, 5).ohms, 4800);
  assert.equal(resistorBands(999, 5).ohms, 1000);
  assert.equal(resistorBands(0.01, 5), null);
});
