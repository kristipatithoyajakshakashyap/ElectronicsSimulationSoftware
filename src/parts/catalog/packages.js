// Realistic through-hole package models shared by the semiconductor and IC catalog. Dimensions follow the
// JEDEC outlines (mm). The part origin sits on the board surface; leads run down INSERT mm into the holes.
// Each package exposes pins(ids) -> pin list (x/z on the 2.54 mm grid) and model(mark, opts) -> THREE.Group.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { M } from '../../render/materials.js';
import { KM } from '../kit/kit.js';

export const P = 2.54;
export const INSERT = 2.5;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const EPOXY = std(0x1d1e20, 0.72);
const TAB = std(0xc9cdd1, 0.3, 0.95);
const NICKEL = std(0xd4d7da, 0.22, 1);
const memo = (make) => { const m = new Map(); return (key, ...a) => { if (!m.has(key)) m.set(key, make(key, ...a)); return m.get(key).clone(); }; };

/** Laser-etched marking on a flat face (plane facing +Y unless rotated by the caller). */
function marking(w, h, lines, { notch = false, dot = false, color = '#c3c6ca', sub = '#8f9398' } = {}) {
  const PX = 40;
  const tex = canvasTexture(Math.round(w * PX), Math.round(h * PX), (ctx, cw, ch) => {
    ctx.clearRect(0, 0, cw, ch);
    if (notch) { ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.arc(0, ch / 2, ch * 0.13, -Math.PI / 2, Math.PI / 2); ctx.fill(); }
    if (dot) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.arc(cw * 0.07, ch * 0.78, Math.min(cw, ch) * 0.06, 0, Math.PI * 2); ctx.fill(); }
    const rows = lines.filter(Boolean);
    const size = Math.min(ch * (rows.length > 1 ? 0.26 : 0.34), (cw * 1.55) / Math.max(5, ...rows.map((l) => l.length)));
    rows.forEach((l, i) => text(ctx, l, cw / 2, ch * (rows.length === 1 ? 0.5 : 0.36 + i * (0.6 / rows.length) * 1.2), i ? size * 0.72 : size, { color: i ? sub : color, weight: i ? 500 : 650 }));
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.75, depthWrite: false }));
}
const group = (b, name) => { const g = new THREE.Group(); g.add(b.build({ name })); return g; };

// =============================================================== DIP (0.3" and 0.6" rows)
const BODY_Y = 0.5;
/** Pin list of a DIP: pin 1 bottom-left next to the notch, numbering counter-clockwise. */
export function dipPins(names, { wide = false } = {}) {
  const n = names.length, half = n / 2, row = wide ? 7.62 : 3.81;
  return names.map((label, i) => {
    const bottom = i < half;
    const k = bottom ? i : n - 1 - i;
    const [id, txt] = Array.isArray(label) ? label : [label, label];
    return { id, label: `${i + 1}: ${txt}`, x: (k - (half - 1) / 2) * P, y: 0, z: bottom ? row : -row, kind: 'lead' };
  });
}
/** Moulded DIP body with formed leads: wide shoulder down to the seating plane, then the narrow tip. */
export const dipModel = memo((key) => {
  const [nS, wideS, ...lines] = key.split('|');
  const n = Number(nS), wide = wideS === 'W', half = n / 2;
  const row = wide ? 7.62 : 3.81, w = wide ? 13.9 : 6.35, h = 3.3, len = half * P + 0.5;
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(len, h, w, 3, 0.45), EPOXY, mat(0, BODY_Y + h / 2, 0));
  // Parting line ridge around the body (mould seam).
  b.add(new RoundedBoxGeometry(len + 0.12, 0.18, w + 0.12, 2, 0.08), EPOXY, mat(0, BODY_Y + 1.35, 0));
  for (let k = 0; k < half; k++) {
    const x = (k - (half - 1) / 2) * P;
    for (const s of [-1, 1]) {
      const z0 = s * (w / 2 - 0.05), z1 = s * row;
      b.box(1.5, 0.25, Math.abs(z1 - z0) + 0.15, NICKEL, mat(x, BODY_Y + 1.35, (z0 + z1) / 2));      // out of the body
      b.box(1.5, BODY_Y + 1.35, 0.25, NICKEL, mat(x, (BODY_Y + 1.35) / 2 + 0.0, z1));                   // shoulder
      b.box(0.46, INSERT + 0.05, 0.25, NICKEL, mat(x, -INSERT / 2, z1));                                 // tip into the hole
    }
  }
  const g = group(b, 'dip');
  const lab = marking(len - 0.7, w - 0.7, lines, { notch: true, dot: true });
  lab.rotation.x = -Math.PI / 2;
  lab.position.y = BODY_Y + h + 0.01;
  g.add(lab);
  // Pin-1 notch: a shallow half-round recess at the end of the body.
  const notch = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.35, 24, 1, false, 0, Math.PI), std(0x121314, 0.8));
  notch.rotation.y = -Math.PI / 2;
  notch.position.set(-len / 2 + 0.01, BODY_Y + h - 0.16, 0);
  g.add(notch);
  return g;
});
export const dip = (mark, n, { wide = false, maker = '' } = {}) => dipModel([n, wide ? 'W' : 'N', mark, maker].join('|'));

// =============================================================== TO-92 (flat face toward +Z)
export const to92Pins = (ids, labels = {}) => ids.map((id, i) => ({ id, label: labels[id] || id, x: (i - 1) * P, y: 0, z: 0, kind: 'lead' }));
export const to92 = memo((key) => {
  const [l1, l2 = ''] = key.split('|');
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(2.4, 2.4, 4.9, 40, 1, false, -Math.PI / 2, Math.PI).rotateY(Math.PI), EPOXY, mat(0, 6.6, 0));
  b.box(4.8, 4.9, 0.05, EPOXY, mat(0, 6.6, 0));
  for (const x of [-P, 0, P]) b.add(leadGeometry([[x * 0.5, 4.2, 0], [x * 0.5, 3.1, 0], [x, 2.0, 0], [x, -INSERT, 0]], 0.23, 0.5), NICKEL);
  const g = group(b, 'to92');
  const lab = marking(4.2, 4.0, [l1, l2]);
  lab.position.set(0, 6.6, 0.04);
  g.add(lab);
  return g;
});

// =============================================================== TO-126 / SOT-32 (plastic, hole through the body)
export const to126 = memo((key) => {
  const [l1, l2 = ''] = key.split('|');
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(7.8, 11, 2.7, 2, 0.3), EPOXY, mat(0, 9.3, 0));
  b.add(new THREE.CylinderGeometry(1.6, 1.6, 2.75, 24).rotateX(Math.PI / 2), std(0x0c0c0d, 0.9), mat(0, 11.9, 0));
  b.box(4.6, 0.35, 0.3, NICKEL, mat(0, 3.75, -1.2));
  for (const x of [-P, 0, P]) b.add(leadGeometry([[x * 0.9, 3.9, 0], [x * 0.9, 2.6, 0], [x, 1.8, 0], [x, -INSERT, 0]], 0.3, 0.5), NICKEL);
  const g = group(b, 'to126');
  const lab = marking(6.6, 4.2, [l1, l2]);
  lab.position.set(0, 7.0, 1.37);
  g.add(lab);
  return g;
});

// =============================================================== TO-220 (3-lead) and TO-220-5
export const to220 = memo((key) => {
  const [nS, l1, l2 = ''] = key.split('|');
  const n = Number(nS) || 3;
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(10.2, 9.2, 4.5, 2, 0.35), EPOXY, mat(0, 9.6, 0.6));
  b.box(10.2, 15.8, 1.3, TAB, mat(0, 13.0, -2.25));
  b.add(new THREE.CylinderGeometry(1.85, 1.85, 1.36, 28).rotateX(Math.PI / 2), std(0x111213, 0.9), mat(0, 17.9, -2.25));
  // Lead roots: 3-lead parts sit on the 2.54 grid; 5-lead parts come out at 1.7 mm and fan out to 2.54.
  const root = n === 5 ? 1.7 : P;
  for (let i = 0; i < n; i++) {
    const xr = (i - (n - 1) / 2) * root, xb = (i - (n - 1) / 2) * P;
    b.add(leadGeometry([[xr, 5.1, 0.6], [xr, 3.6, 0.6], [xb, 2.2, 0], [xb, -INSERT, 0]], n === 5 ? 0.33 : 0.42, 0.7), NICKEL);
  }
  const g = group(b, 'to220');
  const lab = marking(9, 6, [l1, l2]);
  lab.position.set(0, 9.9, 2.86);
  g.add(lab);
  return g;
});
export const inlinePins = (ids, labels = {}, pitch = P) => ids.map((id, i) => ({ id, label: labels[id] || id, x: (i - (ids.length - 1) / 2) * pitch, y: 0, z: 0, kind: 'lead' }));

// =============================================================== TO-247 / TO-3P (big power)
export const to247 = memo((key) => {
  const [l1, l2 = ''] = key.split('|');
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(15.8, 20.5, 5.0, 2, 0.4), EPOXY, mat(0, 15.2, 0.5));
  b.box(15.8, 6, 1.6, TAB, mat(0, 22.4, -2.4));
  b.add(new THREE.CylinderGeometry(1.8, 1.8, 5.1, 28).rotateX(Math.PI / 2), std(0x0c0c0d, 0.9), mat(0, 20.5, 0.5));
  for (const x of [-2 * P, 0, 2 * P]) b.add(leadGeometry([[x * 1.07, 5.0, 0.5], [x * 1.07, 3.6, 0.5], [x, 2.3, 0], [x, -INSERT, 0]], 0.55, 0.8), NICKEL);
  const g = group(b, 'to247');
  const lab = marking(13.5, 8, [l1, l2]);
  lab.position.set(0, 12.5, 3.02);
  g.add(lab);
  return g;
});
export const widePins = (ids, labels = {}) => ids.map((id, i) => ({ id, label: labels[id] || id, x: (i - 1) * 2 * P, y: 0, z: 0, kind: 'lead' }));

// =============================================================== TO-3 metal can (base + emitter pins, case = collector lug)
export const to3Pins = (labels = {}) => [
  { id: 'B', label: labels.B || 'Base', x: -2 * P, y: 0, z: -P, kind: 'lead' },
  { id: 'E', label: labels.E || 'Emitter', x: 2 * P, y: 0, z: -P, kind: 'lead' },
  { id: 'C', label: labels.C || 'Collector (case lug)', x: 7 * P, y: 0, z: 2 * P, kind: 'lead' },
];
export const to3 = memo((key) => {
  const [l1, l2 = ''] = key.split('|');
  const b = new MeshBuilder();
  const flange = new THREE.Shape();
  const hx = 19.5, hz = 13;
  flange.moveTo(-hx, 0); flange.quadraticCurveTo(-hx, hz * 0.55, 0, hz); flange.quadraticCurveTo(hx, hz * 0.55, hx, 0);
  flange.quadraticCurveTo(hx, -hz * 0.55, 0, -hz); flange.quadraticCurveTo(-hx, -hz * 0.55, -hx, 0);
  const fg = new THREE.ExtrudeGeometry(flange, { depth: 1.5, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.2, bevelSegments: 2 }).rotateX(-Math.PI / 2);
  b.add(fg, NICKEL, mat(0, 0.6, 0));
  b.add(new THREE.CylinderGeometry(10.6, 11, 6.2, 48), NICKEL, mat(0, 5.1, 0));
  b.add(new THREE.SphereGeometry(10.6, 48, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.12, 1), NICKEL, mat(0, 8.2, 0));
  for (const sx of [-1, 1]) b.add(new THREE.CylinderGeometry(2.1, 2.1, 2.3, 24), std(0x0e0f10, 0.9), mat(sx * 15.1, 1.2, 0));
  // Collector solder lug under one mounting screw, its lead running down into the board.
  b.box(4, 0.4, 7, NICKEL, mat(15.1, 2.6, P));
  b.add(leadGeometry([[15.1, 2.6, 2 * P + 0.6], [7 * P, 2.0, 2 * P], [7 * P, -INSERT, 2 * P]], 0.5, 1.2), NICKEL);
  for (const x of [-2 * P, 2 * P]) b.add(leadGeometry([[x, 0.6, -P], [x, -INSERT, -P]], 0.5, 0.4), NICKEL);
  const g = group(b, 'to3');
  const lab = marking(14, 8, [l1, l2], { color: '#2b2d30', sub: '#4a4d52' });
  lab.rotation.x = -Math.PI / 2;
  lab.position.y = 8.25 + 0.6;
  g.add(lab);
  return g;
});

// =============================================================== TO-18 / TO-39 metal cans (leads formed into a row)
export const metalCan = memo((key) => {
  const [size, l1] = key.split('|');
  const big = size === 'TO-39';
  const r = big ? 4.6 : 2.75, h = big ? 6.4 : 5.0;
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(r + 0.4, r + 0.4, 0.6, 40), NICKEL, mat(0, 3.3, 0));
  b.add(new THREE.CylinderGeometry(r, r, h, 40), NICKEL, mat(0, 3.6 + h / 2, 0));
  b.add(new THREE.CylinderGeometry(r - 0.4, r, 0.4, 40), NICKEL, mat(0, 3.6 + h + 0.2, 0));
  b.box(0.8, 0.6, 0.9, NICKEL, mat(-(r + 0.6) * 0.707, 3.3, (r + 0.6) * 0.707));   // tab next to the emitter
  const cr = big ? 2.54 : 1.27;
  [[-cr * 0.707, cr * 0.707], [-cr, 0], [0, -cr]].forEach(([x0, z0], i) => {
    const x = (i - 1) * P;
    b.add(leadGeometry([[x0, 3.1, z0], [x0, 2.4, z0], [x, 1.2, 0], [x, -INSERT, 0]], 0.22, 0.5), NICKEL);
  });
  const g = group(b, 'can');
  const lab = marking(r * 1.5, r * 0.8, [l1], { color: '#3b3d41' });
  lab.rotation.x = -Math.PI / 2;
  lab.position.y = 3.6 + h + 0.41;
  g.add(lab);
  return g;
});

// =============================================================== Multiwatt-15 (L298N, TDA7294): two staggered rows
export const multiwattPins = (names) => names.map(([id, label], i) => {
  const pin = i + 1, front = pin % 2 === 1;
  return { id, label: `${pin}: ${label}`, x: (front ? (pin - 1) / 2 : pin / 2) * P - 3.5 * P, y: 0, z: front ? 0 : -2 * P, kind: 'lead' };
});
export const multiwatt = memo((key) => {
  const [l1, l2 = ''] = key.split('|');
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(19.6, 10.4, 4.6, 2, 0.4), EPOXY, mat(0, 13.5, -P));
  b.box(19.6, 17.5, 1.6, TAB, mat(0, 17.0, -P - 3));
  for (const sx of [-1, 1]) b.add(new THREE.CylinderGeometry(1.8, 1.8, 1.7, 24).rotateX(Math.PI / 2), std(0x0c0c0d, 0.9), mat(sx * 7.2, 23.5, -P - 3));
  for (let pin = 1; pin <= 15; pin++) {
    const front = pin % 2 === 1;
    const x = (front ? (pin - 1) / 2 : pin / 2) * P - 3.5 * P;
    const xr = (pin - 8) * 1.27, z = front ? 0 : -2 * P;
    b.add(leadGeometry([[xr, 8.4, -P], [xr, 6.6, -P], [x, 4.4, z], [x, -INSERT, z]], 0.3, 0.6), NICKEL);
  }
  const g = group(b, 'multiwatt');
  const lab = marking(17, 6.5, [l1, l2]);
  lab.position.set(0, 13.8, -P + 2.32);
  g.add(lab);
  return g;
});

// =============================================================== Bridge rectifiers
/** DIP-4 (DB10x): + and − on one side, the two ~ inputs on the other. */
export const db4Pins = () => [
  { id: 'AC1', label: '~ (AC)', x: -P, y: 0, z: 3.81, kind: 'lead' }, { id: 'AC2', label: '~ (AC)', x: P, y: 0, z: 3.81, kind: 'lead' },
  { id: 'M', label: '− (DC)', x: -P, y: 0, z: -3.81, kind: 'lead' }, { id: 'PL', label: '+ (DC)', x: P, y: 0, z: -3.81, kind: 'lead' },
];
export const db4 = memo((mark) => {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(8.4, 3.2, 6.4, 2, 0.4), EPOXY, mat(0, 0.5 + 1.6, 0));
  for (const p of db4Pins()) {
    const s = Math.sign(p.z);
    b.box(1.2, 0.25, 1.4, NICKEL, mat(p.x, 1.6, s * 3.6));
    b.box(1.2, 1.6, 0.25, NICKEL, mat(p.x, 0.8, p.z));
    b.box(0.5, INSERT, 0.25, NICKEL, mat(p.x, -INSERT / 2, p.z));
  }
  const g = group(b, 'db');
  const lab = marking(7.6, 5.6, [mark, '~  ~   −  +']);
  lab.rotation.x = -Math.PI / 2; lab.position.y = 3.72;
  g.add(lab);
  return g;
});
/** Round WOG bridge (W005M–W10M): four leads on a square, + marked. */
export const roundBridgePins = () => [
  { id: 'PL', label: '+ (DC)', x: 0, y: 0, z: -P, kind: 'lead' }, { id: 'AC1', label: '~ (AC)', x: P, y: 0, z: 0, kind: 'lead' },
  { id: 'M', label: '− (DC)', x: 0, y: 0, z: P, kind: 'lead' }, { id: 'AC2', label: '~ (AC)', x: -P, y: 0, z: 0, kind: 'lead' },
];
export const roundBridge = memo((mark) => {
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(4.6, 4.6, 5.6, 40), EPOXY, mat(0, 4.0, 0));
  for (const p of roundBridgePins()) b.add(leadGeometry([[p.x * 0.8, 1.3, p.z * 0.8], [p.x, 0.4, p.z], [p.x, -INSERT, p.z]], 0.4, 0.4), NICKEL);
  const g = group(b, 'wog');
  const lab = marking(6.4, 6.4, [mark, '+']);
  lab.rotation.x = -Math.PI / 2; lab.position.y = 6.82;
  g.add(lab);
  return g;
});
/** Inline flat bridge (KBP / GBU): ~ + − ~ order varies, given by ids. */
export const flatBridge = memo((key) => {
  const [mark, big] = key.split('|');
  const L = big === '1' ? 20 : 14.5, H = big === '1' ? 17.5 : 11;
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(L, H, 3.6, 2, 0.4), EPOXY, mat(0, 3 + H / 2, 0));
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 2 * P;
    b.add(leadGeometry([[x * (big === '1' ? 1.0 : 0.75), 3.2, 0], [x * (big === '1' ? 1.0 : 0.75), 2.4, 0], [x, 1.4, 0], [x, -INSERT, 0]], 0.42, 0.5), NICKEL);
  }
  const g = group(b, 'kbp');
  const lab = marking(L - 1.5, H * 0.55, [mark, '~ + − ~']);
  lab.position.set(0, 3 + H / 2, 1.82);
  g.add(lab);
  return g;
});

// =============================================================== Crystal oscillator cans (full DIP-14 / half DIP-8 footprint)
export const oscPins = (half) => (half
  ? [{ id: 'EN', label: '1: EN / NC', x: -1.5 * P, y: 0, z: 3.81 }, { id: 'GND', label: '4: GND', x: 1.5 * P, y: 0, z: 3.81 }, { id: 'OUT', label: '5: OUT', x: 1.5 * P, y: 0, z: -3.81 }, { id: 'VCC', label: '8: VCC', x: -1.5 * P, y: 0, z: -3.81 }]
  : [{ id: 'EN', label: '1: EN / NC', x: -3 * P, y: 0, z: 3.81 }, { id: 'GND', label: '7: GND', x: 3 * P, y: 0, z: 3.81 }, { id: 'OUT', label: '8: OUT', x: 3 * P, y: 0, z: -3.81 }, { id: 'VCC', label: '14: VCC', x: -3 * P, y: 0, z: -3.81 }]
).map((p) => ({ ...p, kind: 'lead' }));
export const oscCan = memo((key) => {
  const [half, mark] = key.split('|');
  const L = half === '1' ? 13 : 20.2, W = 13;
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(L, 5.1, W, 3, 1.2), NICKEL, mat(0, 0.6 + 2.55, 0));
  b.add(new RoundedBoxGeometry(L - 0.6, 0.6, W - 0.6, 2, 0.2), std(0x1a1b1d, 0.6), mat(0, 0.45, 0));
  for (const p of oscPins(half === '1')) b.add(leadGeometry([[p.x, 0.6, p.z], [p.x, -INSERT, p.z]], 0.23, 0.3), NICKEL);
  const g = group(b, 'osc');
  const lab = marking(L - 3, W - 4, [mark, 'OSC'], { color: '#2a2c2f', sub: '#4a4d52', dot: true });
  lab.rotation.x = -Math.PI / 2; lab.position.y = 5.72;
  g.add(lab);
  return g;
});

// =============================================================== Axial glass / plastic bodies (DO-35, DO-41, DO-15, DO-201)
const AXIAL = { 'DO-35': [0.9, 1.9, true], 'DO-41': [1.3, 2.6, false], 'DO-15': [1.75, 3.6, false], 'DO-201': [2.6, 4.7, false], 'R-6': [4.5, 4.6, false] };
export const axialPins = (ids = ['A', 'K'], labels = { A: 'Anode', K: 'Cathode (band)' }, span = 4) =>
  ids.map((id, i) => ({ id, label: labels[id] || id, x: (i ? 1 : -1) * (span / 2) * P, y: 0, z: 0, kind: 'lead' }));
export const axial = memo((key) => {
  const [pkg, bodyC, bandC, bands, spanS, label] = key.split('|');
  const [r, half, glass] = AXIAL[pkg];
  const span = Number(spanS || 4) / 2 * P;
  const b = new MeshBuilder();
  const y = Math.max(2.2, r + 1.2);
  const body = glass
    ? new THREE.MeshPhysicalMaterial({ color: Number(bodyC), roughness: 0.08, transmission: 0.55, thickness: 1, transparent: true, opacity: 0.88 })
    : std(Number(bodyC), 0.45);
  b.add(new THREE.CapsuleGeometry(r, half * 2 - r, 6, 28).rotateZ(Math.PI / 2), body, mat(0, y, 0));
  if (glass) b.add(new THREE.CylinderGeometry(0.25, 0.25, half * 1.6, 8).rotateZ(Math.PI / 2), std(0x9a7b4f, 0.4, 0.7), mat(0, y, 0));
  const nb = Number(bands || 1);
  for (let i = 0; i < nb; i++) b.cylinder(r * 1.02, r * 1.02, Math.min(0.9, half * 0.32), std(Number(bandC), 0.45), mat(half * 0.62 - i * 0.95 * (nb > 1 ? 1 : 0), y, 0, 0, 0, Math.PI / 2), 28);
  const lr = Math.min(0.5, 0.25 + r * 0.12);
  for (const s of [-1, 1]) b.add(leadGeometry([[s * (half + r * 0.3), y, 0], [s * span, y, 0], [s * span, -INSERT, 0]], lr, 0.9), NICKEL);
  const g = group(b, 'axial');
  // Part number printed along the body (as on a real 1N4007), readable from above; not on glass bodies.
  if (label && !glass) {
    const lab = marking(half * 1.25, r * 1.1, [label], { color: Number(bandC) > 0x888888 ? '#c9ccd1' : '#2a2a2a' });
    lab.rotation.x = -Math.PI / 2;
    lab.position.set(-half * 0.18, y + r + 0.02, 0);
    g.add(lab);
  }
  return g;
});
export { marking, NICKEL, EPOXY, memo };
