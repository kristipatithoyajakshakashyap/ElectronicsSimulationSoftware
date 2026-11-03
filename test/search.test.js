import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS } from '../src/parts/registry.ts';
import { searchEntries } from '../src/ui/search.js';

const all = Object.values(PARTS);
const names = (q) => searchEntries(all, q).map(({ d, v }) => (v ? v.name : d.name));

test('"bread board" and "breadboard" list only breadboards (and the MB102 that plugs into them)', () => {
  for (const q of ['bread board', 'breadboard', 'Breadboard', 'breadbord']) {
    const r = names(q);
    assert.ok(r.length >= 8, q);
    assert.ok(r.every((n) => /breadboard/i.test(n)), `${q}: ${r.join(', ')}`);
  }
  assert.equal(names('bread board')[0], 'Breadboard (830)');
});

test('MB102 is found by part number and by its full shop name', () => {
  assert.deepEqual(names('mb102'), ['Breadboard power supply MB102']);
  assert.equal(names('MB102 Breadboard Power Supply Module 3.3V/5V')[0], 'Breadboard power supply MB102');
  assert.equal(names('power supply')[0], 'Breadboard power supply MB102');
});

test('words may sit in different fields, plurals and shop names work', () => {
  assert.equal(names('ultrasonic sensor')[0], 'Ultrasonic sensor HC-SR04');
  assert.equal(names('hc sr04')[0], 'Ultrasonic sensor HC-SR04');
  assert.equal(names('pot')[0], 'Potentiometer');
  assert.ok(names('temp sensor').some((n) => /LM35/.test(n)));
  assert.equal(names('leds')[0], 'LED');
  assert.ok(!names('leds').some((n) => /OLED/.test(n)));
});

test('no unrelated hits once a name match exists', () => {
  assert.ok(!names('breadboard').some((n) => /RedBoard/.test(n)));
  assert.equal(names('resistor')[0], 'Resistor');
  assert.ok(!names('resistor').some((n) => /shift register/.test(n)));
  assert.ok(!names('motor driver').some((n) => /^DC motor/.test(n)));
});

test('values rank whole-number matches first', () => {
  const r = names('220 resistor');
  assert.match(r[0], /^220 Ω resistor/);
  assert.ok(!r.some((n) => /^2\.2 kΩ/.test(n)));
  assert.match(names('red breadboard')[0], /red$/);
});
