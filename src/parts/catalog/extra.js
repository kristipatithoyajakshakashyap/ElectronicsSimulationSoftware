// Catalog expansion: more passives, semiconductors, inputs, outputs, sensors, motors, power parts and hardware.
// Built with the same kit and conventions as the rest of the catalog (real sizes in mm, 2.54 mm pin pitch).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { M } from '../../render/materials.js';
import { KM, setStatusLed } from '../kit/kit.js';
import { moduleDef, pinLabels, pads } from './module.ts';
import { moduleLoad, ledElement, ledBrightness } from '../sim-helpers.js';
import { diodeIs } from '../../circuit/mna.ts';
import { formatResistance } from '../resistor-code.js';
import { to92, to220, faceLabel, axialDiode, lead, cached } from './discrete.js';
import { comparatorModule, smallModule, digitalOut, analogOut, comparatorBits } from './sensors.js';
import { sg90, cable, term, SERVO_CONN } from './motors.js';

const P = 2.54;
const INSERT = 2.5;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const BLUE = '#4f7fc4', BLACK = '#33363b', RED = '#c8504a', GREEN = '#4f9c6a', PURPLE = '#7a64b8';

/** Small emissive "LED dome" that the simulator can light. */
function ledDome(color, r = 2.5) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.2, transmission: 0.35, thickness: 2, emissive: color, emissiveIntensity: 0, clearcoat: 1 });
  const g = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), m);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, r * 1.2, 24), m);
  body.position.y = -r * 0.6;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.8, 24), m);
  rim.position.y = -r * 1.2;
  g.add(dome, body, rim);
  g.userData.mat = m;
  return g;
}
const glow = (m, b) => { m.emissiveIntensity = 2.2 * b; };

// =================================================================== PASSIVES

// ------------------------------------------------------------ 3296W multi-turn trimmer
const trimShared = cached(() => {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(9.5, 10, 4.8, 2, 0.3), std(0x2f6fd6, 0.45), mat(0, 5 + 0.6, 0));
  b.add(new THREE.CylinderGeometry(1.1, 1.1, 1.2, 20).rotateZ(Math.PI / 2), std(0xd9b45a, 0.3, 0.8), mat(-5.3, 9.2, 0));
  b.box(0.5, 0.3, 1.8, KM.dark, mat(-5.95, 9.2, 0));
  for (const x of [-P, 0, P]) b.add(leadGeometry([[x, 0.8, 0], [x, -INSERT, 0]], 0.25, 0.5), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  const lab = faceLabel(8, 6, ['3296W', '103'], { color: '#e8eef8' });
  lab.position.set(0, 6, 2.42);
  g.add(lab);
  return g;
});
const trimpot = {
  type: 'trimpot-3296', name: 'Trimmer potentiometer 3296 (10 kΩ)', category: 'Passives', simulated: true,
  description: '25-turn precision trimmer for setting reference voltages and calibration. Pins: 1, wiper, 3. Drag it while running to turn the screw.',
  leaded: true, insertDepth: INSERT, defaults: { ohms: 10000, position: 0.5 }, interact: 'knob',
  pins: () => [lead('1', 'Pin 1 (track end)', -P), lead('W', 'Wiper', 0), lead('3', 'Pin 3 (track end)', P)],
  inspector: [
    { key: 'ohms', label: 'Resistance', type: 'select', options: [500, 1000, 5000, 10000, 50000, 100000, 500000].map((v) => ({ value: v, label: formatResistance(v) })) },
    { key: 'position', label: 'Wiper position', type: 'range', min: 0, max: 1, step: 0.005 },
  ],
  roleLabels: { R1: 'Pin 1–wiper', R2: 'Wiper–pin 3' },
  sim(ctx) {
    const pos = Math.min(1, Math.max(0, ctx.props.position));
    ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('W'), r: ctx.props.ohms * pos + 0.5 }, 'R1');
    ctx.add({ type: 'R', a: ctx.n('W'), b: ctx.n('3'), r: ctx.props.ohms * (1 - pos) + 0.5 }, 'R2');
  },
  value: (p) => `${formatResistance(p.ohms)} · ${Math.round(p.position * 100)}%`,
  summary: (p) => `${formatResistance(p.ohms)} trimmer, ${Math.round(p.position * 100)} %`,
  build() { return trimShared().clone(); },
};

// ------------------------------------------------------------ slide potentiometer (45 mm travel)
function slideBuild() {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(58, 7, 9, 2, 0.5), KM.steel, mat(0, 3.5 + 0.6, 0));
  b.box(46, 0.4, 1.4, KM.dark, mat(0, 7.7, 0));
  for (const x of [-P, 0, P]) b.add(leadGeometry([[x - 25, 0.8, 0], [x - 25, -INSERT, 0]], 0.3, 0.5), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  const knob = new THREE.Group();
  const kb = new THREE.Mesh(new RoundedBoxGeometry(4, 8, 10, 2, 0.6), KM.black);
  kb.position.y = 11;
  const stem = new THREE.Mesh(new THREE.BoxGeometry(1.4, 4, 1.4), KM.lightGray);
  stem.position.y = 7.5;
  knob.add(kb, stem);
  g.add(knob);
  g.userData.knob = knob;
  return g;
}
const slidePot = {
  type: 'slide-pot', name: 'Slide potentiometer 10 kΩ', category: 'Passives', simulated: true,
  description: 'Linear fader (mixing-desk style). Drag left/right while running to move the slider. Pins at the left end: 1, wiper, 3.',
  leaded: true, insertDepth: INSERT, defaults: { ohms: 10000, position: 0.5 }, interact: 'knob',
  pins: () => [lead('1', 'Pin 1 (track end)', -25 - P), lead('W', 'Wiper', -25), lead('3', 'Pin 3 (track end)', -25 + P)],
  inspector: [{ key: 'position', label: 'Slider position', type: 'range', min: 0, max: 1, step: 0.01 }],
  roleLabels: { R1: 'Pin 1–wiper', R2: 'Wiper–pin 3' },
  sim: trimpot.sim,
  value: (p) => `${formatResistance(p.ohms)} · ${Math.round(p.position * 100)}%`,
  summary: (p) => `Slider at ${Math.round(p.position * 100)} %`,
  build(props) { const g = slideBuild(); this.update(g, props); return g; },
  update(g, props) { g.userData.knob.position.x = (props.position - 0.5) * 44; },
};

// ------------------------------------------------------------ radial power inductor
const inductorShared = cached(() => {
  const b = new MeshBuilder();
  b.cylinder(4.1, 4.1, 1.2, KM.dark, mat(0, 1.2, 0), 32);
  b.add(new THREE.TorusGeometry(3.2, 1.4, 14, 36).rotateX(Math.PI / 2), std(0xb5733f, 0.35, 0.7), mat(0, 3.6, 0));
  b.cylinder(4.1, 4.1, 1.2, KM.dark, mat(0, 6, 0), 32);
  b.cylinder(1.6, 1.6, 4.8, KM.dark, mat(0, 3.6, 0), 16);
  for (const x of [-P, P]) b.add(leadGeometry([[x, 0.6, 0], [x, -INSERT, 0]], 0.3, 0.5), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  return g;
});
const inductor = {
  type: 'inductor-100uh', name: 'Inductor 100 µH (radial)', category: 'Passives', simulated: true,
  description: 'Drum-core power inductor (1 A). Stores energy in its magnetic field; at DC it is just a few hundred mΩ of copper.',
  leaded: true, insertDepth: INSERT, defaults: { uh: 100 },
  pins: () => [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
  inspector: [{ key: 'uh', label: 'Inductance', type: 'select', options: [10, 47, 100, 220, 470].map((v) => ({ value: v, label: `${v} µH` })) }],
  roleLabels: { L: 'Inductor' },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: 0.05 + ctx.props.uh * 0.002 }, 'L'); },
  value: (p) => `${p.uh} µH`,
  summary: (p) => `${p.uh} µH inductor`,
  build() { return inductorShared().clone(); },
};

// ------------------------------------------------------------ glass fuse in a PCB clip holder (blows on over-current)
function fuseBuild() {
  const b = new MeshBuilder();
  for (const x of [-7.6, 7.6]) {
    b.box(5, 5.6, 6, KM.tin, mat(x, 3.6, 0));
    b.add(leadGeometry([[x, 0.8, 0], [x, -INSERT, 0]], 0.35, 0.5), M.tin);
  }
  b.add(new THREE.CylinderGeometry(2.6, 2.6, 4.6, 24).rotateZ(Math.PI / 2), KM.steel, mat(-8.3, 6, 0));
  b.add(new THREE.CylinderGeometry(2.6, 2.6, 4.6, 24).rotateZ(Math.PI / 2), KM.steel, mat(8.3, 6, 0));
  const g = new THREE.Group();
  g.add(b.build());
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 12, 24).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe4eef6, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.55 }));
  glass.position.y = 6;
  const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 12, 8).rotateZ(Math.PI / 2), std(0xc8ccd0, 0.3, 0.8));
  wire.position.y = 6;
  const soot = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 6, 16).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a2420, transparent: true, opacity: 0.55 }));
  soot.position.y = 6;
  soot.visible = false;
  g.add(glass, wire, soot);
  g.userData = { wire, soot };
  return g;
}
const fuse = {
  type: 'fuse-glass', name: 'Glass fuse 5×20 mm + holder', category: 'Passives', simulated: true,
  description: 'Protects a circuit: if the current stays above its rating the wire melts and the circuit opens. Restart the simulation to fit a new fuse.',
  leaded: true, insertDepth: INSERT, defaults: { amps: 1 },
  pins: () => [lead('1', 'Clip 1', -7.6), lead('2', 'Clip 2', 7.6)],
  inspector: [{ key: 'amps', label: 'Rating', type: 'select', options: [0.1, 0.25, 0.5, 1, 2, 5].map((v) => ({ value: v, label: `${v} A` })) }],
  roleLabels: { F: 'Fuse' },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.state.blown ? 1e9 : 0.1 / ctx.props.amps }, 'F'); },
  visual(ctx, g) {
    const i = Math.abs(ctx.current('F'));
    if (!ctx.state.blown && i > ctx.props.amps * 1.35) {
      ctx.state.over = (ctx.state.over || 0) + ctx.dt;
      if (ctx.state.over > 120) { ctx.state.blown = true; ctx.sim.invalidate(); ctx.click(); ctx.warn('blown', `${ctx.name} blew: ${i.toFixed(2)} A is more than its ${ctx.props.amps} A rating.`); }
    } else ctx.state.over = 0;
    g.userData.wire.visible = !ctx.state.blown;
    g.userData.soot.visible = !!ctx.state.blown;
  },
  reset(g) { g.userData.wire.visible = true; g.userData.soot.visible = false; },
  info: (ctx) => (ctx.state.blown ? 'BLOWN — open circuit' : `OK (${ctx.props.amps} A rating)`),
  value: (p) => `${p.amps} A`,
  summary: (p) => `${p.amps} A fuse`,
  build() { return fuseBuild(); },
};

// =================================================================== SEMICONDUCTORS

const schottkyShared = cached(() => axialDiode(0x1f2124, 0xb8bcc2));
const schottky = {
  type: 'diode-1n5819', name: 'Schottky diode 1N5819', category: 'Semiconductors', simulated: true,
  description: '1 A, 40 V Schottky: only ~0.3 V drop, ideal for reverse-polarity protection and fast switching. Band = cathode.',
  leaded: true, insertDepth: INSERT, defaults: {},
  pins: () => [lead('A', 'Anode', -5.08), lead('K', 'Cathode (band)', 5.08)],
  roleLabels: { D: 'Diode' },
  sim(ctx) { ctx.add({ type: 'D', a: ctx.n('A'), b: ctx.n('K'), is: diodeIs(0.38, 0.2, 1.3), n: 1.3 }, 'D'); },
  summary: () => '1N5819 Schottky',
  build() { return schottkyShared().clone(); },
};

// LM317: OUT is held 1.25 V above ADJ (set the output with R1 = 240 Ω OUT→ADJ and R2 ADJ→GND: Vout = 1.25·(1 + R2/R1)).
const lm317Shared = cached(() => to220(['LM317T', 'ADJ 1.5A']));
const lm317 = {
  type: 'reg-lm317', name: 'Adjustable regulator LM317', category: 'Power', simulated: true,
  description: 'Adjustable linear regulator (1.25–37 V, 1.5 A). Wire 240 Ω from OUT to ADJ and a resistor (or pot) from ADJ to GND: Vout = 1.25 × (1 + R2 / 240 Ω). Pins: ADJ, OUT, IN.',
  leaded: true, insertDepth: INSERT, defaults: {},
  pins: () => [lead('ADJ', 'Adjust', -P), lead('OUT', 'Output (tab)', 0), lead('IN', 'Input', P)],
  roleLabels: { REG: 'Output' },
  sim(ctx) {
    // Error amplifier: sources current from IN into OUT until OUT = ADJ + 1.25 V (needs ~1.5 V headroom).
    const ref = ctx.internal('ref');
    ctx.add({ type: 'V', a: ref, b: ctx.n('ADJ'), v: 1.25, r: 0.01 }, 'vref');
    const headroom = ctx.vd('IN', 'OUT');
    const gm = headroom > 1.3 ? 20 : Math.max(0.001, 20 * Math.max(0, headroom - 0.3));
    ctx.add({ type: 'G', a: ctx.n('OUT'), b: ctx.n('IN'), c: ref, d: ctx.n('OUT'), gm }, 'REG');
    ctx.add({ type: 'R', a: ctx.n('IN'), b: ctx.n('ADJ'), r: 25000 }, 'Iadj');   // ~50 µA ADJ current
  },
  visual(ctx) { if (ctx.running && ctx.vd('IN', 'OUT') < 1.5 && ctx.vd('IN', 'ADJ') > 2) ctx.warn('drop', `${ctx.name}: IN is only ${ctx.vd('IN', 'OUT').toFixed(1)} V above OUT; the LM317 needs about 1.5–3 V of headroom.`); },
  info: (ctx) => `OUT ${ctx.vd('OUT', 'ADJ').toFixed(2)} V above ADJ`,
  summary: () => 'LM317 adjustable regulator',
  build() { return lm317Shared().clone(); },
};

const tip120Shared = cached(() => to220(['TIP120', 'NPN DARL']));
const tip120 = {
  type: 'darlington-tip120', name: 'Darlington transistor TIP120', category: 'Semiconductors', simulated: true,
  description: 'NPN Darlington (5 A, gain ≈ 1000): switches motors, solenoids and LED strips from a 1 kΩ base resistor. Drops ~1.4 V (B–E) and ~0.8 V (C–E). Pins: B, C, E.',
  leaded: true, insertDepth: INSERT, defaults: {},
  pins: () => [lead('B', 'Base', -P), lead('C', 'Collector (tab)', 0), lead('E', 'Emitter', P)],
  roleLabels: { Q2: 'Collector' },
  sim(ctx) {
    const x = ctx.internal('mid');
    ctx.add({ type: 'Q', a: ctx.n('C'), b: ctx.n('B'), c: x, pnp: false, bf: 40 }, 'Q1');
    ctx.add({ type: 'Q', a: ctx.n('C'), b: x, c: ctx.n('E'), pnp: false, bf: 40 }, 'Q2');
    ctx.add({ type: 'R', a: x, b: ctx.n('E'), r: 120 }, 'Rbe');
  },
  info: (ctx) => `Vbe ${ctx.vd('B', 'E').toFixed(2)} V · Vce ${ctx.vd('C', 'E').toFixed(2)} V`,
  summary: () => 'TIP120 Darlington',
  build() { return tip120Shared().clone(); },
};

// ------------------------------------------------------------ IR LED 940 nm (invisible to the eye, a faint purple on camera)
function irLedBuild() {
  const g = new THREE.Group();
  const m = new THREE.MeshPhysicalMaterial({ color: 0xbfc8e8, roughness: 0.15, transmission: 0.7, thickness: 3, clearcoat: 1, emissive: 0x9a6bff, emissiveIntensity: 0 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2.5, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), m);
  dome.position.y = 8.6;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 5.6, 24), m);
  body.position.y = 5.8;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(2.9, 2.9, 1, 24), m);
  rim.position.y = 3.5;
  const b = new MeshBuilder();
  b.add(leadGeometry([[-1.27, 3.4, 0], [-1.27, -INSERT, 0]], 0.25, 0.5), M.tin);
  b.add(leadGeometry([[1.27, 3.4, 0], [1.27, -INSERT, 0]], 0.25, 0.5), M.tin);
  g.add(dome, body, rim, b.build());
  g.userData.mat = m;
  return g;
}
const irLed = {
  type: 'led-ir', name: 'IR LED 940 nm', category: 'Semiconductors', simulated: true,
  description: 'Infrared emitter for remotes and break-beam sensors (1.3 V, 20–50 mA). You cannot see it, but phone cameras show a faint purple glow — so does this model.',
  leaded: true, insertDepth: INSERT, defaults: {},
  pins: () => [lead('K', 'Cathode (−)', -1.27), lead('A', 'Anode (+, long leg)', 1.27)],
  roleLabels: { D: 'IR LED' },
  sim(ctx) { ctx.add(ledElement(ctx.n('A'), ctx.n('K'), 'ir'), 'D'); },
  visual(ctx, g) {
    const i = Math.max(0, ctx.current('D'));
    g.userData.mat.emissiveIntensity = 0.5 * ledBrightness(i, 0.03);
    if (i > 0.1) ctx.warn('over', `${ctx.name} is carrying ${(i * 1000).toFixed(0)} mA — add a series resistor (about 100 Ω at 5 V).`);
  },
  reset(g) { g.userData.mat.emissiveIntensity = 0; },
  summary: () => 'IR LED 940 nm',
  build() { return irLedBuild(); },
};

// ------------------------------------------------------------ IR receiver VS1838B (38 kHz demodulator)
const irRxShared = cached(() => {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(6, 6.6, 3, 2, 0.4), KM.black, mat(0, 7.2, 0));
  b.add(new THREE.SphereGeometry(2.3, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), KM.black, mat(0, 7.6, 1.5));
  b.box(6.2, 7, 0.3, KM.steel, mat(0, 7.2, -1.6));
  for (const x of [-P, 0, P]) b.add(leadGeometry([[x * 0.5, 3.9, 0], [x, 2.4, 0], [x, -INSERT, 0]], 0.25, 0.5), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  return g;
});
const irReceiver = {
  type: 'ir-receiver-vs1838b', name: 'IR receiver VS1838B', category: 'Sensors', simulated: true,
  description: '38 kHz infrared remote receiver. OUT idles HIGH and pulses LOW while a remote button is held (click it while running). Pins (dome facing you): OUT, GND, VCC.',
  leaded: true, insertDepth: INSERT, defaults: { button: 0 }, interact: 'press',
  pins: () => [lead('OUT', 'OUT (LOW = IR burst)', -P), lead('GND', 'GND', 0), lead('VCC', 'VCC (2.7–5.5 V)', P)],
  sim(ctx) {
    moduleLoad(ctx, 'VCC', 'GND', 3000);
    if (!ctx.powered('VCC', 'GND', 2.5)) return;
    // While "a remote button" is held, the output toggles like an NEC frame (562 µs bursts, averaged here).
    const burst = ctx.input.pressed && Math.floor((ctx.t || 0) / 2) % 2 === 0;
    digitalOut(ctx, 'OUT', !burst);
  },
  dynamic: true,
  info: (ctx) => (ctx.input.pressed ? 'Receiving IR (OUT pulsing LOW)' : 'Idle (OUT HIGH)'),
  summary: () => 'VS1838B IR receiver',
  build() { return irRxShared().clone(); },
};

// =================================================================== INPUTS

// ------------------------------------------------------------ 12 mm tactile button with a coloured round cap
const BIG_CAPS = { red: 0xd63a3a, blue: 0x2d63c8, yellow: 0xf0c52e, green: 0x2fa354, white: 0xeeeeee, black: 0x222326 };
const bigButtonBase = cached(() => {
  const b = new MeshBuilder();
  b.box(12, 3.6, 12, M.blackMatte, mat(0, 0.3 + 1.8, 0));
  b.box(12.2, 0.3, 12.2, M.steel, mat(0, 4.1, 0));
  b.cylinder(3.6, 3.6, 1.6, M.blackPlastic, mat(0, 4.9, 0), 24);
  for (const x of [-2 * P, 3 * P - P]) for (const z of [-1, 1]) b.add(leadGeometry([[x, 1.2, z * 5], [x, 1.2, z * 6.35], [x, -INSERT, z * 6.35]], 0.35, 0.6), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  return g;
});
const bigButton = {
  type: 'pushbutton-12mm', name: 'Push button 12 mm (with cap)', category: 'Inputs', simulated: true,
  description: 'Large tactile switch with a round coloured cap. Pins on the same side are always joined; pressing connects the two sides. Click and hold while running.',
  leaded: true, insertDepth: INSERT, defaults: { color: 'red' }, interact: 'press',
  pins: () => [
    { id: '1a', label: 'Pin 1a', x: -2 * P, y: 0, z: -6.35, kind: 'lead' }, { id: '1b', label: 'Pin 1b', x: -2 * P, y: 0, z: 6.35, kind: 'lead' },
    { id: '2a', label: 'Pin 2a', x: 2 * P, y: 0, z: -6.35, kind: 'lead' }, { id: '2b', label: 'Pin 2b', x: 2 * P, y: 0, z: 6.35, kind: 'lead' },
  ],
  groups: () => [['1a', '1b'], ['2a', '2b']],
  inspector: [{ key: 'color', label: 'Cap colour', type: 'select', options: Object.keys(BIG_CAPS).map((k) => ({ value: k, label: k[0].toUpperCase() + k.slice(1) })) }],
  roleLabels: { SW: 'Switch' },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1a'), b: ctx.n('2a'), r: ctx.input.pressed ? 0.05 : 1e9 }, 'SW'); },
  info: (ctx) => (ctx.input.pressed ? 'Pressed (closed)' : 'Released (open)'),
  value: (p) => `${p.color} cap`,
  summary: (p) => `12 mm button, ${p.color} cap`,
  build(props) {
    const g = bigButtonBase().clone();
    const capMat = std(BIG_CAPS[props.color] ?? BIG_CAPS.red, 0.4);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.9, 4.2, 40), capMat);
    cap.position.y = 7.6;
    cap.castShadow = true;
    g.add(cap);
    g.userData = { cap, capMat };
    return g;
  },
  update(g, props) { g.userData.capMat.color.setHex(BIG_CAPS[props.color] ?? BIG_CAPS.red); },
  setPressed(g, pressed) { g.userData.cap.position.y = pressed ? 7.0 : 7.6; },
  reset(g) { this.setPressed(g, false); },
};

// ------------------------------------------------------------ 4-position DIP switch (straddles the channel)
function dipSwitchBuild(props) {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(4 * P + 0.4, 4, 9.8, 2, 0.3), std(0xd23a3a, 0.45), mat(0, 2.6, 0));
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * P;
    b.box(1.6, 0.4, 4.6, KM.dark, mat(x, 4.62, 0));
    for (const s of [-1, 1]) b.add(leadGeometry([[x, 0.8, s * 3.81], [x, -INSERT, s * 3.81]], 0.25, 0.4), M.tin);
  }
  const g = new THREE.Group();
  g.add(b.build());
  const levers = [];
  for (let i = 0; i < 4; i++) {
    const lever = new THREE.Mesh(new RoundedBoxGeometry(1.3, 1.3, 1.8, 2, 0.25), KM.white);
    lever.position.set((i - 1.5) * P, 5.2, 0);
    g.add(lever);
    levers.push(lever);
  }
  const lab = canvasTexture(400, 160, (ctx, w, h) => { ctx.clearRect(0, 0, w, h); text(ctx, 'ON', w * 0.12, h * 0.25, h * 0.22, { color: '#fff', weight: 800 }); for (let i = 0; i < 4; i++) text(ctx, String(i + 1), w * (0.14 + i * 0.24), h * 0.82, h * 0.22, { color: '#fff', weight: 800 }); });
  const labMesh = new THREE.Mesh(new THREE.PlaneGeometry(4 * P, 9).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: lab, transparent: true }));
  labMesh.position.y = 4.61;
  g.add(labMesh);
  g.userData.levers = levers;
  return g;
}
const dipSwitch = {
  type: 'dip-switch-4', name: 'DIP switch (4 positions)', category: 'Inputs', simulated: true,
  description: 'Four tiny slide switches in a DIP-8 package — set configuration bits. Switch n connects pin nA (bottom row) to nB (top row) when ON.',
  leaded: true, insertDepth: INSERT, defaults: { s1: 0, s2: 0, s3: 0, s4: 0 },
  pins: () => [1, 2, 3, 4].flatMap((n) => [lead(`${n}A`, `Switch ${n} (A)`, (n - 2.5) * P, 3.81), lead(`${n}B`, `Switch ${n} (B)`, (n - 2.5) * P, -3.81)]),
  inspector: [1, 2, 3, 4].map((n) => ({ key: `s${n}`, label: `Switch ${n}`, type: 'select', options: [{ value: 0, label: 'OFF' }, { value: 1, label: 'ON' }] })),
  sim(ctx) { for (let n = 1; n <= 4; n++) ctx.add({ type: 'R', a: ctx.n(`${n}A`), b: ctx.n(`${n}B`), r: ctx.props[`s${n}`] ? 0.1 : 1e9 }, `S${n}`); },
  value: (p) => [1, 2, 3, 4].map((n) => (p[`s${n}`] ? '1' : '0')).join(''),
  summary: (p) => `DIP ${[1, 2, 3, 4].map((n) => (p[`s${n}`] ? '1' : '0')).join('')}`,
  build(props) { const g = dipSwitchBuild(props); this.update(g, props); return g; },
  update(g, props) { g.userData.levers.forEach((l, i) => { l.position.z = props[`s${i + 1}`] ? -1.4 : 1.4; }); },
};

// =================================================================== OUTPUTS

// ------------------------------------------------------------ traffic-light LED module (built-in resistors)
const tlHeader = { kind: 'lead', bx: 2.5, by: 22 - 3 * P, dir: 'y', pins: [['G', 'Green'], ['Y', 'Yellow'], ['R', 'Red'], ['GND', 'GND']].reverse() };
const trafficLight = moduleDef({
  type: 'traffic-light', name: 'Traffic light LED module', category: 'Outputs',
  description: 'Red, yellow and green 8 mm LEDs with built-in resistors: drive R, Y and G straight from pins (HIGH = on), common GND.',
  spec: { w: 56, d: 22, color: BLACK, lift: 2.5, headers: [tlHeader], draw(Pt) { pads(Pt, tlHeader); tlHeader.pins.forEach(([id], i) => Pt.text(id, 5.8, tlHeader.by - i * P, 0.9, { align: 'left' })); } },
  build(k) {
    k.header(4, tlHeader.bx, tlHeader.by, { dir: 'y', pins: 'down' });
    for (const [bx, label] of [[19, 'R'], [33, 'Y'], [47, 'G']]) { k.smd('R', bx - 5, 4, 1); k.box(10.4, 1, 10.4, KM.black, bx, 12, { round: 0.6 }); }
    return (g) => {
      const leds = {};
      for (const [bx, c, id] of [[19, 0xff2a1a, 'R'], [33, 0xffc21a, 'Y'], [47, 0x25e65a, 'G']]) {
        const d = ledDome(c, 4);
        d.position.set(bx - 28, 2.5 + 1.6 + 1 + 4.8, -(12 - 11));
        g.add(d);
        leds[id] = d.userData.mat;
      }
      g.userData.tl = leds;
    };
  },
  roleLabels: { R: 'Red', Y: 'Yellow', G: 'Green' },
  sim(ctx) {
    for (const [id, color] of [['R', 'red'], ['Y', 'yellow'], ['G', 'green']]) {
      const x = ctx.internal(id);
      ctx.add({ type: 'R', a: ctx.n(id), b: x, r: 220 }, `${id}r`);
      ctx.add(ledElement(x, ctx.n('GND'), color), id);
    }
  },
  visual(ctx, g) { for (const id of ['R', 'Y', 'G']) glow(g.userData.tl[id], ledBrightness(Math.max(0, ctx.current(id)))); },
  reset(g) { for (const id of ['R', 'Y', 'G']) glow(g.userData.tl[id], 0); },
  summary: () => 'Traffic light module',
});

// ------------------------------------------------------------ RGB LED module (KY-016 style, resistors on board)
const rgbHeader = { kind: 'lead', bx: 2.5, by: 15 / 2 + 1.5 * P, dir: 'y', pins: [['B', 'Blue'], ['G', 'Green'], ['R', 'Red'], ['GND', 'GND (−)']] };
const rgbModule = moduleDef({
  type: 'rgb-module', name: 'RGB LED module (KY-016)', category: 'Outputs',
  description: 'Common-cathode RGB LED with series resistors on the board. PWM the R, G and B pins (analogWrite) to mix any colour.',
  spec: { w: 20, d: 15, color: BLACK, lift: 2.5, headers: [rgbHeader], draw(Pt) { pads(Pt, rgbHeader); rgbHeader.pins.forEach(([id], i) => Pt.text(id === 'GND' ? '−' : id, 5.4, rgbHeader.by - i * P, 0.9, { align: 'left' })); } },
  build(k) {
    k.header(4, rgbHeader.bx, rgbHeader.by, { dir: 'y', pins: 'down' });
    k.smd('R', 9, 3, 1); k.smd('R', 11.5, 3, 1); k.smd('R', 14, 3, 1);
    return (g) => {
      const d = ledDome(0xffffff, 2.5);
      d.position.set(4, 2.5 + 1.6 + 3.1, 0);
      g.add(d);
      g.userData.rgb = d.userData.mat;
    };
  },
  roleLabels: { R: 'Red', G: 'Green', B: 'Blue' },
  sim(ctx) {
    for (const [id, color, r] of [['R', 'red', 150], ['G', 'green', 100], ['B', 'blue', 100]]) {
      const x = ctx.internal(id);
      ctx.add({ type: 'R', a: ctx.n(id), b: x, r }, `${id}r`);
      ctx.add(ledElement(x, ctx.n('GND'), color), id);
    }
  },
  visual(ctx, g) {
    const [r, gg, b] = ['R', 'G', 'B'].map((id) => Math.min(1, ledBrightness(Math.max(0, ctx.current(id)))));
    const m = g.userData.rgb;
    m.emissive.setRGB(r, gg, b);
    m.emissiveIntensity = 2.4 * Math.max(r, gg, b);
  },
  reset(g) { g.userData.rgb.emissiveIntensity = 0; },
  summary: () => 'RGB LED module',
});

// ------------------------------------------------------------ active buzzer module (KY-012)
const buzHeader = { kind: 'lead', bx: 2.5, by: 15 / 2 + P, dir: 'y', pins: [['S', 'Signal'], ['+', 'VCC (+)'], ['-', 'GND (−)']] };
const buzzerModule = moduleDef({
  type: 'buzzer-module', name: 'Active buzzer module (KY-012)', category: 'Audio & Voice',
  description: 'Buzzer with its own oscillator and transistor: S HIGH = beep (≈2.3 kHz). Safe to drive straight from a pin.',
  spec: { w: 18.5, d: 15, color: BLACK, lift: 2.5, headers: [buzHeader], draw(Pt) { pads(Pt, buzHeader); buzHeader.pins.forEach(([id], i) => Pt.text(id === '-' ? '−' : id, 5.4, buzHeader.by - i * P, 0.9, { align: 'left' })); } },
  build(k) {
    k.header(3, buzHeader.bx, buzHeader.by, { dir: 'y', pins: 'down' });
    k.cyl(6, 8.5, KM.black, 11.5, 7.5, { segments: 40 });
    k.geo(new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2), KM.dark, 11.5, 7.5, k.T + 8.52);
    k.smd('Q', 5.8, 2, 0);
  },
  sim(ctx) { moduleLoad(ctx, '+', '-', 5000); if (ctx.powered('+', '-', 2.5)) ctx.add({ type: 'R', a: ctx.n('S'), b: ctx.n('-'), r: 4700 }, 'IN'); },
  visual(ctx) { if (ctx.powered('+', '-', 2.5) && ctx.vd('S', '-') > 1.5) ctx.sound(2300); },
  info: (ctx) => (ctx.powered('+', '-', 2.5) && ctx.vd('S', '-') > 1.5 ? 'Beeping (2.3 kHz)' : 'Quiet'),
  summary: () => 'Active buzzer module',
});

// =================================================================== SENSORS

/** I2C sensor breakout (purple/blue boards): pins VCC, GND, SCL, SDA (+ extras). */
function i2cBreakout({ type, name, description, color, w, d, pins, label, chip, defaults, inspector, info, summary, addr }) {
  const header = { kind: 'lead', bx: w / 2 - ((pins.length - 1) / 2) * P, by: 2.2, dir: 'x', pins };
  return moduleDef({
    type, name, category: 'Sensors', description,
    spec: { w, d, color, lift: 2.5, headers: [header], holes: [[2.6, d - 2.6, 1.3], [w - 2.6, d - 2.6, 1.3]], draw(Pt) { pads(Pt, header); pinLabels(Pt, header, { side: 1, size: 0.8 }); Pt.text(label, w / 2, d - 2.4, 1.0); } },
    defaults, inspector, info, summary, i2cAddr: addr,
    build(k) {
      k.header(pins.length, header.bx, header.by, { pins: 'down' });
      chip(k);
      k.smd('R', w / 2 - 4, d * 0.55, 1); k.smd('R', w / 2 + 4, d * 0.55, 1); k.smd('C', w / 2, d * 0.45, 0);
    },
    sim(ctx) { moduleLoad(ctx, 'VCC', 'GND', 20000); },
  });
}
const bmp280 = i2cBreakout({
  type: 'bmp280', name: 'Pressure sensor BMP280 (I2C)', color: PURPLE, w: 15, d: 12, label: 'BMP280', addr: 0x76,
  description: 'Barometric pressure (300–1100 hPa) and temperature sensor. Use Adafruit_BMP280: bmp.begin(0x76); bmp.readTemperature(); bmp.readPressure(); bmp.readAltitude(1013.25).',
  pins: [['VCC', 'VCC (3.3 V)'], ['GND', 'GND'], ['SCL', 'SCL'], ['SDA', 'SDA'], ['CSB', 'CSB'], ['SDO', 'SDO (addr)']],
  chip: (k) => { k.box(2.5, 0.9, 2, KM.steel, 7.5, 6.4, { round: 0.2 }); k.cyl(0.25, 0.92, KM.dark, 7, 6.4, {}); },
  defaults: { celsius: 24, hpa: 1013.25 },
  inspector: [{ key: 'celsius', label: 'Temperature (°C)', type: 'range', min: -40, max: 85, step: 0.1 }, { key: 'hpa', label: 'Pressure (hPa)', type: 'range', min: 300, max: 1100, step: 0.25 }],
  info: (ctx) => `${ctx.props.celsius.toFixed(1)} °C · ${ctx.props.hpa.toFixed(1)} hPa`,
  summary: (p) => `${p.celsius} °C · ${p.hpa} hPa`,
});
const bh1750 = i2cBreakout({
  type: 'bh1750', name: 'Light sensor BH1750 (GY-30)', color: BLUE, w: 18.5, d: 13.9, label: 'GY-30', addr: 0x23,
  description: 'Digital ambient light sensor, 1–65535 lux over I2C. Use the BH1750 library: lightMeter.begin(); lightMeter.readLightLevel();',
  pins: [['VCC', 'VCC'], ['GND', 'GND'], ['SCL', 'SCL'], ['SDA', 'SDA'], ['ADDR', 'ADDR']],
  chip: (k) => { k.box(3, 1, 1.6, KM.dark, 9.25, 7.5, { round: 0.2 }); k.box(1.4, 0.3, 1.0, std(0x6a5f4a, 0.3), 9.25, 7.5, { y0: k.T + 1 }); },
  defaults: { lux: 300 },
  inspector: [{ key: 'lux', label: 'Light (lux)', type: 'range', min: 0, max: 20000, step: 10 }],
  info: (ctx) => `${ctx.props.lux} lux`,
  summary: (p) => `${p.lux} lux`,
});

// ------------------------------------------------------------ DS18B20 (TO-92 one-wire temperature)
const dsShared = cached(() => to92(['DS18B20', '']));
const ds18b20 = {
  type: 'ds18b20', name: 'Temperature sensor DS18B20', category: 'Sensors', simulated: true,
  description: '1-Wire digital thermometer (−55–125 °C, ±0.5 °C). Pins (flat face toward you): GND, DQ, VDD. Needs 4.7 kΩ from DQ to VDD. Use OneWire + DallasTemperature.',
  leaded: true, insertDepth: INSERT, defaults: { celsius: 22.5 },
  pins: () => [lead('GND', 'GND', -P), lead('DQ', 'DQ (data)', 0), lead('VDD', 'VDD (3–5.5 V)', P)],
  inspector: [{ key: 'celsius', label: 'Temperature (°C)', type: 'range', min: -55, max: 125, step: 0.0625 }],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VDD'), b: ctx.n('GND'), r: 5000 }, 'supply'); },
  info: (ctx) => `${ctx.props.celsius.toFixed(2)} °C`,
  value: (p) => `${p.celsius} °C`,
  summary: (p) => `DS18B20 at ${p.celsius} °C`,
  build() { return dsShared().clone(); },
};

const rain = comparatorModule({
  type: 'rain-sensor', name: 'Rain sensor (FC-37)', color: BLUE, label: 'RAIN', prop: 'wet',
  description: 'Rain plate + comparator board. AO drops as water bridges the traces; DO goes LOW above the threshold.',
  range: { label: 'Wetness (%)', min: 0, max: 100, step: 1, def: 0, thr: 40 },
  outFn: (w) => 0.98 - 0.7 * (w / 100), doFn: (v, thr) => v > thr,
  sensor(k) {
    k.box(6, 6, 2, KM.white, 4, 11, { round: 0.3 });
    for (const [z, x] of [[-1.3, 0], [1.3, 0]]) k.cyl(0.4, 6.5, KM.gold, 4 + x, 11 + z, {});
  },
});
const mq135 = comparatorModule({
  type: 'mq135-gas', name: 'Air quality sensor MQ-135', color: BLUE, label: 'MQ-135', prop: 'ppm', load: 33,
  description: 'NH₃, NOx, benzene, smoke and CO₂ sensor. AO rises with pollution; DO goes LOW above the threshold. Heater draws ~150 mA.',
  range: { label: 'Gas (ppm)', min: 10, max: 1000, step: 5, def: 120, thr: 400 },
  outFn: (ppm) => 0.12 + 0.8 * Math.log10(ppm / 10) / 2, doFn: (v, thr) => v > thr,
  sensor(k) {
    k.cyl(9.6, 3, std(0x2f6fd6, 0.6), 14, 11, { segments: 40 });
    k.cyl(9.2, 10, KM.steel, 14, 11, { y0: k.T + 3, segments: 40 });
    k.geo(new THREE.CircleGeometry(8.6, 40).rotateX(-Math.PI / 2), std(0x9aa0a6, 0.6, 0.6), 14, 11, k.T + 13.05);
  },
});
const lineTracker = comparatorModule({
  type: 'line-tcrt5000', name: 'Line tracker TCRT5000', color: BLUE, label: 'TCRT5000', prop: 'reflect',
  description: 'IR reflective sensor for line-following robots. White surface reflects (DO LOW, AO low); a black line absorbs (DO HIGH).',
  range: { label: 'Surface reflectivity (%)', min: 0, max: 100, step: 1, def: 80, thr: 50 },
  outFn: (r) => 0.95 - 0.85 * (r / 100), doFn: (v, thr) => v > thr,
  sensor(k) { k.box(10, 5.8, 5.8, KM.black, 2, 11, { round: 0.3 }); k.cyl(1.4, 0.3, std(0x6a76c8, 0.2), 0, 11, { y0: k.T + 5.8 }); k.cyl(1.4, 0.3, KM.dark, 4, 11, { y0: k.T + 5.8 }); },
});

// ------------------------------------------------------------ water level sensor (analog)
const wlHeader = { kind: 'lead', bx: 10 - P, by: 0, dir: 'x', pins: [['S', 'Signal (analog)'], ['+', 'VCC'], ['-', 'GND']] };
const waterLevel = moduleDef({
  type: 'water-level', name: 'Water level sensor', category: 'Sensors',
  description: 'Exposed parallel traces: the deeper it sits in water, the higher the S voltage. Stands up in the breadboard.',
  spec: {
    w: 20, d: 62, color: RED, mount: 'vertical', lift: 2.5, headers: [wlHeader],
    draw(Pt) {
      pads(Pt, wlHeader); pinLabels(Pt, wlHeader, { side: 1, size: 0.9 });
      for (let i = 0; i < 10; i++) Pt.rect(2.5, 22 + i * 3.6, 15, 1.4, { fill: i % 2 ? '#d6b35c' : '#c9ccd0' });
      Pt.text('WATER LEVEL', 10, 14, 1.2);
    },
  },
  defaults: { depth: 0 },
  inspector: [{ key: 'depth', label: 'Water depth (mm)', type: 'range', min: 0, max: 40, step: 1 }],
  build(k) { k.header(3, wlHeader.bx, wlHeader.by, { pins: 'edge', type: 'male' }); k.statusLed('PWR', 0xff4040, 10, 8); k.smd('Q', 6, 10, 0); },
  sim(ctx) { moduleLoad(ctx, '+', '-', 10000); analogOut(ctx, 'S', Math.min(0.85, ctx.props.depth / 40 * 0.85), '+', '-', 'S'); },
  visual(ctx, g) { setStatusLed(g, 'PWR', ctx.powered('+', '-', 2.5) ? 1 : 0); },
  reset(g) { setStatusLed(g, 'PWR', 0); },
  info: (ctx) => `${ctx.props.depth} mm of water`,
  summary: (p) => `Water ${p.depth} mm`,
});

// ------------------------------------------------------------ SW-420 vibration switch module
const vibration = smallModule({
  type: 'vibration-sw420', name: 'Vibration sensor SW-420', color: BLUE, prop: 'shake', labelOn: 'Shaking (DO HIGH)', labelOff: 'Still (DO LOW)',
  description: 'Spring vibration switch + comparator. DO goes HIGH while the module is shaken. Click it while running to tap the bench.',
  pins: [['DO', 'DO'], ['GND', 'GND'], ['VCC', 'VCC']], out: { pin: 'DO', vcc: 'VCC', gnd: 'GND' }, activeLow: false,
  build(k) { k.cyl(2.6, 7, KM.steel, 4.5, 7.5, { segments: 24 }); },
});

// ------------------------------------------------------------ ACS712 Hall current sensor (5 A)
const acsHeader = { kind: 'lead', bx: 31 - 2.5, by: 11.5 + P, dir: 'y', pins: [['VCC', 'VCC (5 V)'], ['OUT', 'OUT'], ['GND', 'GND']] };
const acs712 = moduleDef({
  type: 'acs712-5a', name: 'Current sensor ACS712 (5 A)', category: 'Sensors',
  description: 'Put it in series with a load using the screw terminals (IP+ → IP−). OUT = 2.5 V + 185 mV per amp: read it with analogRead.',
  spec: {
    w: 31, d: 23, color: RED, lift: 2.5,
    headers: [acsHeader, { kind: 'socket', bx: 4, by: 11.5 + 2.54, dir: 'y', pins: [['IP+', 'IP+ (current in)'], ['IP-', 'IP− (current out)']], pitch: 5.08, height: 9.2 }],
    draw(Pt) { pads(Pt, acsHeader); acsHeader.pins.forEach(([id], i) => Pt.text(id, 26, acsHeader.by - i * P, 0.8, { align: 'right' })); Pt.text('ACS712', 16, 20.5, 1.1); Pt.text('IP+', 9.5, 15, 0.8); Pt.text('IP−', 9.5, 9, 0.8); },
  },
  defaults: {},
  build(k) {
    k.header(3, acsHeader.bx, acsHeader.by, { dir: 'y', pins: 'down' });
    k.box(6, 10, 11, std(0x2f78c8, 0.5), 4, 11.5, { round: 0.4 });
    for (const by of [9, 14]) k.cyl(1.6, 0.6, KM.steel, 4, by, { y0: k.T + 10 });
    k.soic(8, 16, 11.5, ['ACS712', 'ELCTR-05B'], { ry: Math.PI / 2 });
    k.statusLed('PWR', 0xff4040, 22, 4);
  },
  roleLabels: { IP: 'Measured current' },
  sim(ctx) {
    ctx.add({ type: 'R', a: ctx.n('IP+'), b: ctx.n('IP-'), r: 0.0012 }, 'IP');
    moduleLoad(ctx, 'VCC', 'GND', 500);
    if (!ctx.powered('VCC', 'GND', 4)) return;
    const amps = ctx.vd('IP+', 'IP-') / 0.0012;
    const vcc = ctx.vd('VCC', 'GND');
    ctx.add({ type: 'V', a: ctx.n('OUT'), b: ctx.n('GND'), v: Math.max(0, Math.min(vcc, (vcc / 5) * (2.5 + 0.185 * amps))), r: 100 }, 'OUT');
  },
  visual(ctx, g) { setStatusLed(g, 'PWR', ctx.powered('VCC', 'GND', 4) ? 1 : 0); },
  reset(g) { setStatusLed(g, 'PWR', 0); },
  info: (ctx) => `${(ctx.current('IP') * 1000).toFixed(0)} mA through IP+ → IP−`,
  summary: () => 'ACS712 5 A',
});

// ------------------------------------------------------------ pulse (heartbeat) sensor
const pulseHeader = { kind: 'lead', bx: 8 - P, by: 1.5, dir: 'x', pins: [['S', 'Signal (analog)'], ['+', 'VCC'], ['-', 'GND']] };
const pulseSensor = moduleDef({
  type: 'pulse-sensor', name: 'Pulse sensor (heartbeat)', category: 'Sensors',
  description: 'Optical heart-rate sensor: green LED + light sensor. S carries the pulse waveform around VCC/2 — count the peaks to get beats per minute.',
  spec: {
    w: 16, d: 16, color: '#2a64c8', lift: 2.5, headers: [pulseHeader],
    outline: Array.from({ length: 40 }, (_, i) => [8 + 8 * Math.cos((i / 40) * Math.PI * 2), 8 + 8 * Math.sin((i / 40) * Math.PI * 2)]),
    draw(Pt) { pads(Pt, pulseHeader); Pt.text('♥', 8, 10.5, 4, { color: '#ffffff' }); },
  },
  defaults: { bpm: 72, finger: 1 },
  inspector: [{ key: 'bpm', label: 'Heart rate (bpm)', type: 'range', min: 40, max: 180, step: 1 }, { key: 'finger', label: 'Finger', type: 'select', options: [{ value: 1, label: 'On the sensor' }, { value: 0, label: 'Removed' }] }],
  build(k) {
    k.header(3, pulseHeader.bx, pulseHeader.by, { pins: 'down' });
    k.box(3, 0.8, 2, std(0xf5f5f0, 0.3), 8, 8, { round: 0.2 });
    k.statusLed('LED', 0x3dff6a, 8, 11);
  },
  dynamic: true,
  sim(ctx) {
    moduleLoad(ctx, '+', '-', 1500);
    const t = (ctx.t || 0) / 1000 * (ctx.props.bpm / 60);
    const ph = t - Math.floor(t);
    // Systolic peak followed by the dicrotic notch.
    const beat = Math.exp(-((ph - 0.12) ** 2) / 0.002) + 0.35 * Math.exp(-((ph - 0.35) ** 2) / 0.004);
    analogOut(ctx, 'S', ctx.props.finger ? 0.5 + 0.3 * beat - 0.08 : 0.5, '+', '-', 'S');
  },
  visual(ctx, g) { setStatusLed(g, 'LED', ctx.powered('+', '-', 2.5) ? 1 : 0); },
  reset(g) { setStatusLed(g, 'LED', 0); },
  info: (ctx) => (ctx.props.finger ? `${ctx.props.bpm} bpm` : 'No finger'),
  summary: (p) => `${p.bpm} bpm`,
});

// ------------------------------------------------------------ LDR light module (3 pins, analog)
const ldrHeader = { kind: 'lead', bx: 2.5, by: 15 / 2 + P, dir: 'y', pins: [['S', 'Signal (analog)'], ['+', 'VCC'], ['-', 'GND']] };
const ldrModule = moduleDef({
  type: 'ldr-module', name: 'Light sensor module (KY-018)', category: 'Sensors',
  description: 'Photoresistor + 10 kΩ divider on a small board. S voltage falls as the light gets brighter.',
  spec: { w: 18.5, d: 15, color: BLACK, lift: 2.5, headers: [ldrHeader], draw(Pt) { pads(Pt, ldrHeader); ldrHeader.pins.forEach(([id], i) => Pt.text(id === '-' ? '−' : id, 5.4, ldrHeader.by - i * P, 0.9, { align: 'left' })); } },
  defaults: { lux: 200 },
  inspector: [{ key: 'lux', label: 'Light (lux)', type: 'range', min: 0, max: 10000, step: 5 }],
  build(k) {
    k.cyl(2.5, 2, std(0xe8d8b0, 0.4), 13, 7.5, { y0: k.T + 3, segments: 24 });
    k.geo(new THREE.CircleGeometry(2.3, 24).rotateX(-Math.PI / 2), std(0xc0572c, 0.5), 13, 7.5, k.T + 5.02);
    k.smd('R', 8, 3, 0);
    k.header(3, ldrHeader.bx, ldrHeader.by, { dir: 'y', pins: 'down' });
  },
  sim(ctx) {
    // + → 10 kΩ → S → LDR → − (S falls in bright light).
    const ldr = Math.min(1e6, 1e4 * Math.pow(Math.max(ctx.props.lux, 0.01) / 10, -0.75));
    ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('S'), r: 10000 }, 'R');
    ctx.add({ type: 'R', a: ctx.n('S'), b: ctx.n('-'), r: ldr }, 'LDR');
  },
  info: (ctx) => `${ctx.props.lux} lux`,
  summary: (p) => `Light ${p.lux} lux`,
});

// =================================================================== MOTORS

// ------------------------------------------------------------ MG996R metal-gear servo (same connector as the SG90)
function mg996Build() {
  const body = std(0x1d1f22, 0.45);
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(40.7, 36.5, 19.7, 2, 0.8), body, mat(0, 18.25, 0));
  b.add(new RoundedBoxGeometry(54.5, 2.6, 19.7, 2, 0.5), body, mat(0, 28, 0));
  b.add(new RoundedBoxGeometry(22, 6.4, 18, 2, 3), body, mat(9.5 - 2, 39.6, 0));
  b.cylinder(3, 3, 3.5, KM.steel, mat(9.5, 44.3, 0), 24);
  for (const s of [-1, 1]) for (const z of [-5, 5]) b.add(new THREE.CylinderGeometry(1.3, 1.3, 2.8, 16), KM.black, mat(s * 24, 28, z));
  b.add(new RoundedBoxGeometry(7.6, 14, 2.6, 2, 0.3), KM.black, mat(SERVO_CONN.x, 7, SERVO_CONN.z));
  const g = new THREE.Group();
  g.add(b.build());
  [0x6b3a1f, 0xd42a2a, 0xf07c1a].forEach((c, i) => g.add(cable([[-20.5, 4 + i * 0.1, -1.2 + i * 1.2], [-26, 1, 6 + i], [-30, 1, 12 + i], [SERVO_CONN.x - P + i * P, 14.5, SERVO_CONN.z]], c, 0.55)));
  const horn = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 10.5, 2, 40), KM.white);
  const mark = new THREE.Mesh(new THREE.BoxGeometry(10, 2.1, 2), std(0x2a2c2f, 0.5));
  mark.position.x = 5;
  horn.add(disc, mark);
  horn.position.set(9.5, 47, 0);
  g.add(horn);
  const label = canvasTexture(500, 160, (ctx, w, h) => { ctx.clearRect(0, 0, w, h); text(ctx, 'TowerPro MG996R', w / 2, h * 0.38, h * 0.24, { color: '#e8eef8', weight: 800 }); text(ctx, 'Metal gear · 11 kg·cm', w / 2, h * 0.72, h * 0.17, { color: '#b9c2cf' }); });
  const lab = new THREE.Mesh(new THREE.PlaneGeometry(34, 11), new THREE.MeshStandardMaterial({ map: label, transparent: true }));
  lab.position.set(0, 15, 9.9);
  g.add(lab);
  g.userData.horn = horn;
  return g;
}
const mg996r = {
  ...sg90,
  type: 'servo-mg996r', name: 'Servo motor MG996R (metal gear)', category: 'Motors',
  description: 'High-torque metal-gear servo (11 kg·cm at 6 V), 0–180°. Same wiring as the SG90 (brown GND, red +5–6 V, orange signal) but needs a separate supply: it draws up to 2.5 A.',
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 60 }, 'supply'); },
  summary: () => 'MG996R servo',
  build() { return mg996Build(); },
};

// ------------------------------------------------------------ NEMA 17 stepper + A4988 driver
const a4988Rows = { left: [['EN', 'EN (LOW = on)'], ['MS1', 'MS1'], ['MS2', 'MS2'], ['MS3', 'MS3'], ['RST', 'RST'], ['SLP', 'SLEEP'], ['STEP', 'STEP'], ['DIR', 'DIR']],
  right: [['VMOT', 'VMOT (8–35 V)'], ['GND', 'GND (motor)'], ['2B', '2B'], ['2A', '2A'], ['1A', '1A'], ['1B', '1B'], ['VDD', 'VDD (logic)'], ['GND_L', 'GND (logic)']] };
const a4988Spec = {
  w: 20.3, d: 15.2, color: GREEN, lift: 2.5,
  headers: [
    { kind: 'lead', bx: 10.15 - 3.5 * P, by: 7.6 - 3.81, dir: 'x', pins: a4988Rows.left },
    { kind: 'lead', bx: 10.15 - 3.5 * P, by: 7.6 + 3.81, dir: 'x', pins: a4988Rows.right.slice().reverse() },
  ],
  draw(Pt) {
    for (const h of a4988Spec.headers) pads(Pt, h);
    a4988Rows.left.forEach(([id], i) => Pt.text(id, 10.15 - 3.5 * P + i * P, 7.6 - 3.81 + 1.7, 0.6, { rotate: -Math.PI / 2, align: 'left' }));
    a4988Rows.right.slice().reverse().forEach(([id], i) => Pt.text(id.replace('_L', ''), 10.15 - 3.5 * P + i * P, 7.6 + 3.81 - 1.7, 0.6, { rotate: -Math.PI / 2, align: 'right' }));
  },
};
const MICRO = { '000': 1, '100': 2, '010': 4, '110': 8, '111': 16 };
const a4988 = moduleDef({
  type: 'a4988-driver', name: 'Stepper driver A4988', category: 'Motors',
  description: 'Bipolar stepper driver: each rising edge on STEP moves the motor one (micro)step in the direction set by DIR. Tie RST to SLP; MS1–MS3 choose 1/1…1/16 microstepping. Motor coils on 1A/1B and 2A/2B.',
  spec: a4988Spec, groups: [['GND', 'GND_L']],
  build(k) {
    k.header(8, a4988Spec.headers[0].bx, a4988Spec.headers[0].by, { pins: 'down' });
    k.header(8, a4988Spec.headers[1].bx, a4988Spec.headers[1].by, { pins: 'down' });
    k.quad(5, 10.15, 7.6, ['A4988'], { legs: 0, h: 0.9 });
    k.box(5.6, 3, 5.6, KM.steel, 10.15, 7.6, { y0: k.T + 0.9, round: 0.3 });
    for (let i = 0; i < 4; i++) k.box(0.9, 2, 5.6, KM.steel, 10.15 - 2.1 + i * 1.4, 7.6, { y0: k.T + 3.9 });
    k.cyl(1.2, 0.8, std(0xd9b45a, 0.3, 0.8), 16.5, 3.8, {});
  },
  onPin(ctx, pin, level) {
    if (pin !== 'STEP' || !level) return;
    const s = ctx.state;
    if (ctx.logic('EN') || !ctx.logic('SLP') || !ctx.logic('RST') || !ctx.powered('VMOT', 'GND', 7)) return;
    const micro = MICRO[`${ctx.logic('MS1')}${ctx.logic('MS2')}${ctx.logic('MS3')}`] ?? 1;
    s.pos = (s.pos || 0) + (ctx.logic('DIR') ? 1 : -1) / micro;
  },
  sim(ctx) {
    moduleLoad(ctx, 'VDD', 'GND', 50000);
    // On-board resistors: SLEEP pulled up, EN and MS1–MS3 pulled down (tie RST to SLP as on the real board).
    ctx.add({ type: 'R', a: ctx.n('SLP'), b: ctx.n('VDD'), r: 10000 }, 'pu');
    for (const pin of ['EN', 'MS1', 'MS2', 'MS3']) ctx.add({ type: 'R', a: ctx.n(pin), b: ctx.n('GND'), r: 100000 }, `pd${pin}`);
    if (ctx.powered('VMOT', 'GND', 7) && !ctx.logic('EN')) {
      ctx.add({ type: 'R', a: ctx.n('1A'), b: ctx.n('1B'), r: 2.8 }, 'coil1');
      ctx.add({ type: 'R', a: ctx.n('VMOT'), b: ctx.n('GND'), r: 30 }, 'VM');
    }
  },
  info: (ctx) => `Position ${(ctx.state.pos || 0).toFixed(2)} steps (${(((ctx.state.pos || 0) * 1.8) % 360).toFixed(1)}°)`,
  summary: () => 'A4988 stepper driver',
});

function nemaBuild() {
  const b = new MeshBuilder();
  const S = 42.3;
  b.add(new RoundedBoxGeometry(S, S, 12, 2, 2.5), KM.dark, mat(0, S / 2, 4));
  b.add(new RoundedBoxGeometry(S, S, 16, 2, 2.5), std(0x111214, 0.4, 0.4), mat(0, S / 2, -10));
  b.add(new RoundedBoxGeometry(S, S, 12, 2, 2.5), KM.dark, mat(0, S / 2, -24));
  b.cylinder(11, 11, 2, KM.steel, mat(0, S / 2, 10.9, Math.PI / 2, 0, 0), 32);
  for (const [x, y] of [[-15.5, 15.5], [15.5, 15.5], [-15.5, -15.5], [15.5, -15.5]]) b.cylinder(1.5, 1.5, 0.5, KM.black, mat(x, S / 2 + y, 10.2, Math.PI / 2, 0, 0), 16);
  // 4-pin connector on the back with the lead wires running to a female housing on the bench.
  b.box(10, 6, 4, std(0xf2f0e8, 0.5), mat(0, 6, -30.5));
  b.add(new RoundedBoxGeometry(10.2, 14, 2.6, 2, 0.3), KM.black, mat(0, 7, -52));
  const g = new THREE.Group();
  g.add(b.build());
  [0x1e1e20, 0x2f8f46, 0xd42a2a, 0x2766d6].forEach((c, i) => g.add(cable([[-3.75 + i * 2.5, 5, -32], [-3.75 + i * 2.5, 3, -40], [-3.81 + i * P, 14.5, -52]], c, 0.55)));
  const shaft = new THREE.Group();
  const sh = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 22, 20).rotateX(Math.PI / 2), KM.steel);
  sh.position.z = 11;
  const flat = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.2, 15), std(0xe0503e, 0.4));
  flat.position.set(0, 2.2, 14);
  const pulley = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 7, 28).rotateX(Math.PI / 2), std(0xb4b8bd, 0.3, 0.8));
  pulley.position.z = 19;
  shaft.add(sh, flat, pulley);
  shaft.position.set(0, S / 2, 11);
  g.add(shaft);
  g.userData.shaft = shaft;
  return g;
}
const nema17 = {
  type: 'stepper-nema17', name: 'Stepper motor NEMA 17', category: 'Motors', simulated: true,
  description: '1.8° (200 steps/rev) bipolar stepper, 1.5 A per phase. Wire coil A to the driver\'s 1A/1B and coil B to 2A/2B (black/green = A, red/blue = B).',
  leaded: false, defaults: {},
  pins: () => [term('A+', 'Black: coil A+', -3.81, 14, -52, 'socket'), term('A-', 'Green: coil A−', -1.27, 14, -52, 'socket'),
    term('B+', 'Red: coil B+', 1.27, 14, -52, 'socket'), term('B-', 'Blue: coil B−', 3.81, 14, -52, 'socket')],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('A+'), b: ctx.n('A-'), r: 2.8 }, 'A'); ctx.add({ type: 'R', a: ctx.n('B+'), b: ctx.n('B-'), r: 2.8 }, 'B'); },
  visual(ctx, g) {
    // Find the driver whose coil outputs are wired to this motor.
    let pos = null;
    for (const p of Object.values(ctx.sim.store.state.parts)) {
      if (p.type !== 'a4988-driver') continue;
      const n = (pin) => ctx.sim.world.netlist.netOf.get(`${p.id}:${pin}`);
      if (n('1A') === ctx.n('A+') || n('1B') === ctx.n('A-') || n('1A') === ctx.n('A-')) { pos = ctx.sim.partState(p.id).pos || 0; break; }
    }
    if (pos === null) return;
    const target = (pos * 1.8 * Math.PI) / 180;
    const prev = ctx.state.angle ?? 0;
    ctx.state.angle = target;
    g.userData.shaft.rotation.z = -target;
    if (Math.abs(target - prev) > 1e-4) ctx.sound(220 + 60 * Math.min(5, Math.abs(target - prev) * 30), { type: 'square', volume: 0.15 });
  },
  reset(g) { g.userData.shaft.rotation.z = 0; },
  info: (ctx) => `Shaft at ${(((ctx.state.angle || 0) * 180) / Math.PI).toFixed(1)}°`,
  summary: () => 'NEMA 17 stepper',
  build() { return nemaBuild(); },
};

// ------------------------------------------------------------ 5 V fan and mini water pump (DC loads)
function fanBuild() {
  const b = new MeshBuilder();
  const frame = std(0x222326, 0.5);
  const S = 40;
  b.box(S, 3, S, frame, mat(0, 1.5, 0));
  b.box(S, 3, S, frame, mat(0, 10.5, 0));
  for (const [x, z] of [[-17, -17], [17, -17], [-17, 17], [17, 17]]) b.box(6, 6, 6, frame, mat(x, 6, z));
  b.cylinder(8, 8, 9, frame, mat(0, 6, 0), 32);
  const g = new THREE.Group();
  g.add(b.build());
  const ring = new THREE.Mesh(new THREE.TorusGeometry(19.3, 0.9, 8, 48).rotateX(Math.PI / 2), frame);
  ring.position.y = 10.5;
  g.add(ring);
  const rotor = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(10, 0.8, 5), std(0x2b2d31, 0.45));
    blade.position.set(13, 0, 0);
    blade.rotation.x = 0.45;
    const arm = new THREE.Group();
    arm.add(blade);
    arm.rotation.y = (i / 7) * Math.PI * 2;
    rotor.add(arm);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.2, 1, 32), KM.white);
  hub.position.y = 5;
  rotor.add(hub);
  rotor.position.y = 6.5;
  g.add(rotor);
  g.add(cable([[-8, 8, 19], [-12, 3, 26], [-16, 1, 30]], 0xd42a2a, 0.5), cable([[-6, 8, 19], [-10, 3, 26], [-13.5, 1, 30]], 0x1e1e20, 0.5));
  g.userData.rotor = rotor;
  return g;
}
const fan = {
  type: 'fan-5v', name: 'Cooling fan 5 V (40 mm)', category: 'Motors', simulated: true,
  description: 'Brushless 40 × 40 × 10 mm fan (5 V, 0.1 A). Red +, black −. Switch it with a transistor or MOSFET.',
  leaded: false, defaults: {},
  pins: () => [term('+', 'Red: +5 V', -16, 1.2, 30, 'terminal'), term('-', 'Black: GND', -13.5, 1.2, 30, 'terminal')],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 50 }, 'M'); },
  visual(ctx, g) {
    const v = Math.max(0, ctx.vd('+', '-'));
    const rpm = v < 2 ? 0 : 6000 * Math.min(1.2, v / 5);
    ctx.state.angle = (ctx.state.angle || 0) + (rpm / 60) * Math.PI * 2 * (ctx.dt / 1000) / 25;
    g.userData.rotor.rotation.y = ctx.state.angle;
    if (rpm > 0) ctx.sound(90 + rpm / 120, { type: 'triangle', volume: 0.12 });
  },
  info: (ctx) => `${ctx.vd('+', '-').toFixed(2)} V → ${ctx.vd('+', '-') < 2 ? 0 : Math.round(6000 * Math.min(1.2, ctx.vd('+', '-') / 5))} rpm`,
  summary: () => '5 V fan',
  build() { return fanBuild(); },
};

function pumpBuild() {
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(12, 12, 30, 40).rotateZ(Math.PI / 2), std(0x2a2c2f, 0.4), mat(0, 12, 0));
  b.add(new THREE.CylinderGeometry(9, 9, 6, 32).rotateZ(Math.PI / 2), std(0x2a2c2f, 0.4), mat(18, 12, 0));
  b.add(new THREE.CylinderGeometry(3.5, 3.5, 12, 20), std(0x2a2c2f, 0.4), mat(18, 24, 0));
  b.add(new THREE.CylinderGeometry(4.5, 4.5, 18, 20), new THREE.MeshPhysicalMaterial({ color: 0xd8f0ff, roughness: 0.05, transmission: 0.8, thickness: 1, transparent: true, opacity: 0.6 }), mat(18, 36, 0));
  for (let i = 0; i < 6; i++) b.box(0.8, 6, 1.6, KM.black, mat(19 + (i % 2) * 0.5, 9, -4 + i * 1.6));
  const g = new THREE.Group();
  g.add(b.build());
  g.add(cable([[-15, 14, 2], [-24, 4, 10], [-30, 1, 16]], 0xd42a2a, 0.5), cable([[-15, 14, -2], [-24, 4, 12], [-27.5, 1, 16]], 0x1e1e20, 0.5));
  const water = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 16, 16), new THREE.MeshStandardMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.0, emissive: 0x1a60c0, emissiveIntensity: 0.2 }));
  water.position.set(18, 36, 0);
  g.add(water);
  g.userData.water = water;
  return g;
}
const pump = {
  type: 'water-pump', name: 'Mini water pump 3–6 V', category: 'Motors', simulated: true,
  description: 'Submersible DC pump (≈120 L/h at 5 V, 0.2 A). Red +, black −. Drive it through a transistor/MOSFET with a flyback diode — the tube fills with water when it runs.',
  leaded: false, defaults: {},
  pins: () => [term('+', 'Red: +', -30, 1.2, 16, 'terminal'), term('-', 'Black: −', -27.5, 1.2, 16, 'terminal')],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 25 }, 'M'); },
  visual(ctx, g) {
    const v = Math.max(0, ctx.vd('+', '-'));
    g.userData.water.material.opacity = v > 2 ? 0.75 : 0;
    if (v > 2) ctx.sound(140 + v * 20, { type: 'sawtooth', volume: 0.12 });
  },
  reset(g) { g.userData.water.material.opacity = 0; },
  info: (ctx) => `${ctx.vd('+', '-').toFixed(2)} V → ${Math.max(0, Math.round((ctx.vd('+', '-') - 2) * 40))} L/h`,
  summary: () => 'Water pump',
  build() { return pumpBuild(); },
};

// =================================================================== POWER

/** Battery holder with flying leads ending in male pins that plug into the breadboard. */
function holderBuild({ w, d, h, cells, coin }) {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(w, h, d, 2, 0.8), KM.black, mat(0, h / 2, 0));
  if (coin) {
    b.cylinder(10, 10, 3.2, KM.steel, mat(0, h + 1.6, 0), 40);
    b.box(6, 0.5, 14, KM.steel, mat(-8, h + 3.4, 0));
  } else {
    for (let i = 0; i < cells; i++) {
      const z = (i - (cells - 1) / 2) * 14.5;
      b.add(new THREE.CylinderGeometry(7.2, 7.2, 46, 32).rotateZ(Math.PI / 2), std(i % 2 ? 0x2a2a2a : 0x1e5cb8, 0.4, 0.2), mat(0, h + 3.2, z));
      b.add(new THREE.CylinderGeometry(2.2, 2.2, 1.6, 16).rotateZ(Math.PI / 2), KM.steel, mat(24 * (i % 2 ? -1 : 1), h + 3.2, z));
    }
  }
  const g = new THREE.Group();
  g.add(b.build());
  const x0 = -w / 2 - 6;
  g.add(cable([[-w / 2, 2, -2], [x0 - 4, 1.5, -6], [-w / 2 - 14, 4, -1.27 - 6], [-w / 2 - 16, 0.8, -1.27]], 0xd42a2a, 0.5));
  g.add(cable([[-w / 2, 2, 2], [x0 - 4, 1.5, 6], [-w / 2 - 14, 4, 1.27 + 6], [-w / 2 - 16, 0.8, 1.27]], 0x1e1e20, 0.5));
  return g;
}
function holder({ type, name, description, volts, r, size, label, coin = false, cells = 2 }) {
  const shared = cached(() => holderBuild({ ...size, cells, coin }));
  const x = -size.w / 2 - 16;
  return {
    type, name, category: 'Power', simulated: true, description, leaded: true, insertDepth: INSERT, defaults: {},
    pins: () => [lead('+', `+${volts} V (red)`, x, -1.27), lead('-', 'GND (black)', x, 1.27)],
    groundPin: '-',
    roleLabels: { BAT: 'Battery' },
    sim(ctx) { ctx.add({ type: 'V', a: ctx.n('+'), b: ctx.n('-'), v: volts, r }, 'BAT'); },
    info: (ctx) => `${ctx.vd('+', '-').toFixed(2)} V, ${(Math.abs(ctx.current('BAT')) * 1000).toFixed(1)} mA`,
    value: () => `${volts} V`,
    summary: () => label,
    build() { return shared().clone(); },
  };
}
const aa2 = holder({ type: 'battery-2aa', name: '2×AA battery holder (3 V)', volts: 3, r: 0.3, size: { w: 58, d: 31, h: 2 }, label: '2×AA, 3 V', description: 'Two AA cells in series: 3 V for 3.3 V boards, small motors and LEDs.' });
const cr2032 = holder({ type: 'battery-cr2032', name: 'Coin cell CR2032 holder (3 V)', volts: 3, r: 15, coin: true, size: { w: 24, d: 22, h: 4 }, label: 'CR2032, 3 V', description: '3 V lithium coin cell (225 mAh). High internal resistance (~15 Ω): fine for an LED or a sensor, not for motors.' });

/** Three-terminal power module with screw/pin terminals: VIN, GND, VOUT. */
const amsHeader = { kind: 'lead', bx: 12 - P, by: 2, dir: 'x', pins: [['VIN', 'VIN (4.5–12 V)'], ['GND', 'GND'], ['VOUT', 'VOUT 3.3 V']] };
const ams1117 = moduleDef({
  type: 'ams1117-3v3', name: 'AMS1117 3.3 V regulator module', category: 'Power',
  description: 'Low-dropout 3.3 V / 800 mA regulator board: feeds ESP32/ESP8266/3.3 V sensors from 5 V. Needs ≥ 4.5 V on VIN.',
  spec: { w: 24, d: 12, color: BLUE, lift: 2.5, headers: [amsHeader], draw(Pt) { pads(Pt, amsHeader); pinLabels(Pt, amsHeader, { side: 1, size: 0.75 }); } },
  build(k) { k.header(3, amsHeader.bx, amsHeader.by, { pins: 'down' }); k.soic(4, 12, 8, ['AMS1117', '3.3'], {}); k.box(6.5, 1.5, 3.5, KM.steel, 12, 10.6, {}); k.ecap(4, 8, { r: 2, h: 3.5, label: ['10', ''] }); k.ecap(20, 8, { r: 2, h: 3.5, label: ['10', ''] }); k.statusLed('PWR', 0xff4040, 12, 4.5); },
  roleLabels: { OUT: 'Output' },
  sim(ctx) {
    const vin = ctx.vd('VIN', 'GND');
    ctx.add({ type: 'R', a: ctx.n('VIN'), b: ctx.n('GND'), r: 2000 }, 'Q');
    if (vin > 1.5) ctx.add({ type: 'V', a: ctx.n('VOUT'), b: ctx.n('GND'), v: Math.min(3.3, Math.max(0, vin - 1.1)), r: 0.1 }, 'OUT');
  },
  visual(ctx, g) { setStatusLed(g, 'PWR', ctx.vd('VIN', 'GND') > 2 ? 1 : 0); },
  reset(g) { setStatusLed(g, 'PWR', 0); },
  info: (ctx) => `VIN ${ctx.vd('VIN', 'GND').toFixed(2)} V → ${ctx.vd('VOUT', 'GND').toFixed(2)} V`,
  summary: () => 'AMS1117 3.3 V',
});

const mt3608 = moduleDef({
  type: 'mt3608-boost', name: 'Boost converter MT3608', category: 'Power',
  description: 'Step-up DC-DC converter (2–24 V in, up to 28 V out, 2 A switch). Turn the trimpot (Output voltage) to set OUT; it must be above VIN.',
  spec: {
    w: 37, d: 17, color: BLUE,
    headers: [
      { kind: 'terminal', bx: 2.2, by: 14.5, dir: 'x', pins: [['VIN+', 'VIN+']] }, { kind: 'terminal', bx: 2.2, by: 2.5, dir: 'x', pins: [['VIN-', 'VIN−']] },
      { kind: 'terminal', bx: 34.8, by: 14.5, dir: 'x', pins: [['VOUT+', 'VOUT+']] }, { kind: 'terminal', bx: 34.8, by: 2.5, dir: 'x', pins: [['VOUT-', 'VOUT−']] },
    ],
    draw(Pt) { Pt.text('VIN+', 6.6, 14.5, 0.9); Pt.text('VIN−', 6.6, 2.5, 0.9); Pt.text('VOUT+', 30, 14.5, 0.9); Pt.text('VOUT−', 30, 2.5, 0.9); Pt.text('MT3608', 18.5, 8.5, 1); },
  },
  groups: [['VIN-', 'VOUT-']],
  defaults: { vout: 12 },
  inspector: [{ key: 'vout', label: 'Output voltage (trimpot)', type: 'range', min: 3, max: 28, step: 0.1 }],
  build(k) {
    for (const [bx, by] of [[2.2, 14.5], [2.2, 2.5], [34.8, 14.5], [34.8, 2.5]]) k.header(1, bx, by, { pins: 'up' });
    k.box(9.5, 10, 4.8, std(0x2f6fd6, 0.45), 18.5, 12.2, { round: 0.4 });
    k.cyl(1.4, 1, std(0xd9b45a, 0.3, 0.8), 15.5, 12.2, { y0: k.T + 10 });
    k.smd('L', 11, 5.5, 0); k.soic(6, 20, 5, ['B628'], {}); k.smd('D', 26, 6, 1); k.smd('C', 8.5, 10, 1); k.smd('C', 29, 10, 1);
  },
  sim(ctx) {
    const vin = ctx.vd('VIN+', 'VIN-');
    if (vin < 2) return;
    const vout = Math.max(vin - 0.4, ctx.props.vout);
    ctx.add({ type: 'R', a: ctx.n('VIN+'), b: ctx.n('VIN-'), r: 1500 }, 'supply');
    ctx.add({ type: 'V', a: ctx.n('VOUT+'), b: ctx.n('VOUT-'), v: vout, r: 0.2 }, 'OUT');
  },
  info: (ctx) => `Set to ${ctx.props.vout.toFixed(1)} V`,
  value: (p) => `→ ${p.vout.toFixed(1)} V`,
  summary: (p) => `Boost → ${p.vout.toFixed(1)} V`,
});

// ------------------------------------------------------------ small solar panel (6 V, 1 W)
function solarBuild() {
  const g = new THREE.Group();
  const tex = canvasTexture(440, 340, (ctx, w, h) => {
    ctx.fillStyle = '#0e1a33'; ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < 4; x++) for (let y = 0; y < 3; y++) {
      const cx = 12 + x * (w - 24) / 4, cy = 12 + y * (h - 24) / 3;
      const grd = ctx.createLinearGradient(cx, cy, cx + 100, cy + 100);
      grd.addColorStop(0, '#1d3c78'); grd.addColorStop(1, '#122a58');
      ctx.fillStyle = grd; ctx.fillRect(cx + 3, cy + 3, (w - 24) / 4 - 6, (h - 24) / 3 - 6);
      ctx.strokeStyle = 'rgba(200,210,230,0.35)'; ctx.lineWidth = 1.5;
      for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(cx + 3, cy + i * ((h - 24) / 3) / 6); ctx.lineTo(cx + (w - 24) / 4 - 3, cy + i * ((h - 24) / 3) / 6); ctx.stroke(); }
    }
  });
  const top = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
  const side = std(0xc8ccd0, 0.35, 0.8);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(110, 3, 85), [side, side, top, side, side, side]);
  panel.position.y = 1.5;
  panel.castShadow = panel.receiveShadow = true;
  g.add(panel);
  const box = new THREE.Mesh(new RoundedBoxGeometry(12, 3, 8, 2, 0.5), KM.black);
  box.position.set(-40, 4, 30);
  g.add(box, cable([[-46, 4, 30], [-58, 2, 33], [-66, 1, 34]], 0xd42a2a, 0.5), cable([[-46, 4, 28], [-58, 2, 30], [-66, 1, 31.5]], 0x1e1e20, 0.5));
  return g;
}
const solar = {
  type: 'solar-panel-6v', name: 'Solar panel 6 V 1 W', category: 'Power', simulated: true,
  description: 'Mono-crystalline panel: about 6.8 V open-circuit and 170 mA in full sun. Output falls with the light level (set it in Properties).',
  leaded: false, defaults: { sun: 100 },
  pins: () => [term('+', 'Red: +', -66, 1.2, 34, 'terminal'), term('-', 'Black: −', -66, 1.2, 31.5, 'terminal')],
  groundPin: '-',
  inspector: [{ key: 'sun', label: 'Sunlight (%)', type: 'range', min: 0, max: 100, step: 1 }],
  roleLabels: { PV: 'Panel' },
  sim(ctx) {
    if (!ctx.running) return;
    const k = ctx.props.sun / 100;
    if (k <= 0) return;
    // Current-limited source: Voc scales gently with light, short-circuit current with irradiance.
    ctx.add({ type: 'V', a: ctx.n('+'), b: ctx.n('-'), v: 6.8 * Math.min(1, 0.75 + 0.25 * k), r: 6.8 / (0.17 * k) }, 'PV');
  },
  info: (ctx) => `${ctx.vd('+', '-').toFixed(2)} V · ${(Math.abs(ctx.current('PV')) * 1000).toFixed(0)} mA at ${ctx.props.sun} % sun`,
  value: (p) => `${p.sun}% sun`,
  summary: (p) => `Solar panel, ${p.sun} % sun`,
  build() { return solarBuild(); },
};

// =================================================================== CONNECTORS & HARDWARE

const terminal3Shared = cached(() => {
  const b = new MeshBuilder();
  const blue = std(0x2f78c8, 0.5);
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 5.08;
    b.add(new RoundedBoxGeometry(5, 10, 7.6, 2, 0.4), blue, mat(x, 5, 0));
    b.cylinder(1.6, 1.6, 0.6, KM.steel, mat(x, 10.1, -1.4), 18);
    b.box(2.6, 0.4, 0.5, KM.dark, mat(x, 10.45, -1.4));
    b.box(3.4, 3.4, 0.3, KM.dark, mat(x, 5.5, 3.82));
    b.add(leadGeometry([[x, 0.5, 0], [x, -INSERT, 0]], 0.4, 0.5), M.tin);
  }
  const g = new THREE.Group();
  g.add(b.build());
  return g;
});
const terminal3 = {
  type: 'screw-terminal-3', name: 'Screw terminal (3-way)', category: 'Connectors', simulated: true,
  description: '5.08 mm 3-way screw terminal: clamp power or sensor leads; each screw connects to the leg under it.',
  leaded: true, insertDepth: INSERT, defaults: {},
  pins: () => [1, 2, 3].flatMap((n) => [lead(`${n}`, `Leg ${n}`, (n - 2) * 5.08), { id: `S${n}`, label: `Screw ${n}`, x: (n - 2) * 5.08, y: 10.7, z: 1.4, kind: 'socket' }]),
  groups: () => [['1', 'S1'], ['2', 'S2'], ['3', 'S3']],
  summary: () => '3-way screw terminal',
  build() { return terminal3Shared().clone(); },
};

function hardware(type, name, description, make) {
  const shared = cached(make);
  return { type, name, category: 'Hardware', simulated: false, description, leaded: false, defaults: {}, pins: () => [], summary: () => name, build() { return shared().clone(); } };
}
const standoff = hardware('standoff-m3', 'M3 brass standoff + screw', 'Hexagonal M3 × 10 mm brass spacer with a pan-head screw — mounts boards above the desk.', () => {
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(2.9, 2.9, 10, 6), std(0xc9a646, 0.3, 0.9), mat(0, 5, 0));
  b.add(new THREE.CylinderGeometry(2.8, 2.8, 1.8, 24), KM.steel, mat(0, 10.9, 0));
  b.box(3.2, 0.4, 0.6, KM.dark, mat(0, 11.85, 0));
  const g = new THREE.Group();
  g.add(b.build());
  return g;
});
const heatsink = hardware('heatsink-to220', 'Heat sink (TO-220)', 'Extruded aluminium heat sink for regulators and MOSFETs in TO-220 packages (≈ 20 °C/W).', () => {
  const b = new MeshBuilder();
  const al = std(0x2b2d31, 0.55, 0.6);
  b.box(21, 2, 15, al, mat(0, 1, 0));
  for (let i = 0; i < 6; i++) b.box(1.2, 16, 15, al, mat(-9.4 + i * 3.76, 9, 0));
  const g = new THREE.Group();
  g.add(b.build());
  return g;
});
const nineVoltClip = hardware('battery-clip-9v', '9 V battery snap', 'T-type snap connector with red/black leads for 9 V batteries.', () => {
  const g = new THREE.Group();
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(17, 5, 8.5, 2, 1.5), KM.black, mat(0, 2.5, 0));
  b.cylinder(3, 3, 2, KM.steel, mat(-6.3, 5.5, 0), 20);
  b.cylinder(2.6, 2.6, 2, KM.steel, mat(6.3, 5.5, 0), 6);
  g.add(b.build(), cable([[-3, 2, 4], [-6, 1, 14], [-8, 1, 24]], 0xd42a2a, 0.5), cable([[3, 2, 4], [2, 1, 14], [0, 1, 24]], 0x1e1e20, 0.5));
  return g;
});

export const EXTRA = {
  passives: [trimpot, slidePot, inductor, fuse],
  semis: [schottky, tip120, irLed],
  power: [lm317, ams1117, mt3608, aa2, cr2032, solar],
  inputs: [bigButton, dipSwitch],
  outputs: [trafficLight, rgbModule],
  audio: [buzzerModule],
  sensors: [bmp280, bh1750, ds18b20, irReceiver, rain, mq135, lineTracker, waterLevel, vibration, acs712, pulseSensor, ldrModule],
  motors: [mg996r, a4988, nema17, fan, pump],
  connectors: [terminal3],
  hardware: [standoff, heatsink, nineVoltClip],
};
