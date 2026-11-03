// Through-hole discrete parts: capacitors, diodes, transistors, MOSFETs, regulators, RGB LED, 7-segment,
// LED bar graph, switches, crystal, thermistor and analog temperature sensors.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { M } from '../../render/materials.js';
import { KM } from '../kit/kit.js';
import { ledElement, ledBrightness, siliconDiode, VF } from '../sim-helpers.js';
import { diodeIs } from '../../circuit/mna.ts';

const INSERT = 2.5;
const P = 2.54;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** Straight leads from (x, top, z) down into the board. */
function legs(b, xs, top, z = 0, r = 0.28) {
  for (const x of xs) b.add(leadGeometry([[x, top, z], [x, -INSERT, z]], r, 0.5), M.tin);
}

/** Text on a flat face, returned as a mesh (plane facing +Z). */
function faceLabel(w, h, lines, { color = '#d9dcdf', bg = null } = {}) {
  const tex = canvasTexture(w * 100, h * 100, (ctx, cw, ch) => {
    ctx.clearRect(0, 0, cw, ch);
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, cw, ch); }
    lines.forEach((l, i) => text(ctx, l, cw / 2, ch * ((i + 1) / (lines.length + 1)), ch * (0.5 / lines.length) * (i ? 0.85 : 1), { color, weight: 600 }));
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, transparent: true }));
}

const lead = (id, label, x, z = 0) => ({ id, label, x, y: 0, z, kind: 'lead' });

// ------------------------------------------------------------ TO-92 (transistors, LM35)
function to92(label) {
  const b = new MeshBuilder();
  const body = new THREE.CylinderGeometry(2.4, 2.4, 5.2, 32, 1, false, -Math.PI / 2, Math.PI);
  b.add(body, KM.black, mat(0, 6.6, 0, 0, Math.PI, 0));
  b.box(4.8, 5.2, 0.02, KM.black, mat(0, 6.6, 0));
  for (const x of [-P, 0, P]) b.add(leadGeometry([[x * 0.5, 4.2, 0], [x * 0.5, 3.0, 0], [x, 2.0, 0], [x, -INSERT, 0]], 0.25, 0.5), M.tin);
  const g = new THREE.Group();
  g.add(b.build({ name: 'to92' }));
  const lab = faceLabel(4.4, 4.2, label, { color: '#c9ccd0' });
  lab.position.set(0, 6.6, 0.03);
  g.add(lab);
  return g;
}

// ------------------------------------------------------------ TO-220 (MOSFET, regulator)
function to220(label) {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(10, 9, 4.5, 2, 0.4), KM.black, mat(0, 9.5, 0.6));
  b.box(10, 15.5, 1.3, KM.steel, mat(0, 12.75, -2.25));
  b.add(new THREE.CylinderGeometry(1.8, 1.8, 1.4, 24).rotateX(Math.PI / 2), KM.dark, mat(0, 17.2, -2.25));
  for (const x of [-P, 0, P]) b.add(leadGeometry([[x, 5.2, 0.6], [x, 3.5, 0.6], [x, -INSERT, 0]], 0.4, 0.8), M.tin);
  const g = new THREE.Group();
  g.add(b.build({ name: 'to220' }));
  const lab = faceLabel(9, 6, label, { color: '#c9ccd0' });
  lab.position.set(0, 9.8, 2.86);
  g.add(lab);
  return g;
}

function cached(fn) { let v; return () => (v ||= fn()); }

// ------------------------------------------------------------ capacitors
/** EIA 3-digit capacitor code: 100 nF -> "104", 22 pF -> "22". */
export function capCode(nf) {
  const pf = Math.round(nf * 1000);
  if (pf < 100) return String(pf);
  const digits = String(pf);
  return digits.slice(0, 2) + (digits.length - 2);
}
// Full E12 series, 1 pF – 10 µF (the capacitance list in Properties).
const CERAMIC_NF = [-3, -2, -1, 0, 1, 2, 3].flatMap((d) => [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2].map((m) => +(m * 10 ** d).toPrecision(3))).filter((nf) => nf <= 10000);
const fmtNf = (v) => (v >= 1000 ? `${v / 1000} µF` : v < 1 ? `${Math.round(v * 1000)} pF` : `${v} nF`);
const ceramicByCode = new Map();
function ceramicModel(code) {
  if (!ceramicByCode.has(code)) ceramicByCode.set(code, ceramicGroupFor(code));
  return ceramicByCode.get(code).clone();
}
function ceramicGroupFor(code) {
  const b = new MeshBuilder();
  const blob = new THREE.SphereGeometry(2.6, 28, 18).scale(1, 1.05, 0.45);
  b.add(blob, std(0xe39a3e, 0.45), mat(0, 6.2, 0));
  b.add(leadGeometry([[-1.2, 4.2, 0], [-P, 2.8, 0], [-P, -INSERT, 0]], 0.25, 0.5), M.tin);
  b.add(leadGeometry([[1.2, 4.2, 0], [P, 2.8, 0], [P, -INSERT, 0]], 0.25, 0.5), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  const lab = faceLabel(2.6, 1.6, [code], { color: '#5a3a1a' });
  lab.position.set(0, 6.3, 1.2);
  g.add(lab);
  return g;
}
const ceramicCap = {
  type: 'cap-ceramic', name: 'Ceramic capacitor', category: 'Passives', simulated: true,
  description: 'Disc ceramic capacitor (104 = 100 nF). Blocks DC; used for decoupling and debouncing.',
  leaded: true, insertDepth: INSERT, defaults: { nf: 100 },
  pins: () => [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
  inspector: [{ key: 'nf', label: 'Capacitance', type: 'select', options: CERAMIC_NF.map((v) => ({ value: v, label: `${fmtNf(v)} (${capCode(v)})` })) }],
  summary: (p) => `${fmtNf(p.nf)} ceramic (${capCode(p.nf)})`,
  value: (p) => `${fmtNf(p.nf)} · ${capCode(p.nf)}`,
  modelProps: ['nf'],
  build(props) { return ceramicModel(capCode(props.nf)); },
};

const ECAP_UF = [0.47, 1, 2.2, 4.7, 10, 22, 33, 47, 100, 220, 330, 470, 1000, 2200, 3300, 4700];
const ECAP_V = [6.3, 10, 16, 25, 35, 50, 63];
/** Typical can size [diameter, height] mm for a value/voltage. */
function ecapSize(uf, volts) {
  const cv = uf * volts;
  if (cv <= 50) return [4, 7];
  if (cv <= 500) return [5, 11];
  if (cv <= 1600) return [6.3, 11];
  if (cv <= 5000) return [8, 12];
  if (cv <= 16000) return [10, 16];
  if (cv <= 40000) return [13, 21];
  return [16, 25];
}
const ecapByKey = new Map();
function ecapGroup(uf = 100, volts = 16) {
  const key = `${uf}|${volts}`;
  if (ecapByKey.has(key)) return ecapByKey.get(key).clone();
  const [d, h] = ecapSize(uf, volts);
  const r = d / 2;
  const b = new MeshBuilder();
  const tex = canvasTexture(512, 512, (ctx, w, hh) => {
    // Cylinder UVs: u = 0 faces the front (+z), u = 0.25 faces +x, where the negative lead is. The stripe
    // with its "−" marks sits over that lead; the value and voltage face the front.
    ctx.fillStyle = '#26324a'; ctx.fillRect(0, 0, w, hh);
    ctx.fillStyle = '#c9d2e0'; ctx.fillRect(w * 0.17, 0, w * 0.16, hh);
    for (let i = 0; i < 4; i++) text(ctx, '−', w * 0.25, hh * (0.15 + i * 0.23), hh * 0.13, { color: '#26324a', weight: 900 });
    for (const x of [w * 0.955, w * 0.955 - w]) text(ctx, `${uf}µF`, x, hh * 0.5, hh * 0.11, { color: '#eef2f8', weight: 700, rotate: -Math.PI / 2 });
    text(ctx, `${volts}V`, w * 0.06, hh * 0.5, hh * 0.1, { color: '#eef2f8', weight: 700, rotate: -Math.PI / 2 });
  });
  const can = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 40), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 }));
  can.position.y = 1.2 + h / 2;
  can.castShadow = true;
  b.cylinder(r - 0.2, r - 0.2, 0.3, KM.steel, mat(0, 1.2 + h + 0.15, 0), 40);
  if (r > 2.4) for (const ang of [Math.PI / 4, -Math.PI / 4]) b.add(new THREE.BoxGeometry(r * 1.3, 0.12, 0.35).rotateY(ang), std(0x8d949c, 0.5, 0.6), mat(0, 1.2 + h + 0.31, 0));   // pressure vent
  b.add(leadGeometry([[-1.27, 1.3, 0], [-1.27, -INSERT, 0]], 0.25), M.tin);
  b.add(leadGeometry([[1.27, 1.3, 0], [1.27, -INSERT, 0]], 0.25), M.tin);
  const g = new THREE.Group();
  g.add(b.build(), can);
  ecapByKey.set(key, g);
  return g.clone();
}
const electrolytic = {
  type: 'cap-electrolytic', name: 'Electrolytic capacitor', category: 'Passives', simulated: true,
  description: 'Polarized aluminium capacitor (100 µF 16 V). The striped side is negative.',
  leaded: true, insertDepth: INSERT, defaults: { uf: 100, volts: 16 },
  pins: () => [lead('+', 'Positive (+)', -1.27), lead('-', 'Negative (−, stripe)', 1.27)],
  inspector: [
    { key: 'uf', label: 'Capacitance', type: 'select', options: ECAP_UF.map((v) => ({ value: v, label: `${v} µF` })) },
    { key: 'volts', label: 'Voltage rating', type: 'select', options: ECAP_V.map((v) => ({ value: v, label: `${v} V` })) },
  ],
  summary: (p) => `${p.uf} µF ${p.volts ?? 16} V electrolytic`,
  value: (p) => `${p.uf} µF · ${p.volts ?? 16} V`,
  // DC: a capacitor is an open circuit; only polarity is checked.
  visual(ctx) { if (ctx.vd('-', '+') > 1) ctx.warn('rev', `${ctx.name} is connected backwards (stripe = negative). A real one could bulge or pop.`); },
  modelProps: ['uf', 'volts'],
  build(props) { return ecapGroup(props.uf, props.volts ?? 16); },
};

// ------------------------------------------------------------ diodes
function axialDiode(bodyColor, bandColor, glass = false) {
  const b = new MeshBuilder();
  const body = glass
    ? new THREE.MeshPhysicalMaterial({ color: bodyColor, roughness: 0.1, transmission: 0.5, thickness: 1, transparent: true, opacity: 0.85 })
    : std(bodyColor, 0.4);
  b.add(new THREE.CapsuleGeometry(1.35, 2.6, 6, 24).rotateZ(Math.PI / 2), body, mat(0, 2.4, 0));
  b.cylinder(1.38, 1.38, 0.9, std(bandColor, 0.4), mat(1.3, 2.4, 0, 0, 0, Math.PI / 2), 24);
  for (const s of [-1, 1]) b.add(leadGeometry([[s * 2.6, 2.4, 0], [s * 5.08, 2.4, 0], [s * 5.08, -INSERT, 0]], 0.3, 0.8), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  return g;
}
const diodeShared = cached(() => axialDiode(0x26282b, 0xc8ccd0));
const zenerShared = cached(() => axialDiode(0xe8954a, 0x26282b, true));
const diode = {
  type: 'diode-1n4007', name: 'Diode 1N4007', category: 'Semiconductors', simulated: true,
  description: 'Rectifier diode (1 A, 1000 V). Current flows from anode to the banded cathode; drops ~0.7 V.',
  leaded: true, insertDepth: INSERT, defaults: {},
  pins: () => [lead('A', 'Anode', -5.08), lead('K', 'Cathode (band)', 5.08)],
  roleLabels: { D: 'Diode' },
  sim(ctx) { ctx.add(siliconDiode(ctx.n('A'), ctx.n('K')), 'D'); },
  summary: () => '1N4007 rectifier',
  build() { return diodeShared().clone(); },
};
const zener = {
  type: 'diode-zener', name: 'Zener diode 5.1 V', category: 'Semiconductors', simulated: true,
  description: '1N4733A Zener: conducts in reverse above 5.1 V, used as a simple voltage reference/clamp.',
  leaded: true, insertDepth: INSERT, defaults: { vz: 5.1 },
  pins: () => [lead('A', 'Anode', -5.08), lead('K', 'Cathode (band)', 5.08)],
  roleLabels: { D: 'Forward', Z: 'Zener' },
  sim(ctx) {
    ctx.add(siliconDiode(ctx.n('A'), ctx.n('K')), 'D');
    // Reverse breakdown: K -> internal node through a diode, then a (Vz − 0.65) V drop to A.
    const x = ctx.internal('z');
    ctx.add({ type: 'D', a: ctx.n('K'), b: x, is: diodeIs(0.65, 0.01, 1.5), n: 1.5 }, 'Z');
    ctx.add({ type: 'V', a: x, b: ctx.n('A'), v: ctx.props.vz - 0.65, r: 1 }, 'Zv');
  },
  summary: (p) => `Zener ${p.vz} V`,
  build() { return zenerShared().clone(); },
};

// ------------------------------------------------------------ transistors
function bjt(type, name, label, pnp, description) {
  const shared = cached(() => to92([label, pnp ? 'PNP' : 'NPN']));
  return {
    type, name, category: 'Semiconductors', simulated: true, description,
    leaded: true, insertDepth: INSERT, defaults: {},
    pins: () => [lead('E', 'Emitter', -P), lead('B', 'Base', 0), lead('C', 'Collector', P)],
    roleLabels: { Q: 'Collector' },
    sim(ctx) { ctx.add({ type: 'Q', a: ctx.n('C'), b: ctx.n('B'), c: ctx.n('E'), pnp, bf: 150 }, 'Q'); },
    info: (ctx) => `Vbe ${ctx.vd('B', 'E').toFixed(2)} V · Vce ${ctx.vd('C', 'E').toFixed(2)} V`,
    summary: () => `${label} ${pnp ? 'PNP' : 'NPN'} transistor`,
    build() { return shared().clone(); },
  };
}
const npn = bjt('npn-2n2222', 'NPN transistor 2N2222', '2N2222', false, 'General-purpose NPN (600 mA). Pins left→right with the flat face toward you: E, B, C.');
const pnp = bjt('pnp-2n3906', 'PNP transistor 2N3906', '2N3906', true, 'General-purpose PNP (200 mA). Pins left→right with the flat face toward you: E, B, C.');
const bc547 = bjt('npn-bc547', 'NPN transistor BC547', 'BC547', false, 'Small-signal NPN (100 mA). Pins (flat face toward you): E, B, C.');

function mosfet(type, name, label, vth, k, description) {
  const shared = cached(() => to220([label, 'N-MOSFET']));
  return {
    type, name, category: 'Semiconductors', simulated: true, description,
    leaded: true, insertDepth: INSERT, defaults: {},
    pins: () => [lead('G', 'Gate', -P), lead('D', 'Drain (tab)', 0), lead('S', 'Source', P)],
    roleLabels: { M: 'Drain', BD: 'Body diode' },
    sim(ctx) {
      ctx.add({ type: 'M', a: ctx.n('D'), b: ctx.n('G'), c: ctx.n('S'), vth, k }, 'M');
      ctx.add(siliconDiode(ctx.n('S'), ctx.n('D')), 'BD');
      ctx.add({ type: 'R', a: ctx.n('G'), b: ctx.n('S'), r: 1e8 }, 'leak');
    },
    info: (ctx) => `Vgs ${ctx.vd('G', 'S').toFixed(2)} V · Vds ${ctx.vd('D', 'S').toFixed(2)} V`,
    summary: () => `${label} N-channel MOSFET`,
    build() { return shared().clone(); },
  };
}
const irlz44n = mosfet('mosfet-irlz44n', 'MOSFET IRLZ44N (logic level)', 'IRLZ44N', 1.6, 25, 'Logic-level N-channel MOSFET: fully on from a 5 V (or 3.3 V) pin. Pins: G, D, S.');
const irf540n = mosfet('mosfet-irf540n', 'MOSFET IRF540N', 'IRF540N', 3.5, 8, 'Standard N-channel power MOSFET (needs ~10 V gate for full on). Pins: G, D, S.');

const reg7805Shared = cached(() => to220(['L7805CV', '5V 1.5A']));
const reg7805 = {
  type: 'reg-7805', name: 'Voltage regulator 7805', category: 'Power', simulated: true,
  description: 'Linear 5 V regulator. Needs about 7 V or more on IN. Pins: IN, GND, OUT.',
  leaded: true, insertDepth: INSERT, defaults: {},
  pins: () => [lead('IN', 'Input (7–35 V)', -P), lead('GND', 'Ground (tab)', 0), lead('OUT', 'Output 5 V', P)],
  roleLabels: { OUT: 'Output', Q: 'Quiescent' },
  sim(ctx) {
    const vin = ctx.vd('IN', 'GND');
    ctx.add({ type: 'R', a: ctx.n('IN'), b: ctx.n('GND'), r: 1000 }, 'Q');
    if (vin > 1) ctx.add({ type: 'V', a: ctx.n('OUT'), b: ctx.n('GND'), v: Math.min(5, Math.max(0, vin - 2)), r: 0.1 }, 'OUT');
  },
  visual(ctx) { if (ctx.running && ctx.vd('IN', 'GND') > 1 && ctx.vd('IN', 'GND') < 6.9) ctx.warn('drop', `${ctx.name}: input is only ${ctx.vd('IN', 'GND').toFixed(1)} V, so the output drops below 5 V (needs ≥ 7 V).`); },
  summary: () => '7805 5 V regulator',
  build() { return reg7805Shared().clone(); },
};

// ------------------------------------------------------------ RGB LED (common cathode)
const RGB_X = [-3.81, -1.27, 1.27, 3.81];
function rgbBuild() {
  const b = new MeshBuilder();
  const flange = new THREE.CylinderGeometry(2.9, 2.9, 1, 40);
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: 0xf2f2f2, roughness: 0.35, transmission: 0.3, thickness: 3, emissive: 0xffffff, emissiveIntensity: 0 });
  const prof = [new THREE.Vector2(0, 0), new THREE.Vector2(2.5, 0), new THREE.Vector2(2.5, 4.6)];
  for (let i = 1; i <= 14; i++) { const a = (i / 14) * Math.PI / 2; prof.push(new THREE.Vector2(2.5 * Math.cos(a), 4.6 + 2.5 * Math.sin(a))); }
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), bodyMat);
  body.position.y = 5;
  const fl = new THREE.Mesh(flange, bodyMat);
  fl.position.y = 4.5;
  body.castShadow = true;
  const lengths = [4, 5, 4, 4];
  RGB_X.forEach((x, i) => b.add(leadGeometry([[x * 0.35, 4.2, 0], [x * 0.35, 3.0 - (i === 1 ? 0.5 : 0), 0], [x, 2.0 - lengths[i] * 0.05, 0], [x, -INSERT, 0]], 0.24, 0.5), M.tin));
  const g = new THREE.Group();
  g.add(b.build(), body, fl);
  g.userData = { bodyMat };
  return g;
}
const rgbLed = {
  type: 'led-rgb', name: 'RGB LED (common cathode)', category: 'Outputs', simulated: true,
  description: '4-leg RGB LED. Longest leg is the common cathode (GND); the others are red, green and blue anodes.',
  leaded: true, insertDepth: INSERT, defaults: {},
  pins: () => [lead('R', 'Red anode', RGB_X[0]), lead('K', 'Common cathode (−, longest)', RGB_X[1]), lead('G', 'Green anode', RGB_X[2]), lead('B', 'Blue anode', RGB_X[3])],
  roleLabels: { R: 'Red', G: 'Green', B: 'Blue' },
  sim(ctx) {
    ctx.add(ledElement(ctx.n('R'), ctx.n('K'), 'red'), 'R');
    ctx.add(ledElement(ctx.n('G'), ctx.n('K'), 'green'), 'G');
    ctx.add(ledElement(ctx.n('B'), ctx.n('K'), 'blue'), 'B');
  },
  visual(ctx, g) {
    const [r, gg, b] = ['R', 'G', 'B'].map((c) => Math.min(1, ledBrightness(Math.max(0, ctx.current(c)))));
    const m = g.userData.bodyMat;
    m.emissive.setRGB(r, gg, b);
    m.emissiveIntensity = Math.max(r, gg, b) > 0 ? 2.2 : 0;
    for (const c of ['R', 'G', 'B']) if (ctx.current(c) > 0.03) ctx.warn(`over${c}`, `${ctx.name}: the ${c} channel carries ${(ctx.current(c) * 1000).toFixed(0)} mA. Add a 220 Ω resistor on each colour.`);
  },
  reset(g) { g.userData.bodyMat.emissiveIntensity = 0; },
  summary: () => 'RGB LED, common cathode',
  build() { return rgbBuild(); },
};

// ------------------------------------------------------------ 7-segment digit (common cathode, 0.56")
const SEG_TOP = ['g', 'f', 'COM', 'a', 'b'];
const SEG_BOT = ['e', 'd', 'COM2', 'c', 'dp'];
const SEGS = {   // segment rectangles in mm on the 12.6 x 19 face (x, y from top-left, w, h)
  a: [3.4, 1.6, 6.2, 1.3], b: [9.8, 2.8, 1.3, 6.2], c: [9.3, 10.4, 1.3, 6.2], d: [2.8, 16.2, 6.2, 1.3],
  e: [2.0, 10.4, 1.3, 6.2], f: [2.5, 2.8, 1.3, 6.2], g: [3.1, 8.9, 6.2, 1.3], dp: [11.0, 16.4, 1.2, 1.2],
};
function sevenSegBuild() {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(12.6, 8, 19, 2, 0.3), std(0x1d1e20, 0.6), mat(0, 4.2, 0));
  for (const [i] of SEG_TOP.entries()) b.add(leadGeometry([[(i - 2) * P, 0.6, -3 * P + 0.5], [(i - 2) * P, -INSERT, -3 * P + 0.5]], 0.25), M.tin);
  for (const [i] of SEG_BOT.entries()) b.add(leadGeometry([[(i - 2) * P, 0.6, 3 * P - 0.5], [(i - 2) * P, -INSERT, 3 * P - 0.5]], 0.25), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  const segMats = {};
  for (const [name, [x, y, w, h]] of Object.entries(SEGS)) {
    const matl = new THREE.MeshStandardMaterial({ color: 0x3a2a2a, emissive: 0xff2a12, emissiveIntensity: 0, roughness: 0.4 });
    const geo = name === 'dp' ? new THREE.CircleGeometry(0.65, 20) : new THREE.PlaneGeometry(w, h);
    const m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), matl);
    // Slight italic skew like real displays.
    m.position.set(-6.3 + x + w / 2 - (y - 9.5) * 0.08, 8.22, -9.5 + y + h / 2);
    g.add(m);
    segMats[name] = matl;
  }
  g.userData = { segMats };
  return g;
}
const sevenSeg = {
  type: 'seven-segment', name: '7-segment display (1 digit)', category: 'Displays', simulated: true,
  description: '0.56" common-cathode digit. Each segment a–g and dp is an LED; COM goes to GND. Straddle the center channel.',
  leaded: true, insertDepth: INSERT, defaults: { color: 'red' },
  pins: () => [
    ...SEG_TOP.map((id, i) => lead(id, id.startsWith('COM') ? 'Common cathode' : `Segment ${id}`, (i - 2) * P, -3 * P)),
    ...SEG_BOT.map((id, i) => lead(id, id.startsWith('COM') ? 'Common cathode' : id === 'dp' ? 'Decimal point' : `Segment ${id}`, (i - 2) * P, 3 * P)),
  ],
  groups: () => [['COM', 'COM2']],
  sim(ctx) { for (const s of Object.keys(SEGS)) ctx.add(ledElement(ctx.n(s), ctx.n('COM'), 'red'), s); },
  visual(ctx, g) { for (const s of Object.keys(SEGS)) g.userData.segMats[s].emissiveIntensity = 3.2 * ledBrightness(Math.max(0, ctx.current(s))); },
  reset(g) { for (const m of Object.values(g.userData.segMats)) m.emissiveIntensity = 0; },
  summary: () => '7-segment, common cathode',
  build() { return sevenSegBuild(); },
};

// ------------------------------------------------------------ 10-segment LED bar graph
function barBuild() {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(25.4, 8, 10.1, 2, 0.3), std(0x1d1e20, 0.6), mat(0, 4.2, 0));
  for (let i = 0; i < 10; i++) for (const z of [-3.81, 3.81]) b.add(leadGeometry([[(i - 4.5) * P, 0.6, z], [(i - 4.5) * P, -INSERT, z]], 0.24), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  const mats = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.MeshStandardMaterial({ color: 0x2a3a2a, emissive: 0x3dff5a, emissiveIntensity: 0, roughness: 0.4 });
    const seg = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 5.2).rotateX(-Math.PI / 2), m);
    seg.position.set((i - 4.5) * P, 8.22, 0);
    g.add(seg);
    mats.push(m);
  }
  g.userData = { mats };
  return g;
}
const barGraph = {
  type: 'led-bargraph', name: 'LED bar graph (10)', category: 'Outputs', simulated: true,
  description: '10 separate green LEDs in one package. Anodes on the near row, cathodes on the far row. Straddle the channel.',
  leaded: true, insertDepth: INSERT, defaults: {},
  pins: () => [
    ...Array.from({ length: 10 }, (_, i) => lead(`A${i + 1}`, `Anode ${i + 1}`, (i - 4.5) * P, 3.81)),
    ...Array.from({ length: 10 }, (_, i) => lead(`K${i + 1}`, `Cathode ${i + 1}`, (i - 4.5) * P, -3.81)),
  ],
  sim(ctx) { for (let i = 1; i <= 10; i++) ctx.add(ledElement(ctx.n(`A${i}`), ctx.n(`K${i}`), 'green'), `L${i}`); },
  visual(ctx, g) { g.userData.mats.forEach((m, i) => { m.emissiveIntensity = 3.2 * ledBrightness(Math.max(0, ctx.current(`L${i + 1}`))); }); },
  reset(g) { for (const m of g.userData.mats) m.emissiveIntensity = 0; },
  summary: () => '10-segment bar graph',
  build() { return barBuild(); },
};

// ------------------------------------------------------------ switches
function slideBuild() {
  const b = new MeshBuilder();
  b.box(8.6, 3.6, 3.8, KM.steel, mat(0, 2.3, 0));
  b.box(8.4, 0.6, 3.6, KM.black, mat(0, 0.6, 0));
  for (const x of [-P, 0, P]) b.add(leadGeometry([[x, 0.6, 0], [x, -INSERT, 0]], 0.3), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  const knob = new THREE.Mesh(new RoundedBoxGeometry(2, 3, 1.8, 2, 0.3), KM.black);
  knob.position.set(-1.3, 5.5, 0);
  g.add(knob);
  g.userData = { knob };
  return g;
}
const slideSwitch = {
  type: 'switch-slide', name: 'Slide switch (SPDT)', category: 'Inputs', simulated: true,
  description: 'Single-pole double-throw slide switch. The middle pin connects to the left or right pin.',
  leaded: true, insertDepth: INSERT, defaults: { on: 0 }, interact: 'toggle', toggleProp: 'on',
  pins: () => [lead('A', 'Left', -P), lead('C', 'Common (middle)', 0), lead('B', 'Right', P)],
  inspector: [{ key: 'on', label: 'Position', type: 'select', options: [{ value: 0, label: 'Left (C–A)' }, { value: 1, label: 'Right (C–B)' }] }],
  sim(ctx) {
    ctx.add({ type: 'R', a: ctx.n('C'), b: ctx.n('A'), r: ctx.props.on ? 1e9 : 0.05 }, 'SA');
    ctx.add({ type: 'R', a: ctx.n('C'), b: ctx.n('B'), r: ctx.props.on ? 0.05 : 1e9 }, 'SB');
  },
  info: (ctx) => (ctx.props.on ? 'Common connected to right pin' : 'Common connected to left pin'),
  summary: (p) => (p.on ? 'Slide switch → right' : 'Slide switch → left'),
  build(props) { const g = slideBuild(); this.update(g, props); return g; },
  update(g, props) { g.userData.knob.position.x = props.on ? 1.3 : -1.3; },
};

function tiltBuild() {
  const b = new MeshBuilder();
  b.cylinder(2.8, 2.8, 11.5, KM.steel, mat(0, 1.0 + 5.75, 0), 32);
  b.cylinder(2.9, 2.9, 0.6, KM.black, mat(0, 1.0, 0), 32);
  for (const x of [-P, P]) b.add(leadGeometry([[x * 0.5, 1, 0], [x, 0.2, 0], [x, -INSERT, 0]], 0.25, 0.4), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  return g;
}
const tiltSwitch = {
  type: 'switch-tilt', name: 'Tilt switch (SW-520D)', category: 'Sensors', simulated: true,
  description: 'Ball tilt switch: closed when upright, open when tilted. Click it while running to tilt it.',
  leaded: true, insertDepth: INSERT, defaults: { tilted: 0 }, interact: 'toggle', toggleProp: 'tilted',
  pins: () => [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
  inspector: [{ key: 'tilted', label: 'Orientation', type: 'select', options: [{ value: 0, label: 'Upright (closed)' }, { value: 1, label: 'Tilted (open)' }] }],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.props.tilted ? 1e9 : 0.5 }, 'SW'); },
  summary: (p) => (p.tilted ? 'Tilted (open)' : 'Upright (closed)'),
  build(props) { const g = new THREE.Group(); const inner = tiltBuild(); g.add(inner); g.userData = { inner }; this.update(g, props); return g; },
  update(g, props) { g.userData.inner.rotation.z = props.tilted ? 0.5 : 0; },
};

function reedBuild() {
  const b = new MeshBuilder();
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xe8f4ff, roughness: 0.05, transmission: 0.9, thickness: 0.8, transparent: true, opacity: 0.55 });
  b.add(new THREE.CapsuleGeometry(1.1, 10, 6, 20).rotateZ(Math.PI / 2), glass, mat(0, 2.4, 0));
  b.box(5.6, 0.25, 0.6, KM.gold, mat(-2.2, 2.4, 0)); b.box(5.6, 0.25, 0.6, KM.gold, mat(2.2, 2.45, 0));
  for (const s of [-1, 1]) b.add(leadGeometry([[s * 6.2, 2.4, 0], [s * 7.62, 2.4, 0], [s * 7.62, -INSERT, 0]], 0.25, 0.6), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  return g;
}
const reedSwitch = {
  type: 'switch-reed', name: 'Reed switch', category: 'Sensors', simulated: true,
  description: 'Glass reed switch: closes when a magnet is near. Toggle "Magnet near" (or click it while running).',
  leaded: true, insertDepth: INSERT, defaults: { magnet: 0 }, interact: 'toggle', toggleProp: 'magnet',
  pins: () => [lead('1', 'Lead 1', -7.62), lead('2', 'Lead 2', 7.62)],
  inspector: [{ key: 'magnet', label: 'Magnet', type: 'select', options: [{ value: 0, label: 'Far (open)' }, { value: 1, label: 'Near (closed)' }] }],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.props.magnet ? 0.2 : 1e9 }, 'SW'); },
  summary: (p) => (p.magnet ? 'Magnet near (closed)' : 'No magnet (open)'),
  build() { return reedBuild(); },
};

// ------------------------------------------------------------ crystal, thermistor
const crystalShared = cached(() => {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(11, 4.6, 3.6, 4, 1.7), KM.steel, mat(0, 3.3, 0));
  for (const x of [-P, P]) b.add(leadGeometry([[x, 1.0, 0], [x, -INSERT, 0]], 0.22), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  const lab = faceLabel(9, 3, ['16.000'], { color: '#6d7278' });
  lab.position.set(0, 3.3, 1.82);
  g.add(lab);
  return g;
});
const crystal = {
  type: 'crystal-16mhz', name: 'Crystal 16 MHz', category: 'Passives', simulated: false,
  description: 'HC-49 quartz crystal (16 MHz) for building a bare ATmega circuit. Shown in 3D; not part of the DC simulation.',
  leaded: true, insertDepth: INSERT, defaults: {},
  pins: () => [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
  summary: () => '16 MHz crystal',
  build() { return crystalShared().clone(); },
};

const ntcShared = cached(() => {
  const b = new MeshBuilder();
  b.add(new THREE.SphereGeometry(1.6, 24, 16).scale(1, 1.2, 0.8), std(0x2b2d31, 0.35), mat(0, 7, 0));
  for (const s of [-1, 1]) b.add(leadGeometry([[s * 0.6, 6, 0], [s * 0.6, 4, 0], [s * P, 2.5, 0], [s * P, -INSERT, 0]], 0.2, 0.4), std(0xc9a55c, 0.3, 0.9));
  const g = new THREE.Group();
  g.add(b.build());
  return g;
});
const ntcOhms = (c, r25 = 10000, beta = 3950) => r25 * Math.exp(beta * (1 / (c + 273.15) - 1 / 298.15));
const thermistor = {
  type: 'thermistor-ntc', name: 'Thermistor NTC 10k', category: 'Sensors', simulated: true,
  description: '10 kΩ NTC thermistor (β 3950): resistance falls as temperature rises. Use it in a divider with a 10 kΩ resistor.',
  leaded: true, insertDepth: INSERT, defaults: { celsius: 25 },
  pins: () => [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
  inspector: [{ key: 'celsius', label: 'Temperature (°C)', type: 'range', min: -20, max: 100, step: 1 }],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ntcOhms(ctx.props.celsius) }, 'R'); },
  info: (ctx) => `${ctx.props.celsius} °C → ${(ntcOhms(ctx.props.celsius) / 1000).toFixed(2)} kΩ`,
  summary: (p) => `NTC at ${p.celsius} °C`,
  build() { return ntcShared().clone(); },
};

// ------------------------------------------------------------ LM35 / TMP36 analog temperature sensors
function tempSensor(type, name, label, offset, description) {
  const shared = cached(() => to92([label, 'TEMP']));
  return {
    type, name, category: 'Sensors', simulated: true, description,
    leaded: true, insertDepth: INSERT, defaults: { celsius: 25 },
    pins: () => [lead('VS', '+Vs', -P), lead('OUT', 'Vout', 0), lead('GND', 'GND', P)],
    inspector: [{ key: 'celsius', label: 'Temperature (°C)', type: 'range', min: -10, max: 110, step: 0.5 }],
    roleLabels: { OUT: 'Output', Q: 'Supply' },
    sim(ctx) {
      ctx.add({ type: 'R', a: ctx.n('VS'), b: ctx.n('GND'), r: 80000 }, 'Q');
      if (ctx.powered('VS', 'GND', 3.0)) ctx.add({ type: 'V', a: ctx.n('OUT'), b: ctx.n('GND'), v: Math.max(0, offset + ctx.props.celsius * 0.01), r: 100 }, 'OUT');
    },
    info: (ctx) => `${ctx.props.celsius} °C → ${(offset + ctx.props.celsius * 0.01).toFixed(3)} V`,
    summary: (p) => `${label} at ${p.celsius} °C`,
    build() { return shared().clone(); },
  };
}
const lm35 = tempSensor('lm35', 'Temperature sensor LM35', 'LM35DZ', 0, 'Analog temperature sensor: 10 mV per °C (0 V at 0 °C). Flat face toward you: +Vs, Vout, GND.');
const tmp36 = tempSensor('tmp36', 'Temperature sensor TMP36', 'TMP36', 0.5, 'Analog temperature sensor: 0.5 V + 10 mV per °C. Flat face toward you: +Vs, Vout, GND.');

export const DISCRETE = [ceramicCap, electrolytic, crystal, diode, zener, npn, bc547, pnp, irlz44n, irf540n, reg7805, rgbLed, sevenSeg, barGraph, slideSwitch, tiltSwitch, reedSwitch, thermistor, lm35, tmp36];
export { VF, to92, to220, faceLabel, axialDiode, legs, lead, cached };
