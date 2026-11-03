// Sensor modules: HC-SR04, DHT11/22, PIR, IR obstacle, soil moisture, MQ-2, sound, flame, hall, touch,
// joystick, rotary encoder, MPU6050, RC522. Analog outputs scale with the module's supply like the real boards.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { M } from '../../render/materials.js';
import { KM, setStatusLed } from '../kit/kit.js';
import { moduleDef, pinLabels, pads } from './module.ts';
import { moduleLoad } from '../sim-helpers.js';

const P = 2.54;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const BLUE = '#4f7fc4', BLACK = '#33363b', RED = '#c8504a', GREEN = '#4f9c6a', PURPLE = '#7a64b8';

/** Common LM393 comparator board pieces: blue trimpot, chip, power + output LEDs. */
function comparatorBits(k, x, y) {
  k.box(6.6, 4.6, 6.6, std(0x3f78c8, 0.45), x, y, { round: 0.4 });
  k.cyl(1.4, 0.6, std(0xd9b45a, 0.3, 0.8), x, y, { y0: k.T + 4.6 });
  k.box(2.4, 0.3, 0.5, KM.dark, x, y, { y0: k.T + 5.2 });
}

/** Digital-output module behaviour: OUT driven through 1 kΩ to VCC×level while powered. */
function digitalOut(ctx, pin, level, vcc = 'VCC', gnd = 'GND', role = 'DO') {
  if (!ctx.powered(vcc, gnd, 2.5)) return;
  ctx.add({ type: 'V', a: ctx.n(pin), b: ctx.n(gnd), v: level ? ctx.vd(vcc, gnd) : 0, r: 1000 }, role);
}
function analogOut(ctx, pin, frac, vcc = 'VCC', gnd = 'GND', role = 'AO') {
  if (!ctx.powered(vcc, gnd, 2.5)) return;
  ctx.add({ type: 'V', a: ctx.n(pin), b: ctx.n(gnd), v: Math.max(0, Math.min(1, frac)) * ctx.vd(vcc, gnd), r: 1000 }, role);
}

// ------------------------------------------------------------ HC-SR04 ultrasonic (stands up in the breadboard)
const srHeader = { kind: 'lead', bx: 22.5 - 3.81, by: 0, dir: 'x', pins: [['VCC', 'VCC (5 V)'], ['TRIG', 'Trig'], ['ECHO', 'Echo'], ['GND', 'GND']] };
const hcsr04 = moduleDef({
  type: 'hc-sr04', name: 'Ultrasonic sensor HC-SR04', category: 'Sensors',
  description: 'Measures distance (2–400 cm) with 40 kHz sound. Pulse Trig for 10 µs, then pulseIn(Echo) gives the echo time (58 µs per cm).',
  spec: {
    w: 45, d: 20, color: BLUE, mount: 'vertical', lift: 2.5, headers: [srHeader],
    holes: [[1.8, 1.8, 1], [43.2, 1.8, 1], [1.8, 18.2, 1], [43.2, 18.2, 1]],
    draw(Pt) { pads(Pt, srHeader); pinLabels(Pt, srHeader, { side: 1, size: 0.85 }); Pt.text('HC-SR04', 22.5, 17.6, 1.4); Pt.text('T', 6.5, 17.6, 1.3); Pt.text('R', 38.5, 17.6, 1.3); },
  },
  defaults: { cm: 25 },
  inspector: [{ key: 'cm', label: 'Distance to object (cm)', type: 'range', min: 2, max: 450, step: 1 }],
  build(k) {
    const mesh = canvasTexture(256, 256, (ctx, w) => {
      ctx.fillStyle = '#c9ccd0'; ctx.fillRect(0, 0, w, w);
      ctx.strokeStyle = '#8e9297'; ctx.lineWidth = 3;
      for (let i = -w; i < w * 2; i += 10) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + w, w); ctx.stroke(); ctx.beginPath(); ctx.moveTo(i, w); ctx.lineTo(i + w, 0); ctx.stroke(); }
    });
    const meshMat = new THREE.MeshStandardMaterial({ map: mesh, roughness: 0.45, metalness: 0.6 });
    for (const bx of [10.5, 34.5]) {
      k.cyl(8.1, 11.8, KM.steel, bx, 10.5, { segments: 48 });
      k.geo(new THREE.CircleGeometry(6.6, 40).rotateX(-Math.PI / 2), meshMat, bx, 10.5, k.T + 11.85);
      k.geo(new THREE.TorusGeometry(7.3, 0.6, 10, 48).rotateX(Math.PI / 2), KM.black, bx, 10.5, k.T + 11.7);
    }
    k.smd('X', 22.5, 15.5, 0);
    k.header(4, srHeader.bx, srHeader.by, { pins: 'edge' });
  },
  sim(ctx) { moduleLoad(ctx, 'VCC', 'GND', 333); },
  pulseIn(ctx, net) {
    if (ctx.n('ECHO') !== net || !ctx.powered('VCC', 'GND', 4)) return null;
    // Needs a recent trigger pulse on TRIG from the board.
    const g = ctx.sim.topo().netGpio.get(ctx.n('TRIG'));
    const pin = g !== undefined ? ctx.sim.pins.get(g) : null;
    if (!pin || ctx.sim.t - pin.lastHigh > 60) return 0;
    if (ctx.props.cm > 400) return 0;   // out of range: no echo
    return Math.round(ctx.props.cm * 58.3);
  },
  info: (ctx) => `Object at ${ctx.props.cm} cm → echo ${(ctx.props.cm * 58.3).toFixed(0)} µs`,
  summary: (p) => `Ultrasonic, object at ${p.cm} cm`,
});

// ------------------------------------------------------------ DHT11 / DHT22 (bare sensor, 4 pins)
function dhtBuild(color, label) {
  const b = new MeshBuilder();
  const body = std(color, 0.55);
  b.add(new RoundedBoxGeometry(15.5, 20, 5.5, 2, 0.6), body, mat(0, 3 + 10, 0));
  for (const x of [-3.81, -1.27, 1.27, 3.81]) b.add(leadGeometry([[x, 3.2, 0], [x, -2.5, 0]], 0.25), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  const grille = canvasTexture(310, 300, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    for (let r = 0; r < 7; r++) for (let c = 0; c < 4; c++) ctx.fillRect(w * (0.12 + c * 0.2), h * (0.06 + r * 0.115), w * 0.14, h * 0.07);
    text(ctx, label, w / 2, h * 0.92, h * 0.07, { color: 'rgba(0,0,0,0.6)', weight: 700 });
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(15.5, 15), new THREE.MeshStandardMaterial({ map: grille, transparent: true, roughness: 0.6 }));
  face.position.set(0, 14.5, 2.77);
  g.add(face);
  return g;
}
function dht(type, name, color, label, description, ranges) {
  let shared;
  return {
    type, name, category: 'Sensors', simulated: true, description, leaded: true, insertDepth: 2.5,
    defaults: { temperature: 24, humidity: 55 },
    pins: () => [['VCC', 'VCC (3.3–5 V)'], ['DATA', 'Data'], ['NC', 'Not connected'], ['GND', 'GND']].map(([id, l], i) => ({ id, label: l, x: (i - 1.5) * P, y: 0, z: 0, kind: 'lead' })),
    inspector: [
      { key: 'temperature', label: 'Temperature (°C)', type: 'range', ...ranges.t },
      { key: 'humidity', label: 'Humidity (%)', type: 'range', ...ranges.h },
    ],
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 5000 }, 'supply'); },
    info: (ctx) => `${ctx.props.temperature} °C · ${ctx.props.humidity} %RH (read with the DHT library)`,
    summary: (p) => `${label}: ${p.temperature} °C, ${p.humidity} %`,
    build() { shared ||= dhtBuild(color, label); return shared.clone(); },
  };
}
const dht11 = dht('dht11', 'Temperature & humidity DHT11', 0x3f78c8, 'DHT11', 'Digital temperature (0–50 °C, ±2 °C) and humidity sensor. Read it with the DHT library; add a 10 kΩ pull-up on DATA.', { t: { min: 0, max: 50, step: 1 }, h: { min: 20, max: 90, step: 1 } });
const dht22 = dht('dht22', 'Temperature & humidity DHT22', 0xf1f1ee, 'DHT22', 'Accurate digital temperature (−40–80 °C, ±0.5 °C) and humidity sensor. Read it with the DHT library.', { t: { min: -40, max: 80, step: 0.1 }, h: { min: 0, max: 100, step: 0.1 } });

// ------------------------------------------------------------ PIR motion HC-SR501
const pirHeader = { kind: 'lead', bx: 16 - P, by: 2.2, dir: 'x', pins: [['VCC', 'VCC (5–20 V)'], ['OUT', 'Out (3.3 V)'], ['GND', 'GND']] };
const pir = moduleDef({
  type: 'pir-hc-sr501', name: 'PIR motion sensor HC-SR501', category: 'Sensors',
  description: 'Passive infrared motion detector. OUT goes HIGH (3.3 V) while motion is detected. Click it while running to wave a hand.',
  spec: { w: 32, d: 24, color: GREEN, lift: 2.5, headers: [pirHeader], draw(Pt) { pads(Pt, pirHeader); pinLabels(Pt, pirHeader, { side: 1, size: 0.9 }); } },
  defaults: { motion: 0 }, interact: 'toggle', toggleProp: 'motion',
  inspector: [{ key: 'motion', label: 'Motion', type: 'select', options: [{ value: 0, label: 'None' }, { value: 1, label: 'Detected' }] }],
  build(k) {
    k.header(3, pirHeader.bx, pirHeader.by, { pins: 'down' });
    k.box(23.5, 1.6, 23.5, KM.white, 16, 13, { round: 0.4 });
    const fresnel = new THREE.MeshPhysicalMaterial({ color: 0xf5f5f2, roughness: 0.55, transmission: 0.25, thickness: 2, sheen: 0.4 });
    const dome = new THREE.SphereGeometry(11.5, 40, 24, 0, Math.PI * 2, 0, Math.PI / 2);
    k.geo(dome, fresnel, 16, 13, k.T + 1.6);
    for (let i = 0; i < 8; i++) k.geo(new THREE.TorusGeometry(11.5 * Math.cos((i / 8) * Math.PI / 2), 0.15, 6, 48).rotateX(Math.PI / 2), KM.cream, 16, 13, k.T + 1.6 + 11.5 * Math.sin((i / 8) * Math.PI / 2));
  },
  sim(ctx) { moduleLoad(ctx, 'VCC', 'GND', 50000); if (ctx.powered('VCC', 'GND', 4.5)) ctx.add({ type: 'V', a: ctx.n('OUT'), b: ctx.n('GND'), v: ctx.props.motion ? 3.3 : 0, r: 200 }, 'OUT'); },
  info: (ctx) => (ctx.props.motion ? 'Motion detected (OUT high)' : 'No motion (OUT low)'),
  summary: (p) => (p.motion ? 'PIR: motion' : 'PIR: idle'),
});

// ------------------------------------------------------------ IR obstacle sensor FC-51
const irHeader = { kind: 'lead', bx: 31 - 3.5, by: 7 + P, dir: 'y', pins: [['OUT', 'OUT (LOW = obstacle)'], ['GND', 'GND'], ['VCC', 'VCC']] };
const irObstacle = moduleDef({
  type: 'ir-obstacle', name: 'IR obstacle sensor FC-51', category: 'Sensors',
  description: 'IR LED + receiver: OUT goes LOW when an object is within 2–30 cm. Click it while running to place an obstacle.',
  spec: { w: 31, d: 14, color: BLUE, lift: 2.5, headers: [irHeader], draw(Pt) { pads(Pt, irHeader); Pt.text('OUT', 24, 9.6, 0.8, { align: 'right' }); Pt.text('GND', 24, 7, 0.8, { align: 'right' }); Pt.text('VCC', 24, 4.5, 0.8, { align: 'right' }); Pt.text('FC-51', 12, 2, 1); } },
  defaults: { obstacle: 0 }, interact: 'toggle', toggleProp: 'obstacle',
  inspector: [{ key: 'obstacle', label: 'Obstacle', type: 'select', options: [{ value: 0, label: 'Clear' }, { value: 1, label: 'Detected' }] }],
  build(k) {
    k.header(3, irHeader.bx, irHeader.by, { dir: 'y', pins: 'down' });
    // Forward-facing IR LED (clear) and photodiode (black) at the front edge.
    const ledClear = new THREE.MeshPhysicalMaterial({ color: 0xdfe8ff, roughness: 0.1, transmission: 0.6, thickness: 2 });
    for (const [by, mtl] of [[10, ledClear], [4, KM.black]]) {
      k.geo(new THREE.CapsuleGeometry(2.4, 3, 8, 20).rotateZ(Math.PI / 2), mtl, -1.5, by, k.T + 2.5);
    }
    comparatorBits(k, 11, 7);
    k.soic(8, 18, 7, ['LM393'], { ry: Math.PI / 2 });
    k.statusLed('PWR', 0xff4040, 6, 1.6); k.statusLed('OBS', 0x3dff6a, 6, 12.4);
  },
  sim(ctx) { moduleLoad(ctx, 'VCC', 'GND', 250); digitalOut(ctx, 'OUT', ctx.props.obstacle ? 0 : 1); },
  visual(ctx, g) { setStatusLed(g, 'PWR', ctx.powered('VCC', 'GND', 2.5) ? 1 : 0); setStatusLed(g, 'OBS', ctx.powered('VCC', 'GND', 2.5) && ctx.props.obstacle ? 1 : 0); },
  reset(g) { setStatusLed(g, 'PWR', 0); setStatusLed(g, 'OBS', 0); },
  summary: (p) => (p.obstacle ? 'IR: obstacle' : 'IR: clear'),
});

// ------------------------------------------------------------ Capacitive soil moisture v1.2 (stands up)
const soilHeader = { kind: 'lead', bx: 11.5 - P, by: 0, dir: 'x', pins: [['GND', 'GND'], ['VCC', 'VCC'], ['AOUT', 'Analog out']] };
const soil = moduleDef({
  type: 'soil-moisture', name: 'Soil moisture sensor (capacitive)', category: 'Sensors',
  description: 'Capacitive soil probe v1.2: lower AOUT voltage means wetter soil (≈3 V dry, ≈1.3 V in water at 5 V).',
  spec: {
    w: 23, d: 98, color: BLACK, mount: 'vertical', lift: 2.5, headers: [soilHeader],
    outline: [[0, 0], [23, 0], [23, 80], [11.5, 98], [0, 80]],
    draw(Pt) {
      pads(Pt, soilHeader); pinLabels(Pt, soilHeader, { side: 1, size: 0.9 });
      Pt.text('Capacitive Soil', 11.5, 22, 1.4); Pt.text('Moisture Sensor v1.2', 11.5, 19.5, 1.2);
      Pt.line([[3, 40], [3, 80], [11.5, 94], [20, 80], [20, 40]], 0.3, '#d6b35c');
      Pt.line([[7, 40], [7, 78], [11.5, 86], [16, 78], [16, 40]], 0.3, '#d6b35c');
    },
  },
  defaults: { moisture: 40 },
  inspector: [{ key: 'moisture', label: 'Soil moisture (%)', type: 'range', min: 0, max: 100, step: 1 }],
  build(k) {
    k.header(3, soilHeader.bx, soilHeader.by, { pins: 'edge', type: 'male' });
    k.soic(14, 11.5, 30, ['TLC555'], { ry: 0 });
    k.smd('R', 6, 26, 1); k.smd('C', 17, 26, 1); k.smd('D', 11.5, 35, 0);
  },
  sim(ctx) { moduleLoad(ctx, 'VCC', 'GND', 1000); analogOut(ctx, 'AOUT', 0.6 - 0.34 * (ctx.props.moisture / 100)); },
  info: (ctx) => `Moisture ${ctx.props.moisture} % → ${((0.6 - 0.34 * ctx.props.moisture / 100) * 100).toFixed(0)} % of VCC`,
  summary: (p) => `Soil moisture ${p.moisture} %`,
});

// ------------------------------------------------------------ comparator-style analog/digital sensor modules
function comparatorModule({ type, name, description, color, sensor, prop, label, range, outFn, doFn, doActiveLow = true, load = 2000, dynamic = false }) {
  const header = { kind: 'lead', bx: 32 - 2, by: 11 + 3.81, dir: 'y', pins: [['AO', 'AO (analog)'], ['GND', 'GND'], ['VCC', 'VCC'], ['DO', 'DO (digital)']] };
  return moduleDef({
    type, name, category: 'Sensors', description,
    spec: {
      w: 32, d: 22, color, lift: 2.5, headers: [header], holes: [[3, 18.5, 1.4], [3, 3.5, 1.4]],
      draw(Pt) { pads(Pt, header); header.pins.forEach(([id], i) => Pt.text(id, 27.6, header.by - i * P, 0.85, { align: 'right' })); Pt.text(label, 14, 1.8, 0.9); },
    },
    defaults: { [prop]: range.def, threshold: range.thr },
    inspector: [
      { key: prop, label: range.label, type: 'range', min: range.min, max: range.max, step: range.step },
      { key: 'threshold', label: 'DO threshold (trimpot)', type: 'range', min: range.min, max: range.max, step: range.step },
    ],
    build(k) {
      k.header(4, header.bx, header.by, { dir: 'y', pins: 'down' });
      sensor(k);
      comparatorBits(k, 16, 16);
      k.soic(8, 16, 7.5, ['LM393'], {});
      k.statusLed('PWR', 0xff4040, 23, 16, 1); k.statusLed('DO', 0x3dff6a, 23, 7, 1);
    },
    sim(ctx) {
      moduleLoad(ctx, 'VCC', 'GND', load);
      analogOut(ctx, 'AO', outFn(ctx.props[prop], ctx));
      const trip = doFn(ctx.props[prop], ctx.props.threshold);
      digitalOut(ctx, 'DO', doActiveLow ? !trip : trip);
    },
    visual(ctx, g) {
      const on = ctx.powered('VCC', 'GND', 2.5);
      setStatusLed(g, 'PWR', on ? 1 : 0);
      setStatusLed(g, 'DO', on && doFn(ctx.props[prop], ctx.props.threshold) ? 1 : 0);
    },
    reset(g) { setStatusLed(g, 'PWR', 0); setStatusLed(g, 'DO', 0); },
    summary: (p) => `${name.split(' ')[0]}: ${p[prop]}`,
    dynamic,
  });
}

const mq2 = comparatorModule({
  type: 'mq2-gas', name: 'Gas sensor MQ-2', color: BLUE, label: 'MQ-2', prop: 'ppm', load: 33,
  description: 'Smoke / LPG / methane sensor. AO rises with gas concentration; DO goes LOW above the trimpot threshold. The heater draws ~150 mA.',
  range: { label: 'Gas (ppm)', min: 100, max: 10000, step: 50, def: 300, thr: 2000 },
  outFn: (ppm) => 0.08 + 0.82 * Math.log10(ppm / 100) / 2,
  doFn: (v, thr) => v > thr,
  sensor(k) {
    k.cyl(9.6, 3, std(0x7a4b2e, 0.6), 14, 11, { segments: 40 });
    k.cyl(9.2, 10, KM.steel, 14, 11, { y0: k.T + 3, segments: 40 });
    k.geo(new THREE.CircleGeometry(8.6, 40).rotateX(-Math.PI / 2), std(0x9aa0a6, 0.6, 0.6), 14, 11, k.T + 13.05);
  },
});
const sound = comparatorModule({
  type: 'sound-ky038', name: 'Sound sensor KY-038', color: RED, label: 'KY-038', prop: 'level',
  description: 'Electret microphone with comparator. AO follows the loudness; DO goes HIGH when sound exceeds the threshold.',
  range: { label: 'Sound level (%)', min: 0, max: 100, step: 1, def: 10, thr: 60 },
  outFn: (lvl, ctx) => 0.5 + 0.45 * (lvl / 100) * Math.sin((ctx.t || 0) * 2.7),
  doFn: (v, thr) => v > thr, doActiveLow: false, dynamic: true,
  sensor(k) { k.cyl(4.9, 5.2, KM.black, 5, 11, { segments: 32 }); k.geo(new THREE.CircleGeometry(4.2, 32).rotateX(-Math.PI / 2), std(0x55595e, 0.8), 5, 11, k.T + 5.25); },
});
const flame = comparatorModule({
  type: 'flame-ky026', name: 'Flame sensor KY-026', color: BLACK, label: 'FLAME', prop: 'flame',
  description: 'IR photodiode tuned to 760–1100 nm (flame light). AO drops as the flame gets closer; DO goes LOW when a flame is detected.',
  range: { label: 'Flame intensity (%)', min: 0, max: 100, step: 1, def: 0, thr: 50 },
  outFn: (f) => 0.95 - 0.85 * (f / 100),
  doFn: (v, thr) => v > thr,
  sensor(k) { k.geo(new THREE.CapsuleGeometry(2.5, 3.5, 8, 24).rotateZ(Math.PI / 2), KM.black, -1.5, 11, k.T + 3.0); },
});

// ------------------------------------------------------------ small digital modules: hall, touch
function smallModule({ type, name, description, color, pins, prop, labelOn, labelOff, out, build, activeLow = true, interact = 'toggle' }) {
  const header = { kind: 'lead', bx: 18.5 - 2, by: 7.5 + P, dir: 'y', pins };
  return moduleDef({
    type, name, category: 'Sensors', description,
    spec: { w: 18.5, d: 15, color, lift: 2.5, headers: [header], draw(Pt) { pads(Pt, header); pins.forEach(([id], i) => Pt.text(id, 14.2, header.by - i * P, 0.8, { align: 'right' })); } },
    defaults: { [prop]: 0 }, interact, toggleProp: prop,
    inspector: interact === 'toggle' ? [{ key: prop, label: name.split(' ')[0], type: 'select', options: [{ value: 0, label: labelOff }, { value: 1, label: labelOn }] }] : [],
    build(k) { k.header(3, header.bx, header.by, { dir: 'y', pins: 'down' }); build(k); k.statusLed('LED', 0xff4040, 9, 2); },
    sim(ctx) {
      const active = interact === 'press' ? !!ctx.input.pressed : !!ctx.props[prop];
      moduleLoad(ctx, out.vcc, out.gnd, 5000);
      digitalOut(ctx, out.pin, activeLow ? !active : active, out.vcc, out.gnd);
    },
    visual(ctx, g) { const active = interact === 'press' ? !!ctx.input.pressed : !!ctx.props[prop]; setStatusLed(g, 'LED', ctx.powered(out.vcc, out.gnd, 2.5) && active ? 1 : 0); },
    reset(g) { setStatusLed(g, 'LED', 0); },
    info: (ctx) => ((interact === 'press' ? ctx.input.pressed : ctx.props[prop]) ? labelOn : labelOff),
    summary: () => name,
  });
}
const hall = smallModule({
  type: 'hall-ky003', name: 'Hall magnetic sensor KY-003', color: BLACK, prop: 'magnet', labelOn: 'Magnet near (OUT LOW)', labelOff: 'No magnet (OUT HIGH)',
  description: 'A3144 Hall-effect switch: S goes LOW when a magnet is near. Click it while running to bring a magnet close.',
  pins: [['S', 'Signal'], ['VCC', 'VCC (+)'], ['GND', 'GND (−)']], out: { pin: 'S', vcc: 'VCC', gnd: 'GND' },
  build(k) { k.geo(new THREE.CylinderGeometry(2, 2, 3, 24, 1, false, -Math.PI / 2, Math.PI).rotateY(Math.PI), KM.black, 3.5, 7.5, k.T + 1.5); k.smd('R', 9, 12, 0); },
});
const touch = smallModule({
  type: 'touch-ttp223', name: 'Touch sensor TTP223', color: '#c74a6a', prop: 'touch', labelOn: 'Touched (I/O HIGH)', labelOff: 'Not touched (I/O LOW)', activeLow: false, interact: 'press',
  description: 'Capacitive touch button: I/O goes HIGH while the pad is touched. Click and hold it while running.',
  pins: [['IO', 'I/O (output)'], ['VCC', 'VCC'], ['GND', 'GND']], out: { pin: 'IO', vcc: 'VCC', gnd: 'GND' },
  build(k) {
    k.decal(9, 9, (ctx, w, h) => { ctx.strokeStyle = '#f2d9df'; ctx.lineWidth = w * 0.06; ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.42, 0, Math.PI * 2); ctx.stroke(); text(ctx, 'TOUCH', w / 2, h / 2, h * 0.16, { color: '#f2d9df' }); }, 6.5, 7.5, k.T, { key: 'ttp223-pad' });
    k.soic(6, 11, 4, ['223'], { pitch: 0.95, w: 1.6 });
  },
});

// ------------------------------------------------------------ joystick KY-023
const joyHeader = { kind: 'lead', bx: 34 - 2, by: 13 + 2 * P, dir: 'y', pins: [['GND', 'GND'], ['VCC', '+5V'], ['VRX', 'VRx'], ['VRY', 'VRy'], ['SW', 'SW (button)']] };
const joystick = moduleDef({
  type: 'joystick-ky023', name: 'Joystick module KY-023', category: 'Inputs',
  description: 'Two 10 kΩ pots (X, Y) and a push switch. VRx/VRy rest at mid-supply; SW connects to GND when the stick is pressed (use INPUT_PULLUP).',
  spec: { w: 34, d: 26, color: BLACK, lift: 2.5, headers: [joyHeader], holes: [[3, 3, 1.4], [3, 23, 1.4], [27, 3, 1.4], [27, 23, 1.4]], draw(Pt) { pads(Pt, joyHeader); joyHeader.pins.forEach(([id], i) => Pt.text(id, 29.6, joyHeader.by - i * P, 0.8, { align: 'right' })); } },
  defaults: { x: 0, y: 0 }, interact: 'press',
  inspector: [{ key: 'x', label: 'X axis', type: 'range', min: -1, max: 1, step: 0.01 }, { key: 'y', label: 'Y axis', type: 'range', min: -1, max: 1, step: 0.01 }],
  build(k) {
    k.header(5, joyHeader.bx, joyHeader.by, { dir: 'y', pins: 'down' });
    k.box(16, 8.5, 16, KM.dark, 14, 13, { round: 0.8 });
    k.box(5, 4, 5, std(0x3f78c8, 0.45), 14, 3, { round: 0.3 });
    k.box(5, 4, 5, std(0x3f78c8, 0.45), 24, 13, { round: 0.3 });
    return (g) => {
      const stick = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 6, 16), KM.dark);
      shaft.position.y = 3;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(8, 9, 4.5, 32), std(0x2b2d31, 0.7));
      cap.position.y = 7.5;
      const dish = new THREE.Mesh(new THREE.SphereGeometry(7.5, 32, 10, 0, Math.PI * 2, 0, 0.5), std(0x3a3d41, 0.6));
      dish.position.y = 3;
      stick.add(shaft, cap, dish);
      stick.position.set(14 - 17, 2.5 + 1.6 + 8.5, -(13 - 13));
      g.add(stick);
      g.userData.stick = stick;
    };
  },
  update(g, props) {
    const s = g.userData.stick;
    if (s) { s.rotation.z = -props.x * 0.4; s.rotation.x = -props.y * 0.4; }
  },
  setPressed(g, down) { if (g.userData.stick) g.userData.stick.position.y = 2.5 + 1.6 + 8.5 - (down ? 0.8 : 0); },
  sim(ctx) {
    const n = ctx.n;
    for (const [pin, val] of [['VRX', ctx.props.x], ['VRY', ctx.props.y]]) {
      const pos = (val + 1) / 2;
      ctx.add({ type: 'R', a: n('VCC'), b: n(pin), r: 10000 * (1 - pos) + 1 }, `${pin}a`);
      ctx.add({ type: 'R', a: n(pin), b: n('GND'), r: 10000 * pos + 1 }, `${pin}b`);
    }
    ctx.add({ type: 'R', a: n('SW'), b: n('GND'), r: ctx.input.pressed ? 0.1 : 1e9 }, 'SW');
  },
  info: (ctx) => `X ${ctx.props.x.toFixed(2)} · Y ${ctx.props.y.toFixed(2)} · ${ctx.input.pressed ? 'pressed' : 'released'}`,
  summary: (p) => `Joystick (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`,
});

// ------------------------------------------------------------ rotary encoder KY-040
const encHeader = { kind: 'lead', bx: 26 - 2, by: 9.5 + 2 * P, dir: 'y', pins: [['CLK', 'CLK (A)'], ['DT', 'DT (B)'], ['SW', 'SW (button)'], ['VCC', '+'], ['GND', 'GND']] };
const encoder = moduleDef({
  type: 'encoder-ky040', name: 'Rotary encoder KY-040', category: 'Inputs',
  description: 'Quadrature encoder (20 detents per turn) with push switch and 10 kΩ pull-ups. Drag the knob while running; watch CLK/DT change.',
  spec: { w: 26, d: 19, color: BLACK, lift: 2.5, headers: [encHeader], draw(Pt) { pads(Pt, encHeader); encHeader.pins.forEach(([id], i) => Pt.text(id, 21.6, encHeader.by - i * P, 0.8, { align: 'right' })); } },
  defaults: { position: 0, pressed: 0 }, interact: 'knob',
  inspector: [{ key: 'position', label: 'Knob (turns)', type: 'range', min: 0, max: 1, step: 0.0125 }, { key: 'pressed', label: 'Push switch', type: 'select', options: [{ value: 0, label: 'Released' }, { value: 1, label: 'Pressed' }] }],
  build(k) {
    k.header(5, encHeader.bx, encHeader.by, { dir: 'y', pins: 'down' });
    k.box(12.4, 6.5, 13.2, KM.steel, 10, 9.5, { round: 0.3 });
    k.cyl(3.6, 5, KM.steel, 10, 9.5, { y0: k.T + 6.5 });
    return (g) => {
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 12, 24), std(0xbfc3c8, 0.35, 0.8));
      const flat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 9, 0.6), KM.dark);
      flat.position.set(0, 1.5, 2.8);
      const knobG = new THREE.Group();
      knobG.add(knob, flat);
      knobG.position.set(10 - 13, 2.5 + 1.6 + 11.5 + 6, 0);
      g.add(knobG);
      g.userData.knob = knobG;
    };
  },
  update(g, props) { if (g.userData.knob) g.userData.knob.rotation.y = -props.position * Math.PI * 2; },
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 2.5)) return;
    const step = Math.round(ctx.props.position * 80);       // 20 detents = 80 quadrature edges per turn
    const [a, b] = [[0, 0], [1, 0], [1, 1], [0, 1]][((step % 4) + 4) % 4];
    const vcc = ctx.vd('VCC', 'GND');
    ctx.add({ type: 'V', a: ctx.n('CLK'), b: ctx.n('GND'), v: a ? vcc : 0, r: 10000 }, 'CLK');
    ctx.add({ type: 'V', a: ctx.n('DT'), b: ctx.n('GND'), v: b ? vcc : 0, r: 10000 }, 'DT');
    ctx.add({ type: 'V', a: ctx.n('SW'), b: ctx.n('GND'), v: ctx.props.pressed ? 0 : vcc, r: 10000 }, 'SW');
  },
  info: (ctx) => `Detent ${Math.round(ctx.props.position * 20)} of 20`,
  summary: (p) => `Encoder at detent ${Math.round(p.position * 20)}`,
});

// ------------------------------------------------------------ 3D-only modules (no library yet)
const mpuHeader = { kind: 'lead', bx: 21 / 2 - 3.5 * P, by: 13.5, dir: 'x', pins: [['VCC', 'VCC'], ['GND', 'GND'], ['SCL', 'SCL'], ['SDA', 'SDA'], ['XDA', 'XDA'], ['XCL', 'XCL'], ['AD0', 'AD0'], ['INT', 'INT']] };
const mpu6050 = moduleDef({
  type: 'mpu6050', name: 'Accelerometer + gyro MPU-6050', category: 'Sensors',
  description: 'GY-521 board: 3-axis accelerometer + gyroscope over I2C (0x68). Use Adafruit_MPU6050: mpu.begin(); mpu.getEvent(&a, &g, &temp); a.acceleration.x … Tilt it with the sliders in Properties.',
  spec: { w: 21, d: 16, color: BLUE, lift: 2.5, headers: [mpuHeader], holes: [[2.5, 2.5, 1.5], [18.5, 2.5, 1.5]], draw(Pt) { pads(Pt, mpuHeader); pinLabels(Pt, mpuHeader, { side: -1, size: 0.75 }); Pt.text('GY-521', 10.5, 3, 0.9); } },
  defaults: { roll: 0, pitch: 0, gx: 0, gy: 0, gz: 0, celsius: 24 },
  inspector: [
    { key: 'roll', label: 'Roll (°)', type: 'range', min: -90, max: 90, step: 1 },
    { key: 'pitch', label: 'Pitch (°)', type: 'range', min: -90, max: 90, step: 1 },
    { key: 'gz', label: 'Rotation rate Z (°/s)', type: 'range', min: -250, max: 250, step: 1 },
    { key: 'celsius', label: 'Chip temperature (°C)', type: 'range', min: -20, max: 60, step: 0.5 },
  ],
  build(k) { k.header(8, mpuHeader.bx, mpuHeader.by, { pins: 'down' }); k.quad(4, 10.5, 7.2, ['MPU6050'], { h: 0.9 }); k.soic(4, 4, 7, ['662K'], {}); },
  sim(ctx) { moduleLoad(ctx, 'VCC', 'GND', 1000); },
  info: (ctx) => `Roll ${ctx.props.roll}° · pitch ${ctx.props.pitch}° · ${ctx.props.celsius} °C`,
  summary: (p) => `Roll ${p.roll}°, pitch ${p.pitch}°`,
});
const rfidHeader = { kind: 'terminal', bx: 40 / 2 - 3.5 * P, by: 2.5, dir: 'x', pins: [['SDA', 'SDA (SS)'], ['SCK', 'SCK'], ['MOSI', 'MOSI'], ['MISO', 'MISO'], ['IRQ', 'IRQ'], ['GND', 'GND'], ['RST', 'RST'], ['3V3', '3.3V']] };
const rc522 = moduleDef({
  type: 'rfid-rc522', name: 'RFID reader RC522', category: 'Sensors', simulated: false,
  description: '13.56 MHz RFID/NFC reader (SPI). Shown in 3D; reading tags is not simulated yet.',
  spec: {
    w: 40, d: 60, color: BLUE, headers: [rfidHeader], holes: [[3, 57, 1.5], [37, 57, 1.5], [3, 18, 1.5], [37, 18, 1.5]],
    draw(Pt) {
      pads(Pt, rfidHeader); pinLabels(Pt, rfidHeader, { side: 1, size: 0.85 });
      for (let i = 0; i < 4; i++) { const m = 3 + i * 1.6; Pt.rect(6 + m, 24 + m, 28 - 2 * m, 30 - 2 * m, { stroke: '#d6b35c', width: 0.6 }); }
    },
  },
  build(k) { k.header(8, rfidHeader.bx, rfidHeader.by, { pins: 'up' }); k.quad(5, 20, 12, ['RC522'], { legs: 8 }); k.smd('X', 30, 12, 1); },
});

export const SENSORS = [hcsr04, dht11, dht22, pir, irObstacle, soil, mq2, sound, flame, hall, touch, mpu6050, rc522];
export const INPUT_MODULES = [joystick, encoder];
export { comparatorModule, smallModule, digitalOut, analogOut, comparatorBits };
