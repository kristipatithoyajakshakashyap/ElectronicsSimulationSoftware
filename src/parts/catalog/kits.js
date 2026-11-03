// The 37-in-1 KY sensor kit (the modules not already in the catalog) and library-backed breakouts:
// DS3231 / DS1307 RTC, HX711 load cell, MAX6675 thermocouple, ADS1115 ADC and a 4×4 membrane keypad.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { KM, setStatusLed } from '../kit/kit.js';
import { moduleDef, pinLabels, pads } from './module.ts';
import { moduleLoad, ledElement, ledBrightness } from '../sim-helpers.js';
import { comparatorModule, digitalOut, analogOut, comparatorBits } from './sensors.js';

const P = 2.54;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const BLACK = '#33363b', BLUE = '#4f7fc4', RED = '#c8504a', PURPLE = '#7a64b8', GREEN = '#4f9c6a';
const ntcOhms = (c) => 10000 * Math.exp(3950 * (1 / (c + 273.15) - 1 / 298.15));

/** Small 3-pin KY board (S, +, −) on the left edge, like the original kit. */
function ky({ type, name, description, build, sim, visual, reset, info, summary, defaults = {}, inspector, interact, toggleProp, dynamic, pins, w = 18.5, d = 15, color = BLACK, category = 'Sensors', aliases = [] }) {
  const ps = pins || [['S', 'Signal'], ['+', 'VCC (+)'], ['-', 'GND (−)']];
  const header = { kind: 'lead', bx: 2.5, by: d / 2 + ((ps.length - 1) / 2) * P, dir: 'y', pins: ps };
  return moduleDef({
    type, name, category, description, defaults, inspector, interact, toggleProp, dynamic, aliases,
    spec: { w, d, color, lift: 2.5, headers: [header], draw(Pt) { pads(Pt, header); ps.forEach(([id], i) => Pt.text(id === '-' ? '−' : id, 5.4, header.by - i * P, 0.9, { align: 'left' })); Pt.text(type.toUpperCase().replace('KY-', 'KY-'), w - 4.5, 1.6, 0.75, { align: 'right' }); } },
    build(k, props) { k.header(ps.length, header.bx, header.by, { dir: 'y', pins: 'down' }); return build?.(k, props); },
    sim, visual, reset, info, summary: summary || (() => name),
  });
}
const glowDome = (color, r = 2.5) => {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.2, transmission: 0.35, thickness: 2, emissive: color, emissiveIntensity: 0, clearcoat: 1 });
  const g = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), m);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, r * 1.2, 24), m);
  body.position.y = -r * 0.6;
  g.add(dome, body);
  g.userData.mat = m;
  return g;
};
const LEDY = 2.5 + 1.6 + 3.2;

// ------------------------------------------------------------ KY modules
const ky001 = ky({
  type: 'ky-001', name: 'Temperature module KY-001 (DS18B20)', aliases: ['ds18b20 module'],
  description: 'DS18B20 1-Wire thermometer on a board with its 4.7 kΩ pull-up. Read it with OneWire + DallasTemperature on the S pin.',
  defaults: { celsius: 23 }, inspector: [{ key: 'celsius', label: 'Temperature (°C)', type: 'range', min: -55, max: 125, step: 0.0625 }],
  build(k) {
    k.box(4.6, 4.6, 3.4, KM.black, 12, 7.5, { round: 0.3 });
    k.smd('R', 12, 2.5, 0); k.statusLed('PWR', 0xff4040, 15.5, 12.5);
  },
  sim(ctx) { moduleLoad(ctx, '+', '-', 5000); ctx.add({ type: 'R', a: ctx.n('S'), b: ctx.n('+'), r: 4700 }, 'pullup'); },
  visual(ctx, g) { setStatusLed(g, 'PWR', ctx.powered('+', '-', 2.5) ? 1 : 0); },
  reset(g) { setStatusLed(g, 'PWR', 0); },
  info: (ctx) => `${ctx.props.celsius} °C`, summary: (p) => `DS18B20 at ${p.celsius} °C`,
});
const pressModule = (type, name, description, activeLow, build, aliases = []) => ky({
  type, name, description, interact: 'press', aliases,
  build,
  sim(ctx) { moduleLoad(ctx, '+', '-', 10000); if (ctx.powered('+', '-', 2.5)) ctx.add({ type: 'V', a: ctx.n('S'), b: ctx.n('-'), v: (ctx.input.pressed ? !activeLow : activeLow) ? ctx.vd('+', '-') : 0, r: 10000 }, 'S'); },
  info: (ctx) => (ctx.input.pressed ? `Active (S ${activeLow ? 'LOW' : 'HIGH'})` : `Idle (S ${activeLow ? 'HIGH' : 'LOW'})`),
});
const ky002 = pressModule('ky-002', 'Vibration switch KY-002', 'Spring vibration switch: S goes LOW briefly when the module is shaken. Click and hold to shake it.', true, (k) => { k.cyl(2.6, 7, KM.steel, 12, 7.5, { segments: 24 }); });
const ky004 = pressModule('ky-004', 'Button module KY-004', 'Tactile button with a 10 kΩ pull-up: S reads HIGH, and LOW while pressed. Click and hold to press.', true, (k) => { k.box(6, 3.5, 6, KM.black, 12, 7.5, { round: 0.3 }); k.cyl(1.7, 1.2, KM.dark, 12, 7.5, { y0: k.T + 3.5 }); });
const ky031 = pressModule('ky-031', 'Knock sensor KY-031', 'Spring knock sensor: S drops LOW for an instant when tapped. Click to knock.', true, (k) => { k.box(9, 7, 6, KM.black, 12, 7.5, { round: 0.6 }); });

const ky005 = ky({
  type: 'ky-005', name: 'IR transmitter KY-005', category: 'Outputs',
  description: '940 nm infrared LED with a series resistor: drive S with IRremote (38 kHz) to send TV-remote codes. A phone camera would show the glow.',
  build(k) { k.smd('R', 9, 3, 1); return (g) => { const d = glowDome(0x9a6bff, 2.5); d.position.set(4, LEDY, 0); g.add(d); g.userData.led = d.userData.mat; }; },
  sim(ctx) { const x = ctx.internal('a'); ctx.add({ type: 'R', a: ctx.n('S'), b: x, r: 120 }, 'R'); ctx.add(ledElement(x, ctx.n('-'), 'ir'), 'D'); },
  visual(ctx, g) { g.userData.led.emissiveIntensity = 0.6 * ledBrightness(Math.max(0, ctx.current('D')), 0.03); },
  reset(g) { g.userData.led.emissiveIntensity = 0; },
});
const ky006 = ky({
  type: 'ky-006', name: 'Passive buzzer module KY-006', category: 'Audio & Voice',
  description: 'Passive piezo buzzer on a board: play notes with tone(S, freq).',
  build(k) { k.cyl(6, 8, KM.black, 11.5, 7.5, { segments: 40 }); },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('S'), b: ctx.n('-'), r: 50 }, 'BZ'); },
  visual(ctx) { ctx.sounder('S', 'BZ', 0.003, 0); },
});
const ky009 = ky({
  type: 'ky-009', name: 'SMD RGB LED KY-009', category: 'Outputs', pins: [['B', 'Blue'], ['G', 'Green'], ['R', 'Red'], ['-', 'GND (−)']],
  description: '5050 SMD RGB LED without resistors: put 150–220 Ω in series with each colour pin.',
  build(k) { return (g) => { const d = glowDome(0xffffff, 2.6); d.scale.set(1, 0.35, 1); d.position.set(3, 2.5 + 1.6 + 0.6, 0); g.add(d); g.userData.led = d.userData.mat; }; },
  sim(ctx) { for (const [id, c] of [['R', 'red'], ['G', 'green'], ['B', 'blue']]) ctx.add(ledElement(ctx.n(id), ctx.n('-'), c), id); },
  visual(ctx, g) {
    const v = ['R', 'G', 'B'].map((id) => Math.min(1, ledBrightness(Math.max(0, ctx.current(id)))));
    g.userData.led.emissive.setRGB(...v);
    g.userData.led.emissiveIntensity = 2.2 * Math.max(...v);
    for (const id of ['R', 'G', 'B']) if (ctx.current(id) > 0.03) ctx.warn(id, `${ctx.name}: the ${id} channel draws ${(ctx.current(id) * 1000).toFixed(0)} mA — add a series resistor.`);
  },
  reset(g) { g.userData.led.emissiveIntensity = 0; },
});
const ky010 = ky({
  type: 'ky-010', name: 'Photo interrupter KY-010', defaults: { blocked: 0 }, interact: 'toggle', toggleProp: 'blocked',
  inspector: [{ key: 'blocked', label: 'Slot', type: 'select', options: [{ value: 0, label: 'Open' }, { value: 1, label: 'Blocked' }] }],
  description: 'Slotted optical switch (IR LED + phototransistor): S goes HIGH when something blocks the slot. Click to put a card in the slot.',
  build(k) { k.box(4, 8, 6, KM.black, 9, 7.5, { round: 0.3 }); k.box(4, 8, 6, KM.black, 16, 7.5, { round: 0.3 }); k.box(11, 2, 6, KM.black, 12.5, 7.5, {}); },
  sim(ctx) { moduleLoad(ctx, '+', '-', 3000); digitalOut(ctx, 'S', !!ctx.props.blocked, '+', '-', 'S'); },
  info: (ctx) => (ctx.props.blocked ? 'Blocked (S HIGH)' : 'Open (S LOW)'), summary: (p) => (p.blocked ? 'Slot blocked' : 'Slot open'),
});
const twoColor = (type, name, size) => ky({
  type, name, category: 'Outputs', pins: [['G', 'Green'], ['R', 'Red'], ['-', 'GND (−)']],
  description: 'Two-colour (red/green) common-cathode LED: drive R and/or G through resistors; both on = yellow.',
  build(k) { return (g) => { const d = glowDome(0xffffff, size); d.position.set(4, LEDY, 0); g.add(d); g.userData.led = d.userData.mat; }; },
  sim(ctx) { ctx.add(ledElement(ctx.n('R'), ctx.n('-'), 'red'), 'R'); ctx.add(ledElement(ctx.n('G'), ctx.n('-'), 'green'), 'G'); },
  visual(ctx, g) {
    const r = Math.min(1, ledBrightness(Math.max(0, ctx.current('R')))), gr = Math.min(1, ledBrightness(Math.max(0, ctx.current('G'))));
    g.userData.led.emissive.setRGB(r, gr, 0);
    g.userData.led.emissiveIntensity = 2.2 * Math.max(r, gr);
  },
  reset(g) { g.userData.led.emissiveIntensity = 0; },
});
const ky011 = twoColor('ky-011', 'Two-colour LED KY-011 (5 mm)', 2.5);
const ky029 = twoColor('ky-029', 'Two-colour LED KY-029 (3 mm)', 1.5);
const ky013 = ky({
  type: 'ky-013', name: 'Analog temperature KY-013', defaults: { celsius: 25 },
  inspector: [{ key: 'celsius', label: 'Temperature (°C)', type: 'range', min: -55, max: 125, step: 0.5 }],
  description: 'NTC thermistor (10 kΩ, B = 3950) with a 10 kΩ divider: S voltage falls as it gets warmer. Use the Steinhart equation to get °C.',
  build(k) { k.cyl(1.6, 4, KM.black, 12, 7.5, {}); k.smd('R', 12, 3, 0); },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('S'), r: 10000 }, 'R'); ctx.add({ type: 'R', a: ctx.n('S'), b: ctx.n('-'), r: ntcOhms(ctx.props.celsius) }, 'NTC'); },
  info: (ctx) => `${ctx.props.celsius} °C (NTC ${(ntcOhms(ctx.props.celsius) / 1000).toFixed(1)} kΩ)`, summary: (p) => `${p.celsius} °C`,
});
const ky015 = ky({
  type: 'ky-015', name: 'Temperature & humidity KY-015 (DHT11)', defaults: { temperature: 24, humidity: 50 },
  inspector: [{ key: 'temperature', label: 'Temperature (°C)', type: 'range', min: 0, max: 50, step: 1 }, { key: 'humidity', label: 'Humidity (%)', type: 'range', min: 20, max: 90, step: 1 }],
  description: 'DHT11 on a 3-pin board (pull-up included). Read it with the DHT library on the S pin.',
  w: 22, d: 15,
  build(k) { k.box(12, 6, 15.5, std(0x3f78c8, 0.5), 14, 7.5, { round: 0.6 }); },
  sim(ctx) { moduleLoad(ctx, '+', '-', 5000); ctx.add({ type: 'R', a: ctx.n('S'), b: ctx.n('+'), r: 10000 }, 'pullup'); },
  info: (ctx) => `${ctx.props.temperature} °C · ${ctx.props.humidity} %`, summary: (p) => `${p.temperature} °C, ${p.humidity} %`,
});
const tiltModule = (type, name, description, build) => ky({
  type, name, description, defaults: { tilted: 0 }, interact: 'toggle', toggleProp: 'tilted',
  inspector: [{ key: 'tilted', label: 'Orientation', type: 'select', options: [{ value: 0, label: 'Upright (closed)' }, { value: 1, label: 'Tilted (open)' }] }],
  build,
  sim(ctx) { moduleLoad(ctx, '+', '-', 10000); if (ctx.powered('+', '-', 2.5)) ctx.add({ type: 'V', a: ctx.n('S'), b: ctx.n('-'), v: ctx.props.tilted ? ctx.vd('+', '-') : 0, r: 10000 }, 'S'); },
  info: (ctx) => (ctx.props.tilted ? 'Tilted (S HIGH)' : 'Upright (S LOW)'), summary: (p) => (p.tilted ? 'Tilted' : 'Upright'),
});
const ky017 = tiltModule('ky-017', 'Mercury tilt switch KY-017', 'Glass tilt switch (mercury-free ball version on modern boards): S changes when tilted. Click to tilt.', (k) => { k.geo(new THREE.CapsuleGeometry(2, 5, 6, 16).rotateZ(Math.PI / 2), std(0xd9dde2, 0.2, 0.6), 12, 7.5, k.T + 3); });
const ky020 = tiltModule('ky-020', 'Tilt switch KY-020', 'Ball tilt switch: S changes when the module is tilted past ~45°. Click to tilt.', (k) => { k.cyl(2.6, 6, KM.black, 12, 7.5, { segments: 20 }); });
const reedMini = ky({
  type: 'ky-021', name: 'Mini reed switch KY-021', defaults: { magnet: 0 }, interact: 'toggle', toggleProp: 'magnet',
  inspector: [{ key: 'magnet', label: 'Magnet', type: 'select', options: [{ value: 0, label: 'Far' }, { value: 1, label: 'Near' }] }],
  description: 'Reed switch with pull-up: S goes LOW when a magnet is near. Click to bring a magnet.',
  build(k) { k.geo(new THREE.CapsuleGeometry(1.1, 8, 6, 16).rotateZ(Math.PI / 2), std(0xe8f0f8, 0.05, 0.1), 12, 7.5, k.T + 2); },
  sim(ctx) { moduleLoad(ctx, '+', '-', 10000); if (ctx.powered('+', '-', 2.5)) ctx.add({ type: 'V', a: ctx.n('S'), b: ctx.n('-'), v: ctx.props.magnet ? 0 : ctx.vd('+', '-'), r: 10000 }, 'S'); },
  info: (ctx) => (ctx.props.magnet ? 'Magnet near (S LOW)' : 'No magnet (S HIGH)'),
});
const ky022 = ky({
  type: 'ky-022', name: 'IR receiver KY-022', interact: 'press', dynamic: true,
  description: '38 kHz IR receiver (VS1838B) with an indicator LED: S idles HIGH and pulses LOW while a remote button is held. Click and hold to press a remote button.',
  build(k) { k.box(6, 6.6, 3, KM.black, 12, 7.5, { round: 0.4 }); k.statusLed('IR', 0xff4040, 12, 2); },
  sim(ctx) { moduleLoad(ctx, '+', '-', 3000); if (ctx.powered('+', '-', 2.5)) digitalOut(ctx, 'S', !(ctx.input.pressed && Math.floor((ctx.t || 0) / 2) % 2 === 0), '+', '-', 'S'); },
  visual(ctx, g) { setStatusLed(g, 'IR', ctx.input.pressed ? 1 : 0); },
  reset(g) { setStatusLed(g, 'IR', 0); },
  info: (ctx) => (ctx.input.pressed ? 'Receiving' : 'Idle'),
});
const ky034 = ky({
  type: 'ky-034', name: '7-colour flashing LED KY-034', category: 'Outputs', dynamic: true,
  description: 'LED with a built-in controller that cycles through seven colours on its own: just power S (HIGH = on).',
  build(k) { return (g) => { const d = glowDome(0xffffff, 2.5); d.position.set(4, LEDY, 0); g.add(d); g.userData.led = d.userData.mat; }; },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('S'), b: ctx.n('-'), r: 150 }, 'D'); },
  visual(ctx, g) {
    const on = ctx.vd('S', '-') > 2.5;
    const hue = ((ctx.t || 0) / 1500) % 1;
    g.userData.led.emissive.setHSL(hue, 1, 0.5);
    g.userData.led.emissiveIntensity = on ? 2 : 0;
  },
  reset(g) { g.userData.led.emissiveIntensity = 0; },
});
const ky035 = ky({
  type: 'ky-035', name: 'Analog Hall sensor KY-035', defaults: { field: 0 },
  inspector: [{ key: 'field', label: 'Magnetic field (mT, + = north)', type: 'range', min: -50, max: 50, step: 1 }],
  description: 'Linear Hall sensor (49E): S sits at VCC/2 with no magnet and moves up or down with the field strength and polarity.',
  build(k) { k.box(4, 3, 1.5, KM.black, 12, 7.5, {}); },
  sim(ctx) { moduleLoad(ctx, '+', '-', 5000); analogOut(ctx, 'S', 0.5 + ctx.props.field / 120, '+', '-', 'S'); },
  info: (ctx) => `${ctx.props.field} mT`, summary: (p) => `${p.field} mT`,
});
const ky039 = ky({
  type: 'ky-039', name: 'Heartbeat sensor KY-039', defaults: { bpm: 75, finger: 1 }, dynamic: true,
  inspector: [{ key: 'bpm', label: 'Heart rate (bpm)', type: 'range', min: 40, max: 180, step: 1 }, { key: 'finger', label: 'Finger', type: 'select', options: [{ value: 1, label: 'On the sensor' }, { value: 0, label: 'Removed' }] }],
  description: 'IR LED + phototransistor through the fingertip: S varies slightly with each heartbeat (filter it in code).',
  build(k) { k.cyl(1.5, 4, std(0x2a2a2a, 0.3), 9, 7.5, {}); k.cyl(1.5, 4, std(0xdfe8ff, 0.1), 15, 7.5, {}); },
  sim(ctx) {
    moduleLoad(ctx, '+', '-', 2000);
    const ph = (((ctx.t || 0) / 1000) * (ctx.props.bpm / 60)) % 1;
    const beat = Math.exp(-((ph - 0.15) ** 2) / 0.003);
    analogOut(ctx, 'S', ctx.props.finger ? 0.45 + 0.04 * beat : 0.95, '+', '-', 'S');
  },
  info: (ctx) => (ctx.props.finger ? `${ctx.props.bpm} bpm` : 'No finger'),
});
const ky024 = comparatorModule({
  type: 'ky-024', name: 'Linear Hall sensor KY-024', color: BLACK, label: 'KY-024', prop: 'field',
  description: 'Linear Hall sensor with comparator: AO follows the magnetic field, DO switches above the trimpot threshold.',
  range: { label: 'Magnetic field (mT)', min: 0, max: 100, step: 1, def: 0, thr: 40 },
  outFn: (f) => 0.5 + f / 220, doFn: (v, thr) => v > thr, doActiveLow: false,
  sensor(k) { k.box(4, 3, 1.5, KM.black, 2, 11, {}); },
});
const ky025 = comparatorModule({
  type: 'ky-025', name: 'Reed switch module KY-025', color: BLACK, label: 'KY-025', prop: 'magnet',
  description: 'Reed switch + comparator: DO goes HIGH when a magnet is near enough (trimpot sets the sensitivity).',
  range: { label: 'Magnet distance closeness (%)', min: 0, max: 100, step: 1, def: 0, thr: 50 },
  outFn: (m) => (m > 50 ? 0.05 : 0.95), doFn: (v, thr) => v > thr, doActiveLow: false,
  sensor(k) { k.geo(new THREE.CapsuleGeometry(1.1, 8, 6, 16).rotateZ(Math.PI / 2), std(0xe8f0f8, 0.05, 0.1), 2, 11, k.T + 2); },
});
const ky028 = comparatorModule({
  type: 'ky-028', name: 'Digital temperature KY-028', color: BLACK, label: 'KY-028', prop: 'celsius',
  description: 'NTC thermistor + comparator: AO falls as it warms; DO switches above the set temperature — a simple thermostat.',
  range: { label: 'Temperature (°C)', min: -20, max: 100, step: 0.5, def: 25, thr: 40 },
  outFn: (c) => ntcOhms(c) / (ntcOhms(c) + 10000), doFn: (v, thr) => v > thr, doActiveLow: false,
  sensor(k) { k.cyl(1.6, 4, KM.black, 1, 11, {}); },
});
const ky032 = comparatorModule({
  type: 'ky-032', name: 'Obstacle avoidance KY-032', color: BLACK, label: 'KY-032', prop: 'distance',
  description: 'IR obstacle sensor with adjustable range: OUT (DO) goes LOW when something is closer than the setting.',
  range: { label: 'Obstacle closeness (%)', min: 0, max: 100, step: 1, def: 0, thr: 50 },
  outFn: (d) => 0.95 - 0.9 * d / 100, doFn: (v, thr) => v > thr,
  sensor(k) {
    for (const [by, m] of [[15, new THREE.MeshPhysicalMaterial({ color: 0xdfe8ff, roughness: 0.1, transmission: 0.6, thickness: 2 })], [7, KM.black]]) k.geo(new THREE.CapsuleGeometry(2.4, 3, 8, 20).rotateZ(Math.PI / 2), m, -1.5, by, k.T + 2.5);
  },
});
const ky033 = comparatorModule({
  type: 'ky-033', name: 'Line tracking KY-033', color: BLACK, label: 'KY-033', prop: 'black',
  description: 'Reflective IR line sensor: OUT goes HIGH over a black line, LOW over white.',
  range: { label: 'Surface darkness (%)', min: 0, max: 100, step: 1, def: 0, thr: 50 },
  outFn: (b) => 0.05 + 0.9 * b / 100, doFn: (v, thr) => v > thr, doActiveLow: false,
  sensor(k) { k.box(10, 5.8, 5.8, KM.black, 2, 11, { round: 0.3 }); },
});
const ky036 = comparatorModule({
  type: 'ky-036', name: 'Metal touch sensor KY-036', color: BLACK, label: 'KY-036', prop: 'touch',
  description: 'Touch the metal antenna: AO and DO change while touched (it senses your body\'s mains hum).',
  range: { label: 'Touch strength (%)', min: 0, max: 100, step: 1, def: 0, thr: 50 },
  outFn: (t) => 0.1 + 0.8 * t / 100, doFn: (v, thr) => v > thr, doActiveLow: false,
  sensor(k) { k.cyl(0.4, 12, KM.steel, 1, 11, {}); },
});
const ky037 = comparatorModule({
  type: 'ky-037', name: 'Big sound sensor KY-037', color: RED, label: 'KY-037', prop: 'level', dynamic: true,
  description: 'Large-microphone sound sensor: AO follows the loudness, DO goes HIGH above the threshold.',
  range: { label: 'Sound level (%)', min: 0, max: 100, step: 1, def: 10, thr: 60 },
  outFn: (lvl, ctx) => 0.5 + 0.45 * (lvl / 100) * Math.sin((ctx.t || 0) * 2.3), doFn: (v, thr) => v > thr, doActiveLow: false,
  sensor(k) { k.cyl(5, 6, KM.black, 4, 11, { segments: 32 }); },
});

// ------------------------------------------------------------ RTC modules (RTClib)
function rtcModule({ type, name, chip, description, w, d, battery }) {
  const header = { kind: 'lead', bx: w - 2.5, by: d / 2 + 1.5 * P, dir: 'y', pins: [['GND', 'GND'], ['VCC', 'VCC'], ['SDA', 'SDA'], ['SCL', 'SCL']] };
  return moduleDef({
    type, name, category: 'Sensors', description, i2cAddr: 0x68,
    spec: { w, d, color: BLUE, lift: 2.5, headers: [header], draw(Pt) { pads(Pt, header); header.pins.forEach(([id], i) => Pt.text(id, w - 5.5, header.by - i * P, 0.8, { align: 'right' })); Pt.text(chip, w / 2, 2, 0.9); } },
    defaults: { offsetMin: 0 },
    inspector: [{ key: 'offsetMin', label: 'Clock offset from your PC time (minutes)', type: 'range', min: -720, max: 720, step: 1 }],
    build(k) {
      k.header(4, header.bx, header.by, { dir: 'y', pins: 'down' });
      k.soic(16, w * 0.4, d * 0.55, [chip], {});
      if (battery) { k.cyl(10, 3.2, KM.steel, w * 0.3, d * 0.5, { y0: -0.4 }); }
      k.statusLed('PWR', 0xff4040, w * 0.75, d * 0.2);
    },
    sim(ctx) { moduleLoad(ctx, 'VCC', 'GND', 20000); },
    visual(ctx, g) { setStatusLed(g, 'PWR', ctx.powered('VCC', 'GND', 2.5) ? 1 : 0); },
    reset(g) { setStatusLed(g, 'PWR', 0); },
    info: (ctx) => new Date(Date.now() + ctx.props.offsetMin * 60000).toLocaleTimeString(),
  });
}
const ds3231 = rtcModule({ type: 'rtc-ds3231', name: 'Real-time clock DS3231', chip: 'DS3231', w: 38, d: 22, battery: true, description: 'Precision I2C real-time clock (±2 ppm) with a coin-cell backup. Use RTClib: RTC_DS3231 rtc; rtc.begin(); DateTime now = rtc.now();' });
const ds1307 = rtcModule({ type: 'rtc-ds1307', name: 'Real-time clock DS1307', chip: 'DS1307', w: 27, d: 28, battery: true, description: 'Classic I2C real-time clock module (Tiny RTC). Use RTClib: RTC_DS1307 rtc; rtc.begin(); rtc.now();' });

// ------------------------------------------------------------ HX711 + load cell
const hxHeader = { kind: 'lead', bx: 2.5, by: 15 / 2 + 1.5 * P, dir: 'y', pins: [['GND', 'GND'], ['DT', 'DT (data)'], ['SCK', 'SCK (clock)'], ['VCC', 'VCC']] };
const hx711 = moduleDef({
  type: 'hx711-loadcell', name: 'Load cell 5 kg + HX711', category: 'Sensors',
  description: '24-bit load-cell amplifier with a 5 kg bar cell attached. Use the HX711 library: scale.begin(DT, SCK); scale.set_scale(420); scale.tare(); scale.get_units(10). Put weight on it in Properties.',
  spec: { w: 34, d: 21, color: GREEN, lift: 2.5, headers: [hxHeader], draw(Pt) { pads(Pt, hxHeader); hxHeader.pins.forEach(([id], i) => Pt.text(id, 5.6, hxHeader.by - i * P, 0.8, { align: 'left' })); Pt.text('HX711', 20, 2, 1); } },
  defaults: { grams: 0 },
  inspector: [{ key: 'grams', label: 'Weight on the cell (g)', type: 'range', min: 0, max: 5000, step: 1 }],
  build(k) {
    k.header(4, hxHeader.bx, hxHeader.by, { dir: 'y', pins: 'down' });
    k.soic(16, 18, 10.5, ['HX711'], {});
    k.box(80, 12.7, 12.7, std(0xc8ccd0, 0.35, 0.8), 75, 10.5, { y0: -2.5 });
    k.box(40, 0.3, 8, std(0xe4e4e0, 0.6), 75, 10.5, { y0: k.T + 10 });
  },
  sim(ctx) { moduleLoad(ctx, 'VCC', 'GND', 3000); },
  info: (ctx) => `${ctx.props.grams} g on the cell`, summary: (p) => `${p.grams} g`,
});

// ------------------------------------------------------------ MAX6675 thermocouple
const maxHeader = { kind: 'lead', bx: 2.5, by: 15 / 2 + 2 * P, dir: 'y', pins: [['GND', 'GND'], ['VCC', 'VCC'], ['SCK', 'SCK'], ['CS', 'CS'], ['SO', 'SO']] };
const max6675 = moduleDef({
  type: 'max6675', name: 'Thermocouple MAX6675 (K-type)', category: 'Sensors',
  description: 'K-type thermocouple amplifier (0–1024 °C, 0.25 °C). Use the MAX6675 library: MAX6675 tc(SCK, CS, SO); tc.readCelsius(). Wait ≥ 250 ms between readings.',
  spec: { w: 25, d: 15, color: PURPLE, lift: 2.5, headers: [maxHeader], draw(Pt) { pads(Pt, maxHeader); maxHeader.pins.forEach(([id], i) => Pt.text(id, 5.6, maxHeader.by - i * P, 0.75, { align: 'left' })); } },
  defaults: { celsius: 150 },
  inspector: [{ key: 'celsius', label: 'Probe temperature (°C)', type: 'range', min: 0, max: 1000, step: 0.25 }],
  build(k) {
    k.header(5, maxHeader.bx, maxHeader.by, { dir: 'y', pins: 'down' });
    k.soic(8, 13, 7.5, ['MAX6675'], {});
    k.box(5, 6, 9, std(0x2f78c8, 0.5), 22, 7.5, { round: 0.3 });
    k.geo(new THREE.CylinderGeometry(2.5, 2.5, 50, 16).rotateZ(Math.PI / 2), KM.steel, 52, 7.5, k.T + 3);
  },
  sim(ctx) { moduleLoad(ctx, 'VCC', 'GND', 3000); },
  info: (ctx) => `Probe ${ctx.props.celsius} °C`, summary: (p) => `${p.celsius} °C`,
});

// ------------------------------------------------------------ ADS1115 16-bit ADC (reads its real input voltages)
const adsHeader = { kind: 'lead', bx: 28 / 2 - 4.5 * P, by: 2.2, dir: 'x', pins: [['VDD', 'VDD'], ['GND', 'GND'], ['SCL', 'SCL'], ['SDA', 'SDA'], ['ADDR', 'ADDR'], ['ALRT', 'ALERT'], ['A0', 'A0'], ['A1', 'A1'], ['A2', 'A2'], ['A3', 'A3']] };
const ads1115 = moduleDef({
  type: 'ads1115', name: '16-bit ADC ADS1115 (I2C)', category: 'Sensors', i2cAddr: 0x48,
  description: 'Four-channel 16-bit analog-to-digital converter: far finer than analogRead(). Use Adafruit_ADS1X15: ads.begin(); ads.readADC_SingleEnded(0); ads.computeVolts(raw).',
  spec: { w: 28, d: 17.5, color: PURPLE, lift: 2.5, headers: [adsHeader], draw(Pt) { pads(Pt, adsHeader); pinLabels(Pt, adsHeader, { side: 1, size: 0.7 }); Pt.text('ADS1115', 14, 14.5, 1); } },
  build(k) { k.header(10, adsHeader.bx, adsHeader.by, { pins: 'down' }); k.soic(10, 14, 10, ['BOGI'], { pitch: 0.5, w: 3 }); },
  sim(ctx) {
    moduleLoad(ctx, 'VDD', 'GND', 20000);
    for (const a of ['A0', 'A1', 'A2', 'A3']) ctx.add({ type: 'R', a: ctx.n(a), b: ctx.n('GND'), r: 1e7 }, `in${a}`);
  },
  info: (ctx) => ['A0', 'A1', 'A2', 'A3'].map((a) => `${a} ${ctx.vd(a, 'GND').toFixed(3)} V`).join(' · '),
});

// ------------------------------------------------------------ 4×4 membrane keypad
const KEYS = ['123A', '456B', '789C', '*0#D'];
const keypad = {
  type: 'keypad-4x4', name: 'Membrane keypad 4×4', category: 'Inputs', simulated: true, leaded: false,
  description: '16-key matrix keypad: pressing a key connects its row pin (R1–R4) to its column pin (C1–C4). Use the Keypad library. Click a key while running (or choose one in Properties).',
  defaults: { held: '' },
  inspector: [{ key: 'held', label: 'Key held down', type: 'select', options: [{ value: '', label: 'None' }, ...KEYS.join('').split('').map((k) => ({ value: k, label: k }))] }],
  interact: 'press',
  pins: () => [...['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'].map((id, i) => ({ id, label: id.startsWith('R') ? `Row ${id[1]}` : `Column ${id[1]}`, x: (i - 3.5) * P, y: 1.2, z: 46, kind: 'terminal' }))],
  /** Which key is under a point (part-local coordinates)? */
  keyAt(local) {
    const col = Math.floor((local.x + 34) / 17), row = Math.floor((local.z + 34) / 17);
    return col >= 0 && col < 4 && row >= 0 && row < 4 ? KEYS[row][col] : '';
  },
  sim(ctx) {
    const key = ctx.input.pressed && ctx.input.key ? ctx.input.key : ctx.props.held;
    if (!key) return;
    const r = KEYS.findIndex((row) => row.includes(key));
    const c = KEYS[r].indexOf(key);
    ctx.add({ type: 'R', a: ctx.n(`R${r + 1}`), b: ctx.n(`C${c + 1}`), r: 100 }, 'KEY');
  },
  info: (ctx) => { const k = ctx.input.pressed && ctx.input.key ? ctx.input.key : ctx.props.held; return k ? `Key "${k}" pressed` : 'No key pressed'; },
  summary: (p) => (p.held ? `Holding "${p.held}"` : '4×4 keypad'),
  build() {
    const g = new THREE.Group();
    const tex = canvasTexture(512, 512, (ctx, w) => {
      ctx.fillStyle = '#1d1f23'; ctx.fillRect(0, 0, w, w);
      KEYS.forEach((row, r) => [...row].forEach((ch, c) => {
        const x = w * (0.04 + c * 0.24), y = w * (0.04 + r * 0.24);
        ctx.fillStyle = /[A-D]/.test(ch) ? '#c8463c' : /[*#]/.test(ch) ? '#3a6fd0' : '#eceff2';
        ctx.beginPath(); ctx.roundRect(x, y, w * 0.2, w * 0.2, w * 0.03); ctx.fill();
        text(ctx, ch, x + w * 0.1, y + w * 0.105, w * 0.11, { color: /[A-D*#]/.test(ch) ? '#fff' : '#222', weight: 800 });
      }));
    });
    const pad = new THREE.Mesh(new RoundedBoxGeometry(70, 1, 77, 2, 0.4), [std(0x1d1f23), std(0x1d1f23), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }), std(0x1d1f23), std(0x1d1f23), std(0x1d1f23)]);
    pad.position.set(0, 0.5, -3);
    pad.castShadow = pad.receiveShadow = true;
    g.add(pad);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(20, 0.3, 14), std(0x3a3d41, 0.6));
    tail.position.set(0, 0.2, 40);
    g.add(tail);
    const conn = new THREE.Mesh(new RoundedBoxGeometry(21, 2.6, 2.6, 2, 0.3), KM.black);
    conn.position.set(0, 1.3, 46);
    g.add(conn);
    return g;
  },
};

export const KITS = {
  sensors: [ky001, ky002, ky013, ky015, ky017, ky020, reedMini, ky022, ky035, ky039, ky024, ky025, ky028, ky032, ky033, ky036, ky037, ky010, ds3231, ds1307, hx711, max6675, ads1115],
  inputs: [ky004, ky031, keypad],
  outputs: [ky005, ky009, ky011, ky029, ky034],
  audio: [ky006],
};
void comparatorBits; void RED;
