// Every part in the catalog: wired to a board, the generated C++ compiles and runs, and the generated
// MicroPython parses. Catches generator recipes that emit code the interpreters cannot run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, partPins, DUPLICATE_TYPES } from '../src/parts/registry.ts';
import { MCU } from '../src/parts/boards/mcu.js';
import { generateSketch } from '../src/code/generate.js';
import { generatePython } from '../src/code/generate-py.js';
import { Interpreter } from '../src/lang/interpreter.js';
import { parsePy } from '../src/lang/python.js';

const LIB_CLASSES = ['Servo', 'LiquidCrystal_I2C', 'LiquidCrystal', 'Adafruit_SSD1306', 'DHT', 'Stepper', 'TM1637Display', 'LedControl', 'Adafruit_NeoPixel',
  'Adafruit_BMP280', 'BH1750', 'OneWire', 'DallasTemperature', 'RTC_DS3231', 'RTC_DS1307', 'DateTime', 'HX711', 'MAX6675', 'Adafruit_ADS1115', 'Adafruit_MPU6050', 'sensors_event_t', 'Keypad'];
const stubObj = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : (typeof k === 'string' ? () => 0 : undefined)) });

function boardDesc(mcu, type, name) {
  return { id: 'b', type, name, vcc: mcu.vcc, adcMax: mcu.adcMax, ledBuiltin: mcu.ledBuiltin, mcu: mcu.id, langs: mcu.langs || ['cpp'],
    io: Object.fromEntries(mcu.pins.map((p) => [p.net, { code: p.code, gpio: p.gpio, pwm: p.pwm, adc: p.adc, out: p.out }])) };
}

/** Wire every pin of the part: power pins to 5V/GND, the rest to successive board pins. */
function circuitFor(type, board, ioNames) {
  const pins = partPins(type).list;
  const nets = [{ id: 0, named: ['GND'] }, { id: 1, named: ['5V', '3V3'] }];
  const pinNets = {};
  let k = 0;
  for (const p of pins) {
    const tag = `${p.id} ${p.label}`;
    if (/\b(GND|VSS|AGND|DGND|BAT−|−)\b|^-$|^GND/i.test(tag) && !/^(GP|GPIO)/.test(p.id)) { pinNets[p.id] = 0; continue; }
    if (/\b(VCC|VDD|5V|3V3|VIN|VBUS|VSYS|\+5V|V\+|VS|VMOT|RAW|\+)\b|^\+$/i.test(tag) && !/^(GP|GPIO)/.test(p.id)) { pinNets[p.id] = 1; continue; }
    const name = ioNames[k++ % ioNames.length];
    const id = nets.length;
    nets.push({ id, named: [name] });
    pinNets[p.id] = id;
  }
  const def = PARTS[type];
  return {
    hasBoard: true, board, nets, unplugged: [],
    parts: [{ id: 'p1', type, name: def.name, props: structuredClone(def.defaults || {}), pins: pinNets, category: def.category, pinLabels: Object.fromEntries(pins.map((p) => [p.id, p.label])) }],
  };
}

const host = () => ({
  intBits: 16, mcuId: 'atmega328p', t: 0,
  pinMode() {}, digitalWrite() {}, digitalRead: () => 0, analogRead: () => 512, analogWrite() {}, tone() {}, noTone() {}, pulseIn: () => 1000,
  millis() { return this.t; }, micros() { return this.t * 1000; },
  classes: Object.fromEntries(LIB_CLASSES.map((c) => [c, () => stubObj()])),
  objects: { Serial: stubObj(), Wire: stubObj() },
  constants: { ...Object.fromEntries(MCU.atmega328p.pins.map((p) => [p.net, p.gpio]).filter(([n]) => /^A\d$/.test(n))), LED_BUILTIN: 13, SSD1306_SWITCHCAPVCC: 2, SSD1306_WHITE: 1, DHT11: 11, DHT22: 22, NEO_GRB: 0x52, NEO_KHZ800: 0 },
});

const types = Object.keys(PARTS).filter((t) => !PARTS[t].mcu && !/^breadboard/.test(t) && PARTS[t].type !== 'perfboard');

test(`generated C++ compiles and runs for all ${types.length} part types (Uno)`, () => {
  const uno = boardDesc(MCU.atmega328p, 'arduino-uno', 'Arduino Uno R3');
  const io = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
  const failures = [];
  for (const type of types) {
    const code = generateSketch(circuitFor(type, uno, io));
    try {
      const h = host();
      const it = new Interpreter(code, h);
      const g = it.run();
      for (let i = 0; i < 3000; i++) { const r = g.next(); if (r.done) break; if (r.value?.delay) h.t += r.value.delay; }
    } catch (e) {
      failures.push(`${type}: ${e.kind || ''} line ${e.line}: ${e.message}\n${code.split('\n').slice(Math.max(0, (e.line || 1) - 3), (e.line || 1) + 1).join('\n')}`);
    }
  }
  assert.equal(failures.length, 0, failures.slice(0, 6).join('\n\n'));
});

test(`generated MicroPython parses for all ${types.length} part types (Pico)`, () => {
  const pico = boardDesc(MCU.rp2040, 'rpi-pico', 'Raspberry Pi Pico');
  const io = ['GP2', 'GP3', 'GP4', 'GP5', 'GP6', 'GP7', 'GP8', 'GP9', 'GP10', 'GP11', 'GP12', 'GP13', 'GP14', 'GP15', 'GP26', 'GP27', 'GP28'];
  const failures = [];
  for (const type of types) {
    const code = generatePython(circuitFor(type, pico, io), 'micropython');
    try { parsePy(code); } catch (e) { failures.push(`${type}: line ${e.line}: ${e.message}`); }
  }
  assert.equal(failures.length, 0, failures.slice(0, 6).join('\n'));
});

// Bare boards only: prebuilt robots carry a board inside and have no header to wire.
const boardTypes = Object.keys(PARTS).filter((t) => PARTS[t].mcu && !PARTS[t].robot);
test(`blink + LED code generates and runs on all ${boardTypes.length} boards`, () => {
  const failures = [];
  for (const type of boardTypes) {
    const def = PARTS[type];
    const mcu = def.mcu;
    const board = boardDesc(mcu, type, def.name);
    // Two GPIO nets that are really on this board's header.
    const onHeader = new Set(def.pins().map((p) => p.net));
    const io = mcu.pins.filter((p) => p.out && onHeader.has(p.net)).map((p) => p.net).slice(2, 4);
    if (io.length < 2) { failures.push(`${type}: fewer than 2 output pins on the header`); continue; }
    const circuit = circuitFor('led', board, io);
    const langs = mcu.langs || ['cpp'];
    if (langs.includes('cpp')) {
      const code = generateSketch(circuit);
      try {
        const h = { ...host(), intBits: /^(atmega|attiny|at90)/.test(mcu.id) ? 16 : 32, mcuId: mcu.id, constants: { ...mcu.constants } };
        const g = new Interpreter(code, h).run();
        for (let i = 0; i < 500; i++) { const r = g.next(); if (r.done) break; if (r.value?.delay) h.t += r.value.delay; }
      } catch (e) { failures.push(`${type} (C++): line ${e.line}: ${e.message}`); }
    }
    if (langs.includes('python')) {
      const code = generatePython(circuit, mcu.id === 'bcm2711' ? 'rpi' : 'micropython');
      try { parsePy(code); } catch (e) { failures.push(`${type} (Python): line ${e.line}: ${e.message}`); }
    }
  }
  assert.equal(failures.length, 0, failures.slice(0, 8).join('\n'));
});

test('every part type id is unique, and pin ids are unique within each part', () => {
  assert.deepEqual(DUPLICATE_TYPES, []);
  for (const [type, d] of Object.entries(PARTS)) {
    const ids = d.pins().map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length, `${type} has duplicate pin ids`);
  }
});
