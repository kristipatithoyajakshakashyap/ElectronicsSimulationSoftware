// Remaining industry-standard parts: wire-to-board connectors (JST PH / SH / GH, Molex KK / Micro-Fit, Qwiic),
// battery power connectors, D-sub / BNC / FFC breakouts, fuse holder and ferrite beads; rotary / key / keyboard /
// foot / thumbwheel switches; round TFT, TFT shield, Nextion, bare 8×8 matrix, alphanumeric and VFD displays;
// encoder gear motors, linear actuator, vibration motor, ESC, chassis kits; bare solid-state relays,
// transformers; SMD parts on breadboard adapter boards.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { canvasTexture, redraw } from '../../render/textures.ts';
import { KM } from '../kit/kit.js';
import { ledElement } from '../sim-helpers.js';
import { cable } from './motors.js';
import { brk } from './modkit.js';
import { P, INSERT, NICKEL, marking, memo, axial, axialPins } from './packages.js';
import { switchPart, leaded, loose, lead, term, glowMat, legs, group, std, fresh } from './io2.js';

const GOLD = std(0xd9b45a, 0.28, 0.95);
const range = (n, f) => [...Array(n)].map((_, i) => f(i));

// =================================================================== CONNECTORS
// Wire-to-board headers. Fine-pitch housings sit on a small adapter so the legs land on the 2.54 mm grid;
// the top contacts are mating terminals for jumper wires.
const WTB = {
  'jst-ph': { name: 'JST PH', pitch: 2.0, color: 0xf1ede0, h: 6, n: [2, 3, 4, 5, 6, 7, 8], use: 'LiPo batteries, small fans and sensors' },
  'jst-gh': { name: 'JST GH', pitch: 1.25, color: 0xf1ede0, h: 4.25, n: [2, 3, 4, 5, 6, 7, 8], use: 'drone flight controllers, Pixhawk peripherals' },
  'jst-sh': { name: 'JST SH', pitch: 1.0, color: 0xf1ede0, h: 4.25, n: [2, 3, 4, 5, 6, 7, 8, 10], use: 'Qwiic / STEMMA QT I2C, small cameras' },
  'molex-kk': { name: 'Molex KK 254', pitch: 2.54, color: 0xf1ede0, h: 8.5, n: [2, 3, 4, 5, 6, 7, 8, 10, 12], use: 'PC fans, boards and appliances' },
  'molex-microfit': { name: 'Molex Micro-Fit 3.0', pitch: 3.0, color: 0x1f2124, h: 9.5, n: [2, 3, 4, 5, 6, 8, 10, 12], use: 'power distribution (5 A per contact)' },
};
const wtbModel = memo((key) => {
  const [kind, nS] = key.split('|');
  const { pitch, color, h } = WTB[kind];
  const n = Number(nS), len = (n - 1) * pitch + pitch + 2, span = (n - 1) * P;
  const b = new MeshBuilder();
  const adapter = pitch !== P;
  const y0 = adapter ? 1.6 : 0;
  if (adapter) b.add(new RoundedBoxGeometry(Math.max(len, span + 2.5) + 1, 1.6, 7, 2, 0.3), std(0x1d3a8a, 0.45), mat(0, 0.8, 0));
  const wall = std(color, 0.55);
  b.add(new RoundedBoxGeometry(len, h, pitch * 2 + 1.2, 2, 0.25), wall, mat(0, y0 + h / 2, 0));
  b.add(new THREE.BoxGeometry(len - 1.2, h - 0.6, pitch * 2 - 0.4), std(0x2a2b2e, 0.8), mat(0, y0 + h / 2 + 0.35, 0.15));
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * pitch;
    b.box(Math.min(0.64, pitch * 0.45), h - 1, Math.min(0.64, pitch * 0.45), GOLD, mat(x, y0 + h / 2, 0.15));
    const lx = (i - (n - 1) / 2) * P;
    b.box(0.64, INSERT + y0, 0.64, GOLD, mat(lx, (y0 - INSERT) / 2, 0));
  }
  return group(b, kind);
});
const CONNECTORS = [];
for (const [kind, c] of Object.entries(WTB)) for (const n of c.n) {
  const pins = range(n, (i) => [lead(`${i + 1}`, `Pin ${i + 1}`, (i - (n - 1) / 2) * P), term(`T${i + 1}`, `Pin ${i + 1} (mating)`, (i - (n - 1) / 2) * c.pitch, (c.pitch !== P ? 1.6 : 0) + c.h - 0.5, 0.15)]).flat();
  CONNECTORS.push(leaded({
    type: `${kind}-${n}`, name: `${c.name} connector ${n}-pin (${c.pitch} mm)`, category: 'Connectors', pins,
    description: `${c.name} ${n}-pin vertical header (${c.pitch} mm pitch) for ${c.use}.${c.pitch !== P ? ' Mounted on a breadboard adapter with 2.54 mm legs.' : ''}`,
    groups: () => range(n, (i) => [`${i + 1}`, `T${i + 1}`]), summary: () => `${c.name} ${n}-pin`, build: () => wtbModel(`${kind}|${n}`),
  }));
}
CONNECTORS.push(brk({
  type: 'qwiic-adapter', name: 'Qwiic / STEMMA QT adapter (JST SH 4-pin to header)', category: 'Connectors', pins: 'GND VCC=3V3 SDA SCL', w: 18, d: 15, color: 'red', title: 'Qwiic',
  description: 'Breaks a Qwiic / STEMMA QT 4-pin JST SH I2C cable out to 2.54 mm pins (black GND, red 3.3 V, blue SDA, yellow SCL).', pwrLed: false,
  deco: [['box', 5, 10, 5.5, 4.2, 3, 0xf1ede0], ['box', 13, 10, 5.5, 4.2, 3, 0xf1ede0]], sim: () => {},
}));

// Battery / power connectors: XT30 / XT60 / XT90 / Deans / EC5 / Anderson. Two contacts; the board side has
// solder legs, the mating side is a pair of terminals.
const PWR = { XT30: [10, 5, 0xf2c21b], XT60: [15.5, 8, 0xf2c21b], XT90: [21, 10.5, 0xf2c21b], Deans: [14, 7, 0xd42a2a], EC5: [20, 9, 0x2f6ff0], Anderson: [16, 8, 0xd42a2a] };
const pwrModel = memo((kind) => {
  const [W, D, color] = PWR[kind];
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(W, 12, D, 2, kind === 'Anderson' ? 0.6 : 1.4), std(color, 0.45), mat(0, 6, 0));
  for (const x of [-W / 4, W / 4]) b.cylinder(Math.min(2.2, D * 0.22), Math.min(2.2, D * 0.22), 0.4, GOLD, mat(x, 12.05, 0), 20);
  legs(b, [[-2 * P, 0], [2 * P, 0]], 0.6);
  return group(b, 'pwrconn');
});
CONNECTORS.push(leaded({
  type: 'power-connector', name: 'Battery power connector (XT30 / XT60 / XT90 / Deans / EC5 / Anderson)', category: 'Connectors',
  pins: [lead('+', '+ (board)', -2 * P), lead('-', '− (board)', 2 * P), term('T+', '+ (mating)', -2.6, 12, 0), term('T-', '− (mating)', 2.6, 12, 0)],
  description: 'High-current battery connectors for LiPo packs, ESCs and chargers. XT30 15 A, XT60 30 A, XT90 45 A, Deans 50 A, EC5 60 A, Anderson PowerPole 30–45 A.',
  groups: () => [['+', 'T+'], ['-', 'T-']], defaults: { kind: 'XT60' }, modelProps: ['kind'],
  variants: Object.keys(PWR).flatMap((kind) => ['male', 'female'].map((g) => ({ id: `${kind}-${g}`, name: `${kind} ${g} PCB connector`, props: { kind } }))),
  summary: (p) => `${p.kind} connector`, build: (p) => pwrModel(p.kind),
}));
const dsub = (n, rows) => brk({
  type: `dsub-db${n}-breakout`, name: `D-sub DB${n} breakout (${rows}-row, to header)`, category: 'Connectors', pins: range(n, (i) => `P${i + 1}=${i + 1}`).join(' '),
  w: Math.max(n * P + 4, 40), d: 22, color: 'green', title: `DB${n}`, pwrLed: false, sim: () => {},
  description: `D-subminiature DB${n} connector broken out pin-for-pin (${n === 9 ? 'RS-232 serial, CAN' : n === 15 ? 'VGA / game port' : 'parallel port'}).`,
  deco: [['box', Math.max(n * P + 4, 40) / 2, 13, { 9: 31, 15: 39, 25: 53 }[n] * 0.6, 8, 8, 'steel'], ['box', Math.max(n * P + 4, 40) / 2, 13, { 9: 17, 15: 25, 25: 39 }[n] * 0.6, 5, 9, 'black']],
});
CONNECTORS.push(dsub(9, 2), dsub(15, 2), dsub(25, 2));
CONNECTORS.push(brk({
  type: 'bnc-breakout', name: 'BNC jack breakout (50 Ω)', category: 'Connectors', pins: 'SIG GND', w: 16, d: 20, color: 'black', title: 'BNC', pwrLed: false, sim: () => {},
  description: 'PCB BNC jack for oscilloscope probes and RF test: centre pin to SIG, shell to GND.', deco: [['cyl', 8, 12, 5, 14, 'steel']],
}));
for (const n of [6, 8, 10, 12, 16, 20, 24, 30, 40]) {
  CONNECTORS.push(brk({
    type: `ffc-${n}`, name: `FFC / FPC adapter ${n}-pin (0.5 / 1.0 mm to 2.54 mm)`, category: 'Connectors', pins: range(n, (i) => `${i + 1}`).join(' '),
    w: n * P + 2, d: 14, color: 'green', title: `FPC ${n}P`, pwrLed: false, sim: () => {},
    description: `ZIF connector for ${n}-way flat flex cables (camera, display and keyboard ribbons), each contact broken out to a 2.54 mm pin.`,
    variants: [0.5, 1.0].map((pitch) => ({ id: `FPC-${n}P-${pitch}`, name: `FFC ${n}-pin ${pitch} mm adapter`, props: {} })),
    deco: [['box', (n * P + 2) / 2, 9, n * 0.75 + 3, 4, 2, 0xf1ede0], ['box', (n * P + 2) / 2, 10.5, n * 0.75 + 3, 1.4, 2.3, 'black']],
  }));
}
// Fuse holder (5×20 mm glass fuse on PCB clips) and ferrite beads.
const fuseModel = memo((rating) => {
  const b = new MeshBuilder();
  for (const x of [-7.5, 7.5]) b.box(4, 6, 6, KM.steel, mat(x, 3.5, 0));
  b.add(new THREE.CylinderGeometry(2.6, 2.6, 13, 24).rotateZ(Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 0.85, roughness: 0.05, transparent: true, opacity: 0.55 }), mat(0, 5, 0));
  for (const x of [-8.5, 8.5]) b.add(new THREE.CylinderGeometry(2.7, 2.7, 4.5, 24).rotateZ(Math.PI / 2), KM.steel, mat(x, 5, 0));
  b.add(new THREE.CylinderGeometry(0.15, 0.15, 13, 6).rotateZ(Math.PI / 2), KM.steel, mat(0, 5, 0));
  legs(b, [[-4 * P, 0], [4 * P, 0]], 0.5);
  const g = group(b, 'fuse');
  const lab = marking(8, 2.4, [`T${rating}A 250V`], {});
  lab.rotation.x = -Math.PI / 2; lab.position.set(0, 7.65, 0);
  g.add(lab);
  return g;
});
CONNECTORS.push(leaded({
  type: 'fuse-holder-5x20', name: 'Fuse holder 5×20 mm with glass fuse', category: 'Power',
  pins: [lead('1', 'Clip 1', -4 * P), lead('2', 'Clip 2', 4 * P)],
  description: 'PCB fuse clips with a 5 × 20 mm glass fuse. It conducts until the current exceeds its rating for a moment, then blows open (reset it in Properties).',
  defaults: { amps: 1, blown: 0 }, modelProps: ['amps'],
  inspector: [{ key: 'blown', label: 'State', type: 'select', options: [{ value: 0, label: 'Good' }, { value: 1, label: 'Blown' }] }],
  variants: [0.1, 0.25, 0.5, 1, 1.6, 2, 3.15, 5, 10].flatMap((amps) => ['F', 'T'].map((s) => ({ id: `5x20-${s}${amps}A`, name: `${s}${amps} A ${s === 'F' ? 'fast' : 'slow'}-blow 5×20 fuse`, props: { amps } }))),
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.props.blown || ctx.state.blown ? 1e9 : 0.05 }, 'F'); },
  visual(ctx) { if (!ctx.state.blown && Math.abs(ctx.current('F')) > ctx.props.amps * 2) { ctx.state.blown = true; ctx.warn('fuse', `${ctx.name} blew: ${Math.abs(ctx.current('F')).toFixed(2)} A through a ${ctx.props.amps} A fuse.`); ctx.sim.invalidate(); } },
  info: (ctx) => (ctx.props.blown || ctx.state.blown ? 'Blown (open)' : `${Math.abs(ctx.current('F')).toFixed(3)} A`), summary: (p) => `${p.amps} A fuse`, build: (p) => fuseModel(String(p.amps)),
}));
CONNECTORS.push(leaded({
  type: 'ferrite-bead', name: 'Ferrite bead (axial)', category: 'Passives', pins: axialPins(['1', '2'], { 1: 'Lead 1', 2: 'Lead 2' }),
  description: 'Through-hole ferrite bead: passes DC (almost 0 Ω) and soaks up high-frequency noise on supply and signal lines.',
  defaults: { z: 600 }, variants: [60, 120, 220, 600, 1000].map((z) => ({ id: `FB-${z}R`, name: `Ferrite bead ${z} Ω @ 100 MHz`, props: { z } })),
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: 0.05 }, 'FB'); }, summary: (p) => `Ferrite bead ${p.z} Ω`, build: () => axial('DO-41|0x3a3b3f|0x3a3b3f|0|4'),
}));

// =================================================================== INPUTS
const rotModel = memo((key) => {
  const [pS, tS] = key.split('|');
  const poles = Number(pS), throws = Number(tS);
  const b = new MeshBuilder();
  b.cylinder(12, 12, 10, std(0x1d1e20, 0.5), mat(0, 6, 0), 40);
  b.cylinder(4.5, 4.5, 8, KM.steel, mat(0, 15, 0), 24);
  const n = poles * (throws + 1);
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; b.add(leadGeometry([[10 * Math.cos(a), 1.5, 10 * Math.sin(a)], [rotPin(i, n)[0], 0.5, rotPin(i, n)[1]], [rotPin(i, n)[0], -INSERT, rotPin(i, n)[1]]], 0.35, 0.3), NICKEL); }
  const g = group(b, 'rotary');
  const knob = new THREE.Group();
  const k = new THREE.Mesh(new THREE.CylinderGeometry(7, 8, 12, 32), std(0x2a2b2e, 0.45));
  const line = new THREE.Mesh(new THREE.BoxGeometry(1, 0.4, 6), KM.white);
  line.position.set(0, 6.1, 3.5);
  knob.add(k, line);
  knob.position.y = 25;
  knob.name = 'knob';
  g.add(knob);
  return g;
});
// Rotary-switch legs land on a 6 × N grid around the body (two rows like a DIP), in contact order.
function rotPin(i, n) { const half = Math.ceil(n / 2); return i < half ? [(i - (half - 1) / 2) * P, 5 * P] : [((n - 1 - i) - (half - 1) / 2) * P, -5 * P]; }
const INPUTS = [];
for (const [poles, throws] of [[1, 12], [2, 6], [3, 4], [4, 3]]) {
  const n = poles * (throws + 1);
  const ids = range(poles, (p) => [`C${p + 1}`, ...range(throws, (t) => `P${p + 1}T${t + 1}`)]).flat();
  INPUTS.push(leaded({
    type: `rotary-switch-${poles}p${throws}t`, name: `Rotary switch ${poles}P${throws}T`, category: 'Inputs',
    pins: ids.map((id, i) => { const [x, z] = rotPin(i, n); return lead(id, id.startsWith('C') ? `Pole ${id[1]} common` : `Pole ${id[1]} position ${id.slice(3)}`, x, z); }),
    description: `${poles}-pole ${throws}-position rotary switch: each common Cp connects to its position ${throws > 1 ? '1…' + throws : ''} selected by the knob (mode selectors, band switches). Click to step.`,
    defaults: { pos: 0 }, interact: 'toggle', toggleProp: 'pos', toggleCount: throws,
    inspector: [{ key: 'pos', label: 'Position', type: 'select', options: range(throws, (t) => ({ value: t, label: `${t + 1}` })) }],
    sim(ctx) { for (let p = 1; p <= poles; p++) for (let t = 1; t <= throws; t++) ctx.add({ type: 'R', a: ctx.n(`C${p}`), b: ctx.n(`P${p}T${t}`), r: (ctx.props.pos % throws) === t - 1 ? 0.05 : 1e9 }, `S${p}${t}`); },
    info: (ctx) => `Position ${(ctx.props.pos % throws) + 1}`, summary: (p) => `${poles}P${throws}T at ${(p.pos % throws) + 1}`,
    build(p) { const g = rotModel(`${poles}|${throws}`); g.getObjectByName('knob').rotation.y = -((p.pos % throws) / throws) * Math.PI * 1.5; return g; },
    update(g, p) { g.getObjectByName('knob').rotation.y = -((p.pos % throws) / throws) * Math.PI * 1.5; },
  }));
}
INPUTS.push(switchPart({ type: 'key-switch', name: 'Key switch (lock, 2-position)', kind: 'toggle', poles: 1, throws: 1, description: 'Panel key-lock switch: ON only with the key turned (machine enable, alarm arm).' }));
const mxModel = memo((color) => {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(14, 5, 14, 2, 0.6), std(0x1d1e20, 0.55), mat(0, 2.5, 0));
  b.add(new RoundedBoxGeometry(13, 6, 13, 2, 1.2), std(0x2a2b2e, 0.45), mat(0, 7.5, 0));
  b.box(4, 3.6, 1.2, std(Number(color), 0.4), mat(0, 12.3, 0));
  b.box(1.2, 3.6, 4, std(Number(color), 0.4), mat(0, 12.3, 0));
  legs(b, [[-P, -P], [P * 1.5, 0]], 0.4);
  return group(b, 'mx');
});
const MX = { red: [0xd42a2a, 'linear 45 g'], brown: [0x7a4a24, 'tactile 55 g'], blue: [0x2f6ff0, 'clicky 60 g'], black: [0x1d1e20, 'linear 60 g'], silver: [0xc9cdd2, 'speed linear 45 g'], clear: [0xeeeeee, 'tactile 65 g'] };
INPUTS.push(leaded({
  type: 'keyboard-switch-mx', name: 'Mechanical keyboard switch (MX style)', category: 'Inputs', interact: 'press',
  pins: [lead('1', 'Pin 1', -P, -P), lead('2', 'Pin 2', P * 1.5, 0)],
  description: 'Cherry MX-compatible key switch for custom keyboards and macro pads: pressing connects pin 1 to pin 2.',
  defaults: { color: 'red' }, modelProps: ['color'],
  variants: Object.entries(MX).flatMap(([c, [, feel]]) => ['Cherry MX', 'Gateron', 'Kailh'].map((brand) => ({ id: `${brand}-${c}`, name: `${brand} ${c} (${feel})`, props: { color: c } }))),
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.input.pressed ? 0.05 : 1e9 }, 'SW'); },
  info: (ctx) => (ctx.input.pressed ? 'Pressed' : 'Released'), summary: (p) => `MX ${p.color} switch`, build: (p) => mxModel(String(MX[p.color][0])),
}));
INPUTS.push(loose({
  type: 'foot-switch', name: 'Foot switch (pedal, momentary)', category: 'Inputs', interact: 'press',
  pins: [term('COM', 'COM', -40, 1.2, 3), term('NO', 'NO', -40, 1.2, 0), term('NC', 'NC', -40, 1.2, -3)],
  description: 'Metal foot pedal with a snap-action switch: COM–NC at rest, COM–NO while pressed (sewing machines, hands-free triggers).',
  sim(ctx) { const on = !!ctx.input.pressed; ctx.add({ type: 'R', a: ctx.n('COM'), b: ctx.n('NO'), r: on ? 0.05 : 1e9 }, 'NO'); ctx.add({ type: 'R', a: ctx.n('COM'), b: ctx.n('NC'), r: on ? 1e9 : 0.05 }, 'NC'); },
  info: (ctx) => (ctx.input.pressed ? 'Pressed' : 'Released'), summary: () => 'Foot switch',
  build: () => memo(() => {
    const b = new MeshBuilder();
    b.add(new RoundedBoxGeometry(40, 8, 70, 2, 3), std(0x2a2b2e, 0.4, 0.5), mat(10, 4, 0));
    b.add(new RoundedBoxGeometry(36, 4, 60, 2, 2), std(0xc8302c, 0.45), mat(10, 10, 2, 0.08, 0, 0));
    const g = group(b, 'foot');
    [0xd42a2a, 0x1e1e20, 0x2f6ff0].forEach((c, i) => g.add(cable([[-10, 4, (1 - i) * 3], [-25, 2, (1 - i) * 3], [-40, 1.2, (1 - i) * 3]], c, 0.5)));
    return g;
  })('f'),
}));
INPUTS.push(leaded({
  type: 'thumbwheel-bcd', name: 'Thumbwheel switch (BCD, 0–9)', category: 'Inputs',
  pins: [lead('C', 'Common', -2 * P), lead('1', 'Bit 1', -P), lead('2', 'Bit 2', 0), lead('4', 'Bit 4', P), lead('8', 'Bit 8', 2 * P)],
  description: 'Push-wheel digit selector: the shown digit is output in BCD — each bit pin connects to Common when its bit is 1. Use pull-ups and read 4 pins.',
  defaults: { digit: 0 }, interact: 'toggle', toggleProp: 'digit', toggleCount: 10,
  inspector: [{ key: 'digit', label: 'Digit', type: 'select', options: range(10, (d) => ({ value: d, label: String(d) })) }],
  sim(ctx) { const d = ctx.props.digit % 10; for (const bit of [1, 2, 4, 8]) ctx.add({ type: 'R', a: ctx.n('C'), b: ctx.n(String(bit)), r: d & bit ? 0.05 : 1e9 }, `B${bit}`); },
  info: (ctx) => `Digit ${ctx.props.digit % 10}`, summary: (p) => `Thumbwheel ${p.digit % 10}`,
  build(p) {
    const b = new MeshBuilder();
    b.add(new RoundedBoxGeometry(10, 24, 18, 2, 0.6), std(0x1d1e20, 0.5), mat(0, 12, 0));
    legs(b, [-2, -1, 0, 1, 2].map((i) => [i * P, 0]), 0.3);
    const g = group(b, 'thumb');
    const tex = canvasTexture(64, 96, (c, w, h) => { c.fillStyle = '#f2f2ee'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.font = 'bold 70px sans-serif'; c.textAlign = 'center'; c.fillText(String(p.digit % 10), w / 2, h * 0.75); });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(6, 9), new THREE.MeshStandardMaterial({ map: tex }));
    face.position.set(0, 15, 9.02);
    face.name = 'face';
    g.add(face);
    return g;
  },
  update(g, p) { const f = g.getObjectByName('face'); if (f) redraw(f.material.map, (c, w, h) => { c.fillStyle = '#f2f2ee'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.font = 'bold 70px sans-serif'; c.textAlign = 'center'; c.fillText(String(p.digit % 10), w / 2, h * 0.75); }); },
}));

// =================================================================== DISPLAYS
const panel = (o) => brk({ category: 'Displays', pwrLed: false, title: '', ...o });
const DISPLAYS = [
  panel({ type: 'tft-gc9a01-128', name: 'Round IPS 1.28" 240x240 (GC9A01, SPI)', pins: 'VCC GND DIN CLK CS DC RST BL', w: 36, d: 42, color: 'blue',
    description: 'Circular colour display for watch faces and gauges (TFT_eSPI / Adafruit_GC9A01A).', deco: [['cyl', 18, 23, 17, 1.6, 'black'], ['cyl', 18, 23, 16, 1.7, 'glass']] }),
  panel({ type: 'tft-ili9486-35-shield', name: 'TFT 3.5" 320x480 Uno shield (ILI9486, 8-bit)', pins: 'LCD_RST LCD_CS LCD_RS LCD_WR LCD_RD GND 5V 3V3 LCD_D0 LCD_D1 LCD_D2 LCD_D3 LCD_D4 LCD_D5 LCD_D6 LCD_D7 SD_SS SD_DI SD_DO SD_SCK', w: 86, d: 56, color: 'red',
    description: '3.5" parallel colour TFT made to sit on an Arduino Uno / Mega (MCUFRIEND_kbv). Pins are the shield signals: LCD_D0–D7 go to D8, D9, D2–D7; control lines to A0–A4.', deco: [['screen', 43, 30, 74, 50]] }),
  panel({ type: 'nextion-hmi', name: 'Nextion HMI touch display (UART)', pins: '5V TX RX GND', w: 70, d: 52, color: 'black',
    description: 'Smart touch screen with its own processor: pages are designed in the Nextion Editor and talk to the board over serial (TX to RX).',
    variants: [['NX3224T024', '2.4"'], ['NX3224T028', '2.8"'], ['NX4024T032', '3.2"'], ['NX4832T035', '3.5"'], ['NX4827T043', '4.3"'], ['NX8048T050', '5.0"'], ['NX8048T070', '7.0"'], ['NX4832K035', '3.5" Enhanced'], ['NX8048P070', '7.0" Intelligent']].map(([id, s]) => ({ id, name: `Nextion ${id} ${s}`, props: {} })),
    deco: [['screen', 35, 28, 62, 44]] }),
  panel({ type: 'alnum-ht16k33-4', name: '14-segment alphanumeric 4-char (HT16K33, I2C)', pins: 'VCC GND SDA SCL', w: 52, d: 26, color: 'black',
    description: 'Four 14-segment characters on an I2C backpack (Adafruit_LEDBackpack, address 0x70–0x77): shows letters and numbers.',
    variants: ['red', 'green', 'blue', 'yellow', 'white', 'amber'].flatMap((c) => ['0.54"', '0.56"'].map((s) => ({ id: `ALNUM-${c}-${s}`, name: `Quad alphanumeric ${s} ${c}`, props: {} }))),
    deco: [['box', 26, 14, 50, 20, 7, 0x1d1e20]] }),
  panel({ type: 'vfd-16x2', name: 'VFD 16x2 character display (HD44780-compatible)', pins: 'GND VCC NC RS RW E D0 D1 D2 D3 D4 D5 D6 D7', w: 80, d: 36, color: 'green',
    description: 'Vacuum-fluorescent character module (Noritake CU16025 style): bright blue-green, same commands as an HD44780 LCD (LiquidCrystal).', deco: [['box', 40, 20, 66, 16, 6, 0x0d2a2a]] }),
];
// Bare 8×8 dot matrix (1088AS common-cathode rows / 1088BS), simulated like the 4-digit display.
const ROW = { 1: 9, 2: 14, 3: 8, 4: 12, 5: 1, 6: 7, 7: 2, 8: 5 }, COL = { 1: 13, 2: 3, 3: 4, 4: 10, 5: 6, 6: 11, 7: 15, 8: 16 };
const pinXZ = (n) => [((n <= 8 ? n - 1 : 16 - n) - 3.5) * P, n <= 8 ? 6 * P : -6 * P];
const MCOL = { red: '#ff3020', green: '#3dff5a', blue: '#3d8dff', yellow: '#ffd21a', white: '#f4f7ff' };
const drawMatrix = (c, w, h, lit, color) => {
  c.fillStyle = '#16171a'; c.fillRect(0, 0, w, h);
  for (let r = 0; r < 8; r++) for (let k = 0; k < 8; k++) { c.fillStyle = lit.has(`${r + 1},${k + 1}`) ? color : '#2a2426'; c.beginPath(); c.arc((k + 0.5) * w / 8, (r + 0.5) * h / 8, w / 22, 0, Math.PI * 2); c.fill(); }
};
DISPLAYS.push(leaded({
  type: 'led-matrix-1088', name: 'LED dot matrix 8×8 (1088AS / 1088BS, bare)', category: 'Displays',
  pins: [...Object.entries(ROW).map(([r, n]) => lead(`R${r}`, `${n}: Row ${r}`, ...pinXZ(n))), ...Object.entries(COL).map(([k, n]) => lead(`C${k}`, `${n}: Column ${k}`, ...pinXZ(n)))],
  description: '32 mm 8×8 LED matrix without a driver: 1088AS rows are anodes (row HIGH + column LOW lights a dot), 1088BS the reverse. Scan rows quickly or use a MAX7219.',
  defaults: { bs: 0, color: 'red' },
  variants: Object.keys(MCOL).flatMap((color) => [0, 1].map((bs) => ({ id: `1088${bs ? 'B' : 'A'}S-${color}`, name: `1088${bs ? 'B' : 'A'}S ${color} 8×8 matrix`, props: { bs, color } }))),
  sim(ctx) { for (let r = 1; r <= 8; r++) for (let k = 1; k <= 8; k++) { const [a, b] = ctx.props.bs ? [`C${k}`, `R${r}`] : [`R${r}`, `C${k}`]; ctx.add(ledElement(ctx.n(a), ctx.n(b), ctx.props.color === 'white' ? 'blue' : ctx.props.color), `${r},${k}`); } },
  visual(ctx, g) {
    const now = ctx.t || 0;
    ctx.state.last ||= {};
    for (let r = 1; r <= 8; r++) for (let k = 1; k <= 8; k++) if (ctx.current(`${r},${k}`) > 0.0015) ctx.state.last[`${r},${k}`] = now;
    const lit = new Set(Object.entries(ctx.state.last).filter(([, t]) => now - t < 40).map(([key]) => key));
    const sig = [...lit].sort().join(';');
    if (sig === ctx.state.sig) return;
    ctx.state.sig = sig;
    const sc = g.userData.screen;
    redraw(sc.tex, (c, w, h) => drawMatrix(c, w, h, lit, MCOL[ctx.props.color]));
    sc.mat.emissiveIntensity = lit.size ? 0.9 : 0;
  },
  reset(g, p) { const sc = g.userData.screen; redraw(sc.tex, (c, w, h) => drawMatrix(c, w, h, new Set(), MCOL[p?.color || 'red'])); sc.mat.emissiveIntensity = 0; },
  summary: (p) => `1088${p.bs ? 'B' : 'A'}S matrix`,
  build(p) {
    const b = new MeshBuilder();
    b.add(new RoundedBoxGeometry(32, 8, 32, 2, 0.4), KM.black, mat(0, 4.6, 0));
    for (let n = 1; n <= 16; n++) { const [x, z] = pinXZ(n); b.add(leadGeometry([[x, 1, z], [x, -INSERT, z]], 0.25, 0.3), NICKEL); }
    const g = group(b, 'm1088');
    const tex = canvasTexture(256, 256, (c, w, h) => drawMatrix(c, w, h, new Set(), MCOL[p.color]));
    const m = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0, roughness: 0.4 });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(31, 31).rotateX(-Math.PI / 2), m);
    face.position.y = 8.62;
    g.add(face);
    g.userData.screen = { tex, mat: m };
    return g;
  },
}));

// =================================================================== MOTORS / ROBOTICS
// Gear motor with a Hall quadrature encoder: 6-wire XH plug (M1, GND, C1/A, C2/B, VCC, M2).
const ENC = { 'jga25-370': ['JGA25-370 with encoder', 11, 6500, 12, 10, [4.4, 9.6, 21.3, 34, 46.8, 78, 103]], 'n20': ['N20 with encoder', 7, 30000, 6, 25, [30, 50, 100, 150, 210, 298]], 'jgb37-520': ['JGB37-520 with encoder', 11, 10000, 12, 6, [10, 19, 30, 56, 90, 131]] };
const MOTORS = [loose({
  type: 'gearmotor-encoder', name: 'Gear motor with Hall encoder (JGA25 / N20 / JGB37)', category: 'Motors',
  pins: [['M1', 'Motor +'], ['GND', 'Encoder GND'], ['A', 'Encoder A (C1)'], ['B', 'Encoder B (C2)'], ['VCC', 'Encoder VCC (3.3–5 V)'], ['M2', 'Motor −']].map(([id, label], i) => term(id, label, -50 + (i - 2.5) * P, 14, 20, 'socket')),
  description: 'DC gear motor with a two-channel Hall encoder on the motor shaft: count A/B edges (attachInterrupt) for speed and direction — PID wheel control, odometry. Counts per output turn = PPR × 4 × ratio.',
  defaults: { kind: 'jga25-370', ratio: 21.3 },
  variants: Object.entries(ENC).flatMap(([kind, [n, ppr, rpm, v, , ratios]]) => ratios.map((ratio) => ({ id: `${kind}-enc-1:${ratio}`, name: `${n} ${v} V 1:${ratio} (${Math.round(rpm / ratio)} rpm, ${ppr} PPR)`, props: { kind, ratio } }))),
  sim(ctx) {
    const [, , , , r] = ENC[ctx.props.kind];
    ctx.add({ type: 'R', a: ctx.n('M1'), b: ctx.n('M2'), r }, 'M');
    const pwr = ctx.powered('VCC', 'GND', 2.5);
    const q = ((ctx.state.edge || 0) % 4 + 4) % 4;
    const [a, b] = [[0, 0], [1, 0], [1, 1], [0, 1]][q];
    for (const [pin, on] of [['A', a], ['B', b]]) ctx.add({ type: 'V', a: ctx.n(pin), b: ctx.n('GND'), v: pwr && on ? ctx.vd('VCC', 'GND') : 0, r: 1000 }, pin);
  },
  visual(ctx, g) {
    const [, ppr, rpm, v] = ENC[ctx.props.kind];
    const u = ctx.vd('M1', 'M2');
    const motorRps = (rpm / 60) * Math.max(-1.3, Math.min(1.3, u / v));
    ctx.state.turns = (ctx.state.turns || 0) + motorRps * (ctx.dt / 1000);
    const edge = Math.floor(ctx.state.turns * ppr * 4);
    if (edge !== ctx.state.edge) { ctx.state.edge = edge; ctx.sim.invalidate(); }
    if (g.userData.rotor) g.userData.rotor.rotation.x = (ctx.state.turns / ctx.props.ratio) * Math.PI * 2;
    if (Math.abs(u) > v * 0.15) ctx.sound(70 + Math.min(300, Math.abs(motorRps)), { type: 'sawtooth', volume: 0.15 });
  },
  info: (ctx) => `${Math.round(((ctx.state.turns || 0) / ctx.props.ratio) * 360)}° output · ${ctx.state.edge || 0} encoder edges`,
  summary: (p) => `${ENC[p.kind][0]} 1:${p.ratio}`,
  build: () => fresh(() => {
    const b = new MeshBuilder();
    b.add(new THREE.CylinderGeometry(12.5, 12.5, 22, 40).rotateZ(Math.PI / 2), std(0xd9b45a, 0.35, 0.7), mat(9, 12.7, 0));
    b.add(new THREE.CylinderGeometry(12, 12, 30, 40).rotateZ(Math.PI / 2), KM.steel, mat(-17, 12.7, 0));
    b.add(new THREE.CylinderGeometry(12.5, 12.5, 3, 40).rotateZ(Math.PI / 2), std(0x1d3a8a, 0.45), mat(-33.5, 12.7, 0));
    b.add(new RoundedBoxGeometry(17, 14, 6, 2, 0.4), std(0xf1ede0, 0.55), mat(-50, 7, 20));
    const g = group(b, 'encmotor');
    [0xd42a2a, 0x1e1e20, 0xf2c21b, 0x2f9a52, 0x2f6ff0, 0xeeeeee].forEach((c, i) => g.add(cable([[-35, 12 + (i - 2.5), (i - 2.5) * 1.2], [-42, 6, 10], [-50 + (i - 2.5) * P, 14.5, 18]], c, 0.4)));
    const rotor = new THREE.Group();
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 14, 16).rotateZ(Math.PI / 2), KM.steel);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(1, 8, 1.2), std(0xe0503e, 0.4));
    flag.position.set(6, 4, 0);
    rotor.add(sh, flag);
    rotor.position.set(26, 12.7, 0);
    g.add(rotor);
    g.userData.rotor = rotor;
    return g;
  })('e'),
})];
MOTORS.push(loose({
  type: 'linear-actuator', name: 'Linear actuator 12 V (50–300 mm stroke)', category: 'Motors',
  pins: [term('+', 'Red (+ extends)', -60, 1.2, -4), term('-', 'Black', -60, 1.2, 4)],
  description: 'Electric push rod: + on red extends, reversed polarity retracts; internal limit switches stop it at each end. Drive it with an H-bridge or two relays.',
  defaults: { stroke: 100, speed: 10 },
  variants: [50, 100, 150, 200, 300].flatMap((stroke) => [5, 10, 30].map((speed) => ({ id: `LA-${stroke}-${speed}`, name: `Linear actuator ${stroke} mm, ${speed} mm/s`, props: { stroke, speed } }))),
  sim(ctx) {
    const ext = ctx.state.x ?? 0, u = ctx.vd('+', '-');
    const atEnd = (u > 0 && ext >= ctx.props.stroke) || (u < 0 && ext <= 0);
    ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: atEnd ? 1e9 : 8 }, 'M');
  },
  visual(ctx, g) {
    const u = ctx.vd('+', '-');
    const before = ctx.state.x ?? 0;
    const x = Math.max(0, Math.min(ctx.props.stroke, before + Math.sign(Math.abs(u) > 3 ? u : 0) * ctx.props.speed * Math.min(1.2, Math.abs(u) / 12) * (ctx.dt / 1000)));
    ctx.state.x = x;
    if ((x === 0 || x === ctx.props.stroke) !== (before === 0 || before === ctx.props.stroke)) ctx.sim.invalidate();
    const rod = g.userData.rod;
    if (rod) rod.position.x = 30 + (x / ctx.props.stroke) * 40;
    if (x !== before) ctx.sound(140, { type: 'sawtooth', volume: 0.15 });
  },
  info: (ctx) => `Extended ${(ctx.state.x ?? 0).toFixed(1)} mm of ${ctx.props.stroke} mm`, summary: (p) => `${p.stroke} mm actuator`,
  build: () => fresh(() => {
    const b = new MeshBuilder();
    b.add(new THREE.CylinderGeometry(10, 10, 60, 32).rotateZ(Math.PI / 2), std(0xc9cdd2, 0.35, 0.8), mat(0, 12, 0));
    b.add(new THREE.CylinderGeometry(12, 12, 30, 32).rotateX(Math.PI / 2), KM.dark, mat(-22, 12, 14));
    const g = group(b, 'actuator');
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 60, 24).rotateZ(Math.PI / 2), KM.steel);
    rod.position.set(30, 12, 0);
    g.add(rod);
    g.userData.rod = rod;
    g.add(cable([[-30, 10, -2], [-45, 3, -4], [-60, 1.2, -4]], 0xd42a2a, 0.5), cable([[-30, 10, 2], [-45, 3, 4], [-60, 1.2, 4]], 0x1e1e20, 0.5));
    return g;
  })('a'),
}));
MOTORS.push(loose({
  type: 'vibration-coin', name: 'Coin vibration motor (bare, 10 mm)', category: 'Motors',
  pins: [term('+', 'Red (+)', -25, 1.2, -2), term('-', 'Blue (−)', -25, 1.2, 2)],
  description: 'Flat 3 V eccentric-mass motor (1027 / 1034 / 0834) for haptic feedback; ~70 mA, so drive it with a transistor and a flyback diode.',
  defaults: { d: 10 }, variants: [['0834', 8], ['1027', 10], ['1030', 10], ['1034', 10], ['1234', 12]].map(([n, d]) => ({ id: `VIB-${n}`, name: `${n} coin vibration motor`, props: { d } })),
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 40 }, 'M'); },
  visual(ctx, g) { const on = Math.abs(ctx.vd('+', '-')) > 1.5; g.children[0].position.x = on ? (Math.random() - 0.5) * 0.4 : 0; if (on) ctx.sound(170, { type: 'sawtooth', volume: 0.1 }); },
  info: (ctx) => (Math.abs(ctx.vd('+', '-')) > 1.5 ? 'Vibrating' : 'Off'), summary: () => 'Coin vibration motor',
  build: () => fresh(() => {
    const b = new MeshBuilder();
    b.cylinder(5, 5, 3, std(0xc9cdd2, 0.3, 0.85), mat(0, 1.5, 0), 32);
    const g = group(b, 'coin');
    g.add(cable([[-4, 1, -1], [-15, 1, -2], [-25, 1.2, -2]], 0xd42a2a, 0.3), cable([[-4, 1, 1], [-15, 1, 2], [-25, 1.2, 2]], 0x2f6ff0, 0.3));
    return g;
  })('c'),
}));
MOTORS.push(brk({
  type: 'esc-brushless', name: 'Brushless ESC 30 A (Servo-signal)', category: 'Motors', pins: 'SIG=Signal_(PWM) GND BEC=BEC_5V A B C BAT+ BAT-', vcc: 'BAT+', gnd: 'BAT-', w: 48, d: 26, color: 'black', title: 'ESC 30A',
  description: 'Electronic speed controller for brushless outrunners: Servo-library pulses (1000–2000 µs) set the speed, BEC gives 5 V out. Phases A/B/C go to the motor; swap two to reverse. Arm it with a 1000 µs pulse first.',
  variants: [[12, 'SimonK'], [20, 'BLHeli'], [30, 'SimonK'], [40, 'BLHeli_S'], [60, 'Hobbywing']].map(([a, fw]) => ({ id: `ESC-${a}A-${fw}`, name: `${a} A ESC (${fw})`, props: {} })),
  deco: [['box', 24, 14, 40, 18, 7, 0x2f6ff0], ['heatsink', 24, 14, 30, 14, 3]],
}));
// Robot chassis kits. Each TT motor's red/black leads come up through the plate and end in two terminals
// on top (wire them to an L298N / TB6612 output); the wheels spin with the voltage across their motor.
const chassisMotors = (wheels) => {
  const W = 130;
  const pts = wheels === 4 ? [[60, 1, 'FL'], [60, -1, 'FR'], [-60, 1, 'RL'], [-60, -1, 'RR']] : [[30, 1, 'L'], [30, -1, 'R']];
  return pts.map(([x, s, id]) => {
    const tx = x + (x > 0 ? -22 : 42);   // terminals sit on the plate, beside the motor, towards the middle
    return { id, x, s, W, plus: [tx, 38.6, s * 18], minus: [tx, 38.6, s * 26] };
  });
};
const chassis = (type, name, wheels, description) => loose({
  type, name, category: 'Frames', simulated: true, description, summary: () => name,
  // The top plate is a deck: a board, driver, battery or sensor dropped on it rides on the car.
  decks: [{ x0: (wheels === 4 ? -105 : -95), x1: (wheels === 4 ? 105 : 95), z0: -65, z1: 65, y: 35.5, kind: 'plate' }],
  pins: chassisMotors(wheels).flatMap((m) => [
    term(`${m.id}+`, `${m.id} motor +`, ...m.plus),
    term(`${m.id}-`, `${m.id} motor −`, ...m.minus),
  ]),
  sim(ctx) { for (const m of chassisMotors(wheels)) ctx.add({ type: 'R', a: ctx.n(`${m.id}+`), b: ctx.n(`${m.id}-`), r: 20 }, m.id); },
  visual(ctx, g) {
    let loud = 0;
    for (const m of chassisMotors(wheels)) {
      const v = ctx.vd(`${m.id}+`, `${m.id}-`);
      const rpm = 200 * Math.max(-1.2, Math.min(1.2, v / 6));   // TT 1:48: ~200 rpm at 6 V
      ctx.state[m.id] = (ctx.state[m.id] || 0) - m.s * (rpm / 60) * Math.PI * 2 * (ctx.dt / 1000);
      const w = g.userData.wheels?.[m.id];
      if (w) w.rotation.z = ctx.state[m.id];
      loud = Math.max(loud, Math.abs(rpm));
    }
    if (loud > 30) ctx.sound(60 + loud / 4, { type: 'sawtooth', volume: 0.2 });
  },
  info: (ctx) => chassisMotors(wheels).map((m) => `${m.id}: ${ctx.vd(`${m.id}+`, `${m.id}-`).toFixed(1)} V`).join(' · '),
  build: () => fresh(() => {
    const b = new MeshBuilder();
    const L = wheels === 4 ? 210 : 190, W = 130;
    const yellow = std(0xf2c21b, 0.45);
    b.add(new RoundedBoxGeometry(L, 3, W, 2, 1.2), new THREE.MeshPhysicalMaterial({ color: 0xf2c21b, roughness: 0.15, transmission: 0.5, thickness: 3 }), mat(0, 34, 0));
    // Brass standoffs and the 4×AA holder on the plate.
    for (const [x, z] of [[-L / 2 + 12, -W / 2 + 12], [-L / 2 + 12, W / 2 - 12], [L / 2 - 12, -W / 2 + 12], [L / 2 - 12, W / 2 - 12]]) b.cylinder(2.6, 2.6, 6, std(0xc9a24a, 0.3, 0.9), mat(x, 38.5, z), 6);
    b.add(new RoundedBoxGeometry(62, 15, 58, 2, 1), std(0x1d1e20, 0.7), mat(-L / 2 + 44, 43, 0));
    for (let i = 0; i < 4; i++) b.add(new THREE.CylinderGeometry(7, 7, 50, 20).rotateZ(Math.PI / 2), std(i % 2 ? 0x2c6fd1 : 0xc8ccd2, 0.4, 0.3), mat(-L / 2 + 44, 46, -21 + i * 14));
    const g = new THREE.Group();
    g.userData.wheels = {};
    for (const m of chassisMotors(wheels)) {
      const { x, s } = m;
      // TT gear motor under the plate: gearbox, can, and the two solder tabs at its inner end.
      b.add(new RoundedBoxGeometry(22, 18, 38, 2, 1), yellow, mat(x, 22, s * (W / 2 - 22)));
      b.add(new THREE.CylinderGeometry(9, 9, 20, 24).rotateX(Math.PI / 2), KM.steel, mat(x, 22, s * (W / 2 - 51)));
      b.cylinder(1.6, 1.6, 8, KM.steel, mat(x, 22, s * (W / 2 + 2)), 12);
      // Red / black leads from the tabs up through the plate slot to the terminals.
      for (const [end, color, dz] of [[m.plus, 0xd42a2a, -2], [m.minus, 0x1d1e20, 2]]) {
        g.add(cable([[x + 3, 26, s * (W / 2 - 62) + dz], [x + (end[0] - x) * 0.4, 30, s * 22 + dz], [end[0], 33, end[2]], [end[0], 35.4, end[2]]], color, 0.7));
        b.cylinder(2.2, 2.2, 2.4, std(color === 0xd42a2a ? 0xd42a2a : 0x26282b, 0.4), mat(end[0], 36.7, end[2]), 16);   // red / black terminal post
        b.cylinder(1.2, 1.2, 1, KM.steel, mat(end[0], 38.3, end[2]), 12);
      }
      // Wheel: tyre with tread grooves, yellow rim with spokes (so the spin shows).
      const wheel = new THREE.Group();
      const wb = new MeshBuilder();
      wb.add(new THREE.CylinderGeometry(33, 33, 26, 48).rotateX(Math.PI / 2), std(0x1d1e20, 0.85), mat(0, 0, 0));
      for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; wb.add(new THREE.BoxGeometry(2, 1.2, 24).rotateZ(a + Math.PI / 2), std(0x111214, 0.9), mat(33.2 * Math.cos(a), 33.2 * Math.sin(a), 0)); }
      wb.add(new THREE.CylinderGeometry(21, 21, 27, 40).rotateX(Math.PI / 2), yellow, mat(0, 0, 0));
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; wb.add(new THREE.BoxGeometry(17, 3, 2).rotateZ(a), std(0xd9a90f, 0.5), mat(9 * Math.cos(a), 9 * Math.sin(a), s * 13.8)); }
      wb.add(new THREE.CylinderGeometry(4, 4, 28.5, 20).rotateX(Math.PI / 2), std(0xd9a90f, 0.5), mat(0, 0, 0));
      wheel.add(wb.build({ name: 'wheel' }));
      wheel.position.set(x, 33, s * (W / 2 + 16));
      g.add(wheel);
      g.userData.wheels[m.id] = wheel;
    }
    if (wheels === 2) {
      b.cylinder(6, 6, 18, KM.steel, mat(-70, 24, 0), 20);
      b.add(new THREE.SphereGeometry(10, 24, 16), KM.steel, mat(-70, 10, 0));
    }
    g.add(b.build({ name: 'chassis' }));
    return g;
  })(type),
});
MOTORS.push(
  chassis('chassis-2wd', 'Robot car chassis 2WD (acrylic, TT motors)', 2, 'Acrylic 2WD smart-car kit: two TT gear motors with 65 mm wheels, a caster ball and a 4×AA box. Add an L298N / TB6612 driver and a board.'),
  chassis('chassis-4wd', 'Robot car chassis 4WD (acrylic, TT motors)', 4, 'Acrylic 4WD smart-car kit with four TT gear motors and wheels.'),
  loose({
    type: 'mecanum-wheel', name: 'Mecanum wheel (60 / 80 / 100 mm)', category: 'Hardware', simulated: false, pins: [],
    description: 'Omnidirectional wheel with 45° rollers: four of them let a robot drive sideways. Sold in left/right pairs.',
    defaults: { d: 80 }, modelProps: ['d'], variants: [48, 60, 80, 97, 100].map((d) => ({ id: `MEC-${d}`, name: `Mecanum wheel ${d} mm`, props: { d } })),
    summary: (p) => `${p.d} mm mecanum wheel`,
    build: (p) => memo((dS) => {
      const R = Number(dS) / 2;
      const b = new MeshBuilder();
      b.add(new THREE.CylinderGeometry(R * 0.55, R * 0.55, R * 0.7, 32).rotateX(Math.PI / 2), std(0xc9cdd2, 0.35, 0.8), mat(0, R, 0));
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const roller = new THREE.CylinderGeometry(R * 0.16, R * 0.16, R * 0.75, 16).rotateX(Math.PI / 4).rotateZ(a);
        b.add(roller, std(0x1d1e20, 0.8), mat(R * 0.82 * Math.cos(a), R + R * 0.82 * Math.sin(a), 0));
      }
      return group(b, 'mecanum');
    })(String(p.d)),
  }),
);

// =================================================================== OUTPUTS / POWER
const ssrModel = memo((kind) => {
  const b = new MeshBuilder();
  if (kind === 'fotek') {
    b.add(new RoundedBoxGeometry(45, 23, 60, 2, 1), std(0x1d1e20, 0.5), mat(0, 11.5, 0));
    b.box(45, 1, 60, KM.steel, mat(0, 0.5, 0));
    for (const [x, z] of [[-12, -18], [12, -18], [-12, 18], [12, 18]]) b.cylinder(3, 3, 1.2, KM.steel, mat(x, 23.6, z), 16);
  } else {
    b.add(new RoundedBoxGeometry(24.5, 13.5, 5.5, 2, 0.4), std(0x1d1e20, 0.5), mat(0, 6.8, 0));
    legs(b, [[-4 * P, 0], [-2 * P, 0], [P, 0], [4 * P, 0]], 0.35);
  }
  const g = group(b, 'ssr');
  const lab = marking(kind === 'fotek' ? 36 : 20, kind === 'fotek' ? 20 : 8, kind === 'fotek' ? ['FOTEK  SSR-25 DA', 'INPUT 3-32VDC', 'OUTPUT 24-380VAC'] : ['G3MB-202P', 'OMRON 2A'], { color: '#e8eef8' });
  lab.rotation.x = -Math.PI / 2;
  if (kind === 'fotek') lab.position.set(0, 23.05, 0);
  else { lab.rotation.set(0, 0, 0); lab.position.set(0, 7, 2.8); }
  g.add(lab);
  return g;
});
const ssrSim = (ctx, inP, inM, o1, o2) => {
  const x = ctx.internal('led');
  ctx.add({ type: 'R', a: ctx.n(inP), b: x, r: 1200 }, 'in');
  ctx.add(ledElement(x, ctx.n(inM), 'ir'), 'LED');
  const on = ctx.vd(inP, inM) > 2.5;
  ctx.state.on = on;
  ctx.add({ type: 'R', a: ctx.n(o1), b: ctx.n(o2), r: on ? 0.2 : 1e9 }, 'OUT');
};
const OUTPUTS = [
  loose({
    type: 'ssr-fotek', name: 'Solid-state relay Fotek SSR-DA (panel)', category: 'Outputs',
    pins: [term('3', '3: Input + (3–32 V DC)', 12, 24.2, 18, 'socket'), term('4', '4: Input −', -12, 24.2, 18, 'socket'), term('1', '1: Load', -12, 24.2, -18, 'socket'), term('2', '2: Load', 12, 24.2, -18, 'socket')],
    description: 'Silent optically isolated relay for AC loads (heaters, lamps): 3–32 V DC on 3/4 switches the 1–2 output. A board pin can drive the input directly. Mount it on a heatsink above 10 A.',
    variants: [10, 25, 40, 60, 75, 100].map((a) => ({ id: `SSR-${a}DA`, name: `Fotek SSR-${a} DA (${a} A)`, props: {} })),
    sim(ctx) { ssrSim(ctx, '3', '4', '1', '2'); }, info: (ctx) => (ctx.state.on ? 'ON: 1–2 closed' : 'OFF'), summary: () => 'Fotek SSR', build: () => ssrModel('fotek'),
  }),
  leaded({
    type: 'ssr-g3mb', name: 'Solid-state relay G3MB-202P (bare, PCB)', category: 'Outputs',
    pins: [lead('L1', '1: Load', -4 * P), lead('L2', '2: Load', -2 * P), lead('IN+', '3: Input +', P), lead('IN-', '4: Input −', 4 * P)],
    description: 'Omron 2 A PCB SSR for AC loads, zero-cross switching; 5 V input through its internal resistor.',
    sim(ctx) { ssrSim(ctx, 'IN+', 'IN-', 'L1', 'L2'); }, info: (ctx) => (ctx.state.on ? 'ON' : 'OFF'), summary: () => 'G3MB-202P', build: () => ssrModel('g3mb'),
  }),
  loose({
    type: 'transformer-mains', name: 'Mains transformer (230 / 120 V to 6–24 V)', category: 'Power', simulated: false,
    pins: [term('P1', 'Primary 1 (mains)', -26, 30, -12), term('P2', 'Primary 2 (mains)', -26, 30, 12), term('S1', 'Secondary 1', 26, 30, -12), term('CT', 'Centre tap', 26, 30, 0), term('S2', 'Secondary 2', 26, 30, 12)],
    description: 'Laminated EI step-down transformer with a centre-tapped secondary, for linear supplies (bridge + capacitor + regulator). Mains wiring is dangerous: the primary is shown for completeness only.',
    defaults: { vs: 12 }, variants: [6, 9, 12, 15, 18, 24].flatMap((vs) => [230, 120].flatMap((vp) => [0.5, 1, 2].map((a) => ({ id: `TR-${vp}-${vs}-${a}A`, name: `${vp} V to ${vs}-0-${vs} V ${a} A transformer`, props: { vs } })))),
    summary: (p) => `${p.vs}-0-${p.vs} V transformer`,
    build: () => memo(() => {
      const b = new MeshBuilder();
      b.add(new RoundedBoxGeometry(48, 40, 40, 2, 0.6), std(0x3a3d41, 0.5, 0.5), mat(0, 20, 0));
      b.add(new RoundedBoxGeometry(32, 30, 42, 2, 2), std(0xc87533, 0.4, 0.4), mat(0, 18, 0));
      b.box(64, 1.5, 14, KM.steel, mat(0, 0.75, 0));
      for (const [x, z] of [[-26, -12], [-26, 12], [26, -12], [26, 0], [26, 12]]) b.cylinder(1.2, 1.2, 10, KM.steel, mat(x, 25, z), 12);
      return group(b, 'transformer');
    })('t'),
  }),
];

// =================================================================== SMD on breadboard adapters
const adapter = (o) => brk({ category: 'Semiconductors', pwrLed: false, color: 'darkblue', ...o });
const SMD = [
  adapter({ type: 'sot23-mosfet', name: 'SOT-23 N-MOSFET on adapter (AO3400 / SI2302 / 2N7002)', pins: 'G D S', w: 10, d: 10, title: 'SOT23',
    description: 'Small logic-level N-channel MOSFET soldered to a SOT-23 to 2.54 mm adapter: gate, drain, source.',
    defaults: { vth: 1.0, k: 2 },
    variants: [['AO3400', 1.0, 4], ['SI2302', 0.9, 3], ['2N7002', 2.1, 0.3], ['BSS138', 1.3, 0.3], ['IRLML2502', 0.9, 4]].map(([id, vth, k]) => ({ id, name: `${id} N-MOSFET (SOT-23 adapter)`, props: { vth, k } })),
    deco: [['chip', 5, 6, 3, 1.4, 1.1]],
    sim(ctx) { ctx.add({ type: 'M', a: ctx.n('D'), b: ctx.n('G'), c: ctx.n('S'), vth: ctx.props.vth, k: ctx.props.k }, 'M'); } }),
  adapter({ type: 'sot23-pmosfet', name: 'SOT-23 P-MOSFET on adapter (AO3401 / SI2301)', pins: 'G D S', w: 10, d: 10, title: 'SOT23',
    description: 'P-channel MOSFET for high-side switching and reverse-polarity protection, on a SOT-23 adapter.',
    defaults: { vth: 1.0, k: 2 }, variants: [['AO3401', 1.0, 3], ['SI2301', 0.8, 2], ['BSS84', 1.6, 0.2]].map(([id, vth, k]) => ({ id, name: `${id} P-MOSFET (SOT-23 adapter)`, props: { vth, k } })),
    deco: [['chip', 5, 6, 3, 1.4, 1.1]],
    sim(ctx) { ctx.add({ type: 'M', a: ctx.n('D'), b: ctx.n('G'), c: ctx.n('S'), vth: ctx.props.vth, k: ctx.props.k, pch: true }, 'M'); } }),
  adapter({ type: 'sot23-npn', name: 'SOT-23 BJT on adapter (MMBT3904 / BC847 / MMBT2222)', pins: 'B E C', w: 10, d: 10, title: 'SOT23',
    description: 'Surface-mount bipolar transistor on a SOT-23 adapter (pin 1 base, 2 emitter, 3 collector).',
    defaults: { pnp: 0, bf: 200 }, variants: [['MMBT3904', 0, 200], ['BC847', 0, 300], ['MMBT2222A', 0, 150], ['S8050', 0, 200], ['MMBT3906', 1, 200], ['BC857', 1, 300], ['S8550', 1, 200]].map(([id, pnp, bf]) => ({ id, name: `${id} ${pnp ? 'PNP' : 'NPN'} (SOT-23 adapter)`, props: { pnp, bf } })),
    deco: [['chip', 5, 6, 3, 1.4, 1.1]],
    sim(ctx) { ctx.add({ type: 'Q', a: ctx.n('C'), b: ctx.n('B'), c: ctx.n('E'), pnp: !!ctx.props.pnp, bf: ctx.props.bf }, 'Q'); } }),
  ...[8, 14, 16, 20, 28].map((n) => adapter({
    type: `soic-adapter-${n}`, name: `SOIC-${n} / TSSOP-${n} to DIP adapter`, category: 'ICs', pins: range(n, (i) => `${i + 1}`).join(' '), w: Math.max(14, (n) * P + 2), d: 16, title: `SOIC${n}`,
    description: `Breakout PCB that turns a surface-mount SOIC-${n} / TSSOP-${n} / MSOP chip into breadboard pins (pin k on the chip = pin k on the header). Use it for SMD-only parts during prototyping.`,
    variants: ['SOIC', 'TSSOP', 'MSOP', 'SSOP'].map((pk) => ({ id: `${pk}${n}-DIP`, name: `${pk}-${n} to DIP adapter`, props: {} })),
    deco: [['soic', Math.max(14, n * P + 2) / 2, 9, n, 'SMD']], sim: () => {},
  })),
];

export const GAPS = { connectors: CONNECTORS, inputs: INPUTS, displays: DISPLAYS, motors: MOTORS, outputs: OUTPUTS, smd: SMD };
