// Power: 4×AA holder, 18650 cell, MB102 breadboard power supply, LM2596 buck converter, DC barrel jack (9 V adapter).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { KM, setStatusLed } from '../kit/kit.js';
import { moduleDef, pads, type Header } from './module.ts';
import type { PartDef, Pin } from '../../types.ts';

const P = 2.54;
const std = (color: number, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const term = (id: string, label: string, x: number, y: number, z: number, net?: string): Pin => ({ id, label, x, y, z, kind: 'terminal', net });

function cellTexture(color: string, label: string) {
  return canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(0, h * 0.15, w, h * 0.1);
    text(ctx, label, w / 2, h * 0.55, h * 0.22, { color: '#ffffff', weight: 800 });
  });
}

// ------------------------------------------------------------ AA battery pack: 1–8 cells in series
// Pick the voltage you need in Properties; the holder shows that many cells (1.5 V alkaline or 1.2 V NiMH each).
type Chem = 'alkaline' | 'nimh';
type Props = Record<string, any>;
const AA: Record<Chem, { v: number; color: string; label: string; r: number }> = { alkaline: { v: 1.5, color: '#2f8f5a', label: '1.5V  AA', r: 0.15 }, nimh: { v: 1.2, color: '#2f6fd6', label: '1.2V  NiMH', r: 0.04 } };
const chemOf = (p: Props): Chem => (p.chem === 'nimh' ? 'nimh' : 'alkaline');
const cellsFor = (p: Props) => Math.max(1, Math.min(8, Math.round(Number(p.cells) || 4)));
const packVolts = (p: Props) => +(cellsFor(p) * AA[chemOf(p)].v).toFixed(2);
const aaMats: Partial<Record<Chem, THREE.Material>> = {};
function aaBuild(cells: number, chem: Chem) {
  const c = AA[chem] || AA.alkaline;
  aaMats[chem] ||= new THREE.MeshStandardMaterial({ map: cellTexture(c.color, c.label), roughness: 0.4 });
  const rows = cells > 4 ? 2 : 1, perRow = Math.ceil(cells / rows);
  const W = perRow * 15 + 2.5, D = rows * 57.6;
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(W, 15.5, D, 2, 1.2), std(0x1d1e20, 0.6), mat(0, 7.75, 0));
  const g = new THREE.Group();
  for (let i = 0; i < cells; i++) {
    const row = Math.floor(i / perRow), col = i % perRow;
    const x = -W / 2 + 8.75 + col * 15, z = rows === 1 ? 0 : (row ? 28.8 : -28.8);
    const cell = new THREE.Mesh(new THREE.CylinderGeometry(7.1, 7.1, 49, 32).rotateX(Math.PI / 2), aaMats[chem]);
    cell.position.set(x, 12, z);
    cell.rotation.z = i % 2 ? Math.PI : 0;
    cell.castShadow = true;
    g.add(cell);
    b.cylinder(2.4, 2.4, 1.2, KM.steel, mat(x, 12, z + (i % 2 ? -1 : 1) * 25.1, Math.PI / 2, 0, 0), 20);
  }
  // Red (+) and black (−) posts at the back-left corner, like the leads of a real holder.
  const px = -W / 2 + 4.5, pz = -D / 2 + 3.8;
  b.cylinder(1.6, 1.6, 4, std(0xd42a2a, 0.4), mat(px, 17.5, pz), 16);
  b.cylinder(1.6, 1.6, 4, KM.black, mat(px + 6, 17.5, pz), 16);
  g.add(b.build());
  return g;
}
// Terminals sit at a fixed spot (pins cannot move with the cell count): the posts of a 4-cell pack, which the
// larger and smaller packs keep at the same place relative to the part origin.
const aaPack = {
  type: 'battery-4aa', name: 'AA battery pack (1.5–12 V)', category: 'Power', simulated: true,
  aliases: ['4xAA', '4×AA', '2xAA', '6xAA', '8xAA', 'AA battery holder', 'battery pack', 'aa cells', '6V battery', '9V AA', '12V AA'],
  description: 'AA cells in series. Choose the voltage you need in Properties and the holder fills with that many cells (1.5 V each, or 1.2 V rechargeable NiMH). Red post is +, black is −.',
  leaded: false, groundPin: '-', defaults: { cells: 4, chem: 'alkaline', volts: 6 },
  modelProps: ['cells', 'chem'],
  inspector: [
    { key: 'cells', label: 'Voltage needed', type: 'select', options: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: `${+(n * 1.5).toFixed(1)} V — ${n} × AA` })) },
    { key: 'chem', label: 'Cell type', type: 'select', options: [{ value: 'alkaline', label: 'Alkaline (1.5 V each)' }, { value: 'nimh', label: 'Rechargeable NiMH (1.2 V each)' }] },
  ],
  pins: () => [term('+', 'Positive (+)', -27, 19.5, -25, 'PWR+'), term('-', 'Negative (−)', -21, 19.5, -25, 'BAT−')],
  sim(ctx) { if (ctx.running) ctx.add({ type: 'V', a: ctx.n('+'), b: ctx.n('-'), v: packVolts(ctx.props), r: cellsFor(ctx.props) * AA[chemOf(ctx.props)].r }, 'BAT'); },
  info: (ctx) => `${packVolts(ctx.props)} V pack (${cellsFor(ctx.props)} × AA)`,
  summary: (p) => `${cellsFor(p)}×AA, ${packVolts(p)} V`,
  value: (p) => `${packVolts(p)} V (${cellsFor(p)} × AA${p.chem === 'nimh' ? ' NiMH' : ''})`,
  specs: (p) => ({ Voltage: `${packVolts(p)} V (${cellsFor(p)} × ${AA[chemOf(p)].v} V)`, Capacity: p.chem === 'nimh' ? '≈ 2000–2500 mAh' : '≈ 2000–2800 mAh', Leads: 'Red +, black −' }),
  build(props: Props = {}) {
    const n = cellsFor(props), chem = chemOf(props);
    const g = aaBuild(n, chem);
    // Keep the posts where the pins are: shift the holder so its post corner lands at (-27, -25).
    const W = Math.ceil(n / (n > 4 ? 2 : 1)) * 15 + 2.5, D = (n > 4 ? 2 : 1) * 57.6;
    const wrap = new THREE.Group();
    g.position.set(-27 - (-W / 2 + 4.5), 0, -25 - (-D / 2 + 3.8));
    wrap.add(g);
    return wrap;
  },
} satisfies PartDef;

// ------------------------------------------------------------ 18650 Li-ion cell in holder
function cellBuild() {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(77, 10, 21, 2, 1), std(0x1d1e20, 0.6), mat(0, 5, 0));
  b.box(2, 18, 21, std(0x1d1e20, 0.6), mat(-37.5, 9, 0));
  b.box(2, 18, 21, std(0x1d1e20, 0.6), mat(37.5, 9, 0));
  b.cylinder(1.6, 1.6, 4, std(0xd42a2a, 0.4), mat(-33, 20, 7), 16);
  b.cylinder(1.6, 1.6, 4, KM.black, mat(-33, 20, -7), 16);
  const g = new THREE.Group();
  g.add(b.build());
  const cell = new THREE.Mesh(new THREE.CylinderGeometry(9.25, 9.25, 65, 40).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ map: cellTexture('#2f6fd6', '18650  3.7V'), roughness: 0.35 }));
  cell.position.set(0, 13, 0);
  cell.castShadow = true;
  g.add(cell);
  return g;
}
let cellShared;
const li18650 = {
  type: 'battery-18650', name: '18650 Li-ion cell (3.7 V)', category: 'Power', simulated: true,
  description: 'Rechargeable lithium-ion cell in a holder: 3.7 V nominal (4.2 V full). Powers ESP32/3.3 V projects through a regulator.',
  leaded: false, groundPin: '-', defaults: { volts: 3.7 },
  pins: () => [term('+', 'Positive (+3.7 V)', -33, 22, 7, '+3V7'), term('-', 'Negative (−)', -33, 22, -7, 'BAT−')],
  inspector: [{ key: 'volts', label: 'Charge', type: 'select', options: [{ value: 4.2, label: 'Full (4.2 V)' }, { value: 3.7, label: 'Nominal (3.7 V)' }, { value: 3.3, label: 'Low (3.3 V)' }] }],
  sim(ctx) { if (ctx.running) ctx.add({ type: 'V', a: ctx.n('+'), b: ctx.n('-'), v: ctx.props.volts, r: 0.08 }, 'BAT'); },
  summary: (p) => `18650 at ${p.volts} V`,
  build() { cellShared ||= cellBuild(); return cellShared.clone(); },
} satisfies PartDef;

// ------------------------------------------------------------ MB102 breadboard power supply
// Its four legs drop straight into the breadboard's power rails at one end of the board.
const D = 53, OY = D / 2;
const mbTop: Header = { kind: 'lead', bx: 30, by: OY + 9 * P, dir: 'y', pins: [['TP', 'Top + rail', 'PWR+'], ['TN', 'Top − rail (GND)', 'GND']] };
const mbBot: Header = { kind: 'lead', bx: 30, by: OY - 8 * P, dir: 'y', pins: [['BN', 'Bottom − rail (GND)', 'GND'], ['BP', 'Bottom + rail', 'PWR+']] };
// 2 × 3 output header between the jack and the USB socket (both rows carry the same three outputs).
const mbOut1: Header = { kind: 'terminal', bx: 9.5, by: 27.4, dir: 'y', pins: [['O33', '3.3 V output', ''], ['O5', '5 V output', ''], ['OG', 'GND', 'GND']] };
const mbOut2: Header = { kind: 'terminal', bx: 12.04, by: 27.4, dir: 'y', pins: [['O33B', '3.3 V output', ''], ['O5B', '5 V output', ''], ['OGB', 'GND', 'GND']] };
const VOLTS = [{ value: 5, label: '5 V' }, { value: 3.3, label: '3.3 V' }, { value: 0, label: 'Off' }];
const mbSupply = ({ type, name, mark, color, aliases, description }: { type: string; name: string; mark: string; color: string; aliases: string[]; description: string }) => moduleDef({
  type, name, category: 'Power', aliases, description,
  spec: {
    w: 35, d: D, color, lift: 2.5, headers: [mbTop, mbBot, mbOut1, mbOut2],
    draw(Pt) {
      pads(Pt, mbTop); pads(Pt, mbBot);
      Pt.text('3V3', 14.6, 27.4, 0.75, { align: 'left' }); Pt.text('5V', 14.6, 24.86, 0.75, { align: 'left' }); Pt.text('GND', 14.6, 22.32, 0.75, { align: 'left' });
      Pt.text(mark, 17, 30, 1.6); Pt.text('5V  OFF  3.3V', 22, 44, 0.9); Pt.text('5V  OFF  3.3V', 22, 9.5, 0.9);
      Pt.text('+', 33.5, mbTop.by, 1.3); Pt.text('−', 33.5, mbTop.by - P, 1.3); Pt.text('−', 33.5, mbBot.by, 1.3); Pt.text('+', 33.5, mbBot.by - P, 1.3);
    },
  },
  groups: [['TN', 'BN', 'OG', 'OGB'], ['O33', 'O33B'], ['O5', 'O5B']],
  defaults: { on: 1, top: 5, bottom: 5 },
  interact: 'toggle', toggleProp: 'on',
  inspector: [
    { key: 'on', label: 'Power switch', type: 'select', options: [{ value: 1, label: 'On' }, { value: 0, label: 'Off' }] },
    { key: 'top', label: 'Top rail', type: 'select', options: VOLTS },
    { key: 'bottom', label: 'Bottom rail', type: 'select', options: VOLTS },
  ],
  build(k) {
    k.header(2, mbTop.bx, mbTop.by, { dir: 'y', pins: 'down' });
    k.header(2, mbBot.bx, mbBot.by, { dir: 'y', pins: 'down' });
    // DC barrel jack (5.5 × 2.1 mm): black body with the round plug opening on the board edge.
    k.box(14.2, 10.9, 8.9, KM.dark, 5, 16, { round: 0.7 });
    k.geo(new THREE.CylinderGeometry(3.3, 3.3, 0.8, 32).rotateZ(Math.PI / 2), KM.black, -2.25, 16, k.T + 5.6);
    k.geo(new THREE.CylinderGeometry(1.0, 1.0, 1.0, 16).rotateZ(Math.PI / 2), KM.steel, -2.2, 16, k.T + 5.6);
    k.feature('jack', 'DC jack (6.5–12 V)', 5, 16, 11, 'Barrel jack for a 6.5–12 V adapter.');
    // USB-A socket: steel shell with the opening and the plastic tongue inside.
    k.box(14, 7, 13, KM.steel, 6, 36, { round: 0.6 });
    k.box(0.4, 5.6, 11.6, KM.black, -1.1, 36, { y0: k.T + 0.7 });
    k.box(0.6, 1.8, 9.4, std(0xf2f0e8, 0.5), -1.0, 36, { y0: k.T + 3.2 });
    k.feature('usb', 'USB-A input (5 V)', 6, 36, 7.5, 'Power from a USB charger or computer.');
    // Self-locking power switch: white square body, black round button.
    k.box(7, 6.5, 7, std(0xf2f0e8, 0.5), 16, 26, { round: 0.4 });
    k.feature('button', 'Power switch', 16, 26, 10, 'Push-on / push-off switch for both outputs.');
    // AMS1117 regulators in SOT-223: black body, wide copper tab on one side, three legs on the other.
    for (const [by, v] of [[18, '5.0'], [34, '3.3']] as [number, string][]) {
      k.box(6.5, 1.6, 3.5, KM.chip, 22, by, { round: 0.15 });
      k.box(3.0, 0.25, 1.8, KM.gold, 22, by + 2.6, { y0: k.T });
      for (const dx of [-2.3, 0, 2.3]) k.box(0.7, 0.25, 1.6, KM.gold, 22 + dx, by - 2.5, { y0: k.T });
      k.decal(6, 3, (ctx: CanvasRenderingContext2D, w: number, h: number) => { ctx.fillStyle = '#c9ced6'; ctx.font = `700 ${h * 0.34}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText('AMS1117', w / 2, h * 0.45); ctx.fillText(v, w / 2, h * 0.85); }, 22, by, k.T + 1.62, { key: `ams1117-${v}` });
      k.feature('chip', `${v === '5.0' ? '5 V' : '3.3 V'} regulator (AMS1117)`, 22, by, 1.8, `Linear regulator making the ${v === '5.0' ? '5' : '3.3'} V output.`);
    }
    k.ecap(13, 6, { r: 2.5, h: 5, label: ['100', '16V'] });
    // Extra outputs: 2 × 3 male header (3.3 V, 5 V, GND) for jumper wires.
    k.header(3, mbOut1.bx, mbOut1.by, { dir: 'y', pins: 'up' });
    k.header(3, mbOut2.bx, mbOut2.by, { dir: 'y', pins: 'up' });
    k.feature('header', 'Output pins 3.3 V / 5 V / GND', 10.8, 24.9, 9, 'Male pins with the supply voltages for jumper wires.');
    for (const [x, y, kind] of [[26, 14, 'C'], [26, 38, 'C'], [29, 22, 'R'], [29, 30, 'R'], [12, 44, 'C'], [12, 12, 'D']]) k.smd(kind, x, y, 1);
    k.header(3, 19.5, 44, { pins: 'up', height: 6 });
    k.header(3, 19.5, 9.5, { pins: 'up', height: 6 });
    k.statusLed('PWR', 0x3dff6a, 28, 26);
    return (g) => {
      const mk = () => { const c = new THREE.Mesh(new RoundedBoxGeometry(5.1, 6, 2.6, 2, 0.4), std(0xf2c230, 0.5)); g.add(c); return c; };
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 2, 20), KM.black);
      g.add(btn);
      btn.position.set(16 - 17.5, 2.5 + 1.6 + 7.5, -(26 - OY));
      g.userData.mb = { top: mk(), bottom: mk(), btn };
    };
  },
  update(g, props) {
    const mb = g.userData.mb;
    if (!mb) return;
    const place = (cap: THREE.Object3D, volts: number, by: number) => {
      cap.visible = volts !== 0;
      const bx = volts === 5 ? 19.5 + P / 2 : 19.5 + 1.5 * P;
      cap.position.set(bx - 17.5, 2.5 + 1.6 + 2.5 + 3, -(by - OY));
    };
    place(mb.top, props.top, 44);
    place(mb.bottom, props.bottom, 9.5);
    mb.btn.position.y = 2.5 + 1.6 + 7.5 - (props.on ? 0.6 : 0);
  },
  groundPin: 'TN',
  sim(ctx) {
    if (!ctx.running || !ctx.props.on) return;
    if (ctx.props.top) ctx.add({ type: 'V', a: ctx.n('TP'), b: ctx.n('TN'), v: ctx.props.top, r: 0.1 }, 'top');
    if (ctx.props.bottom) ctx.add({ type: 'V', a: ctx.n('BP'), b: ctx.n('BN'), v: ctx.props.bottom, r: 0.1 }, 'bottom');
    ctx.add({ type: 'V', a: ctx.n('O5'), b: ctx.n('OG'), v: 5, r: 0.1 }, 'out5');
    ctx.add({ type: 'V', a: ctx.n('O33'), b: ctx.n('OG'), v: 3.3, r: 0.1 }, 'out33');
  },
  visual(ctx, g) { setStatusLed(g, 'PWR', ctx.running && ctx.props.on ? 1 : 0); },
  reset(g) { setStatusLed(g, 'PWR', 0); },
  summary: (p) => `${mark}: top ${p.top || 'off'} V, bottom ${p.bottom || 'off'} V`,
});
const mb102 = mbSupply({
  type: 'mb102-power', name: 'Breadboard power supply MB102', mark: 'MB102', color: '#3c4f9c', aliases: ['MB-102', 'YwRobot 545043', 'HW-131', 'breadboard power supply module', '3.3V/5V', '3.3V 5V', 'power module'],
  description: 'Plugs into the power rails at one end of a full or half breadboard. Each side gives 5 V or 3.3 V from a 6.5–12 V adapter or USB. Click its switch while running.',
});

// ------------------------------------------------------------ LM2596 buck converter
const buck = moduleDef({
  type: 'lm2596-buck', name: 'Buck converter LM2596', category: 'Power',
  description: 'Step-down DC-DC converter (up to 3 A). Turn the trimpot (Output voltage) to set OUT from 1.25 V up to IN − 1.5 V.',
  spec: {
    w: 43, d: 21, color: '#3f78c8',
    headers: [
      { kind: 'terminal', bx: 2.5, by: 18.5, dir: 'x', pins: [['IN+', 'IN+']] }, { kind: 'terminal', bx: 2.5, by: 2.5, dir: 'x', pins: [['IN-', 'IN− (GND)']] },
      { kind: 'terminal', bx: 40.5, by: 18.5, dir: 'x', pins: [['OUT+', 'OUT+']] }, { kind: 'terminal', bx: 40.5, by: 2.5, dir: 'x', pins: [['OUT-', 'OUT− (GND)']] },
    ],
    draw(Pt) { Pt.text('IN+', 6, 18.5, 1); Pt.text('IN−', 6, 2.5, 1); Pt.text('OUT+', 36.5, 18.5, 1); Pt.text('OUT−', 36.5, 2.5, 1); },
  },
  groups: [['IN-', 'OUT-']],
  defaults: { vout: 5 },
  inspector: [{ key: 'vout', label: 'Output voltage (trimpot)', type: 'range', min: 1.25, max: 24, step: 0.05 }],
  build(k) {
    for (const [bx, by] of [[2.5, 18.5], [2.5, 2.5], [40.5, 18.5], [40.5, 2.5]]) k.header(1, bx, by, { pins: 'up' });
    k.box(12, 7, 12, KM.dark, 15, 10.5, { round: 2 });
    k.geo(new THREE.TorusGeometry(4, 1.6, 10, 24).rotateX(Math.PI / 2), std(0xc98a5a, 0.4, 0.6), 15, 10.5, k.T + 7.2);
    k.ecap(28, 15.5, { r: 4, h: 9, label: ['220', '35V'], smd: false });
    k.ecap(8, 15.5, { r: 4, h: 9, label: ['220', '35V'], smd: false });
    k.box(10, 4.5, 9, KM.chip, 28, 6, {});
    k.box(9.5, 10, 4.8, std(0x2f6fd6, 0.45), 36, 10.5, { round: 0.4 });
    k.cyl(1.4, 1, std(0xd9b45a, 0.3, 0.8), 36, 13.5, { y0: k.T + 10 });
  },
  sim(ctx) {
    const vin = ctx.vd('IN+', 'IN-');
    if (vin < 3) return;
    ctx.add({ type: 'R', a: ctx.n('IN+'), b: ctx.n('IN-'), r: 2000 }, 'supply');
    ctx.add({ type: 'V', a: ctx.n('OUT+'), b: ctx.n('OUT-'), v: Math.min(ctx.props.vout, vin - 1.5), r: 0.05 }, 'OUT');
  },
  info: (ctx) => `Set to ${ctx.props.vout.toFixed(2)} V`,
  summary: (p) => `Buck → ${p.vout.toFixed(2)} V`,
});

// ------------------------------------------------------------ DC barrel jack (9 V adapter)
const jackHeader: Header = { kind: 'lead', bx: 13 - P / 2, by: 2.5, dir: 'x', pins: [['+', '+9 V', '+9V'], ['-', 'GND', 'BAT−']] };
const dcJack = moduleDef({
  type: 'dc-jack-9v', name: 'DC jack + 9 V adapter', category: 'Power',
  description: '5.5 × 2.1 mm barrel jack breakout with a 9 V wall adapter plugged in. Its two legs give +9 V and GND.',
  spec: { w: 26, d: 20, color: '#33363b', lift: 2.5, headers: [jackHeader], draw(Pt) { pads(Pt, jackHeader); Pt.text('+', 11.7, 5.5, 1.2); Pt.text('−', 14.3, 5.5, 1.2); Pt.text('9V DC IN', 13, 17.5, 1); } },
  groundPin: '-',
  build(k) {
    k.box(14.2, 10.9, 9, KM.dark, 13, 11, { round: 0.7, ry: Math.PI / 2 });
    k.geo(new THREE.CylinderGeometry(4, 4, 18, 24).rotateX(Math.PI / 2), KM.black, 13, 26, k.T + 5.5);
    k.geo(new THREE.CylinderGeometry(2.2, 2.2, 30, 16).rotateX(Math.PI / 2), KM.black, 13, 48, k.T + 5.5);
  },
  sim(ctx) { if (ctx.running) ctx.add({ type: 'V', a: ctx.n('+'), b: ctx.n('-'), v: 9, r: 0.5 }, 'ADP'); },
});

export const POWER = [aaPack, li18650, mb102, buck, dcJack];
