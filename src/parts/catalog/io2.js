// Inputs, outputs, motors and bare displays: tactile / toggle / rocker / slide / DIP / micro switches, rotary
// encoder, panel and arcade buttons, keypads; bicolor / RGB / flashing / straw-hat / power LEDs, bare and
// multi-channel relays, solenoid, piezo disc, lamp, NeoPixel rings / strips / matrices; DC can motors, gear
// motors, servos, NEMA steppers, fans, pumps; bare 4-digit 7-segment displays and SPI / I2C display panels.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { canvasTexture, text, redraw } from '../../render/textures.ts';
import { KM, setStatusLed } from '../kit/kit.js';
import { moduleDef, pads } from './module.ts';
import { ledElement, ledBrightness } from '../sim-helpers.js';
import { pixelFinish, pixelVisual, pixelReset } from './outputs.js';
import { cable } from './motors.js';
import { brk } from './modkit.js';
import { P, INSERT, NICKEL, marking, memo } from './packages.js';

const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const group = (b, name) => { const g = new THREE.Group(); g.add(b.build({ name })); return g; };
const lead = (id, label, x, z = 0) => ({ id, label, x, y: 0, z, kind: 'lead' });
const term = (id, label, x, y, z, kind = 'terminal') => ({ id, label, x, y, z, kind });
const legs = (b, pts, r = 0.32) => { for (const [x, z, y0 = 1] of pts) b.add(leadGeometry([[x, y0, z], [x, -INSERT, z]], r, 0.3), NICKEL); };
const leaded = (o) => { const pins = o.pins; return { simulated: true, leaded: true, insertDepth: INSERT, defaults: {}, ...o, pins: Array.isArray(pins) ? () => pins : pins }; };
const loose = (o) => { const pins = o.pins; return { simulated: true, leaded: false, defaults: {}, ...o, pins: Array.isArray(pins) ? () => pins : pins }; };
const COLORS = { red: 0xd8301f, green: 0x2fbf4a, blue: 0x2f6ff0, yellow: 0xf2c21b, white: 0xe9edf2, orange: 0xf07a1a, black: 0x1d1e20, grey: 0x8a8f96 };
// Models with moving parts or glowing materials are built fresh for every part: a cached model's clone()
// would share the glow material between copies and lose the userData references to its moving pieces.
const fresh = (make) => (key) => make(key);
const glowMat = (color) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.2, transmission: 0.3, thickness: 2, emissive: color, emissiveIntensity: 0, clearcoat: 1 });

// =================================================================== INPUTS
// ------------------------------------------------------------ tactile switches
const tactModel = memo((key) => {
  const [hS, cap] = key.split('|');
  const h = Number(hS);
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(6, 3.4, 6, 2, 0.3), KM.black, mat(0, 1.7 + 0.3, 0));
  b.box(6.2, 0.3, 6.2, KM.steel, mat(0, 3.6, 0));
  for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) b.cylinder(0.5, 0.5, 0.3, KM.dark, mat(x, 3.8, z), 12);
  b.cylinder(1.75, 1.75, Math.max(0.5, h - 3.6), std(Number(cap), 0.45), mat(0, 3.6 + (h - 3.6) / 2, 0), 24);
  for (const [x, z] of [[-P, -1.5 * P], [P, -1.5 * P], [-P, 1.5 * P], [P, 1.5 * P]]) b.add(leadGeometry([[x * 1.28, 0.6, z * 0.86], [x, 0.3, z], [x, -INSERT, z]], 0.3, 0.3), NICKEL);
  return group(b, 'tact');
});
const tactPins = [lead('1a', 'Pin 1a', -P, -1.5 * P), lead('1b', 'Pin 1b', -P, 1.5 * P), lead('2a', 'Pin 2a', P, -1.5 * P), lead('2b', 'Pin 2b', P, 1.5 * P)];
const pressSim = (a, b) => (ctx) => ctx.add({ type: 'R', a: ctx.n(a), b: ctx.n(b), r: ctx.input.pressed || ctx.props.held ? 0.05 : 1e9 }, 'SW');
const INPUTS = [
  leaded({
    type: 'tact-switch-6x6', name: 'Tactile switch 6×6 (heights / caps)', category: 'Inputs', pins: tactPins, interact: 'press',
    description: '6 × 6 mm tactile push button in every common actuator height (4.3–17 mm) and cap colour. Legs 1a–1b and 2a–2b are joined inside; pressing connects 1 to 2.',
    groups: () => [['1a', '1b'], ['2a', '2b']], defaults: { h: 5, cap: 0x1d1e20 }, modelProps: ['h', 'cap'],
    variants: [4.3, 5, 6, 7, 8, 9.5, 11, 13, 15, 17].flatMap((h) => Object.entries({ black: 0x1d1e20, red: 0xd42a2a, blue: 0x2f6ff0, yellow: 0xf2c21b, white: 0xeeeeee, green: 0x2f9a52 }).map(([cn, cap]) => ({ id: `TS6-${h}-${cn}`, name: `6×6 tactile switch ${h} mm, ${cn}`, props: { h, cap } }))),
    variantsSearchOnly: true,
    inspector: [{ key: 'h', label: 'Height (mm)', type: 'select', options: [4.3, 5, 6, 7, 8, 9.5, 11, 13, 15, 17].map((v) => ({ value: v, label: `${v} mm` })) },
      { key: 'cap', label: 'Plunger colour', type: 'select', options: Object.entries({ Black: 0x1d1e20, Red: 0xd42a2a, Blue: 0x2f6ff0, Yellow: 0xf2c21b, White: 0xeeeeee, Green: 0x2f9a52 }).map(([label, value]) => ({ value, label })) }],
    sim: pressSim('1a', '2a'), info: (ctx) => (ctx.input.pressed ? 'Pressed (closed)' : 'Released (open)'),
    summary: (p) => `6×6 tactile switch ${p.h} mm`, build: (p) => tactModel(`${p.h}|${p.cap}`),
  }),
  leaded({
    type: 'tact-switch-2pin', name: 'Tactile switch 6×3.5 (2-pin)', category: 'Inputs', pins: [lead('1a', 'Pin 1', -2 * P), lead('2a', 'Pin 2', 2 * P)], interact: 'press',
    description: 'Small two-leg side-by-side push button: pressing connects pin 1 to pin 2.',
    sim: pressSim('1a', '2a'), info: (ctx) => (ctx.input.pressed ? 'Pressed' : 'Released'), summary: () => '2-pin tactile switch',
    build: () => fresh(() => { const b = new MeshBuilder(); b.add(new RoundedBoxGeometry(6, 3.5, 3.5, 2, 0.3), KM.black, mat(0, 2, 0)); b.cylinder(1.2, 1.2, 1.6, KM.dark, mat(0, 4.4, 0), 16); legs(b, [[-2 * P, 0, 0.5], [2 * P, 0, 0.5]]); return group(b, 'tact2'); })('t'),
  }),
];

// ------------------------------------------------------------ toggle / rocker / slide switches
const toggleModel = memo((key) => {
  const [kind, nS, rows] = key.split('|');
  const n = Number(nS), r = Number(rows);
  const b = new MeshBuilder();
  const knob = new THREE.Group();
  if (kind === 'toggle') {
    b.add(new RoundedBoxGeometry(n * 2 * P + 2, 9, r * 2 * P + 3, 2, 0.4), std(0x1d2a6e, 0.5), mat(0, 5.5, 0));
    b.cylinder(3, 3, 9, KM.steel, mat(0, 14.5, 0), 28);
    b.cylinder(4, 4, 2, KM.steel, mat(0, 11, 0), 6);
    const lever = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, 11, 16), KM.steel);
    lever.position.y = 5.5;
    knob.add(lever);
    knob.position.y = 19;
  } else if (kind === 'rocker') {
    b.add(new RoundedBoxGeometry(15, 10, 10, 2, 0.6), KM.black, mat(0, 5.5, 0));
    b.add(new RoundedBoxGeometry(21, 2, 15, 2, 0.6), KM.black, mat(0, 11, 0));
    const rock = new THREE.Mesh(new RoundedBoxGeometry(18, 3, 12, 2, 1), std(0xc8302c, 0.45));
    knob.add(rock);
    knob.position.y = 12.5;
  } else {
    b.add(new RoundedBoxGeometry(n * P + 3, 4.5, r * P + 3.5, 2, 0.4), KM.steel, mat(0, 3, 0));
    const tab = new THREE.Mesh(new THREE.BoxGeometry(2, 3.5, 2), KM.black);
    tab.position.y = 1.8;
    knob.add(tab);
    knob.position.y = 5.2;
  }
  knob.name = 'knob';
  const g = group(b, kind);
  g.add(knob);
  return g;
});
const toggleUpdate = (g, p) => {
  const k = g.getObjectByName('knob');
  if (!k) return;
  const pos = p.pos ?? 0;
  if (k.children[0]?.geometry?.type === 'CylinderGeometry') k.rotation.x = (pos === 1 && p.positions === 3 ? 0 : pos ? 1 : -1) * 0.45;
  else if (p.kind === 'rocker') k.rotation.x = pos ? 0.18 : -0.18;
  else k.position.x = (pos ? 1 : -1) * 1.2;
};
/** Generic switch: poles × throws. pos 0 = throw A, 1 = throw B (or off for ON-OFF-ON), 2 = throw B. */
function switchPart({ type, name, kind, poles, throws, positions = 2, description, pitch = 2 * P, variants }) {
  const pins = [];
  for (let pole = 0; pole < poles; pole++) {
    const z = poles > 1 ? (pole - (poles - 1) / 2) * 2 * P : 0;
    const ids = throws === 1 ? ['1', '2'] : ['A', 'C', 'B'];
    ids.forEach((id, i) => pins.push(lead(`${id}${poles > 1 ? pole + 1 : ''}`, `${poles > 1 ? `Pole ${pole + 1} ` : ''}${id === 'C' ? 'Common' : id === 'A' ? 'Throw A' : id === 'B' ? 'Throw B' : `Pin ${id}`}`, (i - (ids.length - 1) / 2) * pitch, z)));
  }
  return leaded({
    type, name, category: 'Inputs', pins, interact: 'toggle', toggleProp: 'pos', toggleCount: positions,
    description, defaults: { pos: 0, positions, kind }, modelProps: [],
    inspector: [{ key: 'pos', label: 'Position', type: 'select', options: positions === 3 ? [{ value: 0, label: 'Up (C–A)' }, { value: 1, label: 'Centre (off)' }, { value: 2, label: 'Down (C–B)' }] : throws === 1 ? [{ value: 0, label: 'Off (open)' }, { value: 1, label: 'On (closed)' }] : [{ value: 0, label: 'C–A' }, { value: 1, label: 'C–B' }] }],
    variants,
    sim(ctx) {
      const pos = ctx.props.pos;
      for (let pole = 0; pole < poles; pole++) {
        const sfx = poles > 1 ? pole + 1 : '';
        if (throws === 1) { ctx.add({ type: 'R', a: ctx.n(`1${sfx}`), b: ctx.n(`2${sfx}`), r: pos ? 0.03 : 1e9 }, `S${sfx}`); continue; }
        const toA = positions === 3 ? pos === 0 : pos === 0, toB = positions === 3 ? pos === 2 : pos === 1;
        ctx.add({ type: 'R', a: ctx.n(`C${sfx}`), b: ctx.n(`A${sfx}`), r: toA ? 0.03 : 1e9 }, `SA${sfx}`);
        ctx.add({ type: 'R', a: ctx.n(`C${sfx}`), b: ctx.n(`B${sfx}`), r: toB ? 0.03 : 1e9 }, `SB${sfx}`);
      }
    },
    info: (ctx) => (throws === 1 ? (ctx.props.pos ? 'On (closed)' : 'Off (open)') : positions === 3 ? ['C–A', 'Off', 'C–B'][ctx.props.pos] : ctx.props.pos ? 'C–B' : 'C–A'),
    summary: () => name,
    build(p) { const g = toggleModel(`${kind}|${throws === 1 ? 2 : 3}|${poles}`); toggleUpdate(g, { ...p, kind, positions }); return g; },
    update(g, p) { toggleUpdate(g, { ...p, kind, positions }); },
  });
}
INPUTS.push(
  switchPart({ type: 'toggle-spst', name: 'Toggle switch SPST (MTS-101)', kind: 'toggle', poles: 1, throws: 1, description: 'Miniature bat-handle toggle switch, ON-OFF (2 pins). Click it to flip.' }),
  switchPart({ type: 'toggle-spdt', name: 'Toggle switch SPDT (MTS-102)', kind: 'toggle', poles: 1, throws: 2, description: 'Miniature toggle switch, ON-ON: the middle pin connects to one end or the other.' }),
  switchPart({ type: 'toggle-spdt-cof', name: 'Toggle switch SPDT ON-OFF-ON (MTS-103)', kind: 'toggle', poles: 1, throws: 2, positions: 3, description: 'Three-position toggle: centre off, up connects C–A, down connects C–B (motor forward / stop / reverse).' }),
  switchPart({ type: 'toggle-dpdt', name: 'Toggle switch DPDT (MTS-202)', kind: 'toggle', poles: 2, throws: 2, description: 'Double-pole double-throw toggle (6 pins): two independent changeovers flipped together — polarity reversers.' }),
  switchPart({ type: 'toggle-dpdt-cof', name: 'Toggle switch DPDT ON-OFF-ON (MTS-203)', kind: 'toggle', poles: 2, throws: 2, positions: 3, description: 'Double-pole three-position toggle with a centre-off position.' }),
  switchPart({ type: 'rocker-2', name: 'Rocker switch KCD1 (2-pin, ON-OFF)', kind: 'rocker', poles: 1, throws: 1, description: 'Panel rocker switch (6 A 250 VAC): the classic power switch.', pitch: 2 * P }),
  switchPart({ type: 'rocker-3', name: 'Rocker switch KCD1 (3-pin, ON-ON)', kind: 'rocker', poles: 1, throws: 2, description: 'Changeover rocker switch (SPDT).' }),
  switchPart({ type: 'slide-dpdt', name: 'Slide switch DPDT (SS22D)', kind: 'slide', poles: 2, throws: 2, pitch: P, description: 'Six-pin double-pole slide switch.' }),
  switchPart({ type: 'slide-spdt-sk12', name: 'Slide switch SPDT (SK12D07)', kind: 'slide', poles: 1, throws: 2, pitch: P, description: 'Vertical slide switch with 3 pins on 2.54 mm: middle = common.' }),
);

// ------------------------------------------------------------ DIP switches (1–12 positions; 4 exists)
const dipSwModel = memo((nS) => {
  const n = Number(nS), len = n * P + 0.6;
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(len, 4.5, 9.5, 2, 0.3), std(0xc8302c, 0.45), mat(0, 2.7, 0));
  for (let i = 0; i < n; i++) b.box(1.3, 0.6, 5, std(0x1d1e20, 0.6), mat((i - (n - 1) / 2) * P, 5.1, 0));
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) b.box(0.5, INSERT + 1, 0.25, NICKEL, mat((i - (n - 1) / 2) * P, -INSERT / 2 + 0.5, s * 3.81));
  const g = group(b, 'dipsw');
  const tabs = new THREE.Group();
  tabs.name = 'tabs';
  for (let i = 0; i < n; i++) { const t = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1, 1.6), KM.white); t.position.set((i - (n - 1) / 2) * P, 5.5, 1.3); tabs.add(t); }
  g.add(tabs);
  const lab = marking(len - 0.6, 2.4, ['ON  ' + Array.from({ length: n }, (_, i) => i + 1).join(' ')], { color: '#ffffff' });
  lab.rotation.x = -Math.PI / 2; lab.position.set(0, 5.02, -3.5);
  g.add(lab);
  return g;
});
for (const n of [1, 2, 3, 5, 6, 7, 8, 10, 12]) {
  const pins = [];
  for (let i = 0; i < n; i++) pins.push(lead(`${i + 1}`, `Switch ${i + 1} (pin ${i + 1})`, (i - (n - 1) / 2) * P, 3.81));
  for (let i = 0; i < n; i++) pins.push(lead(`${2 * n - i}`, `Switch ${i + 1} (pin ${2 * n - i})`, (i - (n - 1) / 2) * P, -3.81));
  const dipUpdate = (g, p) => { const tabs = g.getObjectByName('tabs'); tabs?.children.forEach((t, i) => { t.position.z = p[`s${i + 1}`] ? -1.3 : 1.3; }); };
  INPUTS.push(leaded({
    type: `dip-switch-${n}`, name: `DIP switch ${n}-position`, category: 'Inputs', pins,
    description: `${n}-way DIP switch on a 0.3" footprint: switch k connects pin k to pin ${2 * n + 1} − k when ON. Set each switch in Properties.`,
    defaults: Object.fromEntries([...Array(n)].map((_, i) => [`s${i + 1}`, 0])),
    inspector: [...Array(n)].map((_, i) => ({ key: `s${i + 1}`, label: `Switch ${i + 1}`, type: 'select', options: [{ value: 0, label: 'Off' }, { value: 1, label: 'On' }] })),
    sim(ctx) { for (let i = 1; i <= n; i++) ctx.add({ type: 'R', a: ctx.n(`${i}`), b: ctx.n(`${2 * n + 1 - i}`), r: ctx.props[`s${i}`] ? 0.05 : 1e9 }, `S${i}`); },
    info: (ctx) => [...Array(n)].map((_, i) => (ctx.props[`s${i + 1}`] ? '1' : '0')).join(''),
    summary: (p) => `DIP ${[...Array(n)].map((_, i) => (p[`s${i + 1}`] ? '1' : '0')).join('')}`,
    build(p) { const g = dipSwModel(String(n)); dipUpdate(g, p); return g; },
    update: dipUpdate,
  }));
}

// ------------------------------------------------------------ EC11 rotary encoder (bare)
const ec11Model = memo(() => {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(12, 6.5, 13, 2, 0.4), KM.steel, mat(0, 3.6, 0));
  b.cylinder(3.5, 3.5, 7, KM.steel, mat(0, 10.4, 0), 28);
  legs(b, [[-P, 3 * P], [0, 3 * P], [P, 3 * P], [-P, -3 * P], [P, -3 * P]]);
  const g = group(b, 'ec11');
  const knob = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 13, 24), std(0xd9b45a, 0.35, 0.7));
  const flat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 9, 6), KM.dark);
  flat.position.set(0, 2, 0);
  knob.add(shaft, flat);
  knob.position.y = 20;
  knob.name = 'knob';
  g.add(knob);
  return g;
});
INPUTS.push(leaded({
  type: 'encoder-ec11', name: 'Rotary encoder EC11 (bare, with push switch)', category: 'Inputs',
  pins: [lead('A', 'A (CLK)', -P, 3 * P), lead('C', 'C (common)', 0, 3 * P), lead('B', 'B (DT)', P, 3 * P), lead('S1', 'Switch 1', -P, -3 * P), lead('S2', 'Switch 2', P, -3 * P)],
  description: '20-detent quadrature encoder with push switch: A and B close to C in a Gray-code sequence as you turn (use pull-ups). Pressing the shaft connects S1–S2. Drag to turn while running.',
  defaults: { position: 0, pressed: 0 }, interact: 'knob',
  inspector: [{ key: 'position', label: 'Knob (turns)', type: 'range', min: 0, max: 1, step: 0.0125 }, { key: 'pressed', label: 'Push switch', type: 'select', options: [{ value: 0, label: 'Released' }, { value: 1, label: 'Pressed' }] }],
  sim(ctx) {
    const step = Math.round(ctx.props.position * 80);
    const [a, b] = [[0, 0], [1, 0], [1, 1], [0, 1]][((step % 4) + 4) % 4];
    ctx.add({ type: 'R', a: ctx.n('A'), b: ctx.n('C'), r: a ? 1e9 : 1 }, 'A');
    ctx.add({ type: 'R', a: ctx.n('B'), b: ctx.n('C'), r: b ? 1e9 : 1 }, 'B');
    ctx.add({ type: 'R', a: ctx.n('S1'), b: ctx.n('S2'), r: ctx.props.pressed || ctx.input.pressed ? 0.05 : 1e9 }, 'SW');
  },
  info: (ctx) => `Detent ${Math.round(ctx.props.position * 20) % 20}`,
  summary: () => 'EC11 encoder',
  build(p) { const g = ec11Model('e'); g.getObjectByName('knob').rotation.y = -p.position * Math.PI * 2; return g; },
  update(g, p) { g.getObjectByName('knob').rotation.y = -p.position * Math.PI * 2; },
}));

// ------------------------------------------------------------ panel / arcade buttons, microswitch, keypads
const panelModel = fresh((key) => {
  const [kind, color] = key.split('|');
  const big = kind === 'arcade';
  const b = new MeshBuilder();
  const R = big ? 15 : 8;
  b.cylinder(R + 1.5, R + 1.5, 2, big ? std(Number(color), 0.4) : KM.steel, mat(0, big ? 24 : 18, 0), 40);
  b.cylinder(R - 2, R - 2, big ? 20 : 16, big ? std(Number(color), 0.45) : KM.steel, mat(0, big ? 13 : 9, 0), 32);
  if (big) b.add(new RoundedBoxGeometry(14, 10, 11, 2, 0.4), KM.black, mat(0, 3, 0));
  const g = group(b, kind);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(R - 1.5, R - 1.5, 3, 40), glowMat(Number(color)));
  cap.position.y = big ? 26.5 : 20;
  cap.name = 'cap';
  g.add(cap);
  for (const [x, z] of [[-P, 0], [P, 0], [-P, 2 * P], [P, 2 * P]]) g.add(new THREE.Mesh(leadGeometry([[x, 2, z], [x, -INSERT, z]], 0.35, 0.3), NICKEL));
  return g;
});
const buttonPart = (type, name, kind, description) => leaded({
  type, name, category: 'Inputs', interact: 'press',
  pins: [lead('1a', 'Switch', -P, 0), lead('2a', 'Switch', P, 0), lead('LP', 'LED +', -P, 2 * P), lead('LM', 'LED −', P, 2 * P)],
  description, defaults: { color: 0xd42a2a, latching: 0, held: 0 }, modelProps: ['color'],
  variants: Object.entries({ red: 0xd42a2a, green: 0x2fbf4a, blue: 0x2f6ff0, yellow: 0xf2c21b, white: 0xeeeeee, orange: 0xf07a1a }).flatMap(([cn, color]) => [0, 1].map((latching) => ({ id: `${type}-${cn}-${latching ? 'L' : 'M'}`, name: `${name.split(' (')[0]} ${cn}, ${latching ? 'latching' : 'momentary'}`, props: { color, latching } }))),
  sim(ctx) {
    if (ctx.props.latching) {
      const p = !!ctx.input.pressed;
      if (p && !ctx.state.was) ctx.state.on = !ctx.state.on;
      ctx.state.was = p;
    }
    const closed = ctx.props.latching ? !!ctx.state.on : !!ctx.input.pressed || !!ctx.props.held;
    ctx.add({ type: 'R', a: ctx.n('1a'), b: ctx.n('2a'), r: closed ? 0.05 : 1e9 }, 'SW');
    const x = ctx.internal('led');
    ctx.add({ type: 'R', a: ctx.n('LP'), b: x, r: 470 }, 'LR');
    ctx.add(ledElement(x, ctx.n('LM'), 'red'), 'LED');
  },
  visual(ctx, g) { const cap = g.getObjectByName('cap'); if (cap) cap.material.emissiveIntensity = 1.5 * Math.min(1, ledBrightness(Math.max(0, ctx.current('LED')), 0.01)); },
  reset(g) { const cap = g.getObjectByName('cap'); if (cap) cap.material.emissiveIntensity = 0; },
  info: (ctx) => (ctx.props.latching ? (ctx.state.on ? 'Latched ON' : 'OFF') : ctx.input.pressed ? 'Pressed' : 'Released'),
  summary: () => name,
  build: (p) => panelModel(`${kind}|${p.color}`),
});
INPUTS.push(
  buttonPart('button-panel-16', 'Panel push button 16 mm (illuminated)', 'panel', 'Metal anti-vandal push button with an LED ring (12 V LED has its resistor; 470 Ω here). Momentary or latching. Click and hold to press.'),
  buttonPart('button-arcade', 'Arcade button 30 mm (illuminated)', 'arcade', 'Arcade-cabinet push button with a microswitch and LED. Momentary or latching.'),
);
const microModel = memo((lever) => {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(20, 10, 6.4, 2, 0.4), KM.black, mat(0, 5.5, 0));
  b.box(3, 1.5, 3, std(0xc8302c, 0.5), mat(-4, 11.2, 0));
  if (lever !== 'none') b.add(new THREE.BoxGeometry(lever === 'long' ? 26 : 16, 0.5, 4), KM.steel, mat(lever === 'long' ? 4 : 0, 13, 0, 0, 0, 0.18));
  if (lever === 'roller') b.add(new THREE.CylinderGeometry(2.4, 2.4, 3.6, 20).rotateX(Math.PI / 2), KM.white, mat(8, 14.6, 0));
  legs(b, [[-3 * P, 0], [0, 0], [3 * P, 0]], 0.45);
  return group(b, 'micro');
});
INPUTS.push(leaded({
  type: 'microswitch', name: 'Microswitch / limit switch (KW11-3Z)', category: 'Inputs', interact: 'press',
  pins: [lead('COM', 'COM (common)', -3 * P), lead('NC', 'NC (closed at rest)', 0), lead('NO', 'NO (closes when pressed)', 3 * P)],
  description: 'Snap-action switch for end stops and lids: COM–NC at rest, COM–NO while pressed. Plain, short lever, long lever or roller lever.',
  defaults: { lever: 'roller' }, modelProps: ['lever'],
  variants: [['none', 'plain plunger'], ['short', 'short lever'], ['long', 'long lever'], ['roller', 'roller lever']].map(([lever, n]) => ({ id: `KW11-${lever}`, name: `KW11-3Z microswitch, ${n}`, props: { lever } })),
  sim(ctx) { const on = !!ctx.input.pressed; ctx.add({ type: 'R', a: ctx.n('COM'), b: ctx.n('NO'), r: on ? 0.03 : 1e9 }, 'NO'); ctx.add({ type: 'R', a: ctx.n('COM'), b: ctx.n('NC'), r: on ? 1e9 : 0.03 }, 'NC'); },
  info: (ctx) => (ctx.input.pressed ? 'Pressed: COM–NO' : 'Released: COM–NC'), summary: () => 'Microswitch', build: (p) => microModel(p.lever),
}));
// Membrane keypads 3×4 and 1×4 (wires end in a female connector on the bench).
const keypadPart = (type, name, keys) => {
  const rows = keys.length, cols = keys[0].length;
  const ids = keys.length === 1 ? ['COM', ...keys[0].split('').map((k, i) => `K${i + 1}`)] : [...[...Array(rows)].map((_, r) => `R${r + 1}`), ...[...Array(cols)].map((_, c) => `C${c + 1}`)];
  const W = cols * 17 + 2, D = rows * 17 + 2;
  return loose({
    type, name, category: 'Inputs', interact: 'press',
    description: `${keys.flat().join('').length}-key membrane keypad: ${keys.length === 1 ? 'each key connects its pin to COM' : 'pressing a key connects its row pin to its column pin (Keypad library)'}. Click a key while running or pick one in Properties.`,
    defaults: { held: '' },
    inspector: [{ key: 'held', label: 'Key held down', type: 'select', options: [{ value: '', label: 'None' }, ...keys.join('').split('').map((k) => ({ value: k, label: k }))] }],
    pins: ids.map((id, i) => term(id, id.startsWith('R') ? `Row ${id[1]}` : id.startsWith('C') && id !== 'COM' ? `Column ${id[1]}` : id === 'COM' ? 'Common' : `Key ${id[1]}`, (i - (ids.length - 1) / 2) * P, 1.2, D / 2 + 12)),
    keyAt(local) { const c = Math.floor((local.x + W / 2) / 17), r = Math.floor((local.z + D / 2) / 17); return c >= 0 && c < cols && r >= 0 && r < rows ? keys[r][c] : ''; },
    sim(ctx) {
      const key = ctx.input.pressed && ctx.input.key ? ctx.input.key : ctx.props.held;
      if (!key) return;
      const r = keys.findIndex((row) => row.includes(key)), c = keys[r].indexOf(key);
      if (rows === 1) ctx.add({ type: 'R', a: ctx.n('COM'), b: ctx.n(`K${c + 1}`), r: 100 }, 'KEY');
      else ctx.add({ type: 'R', a: ctx.n(`R${r + 1}`), b: ctx.n(`C${c + 1}`), r: 100 }, 'KEY');
    },
    info: (ctx) => { const k = ctx.input.pressed && ctx.input.key ? ctx.input.key : ctx.props.held; return k ? `Key "${k}" pressed` : 'No key pressed'; },
    summary: (p) => (p.held ? `Holding "${p.held}"` : name),
    build: () => memo(() => {
      const g = new THREE.Group();
      const tex = canvasTexture(W * 10, D * 10, (ctx, w, h) => {
        ctx.fillStyle = '#1d1f23'; ctx.fillRect(0, 0, w, h);
        keys.forEach((row, r) => [...row].forEach((ch, c) => {
          const x = 10 + c * 170, y = 10 + r * 170;
          ctx.fillStyle = /[A-D]/.test(ch) ? '#c8463c' : /[*#]/.test(ch) ? '#3a6fd0' : '#eceff2';
          ctx.beginPath(); ctx.roundRect(x + 10, y + 10, 140, 140, 18); ctx.fill();
          text(ctx, ch, x + 80, y + 82, 70, { color: /[0-9]/.test(ch) ? '#222' : '#fff', weight: 700 });
        }));
      });
      const pad = new THREE.Mesh(new THREE.BoxGeometry(W, 0.8, D), [KM.dark, KM.dark, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }), KM.dark, KM.dark, KM.dark]);
      pad.position.y = 0.4;
      g.add(pad);
      g.add(new THREE.Mesh(new THREE.BoxGeometry(ids.length * P + 2, 0.3, 12), std(0x9a7b3a, 0.4, 0.4)).translateY(0.15).translateZ(D / 2 + 6));
      const housing = new THREE.Mesh(new RoundedBoxGeometry(ids.length * P + 1, 2.5, 3, 2, 0.3), KM.black);
      housing.position.set(0, 1.25, D / 2 + 12);
      g.add(housing);
      return g;
    })(type),
  });
};
INPUTS.push(keypadPart('keypad-3x4', 'Membrane keypad 3×4', ['123', '456', '789', '*0#']), keypadPart('keypad-1x4', 'Membrane keypad 1×4', ['1234']));

// =================================================================== OUTPUTS
// ------------------------------------------------------------ special LEDs
const ledDome = fresh((key) => {
  const [kind, color, size] = key.split('|');
  const r = Number(size) / 2;
  const b = new MeshBuilder();
  // Leg positions match each part's pin list.
  const xs = { rgb: [-1.5, -0.5, 0.5, 1.5], bi3: [-1, 0, 1], power: [-3, 3] }[kind] || [-1, 1];
  legs(b, xs.map((x) => [x * P, 0, 0.6]), 0.25);
  const g = group(b, 'led');
  const m = glowMat(Number(color));
  if (kind === 'power') {
    const star = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 1.6, 6), std(0xd8dadc, 0.35, 0.8));
    star.position.y = 2.5;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), m);
    dome.position.y = 3.3;
    g.add(star, dome);
  } else if (kind === 'straw') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 2.5, 32), m);
    body.position.y = 3;
    const top = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), m);
    top.scale.y = 0.35; top.position.y = 4.25;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.4, r + 0.4, 0.8, 32), m);
    rim.position.y = 1.9;
    g.add(body, top, rim);
  } else {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, r * 1.8, 32), m);
    body.position.y = 1.6 + r * 0.9;
    const top = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), m);
    top.position.y = 1.6 + r * 1.8;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.5, r + 0.5, 1, 32, 1, false, 0.3, Math.PI * 2 - 0.6), m);
    rim.position.y = 1.6;
    g.add(body, top, rim);
  }
  g.userData.glow = m;
  return g;
});
const LED_C = { red: 0xff2a12, green: 0x3dff5a, blue: 0x3d7dff, yellow: 0xffd21a, white: 0xf4f7ff, orange: 0xff7a10, uv: 0x9a3cff, pink: 0xff5cb0, warm: 0xffd49a };
const glowVisual = (roles) => (ctx, g) => {
  const ch = roles.map(([role, rgb]) => [Math.min(1, ledBrightness(Math.max(0, ctx.current(role)), 0.02)), rgb]);
  const m = g.userData.glow;
  if (!m) return;
  const c = ch.reduce((acc, [v, rgb]) => [acc[0] + v * rgb[0], acc[1] + v * rgb[1], acc[2] + v * rgb[2]], [0, 0, 0]);
  m.emissive.setRGB(Math.min(1, c[0]), Math.min(1, c[1]), Math.min(1, c[2]));
  m.emissiveIntensity = 2 * Math.max(...ch.map(([v]) => v));
};
const glowReset = (g) => { if (g.userData.glow) g.userData.glow.emissiveIntensity = 0; };
const colorVariants = (type, label, list = Object.keys(LED_C)) => list.map((color) => ({ id: `${type}-${color}`, name: `${label}, ${color}`, props: { color } }));
const hex2rgb = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const OUTPUTS = [
  leaded({ type: 'led-rgb-ca', name: 'RGB LED common anode (5 mm)', category: 'Outputs', pins: [lead('R', 'Red cathode', -1.5 * P * 0.5 * 2), lead('A', 'Common anode (+, longest)', -0.5 * P), lead('G', 'Green cathode', 0.5 * P), lead('B', 'Blue cathode', 1.5 * P)],
    description: 'Four-leg RGB LED with a common ANODE (to +5 V): pull each colour pin LOW through its own 220 Ω resistor (analogWrite 255 = off, 0 = full).',
    sim(ctx) { ctx.add(ledElement(ctx.n('A'), ctx.n('R'), 'red'), 'R'); ctx.add(ledElement(ctx.n('A'), ctx.n('G'), 'green'), 'G'); ctx.add(ledElement(ctx.n('A'), ctx.n('B'), 'blue'), 'B'); },
    visual: glowVisual([['R', [1, 0, 0]], ['G', [0, 1, 0]], ['B', [0, 0, 1]]]), reset: glowReset,
    summary: () => 'RGB LED (common anode)', build: () => ledDome(`rgb|0xf2f2f2|5`) }),
  leaded({ type: 'led-bicolor-3', name: 'Bi-colour LED red/green (3-pin, common cathode)', category: 'Outputs', pins: [lead('R', 'Red anode', -P), lead('K', 'Common cathode', 0), lead('G', 'Green anode', P)],
    description: 'Red and green dies with a shared cathode: drive both for yellow / orange.',
    sim(ctx) { ctx.add(ledElement(ctx.n('R'), ctx.n('K'), 'red'), 'R'); ctx.add(ledElement(ctx.n('G'), ctx.n('K'), 'green'), 'G'); },
    visual: glowVisual([['R', [1, 0, 0]], ['G', [0, 1, 0]]]), reset: glowReset, summary: () => 'Bi-colour LED', build: () => ledDome('bi3|0xf2f2f2|5') }),
  leaded({ type: 'led-bicolor-2', name: 'Bi-colour LED red/green (2-pin, anti-parallel)', category: 'Outputs', pins: [lead('1', 'Lead 1 (+ = red)', -P), lead('2', 'Lead 2 (+ = green)', P)],
    description: 'Two dies back to back: current one way is red, the other way green; alternate fast for yellow.',
    sim(ctx) { ctx.add(ledElement(ctx.n('1'), ctx.n('2'), 'red'), 'R'); ctx.add(ledElement(ctx.n('2'), ctx.n('1'), 'green'), 'G'); },
    visual: glowVisual([['R', [1, 0, 0]], ['G', [0, 1, 0]]]), reset: glowReset, summary: () => 'Bi-colour LED (2-pin)', build: () => ledDome('bi2|0xf2f2f2|5') }),
  leaded({ type: 'led-flashing', name: 'Flashing LED (self-blinking, 5 mm)', category: 'Outputs', pins: [lead('A', 'Anode (+)', -P), lead('K', 'Cathode (−)', P)],
    description: 'LED with a built-in oscillator: blinks at about 1.5 Hz on its own from 3–5 V (with a series resistor).',
    defaults: { color: 'red' }, modelProps: ['color'], variants: colorVariants('led-flashing', 'Flashing LED', ['red', 'green', 'blue', 'yellow', 'white', 'orange']),
    sim(ctx) { const on = Math.floor((ctx.t || 0) / 330) % 2 === 0; ctx.add(on ? ledElement(ctx.n('A'), ctx.n('K'), ctx.props.color) : { type: 'R', a: ctx.n('A'), b: ctx.n('K'), r: 1e6 }, 'D'); },
    visual(ctx, g) { const on = Math.floor((ctx.t || 0) / 330) % 2 === 0; if (on !== ctx.state.on) { ctx.state.on = on; ctx.sim.invalidate(); } glowVisual([['D', hex2rgb(LED_C[ctx.props.color] || 0xff0000)]])(ctx, g); },
    reset: glowReset, summary: (p) => `${p.color} flashing LED`, build: (p) => ledDome(`round|${LED_C[p.color] || 0xff2a12}|5`) }),
  leaded({ type: 'led-strawhat', name: 'Straw-hat LED (wide angle, 5 mm)', category: 'Outputs', pins: [lead('A', 'Anode (+)', -P), lead('K', 'Cathode (−)', P)],
    description: 'Short "straw-hat" LED with a 120° beam: indicators and backlights.',
    defaults: { color: 'white' }, modelProps: ['color'], variants: colorVariants('led-strawhat', 'Straw-hat LED'),
    sim(ctx) { ctx.add(ledElement(ctx.n('A'), ctx.n('K'), ctx.props.color), 'D'); },
    visual(ctx, g) { glowVisual([['D', hex2rgb(LED_C[ctx.props.color] || 0xffffff)]])(ctx, g); }, reset: glowReset,
    summary: (p) => `${p.color} straw-hat LED`, build: (p) => ledDome(`straw|${LED_C[p.color] || 0xffffff}|5`) }),
  leaded({ type: 'led-power', name: 'High-power LED 1 W / 3 W (star)', category: 'Outputs', pins: [lead('A', 'Anode (+)', -3 * P), lead('K', 'Cathode (−)', 3 * P)],
    description: 'Power LED on an aluminium star (350 mA at 1 W, 700 mA at 3 W). Needs a constant-current driver or a resistor and a heatsink.',
    defaults: { color: 'white', watts: 1 }, modelProps: ['color'],
    variants: ['white', 'warm', 'red', 'green', 'blue', 'uv'].flatMap((color) => [1, 3].map((watts) => ({ id: `PLED-${color}-${watts}W`, name: `${watts} W power LED, ${color}`, props: { color, watts } }))),
    sim(ctx) { ctx.add(ledElement(ctx.n('A'), ctx.n('K'), ctx.props.color), 'D'); },
    visual(ctx, g) { const i = Math.max(0, ctx.current('D')); const m = g.userData.glow; const c = hex2rgb(LED_C[ctx.props.color] || 0xffffff); m.emissive.setRGB(...c); m.emissiveIntensity = 3 * Math.min(1, i / (ctx.props.watts === 3 ? 0.7 : 0.35)); },
    reset: glowReset, summary: (p) => `${p.watts} W ${p.color} power LED`, build: (p) => ledDome(`power|${LED_C[p.color] || 0xffffff}|5`) }),
];

// ------------------------------------------------------------ bare relay (SRD) and multi-channel relay modules
const srdModel = memo((v) => {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(19, 15.5, 15.5, 2, 0.6), std(0x1f57c8, 0.4), mat(0, 8.3, 0));
  legs(b, [[-3 * P, 0, 0.6], [-P, 2 * P, 0.6], [-P, -2 * P, 0.6], [3 * P, 2 * P, 0.6], [3 * P, -2 * P, 0.6]], 0.4);
  const g = group(b, 'srd');
  const lab = marking(16, 12, [`SRD-${String(v).padStart(2, '0')}VDC-SL-C`, '10A 250VAC · SONGLE'], { color: '#e8eef8', sub: '#d0dbef' });
  lab.rotation.x = -Math.PI / 2; lab.position.y = 16.1;
  g.add(lab);
  return g;
});
OUTPUTS.push(leaded({
  type: 'relay-srd', name: 'Relay SRD (bare, SPDT 10 A)', category: 'Outputs',
  pins: [lead('COM', 'COM', -3 * P), lead('C1', 'Coil 1', -P, 2 * P), lead('C2', 'Coil 2', -P, -2 * P), lead('NC', 'NC (normally closed)', 3 * P, 2 * P), lead('NO', 'NO (normally open)', 3 * P, -2 * P)],
  description: 'Songle SRD relay without a board: drive the coil through a transistor and put a flyback diode across it. COM–NC at rest, COM–NO when energised.',
  defaults: { v: 5, coil: 70 }, modelProps: ['v'],
  variants: [[3, 25], [5, 70], [6, 100], [9, 225], [12, 400], [24, 1600], [48, 6400]].map(([v, coil]) => ({ id: `SRD-${String(v).padStart(2, '0')}VDC-SL-C`, name: `SRD-${String(v).padStart(2, '0')}VDC-SL-C relay (${v} V coil)`, props: { v, coil } })),
  sim(ctx) {
    ctx.add({ type: 'R', a: ctx.n('C1'), b: ctx.n('C2'), r: ctx.props.coil }, 'coil');
    const on = Math.abs(ctx.vd('C1', 'C2')) > 0.75 * ctx.props.v;
    ctx.state.on = on;
    ctx.add({ type: 'R', a: ctx.n('COM'), b: ctx.n('NO'), r: on ? 0.05 : 1e9 }, 'NO');
    ctx.add({ type: 'R', a: ctx.n('COM'), b: ctx.n('NC'), r: on ? 1e9 : 0.05 }, 'NC');
  },
  visual(ctx) { const on = !!ctx.state.on; if (ctx.state.shown !== undefined && ctx.state.shown !== on) ctx.click(); ctx.state.shown = on; if (ctx.sim.topo().netGpio.has(ctx.n('C1')) && Math.abs(ctx.current('coil')) > 0.04) ctx.warn('pin', `${ctx.name}: the coil draws ${(Math.abs(ctx.current('coil')) * 1000).toFixed(0)} mA straight from a pin — use a transistor and a flyback diode.`); },
  info: (ctx) => (ctx.state.on ? 'Energised: COM–NO' : 'Released: COM–NC'), summary: (p) => `SRD relay ${p.v} V`, build: (p) => srdModel(String(p.v)),
}));
function relayModule(n) {
  const W = n === 1 ? 50 : n === 2 ? 39 : n === 4 ? 75 : 138, D = n <= 2 ? 51 : n === 4 ? 55 : 56;
  const inPins = [['GND', 'GND'], ...[...Array(n)].map((_, i) => [`IN${i + 1}`, `IN${i + 1}`]), ['VCC', 'VCC (5 V)']];
  const inH = { kind: 'lead', bx: 3, by: D / 2 + ((inPins.length - 1) / 2) * P, dir: 'y', pins: inPins };
  const outs = [];
  for (let i = 0; i < n; i++) {
    const cx = (W / n) * (i + 0.5);
    outs.push({ kind: 'socket', bx: cx - 5.08, by: D - 4, dir: 'x', pitch: 5.08, height: 9.95, pins: [[`NO${i + 1}`, `NO${i + 1}`], [`COM${i + 1}`, `COM${i + 1}`], [`NC${i + 1}`, `NC${i + 1}`]] });
  }
  return moduleDef({
    type: `relay-module-${n}`, name: `Relay module 5 V (${n} channels, optocoupled)`, category: 'Outputs',
    description: `${n} relays (10 A) with optocouplers and LEDs. Inputs are active LOW on most boards (JD-VCC jumper fitted): IN LOW energises that relay, connecting COM to NO.`,
    spec: { w: W, d: D, color: '#2f5fbf', lift: 2.5, headers: [inH, ...outs], holes: [[3, 3, 1.5], [W - 3, 3, 1.5]],
      draw(Pt) { pads(Pt, inH); inPins.forEach(([id], i) => Pt.text(id, 5.6, inH.by - i * P, 0.8, { align: 'left' })); } },
    defaults: { trigger: 'low' },
    inspector: [{ key: 'trigger', label: 'Trigger', type: 'select', options: [{ value: 'low', label: 'Active LOW' }, { value: 'high', label: 'Active HIGH' }] }],
    build(k) {
      k.header(inPins.length, inH.bx, inH.by, { dir: 'y', pins: 'down' });
      for (let i = 0; i < n; i++) {
        const cx = (W / n) * (i + 0.5);
        k.screwTerminal(3, cx - 5.08, D - 4, {});
        k.box(15.5, 15.5, 19, std(0x1f57c8, 0.4), cx, D / 2, { round: 0.6 });
        k.statusLed(`L${i + 1}`, 0xff3030, Math.min(W - 3, 9 + i * 3), 6);
      }
    },
    sim(ctx) {
      const powered = ctx.powered('VCC', 'GND', 4);
      ctx.state.on = [];
      for (let i = 1; i <= n; i++) {
        const lvl = ctx.logic(`IN${i}`);
        const on = !!(powered && (ctx.props.trigger === 'low' ? !lvl : lvl));
        ctx.state.on[i] = on;
        if (ctx.props.trigger === 'low' && powered) ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n(`IN${i}`), r: 1000 }, `in${i}`);
        else ctx.add({ type: 'R', a: ctx.n(`IN${i}`), b: ctx.n('GND'), r: 2200 }, `in${i}`);
        if (on) ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 70 }, `coil${i}`);
        ctx.add({ type: 'R', a: ctx.n(`COM${i}`), b: ctx.n(`NO${i}`), r: on ? 0.05 : 1e9 }, `NO${i}`);
        ctx.add({ type: 'R', a: ctx.n(`COM${i}`), b: ctx.n(`NC${i}`), r: on ? 1e9 : 0.05 }, `NC${i}`);
      }
    },
    visual(ctx, g) {
      const sig = (ctx.state.on || []).map(Boolean).join();
      if (ctx.state.shown !== undefined && ctx.state.shown !== sig) ctx.click();
      ctx.state.shown = sig;
      for (let i = 1; i <= n; i++) setStatusLed(g, `L${i}`, ctx.state.on?.[i] ? 1 : 0);
    },
    reset(g) { for (let i = 1; i <= n; i++) setStatusLed(g, `L${i}`, 0); },
    info: (ctx) => [...Array(n)].map((_, i) => `K${i + 1} ${ctx.state.on?.[i + 1] ? 'ON' : 'off'}`).join(' · '),
    summary: () => `${n}-channel relay module`,
  });
}
OUTPUTS.push(relayModule(2), relayModule(4), relayModule(8));

// ------------------------------------------------------------ solenoid, piezo disc, lamp
OUTPUTS.push(
  loose({
    type: 'solenoid', name: 'Push-pull solenoid (5 / 12 V)', category: 'Outputs',
    pins: [term('+', 'Red lead (+)', -30, 1.2, 8), term('-', 'Black lead (−)', -30, 1.2, -8)],
    description: 'Open-frame push-pull solenoid: the plunger pulls in while powered. Drive it with a MOSFET and put a flyback diode across it.',
    defaults: { v: 12, r: 36 }, modelProps: [],
    variants: [[5, 10, 'JF-0530B 5 V'], [6, 12, 'JF-0530B 6 V'], [12, 36, 'JF-0530B 12 V'], [12, 20, 'JF-0826B 12 V (lock-style)'], [24, 80, 'JF-1039 24 V']].map(([v, r, n]) => ({ id: `SOL-${n}`, name: `Solenoid ${n}`, props: { v, r } })),
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: ctx.props.r }, 'coil'); },
    visual(ctx, g) { const on = Math.abs(ctx.vd('+', '-')) > ctx.props.v * 0.6; const pl = g.userData.plunger; if (pl) pl.position.x = on ? 6 : 12; if (on !== ctx.state.on) { if (ctx.state.on !== undefined) ctx.click(); ctx.state.on = on; } },
    info: (ctx) => (Math.abs(ctx.vd('+', '-')) > ctx.props.v * 0.6 ? 'Pulled in' : 'Released'), summary: (p) => `${p.v} V solenoid`,
    build: () => fresh(() => {
      const b = new MeshBuilder();
      b.box(22, 12, 1.2, KM.steel, mat(0, 6.5, 6));
      b.box(22, 12, 1.2, KM.steel, mat(0, 6.5, -6));
      b.box(22, 1.2, 13, KM.steel, mat(0, 0.6, 0));
      b.add(new THREE.CylinderGeometry(5, 5, 18, 32).rotateZ(Math.PI / 2), std(0xd8b04a, 0.5), mat(0, 6.5, 0));
      const g = group(b, 'solenoid');
      const pl = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 16, 20).rotateZ(Math.PI / 2), KM.steel);
      pl.position.set(12, 6.5, 0);
      g.add(pl);
      g.userData.plunger = pl;
      g.add(cable([[-10, 6, 3], [-20, 3, 6], [-30, 1, 8]], 0xd42a2a, 0.5), cable([[-10, 6, -3], [-20, 3, -6], [-30, 1, -8]], 0x1e1e20, 0.5));
      return g;
    })('s'),
  }),
  loose({
    type: 'piezo-disc', name: 'Piezo disc 27 mm (bare, with leads)', category: 'Outputs',
    pins: [term('+', 'Red lead', -22, 1.2, 4), term('-', 'Black lead', -22, 1.2, -4)],
    description: 'Bare piezo element: a passive sounder (tone()) or, read with analogRead and a 1 MΩ resistor, a knock sensor.',
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 1e5 }, 'PZ'); },
    visual(ctx) { ctx.sounder('+', 'PZ', 1e-5, 0, { type: 'square', volume: 0.2 }); },
    summary: () => 'Piezo disc',
    build: () => fresh(() => {
      const b = new MeshBuilder();
      b.cylinder(13.5, 13.5, 0.3, std(0xc9a646, 0.3, 0.9), mat(0, 0.3, 0), 48);
      b.cylinder(10, 10, 0.25, std(0xd8dadc, 0.4, 0.5), mat(0, 0.55, 0), 48);
      const g = group(b, 'piezo');
      g.add(cable([[0, 0.8, 4], [-12, 1, 4], [-22, 1, 4]], 0xd42a2a, 0.35), cable([[10, 0.6, -2], [-12, 1, -4], [-22, 1, -4]], 0x1e1e20, 0.35));
      return g;
    })('p'),
  }),
  loose({
    type: 'lamp-e10', name: 'Incandescent lamp (E10, with holder)', category: 'Outputs',
    pins: [term('1', 'Terminal 1 (screw)', -10, 7.4, 0, 'socket'), term('2', 'Terminal 2 (screw)', 10, 7.4, 0, 'socket')],
    description: 'Small filament bulb in an E10 holder: a resistive load whose glow follows the power (resistance rises ~10× when hot).',
    defaults: { v: 6, w: 1.8 }, modelProps: [],
    variants: [[2.5, 0.75], [3.8, 1.1], [6, 1.8], [6.3, 1.9], [12, 2.4], [12, 5]].map(([v, w]) => ({ id: `E10-${v}V-${w}W`, name: `E10 lamp ${v} V ${w} W`, props: { v, w } })),
    sim(ctx) {
      const hot = (ctx.props.v * ctx.props.v) / ctx.props.w;
      const frac = Math.min(1, Math.abs(ctx.vd('1', '2')) / ctx.props.v);
      ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: hot * (0.1 + 0.9 * Math.sqrt(frac)) }, 'L');
    },
    visual(ctx, g) { const p = Math.abs(ctx.current('L') * ctx.vd('1', '2')); const m = g.userData.glow; m.emissiveIntensity = 3 * Math.min(1, p / ctx.props.w); },
    reset: glowReset,
    info: (ctx) => `${Math.abs(ctx.current('L') * ctx.vd('1', '2')).toFixed(2)} W`, summary: (p) => `${p.v} V ${p.w} W lamp`,
    build: () => fresh(() => {
      const b = new MeshBuilder();
      b.add(new RoundedBoxGeometry(26, 6, 12, 2, 0.5), std(0xf0ece2, 0.6), mat(0, 3, 0));
      b.cylinder(5.4, 5.4, 7, KM.steel, mat(0, 9, 0), 24);
      for (const x of [-10, 10]) b.cylinder(1.6, 1.6, 1.5, KM.steel, mat(x, 6.6, 0), 16);
      const g = group(b, 'lamp');
      const m = new THREE.MeshPhysicalMaterial({ color: 0xfff1d6, roughness: 0.05, transmission: 0.7, thickness: 1, transparent: true, opacity: 0.8, emissive: 0xffc070, emissiveIntensity: 0 });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(5.5, 32, 24), m);
      bulb.position.y = 17;
      g.add(bulb);
      g.userData.glow = m;
      return g;
    })('l'),
  }),
);

// ------------------------------------------------------------ NeoPixel rings, strips and matrices (WS2812B)
const ringOutline = (R) => Array.from({ length: 64 }, (_, i) => [R + R * Math.cos((i / 64) * Math.PI * 2), R + R * Math.sin((i / 64) * Math.PI * 2)]);
for (const [n, D] of [[8, 32], [16, 44.5], [24, 66], [35, 100], [60, 158]]) {
  const R = D / 2;
  const h = { kind: 'terminal', bx: R - P, by: R - (R - 5) * 0.55, dir: 'x', height: 6, pins: [['DIN', 'DIN'], ['VCC', '5V'], ['GND', 'GND']] };
  OUTPUTS.push(moduleDef({
    type: `neopixel-ring-${n}`, name: `NeoPixel ring (${n} × WS2812B)`, category: 'Outputs',
    description: `${n} addressable RGB LEDs in a ${D} mm ring. Adafruit_NeoPixel strip(${n}, PIN, NEO_GRB + NEO_KHZ800). Each LED draws up to 60 mA at full white: power big rings separately.`,
    spec: { w: D, d: D, color: '#2a2c2f', outline: ringOutline(R), headers: [h], draw(Pt) { Pt.circle(R, R, R - 6, { fill: '#202226' }); pads(Pt, h); Pt.text('DIN  5V  GND', R, h.by - 3, 1.1); } },
    build(k) { k.header(3, h.bx, h.by, { pins: 'up', height: 6 }); return pixelFinish(Array.from({ length: n }, (_, i) => { const a = Math.PI / 2 - (i / n) * Math.PI * 2; return [(R - 3.2) * Math.cos(a), -(R - 3.2) * Math.sin(a)]; }), 1.6); },
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 5000 }, 'supply'); }, visual: pixelVisual, reset: pixelReset,
  }));
}
for (const [n, spacing] of [[10, 16.6], [30, 33.3], [60, 16.6], [144, 6.94]].map(([n, s]) => [Math.min(n, 60), s])) {
  const L = n * spacing;
  const h = { kind: 'lead', bx: 2, by: 5 + P, dir: 'y', pins: [['DIN', 'DIN'], ['VCC', '5V'], ['GND', 'GND']] };
  OUTPUTS.push(moduleDef({
    type: `neopixel-strip-${n}-${Math.round(1000 / spacing)}`, name: `WS2812B LED strip ${n} LEDs (${Math.round(1000 / spacing)} LEDs/m)`, category: 'Outputs',
    description: `Flexible addressable LED strip segment (${n} LEDs, ${Math.round(L)} mm). Data flows from DIN along the arrows; 5 V at up to 60 mA per LED.`,
    spec: { w: L + 6, d: 10, color: '#f2f2f0', lift: 2.5, headers: [h], draw(Pt) { pads(Pt, h); } },
    build(k) { k.header(3, h.bx, h.by, { dir: 'y', pins: 'down' }); return pixelFinish(Array.from({ length: n }, (_, i) => [6 + i * spacing - (L + 6) / 2 + spacing / 2, 0]), 2.5 + 1.6); },
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 5000 }, 'supply'); }, visual: pixelVisual, reset: pixelReset,
  }));
}
for (const [cols, rows, pitch] of [[8, 8, 8], [16, 16, 10], [32, 8, 10]]) {
  const W = cols * pitch, D = rows * pitch;
  const h = { kind: 'terminal', bx: 4, by: D / 2 + P, dir: 'y', height: 6, pins: [['DIN', 'DIN'], ['VCC', '5V'], ['GND', 'GND']] };
  OUTPUTS.push(moduleDef({
    type: `neopixel-matrix-${cols}x${rows}`, name: `WS2812B LED matrix ${cols}×${rows}`, category: 'Outputs',
    description: `${cols * rows} addressable LEDs in a ${cols}×${rows} grid (serpentine order). Use Adafruit_NeoPixel or FastLED with ${cols * rows} pixels.`,
    spec: { w: W, d: D, color: '#1d1e20', headers: [h], draw(Pt) { pads(Pt, h); } },
    build(k) {
      k.header(3, h.bx, h.by, { dir: 'y', pins: 'up', height: 6 });
      const pos = [];
      for (let r = 0; r < rows; r++) for (let c0 = 0; c0 < cols; c0++) { const c = r % 2 ? cols - 1 - c0 : c0; pos.push([(c + 0.5) * pitch - W / 2, -((r + 0.5) * pitch - D / 2)]); }
      return pixelFinish(pos, 1.6);
    },
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 5000 }, 'supply'); }, visual: pixelVisual, reset: pixelReset,
  }));
}

// =================================================================== MOTORS
// ------------------------------------------------------------ DC can motors (all sizes; leads end on the bench)
const CAN = {
  '130': [20, 25, 0.74, 3, 9000, 15], '140': [20, 27, 0.74, 3, 8000, 12], '180': [20.4, 32, 0.74, 6, 9000, 10], '260': [24, 30, 0.82, 6, 8000, 8],
  '280': [24, 30.5, 0.82, 6, 9000, 7], '300': [24, 32, 0.82, 6, 10000, 6], '365': [27.7, 38, 0.82, 12, 7000, 9], '370': [24.4, 30.5, 0.82, 12, 7500, 10],
  '380': [27.7, 38, 0.86, 7.2, 15000, 2.2], '385': [27.7, 38, 0.86, 12, 12000, 4], '390': [27.7, 38, 0.86, 12, 12000, 5], '540': [36, 50, 1, 7.2, 20000, 0.6],
  '550': [36, 57, 1, 12, 18000, 0.8], '555': [36, 57, 1, 12, 6000, 2.5], '775': [42, 66, 1, 12, 10000, 0.5], '795': [42, 66, 1, 24, 12000, 1], '895': [42, 66, 1, 24, 10000, 0.8],
  '716': [7, 16, 1, 3.7, 50000, 3], '720': [7, 20, 1, 3.7, 48000, 2.4], '8520': [8.5, 20, 1, 3.7, 50000, 2],
};
const canMotorModel = fresh((size) => {
  const [D, L, flat] = CAN[size];
  const r = D / 2, Y = r * flat + 0.2;
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(r, r, L, 40).scale(1, 1, flat).rotateZ(Math.PI / 2), D < 10 ? std(0xc9cdd2, 0.25, 0.9) : KM.steel, mat(0, Y, 0));
  b.add(new THREE.CylinderGeometry(r * 0.94, r * 0.94, Math.max(1.5, L * 0.12), 40).scale(1, 1, flat).rotateZ(Math.PI / 2), D >= 36 ? KM.steel : std(0xf2f0e8, 0.5), mat(-L / 2 - L * 0.05, Y, 0));
  b.add(new THREE.CylinderGeometry(Math.max(0.5, D * 0.045), Math.max(0.5, D * 0.045), L * 0.35, 12).rotateZ(Math.PI / 2), KM.steel, mat(L / 2 + L * 0.17, Y, 0));
  const g = group(b, 'canmotor');
  const rotor = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(2, r * 0.6), Math.max(2, r * 0.6), Math.max(1.5, D * 0.12), 28).rotateZ(Math.PI / 2), std(0xe0503e, 0.45));
  const markM = new THREE.Mesh(new THREE.BoxGeometry(Math.max(1.6, D * 0.13), Math.max(2, r * 0.7), 1), KM.white);
  markM.position.y = Math.max(1, r * 0.35);
  rotor.add(hub, markM);
  rotor.position.set(L / 2 + L * 0.3, Y, 0);
  g.add(rotor);
  g.userData.rotor = rotor;
  const tx = -L / 2 - L * 0.1;
  g.add(cable([[tx, Y + r * 0.3, -1.5], [tx - 6, Y, -4], [-L / 2 - 22, 2, -4], [-60, 1.2, -4]], 0xd42a2a, 0.5));
  g.add(cable([[tx, Y + r * 0.3, 1.5], [tx - 6, Y, 4], [-L / 2 - 22, 2, 4], [-60, 1.2, 4]], 0x1e1e20, 0.5));
  return g;
});
const motorVisual = (ctx, g, rpmNom, vNom, slow) => {
  const v = ctx.vd('+', '-');
  const rpm = rpmNom * Math.max(-1.3, Math.min(1.3, v / vNom));
  ctx.state.angle = (ctx.state.angle || 0) + (rpm / 60) * Math.PI * 2 * (ctx.dt / 1000) / slow;
  if (g.userData.rotor) g.userData.rotor.rotation.x = ctx.state.angle;
  if (Math.abs(v) > vNom * 0.15) ctx.sound(60 + Math.min(400, Math.abs(rpm) / 80), { type: 'sawtooth', volume: 0.18 });
  const i = Math.abs(ctx.current('M'));
  if (i > 0.04 && ctx.sim.topo().netGpio.has(ctx.n('+'))) ctx.warn('pin', `${ctx.name} is wired straight to a board pin (${(i * 1000).toFixed(0)} mA) — use a transistor or motor driver.`);
};
const MOTORS = [
  loose({
    type: 'dc-motor-can', name: 'DC motor (can type, all sizes)', category: 'Motors',
    pins: [term('+', 'Red lead (+)', -60, 1.2, -4), term('-', 'Black lead (−)', -60, 1.2, 4)],
    description: 'Brushed DC can motors from tiny coreless 716 / 8520 drone motors to 775 / 895 drill motors. Pick the size: the speed and current follow its rating. Always drive through a transistor, MOSFET or driver.',
    defaults: { size: '280' }, modelProps: ['size'],
    variants: Object.entries(CAN).map(([size, [, , , v, rpm, r]]) => ({ id: `RS-${size}`, name: `${/^(716|720|8520)$/.test(size) ? 'Coreless' : 'DC'} motor ${size} (${v} V, ${rpm} rpm, ~${(v / r).toFixed(1)} A stall)`, props: { size } })),
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: CAN[ctx.props.size][5] }, 'M'); },
    visual(ctx, g) { const [, , , v, rpm] = CAN[ctx.props.size]; motorVisual(ctx, g, rpm, v, 30); },
    info: (ctx) => { const [, , , v, rpm] = CAN[ctx.props.size]; return `${ctx.vd('+', '-').toFixed(2)} V → about ${Math.round(rpm * ctx.vd('+', '-') / v)} rpm`; },
    summary: (p) => `${p.size} DC motor`, specs: (p) => { const [D, L, , v, rpm, r] = CAN[p.size]; return { Size: `Ø${D} × ${L} mm`, 'Rated voltage': `${v} V`, 'No-load speed': `${rpm} rpm`, 'Winding resistance': `${r} Ω` }; },
    build: (p) => canMotorModel(p.size),
  }),
];
const GEAR = {
  n20: { name: 'N20 micro gear motor', ratios: [10, 20, 30, 50, 100, 150, 210, 298, 380, 1000], base: 30000, v: [3, 6, 12], r: 25, dims: [12, 10, 24] },
  jga25: { name: 'JGA25-370 gear motor', ratios: [4.4, 9.6, 21.3, 34, 46.8, 78, 103, 171, 226, 377], base: 6500, v: [6, 12, 24], r: 10, dims: [25, 25, 50] },
  jgy370: { name: 'JGY-370 worm gear motor', ratios: [36, 72, 120, 216, 400, 600, 1000], base: 6000, v: [6, 12, 24], r: 10, dims: [32, 24, 55] },
};
const gearModel = fresh((key) => {
  const [kind] = key.split('|');
  const [W, H, L] = GEAR[kind].dims;
  const b = new MeshBuilder();
  const Y = H / 2 + 0.2;
  if (kind === 'n20') {
    b.add(new RoundedBoxGeometry(9, 10, 12, 2, 0.4), std(0xd9b45a, 0.35, 0.7), mat(5, Y, 0));
    b.add(new THREE.CylinderGeometry(5, 5, 15, 28).scale(1, 0.82, 1).rotateZ(Math.PI / 2), KM.steel, mat(-7, Y, 0));
  } else if (kind === 'jga25') {
    b.add(new THREE.CylinderGeometry(12.5, 12.5, 22, 40).rotateZ(Math.PI / 2), std(0xd9b45a, 0.35, 0.7), mat(9, Y, 0));
    b.add(new THREE.CylinderGeometry(12, 12, 30, 40).rotateZ(Math.PI / 2), KM.steel, mat(-17, Y, 0));
  } else {
    b.add(new RoundedBoxGeometry(32, 24, 22, 2, 1), std(0x2a2b2e, 0.4, 0.4), mat(10, Y, 0));
    b.add(new THREE.CylinderGeometry(12, 12, 30, 40).rotateZ(Math.PI / 2), KM.steel, mat(-18, Y, 0));
  }
  const g = group(b, 'gear');
  const rotor = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(kind === 'n20' ? 1.5 : 3, kind === 'n20' ? 1.5 : 3, kind === 'n20' ? 10 : 14, 16).rotateZ(Math.PI / 2), KM.steel);
  const flagM = new THREE.Mesh(new THREE.BoxGeometry(1, kind === 'n20' ? 4 : 8, 1.2), std(0xe0503e, 0.4));
  flagM.position.set(kind === 'n20' ? 4 : 6, kind === 'n20' ? 2 : 4, 0);
  rotor.add(shaft, flagM);
  rotor.position.set(kind === 'n20' ? 14 : 26, Y, 0);
  g.add(rotor);
  g.userData.rotor = rotor;
  g.add(cable([[kind === 'n20' ? -15 : -33, Y, -1.5], [-45, 2, -4], [-60, 1.2, -4]], 0xd42a2a, 0.45), cable([[kind === 'n20' ? -15 : -33, Y, 1.5], [-45, 2, 4], [-60, 1.2, 4]], 0x1e1e20, 0.45));
  return g;
});
for (const [kind, gm] of Object.entries(GEAR)) {
  MOTORS.push(loose({
    type: `gearmotor-${kind}`, name: `${gm.name} (all ratios)`, category: 'Motors',
    pins: [term('+', 'Red lead (+)', -60, 1.2, -4), term('-', 'Black lead (−)', -60, 1.2, 4)],
    description: `${gm.name}: a DC motor with a reduction gearbox. Pick the voltage and ratio; output speed ≈ motor speed / ratio. Drive it with an H-bridge.`,
    defaults: { v: gm.v[0], ratio: gm.ratios[3] },
    variants: gm.v.flatMap((v) => gm.ratios.map((ratio) => ({ id: `${kind}-${v}V-1:${ratio}`, name: `${gm.name.split(' (')[0]} ${v} V 1:${ratio} (${Math.round(gm.base / ratio)} rpm)`, props: { v, ratio } }))),
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: gm.r * ctx.props.v / gm.v[0] }, 'M'); },
    visual(ctx, g) { motorVisual(ctx, g, gm.base / ctx.props.ratio, ctx.props.v, 1); },
    info: (ctx) => `${ctx.vd('+', '-').toFixed(2)} V → about ${Math.round((gm.base / ctx.props.ratio) * ctx.vd('+', '-') / ctx.props.v)} rpm`,
    summary: (p) => `${gm.name.split(' (')[0]} ${p.v} V 1:${p.ratio}`, build: (p) => gearModel(`${kind}|${p.v}`),
  }));
}

// ------------------------------------------------------------ servos (micro / standard / continuous)
const SERVO_CONN = { x: -34, z: 18 };
const servoModel = fresh((key) => {
  const [size, color, label] = key.split('|');
  const k = size === 'std' ? 1.75 : 1;
  const body = new THREE.MeshPhysicalMaterial({ color: Number(color), roughness: 0.35, transmission: size === 'std' ? 0 : 0.15, thickness: 3 });
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(22.8 * k, 22.7 * k, 12.2 * k, 2, 0.6), body, mat(0, 11.35 * k, 0));
  b.add(new RoundedBoxGeometry(32.3 * k, 2.5, 12.2 * k, 2, 0.4), body, mat(0, 16.6 * k, 0));
  b.add(new RoundedBoxGeometry(14 * k, 4.2 * k, 11.6 * k, 2, 2), body, mat(3.4 * k, 22.7 * k + 2.1 * k, 0));
  b.cylinder(2.4 * k, 2.4 * k, 3, KM.white, mat(5.4 * k, 22.7 * k + 4.2 * k + 1.5, 0), 20);
  b.add(new RoundedBoxGeometry(7.6, 14, 2.6, 2, 0.3), KM.black, mat(SERVO_CONN.x, 7, SERVO_CONN.z));
  const g = group(b, 'servo');
  [0x6b3a1f, 0xd42a2a, 0xf07c1a].forEach((c, i) => g.add(cable([[-11 * k, 3 + i * 0.1, -1.2 + i * 1.2], [-20 * k, 1, 4 + i], [-28, 1, 12 + i], [SERVO_CONN.x - P + i * P, 14.5, SERVO_CONN.z]], c, 0.5)));
  const horn = new THREE.Group();
  const arm = new THREE.Mesh(new RoundedBoxGeometry(20 * k, 1.6, 5 * k, 2, 0.6), KM.white);
  arm.position.x = 7 * k;
  horn.add(arm, new THREE.Mesh(new THREE.CylinderGeometry(3.4 * k, 3.4 * k, 1.8, 24), KM.white));
  horn.position.set(5.4 * k, 22.7 * k + 4.2 * k + 3.6, 0);
  g.add(horn);
  g.userData.horn = horn;
  const tex = canvasTexture(400, 120, (ctx, w, h) => { ctx.clearRect(0, 0, w, h); text(ctx, label, w / 2, h * 0.45, h * 0.3, { color: '#e8eef8', weight: 700 }); });
  const lab = new THREE.Mesh(new THREE.PlaneGeometry(18 * k, 5.4 * k), new THREE.MeshStandardMaterial({ map: tex, transparent: true }));
  lab.position.set(0, 9 * k, 6.12 * k);
  g.add(lab);
  return g;
});
function servoFamily(type, name, size, description, rows, cont = false) {
  return loose({
    type, name, category: 'Motors',
    pins: [term('GND', 'Brown: GND', SERVO_CONN.x - P, 14, SERVO_CONN.z, 'socket'), term('VCC', 'Red: +5 V', SERVO_CONN.x, 14, SERVO_CONN.z, 'socket'), term('SIG', 'Orange: signal (PWM)', SERVO_CONN.x + P, 14, SERVO_CONN.z, 'socket')],
    description, defaults: { ...rows[0][2], mark: rows[0][0] }, modelProps: ['mark'],
    variants: rows.map(([mark, n, props]) => ({ id: mark, name: n, props: { mark, ...props } })),
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: size === 'std' ? 250 : 500 }, 'supply'); },
    visual(ctx, g) {
      const gpio = ctx.sim.topo().netGpio.get(ctx.n('SIG'));
      const servo = gpio !== undefined ? ctx.sim.pins.get(gpio)?.servo : null;
      const powered = ctx.powered('VCC', 'GND', 4);
      if (cont) {
        // Continuous rotation: 90° = stop, 0 / 180 = full speed either way.
        const speed = servo && powered ? (servo.angle - 90) / 90 : 0;
        ctx.state.angle = (ctx.state.angle || 0) + speed * (ctx.props.rpm || 110) / 60 * 360 * (ctx.dt / 1000);
        g.userData.horn.rotation.y = -(ctx.state.angle * Math.PI) / 180;
        if (Math.abs(speed) > 0.05) ctx.sound(300, { type: 'sawtooth', volume: 0.2 });
        return;
      }
      const target = servo && powered ? servo.angle : ctx.state.angle ?? 90;
      const cur = ctx.state.angle ?? 90;
      const step = (60 / (ctx.props.speed || 0.1)) * (ctx.dt / 1000);
      const next = Math.abs(target - cur) <= step ? target : cur + Math.sign(target - cur) * step;
      ctx.state.angle = next;
      g.userData.horn.rotation.y = -((next - 90) * Math.PI) / 180;
      if (Math.abs(next - cur) > 0.01) ctx.sound(320 + Math.random() * 40, { type: 'sawtooth', volume: 0.25 });
      if (servo && !powered && ctx.running) ctx.warn('pwr', `${ctx.name} has a signal but no power: connect red to 5 V and brown to GND.`);
    },
    reset(g) { g.userData.horn.rotation.y = 0; },
    info: (ctx) => (cont ? `Speed ${Math.round(((ctx.sim.pins.get(ctx.sim.topo().netGpio.get(ctx.n('SIG')))?.servo?.angle ?? 90) - 90) / 0.9)} %` : `Angle ${Math.round(ctx.state.angle ?? 90)}°`),
    summary: (p) => `${p.mark} servo`,
    specs: (p) => ({ Model: p.mark, Torque: `${p.torque} kg·cm`, Speed: cont ? `${p.rpm} rpm` : `${p.speed} s / 60°`, Gears: p.metal ? 'Metal' : 'Plastic', Rotation: cont ? 'Continuous' : '0–180°' }),
    build: (p) => servoModel(`${size}|${p.color}|${p.mark}`),
  });
}
MOTORS.push(
  servoFamily('servo-micro', 'Micro servo 9 g (SG90 / MG90S family)', 'micro', '9 g micro servos, 0–180°, 4.8–6 V: brown GND, red 5 V, orange signal (Servo library).', [
    ['SG90', 'TowerPro SG90 (1.8 kg·cm, plastic gears)', { torque: 1.8, speed: 0.1, metal: 0, color: 0x2f6fd6 }], ['MG90S', 'TowerPro MG90S (2.2 kg·cm, metal gears)', { torque: 2.2, speed: 0.1, metal: 1, color: 0x1d1e20 }],
    ['SG92R', 'TowerPro SG92R (2.5 kg·cm)', { torque: 2.5, speed: 0.1, metal: 0, color: 0x2f6fd6 }], ['ES08MA II', 'EMAX ES08MA II (2 kg·cm, metal)', { torque: 2, speed: 0.1, metal: 1, color: 0x1d1e20 }],
    ['MG92B', 'TowerPro MG92B (3.5 kg·cm, metal)', { torque: 3.5, speed: 0.08, metal: 1, color: 0x1d1e20 }]]),
  servoFamily('servo-standard', 'Standard servo (MG996R / MG995 family)', 'std', 'Standard-size servos (40 × 20 × 38 mm), 0–180°, 4.8–7.2 V. They draw up to 2.5 A: power them from a separate 5–6 V supply with a common ground.', [
    ['MG996R', 'TowerPro MG996R (11 kg·cm, metal gears)', { torque: 11, speed: 0.17, metal: 1, color: 0x1d1e20 }], ['MG995', 'TowerPro MG995 (10 kg·cm, metal)', { torque: 10, speed: 0.2, metal: 1, color: 0x1d1e20 }],
    ['DS3218', 'DS3218 (20 kg·cm, metal, digital)', { torque: 20, speed: 0.16, metal: 1, color: 0x1d1e20 }], ['S3003', 'Futaba S3003 (3.2 kg·cm)', { torque: 3.2, speed: 0.23, metal: 0, color: 0x1d1e20 }],
    ['HS-311', 'Hitec HS-311 (3.5 kg·cm)', { torque: 3.5, speed: 0.19, metal: 0, color: 0x1d1e20 }], ['MG958', 'TowerPro MG958 (18 kg·cm, metal)', { torque: 18, speed: 0.18, metal: 1, color: 0x1d1e20 }],
    ['DS3225', 'DS3225 (25 kg·cm, waterproof)', { torque: 25, speed: 0.14, metal: 1, color: 0x1d1e20 }]]),
  servoFamily('servo-continuous', 'Continuous-rotation servo (FS90R / FS5103R)', 'micro', 'Servos that spin continuously: write(90) stops, write(0) / write(180) run at full speed either way — wheels for small robots.', [
    ['FS90R', 'FEETECH FS90R (110 rpm)', { torque: 1.5, rpm: 110, metal: 0, color: 0x1d1e20 }], ['FS5103R', 'FEETECH FS5103R (standard size)', { torque: 3, rpm: 60, metal: 0, color: 0x1d1e20 }],
    ['SG90-360', 'SG90 360° (continuous)', { torque: 1.6, rpm: 100, metal: 0, color: 0x2f6fd6 }]], true),
);

// ------------------------------------------------------------ NEMA steppers (frame sizes), fans, pumps, BLDC
const NEMA = { 8: [20.3, 30, 0.6, 4.6], 11: [28, 32, 0.67, 1.5], 14: [35, 34, 1, 2.7], 17: [42.3, 40, 1.5, 2.8], 23: [56.4, 56, 2.8, 0.9] };
const nemaModel = fresh((fr) => {
  const [S, L] = NEMA[fr];
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(S, S, L * 0.25, 2, 2), KM.dark, mat(0, S / 2, L * 0.125));
  b.add(new RoundedBoxGeometry(S, S, L * 0.5, 2, 2), std(0x111214, 0.4, 0.4), mat(0, S / 2, -L * 0.25));
  b.add(new RoundedBoxGeometry(S, S, L * 0.25, 2, 2), KM.dark, mat(0, S / 2, -L * 0.625));
  b.cylinder(S * 0.26, S * 0.26, 2, KM.steel, mat(0, S / 2, L * 0.25 + 1, Math.PI / 2, 0, 0), 32);
  b.add(new RoundedBoxGeometry(10.2, 14, 2.6, 2, 0.3), KM.black, mat(0, 7, -52));
  const g = group(b, 'nema');
  [0x1e1e20, 0x2f8f46, 0xd42a2a, 0x2766d6].forEach((c, i) => g.add(cable([[-3.75 + i * 2.5, 5, -L * 0.75], [-3.75 + i * 2.5, 3, -L * 0.75 - 6], [-3.81 + i * P, 14.5, -52]], c, 0.5)));
  const shaft = new THREE.Group();
  const sh = new THREE.Mesh(new THREE.CylinderGeometry(S * 0.06, S * 0.06, 20, 20).rotateX(Math.PI / 2), KM.steel);
  sh.position.z = 10;
  const flag = new THREE.Mesh(new THREE.BoxGeometry(S * 0.1, S * 0.18, 12), std(0xe0503e, 0.4));
  flag.position.set(0, S * 0.1, 12);
  shaft.add(sh, flag);
  shaft.position.set(0, S / 2, L * 0.25 + 2);
  g.add(shaft);
  g.userData.shaft = shaft;
  return g;
});
MOTORS.push(loose({
  type: 'stepper-nema', name: 'Stepper motor NEMA 8 – 23 (bipolar)', category: 'Motors',
  pins: [term('A+', 'Black: coil A+', -3.81, 14, -52, 'socket'), term('A-', 'Green: coil A−', -1.27, 14, -52, 'socket'), term('B+', 'Red: coil B+', 1.27, 14, -52, 'socket'), term('B-', 'Blue: coil B−', 3.81, 14, -52, 'socket')],
  description: '1.8° (200 steps/rev) bipolar steppers in every common frame size. Drive them with an A4988 / DRV8825 / TMC2209: coil A to 1A/1B, coil B to 2A/2B.',
  defaults: { frame: 17 }, modelProps: ['frame'],
  variants: Object.entries(NEMA).map(([fr, [S, L, amps, ohm]]) => ({ id: `NEMA${fr}`, name: `NEMA ${fr} stepper (${S} mm, ${amps} A, ${ohm} Ω)`, props: { frame: Number(fr) } })),
  sim(ctx) { const r = NEMA[ctx.props.frame][3]; ctx.add({ type: 'R', a: ctx.n('A+'), b: ctx.n('A-'), r }, 'A'); ctx.add({ type: 'R', a: ctx.n('B+'), b: ctx.n('B-'), r }, 'B'); },
  visual(ctx, g) {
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
  summary: (p) => `NEMA ${p.frame} stepper`, build: (p) => nemaModel(String(p.frame)),
}));
const fanModel = fresh((sS) => {
  const S = Number(sS), T = S >= 80 ? 25 : S >= 50 ? 15 : 10;
  const b = new MeshBuilder();
  const frame = std(0x222326, 0.5);
  b.box(S, 2.5, S, frame, mat(0, 1.25, 0));
  b.box(S, 2.5, S, frame, mat(0, T - 1.25, 0));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(S * 0.15, T, S * 0.15, frame, mat(x * S * 0.425, T / 2, z * S * 0.425));
  b.cylinder(S * 0.2, S * 0.2, T - 1, frame, mat(0, T / 2, 0), 32);
  const g = group(b, 'fan');
  const rotor = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(S * 0.27, 0.8, S * 0.13), std(0x2b2d31, 0.45));
    blade.position.set(S * 0.33, 0, 0);
    blade.rotation.x = 0.45;
    const arm = new THREE.Group();
    arm.add(blade);
    arm.rotation.y = (i / 7) * Math.PI * 2;
    rotor.add(arm);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(S * 0.2, S * 0.2, 1, 32), KM.white);
  hub.position.y = T / 2 - 1;
  rotor.add(hub);
  rotor.position.y = T / 2;
  g.add(rotor);
  g.userData.rotor = rotor;
  // Leads always end at the same spot (the part's pins), whatever the fan size.
  g.add(cable([[-S * 0.2, T * 0.6, S / 2], [-S * 0.2 - 5, 3, S / 2 + 4], [-40, 1.2, 70]], 0xd42a2a, 0.45), cable([[-S * 0.2 + 2, T * 0.6, S / 2], [-S * 0.2 - 3, 3, S / 2 + 4], [-37.5, 1.2, 70]], 0x1e1e20, 0.45));
  return g;
});
for (const v of [5, 12, 24]) {
  MOTORS.push(loose({
    type: `fan-${v}v-axial`, name: `Cooling fan ${v} V (25 – 120 mm)`, category: 'Motors',
    pins: (() => [term('+', `Red: +${v} V`, -40, 1.2, 70, 'terminal'), term('-', 'Black: GND', -37.5, 1.2, 70, 'terminal')])(),
    description: `Brushless axial ${v} V fan in every common size. Red +, black −. Switch or PWM it with a transistor / MOSFET.`,
    defaults: { size: 40 }, modelProps: ['size'],
    variants: [25, 30, 40, 50, 60, 70, 80, 92, 120].map((size) => ({ id: `FAN-${v}V-${size}`, name: `${size} mm ${v} V fan`, props: { size } })),
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: (v * v) / (0.3 + ctx.props.size / 60) }, 'M'); },
    visual(ctx, g) {
      const u = Math.max(0, ctx.vd('+', '-'));
      const rpm = u < v * 0.4 ? 0 : (12000 - ctx.props.size * 70) * Math.min(1.2, u / v);
      ctx.state.angle = (ctx.state.angle || 0) + (rpm / 60) * Math.PI * 2 * (ctx.dt / 1000) / 25;
      g.userData.rotor.rotation.y = ctx.state.angle;
      if (rpm > 0) ctx.sound(90 + rpm / 120, { type: 'triangle', volume: 0.12 });
    },
    info: (ctx) => `${ctx.vd('+', '-').toFixed(2)} V`, summary: (p) => `${p.size} mm ${v} V fan`, build: (p) => fanModel(String(p.size)),
  }));
}
MOTORS.push(
  loose({
    type: 'pump-peristaltic', name: 'Peristaltic pump 12 V', category: 'Motors', pins: [term('+', 'Red: +', -40, 1.2, 10), term('-', 'Black: −', -40, 1.2, -10)],
    description: 'Dosing pump: rollers squeeze a silicone tube (≈ 50 ml/min at 12 V). Liquid never touches the pump.',
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 60 }, 'M'); }, visual(ctx, g) { motorVisual(ctx, g, 100, 12, 1); },
    summary: () => 'Peristaltic pump',
    build: () => fresh(() => {
      const b = new MeshBuilder();
      b.add(new THREE.CylinderGeometry(14, 14, 18, 40).rotateZ(Math.PI / 2), std(0x2a2b2e, 0.4), mat(8, 15, 0));
      b.add(new THREE.CylinderGeometry(12, 12, 30, 40).rotateZ(Math.PI / 2), KM.steel, mat(-16, 15, 0));
      b.add(new THREE.CylinderGeometry(13, 13, 1, 40).rotateZ(Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 0.8, roughness: 0.05, transparent: true, opacity: 0.5 }), mat(17.5, 15, 0));
      const g = group(b, 'perist');
      const rotor = new THREE.Group();
      for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 6, 16).rotateZ(Math.PI / 2), KM.white); r.position.set(0, 7 * Math.cos((i * Math.PI * 2) / 3), 7 * Math.sin((i * Math.PI * 2) / 3)); rotor.add(r); }
      rotor.position.set(14, 15, 0);
      g.add(rotor);
      g.userData.rotor = rotor;
      g.add(cable([[-30, 15, 2], [-36, 4, 8], [-40, 1, 10]], 0xd42a2a, 0.45), cable([[-30, 15, -2], [-36, 4, -8], [-40, 1, -10]], 0x1e1e20, 0.45));
      return g;
    })('p'),
  }),
  loose({
    type: 'pump-air', name: 'Mini air pump 3–6 V', category: 'Motors', pins: [term('+', 'Red: +', -30, 1.2, 6), term('-', 'Black: −', -30, 1.2, -6)],
    description: 'Small diaphragm air pump (aquarium bubblers, inflation, vacuum).',
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 20 }, 'M'); }, visual(ctx, g) { motorVisual(ctx, g, 3000, 5, 30); },
    summary: () => 'Air pump',
    build: () => memo(() => {
      const b = new MeshBuilder();
      b.add(new THREE.CylinderGeometry(9, 9, 22, 32).rotateZ(Math.PI / 2), KM.steel, mat(-6, 9.2, 0));
      b.add(new RoundedBoxGeometry(14, 16, 16, 2, 1), std(0x2a2b2e, 0.45), mat(12, 8.2, 0));
      b.cylinder(1.6, 1.6, 8, KM.white, mat(12, 20, 0), 16);
      const g = group(b, 'airpump');
      g.add(cable([[-17, 9, 2], [-24, 3, 5], [-30, 1, 6]], 0xd42a2a, 0.45), cable([[-17, 9, -2], [-24, 3, -5], [-30, 1, -6]], 0x1e1e20, 0.45));
      return g;
    })('a'),
  }),
  loose({
    type: 'bldc-a2212', name: 'Brushless outrunner motor A2212 / 2205', category: 'Motors', simulated: false,
    // A propeller dropped on the shaft mounts on the motor (and turns with it in the Play area).
    decks: [{ x0: -8, x1: 8, z0: -8, z1: 8, y: 31, kind: 'prop' }],
    pins: [term('A', 'Phase A', -40, 1.2, -P), term('B', 'Phase B', -40, 1.2, 0), term('C', 'Phase C', -40, 1.2, P)],
    description: 'Three-phase brushless outrunner for drones and RC planes (A2212 1000 KV, 2205 2300 KV). Needs an ESC; swap any two phases to reverse. Shown in 3D (three-phase commutation is not simulated).',
    defaults: { kv: 1000 }, variants: [[1000, 'A2212 1000 KV'], [1400, 'A2212 1400 KV'], [2300, '2205 2300 KV'], [2600, '2206 2600 KV']].map(([kv, n]) => ({ id: `BLDC-${kv}`, name: `Brushless motor ${n}`, props: { kv } })),
    summary: (p) => `${p.kv} KV brushless motor`,
    build: () => memo(() => {
      const b = new MeshBuilder();
      b.add(new THREE.CylinderGeometry(14, 14, 3, 6), KM.dark, mat(0, 1.5, 0));
      b.add(new THREE.CylinderGeometry(13.8, 13.8, 22, 40), std(0xc8302c, 0.35, 0.6), mat(0, 14.5, 0));
      b.cylinder(1.6, 1.6, 12, KM.steel, mat(0, 31, 0), 16);
      const g = group(b, 'bldc');
      [0xd42a2a, 0xf2c21b, 0x1e1e20].forEach((c, i) => g.add(cable([[-12, 3, (i - 1) * 2], [-26, 2, (i - 1) * P], [-40, 1.2, (i - 1) * P]], c, 0.6)));
      return g;
    })('b'),
  }),
);

// =================================================================== DISPLAYS
// ------------------------------------------------------------ bare 4-digit 7-segment (5641AS / BS), multiplexed
const SEG_PINS = [['e', 1], ['d', 2], ['dp', 3], ['c', 4], ['g', 5], ['D4', 6], ['b', 7], ['D3', 8], ['D2', 9], ['f', 10], ['a', 11], ['D1', 12]];
function drawDigits4(ctx, w, h, lit, color) {
  ctx.fillStyle = '#16171a'; ctx.fillRect(0, 0, w, h);
  const dw = w / 4.4;
  const seg = (x, y, horiz, on) => { ctx.fillStyle = on ? color : '#2a2224'; if (horiz) ctx.fillRect(x, y, dw * 0.5, h * 0.06); else ctx.fillRect(x, y, dw * 0.09, h * 0.33); };
  for (let d = 0; d < 4; d++) {
    const x = dw * 0.4 + d * dw * 1.0, L = (s) => lit[d]?.includes(s);
    seg(x + dw * 0.1, h * 0.1, true, L('a')); seg(x + dw * 0.6, h * 0.14, false, L('b')); seg(x + dw * 0.6, h * 0.52, false, L('c'));
    seg(x + dw * 0.1, h * 0.86, true, L('d')); seg(x, h * 0.52, false, L('e')); seg(x, h * 0.14, false, L('f')); seg(x + dw * 0.1, h * 0.48, true, L('g'));
    ctx.fillStyle = L('dp') ? color : '#2a2224'; ctx.beginPath(); ctx.arc(x + dw * 0.8, h * 0.9, h * 0.035, 0, Math.PI * 2); ctx.fill();
  }
}
const SEG_COLORS = { red: '#ff3020', green: '#3dff5a', blue: '#3d8dff', yellow: '#ffd21a', white: '#f4f7ff' };
const DISPLAYS = [leaded({
  type: 'seven-seg-4digit', name: '4-digit 7-segment display 0.56" (5641AS / BS)', category: 'Displays',
  pins: SEG_PINS.map(([id, n]) => lead(id, `${n}: ${id.startsWith('D') ? `Digit ${id[1]} common` : `Segment ${id}`}`, ((n <= 6 ? n - 1 : 12 - n) - 2.5) * P, n <= 6 ? 3 * P : -3 * P)),
  description: 'Bare multiplexed 4-digit display: 8 segment lines shared by all digits, one common pin per digit. 5641AS = common cathode (digit pin LOW lights it), 5641BS = common anode (digit pin HIGH). Use SevSeg, or scan the digits fast yourself; add 220 Ω on each segment.',
  defaults: { ca: 0, color: 'red' }, modelProps: [],
  variants: Object.keys(SEG_COLORS).flatMap((color) => [0, 1].map((ca) => ({ id: `5641${ca ? 'B' : 'A'}S-${color}`, name: `5641${ca ? 'B' : 'A'}S ${color}, common ${ca ? 'anode' : 'cathode'}`, props: { ca, color } }))),
  sim(ctx) {
    for (const s of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp']) for (let d = 1; d <= 4; d++) {
      const [an, ca] = ctx.props.ca ? [`D${d}`, s] : [s, `D${d}`];
      ctx.add(ledElement(ctx.n(an), ctx.n(ca), ctx.props.color === 'blue' || ctx.props.color === 'white' ? 'blue' : ctx.props.color), `${s}${d}`);
    }
  },
  visual(ctx, g) {
    // Persistence of vision: a segment stays visibly lit briefly after its digit is scanned off.
    const now = ctx.t || 0;
    ctx.state.last ||= {};
    for (const s of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp']) for (let d = 1; d <= 4; d++) if (ctx.current(`${s}${d}`) > 0.0015) ctx.state.last[`${s}${d}`] = now;
    const lit = [1, 2, 3, 4].map((d) => ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'].filter((s) => now - (ctx.state.last[`${s}${d}`] ?? -1e9) < 40));
    const sig = lit.map((x) => x.join('')).join('|');
    if (sig === ctx.state.sig) return;
    ctx.state.sig = sig;
    const sc = g.userData.screen;
    redraw(sc.tex, (c, w, h) => drawDigits4(c, w, h, lit, SEG_COLORS[ctx.props.color]));
    sc.mat.emissiveIntensity = lit.some((x) => x.length) ? 0.9 : 0;
  },
  reset(g, p) { const sc = g.userData.screen; redraw(sc.tex, (c, w, h) => drawDigits4(c, w, h, [], SEG_COLORS[p?.color || 'red'])); sc.mat.emissiveIntensity = 0; },
  summary: (p) => `4-digit display (common ${p.ca ? 'anode' : 'cathode'})`,
  build(p) {
    const b = new MeshBuilder();
    b.add(new RoundedBoxGeometry(50.4, 8, 19, 2, 0.4), KM.black, mat(0, 4.6, 0));
    for (const [, n] of SEG_PINS) { const x = ((n <= 6 ? n - 1 : 12 - n) - 2.5) * P, z = n <= 6 ? 3 * P : -3 * P; b.add(leadGeometry([[x, 1, z], [x, -INSERT, z]], 0.25, 0.3), NICKEL); }
    const g = group(b, 'seg4');
    const tex = canvasTexture(800, 300, (c, w, h) => drawDigits4(c, w, h, [], SEG_COLORS[p.color]));
    const m = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0, roughness: 0.4 });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(49, 18).rotateX(-Math.PI / 2), m);
    face.position.y = 8.62;
    g.add(face);
    g.userData.screen = { tex, mat: m };
    return g;
  },
})];
// ------------------------------------------------------------ SPI / I2C display panels (3D with exact pinouts)
const panel = (o) => brk({ category: 'Displays', pwrLed: false, ...o });
DISPLAYS.push(
  panel({ type: 'oled-091', name: 'OLED 0.91" 128x32 (I2C, SSD1306)', pins: 'GND VCC SCL SDA', w: 38, d: 12, color: 'blue', title: '', description: 'Small 128 × 32 OLED strip on I2C (0x3C).', deco: [['screen', 21, 7, 30, 8]] }),
  panel({ type: 'oled-13-sh1106', name: 'OLED 1.3" 128x64 (I2C, SH1106)', pins: 'VCC GND SCL SDA', w: 35, d: 34, color: 'blue', title: '', description: '1.3" OLED with the SH1106 controller (U8g2 library), I2C 0x3C.', deco: [['screen', 17.5, 19, 33, 20]] }),
  panel({ type: 'oled-096-spi', name: 'OLED 0.96" 128x64 (SPI, 7-pin)', pins: 'GND VCC D0=D0_(SCK) D1=D1_(MOSI) RES DC CS', w: 27, d: 28, color: 'blue', title: '', description: 'SPI version of the 0.96" SSD1306 OLED (fast refresh).', deco: [['screen', 13.5, 16, 26, 15]] }),
  panel({ type: 'oled-154-spi', name: 'OLED 1.54" 128x64 (SPI)', pins: 'GND VCC D0=D0_(SCK) D1=D1_(MOSI) RES DC CS', w: 44, d: 37, color: 'blue', title: '', description: '1.54" SSD1309 OLED on SPI.', deco: [['screen', 22, 21, 40, 22]] }),
  panel({ type: 'tft-st7735-18', name: 'TFT 1.8" 128x160 (ST7735, SPI)', pins: 'LED SCK SDA A0 RESET CS GND VCC', w: 35, d: 57, color: 'red', title: '', description: 'Colour TFT with SD slot on the back (Adafruit_ST7735).', deco: [['screen', 17.5, 30, 34, 45]] }),
  panel({ type: 'tft-ili9341-28', name: 'TFT 2.8" 240x320 touch (ILI9341, SPI)', pins: 'VCC GND CS RESET DC SDI=SDI_(MOSI) SCK LED SDO=SDO_(MISO) T_CLK T_CS T_DIN T_DO T_IRQ', w: 50, d: 86, color: 'red', title: '', description: '2.8" colour TFT with resistive touch (XPT2046) and SD slot.', deco: [['screen', 25, 46, 47, 63]] }),
  panel({ type: 'tft-ili9341-24', name: 'TFT 2.4" 240x320 (ILI9341, SPI)', pins: 'VCC GND CS RESET DC SDI=SDI_(MOSI) SCK LED SDO=SDO_(MISO)', w: 44, d: 77, color: 'red', title: '', description: '2.4" colour TFT on SPI.', deco: [['screen', 22, 42, 41, 55]] }),
  panel({ type: 'tft-st7789-13', name: 'IPS 1.3" 240x240 (ST7789, SPI)', pins: 'GND VCC SCL SDA RES DC BLK', w: 28, d: 39, color: 'blue', title: '', description: 'Bright square IPS display (Adafruit_ST7789 / TFT_eSPI).', deco: [['screen', 14, 22, 26, 26]] }),
  panel({ type: 'tft-st7789-20', name: 'IPS 2.0" 240x320 (ST7789, SPI)', pins: 'GND VCC SCL SDA RES DC CS BL', w: 35, d: 52, color: 'blue', title: '', description: '2.0" IPS colour display on SPI.', deco: [['screen', 17.5, 28, 32, 41]] }),
  panel({ type: 'epaper-29', name: 'E-paper 2.9" 296x128 (SPI)', pins: 'VCC GND DIN CLK CS DC RST BUSY', w: 89, d: 38, color: 'black', title: '', description: 'Black/white e-ink panel (GxEPD2): keeps its image with no power.', deco: [['box', 47, 21, 79, 36, 0.8, 0xe9e9e4]] }),
  panel({ type: 'epaper-213', name: 'E-paper 2.13" 250x122 (SPI)', pins: 'VCC GND DIN CLK CS DC RST BUSY', w: 65, d: 30, color: 'black', title: '', description: '2.13" e-ink display (GxEPD2).', deco: [['box', 35, 17, 58, 29, 0.8, 0xe9e9e4]] }),
  panel({ type: 'epaper-154', name: 'E-paper 1.54" 200x200 (SPI)', pins: 'VCC GND DIN CLK CS DC RST BUSY', w: 48, d: 33, color: 'black', title: '', description: '1.54" square e-ink display.', deco: [['box', 24, 19, 32, 32, 0.8, 0xe9e9e4]] }),
  panel({ type: 'nokia-5110', name: 'Nokia 5110 LCD 84x48 (PCD8544)', pins: 'RST CE DC DIN CLK VCC BL GND', w: 45, d: 45, color: 'red', title: '', description: 'Classic monochrome LCD from the Nokia 5110 phone (Adafruit_PCD8544), 3.3 V.', deco: [['box', 22.5, 24, 40, 32, 3, 0x9fb9a5]] }),
  panel({ type: 'lcd-12864', name: 'Graphic LCD 128x64 (ST7920)', pins: 'GND VCC VO RS RW E DB0 DB1 DB2 DB3 DB4 DB5 DB6 DB7 PSB NC VOUT RST BLA BLK', w: 93, d: 70, color: 'green', title: '', description: '128 × 64 graphic LCD with Chinese-font controller (U8g2), parallel or serial (PSB LOW).', deco: [['box', 46, 38, 72, 40, 6, 0x2f6fe0]] }),
  panel({ type: 'tm1638-board', name: 'LED&KEY board TM1638 (8 digits, 8 LEDs, 8 keys)', pins: 'VCC GND STB CLK DIO', w: 76, d: 50, color: 'blue', title: 'TM1638', description: '8-digit display, 8 LEDs and 8 buttons on three wires (TM1638 library).', deco: [['box', 38, 30, 70, 12, 7, 'black'], ['button', 10, 10], ['button', 20, 10], ['button', 30, 10], ['button', 40, 10], ['button', 50, 10], ['button', 60, 10]] }),
  panel({ type: 'ht16k33-matrix', name: 'LED matrix 8x8 with HT16K33 backpack (I2C)', pins: 'VCC GND SDA SCL', w: 34, d: 34, color: 'black', title: '', description: 'Bicolour or mono 8×8 matrix driven over I2C (0x70).', deco: [['box', 17, 19, 32, 32, 7, 0x2a2b2e]] }),
);

export const IO2 = { inputs: INPUTS, outputs: OUTPUTS, motors: MOTORS, displays: DISPLAYS };
export { switchPart, leaded, loose, lead, term, glowMat, legs, group, std, fresh };
