import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSketch } from '../src/code/generate.js';
import { runChecks } from '../src/circuit/checks.ts';

// Nets: 0 = D13, 1 = GND, 2 = LED cathode / resistor, 3 = D2, 4 = A0, 5 = 5V, 6 = D9
const nets = [
  { id: 0, named: ['D13'], devices: 2 }, { id: 1, named: ['GND'], devices: 3 }, { id: 2, named: [], devices: 2 },
  { id: 3, named: ['D2'], devices: 2 }, { id: 4, named: ['A0'], devices: 2 }, { id: 5, named: ['5V'], devices: 2 },
  { id: 6, named: ['D9'], devices: 2 },
];
const led = (id, a, k, color = 'red') => ({ id, type: 'led', name: `${color} LED`, props: { color }, pins: { A: a, K: k } });
const res = (id, a, b, ohms = 220) => ({ id, type: 'resistor', name: `${ohms} Ω resistor`, props: { ohms, tolerance: 5 }, pins: { 1: a, 2: b } });

test('blink: LED on D13 through a resistor to GND', () => {
  const code = generateSketch({ hasBoard: true, nets, parts: [led('p3', 0, 2), res('p4', 2, 1)] });
  assert.match(code, /const int RED_LED_PIN = 13;/);
  assert.match(code, /pinMode\(RED_LED_PIN, OUTPUT\);/);
  assert.match(code, /digitalWrite\(RED_LED_PIN, HIGH\);\n  delay\(500\);/);
  assert.match(code, /through a 220Ω resistor/);
});

test('button on D2 to GND controls the LED with INPUT_PULLUP', () => {
  const button = { id: 'b', type: 'pushbutton', name: 'Push button', props: {}, pins: { '1a': 3, '1b': 3, '2a': 1, '2b': 1 } };
  const code = generateSketch({ hasBoard: true, nets, parts: [led('p3', 0, 2), res('p4', 2, 1), button] });
  assert.match(code, /const int BUTTON_PIN = 2;/);
  assert.match(code, /pinMode\(BUTTON_PIN, INPUT_PULLUP\);/);
  assert.match(code, /bool buttonPressed = digitalRead\(BUTTON_PIN\) == LOW;/);
  assert.match(code, /digitalWrite\(RED_LED_PIN, buttonPressed \? HIGH : LOW\);/);
});

test('pot on A0 dims a PWM LED and prints readings', () => {
  const pot = { id: 'k', type: 'potentiometer', name: 'Potentiometer', props: {}, pins: { 1: 5, W: 4, 3: 1 } };
  const code = generateSketch({ hasBoard: true, nets, parts: [led('p3', 6, 2, 'green'), res('p4', 2, 1), pot] });
  assert.match(code, /const int POT_PIN = A0;/);
  assert.match(code, /analogWrite\(GREEN_LED_PIN, map\(potValue, 0, 1023, 0, 255\)\);/);
  assert.match(code, /Serial\.begin\(9600\);/);
});

test('no parts wired: blinks the on-board LED', () => {
  const code = generateSketch({ hasBoard: true, nets, parts: [] });
  assert.match(code, /pinMode\(LED_BUILTIN, OUTPUT\);/);
});

test('checks: short, missing resistor, reversed LED, shorted part', () => {
  const shortNets = [{ id: 0, named: ['5V', 'GND'], devices: 1 }];
  assert.equal(runChecks({ nets: shortNets, parts: [] })[0].level, 'error');
  const direct = runChecks({ nets, parts: [led('p3', 0, 1)] });
  assert.ok(direct.some((c) => /no current-limiting resistor/.test(c.title)));
  const reversed = runChecks({ nets, parts: [led('p3', 1, 0)] });
  assert.ok(reversed.some((c) => /backwards/.test(c.title)));
  const shorted = runChecks({ nets, parts: [res('p4', 2, 2)] });
  assert.ok(shorted.some((c) => /shorted out/.test(c.title)));
});

test('traffic light module on D13/D9/D2 gets three named outputs', () => {
  const tl = { id: 't', type: 'traffic-light', name: 'Traffic light', props: {}, pins: { R: 0, Y: 6, G: 3, GND: 1 } };
  const code = generateSketch({ hasBoard: true, nets, parts: [tl] });
  assert.match(code, /const int RED_LIGHT_PIN = 13;/);
  assert.match(code, /const int YELLOW_LIGHT_PIN = 9;/);
  assert.match(code, /const int GREEN_LIGHT_PIN = 2;/);
});

test('DS18B20 on D2 uses OneWire + DallasTemperature', () => {
  const ds = { id: 'd', type: 'ds18b20', name: 'DS18B20', props: { celsius: 20 }, pins: { GND: 1, DQ: 3, VDD: 5 } };
  const code = generateSketch({ hasBoard: true, nets, parts: [ds] });
  assert.match(code, /#include <DallasTemperature.h>/);
  assert.match(code, /DallasTemperature tempSensors\(&oneWire\);/);
  assert.match(code, /getTempCByIndex\(0\)/);
});
