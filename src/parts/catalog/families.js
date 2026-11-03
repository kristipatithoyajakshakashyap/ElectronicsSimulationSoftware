// Part-number families. One 3D model + electrical model per package / pinout, with every real part number
// that shares it as a variant (its own marking, ratings and behaviour). Variants show up as their own cards
// when you search the Parts panel, and as a "Part number" picker in Properties.
import * as THREE from 'three';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { M } from '../../render/materials.js';
import { KM } from '../kit/kit.js';
import { diodeIs } from '../../circuit/mna.ts';
import { siliconDiode } from '../sim-helpers.js';
import { to92, to220, lead } from './discrete.js';
import { ic, drive } from './ics.js';
import { to92 as to92New, to220 as to220New, dip } from './packages.js';
import { BJT_MORE, BJT_DROP, FET_MORE, FET_DROP, REG_MORE } from './semis.js';

const P = 2.54;
const INSERT = 2.5;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const memo = (make) => { const m = new Map(); return (key) => { if (!m.has(key)) m.set(key, make(key)); return m.get(key).clone(); }; };

/** Variant list helper: [{ id, name, props, aliases }] */
const V = (list, toProps) => list.map((x) => ({ id: x[0], name: x[1] || x[0], props: toProps(x), aliases: x.aliases }));

// =================================================================== bipolar transistors
const to92Model = (key) => to92New(key);
const to220Model = (key) => to220New(`3|${key}`);
void to92; void to220;

function bjtFamily({ type, name, pins, pkg, description, variants }) {
  return {
    type, name, category: 'Semiconductors', simulated: true, description, leaded: true, insertDepth: INSERT,
    defaults: { ...variants[0].props },
    variants,
    pins: () => pins.map(([id, label], i) => lead(id, label, (i - 1) * P)),
    roleLabels: { Q: 'Collector', Q2: 'Collector' },
    sim(ctx) {
      const { pol, bf, dar } = ctx.props;
      const pnp = pol === 'PNP';
      if (dar) {
        const x = ctx.internal('mid');
        ctx.add({ type: 'Q', a: ctx.n('C'), b: ctx.n('B'), c: x, pnp, bf: Math.sqrt(bf) }, 'Q1');
        ctx.add({ type: 'Q', a: ctx.n('C'), b: x, c: ctx.n('E'), pnp, bf: Math.sqrt(bf) }, 'Q2');
        ctx.add({ type: 'R', a: x, b: ctx.n('E'), r: 120 }, 'Rbe');
      } else ctx.add({ type: 'Q', a: ctx.n('C'), b: ctx.n('B'), c: ctx.n('E'), pnp, bf }, 'Q');
    },
    visual(ctx) {
      const i = Math.abs(ctx.current(ctx.props.dar ? 'Q2' : 'Q'));
      if (i > ctx.props.imax * 1.2) ctx.warn('ic', `${ctx.props.mark} is carrying ${(i * 1000).toFixed(0)} mA, above its ${(ctx.props.imax * 1000).toFixed(0)} mA rating.`);
    },
    info: (ctx) => `${ctx.props.mark} ${ctx.props.pol} · Vbe ${ctx.vd('B', 'E').toFixed(2)} V · Vce ${ctx.vd('C', 'E').toFixed(2)} V`,
    value: (p) => `${p.mark} ${p.pol}`,
    summary: (p) => `${p.mark} ${p.pol}${p.dar ? ' Darlington' : ''} transistor`,
    specs: (p) => ({ 'Part number': p.mark, Type: `${p.pol}${p.dar ? ' Darlington' : ''} bipolar`, 'Max collector current': `${p.imax >= 1 ? `${p.imax} A` : `${Math.round(p.imax * 1000)} mA`}`, 'Gain (hFE)': `≈ ${p.bf}`, Package: pkg, Pinout: pins.map(([id]) => id).join(' – ') + ' (flat/label side toward you)' }),
    build(props) { return pkg === 'TO-220' ? to220Model(`${props.mark}|${props.pol}${props.dar ? ' DARL' : ''}`) : to92Model(`${props.mark}|${props.pol}`); },
  };
}
const bjtProps = ([mark, , pol, bf, imax, dar]) => ({ mark, pol, bf, imax, dar: dar ? 1 : 0 });
const bjtEBC = bjtFamily({
  type: 'bjt-to92-ebc', name: 'Transistor TO-92 (E-B-C)', pkg: 'TO-92', pins: [['E', 'Emitter'], ['B', 'Base'], ['C', 'Collector']],
  description: 'Small-signal bipolar transistors with the E-B-C pinout (2N3904 family). Pick the exact part number in Properties.',
  variants: V([['2N3904', '2N3904 NPN transistor', 'NPN', 200, 0.2], ['PN2222A', 'PN2222A NPN transistor', 'NPN', 150, 1], ['2N4401', '2N4401 NPN transistor', 'NPN', 150, 0.6],
    ['2N5551', '2N5551 NPN (160 V)', 'NPN', 120, 0.6], ['S8050', 'S8050 NPN transistor', 'NPN', 200, 0.5], ['S9013', 'S9013 NPN transistor', 'NPN', 150, 0.5], ['S9014', 'S9014 NPN low-noise', 'NPN', 300, 0.1],
    ['2N4403', '2N4403 PNP transistor', 'PNP', 150, 0.6], ['2N5401', '2N5401 PNP (150 V)', 'PNP', 120, 0.6], ['S8550', 'S8550 PNP transistor', 'PNP', 200, 0.5], ['S9012', 'S9012 PNP transistor', 'PNP', 150, 0.5]], bjtProps),
});
const bjtCBE = bjtFamily({
  type: 'bjt-to92-cbe', name: 'Transistor TO-92 (C-B-E)', pkg: 'TO-92', pins: [['C', 'Collector'], ['B', 'Base'], ['E', 'Emitter']],
  description: 'European BC-series transistors with the C-B-E pinout. Pick the exact part number in Properties.',
  variants: V([['BC548', 'BC548 NPN transistor', 'NPN', 290, 0.1], ['BC549', 'BC549 NPN low-noise', 'NPN', 420, 0.1], ['BC546', 'BC546 NPN (65 V)', 'NPN', 290, 0.1],
    ['BC337', 'BC337 NPN (800 mA)', 'NPN', 250, 0.8], ['BC338', 'BC338 NPN (800 mA)', 'NPN', 250, 0.8], ['BC639', 'BC639 NPN (1 A)', 'NPN', 100, 1],
    ['BC557', 'BC557 PNP transistor', 'PNP', 290, 0.1], ['BC558', 'BC558 PNP transistor', 'PNP', 290, 0.1], ['BC556', 'BC556 PNP (65 V)', 'PNP', 290, 0.1],
    ['BC327', 'BC327 PNP (800 mA)', 'PNP', 250, 0.8], ['BC640', 'BC640 PNP (1 A)', 'PNP', 100, 1]], bjtProps),
});
const bjt220 = bjtFamily({
  type: 'bjt-to220-bce', name: 'Power transistor TO-220 (B-C-E)', pkg: 'TO-220', pins: [['B', 'Base'], ['C', 'Collector (tab)'], ['E', 'Emitter']],
  description: 'Power bipolar and Darlington transistors (TIP series, BD series). Pick the exact part number in Properties.',
  variants: V([['TIP31C', 'TIP31C NPN power (3 A)', 'NPN', 50, 3], ['TIP41C', 'TIP41C NPN power (6 A)', 'NPN', 50, 6], ['TIP29C', 'TIP29C NPN power (1 A)', 'NPN', 40, 1],
    ['BD139', 'BD139 NPN (1.5 A)', 'NPN', 100, 1.5], ['TIP32C', 'TIP32C PNP power (3 A)', 'PNP', 50, 3], ['TIP42C', 'TIP42C PNP power (6 A)', 'PNP', 50, 6],
    ['BD140', 'BD140 PNP (1.5 A)', 'PNP', 100, 1.5], ['TIP122', 'TIP122 NPN Darlington (5 A)', 'NPN', 1000, 5, true], ['TIP121', 'TIP121 NPN Darlington (5 A)', 'NPN', 1000, 5, true],
    ['TIP127', 'TIP127 PNP Darlington (5 A)', 'PNP', 1000, 5, true], ['TIP125', 'TIP125 PNP Darlington (5 A)', 'PNP', 1000, 5, true]], bjtProps),
});

// =================================================================== MOSFETs
function fetFamily({ type, name, pins, pkg, description, variants }) {
  return {
    type, name, category: 'Semiconductors', simulated: true, description, leaded: true, insertDepth: INSERT,
    defaults: { ...variants[0].props }, variants,
    pins: () => pins.map(([id, label], i) => lead(id, label, (i - 1) * P)),
    roleLabels: { M: 'Drain', BD: 'Body diode' },
    sim(ctx) {
      const { pch, vth, k } = ctx.props;
      ctx.add({ type: 'M', a: ctx.n('D'), b: ctx.n('G'), c: ctx.n('S'), vth, k, pch: !!pch }, 'M');
      ctx.add(pch ? siliconDiode(ctx.n('D'), ctx.n('S')) : siliconDiode(ctx.n('S'), ctx.n('D')), 'BD');
      ctx.add({ type: 'R', a: ctx.n('G'), b: ctx.n('S'), r: 1e8 }, 'leak');
    },
    info: (ctx) => `${ctx.props.mark} · Vgs ${ctx.vd('G', 'S').toFixed(2)} V · Vds ${ctx.vd('D', 'S').toFixed(2)} V`,
    value: (p) => `${p.mark}`,
    summary: (p) => `${p.mark} ${p.pch ? 'P' : 'N'}-channel MOSFET`,
    specs: (p) => ({ 'Part number': p.mark, Type: `${p.pch ? 'P' : 'N'}-channel enhancement MOSFET`, 'Gate threshold': `${p.pch ? '−' : ''}${p.vth} V${p.logic ? ' (logic level: fully on at 5 V)' : ' (needs ≈10 V gate for full on)'}`, 'Drain current': `${p.imax} A`, Package: pkg, Pinout: pins.map(([id]) => id).join(' – ') }),
    build(props) { return pkg === 'TO-220' ? to220Model(`${props.mark}|${props.pch ? 'P' : 'N'}-MOSFET`) : to92Model(`${props.mark}|${props.pch ? 'P' : 'N'}-FET`); },
  };
}
const fetProps = ([mark, , vth, k, imax, pch, logic]) => ({ mark, vth, k, imax, pch: pch ? 1 : 0, logic: logic ? 1 : 0 });
const fet220 = fetFamily({
  type: 'mosfet-to220-gds', name: 'Power MOSFET TO-220 (G-D-S)', pkg: 'TO-220', pins: [['G', 'Gate'], ['D', 'Drain (tab)'], ['S', 'Source']],
  description: 'N- and P-channel power MOSFETs in TO-220. Logic-level parts (IRL…, FQP30N06L, IRLB8721) switch fully from a 5 V pin.',
  variants: V([['IRF520', 'IRF520 N-MOSFET (9 A)', 3.5, 4, 9], ['IRF530', 'IRF530 N-MOSFET (14 A)', 3.5, 6, 14], ['IRFZ44N', 'IRFZ44N N-MOSFET (49 A)', 3.2, 12, 49],
    ['IRF3205', 'IRF3205 N-MOSFET (110 A)', 3.2, 20, 110], ['IRL540N', 'IRL540N logic-level N-MOSFET', 1.6, 20, 36, false, true], ['IRLB8721', 'IRLB8721 logic-level N-MOSFET', 1.8, 30, 62, false, true],
    ['FQP30N06L', 'FQP30N06L logic-level N-MOSFET', 1.7, 20, 32, false, true], ['STP55NF06', 'STP55NF06 N-MOSFET', 3, 15, 50],
    ['IRF9540N', 'IRF9540N P-MOSFET (−23 A)', 3, 6, 23, true], ['IRF4905', 'IRF4905 P-MOSFET (−74 A)', 3, 15, 74, true], ['IRF9Z34N', 'IRF9Z34N P-MOSFET', 3, 5, 19, true]], fetProps),
});
const fet92sgd = fetFamily({
  type: 'mosfet-to92-sgd', name: 'Small MOSFET TO-92 (S-G-D)', pkg: 'TO-92', pins: [['S', 'Source'], ['G', 'Gate'], ['D', 'Drain']],
  description: '2N7000-style small-signal N-MOSFETs (200 mA): level shifters and LED switches.',
  variants: V([['2N7000', '2N7000 N-MOSFET (200 mA)', 2.1, 0.3, 0.2, false, true], ['2N7002', '2N7002 N-MOSFET', 2.1, 0.3, 0.115, false, true]], fetProps),
});
const fet92dgs = fetFamily({
  type: 'mosfet-to92-dgs', name: 'Small MOSFET TO-92 (D-G-S)', pkg: 'TO-92', pins: [['D', 'Drain'], ['G', 'Gate'], ['S', 'Source']],
  description: 'BS170 / BS250-style small MOSFETs with the D-G-S pinout.',
  variants: V([['BS170', 'BS170 N-MOSFET (500 mA)', 2.1, 0.5, 0.5, false, true], ['BS250', 'BS250 P-MOSFET', 2.5, 0.3, 0.23, true]], fetProps),
});

// =================================================================== diodes
const diodeModel = memo((key) => {
  const [body, band, size, glass] = key.split('|');
  const s = Number(size);
  const b = new MeshBuilder();
  const bodyMat = glass === '1'
    ? new THREE.MeshPhysicalMaterial({ color: Number(body), roughness: 0.1, transmission: 0.5, thickness: 1, transparent: true, opacity: 0.85 })
    : std(Number(body), 0.4);
  b.add(new THREE.CapsuleGeometry(1.35 * s, 2.6 * s, 6, 24).rotateZ(Math.PI / 2), bodyMat, mat(0, 2.4 * s, 0));
  b.cylinder(1.38 * s, 1.38 * s, 0.9 * s, std(Number(band), 0.4), mat(1.3 * s, 2.4 * s, 0, 0, 0, Math.PI / 2), 24);
  for (const sgn of [-1, 1]) b.add(leadGeometry([[sgn * 2.6 * s, 2.4 * s, 0], [sgn * 5.08, 2.4 * s, 0], [sgn * 5.08, -INSERT, 0]], 0.3 * Math.min(1.4, s), 0.8), M.tin);
  const g = new THREE.Group();
  g.add(b.build());
  return g;
});
const diodeFamily = {
  type: 'diode-axial', name: 'Diode (axial)', category: 'Semiconductors', simulated: true, leaded: true, insertDepth: INSERT,
  description: 'Through-hole rectifier, signal, fast and Schottky diodes. The band marks the cathode. Pick the exact part number in Properties.',
  variants: V([
    ['1N4001', '1N4001 rectifier (50 V, 1 A)', 'rect', 0.75, 1, 50], ['1N4002', '1N4002 rectifier (100 V)', 'rect', 0.75, 1, 100], ['1N4004', '1N4004 rectifier (400 V)', 'rect', 0.75, 1, 400],
    ['1N4148', '1N4148 small-signal diode', 'signal', 0.7, 0.2, 100], ['1N914', '1N914 small-signal diode', 'signal', 0.7, 0.2, 100],
    ['1N5817', '1N5817 Schottky (20 V, 1 A)', 'schottky', 0.32, 1, 20], ['1N5818', '1N5818 Schottky (30 V, 1 A)', 'schottky', 0.35, 1, 30], ['1N5822', '1N5822 Schottky (40 V, 3 A)', 'schottky', 0.4, 3, 40],
    ['1N5408', '1N5408 rectifier (1000 V, 3 A)', 'rect', 0.8, 3, 1000], ['UF4007', 'UF4007 ultra-fast (1000 V)', 'rect', 0.9, 1, 1000], ['FR107', 'FR107 fast recovery', 'rect', 0.85, 1, 1000],
    ['BAT85', 'BAT85 small Schottky', 'schottky-small', 0.3, 0.2, 30],
  ], ([mark, , kind, vf, imax, vrrm]) => ({ mark, kind, vf, imax, vrrm })),
  pins: () => [lead('A', 'Anode', -5.08), lead('K', 'Cathode (band)', 5.08)],
  roleLabels: { D: 'Diode' },
  sim(ctx) {
    const { vf, kind, imax } = ctx.props;
    const n = kind.startsWith('schottky') ? 1.2 : kind === 'signal' ? 1.9 : 1.8;
    ctx.add({ type: 'D', a: ctx.n('A'), b: ctx.n('K'), is: diodeIs(vf, Math.min(0.1, imax / 4), n), n }, 'D');
  },
  visual(ctx) { const i = ctx.current('D'); if (i > ctx.props.imax * 1.2) ctx.warn('i', `${ctx.props.mark} carries ${(i * 1000).toFixed(0)} mA, above its ${ctx.props.imax} A rating.`); },
  value: (p) => p.mark,
  summary: (p) => `${p.mark} diode`,
  specs: (p) => ({ 'Part number': p.mark, Type: { rect: 'Rectifier', signal: 'Small-signal switching', schottky: 'Schottky', 'schottky-small': 'Small Schottky' }[p.kind], 'Forward voltage': `≈ ${p.vf} V`, 'Max current': p.imax >= 1 ? `${p.imax} A` : `${p.imax * 1000} mA`, 'Reverse voltage': `${p.vrrm} V`, Marking: 'Band = cathode' }),
  build(props) {
    const look = props.kind === 'signal' ? ['0xe08a3a', '0x202020', '0.7', '1'] : props.kind === 'schottky-small' ? ['0xc8c8c0', '0x202020', '0.7', '1']
      : props.imax >= 3 ? ['0x26282b', '0xc8ccd0', '1.35', '0'] : ['0x26282b', '0xc8ccd0', '1', '0'];
    return diodeModel(look.join('|'));
  },
};
diodeFamily.defaults = { ...diodeFamily.variants[0].props };

// =================================================================== linear regulators
const regFamily = (type, name, pins, pkg, description, list) => ({
  type, name, category: 'Power', simulated: true, leaded: true, insertDepth: INSERT, description,
  variants: V(list, ([mark, , vout, drop, imax]) => ({ mark, vout, drop, imax })),
  pins: () => pins.map(([id, label], i) => lead(id, label, (i - 1) * P)),
  roleLabels: { OUT: 'Output', Q: 'Quiescent' },
  sim(ctx) {
    const vin = ctx.vd('IN', 'GND');
    ctx.add({ type: 'R', a: ctx.n('IN'), b: ctx.n('GND'), r: 2000 }, 'Q');
    if (vin > 0.8) ctx.add({ type: 'V', a: ctx.n('OUT'), b: ctx.n('GND'), v: Math.min(ctx.props.vout, Math.max(0, vin - ctx.props.drop)), r: 0.1 }, 'OUT');
  },
  visual(ctx) {
    const vin = ctx.vd('IN', 'GND');
    if (ctx.running && vin > 1 && vin < ctx.props.vout + ctx.props.drop - 0.05) ctx.warn('drop', `${ctx.props.mark}: input is ${vin.toFixed(1)} V — it needs about ${(ctx.props.vout + ctx.props.drop).toFixed(1)} V to give ${ctx.props.vout} V.`);
  },
  info: (ctx) => `${ctx.props.mark}: IN ${ctx.vd('IN', 'GND').toFixed(2)} V → OUT ${ctx.vd('OUT', 'GND').toFixed(2)} V`,
  value: (p) => `${p.mark} ${p.vout} V`,
  summary: (p) => `${p.mark} ${p.vout} V regulator`,
  specs: (p) => ({ 'Part number': p.mark, Output: `${p.vout} V, ${p.imax >= 1 ? `${p.imax} A` : `${p.imax * 1000} mA`}`, Dropout: `≈ ${p.drop} V (needs ≥ ${(p.vout + p.drop).toFixed(1)} V in)`, Package: pkg, Pinout: pins.map(([id]) => id).join(' – ') }),
  build(props) { return pkg === 'TO-220' ? to220Model(`${props.mark}|${props.vout}V`) : to92Model(`${props.mark}|${props.vout}V`); },
});
const reg78 = regFamily('reg-78xx', 'Voltage regulator 78xx (TO-220)', [['IN', 'Input'], ['GND', 'Ground (tab)'], ['OUT', 'Output']], 'TO-220',
  'Fixed positive linear regulators (L78xx family). Pick the output voltage / part number in Properties.',
  [['L7806', 'L7806 6 V regulator', 6, 2, 1.5], ['L7808', 'L7808 8 V regulator', 8, 2, 1.5], ['L7809', 'L7809 9 V regulator', 9, 2, 1.5], ['L7812', 'L7812 12 V regulator', 12, 2, 1.5],
    ['L7815', 'L7815 15 V regulator', 15, 2, 1.5], ['L7824', 'L7824 24 V regulator', 24, 2, 1.5], ['L4940V5', 'L4940V5 low-dropout 5 V', 5, 0.5, 1.5]]);
const ld1117 = regFamily('reg-ld1117', 'LDO regulator LD1117 (TO-220)', [['GND', 'Ground / adjust'], ['OUT', 'Output (tab)'], ['IN', 'Input']], 'TO-220',
  'Low-dropout regulators with the GND-OUT-IN pinout (LD1117V33, LM1117…). 3.3 V for ESP32 and sensors.',
  [['LD1117V33', 'LD1117V33 3.3 V LDO', 3.3, 1.1, 0.8], ['LD1117V50', 'LD1117V50 5 V LDO', 5, 1.1, 0.8], ['LM1117T-3.3', 'LM1117T-3.3 3.3 V LDO', 3.3, 1.2, 0.8], ['LM2940-5', 'LM2940 5 V LDO', 5, 0.5, 1]]);
const reg78L = regFamily('reg-78lxx', 'Small regulator 78Lxx (TO-92)', [['OUT', 'Output'], ['GND', 'Ground'], ['IN', 'Input']], 'TO-92',
  '100 mA regulators in a TO-92 package (pinout OUT-GND-IN with the flat side toward you).',
  [['78L05', '78L05 5 V (100 mA)', 5, 1.7, 0.1], ['78L33', '78L33 3.3 V (100 mA)', 3.3, 1.7, 0.1], ['78L09', '78L09 9 V (100 mA)', 9, 1.7, 0.1], ['78L12', '78L12 12 V (100 mA)', 12, 1.7, 0.1]]);
const mcp1700 = regFamily('reg-mcp1700', 'LDO regulator MCP1700 (TO-92)', [['GND', 'Ground'], ['IN', 'Input'], ['OUT', 'Output']], 'TO-92',
  'Tiny 250 mA low-dropout regulators, ideal for battery-powered 3.3 V circuits (1.6 µA quiescent).',
  [['MCP1700-3302', 'MCP1700 3.3 V LDO', 3.3, 0.18, 0.25], ['MCP1700-5002', 'MCP1700 5.0 V LDO', 5, 0.18, 0.25], ['HT7333', 'HT7333 3.3 V LDO', 3.3, 0.09, 0.25]]);
for (const r of [reg78, ld1117, reg78L, mcp1700]) r.defaults = { ...r.variants[0].props };

// =================================================================== logic ICs (74HC / 74LS / CD4000)
/**
 * Generic digital IC. `pins`: [[id, label]...] in package order (pin 1 first). `logic(L, s)` returns output levels
 * (true/false, or null for high impedance) given L(pin) → 0/1. `edges` handle clock pins: { CLK: (s, L, rising) }.
 */
function logicChip({ type, name, description, pins, logic, edges = {}, vcc = 'VCC', gnd = 'GND', variants, outputs, info, specs, cmos = false, openDrain = [] }) {
  const markDefault = variants?.[0]?.props?.mark || name.split(' ')[0];
  const def = ic({
    type, name, description, pins, lines: [markDefault],
    variants,
    defaults: variants ? { ...variants[0].props } : {},
    onPin(ctx, pin, level) {
      if (!edges[pin]) return;
      const s = ctx.state;
      const prev = s[`_${pin}`] ?? 0;
      s[`_${pin}`] = level;
      if (prev === level) return;
      edges[pin](s, (p) => ctx.logic(p), level === 1);
      ctx.sim.invalidate();
    },
    sim(ctx) {
      if (!ctx.powered(vcc, gnd, cmos ? 2.5 : 2)) return;
      ctx.add({ type: 'R', a: ctx.n(vcc), b: ctx.n(gnd), r: 50000 }, 'supply');
      const out = logic((p) => ctx.logic(p), ctx.state);
      for (const [pin, lvl] of Object.entries(out)) {
        if (lvl === null || lvl === undefined) continue;
        if (openDrain.includes(pin)) { if (!lvl) ctx.add({ type: 'R', a: ctx.n(pin), b: ctx.n(gnd), r: 30 }, pin); continue; }
        drive(ctx, pin, lvl, vcc, gnd);
      }
      // Inputs draw nothing; give floating CMOS inputs a hint in the warnings.
    },
    visual(ctx) {
      // Clock edges coming from other chips / switches (not straight from the board) are caught here.
      if (!ctx.powered(vcc, gnd, 2)) return;
      for (const pin of Object.keys(edges)) {
        const lvl = ctx.logic(pin);
        const prev = ctx.state[`_${pin}`];
        if (prev === undefined) { ctx.state[`_${pin}`] = lvl; continue; }
        if (prev !== lvl) { ctx.state[`_${pin}`] = lvl; edges[pin](ctx.state, (p) => ctx.logic(p), lvl === 1); ctx.sim.invalidate(); }
      }
    },
    info: info || ((ctx) => (outputs ? outputs.map((o) => `${o}=${logic((p) => ctx.logic(p), ctx.state)[o] ? 1 : 0}`).join(' ') : '')),
    specs: (p) => ({ 'Part number': p.mark || markDefault, Family: (p.mark || markDefault).startsWith('CD') ? 'CMOS 4000 series (3–15 V)' : (p.mark || markDefault).includes('LS') ? 'TTL 74LS (5 V)' : 'High-speed CMOS 74HC (2–6 V)', ...(specs || {}), Package: `DIP-${pins.length}`, Pinout: pins.map(([id], i) => `${i + 1} ${id}`).join(', ') }),
    value: (p) => p.mark || markDefault,
  });
  def.build = (props) => dipModel(`${pins.length}|${props.mark || markDefault}`);
  return def;
}
const dipModel = (key) => { const [n, mark] = key.split('|'); return dip(mark, Number(n)); };
const marks = (...list) => list.map((m) => ({ id: m, name: m, props: { mark: m } }));

// 14-pin quad 2-input, 74HC00 layout (A B Y per gate, gates 3/4 mirrored)
const QUAD = [['1A', '1A'], ['1B', '1B'], ['1Y', '1Y'], ['2A', '2A'], ['2B', '2B'], ['2Y', '2Y'], ['GND', 'GND'], ['3Y', '3Y'], ['3A', '3A'], ['3B', '3B'], ['4Y', '4Y'], ['4A', '4A'], ['4B', '4B'], ['VCC', 'VCC']];
const quad = (fn) => (L) => Object.fromEntries([1, 2, 3, 4].map((g) => [`${g}Y`, fn(L(`${g}A`), L(`${g}B`))]));
// 74HC02 NOR has outputs first: Y A B
const QUAD02 = [['1Y', '1Y'], ['1A', '1A'], ['1B', '1B'], ['2Y', '2Y'], ['2A', '2A'], ['2B', '2B'], ['GND', 'GND'], ['3A', '3A'], ['3B', '3B'], ['3Y', '3Y'], ['4A', '4A'], ['4B', '4B'], ['4Y', '4Y'], ['VCC', 'VCC']];
// CD4011/4001/4081/4071/4070 layout
const QUAD4000 = [['1A', 'A'], ['1B', 'B'], ['1Y', 'J'], ['2Y', 'K'], ['2A', 'C'], ['2B', 'D'], ['GND', 'VSS'], ['3A', 'E'], ['3B', 'F'], ['3Y', 'L'], ['4Y', 'M'], ['4A', 'G'], ['4B', 'H'], ['VCC', 'VDD']];
const HEX = [['1A', '1A'], ['1Y', '1Y'], ['2A', '2A'], ['2Y', '2Y'], ['3A', '3A'], ['3Y', '3Y'], ['GND', 'GND'], ['4Y', '4Y'], ['4A', '4A'], ['5Y', '5Y'], ['5A', '5A'], ['6Y', '6Y'], ['6A', '6A'], ['VCC', 'VCC']];
const hex = (fn) => (L) => Object.fromEntries([1, 2, 3, 4, 5, 6].map((g) => [`${g}Y`, fn(L(`${g}A`))]));
const TRIPLE = [['1A', '1A'], ['1B', '1B'], ['2A', '2A'], ['2B', '2B'], ['2C', '2C'], ['2Y', '2Y'], ['GND', 'GND'], ['3Y', '3Y'], ['3A', '3A'], ['3B', '3B'], ['3C', '3C'], ['1Y', '1Y'], ['1C', '1C'], ['VCC', 'VCC']];
const triple = (fn) => (L) => Object.fromEntries([1, 2, 3].map((g) => [`${g}Y`, fn([L(`${g}A`), L(`${g}B`), L(`${g}C`)])]));
const DUAL4 = [['1A', '1A'], ['1B', '1B'], ['NC1', 'NC'], ['1C', '1C'], ['1D', '1D'], ['1Y', '1Y'], ['GND', 'GND'], ['2Y', '2Y'], ['2A', '2A'], ['2B', '2B'], ['NC2', 'NC'], ['2C', '2C'], ['2D', '2D'], ['VCC', 'VCC']];
const dual4 = (fn) => (L) => Object.fromEntries([1, 2].map((g) => [`${g}Y`, fn([L(`${g}A`), L(`${g}B`), L(`${g}C`), L(`${g}D`)])]));
const AND = (a) => a.every(Boolean), OR = (a) => a.some(Boolean);

const LOGIC = [
  logicChip({ type: 'ic-74hc02', name: '74HC02 quad NOR', description: 'Four 2-input NOR gates (outputs on pins 1, 4, 10, 13).', pins: QUAD02, logic: (L) => Object.fromEntries([1, 2, 3, 4].map((g) => [`${g}Y`, !(L(`${g}A`) || L(`${g}B`))])), variants: marks('74HC02', '74LS02', '74HCT02'), outputs: ['1Y', '2Y', '3Y', '4Y'] }),
  logicChip({ type: 'ic-74hc14', name: '74HC14 hex Schmitt inverter', description: 'Six inverters with Schmitt-trigger inputs: clean up noisy or slow signals (debouncing, RC oscillators).', pins: HEX, logic: hex((a) => !a), variants: marks('74HC14', '74LS14', 'CD40106'), outputs: ['1Y', '2Y', '3Y'] }),
  logicChip({ type: 'ic-74hc10', name: '74HC10 triple 3-input NAND', description: 'Three 3-input NAND gates.', pins: TRIPLE, logic: triple((a) => !AND(a)), variants: marks('74HC10', '74LS10'), outputs: ['1Y', '2Y', '3Y'] }),
  logicChip({ type: 'ic-74hc11', name: '74HC11 triple 3-input AND', description: 'Three 3-input AND gates.', pins: TRIPLE, logic: triple(AND), variants: marks('74HC11', '74LS11'), outputs: ['1Y', '2Y', '3Y'] }),
  logicChip({ type: 'ic-74hc27', name: '74HC27 triple 3-input NOR', description: 'Three 3-input NOR gates.', pins: TRIPLE, logic: triple((a) => !OR(a)), variants: marks('74HC27', '74LS27'), outputs: ['1Y', '2Y', '3Y'] }),
  logicChip({ type: 'ic-74hc20', name: '74HC20 dual 4-input NAND', description: 'Two 4-input NAND gates.', pins: DUAL4, logic: dual4((a) => !AND(a)), variants: marks('74HC20', '74LS20'), outputs: ['1Y', '2Y'] }),
  logicChip({ type: 'ic-74hc21', name: '74HC21 dual 4-input AND', description: 'Two 4-input AND gates.', pins: DUAL4, logic: dual4(AND), variants: marks('74HC21', '74LS21'), outputs: ['1Y', '2Y'] }),
  logicChip({ type: 'ic-74hc7266', name: '74HC7266 quad XNOR', description: 'Four 2-input XNOR (equality) gates.', pins: QUAD, logic: quad((a, b) => a === b), variants: marks('74HC7266', '74HC266'), outputs: ['1Y', '2Y', '3Y', '4Y'] }),
  logicChip({ type: 'ic-cd4011', name: 'CD4011 quad NAND (CMOS)', description: 'Four 2-input NAND gates, 3–15 V CMOS (4000-series pinout: A B J K C D VSS E F L M G H VDD).', pins: QUAD4000, logic: quad((a, b) => !(a && b)), variants: marks('CD4011', 'HEF4011', 'CD4093'), outputs: ['1Y', '2Y', '3Y', '4Y'], cmos: true }),
  logicChip({ type: 'ic-cd4001', name: 'CD4001 quad NOR (CMOS)', description: 'Four 2-input NOR gates, 3–15 V CMOS.', pins: QUAD4000, logic: quad((a, b) => !(a || b)), variants: marks('CD4001', 'HEF4001'), outputs: ['1Y', '2Y', '3Y', '4Y'], cmos: true }),
  logicChip({ type: 'ic-cd4081', name: 'CD4081 quad AND (CMOS)', description: 'Four 2-input AND gates, 3–15 V CMOS.', pins: QUAD4000, logic: quad((a, b) => a && b), variants: marks('CD4081', 'HEF4081'), outputs: ['1Y', '2Y', '3Y', '4Y'], cmos: true }),
  logicChip({ type: 'ic-cd4071', name: 'CD4071 quad OR (CMOS)', description: 'Four 2-input OR gates, 3–15 V CMOS.', pins: QUAD4000, logic: quad((a, b) => a || b), variants: marks('CD4071', 'HEF4071'), outputs: ['1Y', '2Y', '3Y', '4Y'], cmos: true }),
  logicChip({ type: 'ic-cd4070', name: 'CD4070 quad XOR (CMOS)', description: 'Four 2-input XOR gates, 3–15 V CMOS.', pins: QUAD4000, logic: quad((a, b) => a !== b), variants: marks('CD4070', 'HEF4070'), outputs: ['1Y', '2Y', '3Y', '4Y'], cmos: true }),
  logicChip({ type: 'ic-cd4069', name: 'CD4069 hex inverter (CMOS)', description: 'Six inverters, 3–15 V CMOS (same pinout as 74HC04).', pins: HEX.map(([id, l]) => [id, l === 'GND' ? 'VSS' : l === 'VCC' ? 'VDD' : l]), logic: hex((a) => !a), variants: marks('CD4069', 'HEF4069'), outputs: ['1Y', '2Y', '3Y'], cmos: true }),
  logicChip({
    type: 'ic-74hc125', name: '74HC125 quad tri-state buffer', description: 'Four buffers with active-LOW output enables (OE). Disabled outputs float (high impedance).',
    pins: [['1OE', '1OE'], ['1A', '1A'], ['1Y', '1Y'], ['2OE', '2OE'], ['2A', '2A'], ['2Y', '2Y'], ['GND', 'GND'], ['3Y', '3Y'], ['3A', '3A'], ['3OE', '3OE'], ['4Y', '4Y'], ['4A', '4A'], ['4OE', '4OE'], ['VCC', 'VCC']],
    logic: (L) => Object.fromEntries([1, 2, 3, 4].map((g) => [`${g}Y`, L(`${g}OE`) ? null : L(`${g}A`)])), variants: marks('74HC125', '74LS125', '74HCT125'), outputs: ['1Y', '2Y'],
  }),
  logicChip({
    type: 'ic-74hc74', name: '74HC74 dual D flip-flop', description: 'Two edge-triggered D flip-flops: on each rising CLK edge Q copies D. PRE and CLR are active LOW.',
    pins: [['1CLR', '1CLR'], ['1D', '1D'], ['1CLK', '1CLK'], ['1PRE', '1PRE'], ['1Q', '1Q'], ['1QN', '1Q̅'], ['GND', 'GND'], ['2QN', '2Q̅'], ['2Q', '2Q'], ['2PRE', '2PRE'], ['2CLK', '2CLK'], ['2D', '2D'], ['2CLR', '2CLR'], ['VCC', 'VCC']],
    edges: { '1CLK': (s, L, up) => { if (up) s.q1 = L('1D'); }, '2CLK': (s, L, up) => { if (up) s.q2 = L('2D'); } },
    logic: (L, s) => {
      for (const g of [1, 2]) { if (!L(`${g}CLR`)) s[`q${g}`] = 0; else if (!L(`${g}PRE`)) s[`q${g}`] = 1; }
      return { '1Q': !!s.q1, '1QN': !s.q1, '2Q': !!s.q2, '2QN': !s.q2 };
    },
    variants: marks('74HC74', '74LS74'), info: (ctx) => `1Q=${ctx.state.q1 ? 1 : 0} 2Q=${ctx.state.q2 ? 1 : 0}`,
  }),
  logicChip({
    type: 'ic-cd4013', name: 'CD4013 dual D flip-flop (CMOS)', description: 'Two D flip-flops with active-HIGH SET and RESET; Q takes D on the rising CLK edge.', cmos: true,
    pins: [['1Q', '1Q'], ['1QN', '1Q̅'], ['1CLK', '1CLK'], ['1RST', '1RESET'], ['1D', '1D'], ['1SET', '1SET'], ['GND', 'VSS'], ['2SET', '2SET'], ['2D', '2D'], ['2RST', '2RESET'], ['2CLK', '2CLK'], ['2QN', '2Q̅'], ['2Q', '2Q'], ['VCC', 'VDD']],
    edges: { '1CLK': (s, L, up) => { if (up) s.q1 = L('1D'); }, '2CLK': (s, L, up) => { if (up) s.q2 = L('2D'); } },
    logic: (L, s) => {
      for (const g of [1, 2]) { if (L(`${g}RST`)) s[`q${g}`] = 0; else if (L(`${g}SET`)) s[`q${g}`] = 1; }
      return { '1Q': !!s.q1, '1QN': !s.q1, '2Q': !!s.q2, '2QN': !s.q2 };
    },
    variants: marks('CD4013', 'HEF4013'), info: (ctx) => `1Q=${ctx.state.q1 ? 1 : 0} 2Q=${ctx.state.q2 ? 1 : 0}`,
  }),
  logicChip({
    type: 'ic-74hc138', name: '74HC138 3-to-8 decoder', description: 'Turns a 3-bit address (A0–A2) into one active-LOW output Y0–Y7. Enabled when E1 = E2 = LOW and E3 = HIGH.',
    pins: [['A0', 'A0'], ['A1', 'A1'], ['A2', 'A2'], ['E1', 'E1 (LOW)'], ['E2', 'E2 (LOW)'], ['E3', 'E3 (HIGH)'], ['Y7', 'Y7'], ['GND', 'GND'], ['Y6', 'Y6'], ['Y5', 'Y5'], ['Y4', 'Y4'], ['Y3', 'Y3'], ['Y2', 'Y2'], ['Y1', 'Y1'], ['Y0', 'Y0'], ['VCC', 'VCC']],
    logic: (L) => { const en = !L('E1') && !L('E2') && L('E3'); const a = L('A0') + 2 * L('A1') + 4 * L('A2'); return Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`Y${i}`, !(en && i === a)])); },
    variants: marks('74HC138', '74LS138'), info: (ctx) => `Selected Y${ctx.logic('A0') + 2 * ctx.logic('A1') + 4 * ctx.logic('A2')}`,
  }),
  logicChip({
    type: 'ic-cd4511', name: 'CD4511 BCD to 7-segment decoder', description: 'Drives a common-cathode 7-segment display from a 4-bit number (A=1, B=2, C=4, D=8). LT and BI are active LOW, LE latches when HIGH.', cmos: true,
    pins: [['B', 'B'], ['C', 'C'], ['LT', 'LT'], ['BI', 'BI'], ['LE', 'LE'], ['D', 'D'], ['A', 'A'], ['GND', 'VSS'], ['e', 'e'], ['d', 'd'], ['c', 'c'], ['b', 'b'], ['a', 'a'], ['g', 'g'], ['f', 'f'], ['VCC', 'VDD']],
    logic: (L, s) => {
      const segs = 'abcdefg'.split('');
      if (!L('LT')) return Object.fromEntries(segs.map((x) => [x, true]));
      if (!L('LE')) s.bcd = L('A') + 2 * L('B') + 4 * L('C') + 8 * L('D');
      const codes = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7c, 0x07, 0x7f, 0x67];
      const code = !L('BI') || (s.bcd ?? 0) > 9 ? 0 : codes[s.bcd ?? 0];
      return Object.fromEntries(segs.map((x, i) => [x, !!((code >> i) & 1)]));
    },
    variants: marks('CD4511', 'HEF4511'), info: (ctx) => `Showing ${ctx.state.bcd ?? 0}`,
  }),
  logicChip({
    type: 'ic-74hc164', name: '74HC164 serial-in shift register', description: '8-bit serial-in, parallel-out shift register without a latch: data (A AND B) shifts into QA on each rising CLK. CLR LOW clears.',
    pins: [['A', 'A'], ['B', 'B'], ['QA', 'QA'], ['QB', 'QB'], ['QC', 'QC'], ['QD', 'QD'], ['GND', 'GND'], ['CLK', 'CLK'], ['CLR', 'CLR'], ['QE', 'QE'], ['QF', 'QF'], ['QG', 'QG'], ['QH', 'QH'], ['VCC', 'VCC']],
    edges: { CLK: (s, L, up) => { if (up && L('CLR')) s.sr = (((s.sr ?? 0) << 1) | (L('A') && L('B') ? 1 : 0)) & 0xff; } },
    logic: (L, s) => { if (!L('CLR')) s.sr = 0; return Object.fromEntries('ABCDEFGH'.split('').map((c, i) => [`Q${c}`, !!(((s.sr ?? 0) >> i) & 1)])); },
    variants: marks('74HC164', '74LS164'), info: (ctx) => `Q: ${(ctx.state.sr ?? 0).toString(2).padStart(8, '0')}`,
  }),
  logicChip({
    type: 'ic-74hc165', name: '74HC165 parallel-in shift register', description: 'Reads 8 inputs (D0–D7) into the board with shiftIn(): pull SH/LD LOW to load, then clock bits out of QH. CLK INH must be LOW.',
    pins: [['SHLD', 'SH/LD'], ['CLK', 'CLK'], ['E', 'D4'], ['F', 'D5'], ['G', 'D6'], ['H', 'D7'], ['QHN', 'Q̅H'], ['GND', 'GND'], ['QH', 'QH'], ['SER', 'SER'], ['A', 'D0'], ['B', 'D1'], ['C', 'D2'], ['D', 'D3'], ['INH', 'CLK INH'], ['VCC', 'VCC']],
    edges: { CLK: (s, L, up) => { if (up && L('SHLD') && !L('INH')) s.sr = ((s.sr ?? 0) << 1 | L('SER')) & 0xff; } },
    logic: (L, s) => {
      if (!L('SHLD')) s.sr = 'ABCDEFGH'.split('').reduce((v, c, i) => v | (L(c) << (7 - i)), 0);
      const q = !!(((s.sr ?? 0) >> 7) & 1);
      return { QH: q, QHN: !q };
    },
    variants: marks('74HC165', '74LS165'), info: (ctx) => `Register: ${(ctx.state.sr ?? 0).toString(2).padStart(8, '0')}`,
  }),
  logicChip({
    type: 'ic-74hc393', name: '74HC393 dual 4-bit counter', description: 'Two binary ripple counters: each falling CLK edge counts up (QA = 1s, QD = 8s). CLR HIGH resets.',
    pins: [['1CLK', '1CLK'], ['1CLR', '1CLR'], ['1QA', '1QA'], ['1QB', '1QB'], ['1QC', '1QC'], ['1QD', '1QD'], ['GND', 'GND'], ['2QD', '2QD'], ['2QC', '2QC'], ['2QB', '2QB'], ['2QA', '2QA'], ['2CLR', '2CLR'], ['2CLK', '2CLK'], ['VCC', 'VCC']],
    edges: { '1CLK': (s, L, up) => { if (!up && !L('1CLR')) s.c1 = ((s.c1 ?? 0) + 1) & 15; }, '2CLK': (s, L, up) => { if (!up && !L('2CLR')) s.c2 = ((s.c2 ?? 0) + 1) & 15; } },
    logic: (L, s) => {
      if (L('1CLR')) s.c1 = 0;
      if (L('2CLR')) s.c2 = 0;
      const o = {};
      for (const g of [1, 2]) 'ABCD'.split('').forEach((c, i) => { o[`${g}Q${c}`] = !!(((s[`c${g}`] ?? 0) >> i) & 1); });
      return o;
    },
    variants: marks('74HC393', '74LS393'), info: (ctx) => `Counts: ${ctx.state.c1 ?? 0}, ${ctx.state.c2 ?? 0}`,
  }),
  logicChip({
    type: 'ic-cd4040', name: 'CD4040 12-stage binary counter', description: 'Counts falling clock edges in binary on Q1–Q12 (frequency divider). RESET HIGH clears.', cmos: true,
    pins: [['Q12', 'Q12'], ['Q6', 'Q6'], ['Q5', 'Q5'], ['Q7', 'Q7'], ['Q4', 'Q4'], ['Q3', 'Q3'], ['Q2', 'Q2'], ['GND', 'VSS'], ['Q1', 'Q1'], ['CLK', 'CLK'], ['RST', 'RESET'], ['Q9', 'Q9'], ['Q8', 'Q8'], ['Q10', 'Q10'], ['Q11', 'Q11'], ['VCC', 'VDD']],
    edges: { CLK: (s, L, up) => { if (!up && !L('RST')) s.c = ((s.c ?? 0) + 1) & 4095; } },
    logic: (L, s) => { if (L('RST')) s.c = 0; return Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`Q${i + 1}`, !!(((s.c ?? 0) >> i) & 1)])); },
    variants: marks('CD4040', 'HEF4040'), info: (ctx) => `Count ${ctx.state.c ?? 0}`,
  }),
  logicChip({
    type: 'ic-74hc245', name: '74HC245 octal bus transceiver', description: 'Eight bidirectional buffers: with OE LOW, DIR HIGH copies A→B and DIR LOW copies B→A. Used as a 3.3 V / 5 V level buffer.',
    pins: [['DIR', 'DIR'], ['A1', 'A1'], ['A2', 'A2'], ['A3', 'A3'], ['A4', 'A4'], ['A5', 'A5'], ['A6', 'A6'], ['A7', 'A7'], ['A8', 'A8'], ['GND', 'GND'], ['B8', 'B8'], ['B7', 'B7'], ['B6', 'B6'], ['B5', 'B5'], ['B4', 'B4'], ['B3', 'B3'], ['B2', 'B2'], ['B1', 'B1'], ['OE', 'OE'], ['VCC', 'VCC']],
    logic: (L) => {
      if (L('OE')) return {};
      const o = {};
      for (let i = 1; i <= 8; i++) { if (L('DIR')) o[`B${i}`] = L(`A${i}`); else o[`A${i}`] = L(`B${i}`); }
      return o;
    },
    variants: marks('74HC245', '74LS245', '74HCT245'),
  }),
];

// Analog switches and multiplexers (real resistances, so analog signals pass through).
const cd4051 = ic({
  type: 'ic-cd4051', name: 'CD4051 8-channel analog multiplexer', lines: ['CD4051BE', 'TI'],
  description: 'Connects COM to one of eight channels (selected by A, B, C) — expand analog inputs or route signals. INH HIGH disconnects all. ~80 Ω on-resistance.',
  pins: [['CH4', 'CH4'], ['CH6', 'CH6'], ['COM', 'COM'], ['CH7', 'CH7'], ['CH5', 'CH5'], ['INH', 'INH'], ['VEE', 'VEE'], ['GND', 'VSS'], ['C', 'C'], ['B', 'B'], ['A', 'A'], ['CH3', 'CH3'], ['CH0', 'CH0'], ['CH1', 'CH1'], ['CH2', 'CH2'], ['VCC', 'VDD']],
  variants: marks('CD4051', '74HC4051', 'HEF4051'), defaults: { mark: 'CD4051' },
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 2.5)) return;
    ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 100000 }, 'supply');
    const sel = ctx.logic('A') + 2 * ctx.logic('B') + 4 * ctx.logic('C');
    for (let c = 0; c < 8; c++) ctx.add({ type: 'R', a: ctx.n('COM'), b: ctx.n(`CH${c}`), r: !ctx.logic('INH') && c === sel ? 80 : 1e9 }, `S${c}`);
  },
  info: (ctx) => (ctx.logic('INH') ? 'All channels off (INH high)' : `COM ↔ CH${ctx.logic('A') + 2 * ctx.logic('B') + 4 * ctx.logic('C')}`),
});
const cd4066 = ic({
  type: 'ic-cd4066', name: 'CD4066 quad analog switch', lines: ['CD4066BE', 'TI'],
  description: 'Four bilateral switches: control HIGH connects the switch pair (≈ 125 Ω). Switches audio, analog or digital signals.',
  pins: [['1A', 'SW1 A'], ['1B', 'SW1 B'], ['2B', 'SW2 B'], ['2A', 'SW2 A'], ['2C', 'Control 2'], ['3C', 'Control 3'], ['GND', 'VSS'], ['3A', 'SW3 A'], ['3B', 'SW3 B'], ['4B', 'SW4 B'], ['4A', 'SW4 A'], ['4C', 'Control 4'], ['1C', 'Control 1'], ['VCC', 'VDD']],
  variants: marks('CD4066', 'HEF4066', '74HC4066'), defaults: { mark: 'CD4066' },
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 2.5)) return;
    for (let g = 1; g <= 4; g++) ctx.add({ type: 'R', a: ctx.n(`${g}A`), b: ctx.n(`${g}B`), r: ctx.logic(`${g}C`) ? 125 : 1e9 }, `S${g}`);
  },
  info: (ctx) => [1, 2, 3, 4].map((g) => `S${g} ${ctx.logic(`${g}C`) ? 'on' : 'off'}`).join(' · '),
});

// Op-amps and comparators.
function opamp(ctx, o, p, m, vcc = 'VCC', gnd = 'GND', drop = 1.5) {
  const v = ctx.vd(vcc, gnd);
  const prev = ctx.vd(o, gnd);
  const target = 1e5 * (ctx.vd(p, gnd) - ctx.vd(m, gnd));
  const hi = v - drop;
  if (prev >= hi - 0.01 && target >= hi) ctx.add({ type: 'V', a: ctx.n(o), b: ctx.n(gnd), v: hi, r: 50 }, o);
  else if (prev <= 0.02 && target <= 0) ctx.add({ type: 'V', a: ctx.n(o), b: ctx.n(gnd), v: 0.01, r: 50 }, o);
  else {
    ctx.add({ type: 'R', a: ctx.n(o), b: ctx.n(gnd), r: 50 }, `${o}r`);
    ctx.add({ type: 'G', a: ctx.n(o), b: ctx.n(gnd), c: ctx.n(p), d: ctx.n(m), gm: 1e5 / 50 }, o);
  }
}
const lm324 = ic({
  type: 'ic-lm324', name: 'LM324 quad op-amp', lines: ['LM324N', 'TI'],
  description: 'Four single-supply op-amps (3–32 V) in one DIP-14: amplifiers, comparators, active filters.',
  pins: [['OUT1', 'OUT1'], ['IN1-', 'IN1−'], ['IN1+', 'IN1+'], ['VCC', 'VCC'], ['IN2+', 'IN2+'], ['IN2-', 'IN2−'], ['OUT2', 'OUT2'], ['OUT3', 'OUT3'], ['IN3-', 'IN3−'], ['IN3+', 'IN3+'], ['GND', 'GND'], ['IN4+', 'IN4+'], ['IN4-', 'IN4−'], ['OUT4', 'OUT4']],
  variants: marks('LM324', 'LM2902', 'MCP6004'), defaults: { mark: 'LM324' },
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 3)) return;
    ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 10000 }, 'supply');
    for (let k = 1; k <= 4; k++) opamp(ctx, `OUT${k}`, `IN${k}+`, `IN${k}-`);
  },
});
const opDual = ic({
  type: 'ic-opamp-dual', name: 'Dual op-amp (TL072 / NE5532 / MCP6002)', lines: ['TL072CP', 'TI'],
  description: 'Dual op-amps with the standard 8-pin pinout (same as the LM358): audio preamps, filters and buffers.',
  pins: [['OUT1', 'OUT1'], ['IN1-', 'IN1−'], ['IN1+', 'IN1+'], ['GND', 'V− / GND'], ['IN2+', 'IN2+'], ['IN2-', 'IN2−'], ['OUT2', 'OUT2'], ['VCC', 'V+']],
  variants: V([['TL072', 'TL072 JFET op-amp', 2], ['TL082', 'TL082 JFET op-amp', 2], ['NE5532', 'NE5532 low-noise op-amp', 1.5], ['MCP6002', 'MCP6002 rail-to-rail op-amp', 0.05], ['LM4562', 'LM4562 audio op-amp', 1]], ([mark, , drop]) => ({ mark, drop })),
  defaults: { mark: 'TL072', drop: 2 },
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 2.5)) return;
    ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 10000 }, 'supply');
    opamp(ctx, 'OUT1', 'IN1+', 'IN1-', 'VCC', 'GND', ctx.props.drop);
    opamp(ctx, 'OUT2', 'IN2+', 'IN2-', 'VCC', 'GND', ctx.props.drop);
  },
});
const lm741 = ic({
  type: 'ic-lm741', name: 'LM741 op-amp', lines: ['UA741CP', 'TI'],
  description: 'The classic single op-amp (8-pin: offset null, IN−, IN+, V−, null, OUT, V+). Output swings to about 2 V from each rail.',
  pins: [['NULL1', 'Offset null'], ['IN-', 'IN−'], ['IN+', 'IN+'], ['GND', 'V−'], ['NULL2', 'Offset null'], ['OUT', 'OUT'], ['VCC', 'V+'], ['NC', 'NC']],
  variants: marks('LM741', 'UA741', 'OP07'), defaults: { mark: 'LM741' },
  sim(ctx) { if (!ctx.powered('VCC', 'GND', 5)) return; ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 5000 }, 'supply'); opamp(ctx, 'OUT', 'IN+', 'IN-', 'VCC', 'GND', 2); },
});
function comparator(ctx, o, p, m) {
  // Open-collector output: pulls LOW when IN+ < IN−, otherwise floats (needs a pull-up resistor).
  ctx.add({ type: 'R', a: ctx.n(o), b: ctx.n('GND'), r: ctx.vd(p, 'GND') < ctx.vd(m, 'GND') ? 30 : 1e9 }, o);
}
const lm393 = ic({
  type: 'ic-lm393', name: 'LM393 dual comparator', lines: ['LM393N', 'TI'],
  description: 'Two voltage comparators with open-collector outputs: OUT goes LOW when IN+ < IN−. Add a pull-up resistor (e.g. 10 kΩ) on each output.',
  pins: [['OUT1', 'OUT1'], ['IN1-', 'IN1−'], ['IN1+', 'IN1+'], ['GND', 'GND'], ['IN2+', 'IN2+'], ['IN2-', 'IN2−'], ['OUT2', 'OUT2'], ['VCC', 'VCC']],
  variants: marks('LM393', 'LM2903'), defaults: { mark: 'LM393' },
  sim(ctx) { if (!ctx.powered('VCC', 'GND', 2)) return; ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 10000 }, 'supply'); comparator(ctx, 'OUT1', 'IN1+', 'IN1-'); comparator(ctx, 'OUT2', 'IN2+', 'IN2-'); },
  info: (ctx) => `OUT1 ${ctx.vd('IN1+', 'GND') < ctx.vd('IN1-', 'GND') ? 'LOW' : 'open'} · OUT2 ${ctx.vd('IN2+', 'GND') < ctx.vd('IN2-', 'GND') ? 'LOW' : 'open'}`,
});
const lm339 = ic({
  type: 'ic-lm339', name: 'LM339 quad comparator', lines: ['LM339N', 'TI'],
  description: 'Four open-collector comparators (OUT LOW when IN+ < IN−). Outputs need pull-up resistors.',
  pins: [['OUT2', 'OUT2'], ['OUT1', 'OUT1'], ['VCC', 'VCC'], ['IN1-', 'IN1−'], ['IN1+', 'IN1+'], ['IN2-', 'IN2−'], ['IN2+', 'IN2+'], ['IN3-', 'IN3−'], ['IN3+', 'IN3+'], ['IN4-', 'IN4−'], ['IN4+', 'IN4+'], ['GND', 'GND'], ['OUT4', 'OUT4'], ['OUT3', 'OUT3']],
  variants: marks('LM339', 'LM2901'), defaults: { mark: 'LM339' },
  sim(ctx) { if (!ctx.powered('VCC', 'GND', 2)) return; ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 10000 }, 'supply'); for (let k = 1; k <= 4; k++) comparator(ctx, `OUT${k}`, `IN${k}+`, `IN${k}-`); },
});

// Drivers and optocouplers.
const uln2803 = ic({
  type: 'ic-uln2803', name: 'ULN2803A 8-channel Darlington driver', lines: ['ULN2803A', 'ST'],
  description: 'Eight 500 mA low-side switches with flyback diodes (DIP-18): drive relays, LEDs strips and steppers from logic pins.',
  pins: [...Array.from({ length: 8 }, (_, i) => [`IN${i + 1}`, `IN${i + 1}`]), ['GND', 'GND'], ['COM', 'COM'], ...Array.from({ length: 8 }, (_, i) => [`OUT${8 - i}`, `OUT${8 - i}`])],
  sim(ctx) {
    for (let i = 1; i <= 8; i++) {
      ctx.add({ type: 'R', a: ctx.n(`IN${i}`), b: ctx.n('GND'), r: 2700 }, `in${i}`);
      if (ctx.vd(`IN${i}`, 'GND') > 1.6 || ctx.logic(`IN${i}`)) ctx.add({ type: 'V', a: ctx.n(`OUT${i}`), b: ctx.n('GND'), v: 0.9, r: 2 }, `OUT${i}`);
    }
  },
});
const opto6 = ic({
  type: 'ic-opto-6pin', name: 'Optocoupler 4N35 (6-pin)', lines: ['4N35', 'VISHAY'],
  description: 'LED + phototransistor with base pin (pins: anode, cathode, NC, emitter, collector, base). Isolates two circuits.',
  pins: [['A', 'Anode'], ['K', 'Cathode'], ['NC', 'NC'], ['E', 'Emitter'], ['C', 'Collector'], ['B', 'Base']],
  variants: marks('4N35', '4N25', '4N33', 'CNY17'), defaults: { mark: '4N35' },
  sim(ctx) {
    ctx.add({ type: 'D', a: ctx.n('A'), b: ctx.n('K'), is: diodeIs(1.2, 0.02, 1.8), n: 1.8 }, 'LED');
    ctx.add({ type: 'R', a: ctx.n('C'), b: ctx.n('E'), r: ctx.vd('A', 'K') > 1.0 ? 120 : 1e9 }, 'CE');
  },
});
for (const d of [cd4051, cd4066, lm324, lm741, lm393, lm339, opDual, opto6]) {
  const mk = d.defaults.mark;
  d.build = (props) => dipModel(`${d.pins().length}|${props.mark || mk}`);
  d.value = (p) => p.mark || mk;
}

// Microcontroller chips and other DIP parts shown in 3D (programming them directly is not simulated).
const dip3d = (type, name, n, mark, description, pins) => ic({ type, name, simulated: false, description, pins: pins || Array.from({ length: n }, (_, i) => [`P${i + 1}`, `Pin ${i + 1}`]), lines: [mark] });
const DIP3D = [
  dip3d('ic-atmega328p', 'ATmega328P-PU microcontroller', 28, 'ATMEGA328P-PU', 'The Uno\'s chip in DIP-28 (for standalone "breadboard Arduino" builds). Shown in 3D; program it through an Uno board.'),
  dip3d('ic-attiny84', 'ATtiny84 microcontroller', 14, 'ATTINY84A-PU', '14-pin AVR with 11 I/O. Shown in 3D.'),
  dip3d('ic-24lc256', 'EEPROM 24LC256 (I2C, 32 KB)', 8, '24LC256', 'I2C serial EEPROM: A0–A2, VSS, SDA, SCL, WP, VCC. Shown in 3D.',
    [['A0', 'A0'], ['A1', 'A1'], ['A2', 'A2'], ['GND', 'VSS'], ['SDA', 'SDA'], ['SCL', 'SCL'], ['WP', 'WP'], ['VCC', 'VCC']]),
  dip3d('ic-ne556', 'NE556 dual timer', 14, 'NE556N', 'Two 555 timers in one package. Shown in 3D (RC timing needs transient simulation).'),
  dip3d('ic-moc3021', 'Triac optocoupler MOC3021', 6, 'MOC3021', 'Opto-isolated triac driver for switching mains loads with a triac. Shown in 3D.'),
  dip3d('ic-l293dd', 'Motor driver SN754410', 16, 'SN754410NE', 'Quad half-H driver (1 A), pin-compatible with the L293D. Shown in 3D.'),
];

// Their 3D model shows the part marking, so a different part number rebuilds it.
const withModelProps = (list) => { for (const d of list) if (d.variants && !d.update) d.modelProps = ['mark', 'pol', 'pch', 'vout', 'kind', 'imax', 'dar']; return list; };

// Extra part numbers (same package and pinout) and corrections from the semiconductor catalog.
const extend = (fam, more, drop, toProps) => {
  if (drop) fam.variants = fam.variants.filter((v) => !drop.includes(v.id));
  if (more) fam.variants.push(...V(more, toProps).filter((v) => !fam.variants.some((x) => x.id === v.id)));
};
extend(bjtEBC, BJT_MORE['bjt-to92-ebc'], null, bjtProps);
extend(bjtCBE, BJT_MORE['bjt-to92-cbe'], BJT_DROP['bjt-to92-cbe'], bjtProps);
extend(bjt220, BJT_MORE['bjt-to220-bce'], BJT_DROP['bjt-to220-bce'], bjtProps);
extend(fet220, FET_MORE['mosfet-to220-gds'], null, fetProps);
extend(fet92sgd, FET_MORE['mosfet-to92-sgd'], FET_DROP['mosfet-to92-sgd'], fetProps);
extend(fet92dgs, FET_MORE['mosfet-to92-dgs'], null, fetProps);
const regProps = ([mark, , vout, drop, imax]) => ({ mark, vout, drop, imax });
extend(reg78, REG_MORE['reg-78xx'], null, regProps);
extend(ld1117, REG_MORE['reg-ld1117'], null, regProps);
extend(reg78L, REG_MORE['reg-78lxx'], null, regProps);
extend(mcp1700, REG_MORE['reg-mcp1700'], null, regProps);

export const FAMILIES = {
  semis: withModelProps([bjtEBC, bjtCBE, bjt220, fet220, fet92sgd, fet92dgs, diodeFamily]),
  power: withModelProps([reg78, ld1117, reg78L, mcp1700]),
  ics: withModelProps([...LOGIC, cd4051, cd4066, lm324, opDual, lm741, lm393, lm339, uln2803, opto6, ...DIP3D]),
};
