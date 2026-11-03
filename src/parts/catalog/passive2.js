// More passive components: power / cement resistors, resistor networks, film / tantalum / mica / safety /
// super capacitors, trimmer capacitors, inductors and chokes, crystals and resonators, PTC fuses, varistors,
// NTC thermistors, rotary / panel / dual / trimmer potentiometers, and LDR part numbers. Values are
// properties (one component per package), like the resistor.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { diodeIs } from '../../circuit/mna.ts';
import { formatResistance } from '../resistor-code.js';
import { drawBands } from '../resistor.js';
import { P, INSERT, NICKEL, marking, memo } from './packages.js';

const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const group = (b, name) => { const g = new THREE.Group(); g.add(b.build({ name })); return g; };
const lead = (id, label, x, z = 0) => ({ id, label, x, y: 0, z, kind: 'lead' });
const E12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
const E6 = [1.0, 1.5, 2.2, 3.3, 4.7, 6.8];
const decades = (series, from, to) => { const out = []; for (let d = from; d <= to; d++) for (const m of series) out.push(+(m * 10 ** d).toPrecision(3)); return out; };
const fmtF = (f) => (f >= 1 ? `${f} F` : f >= 1e-6 ? `${+(f * 1e6).toPrecision(3)} µF` : f >= 1e-9 ? `${+(f * 1e9).toPrecision(3)} nF` : `${+(f * 1e12).toPrecision(3)} pF`);
const capCode = (f) => { const pf = Math.round(f * 1e12); if (pf < 100) return String(pf); const s = String(pf); return s.slice(0, 2) + (s.length - 2); };
const fmtH = (h) => (h >= 1e-3 ? `${+(h * 1e3).toPrecision(3)} mH` : `${+(h * 1e6).toPrecision(3)} µH`);
const fmtHz = (hz) => (hz >= 1e6 ? `${+(hz / 1e6).toPrecision(6)} MHz` : `${+(hz / 1e3).toPrecision(6)} kHz`);
const passive = (o) => { const pins = o.pins; return { category: 'Passives', simulated: true, leaded: true, insertDepth: INSERT, value: o.value || o.summary, ...o, pins: Array.isArray(pins) ? () => pins : pins }; };
const capWarn = (ctx, plus = '+', minus = '-') => {
  if (ctx.props.volts && Math.abs(ctx.vd(plus, minus)) > ctx.props.volts) ctx.warn('ov', `${ctx.name}: ${Math.abs(ctx.vd(plus, minus)).toFixed(1)} V is above its ${ctx.props.volts} V rating.`);
  if (ctx.props.polar && ctx.vd(minus, plus) > 0.5) ctx.warn('rev', `${ctx.name} is connected backwards; polarised capacitors can fail violently.`);
};

// =================================================================== power resistors
const POWER_W = [1, 2, 3, 5];
const powerRes = memo((key) => {
  const [ohms, w] = key.split('|').map(Number);
  const s = { 1: 1.35, 2: 1.75, 3: 2.1, 5: 2.6 }[w];
  const L = 6.4 * s * 1.15, r = 1.25 * s, y = r + 1.2;
  const b = new MeshBuilder();
  const tex = canvasTexture(16, 1024, (ctx, cw, ch) => drawBands(ctx, cw, ch, { ohms, tolerance: 5 }));
  b.add(new THREE.CapsuleGeometry(r, L - 2 * r, 8, 32).rotateZ(Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x8aa3b8, roughness: 0.5, clearcoat: 0.4 }), mat(0, y, 0));
  const g = group(b, 'pres');
  const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.005, r * 1.005, L - 2 * r, 32, 1, true).rotateZ(Math.PI / 2), new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.5, clearcoat: 0.4, transparent: true }));
  band.position.y = y;
  g.add(band);
  for (const d of [-1, 1]) g.add(new THREE.Mesh(leadGeometry([[d * L / 2, y, 0], [d * 4 * P, y, 0], [d * 4 * P, -INSERT, 0]], 0.4 + w * 0.04, 1.2), NICKEL));
  return g;
});
const cementRes = memo((key) => {
  const [ohms, w] = key.split('|').map(Number);
  const [L, H, D] = { 5: [22, 9.5, 9.5], 10: [48, 9.5, 9.5], 20: [60, 13, 13] }[w];
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(L, H, D, 2, 0.6), std(0xeeece6, 0.85), mat(0, H / 2 + 1.5, 0));
  const span = Math.ceil((L / 2 + 2) / P) * P;
  for (const d of [-1, 1]) b.add(leadGeometry([[d * L / 2, 3.2, 0], [d * span, 3.2, 0], [d * span, -INSERT, 0]], 0.45, 1.2), NICKEL);
  const g = group(b, 'cement');
  const lab = marking(L * 0.8, D * 0.7, [`${w}W ${formatResistance(ohms).replace(' ', '')}J`], { color: '#2b2d30' });
  lab.rotation.x = -Math.PI / 2; lab.position.y = H + 1.52;
  g.add(lab);
  return g;
});
const resSim = (ctx) => ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.props.ohms }, 'R');
const resVisual = (ctx) => { const i = ctx.current('R'), p = i * i * ctx.props.ohms; if (p > ctx.props.watts) ctx.warn('hot', `${ctx.name} is dissipating ${p.toFixed(2)} W, above its ${ctx.props.watts} W rating.`); };
const RESISTORS = [
  passive({
    type: 'resistor-power', name: 'Power resistor 1–5 W (metal oxide)', pins: [lead('1', 'Lead 1', -4 * P), lead('2', 'Lead 2', 4 * P)],
    description: 'Axial metal-oxide power resistor, 1 to 5 W (leads 8 holes apart). Set the value and the rating in Properties.',
    defaults: { ohms: 100, watts: 2 }, modelProps: ['ohms', 'watts'],
    inspector: [{ key: 'ohms', label: 'Resistance', type: 'resistance' }, { key: 'watts', label: 'Power rating', type: 'select', options: POWER_W.map((w) => ({ value: w, label: `${w} W` })) }],
    variants: decades(E12, 0, 5).flatMap((ohms) => POWER_W.map((watts) => ({ id: `MO${watts}W-${ohms}`, name: `${formatResistance(ohms)} ${watts} W power resistor`, props: { ohms, watts }, aliases: [`${formatResistance(ohms).replace(' ', '')} ${watts}w`] }))),
    variantsSearchOnly: true,
    roleLabels: { R: 'Across' }, sim: resSim, visual: resVisual,
    summary: (p) => `${formatResistance(p.ohms)} ${p.watts} W`,
    specs: (p) => ({ Resistance: formatResistance(p.ohms), Rating: `${p.watts} W`, Tolerance: '±5 %', Type: 'Metal oxide film', 'Lead spacing': '20.3 mm (8 holes)' }),
    build: (p) => powerRes(`${p.ohms}|${p.watts}`),
  }),
  passive({
    type: 'resistor-cement', name: 'Cement resistor 5–20 W', pins: [lead('1', 'Lead 1', -6 * P), lead('2', 'Lead 2', 6 * P)],
    description: 'Ceramic-encased wire-wound power resistor (5, 10 or 20 W): dummy loads, motor current limiting, discharge resistors.',
    defaults: { ohms: 10, watts: 5 }, modelProps: ['ohms', 'watts'],
    inspector: [{ key: 'ohms', label: 'Resistance', type: 'resistance' }, { key: 'watts', label: 'Power rating', type: 'select', options: [5, 10, 20].map((w) => ({ value: w, label: `${w} W` })) }],
    variants: [0.1, 0.22, 0.33, 0.47, 0.5, 1, 2.2, 3.3, 4.7, 5, 8.2, 10, 15, 22, 33, 47, 68, 100, 150, 220, 330, 470, 680, 1000, 2200, 4700, 10000].flatMap((ohms) => [5, 10, 20].map((watts) => ({ id: `CR${watts}W-${ohms}`, name: `${formatResistance(ohms)} ${watts} W cement resistor`, props: { ohms, watts } }))),
    variantsSearchOnly: true,
    roleLabels: { R: 'Across' }, sim: resSim, visual: resVisual,
    summary: (p) => `${formatResistance(p.ohms)} ${p.watts} W cement`,
    specs: (p) => ({ Resistance: formatResistance(p.ohms), Rating: `${p.watts} W`, Tolerance: '±5 %', Type: 'Wire-wound in ceramic', 'Lead spacing': '30.5 mm (12 holes)' }),
    build: (p) => cementRes(`${p.ohms}|${p.watts}`),
  }),
];
// SIP bussed resistor networks (pin 1 common).
const sipModel = memo((key) => {
  const [nS, ohmsS] = key.split('|');
  const n = Number(nS), len = n * P;
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(len, 5, 2.4, 2, 0.6), std(0xd8c27a, 0.55), mat(0, 1.2 + 2.5, 0));
  for (let i = 0; i < n; i++) b.add(leadGeometry([[(i - (n - 1) / 2) * P, 1.4, 0], [(i - (n - 1) / 2) * P, -INSERT, 0]], 0.25, 0.3), NICKEL);
  const g = group(b, 'sip');
  const code = (() => { const o = Number(ohmsS); const d = Math.floor(Math.log10(o)) - 1; return `A${String(Math.round(o / 10 ** d)).padStart(2, '0')}${d}`; })();
  const lab = marking(len - 1, 3.6, [code + 'J'], { color: '#2b2d30', dot: true });
  lab.position.set(0, 3.7, 1.22);
  g.add(lab);
  return g;
});
for (let n = 5; n <= 10; n++) {
  const pins = [...Array(n)].map((_, i) => lead(i === 0 ? 'C' : `${i + 1}`, i === 0 ? '1: Common (dot)' : `${i + 1}: Resistor ${i}`, (i - (n - 1) / 2) * P));
  RESISTORS.push(passive({
    type: `resistor-network-${n}`, name: `Resistor network SIP-${n} (bussed)`, pins,
    description: `${n - 1} equal resistors in one SIP-${n}, all tied to the common pin 1 (dot): pull-ups / pull-downs for a whole port in one part.`,
    defaults: { ohms: 10000 }, modelProps: ['ohms'],
    inspector: [{ key: 'ohms', label: 'Each resistor', type: 'select', options: [100, 220, 330, 470, 1000, 2200, 4700, 10000, 22000, 47000, 100000].map((v) => ({ value: v, label: formatResistance(v) })) }],
    variants: [100, 220, 330, 470, 1000, 2200, 4700, 10000, 22000, 47000, 100000].map((ohms) => ({ id: `A${n}-${ohms}`, name: `SIP-${n} network ${n - 1} × ${formatResistance(ohms)}`, props: { ohms } })),
    variantsSearchOnly: true,
    sim(ctx) { for (let i = 2; i <= n; i++) ctx.add({ type: 'R', a: ctx.n('C'), b: ctx.n(`${i}`), r: ctx.props.ohms }, `R${i}`); },
    summary: (p) => `SIP-${n} ${n - 1} × ${formatResistance(p.ohms)}`,
    build: (p) => sipModel(`${n}|${p.ohms}`),
  }));
}

// =================================================================== capacitors
const filmBox = memo((key) => {
  const [code, color, big] = key.split('|');
  const [W, H, D] = big === '1' ? [7.2, 13.5, 7.2] : [7.2, 9.5, 4.5];
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(W, H, D, 2, 0.5), std(Number(color), 0.4), mat(0, H / 2 + 0.4, 0));
  for (const d of [-1, 1]) b.add(leadGeometry([[d * P * 0.98, 0.5, 0], [d * P, -INSERT, 0]], 0.3, 0.3), NICKEL);
  const g = group(b, 'film');
  const lab = marking(W - 1, H * 0.55, code.split('/'), { color: '#e8e8e8', sub: '#cfd2d6' });
  lab.position.set(0, H / 2 + 0.6, D / 2 + 0.02);
  g.add(lab);
  return g;
});
const dipped = memo((key) => {
  const [code, color, kind] = key.split('|');
  const b = new MeshBuilder();
  const m = new THREE.MeshPhysicalMaterial({ color: Number(color), roughness: 0.35, clearcoat: 0.6 });
  if (kind === 'tant') b.add(new THREE.SphereGeometry(2.6, 28, 20).scale(1, 1.35, 0.7), m, mat(0, 5.4, 0));
  else if (kind === 'mica') b.add(new RoundedBoxGeometry(8, 7, 3, 3, 1.2), m, mat(0, 5.6, 0));
  else b.add(new RoundedBoxGeometry(6.5, 6.5, 3.2, 3, 1.4), m, mat(0, 5.4, 0));
  for (const d of [-1, 1]) b.add(leadGeometry([[d * 1.2, 2.6, 0], [d * P, 1.6, 0], [d * P, -INSERT, 0]], 0.25, 0.5), NICKEL);
  const g = group(b, 'dip');
  const lab = marking(kind === 'mica' ? 6.5 : 4.5, 3.2, code.split('/'), { color: kind === 'tant' ? '#f4e6b0' : '#1c1c1c', sub: kind === 'tant' ? '#e8d48a' : '#333' });
  lab.position.set(0, 5.6, kind === 'tant' ? 1.85 : kind === 'mica' ? 1.52 : 1.62);
  g.add(lab);
  return g;
});
const superCap = memo((key) => {
  const [code, kind] = key.split('|');
  const b = new MeshBuilder();
  if (kind === 'coin') {
    b.add(new THREE.CylinderGeometry(5.6, 5.6, 5.5, 40).rotateX(Math.PI / 2), std(0xc7cbd0, 0.25, 0.9), mat(0, 7.5, 0));
    for (const d of [-1, 1]) b.add(leadGeometry([[d * 2.5, 2.5, 0], [d * P * 2, 1.5, 0], [d * P * 2, -INSERT, 0]], 0.35, 0.6), NICKEL);
  } else {
    const r = Number(kind);
    b.add(new THREE.CylinderGeometry(r, r, r * 2.6, 40), std(0x2a5fbf, 0.35), mat(0, r * 1.3 + 0.5, 0));
    b.add(new THREE.CylinderGeometry(r * 0.98, r * 0.98, 0.2, 40), std(0xc7cbd0, 0.3, 0.9), mat(0, r * 2.6 + 0.6, 0));
    for (const d of [-1, 1]) b.add(leadGeometry([[d * 1.2, 0.6, 0], [d * P, 0.2, 0], [d * P, -INSERT, 0]], 0.3, 0.3), NICKEL);
  }
  const g = group(b, 'supercap');
  void code;
  return g;
});
const trimCap = memo(() => {
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(2.9, 2.9, 2.6, 32), std(0x2f9a52, 0.5), mat(0, 2.3, 0));
  b.add(new THREE.CylinderGeometry(1.4, 1.4, 0.6, 24), std(0xd8dade, 0.3, 0.8), mat(0, 3.9, 0));
  b.box(2.2, 0.3, 0.45, std(0x111111), mat(0, 4.25, 0));
  for (const x of [-P, P]) b.add(leadGeometry([[x * 0.7, 1, 0], [x, 0.5, 0], [x, -INSERT, 0]], 0.3, 0.3), NICKEL);
  return group(b, 'trimcap');
});
const CAP_FILM = decades(E6, -9, -6).filter((f) => f <= 1e-6);
const CAPS = [
  passive({
    type: 'cap-film', name: 'Film capacitor (box, MKT / WIMA)', pins: [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
    description: 'Polyester / polypropylene box film capacitor (5 mm pitch): stable, low-loss values for audio filters, timing and snubbers.',
    defaults: { f: 1e-7, volts: 63 }, modelProps: ['f', 'volts'],
    inspector: [{ key: 'f', label: 'Capacitance', type: 'select', options: CAP_FILM.map((f) => ({ value: f, label: `${fmtF(f)} (${capCode(f)})` })) }, { key: 'volts', label: 'Voltage', type: 'select', options: [63, 100, 250, 400, 630].map((v) => ({ value: v, label: `${v} V` })) }],
    variants: CAP_FILM.flatMap((f) => [63, 100, 250, 400].map((volts) => ({ id: `MKT-${capCode(f)}-${volts}`, name: `${fmtF(f)} ${volts} V film capacitor`, props: { f, volts }, aliases: [capCode(f), fmtF(f).replace(' ', '')] }))),
    variantsSearchOnly: true, visual: (ctx) => capWarn(ctx, '1', '2'),
    summary: (p) => `${fmtF(p.f)} ${p.volts} V film`,
    specs: (p) => ({ Capacitance: `${fmtF(p.f)} (code ${capCode(p.f)})`, Voltage: `${p.volts} V DC`, Dielectric: 'Polyester (MKT)', Pitch: '5.08 mm' }),
    build: (p) => filmBox(`${capCode(p.f)}/${p.volts}V|0xd43a2c|${p.f > 4.7e-7 || p.volts > 250 ? 1 : 0}`),
  }),
  passive({
    type: 'cap-mylar', name: 'Mylar capacitor (green cap, 2A…J)', pins: [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
    description: 'Dipped polyester "green cap" marked like 2A104J (100 V, 100 nF, ±5 %): the classic audio / timing capacitor.',
    defaults: { f: 1e-7, volts: 100 }, modelProps: ['f'],
    inspector: [{ key: 'f', label: 'Capacitance', type: 'select', options: CAP_FILM.filter((f) => f <= 4.7e-7).map((f) => ({ value: f, label: `${fmtF(f)} (2A${capCode(f)}J)` })) }],
    variants: CAP_FILM.filter((f) => f <= 4.7e-7).map((f) => ({ id: `2A${capCode(f)}J`, name: `2A${capCode(f)}J mylar ${fmtF(f)}`, props: { f, volts: 100 } })),
    variantsSearchOnly: true, visual: (ctx) => capWarn(ctx, '1', '2'),
    summary: (p) => `${fmtF(p.f)} mylar (2A${capCode(p.f)}J)`,
    build: (p) => dipped(`2A${capCode(p.f)}J|0x2f7d3e|mylar`),
  }),
  passive({
    type: 'cap-tantalum', name: 'Tantalum capacitor (dipped)', pins: [lead('+', 'Positive (+, longer)', -P), lead('-', 'Negative (−)', P)],
    description: 'Dipped tantalum bead capacitor: small, low-ESR decoupling. Polarised (+ marked); never reverse or over-volt it.',
    defaults: { f: 1e-5, volts: 16, polar: 1 }, modelProps: ['f', 'volts'],
    inspector: [{ key: 'f', label: 'Capacitance', type: 'select', options: decades(E6, -7, -4).filter((f) => f <= 2.2e-4).map((f) => ({ value: f, label: fmtF(f) })) }, { key: 'volts', label: 'Voltage', type: 'select', options: [6.3, 10, 16, 25, 35, 50].map((v) => ({ value: v, label: `${v} V` })) }],
    variants: decades(E6, -7, -4).filter((f) => f <= 1e-4).flatMap((f) => [10, 16, 25, 35].map((volts) => ({ id: `TA-${capCode(f)}-${volts}`, name: `${fmtF(f)} ${volts} V tantalum`, props: { f, volts, polar: 1 } }))),
    variantsSearchOnly: true, visual: (ctx) => capWarn(ctx),
    summary: (p) => `${fmtF(p.f)} ${p.volts} V tantalum`,
    build: (p) => dipped(`${capCode(p.f * 1e6 >= 1 ? p.f : p.f)}/${p.volts}V +|0xd9a326|tant`),
  }),
  passive({
    type: 'cap-mica', name: 'Silver mica capacitor', pins: [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
    description: 'Silver mica capacitor: very stable small values for RF oscillators and filters.',
    defaults: { f: 1e-10, volts: 500 }, modelProps: ['f'],
    inspector: [{ key: 'f', label: 'Capacitance', type: 'select', options: decades(E12, -12, -10).filter((f) => f >= 1e-12 && f <= 1e-9).map((f) => ({ value: f, label: fmtF(f) })) }],
    variants: decades(E12, -12, -10).filter((f) => f >= 1e-12 && f <= 1e-9).map((f) => ({ id: `SM-${capCode(f)}`, name: `${fmtF(f)} silver mica`, props: { f, volts: 500 } })),
    variantsSearchOnly: true,
    summary: (p) => `${fmtF(p.f)} silver mica`,
    build: (p) => dipped(`${fmtF(p.f).replace(' ', '')}|0x8a4a2a|mica`),
  }),
  passive({
    type: 'cap-x2', name: 'X2 safety capacitor (275 VAC)', pins: [lead('1', 'Lead 1', -2 * P), lead('2', 'Lead 2', 2 * P)],
    description: 'Mains-rated X2 film capacitor (across the line): EMI filters and capacitive-dropper supplies.',
    defaults: { f: 1e-7 }, modelProps: ['f'],
    inspector: [{ key: 'f', label: 'Capacitance', type: 'select', options: [1e-8, 2.2e-8, 4.7e-8, 1e-7, 2.2e-7, 3.3e-7, 4.7e-7, 6.8e-7, 1e-6, 2.2e-6].map((f) => ({ value: f, label: fmtF(f) })) }],
    variants: [1e-8, 2.2e-8, 4.7e-8, 1e-7, 2.2e-7, 3.3e-7, 4.7e-7, 6.8e-7, 1e-6, 2.2e-6].map((f) => ({ id: `X2-${capCode(f)}`, name: `X2 ${fmtF(f)} 275 VAC`, props: { f } })),
    variantsSearchOnly: true,
    summary: (p) => `X2 ${fmtF(p.f)}`,
    build: (p) => filmBox(`X2 ${capCode(p.f)}K/275VAC|0xd6c63a|1`),
  }),
  passive({
    type: 'supercap-coin', name: 'Supercapacitor 5.5 V (coin)', pins: [lead('+', 'Positive (+)', -2 * P), lead('-', 'Negative (−)', 2 * P)],
    description: 'Coin-type supercapacitor (0.1–1.5 F, 5.5 V): RTC and memory backup instead of a battery.',
    defaults: { f: 1, volts: 5.5, polar: 1 }, modelProps: [],
    inspector: [{ key: 'f', label: 'Capacitance', type: 'select', options: [0.047, 0.1, 0.22, 0.33, 0.47, 1, 1.5].map((f) => ({ value: f, label: `${f} F` })) }],
    variants: [0.047, 0.1, 0.22, 0.33, 0.47, 1, 1.5].map((f) => ({ id: `SC5V5-${f}`, name: `${f} F 5.5 V supercapacitor`, props: { f, volts: 5.5, polar: 1 } })),
    variantsSearchOnly: true, visual: (ctx) => capWarn(ctx),
    summary: (p) => `${p.f} F 5.5 V supercap`, build: () => superCap('c|coin'),
  }),
  passive({
    type: 'supercap-2v7', name: 'Supercapacitor 2.7 V (cylinder)', pins: [lead('+', 'Positive (+)', -P), lead('-', 'Negative (−)', P)],
    description: 'EDLC supercapacitor (1–100 F, 2.7 V per cell): energy storage, solar buffering. Put cells in series (with balancing) for higher voltages.',
    defaults: { f: 10, volts: 2.7, polar: 1, size: 5 }, modelProps: ['size'],
    inspector: [{ key: 'f', label: 'Capacitance', type: 'select', options: [1, 2.2, 3.3, 5, 10, 22, 47, 100].map((f) => ({ value: f, label: `${f} F` })) }],
    variants: [[1, 2.5], [2.2, 3], [3.3, 4], [5, 4], [10, 5], [22, 6.3], [47, 8], [100, 11]].map(([f, size]) => ({ id: `SC2V7-${f}`, name: `${f} F 2.7 V supercapacitor`, props: { f, volts: 2.7, polar: 1, size } })),
    visual: (ctx) => capWarn(ctx),
    summary: (p) => `${p.f} F 2.7 V supercap`, build: (p) => superCap(`c|${p.size}`),
  }),
  passive({
    type: 'cap-trimmer', name: 'Trimmer capacitor', pins: [lead('1', 'Rotor', -P), lead('2', 'Stator', P)],
    description: 'Adjustable ceramic trimmer capacitor for tuning oscillators and RF circuits.',
    defaults: { range: '5–30 pF' }, modelProps: [],
    variants: ['2–6 pF', '3–10 pF', '5–20 pF', '5–30 pF', '10–60 pF', '20–100 pF'].map((range) => ({ id: `TC-${range}`, name: `Trimmer capacitor ${range}`, props: { range } })),
    summary: (p) => `Trimmer ${p.range}`, build: () => trimCap('t'),
  }),
];

// =================================================================== inductors
const drumModel = memo((key) => {
  const [code, size] = key.split('|');
  const r = Number(size);
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(r, r, 1.0, 32), std(0x2a2b2e, 0.6), mat(0, 0.9, 0));
  b.add(new THREE.CylinderGeometry(r * 0.78, r * 0.78, r * 1.4, 32), std(0xb5673a, 0.35, 0.6), mat(0, 1.4 + r * 0.7, 0));
  b.add(new THREE.CylinderGeometry(r, r, 1.0, 32), std(0x2a2b2e, 0.6), mat(0, 1.4 + r * 1.4 + 0.5, 0));
  for (const d of [-1, 1]) b.add(leadGeometry([[d * r * 0.5, 0.5, 0], [d * P, 0.3, 0], [d * P, -INSERT, 0]], 0.3, 0.3), NICKEL);
  const g = group(b, 'drum');
  const lab = marking(r * 1.5, r * 1.5, [code]);
  lab.rotation.x = -Math.PI / 2; lab.position.y = 1.4 + r * 1.4 + 1.02;
  g.add(lab);
  return g;
});
const toroidModel = memo((key) => {
  const [size] = key.split('|');
  const R = Number(size);
  const b = new MeshBuilder();
  b.add(new THREE.TorusGeometry(R, R * 0.38, 18, 48), std(0x3a6b3a, 0.4), mat(0, R * 1.4 + 1, 0, 0, 0, 0));
  b.add(new THREE.TorusGeometry(R, R * 0.43, 10, 120, Math.PI * 1.7), std(0xb5673a, 0.35, 0.7), mat(0, R * 1.4 + 1, 0));
  for (const d of [-1, 1]) b.add(leadGeometry([[d * R * 0.4, R * 0.4, 0], [d * 2 * P, 0.5, 0], [d * 2 * P, -INSERT, 0]], 0.35, 0.5), NICKEL);
  return group(b, 'toroid');
});
const chokeModel = memo(() => {
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(12, 3, 9, 2, 0.4), std(0x1d1e20, 0.6), mat(0, 1.5, 0));
  b.add(new THREE.TorusGeometry(4.3, 1.6, 14, 40), std(0x2c2d30, 0.5), mat(0, 8, 0));
  b.add(new THREE.TorusGeometry(4.3, 1.9, 8, 90, Math.PI * 0.8), std(0xb5673a, 0.35, 0.7), mat(0, 8, 0));
  b.add(new THREE.TorusGeometry(4.3, 1.9, 8, 90, Math.PI * 0.8), std(0xb5673a, 0.35, 0.7), mat(0, 8, 0, 0, 0, Math.PI));
  for (const [x, z] of [[-2 * P, -1.5 * P], [2 * P, -1.5 * P], [-2 * P, 1.5 * P], [2 * P, 1.5 * P]]) b.add(leadGeometry([[x, 0.3, z], [x, -INSERT, z]], 0.35), NICKEL);
  return group(b, 'choke');
});
const indSim = (ctx) => ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: Math.max(0.01, ctx.props.dcr) }, 'L');
const INDUCTORS = [
  passive({
    type: 'inductor-radial', name: 'Inductor (radial drum core)', pins: [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
    description: 'Radial ferrite drum-core power inductor: buck / boost converters and LC filters. At DC it is just its winding resistance.',
    defaults: { h: 1e-4, dcr: 0.3, size: 4 }, modelProps: ['h', 'size'],
    variants: decades(E6, -6, -3).filter((h) => h <= 4.7e-3).map((h) => { const size = h < 2.2e-5 ? 3 : h < 2.2e-4 ? 4 : 5; return { id: `L-${h}`, name: `${fmtH(h)} radial inductor`, props: { h, dcr: +(0.02 + h * 3000).toFixed(2), size } }; }),
    roleLabels: { L: 'Winding' }, sim: indSim,
    summary: (p) => `${fmtH(p.h)} inductor`,
    specs: (p) => ({ Inductance: fmtH(p.h), 'DC resistance': `${p.dcr} Ω`, Core: 'Ferrite drum' }),
    build: (p) => drumModel(`${(p.h * 1e6 >= 1 ? Math.round(p.h * 1e6) : p.h * 1e6)}µH|${p.size}`),
  }),
  passive({
    type: 'inductor-toroid', name: 'Toroidal inductor', pins: [lead('1', 'Lead 1', -2 * P), lead('2', 'Lead 2', 2 * P)],
    description: 'Copper winding on a ferrite / iron-powder toroid: high-current switching regulators (LM2596 33 µH, 47 µH …).',
    defaults: { h: 3.3e-5, dcr: 0.05, size: 6 }, modelProps: ['size'],
    variants: [[1e-5, 0.02, 5], [2.2e-5, 0.03, 5], [3.3e-5, 0.04, 6], [4.7e-5, 0.05, 6], [6.8e-5, 0.07, 7], [1e-4, 0.1, 7], [2.2e-4, 0.15, 8], [4.7e-4, 0.3, 9], [1e-3, 0.6, 10]]
      .map(([h, dcr, size]) => ({ id: `T-${h}`, name: `${fmtH(h)} toroid inductor`, props: { h, dcr, size } })),
    roleLabels: { L: 'Winding' }, sim: indSim,
    summary: (p) => `${fmtH(p.h)} toroid`, build: (p) => toroidModel(String(p.size)),
  }),
  passive({
    type: 'choke-common-mode', name: 'Common-mode choke (4-pin)', pins: [lead('1', 'Winding A in', -2 * P, 1.5 * P), lead('2', 'Winding A out', 2 * P, 1.5 * P), lead('3', 'Winding B in', -2 * P, -1.5 * P), lead('4', 'Winding B out', 2 * P, -1.5 * P)],
    description: 'Two windings on one toroid: blocks common-mode noise on power and data lines while passing the normal current.',
    defaults: { h: 1e-2, dcr: 0.1 }, modelProps: [],
    variants: [[1e-3, 0.05, '1 mH 3 A'], [4.7e-3, 0.08, '4.7 mH 2 A'], [1e-2, 0.1, '10 mH 1.5 A'], [2e-2, 0.2, '20 mH 1 A']].map(([h, dcr, n]) => ({ id: `CMC-${h}`, name: `Common-mode choke ${n}`, props: { h, dcr } })),
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.props.dcr }, 'LA'); ctx.add({ type: 'R', a: ctx.n('3'), b: ctx.n('4'), r: ctx.props.dcr }, 'LB'); },
    summary: (p) => `${fmtH(p.h)} common-mode choke`, build: () => chokeModel('c'),
  }),
];

// =================================================================== crystals, resonators
const hc49 = memo((key) => {
  const [label, kind] = key.split('|');
  const b = new MeshBuilder();
  if (kind === 'watch') {
    b.add(new THREE.CylinderGeometry(1.55, 1.55, 6.2, 24).rotateZ(Math.PI / 2), std(0xc7cbd0, 0.25, 0.9), mat(0, 1.8, -2));
    for (const d of [-1, 1]) b.add(leadGeometry([[d * 0.6, 1.8, 1.1], [d * 0.6, 1.8, 2.2], [d * 1.27, 1.2, 2.5], [d * 1.27, -INSERT, 2.5]], 0.15, 0.3), NICKEL);
  } else if (kind === 'res') {
    b.add(new RoundedBoxGeometry(7.5, 6, 3, 2, 1.2), std(0x3a6bc8, 0.4), mat(0, 4.6, 0));
    for (const x of [-P, 0, P]) b.add(leadGeometry([[x * 0.8, 1.6, 0], [x, 1, 0], [x, -INSERT, 0]], 0.25, 0.3), NICKEL);
  } else {
    b.add(new RoundedBoxGeometry(11, 3.6, 4.6, 3, 1.6), std(0xc9cdd2, 0.38, 0.8), mat(0, 2.3, 0));
    b.add(new RoundedBoxGeometry(11.6, 0.6, 5.0, 2, 0.6), std(0xc4c8cc, 0.25, 0.95), mat(0, 0.6, 0));
    for (const d of [-1, 1]) b.add(leadGeometry([[d * 2.44, 0.4, 0], [d * 2.44, -INSERT, 0]], 0.22, 0.3), NICKEL);
  }
  const g = group(b, 'xtal');
  if (kind !== 'watch') {
    const lab = marking(kind === 'res' ? 6 : 9.5, kind === 'res' ? 4 : 3, [label], { color: kind === 'res' ? '#e8e8e8' : '#3b3d41' });
    if (kind === 'res') lab.position.set(0, 4.6, 1.52); else { lab.rotation.x = -Math.PI / 2; lab.position.y = 4.12; }
    g.add(lab);
  }
  return g;
});
const XTAL_F = [1e6, 1.8432e6, 2e6, 3.579545e6, 3.6864e6, 4e6, 4.194304e6, 4.9152e6, 6e6, 7.3728e6, 8e6, 10e6, 11.0592e6, 12e6, 13.56e6, 14.31818e6, 16e6, 18.432e6, 20e6, 22.1184e6, 24e6, 25e6, 26e6, 27e6, 32e6, 40e6];
const XTALS = [
  passive({
    type: 'crystal-hc49', name: 'Quartz crystal HC-49/S', pins: [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)], simulated: false,
    description: 'Quartz crystal in the low-profile HC-49/S can: the clock reference for microcontrollers (two 22 pF caps to GND). Pick the frequency in Properties.',
    defaults: { hz: 16e6 }, modelProps: ['hz'],
    variants: XTAL_F.map((hz) => ({ id: `HC49S-${hz}`, name: `${fmtHz(hz)} crystal (HC-49/S)`, props: { hz }, aliases: [`${hz / 1e6}mhz`] })),
    summary: (p) => `${fmtHz(p.hz)} crystal`, specs: (p) => ({ Frequency: fmtHz(p.hz), Load: '18–20 pF', Tolerance: '±20 ppm', Package: 'HC-49/S' }),
    build: (p) => hc49(`${(p.hz / 1e6).toFixed(3)}|hc49`),   // printed like the can: 16.000
  }),
  passive({
    type: 'crystal-32k', name: 'Watch crystal 32.768 kHz', pins: [lead('1', 'Lead 1', -1.27, 2.5), lead('2', 'Lead 2', 1.27, 2.5)], simulated: false,
    description: 'Tiny cylindrical tuning-fork crystal (3 × 8 mm) for real-time clocks (DS1307, PCF8563) and low-power timers.',
    defaults: { hz: 32768 }, summary: () => '32.768 kHz crystal', build: () => hc49('32.768|watch'),
  }),
  passive({
    type: 'resonator-3pin', name: 'Ceramic resonator (3-pin)', pins: [lead('1', 'Osc 1', -P), lead('G', 'GND (middle)', 0), lead('2', 'Osc 2', P)], simulated: false,
    description: 'Ceramic resonator with built-in load capacitors: a cheaper, less precise clock than a crystal (middle pin to GND).',
    defaults: { hz: 16e6 }, modelProps: ['hz'],
    variants: [4e6, 8e6, 10e6, 12e6, 16e6, 20e6].map((hz) => ({ id: `CSTCE-${hz}`, name: `${fmtHz(hz)} ceramic resonator`, props: { hz } })),
    summary: (p) => `${fmtHz(p.hz)} resonator`, build: (p) => hc49(`${p.hz / 1e6}MHz|res`),
  }),
];

// =================================================================== protection
const discModel = memo((key) => {
  const [label, color, size] = key.split('|');
  const r = Number(size);
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(r, r, 3.4, 40).rotateX(Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: Number(color), roughness: 0.4, clearcoat: 0.5 }), mat(0, r + 3, 0));
  const span = Math.max(P, Math.round(r * 0.7 / P) * P);
  for (const d of [-1, 1]) b.add(leadGeometry([[d * r * 0.35, 3.5, 0], [d * span, 2, 0], [d * span, -INSERT, 0]], 0.3 + r * 0.02, 0.6), NICKEL);
  const g = group(b, 'disc');
  const lab = marking(r * 1.5, r * 0.9, label.split('/'), { color: '#f0f0f0', sub: '#d0d0d0' });
  lab.position.set(0, r + 3, 1.72);
  g.add(lab);
  return g;
});
const PROTECT = [
  passive({
    type: 'ptc-fuse', name: 'Resettable fuse (PTC polyfuse)', pins: [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
    description: 'Polymer PTC fuse: passes its hold current, trips to high resistance on overload and resets when cool. Protects USB ports and battery packs.',
    defaults: { hold: 0.5, trip: 1, r: 0.3 }, modelProps: ['hold'],
    variants: [[0.1, 0.2, 2.5], [0.2, 0.4, 1.2], [0.3, 0.6, 0.8], [0.5, 1, 0.3], [0.75, 1.5, 0.2], [1.1, 2.2, 0.12], [1.6, 3.2, 0.07], [2.5, 5, 0.04], [3, 6, 0.03], [5, 10, 0.015]]
      .map(([hold, trip, r]) => ({ id: `RXEF${String(hold * 100).padStart(3, '0')}`, name: `RXEF${String(hold * 100).padStart(3, '0')} PTC fuse (hold ${hold} A)`, props: { hold, trip, r } })),
    roleLabels: { F: 'Fuse' },
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.state.tripped ? 200 : ctx.props.r }, 'F'); },
    visual(ctx) {
      const i = Math.abs(ctx.current('F'));
      if (!ctx.state.tripped && i > ctx.props.trip) { ctx.state.tripped = 1; ctx.warn('trip', `${ctx.name} tripped at ${i.toFixed(2)} A (hold ${ctx.props.hold} A). It resets when the overload is removed.`); ctx.sim.invalidate(); }
      else if (ctx.state.tripped && i * 200 < 1) { ctx.state.tripped = 0; ctx.sim.invalidate(); }
    },
    info: (ctx) => (ctx.state.tripped ? 'TRIPPED (high resistance)' : `Conducting, hold ${ctx.props.hold} A`),
    summary: (p) => `PTC fuse ${p.hold} A`, build: (p) => discModel(`${p.hold * 100 | 0}|0xd8b13a|${3.5 + p.hold}`),
  }),
  passive({
    type: 'varistor', name: 'Varistor (MOV)', pins: [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
    description: 'Metal-oxide varistor: clamps mains surges (e.g. 14D471K for 230 VAC). It conducts sharply above its varistor voltage in either direction.',
    defaults: { vv: 470, size: 14 }, modelProps: ['vv', 'size'],
    variants: [7, 10, 14, 20].flatMap((size) => ['180', '220', '330', '470', '680', '820', '101', '181', '221', '271', '391', '431', '471', '561', '681'].map((code) => {
      const v = Number(code.slice(0, 2)) * 10 ** Number(code[2]);   // EIA code: two digits and a power of ten (471 = 470 V)
      return { id: `${size}D${code}K`, name: `${size}D${code}K varistor (${v} V)`, props: { vv: v, size } };
    })),
    variantsSearchOnly: false,
    roleLabels: { Z: 'Clamp' },
    sim(ctx) {
      const vv = ctx.props.vv;
      for (const [a, b, r] of [['1', '2', 'Z'], ['2', '1', 'Zr']]) {
        const x = ctx.internal(r);
        ctx.add({ type: 'D', a: ctx.n(a), b: x, is: diodeIs(0.65, 0.01, 3), n: 3 }, r);
        ctx.add({ type: 'V', a: x, b: ctx.n(b), v: vv - 0.65, r: 2 }, `${r}v`);
      }
    },
    summary: (p) => `MOV ${p.vv} V (${p.size} mm)`, build: (p) => discModel(`${p.size}D/${p.vv}V|0x2f62c4|${p.size / 2}`),
  }),
  passive({
    type: 'ntc-mf52', name: 'NTC thermistor MF52', pins: [lead('1', 'Lead 1', -1.27), lead('2', 'Lead 2', 1.27)],
    description: 'Epoxy-bead NTC thermistor: resistance falls as it warms (R25 and B value from the part number). Read it in a divider and use the B-parameter equation.',
    defaults: { r25: 10000, beta: 3950, celsius: 25 }, modelProps: [],
    inspector: [{ key: 'celsius', label: 'Temperature (°C)', type: 'range', min: -40, max: 150, step: 0.5 }],
    variants: [[1000, 3470], [2000, 3500], [3300, 3600], [4700, 3700], [5000, 3950], [10000, 3950], [10000, 3435], [20000, 3950], [47000, 4050], [50000, 3950], [100000, 3950], [100000, 4250]]
      .map(([r25, beta]) => ({ id: `MF52-${r25}-${beta}`, name: `MF52 NTC ${formatResistance(r25)} B${beta}`, props: { r25, beta, celsius: 25 } })),
    roleLabels: { R: 'NTC' },
    sim(ctx) { const T = ctx.props.celsius + 273.15; ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.props.r25 * Math.exp(ctx.props.beta * (1 / T - 1 / 298.15)) }, 'R'); },
    info: (ctx) => `${ctx.props.celsius} °C → ${formatResistance(ctx.props.r25 * Math.exp(ctx.props.beta * (1 / (ctx.props.celsius + 273.15) - 1 / 298.15)))}`,
    summary: (p) => `NTC ${formatResistance(p.r25)} at ${p.celsius} °C`,
    build: () => memo(() => {
      const b = new MeshBuilder();
      b.add(new THREE.SphereGeometry(1.4, 24, 16).scale(1, 1.3, 0.8), std(0x1d1e20, 0.4), mat(0, 9, 0));
      for (const d of [-1, 1]) b.add(leadGeometry([[d * 0.4, 8, 0], [d * 0.6, 4, 0], [d * 1.27, 1, 0], [d * 1.27, -INSERT, 0]], 0.18, 0.5), std(0xc7cbd0, 0.3, 0.9));
      return group(b, 'ntc');
    })('n'),
  }),
  passive({
    type: 'ntc-inrush', name: 'Inrush current limiter (NTC 5D-9 …)', pins: [lead('1', 'Lead 1', -P), lead('2', 'Lead 2', P)],
    description: 'Power NTC disc: high resistance when cold limits the switch-on surge of a power supply, then drops as it heats.',
    defaults: { r: 5, size: 9 }, modelProps: ['r', 'size'],
    variants: [[5, 9], [10, 9], [2.5, 13], [5, 13], [10, 13], [5, 20], [8, 20]].map(([r, size]) => ({ id: `${r}D-${size}`, name: `${r}D-${size} inrush NTC (${r} Ω, ${size} mm)`, props: { r, size } })),
    sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.props.r }, 'R'); },
    summary: (p) => `${p.r}D-${p.size} NTC`, build: (p) => discModel(`${p.r}D-${p.size}|0x1d1e20|${p.size / 2}`),
  }),
];

// =================================================================== potentiometers
const TAPER = { B: (p) => p, A: (p) => (10 ** (2 * p) - 1) / 99, C: (p) => 1 - (10 ** (2 * (1 - p)) - 1) / 99 };
const potSim = (ctx, a = '1', w = 'W', c = '3', suffix = '') => {
  const f = Math.min(1, Math.max(0, TAPER[ctx.props.taper || 'B'](Math.min(1, Math.max(0, ctx.props.position)))));
  ctx.add({ type: 'R', a: ctx.n(a), b: ctx.n(w), r: ctx.props.ohms * f + 0.5 }, `R1${suffix}`);
  ctx.add({ type: 'R', a: ctx.n(w), b: ctx.n(c), r: ctx.props.ohms * (1 - f) + 0.5 }, `R2${suffix}`);
};
const POT_OHMS = [100, 500, 1000, 2000, 5000, 10000, 20000, 25000, 50000, 100000, 250000, 500000, 1000000];
const potModel = (kind) => memo((key) => {
  const b = new MeshBuilder();
  const knob = new THREE.Group();
  if (kind === 'rv16' || kind === 'rv24' || kind === 'dual') {
    const R = kind === 'rv24' ? 12 : 8.2, depth = kind === 'dual' ? 12 : 6;
    b.add(new THREE.CylinderGeometry(R, R, depth, 40).rotateX(Math.PI / 2), std(0xc7cbd0, 0.3, 0.85), mat(0, R + 1.5, 0));
    b.add(new THREE.CylinderGeometry(3.5, 3.5, 7, 32).rotateX(Math.PI / 2), std(0xbfc3c8, 0.3, 0.85), mat(0, R + 1.5, -depth / 2 - 3.5));
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 15, 24).rotateX(Math.PI / 2), std(0xc9cdd2, 0.25, 0.9));
    shaft.position.z = -7.5;
    const flat = new THREE.Mesh(new THREE.BoxGeometry(0.8, 6, 15), std(0x111111, 0.6));
    flat.position.set(0, 0, -7.5);
    knob.add(shaft, flat);
    knob.position.set(0, R + 1.5, -depth / 2 - 7);
    knob.userData.axis = 'z';
    const rows = kind === 'dual' ? [P * 1.5, -P * 1.5] : [0];
    for (const z of rows) for (const x of [-2 * P, 0, 2 * P]) b.add(leadGeometry([[x, 2, z + depth / 2 - 1], [x, 0.4, z], [x, -INSERT, z]], 0.4, 0.5), NICKEL);
  } else if (kind === 'rv09') {
    b.add(new RoundedBoxGeometry(9.6, 10, 5, 2, 0.6), std(0x2a5fbf, 0.45), mat(0, 6, 0));
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 2.4, 32).rotateX(Math.PI / 2), std(0x1d1e20, 0.6));
    knob.add(wheel);
    knob.position.set(0, 9, -3.6);
    knob.userData.axis = 'z';
    for (const x of [-P, 0, P]) b.add(leadGeometry([[x, 1, 0], [x, -INSERT, 0]], 0.35), NICKEL);
  } else if (kind === '3362') {
    b.add(new RoundedBoxGeometry(6.8, 6.8, 4.8, 2, 0.5), std(0x2a5fbf, 0.45), mat(0, 3.9, 0));
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.8, 24), std(0xd9b45a, 0.3, 0.8));
    const slot = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.3, 0.4), std(0x111111));
    slot.position.y = 0.45;
    knob.add(screw, slot);
    knob.position.set(0, 7.7, 0);
    for (const x of [-P, 0, P]) b.add(leadGeometry([[x, 1, x ? 0 : P], [x, -INSERT, x ? 0 : P]], 0.3), NICKEL);
  } else {
    b.add(new THREE.CylinderGeometry(3.3, 3.3, 1, 32), std(0xf0ece2, 0.5), mat(0, 2.5, 0));
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 1.6, 32), std(0xf0ece2, 0.5));
    const slot = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.3, 0.6), std(0x111111));
    slot.position.y = 0.85;
    knob.add(rotor, slot);
    knob.position.set(0, 3.8, 0);
    for (const x of [-P, 0, P]) b.add(leadGeometry([[x * 0.8, 2, x ? -1 : 1.5], [x, 0.3, x ? 0 : P], [x, -INSERT, x ? 0 : P]], 0.3, 0.4), NICKEL);
  }
  const g = group(b, 'pot');
  knob.name = 'knob';
  g.add(knob);
  void key;
  return g;
});
const potModels = { rv16: potModel('rv16'), rv24: potModel('rv24'), dual: potModel('dual'), rv09: potModel('rv09'), 3362: potModel('3362'), rm065: potModel('rm065') };
const potUpdate = (g, p) => {
  const knob = g.getObjectByName('knob');
  if (!knob) return;
  const a = -(p.position - 0.5) * 1.5 * Math.PI;
  if (knob.userData.axis === 'z') knob.rotation.z = a; else knob.rotation.y = a;
};
function potFamily(type, name, kind, description, pins, ohmsList, extra = {}) {
  return passive({
    type, name, description, pins, interact: 'knob',
    defaults: { ohms: 10000, position: 0.5, taper: 'B' }, modelProps: [],
    inspector: [
      { key: 'ohms', label: 'Resistance', type: 'select', options: ohmsList.map((v) => ({ value: v, label: formatResistance(v) })) },
      ...(extra.noTaper ? [] : [{ key: 'taper', label: 'Taper', type: 'select', options: [{ value: 'B', label: 'B — linear' }, { value: 'A', label: 'A — logarithmic (audio)' }, { value: 'C', label: 'C — reverse log' }] }]),
      { key: 'position', label: 'Position', type: 'range', min: 0, max: 1, step: 0.01 },
    ],
    variants: ohmsList.flatMap((ohms) => (extra.noTaper ? ['B'] : ['B', 'A']).map((taper) => ({ id: `${type}-${taper}${ohms}`, name: `${name.split(' (')[0]} ${taper}${formatResistance(ohms).replace(/\s|Ω/g, '').toUpperCase()}`, props: { ohms, taper } }))),
    variantsSearchOnly: true,
    roleLabels: { R1: 'Pin 1–wiper', R2: 'Wiper–pin 3' },
    sim: extra.sim || ((ctx) => potSim(ctx)),
    summary: (p) => `${formatResistance(p.ohms)} ${p.taper || 'B'} pot, ${Math.round(p.position * 100)} %`,
    build(p) { const g = potModels[kind]('k'); potUpdate(g, p); return g; },
    update: potUpdate,
  });
}
const POTS = [
  potFamily('pot-rv16', 'Rotary potentiometer 16 mm (with shaft)', 'rv16', 'RV16 panel potentiometer with a 6 mm D-shaft: volume and tone controls, front-panel knobs. Drag to turn while running.',
    [lead('1', 'Pin 1 (track end)', -2 * P), lead('W', 'Wiper', 0), lead('3', 'Pin 3 (track end)', 2 * P)], POT_OHMS),
  potFamily('pot-rv24', 'Rotary potentiometer 24 mm (Alpha)', 'rv24', 'Large 24 mm panel potentiometer (Alpha / Bourns style) for amplifiers and power supplies.',
    [lead('1', 'Pin 1 (track end)', -2 * P), lead('W', 'Wiper', 0), lead('3', 'Pin 3 (track end)', 2 * P)], POT_OHMS),
  potFamily('pot-dual', 'Dual-gang potentiometer (stereo)', 'dual', 'Two ganged tracks on one shaft (6 pins): stereo volume control.',
    [lead('1', 'A: pin 1', -2 * P, 1.5 * P), lead('W', 'A: wiper', 0, 1.5 * P), lead('3', 'A: pin 3', 2 * P, 1.5 * P), lead('1B', 'B: pin 1', -2 * P, -1.5 * P), lead('WB', 'B: wiper', 0, -1.5 * P), lead('3B', 'B: pin 3', 2 * P, -1.5 * P)],
    POT_OHMS.filter((o) => o >= 1000), { sim: (ctx) => { potSim(ctx); potSim(ctx, '1B', 'WB', '3B', 'B'); } }),
  potFamily('pot-rv09', 'Thumbwheel potentiometer (RV09)', 'rv09', 'Small vertical thumbwheel pot for on-board adjustments.',
    [lead('1', 'Pin 1', -P), lead('W', 'Wiper', 0), lead('3', 'Pin 3', P)], POT_OHMS.filter((o) => o <= 500000), { noTaper: true }),
  potFamily('trimpot-3362', 'Trimmer potentiometer 3362 (square)', '3362', 'Single-turn square cermet trimmer (Bourns 3362P): set-and-forget calibration.',
    [lead('1', 'Pin 1', -P), lead('W', 'Wiper', 0, P), lead('3', 'Pin 3', P)], POT_OHMS, { noTaper: true }),
  potFamily('trimpot-rm065', 'Trimmer potentiometer RM065 (open)', 'rm065', 'Open-frame carbon trimmer (RM065) — the cheap white one on many modules.',
    [lead('1', 'Pin 1', -P), lead('W', 'Wiper', 0, P), lead('3', 'Pin 3', P)], POT_OHMS, { noTaper: true }),
];

/** LDR part numbers (same photocell model, different curves). */
export const LDR_VARIANTS = [['GL5506', 3500, 0.6, 2e5], ['GL5516', 7000, 0.6, 5e5], ['GL5528', 12000, 0.65, 1e6], ['GL5537-1', 25000, 0.7, 2e6], ['GL5539', 75000, 0.8, 5e6], ['GL5549', 150000, 0.9, 1e7], ['GL12528', 12000, 0.65, 1e6], ['NORPS-12', 9000, 0.7, 1e6]]
  .map(([mark, r10, gamma, rdark]) => ({ id: mark, name: `${mark} photoresistor (${formatResistance(r10)} at 10 lux)`, props: { mark, r10, gamma, rdark } }));

export const PASSIVES2 = [...RESISTORS, ...CAPS, ...INDUCTORS, ...XTALS, ...PROTECT, ...POTS];
void text;
