import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatePython } from '../src/code/generate-py.js';
import { parsePy } from '../src/lang/python.js';

const pico = {
  id: 'pi', type: 'rpi-pico', name: 'Raspberry Pi Pico', vcc: 3.3, adcMax: 1023, ledBuiltin: 25, mcu: 'rp2040', langs: ['cpp', 'python'],
  io: { GP15: { code: '15', gpio: 15, pwm: true, adc: false, out: true }, GP14: { code: '14', gpio: 14, pwm: true, adc: false, out: true }, GP26: { code: '26', gpio: 26, pwm: true, adc: true, out: true } },
};
const pi4 = {
  id: 'pi4', type: 'rpi4', name: 'Raspberry Pi 4 Model B', vcc: 3.3, adcMax: 1023, ledBuiltin: null, mcu: 'bcm2711', langs: ['python'],
  io: { GPIO17: { code: '17', gpio: 17, pwm: true, adc: false, out: true }, GPIO2: { code: '2', gpio: 2, pwm: true, adc: false, out: true } },
};
// Nets: 0 = LED anode pin, 1 = GND, 2 = LED cathode / resistor, 3 = button pin, 4 = ADC
const nets = (b) => [
  { id: 0, named: [b === 'pico' ? 'GP15' : 'GPIO17'] }, { id: 1, named: ['GND'] }, { id: 2, named: [] },
  { id: 3, named: [b === 'pico' ? 'GP14' : 'GPIO2'] }, { id: 4, named: ['GP26'] }, { id: 5, named: ['3V3'] },
];
const led = { id: 'l', type: 'led', name: 'red LED', props: { color: 'red' }, pins: { A: 0, K: 2 } };
const res = { id: 'r', type: 'resistor', name: '220 Ω resistor', props: { ohms: 220 }, pins: { 1: 2, 2: 1 } };
const button = { id: 'b', type: 'pushbutton', name: 'Push button', props: {}, pins: { '1a': 3, '1b': 3, '2a': 1, '2b': 1 } };

test('MicroPython: button on GP14 drives the LED on GP15', () => {
  const code = generatePython({ hasBoard: true, board: pico, nets: nets('pico'), parts: [led, res, button] }, 'micropython');
  assert.match(code, /red_led = Pin\(15, Pin\.OUT\)/);
  assert.match(code, /button = Pin\(14, Pin\.IN, Pin\.PULL_UP\)/);
  assert.match(code, /red_led\.value\(1 if button_pressed else 0\)/);
  assert.doesNotThrow(() => parsePy(code));
});

test('MicroPython: pot on GP26 dims a PWM LED', () => {
  const pot = { id: 'k', type: 'potentiometer', name: 'Potentiometer', props: {}, pins: { 1: 5, W: 4, 3: 1 } };
  const code = generatePython({ hasBoard: true, board: pico, nets: nets('pico'), parts: [led, res, pot] }, 'micropython');
  assert.match(code, /pot = ADC\(Pin\(26\)\)/);
  assert.match(code, /red_led\.duty_u16\(int\(pot_level \* 65535\)\)/);
  assert.doesNotThrow(() => parsePy(code));
});

test('gpiozero on the Pi 4: LED + Button', () => {
  const code = generatePython({ hasBoard: true, board: pi4, nets: nets('pi'), parts: [led, res, button] }, 'rpi');
  assert.match(code, /from gpiozero import Button, LED/);
  assert.match(code, /red_led = LED\(17\)/);
  assert.match(code, /button = Button\(2\)/);
  assert.doesNotThrow(() => parsePy(code));
});
