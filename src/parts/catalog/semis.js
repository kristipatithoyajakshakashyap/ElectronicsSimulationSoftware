// Semiconductor catalog. Parts that differ only by part number (same package and pinout) are ONE component
// with a "Part number" picker in Properties, like the resistor's value; a different package or pinout is a
// separate component. Every model is simulated: transistors, FETs, IGBTs, JFETs, diodes, Zeners, TVS, bridges,
// thyristors (latching SCR / triac / DIAC), the TL431 shunt reference, negative regulators, Hall sensors and
// light sensors.
import * as THREE from 'three';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { diodeIs } from '../../circuit/mna.ts';
import { siliconDiode } from '../sim-helpers.js';
import {
  P, INSERT, to92, to92Pins, to126, to220, inlinePins, to247, widePins, to3, to3Pins, metalCan, axial, axialPins,
  db4, db4Pins, roundBridge, roundBridgePins, flatBridge, marking, NICKEL, memo,
} from './packages.js';

const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
/** Variant list: rows [mark, name, ...values] -> { id, name, props }. */
const V = (rows, toProps) => rows.map((r) => ({ id: r[0], name: r[1], props: { mark: r[0], ...toProps(r) } }));
const amps = (a) => (a >= 1 ? `${a} A` : `${Math.round(a * 1000)} mA`);

/** Common part shell: one model per package, many part numbers. */
function family({ type, name, category = 'Semiconductors', description, pins, model, variants, ...rest }) {
  return {
    type, name, category, description, simulated: true, leaded: true, insertDepth: INSERT,
    variants, defaults: { ...variants[0].props }, modelProps: ['mark'],
    pins: () => pins,
    value: (p) => p.mark,
    build: (props) => model(props),
    ...rest,
  };
}
const pinoutText = (pins) => pins.map((p) => p.id).join(' – ');

// =================================================================== bipolar transistors
function bjt({ type, name, pkg, order, description, rows, labels = {} }) {
  const L = { E: 'Emitter', B: 'Base', C: 'Collector', ...labels };
  const pins = pkg === 'TO-3' ? to3Pins() : pkg === 'TO-247' ? widePins(order, L) : (pkg === 'TO-92' || pkg === 'TO-126' ? to92Pins(order, L) : inlinePins(order, L));
  const model = (p) => {
    const sub = `${p.pol}${p.dar ? ' DARL' : ''}`;
    if (pkg === 'TO-92') return to92(`${p.mark}|${sub}`);
    if (pkg === 'TO-126') return to126(`${p.mark}|${sub}`);
    if (pkg === 'TO-220') return to220(`3|${p.mark}|${sub}`);
    if (pkg === 'TO-247') return to247(`${p.mark}|${sub}`);
    if (pkg === 'TO-3') return to3(`${p.mark}|${sub}`);
    return metalCan(`${pkg}|${p.mark}`);
  };
  return family({
    type, name, description, pins, model,
    variants: V(rows, ([, , pol, bf, imax, vce, dar]) => ({ pol, bf, imax, vce, dar: dar ? 1 : 0 })),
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
      if (i > ctx.props.imax * 1.2) ctx.warn('ic', `${ctx.props.mark} is carrying ${amps(i)}, above its ${amps(ctx.props.imax)} rating.`);
    },
    info: (ctx) => `${ctx.props.mark} ${ctx.props.pol} · Vbe ${ctx.vd('B', 'E').toFixed(2)} V · Vce ${ctx.vd('C', 'E').toFixed(2)} V`,
    summary: (p) => `${p.mark} ${p.pol}${p.dar ? ' Darlington' : ''} transistor`,
    specs: (p) => ({ 'Part number': p.mark, Type: `${p.pol}${p.dar ? ' Darlington' : ''} bipolar`, 'Collector current': amps(p.imax), 'Vce max': `${p.vce} V`, 'Gain (hFE)': `≈ ${p.bf}`, Package: pkg, Pinout: `${pinoutText(pins)}${pkg === 'TO-92' ? ' (flat side toward you)' : pkg.startsWith('TO-1') || pkg.startsWith('TO-3') ? '' : ' (label toward you)'}` }),
  });
}
const BJT = [
  bjt({
    type: 'bjt-to92-ecb', name: 'Transistor TO-92 (E-C-B)', pkg: 'TO-92', order: ['E', 'C', 'B'],
    description: 'TO-92 transistors with the E-C-B pinout: the BC635–BC640 1 A series and the Japanese 2SC/2SA parts (2SC1815, 2SA1015…). Pick the part number in Properties.',
    rows: [['BC635', 'BC635 NPN (1 A, 45 V)', 'NPN', 100, 1, 45], ['BC637', 'BC637 NPN (1 A, 60 V)', 'NPN', 100, 1, 60], ['BC639', 'BC639 NPN (1 A, 80 V)', 'NPN', 100, 1, 80],
      ['BC636', 'BC636 PNP (1 A, 45 V)', 'PNP', 100, 1, 45], ['BC638', 'BC638 PNP (1 A, 60 V)', 'PNP', 100, 1, 60], ['BC640', 'BC640 PNP (1 A, 80 V)', 'PNP', 100, 1, 80],
      ['2SC1815', '2SC1815 NPN (150 mA)', 'NPN', 200, 0.15, 50], ['2SA1015', '2SA1015 PNP (150 mA)', 'PNP', 200, 0.15, 50],
      ['2SC945', '2SC945 NPN (100 mA)', 'NPN', 200, 0.1, 50], ['2SA733', '2SA733 PNP (100 mA)', 'PNP', 200, 0.1, 50],
      ['2SC2240', '2SC2240 NPN low-noise', 'NPN', 400, 0.1, 120], ['2SA970', '2SA970 PNP low-noise', 'PNP', 400, 0.1, 120]],
  }),
  bjt({
    type: 'bjt-to126-ecb', name: 'Transistor TO-126 (E-C-B)', pkg: 'TO-126', order: ['E', 'C', 'B'], labels: { C: 'Collector (back)' },
    description: 'Medium-power transistors in TO-126 (SOT-32): BD135–BD140, BD679/680 Darlingtons, MJE340/350, 2SD882/2SB772. Pinout E-C-B with the marked face toward you.',
    rows: [['BD135', 'BD135 NPN (1.5 A, 45 V)', 'NPN', 100, 1.5, 45], ['BD137', 'BD137 NPN (1.5 A, 60 V)', 'NPN', 100, 1.5, 60], ['BD139', 'BD139 NPN (1.5 A, 80 V)', 'NPN', 100, 1.5, 80],
      ['BD136', 'BD136 PNP (1.5 A, 45 V)', 'PNP', 100, 1.5, 45], ['BD138', 'BD138 PNP (1.5 A, 60 V)', 'PNP', 100, 1.5, 60], ['BD140', 'BD140 PNP (1.5 A, 80 V)', 'PNP', 100, 1.5, 80],
      ['BD237', 'BD237 NPN (2 A, 80 V)', 'NPN', 60, 2, 80], ['BD238', 'BD238 PNP (2 A, 80 V)', 'PNP', 60, 2, 80],
      ['BD679', 'BD679 NPN Darlington (4 A)', 'NPN', 750, 4, 80, true], ['BD680', 'BD680 PNP Darlington (4 A)', 'PNP', 750, 4, 80, true],
      ['BD681', 'BD681 NPN Darlington (4 A, 100 V)', 'NPN', 750, 4, 100, true], ['BD682', 'BD682 PNP Darlington (4 A, 100 V)', 'PNP', 750, 4, 100, true],
      ['MJE340', 'MJE340 NPN (300 V)', 'NPN', 60, 0.5, 300], ['MJE350', 'MJE350 PNP (300 V)', 'PNP', 60, 0.5, 300],
      ['2SD882', '2SD882 NPN (3 A)', 'NPN', 150, 3, 30], ['2SB772', '2SB772 PNP (3 A)', 'PNP', 150, 3, 30]],
  }),
  bjt({
    type: 'bjt-to247-bce', name: 'Power transistor TO-247 / TO-3P (B-C-E)', pkg: 'TO-247', order: ['B', 'C', 'E'], labels: { C: 'Collector (tab)' },
    description: 'High-power audio and switching transistors in TO-247 / TO-3P / TO-264: TIP35C/36C, TIP142/147 Darlingtons, 2SC5200/2SA1943, MJL21193/21194. Leads 5.45 mm apart.',
    rows: [['TIP35C', 'TIP35C NPN (25 A)', 'NPN', 40, 25, 100], ['TIP36C', 'TIP36C PNP (25 A)', 'PNP', 40, 25, 100],
      ['TIP142', 'TIP142 NPN Darlington (10 A)', 'NPN', 1000, 10, 100, true], ['TIP147', 'TIP147 PNP Darlington (10 A)', 'PNP', 1000, 10, 100, true],
      ['2SC5200', '2SC5200 NPN audio (15 A, 230 V)', 'NPN', 80, 15, 230], ['2SA1943', '2SA1943 PNP audio (15 A, 230 V)', 'PNP', 80, 15, 230],
      ['2SC3281', '2SC3281 NPN audio (15 A)', 'NPN', 80, 15, 200], ['2SA1302', '2SA1302 PNP audio (15 A)', 'PNP', 80, 15, 200],
      ['MJL21193', 'MJL21193 PNP audio (16 A)', 'PNP', 50, 16, 250], ['MJL21194', 'MJL21194 NPN audio (16 A)', 'NPN', 50, 16, 250],
      ['MJW21195', 'MJW21195 PNP (16 A)', 'PNP', 50, 16, 250], ['MJW21196', 'MJW21196 NPN (16 A)', 'NPN', 50, 16, 250]],
  }),
  bjt({
    type: 'bjt-to3', name: 'Power transistor TO-3 (metal can)', pkg: 'TO-3', order: ['B', 'E', 'C'],
    description: 'Classic metal-can power transistors (2N3055, MJ2955, MJ15003/15004 …). The two pins are base and emitter; the case is the collector, taken from the solder lug under a mounting screw.',
    rows: [['2N3055', '2N3055 NPN (15 A, 60 V)', 'NPN', 40, 15, 60], ['MJ2955', 'MJ2955 PNP (15 A, 60 V)', 'PNP', 40, 15, 60],
      ['MJ15003', 'MJ15003 NPN (20 A, 140 V)', 'NPN', 40, 20, 140], ['MJ15004', 'MJ15004 PNP (20 A, 140 V)', 'PNP', 40, 20, 140],
      ['MJ15024', 'MJ15024 NPN (16 A, 250 V)', 'NPN', 30, 16, 250], ['MJ15025', 'MJ15025 PNP (16 A, 250 V)', 'PNP', 30, 16, 250],
      ['MJ11015', 'MJ11015 PNP Darlington (30 A)', 'PNP', 1000, 30, 120, true], ['MJ11016', 'MJ11016 NPN Darlington (30 A)', 'NPN', 1000, 30, 120, true],
      ['2N3773', '2N3773 NPN (16 A, 140 V)', 'NPN', 30, 16, 140]],
  }),
  bjt({
    type: 'bjt-to18', name: 'Transistor TO-18 metal can (E-B-C)', pkg: 'TO-18', order: ['E', 'B', 'C'],
    description: 'Small-signal transistors in the TO-18 metal can (2N2222A, 2N2907A, BC107–BC109…). The tab marks the emitter; leads are formed into a row E-B-C.',
    rows: [['2N2222A', '2N2222A NPN (800 mA)', 'NPN', 150, 0.8, 40], ['2N2907A', '2N2907A PNP (600 mA)', 'PNP', 150, 0.6, 60],
      ['2N2369A', '2N2369A NPN fast switch', 'NPN', 60, 0.2, 15], ['2N3904-18', '2N3904 NPN (TO-18)', 'NPN', 200, 0.2, 40],
      ['BC107', 'BC107 NPN', 'NPN', 200, 0.1, 45], ['BC108', 'BC108 NPN', 'NPN', 300, 0.1, 20], ['BC109', 'BC109 NPN low-noise', 'NPN', 400, 0.1, 20],
      ['BC177', 'BC177 PNP', 'PNP', 200, 0.1, 45], ['BC179', 'BC179 PNP', 'PNP', 300, 0.1, 20]],
  }),
  bjt({
    type: 'bjt-to39', name: 'Transistor TO-39 metal can (E-B-C)', pkg: 'TO-39', order: ['E', 'B', 'C'],
    description: 'Medium-power transistors in the TO-39 / TO-5 can (2N2219A, 2N2905A, 2N3053, BFY50…). Tab marks the emitter.',
    rows: [['2N2219A', '2N2219A NPN (800 mA)', 'NPN', 150, 0.8, 40], ['2N2905A', '2N2905A PNP (600 mA)', 'PNP', 150, 0.6, 60],
      ['2N3053', '2N3053 NPN (700 mA)', 'NPN', 100, 0.7, 40], ['2N1711', '2N1711 NPN', 'NPN', 150, 1, 50], ['BFY50', 'BFY50 NPN', 'NPN', 60, 1, 35], ['2N4036', '2N4036 PNP (1 A)', 'PNP', 100, 1, 65]],
  }),
];
/** Extra part numbers for the families defined in families.js (same packages and pinouts). */
export const BJT_MORE = {
  'bjt-to92-ebc': [['2N3906', '2N3906 PNP transistor', 'PNP', 200, 0.2], ['2N3903', '2N3903 NPN', 'NPN', 100, 0.2], ['2N4124', '2N4124 NPN', 'NPN', 200, 0.2], ['2N4126', '2N4126 PNP', 'PNP', 200, 0.2],
    ['2N5088', '2N5088 NPN high-gain', 'NPN', 500, 0.05], ['2N5089', '2N5089 NPN high-gain', 'NPN', 700, 0.05], ['2N5550', '2N5550 NPN (140 V)', 'NPN', 100, 0.6],
    ['MPSA06', 'MPSA06 NPN (500 mA, 80 V)', 'NPN', 100, 0.5], ['MPSA56', 'MPSA56 PNP (500 mA, 80 V)', 'PNP', 100, 0.5], ['MPSA42', 'MPSA42 NPN (300 V)', 'NPN', 60, 0.5], ['MPSA92', 'MPSA92 PNP (300 V)', 'PNP', 60, 0.5],
    ['MPSA13', 'MPSA13 NPN Darlington', 'NPN', 5000, 0.5, true], ['MPSA14', 'MPSA14 NPN Darlington', 'NPN', 10000, 0.5, true], ['MPSA63', 'MPSA63 PNP Darlington', 'PNP', 5000, 0.5, true],
    ['2N6427', '2N6427 NPN Darlington', 'NPN', 10000, 0.5, true], ['S9015', 'S9015 PNP low-noise', 'PNP', 300, 0.1], ['S9018', 'S9018 NPN RF', 'NPN', 100, 0.05],
    ['SS8050', 'SS8050 NPN (1.5 A)', 'NPN', 200, 1.5], ['SS8550', 'SS8550 PNP (1.5 A)', 'PNP', 200, 1.5], ['KSP2222A', 'KSP2222A NPN', 'NPN', 150, 0.6], ['KSP42', 'KSP42 NPN (300 V)', 'NPN', 60, 0.5]],
  'bjt-to92-cbe': [['BC547', 'BC547 NPN transistor', 'NPN', 290, 0.1], ['BC547B', 'BC547B NPN', 'NPN', 290, 0.1], ['BC547C', 'BC547C NPN high-gain', 'NPN', 520, 0.1], ['BC548B', 'BC548B NPN', 'NPN', 290, 0.1],
    ['BC549C', 'BC549C NPN low-noise', 'NPN', 520, 0.1], ['BC550', 'BC550 NPN low-noise', 'NPN', 420, 0.1], ['BC557B', 'BC557B PNP', 'PNP', 290, 0.1], ['BC559', 'BC559 PNP low-noise', 'PNP', 420, 0.1],
    ['BC560', 'BC560 PNP low-noise', 'PNP', 420, 0.1], ['BC517', 'BC517 NPN Darlington', 'NPN', 30000, 0.5, true], ['BC516', 'BC516 PNP Darlington', 'PNP', 30000, 0.5, true], ['BC328', 'BC328 PNP (800 mA)', 'PNP', 250, 0.8]],
  'bjt-to220-bce': [['TIP120', 'TIP120 NPN Darlington (5 A)', 'NPN', 1000, 5, true], ['TIP102', 'TIP102 NPN Darlington (8 A)', 'NPN', 1000, 8, true], ['TIP107', 'TIP107 PNP Darlington (8 A)', 'PNP', 1000, 8, true],
    ['TIP110', 'TIP110 NPN Darlington (2 A)', 'NPN', 1000, 2, true], ['TIP115', 'TIP115 PNP Darlington (2 A)', 'PNP', 1000, 2, true], ['TIP47', 'TIP47 NPN (250 V)', 'NPN', 30, 1], ['TIP50', 'TIP50 NPN (400 V)', 'NPN', 30, 1],
    ['MJE3055T', 'MJE3055T NPN (10 A)', 'NPN', 40, 10], ['MJE2955T', 'MJE2955T PNP (10 A)', 'PNP', 40, 10], ['BD241C', 'BD241C NPN (3 A)', 'NPN', 40, 3], ['BD242C', 'BD242C PNP (3 A)', 'PNP', 40, 3],
    ['BD243C', 'BD243C NPN (6 A)', 'NPN', 40, 6], ['BD244C', 'BD244C PNP (6 A)', 'PNP', 40, 6], ['MJE13005', 'MJE13005 NPN (4 A, 400 V)', 'NPN', 20, 4], ['MJE13007', 'MJE13007 NPN (8 A, 400 V)', 'NPN', 20, 8],
    ['D44H11', 'D44H11 NPN (10 A)', 'NPN', 60, 10], ['D45H11', 'D45H11 PNP (10 A)', 'PNP', 60, 10]],
};
// Parts that were listed in the wrong family (BC639/BC640 are E-C-B; BD139/BD140 are TO-126) move out.
export const BJT_DROP = { 'bjt-to92-cbe': ['BC639', 'BC640'], 'bjt-to220-bce': ['BD139', 'BD140'] };

// =================================================================== MOSFETs, IGBTs, JFETs
function fet({ type, name, pkg, order, description, rows, kind = 'mos', labels = {} }) {
  const igbt = kind === 'igbt', jfet = kind === 'jfet';
  const L = igbt ? { G: 'Gate', C: 'Collector (tab)', E: 'Emitter', ...labels } : { G: 'Gate', D: pkg === 'TO-92' ? 'Drain' : 'Drain (tab)', S: 'Source', ...labels };
  const pins = pkg === 'TO-247' ? widePins(order, L) : pkg === 'TO-92' ? to92Pins(order, L) : inlinePins(order, L);
  const D = igbt ? 'C' : 'D', S = igbt ? 'E' : 'S';
  const model = (p) => {
    const sub = jfet ? `${p.pch ? 'P' : 'N'}-JFET` : igbt ? 'IGBT' : `${p.pch ? 'P' : 'N'}-MOS`;
    if (pkg === 'TO-92') return to92(`${p.mark}|${sub}`);
    if (pkg === 'TO-247') return to247(`${p.mark}|${sub}`);
    return to220(`3|${p.mark}|${sub}`);
  };
  return family({
    type, name, description, pins, model,
    variants: V(rows, ([, , vth, k, imax, vds, pch, logic]) => ({ vth, k, imax, vds, pch: pch ? 1 : 0, logic: logic ? 1 : 0 })),
    roleLabels: { M: igbt ? 'Collector' : 'Drain', BD: 'Body diode' },
    sim(ctx) {
      const { pch, vth, k } = ctx.props;
      ctx.add({ type: 'M', a: ctx.n(D), b: ctx.n('G'), c: ctx.n(S), vth, k, pch: !!pch }, 'M');
      if (!jfet) ctx.add(pch ? siliconDiode(ctx.n(D), ctx.n(S)) : siliconDiode(ctx.n(S), ctx.n(D)), 'BD');
      // JFET gate is a diode junction to the channel; MOSFET / IGBT gates are insulated.
      if (jfet) ctx.add(pch ? siliconDiode(ctx.n(S), ctx.n('G')) : siliconDiode(ctx.n('G'), ctx.n(S)), 'GJ');
      else ctx.add({ type: 'R', a: ctx.n('G'), b: ctx.n(S), r: 1e8 }, 'leak');
    },
    visual(ctx) { const i = Math.abs(ctx.current('M')); if (i > ctx.props.imax * 1.2) ctx.warn('id', `${ctx.props.mark} is carrying ${amps(i)}, above its ${amps(ctx.props.imax)} rating.`); },
    info: (ctx) => `${ctx.props.mark} · Vgs ${ctx.vd('G', S).toFixed(2)} V · V${D.toLowerCase()}${S.toLowerCase()} ${ctx.vd(D, S).toFixed(2)} V`,
    summary: (p) => `${p.mark} ${jfet ? `${p.pch ? 'P' : 'N'}-channel JFET` : igbt ? 'IGBT' : `${p.pch ? 'P' : 'N'}-channel MOSFET`}`,
    specs: (p) => ({
      'Part number': p.mark,
      Type: jfet ? `${p.pch ? 'P' : 'N'}-channel JFET (depletion: on at Vgs = 0)` : igbt ? 'N-channel IGBT' : `${p.pch ? 'P' : 'N'}-channel enhancement MOSFET`,
      [jfet ? 'Pinch-off' : 'Gate threshold']: jfet ? `${p.pch ? '+' : '−'}${Math.abs(p.vth)} V` : `${p.pch ? '−' : ''}${p.vth} V${igbt ? '' : p.logic ? ' (logic level: fully on at 5 V)' : ' (needs ≈10 V gate)'}`,
      [igbt ? 'Collector current' : 'Drain current']: amps(p.imax), [igbt ? 'Vce max' : 'Vds max']: `${p.vds} V`, Package: pkg, Pinout: pinoutText(pins),
    }),
  });
}
const FET = [
  fet({
    type: 'mosfet-to247-gds', name: 'Power MOSFET TO-247 (G-D-S)', pkg: 'TO-247', order: ['G', 'D', 'S'],
    description: 'High-current MOSFETs in TO-247 (IRFP250N, IRFP260N, IRFP460, IRFP4468 …) for inverters, motor drivers and SMPS.',
    rows: [['IRFP250N', 'IRFP250N N-MOSFET (30 A, 200 V)', 4, 10, 30, 200], ['IRFP260N', 'IRFP260N N-MOSFET (50 A, 200 V)', 4, 15, 50, 200],
      ['IRFP460', 'IRFP460 N-MOSFET (20 A, 500 V)', 4, 6, 20, 500], ['IRFP150N', 'IRFP150N N-MOSFET (42 A, 100 V)', 4, 15, 42, 100],
      ['IRFP064N', 'IRFP064N N-MOSFET (110 A, 55 V)', 3, 30, 110, 55], ['IRFP2907', 'IRFP2907 N-MOSFET (209 A, 75 V)', 3, 40, 209, 75],
      ['IRFP4468', 'IRFP4468 N-MOSFET (195 A, 100 V)', 3, 40, 195, 100], ['IRFP4227', 'IRFP4227 N-MOSFET (65 A, 200 V)', 4, 20, 65, 200],
      ['IRFP9140N', 'IRFP9140N P-MOSFET (−23 A)', 3, 8, 23, 100, true], ['IRFP9240', 'IRFP9240 P-MOSFET (−12 A, 200 V)', 3, 5, 12, 200, true]],
  }),
  fet({
    type: 'igbt-to247-gce', name: 'IGBT TO-247 (G-C-E)', pkg: 'TO-247', order: ['G', 'C', 'E'], kind: 'igbt',
    description: 'Insulated-gate bipolar transistors for induction heaters, inverters and welders (FGA25N120, IRG4PC50UD, FGH40N60 …). Drive the gate with 12–15 V.',
    rows: [['FGA25N120', 'FGA25N120 IGBT (25 A, 1200 V)', 5.5, 8, 25, 1200], ['IRG4PC50UD', 'IRG4PC50UD IGBT (27 A, 600 V)', 5, 8, 27, 600],
      ['FGH40N60SFD', 'FGH40N60SFD IGBT (40 A, 600 V)', 5, 10, 40, 600], ['IKW40N120', 'IKW40N120 IGBT (40 A, 1200 V)', 5.8, 10, 40, 1200], ['G40N60', 'G40N60 IGBT (40 A, 600 V)', 5, 10, 40, 600]],
  }),
  fet({
    type: 'jfet-to92-dsg', name: 'JFET TO-92 (D-S-G)', pkg: 'TO-92', order: ['D', 'S', 'G'], kind: 'jfet',
    description: 'Junction FETs with the D-S-G pinout (2N5457, J201, J310, J113, MPF102, J175 …): low-noise preamps, constant-current sources and analog switches. Conducts at Vgs = 0; a negative gate pinches it off.',
    rows: [['2N5457', '2N5457 N-JFET (Idss 1–5 mA)', -1.5, 0.0013, 0.01, 25], ['2N5458', '2N5458 N-JFET (Idss 2–9 mA)', -2.5, 0.0009, 0.01, 25], ['2N5459', '2N5459 N-JFET (Idss 4–16 mA)', -4, 0.0006, 0.016, 25],
      ['J201', 'J201 N-JFET (Idss 0.2–1 mA)', -0.8, 0.0009, 0.001, 40], ['J202', 'J202 N-JFET', -2, 0.0005, 0.0045, 40], ['J111', 'J111 N-JFET switch', -6, 0.0006, 0.05, 35],
      ['J112', 'J112 N-JFET switch', -3, 0.0028, 0.025, 35], ['J113', 'J113 N-JFET switch', -1.5, 0.0045, 0.01, 35], ['J309', 'J309 N-JFET RF', -2.5, 0.004, 0.03, 25], ['J310', 'J310 N-JFET RF', -4, 0.002, 0.06, 25],
      ['MPF102', 'MPF102 N-JFET', -4, 0.0006, 0.02, 25], ['J175', 'J175 P-JFET', -4, 0.0019, 0.06, 30, true], ['J176', 'J176 P-JFET', -2.5, 0.0024, 0.035, 30, true], ['J177', 'J177 P-JFET', -1.5, 0.0045, 0.02, 30, true]],
  }),
];
export const FET_MORE = {
  'mosfet-to220-gds': [['IRF540N', 'IRF540N N-MOSFET (33 A, 100 V)', 3.5, 10, 33], ['IRLZ44N', 'IRLZ44N logic-level N-MOSFET (47 A)', 1.5, 25, 47, false, true],
    ['IRLZ34N', 'IRLZ34N logic-level N-MOSFET (30 A)', 1.5, 18, 30, false, true], ['IRLZ24N', 'IRLZ24N logic-level N-MOSFET (18 A)', 1.5, 12, 18, false, true],
    ['IRL520N', 'IRL520N logic-level N-MOSFET', 1.5, 8, 10, false, true], ['IRL530N', 'IRL530N logic-level N-MOSFET', 1.5, 10, 17, false, true], ['IRL2203N', 'IRL2203N logic-level N-MOSFET (116 A)', 1.5, 40, 116, false, true],
    ['IRFZ34N', 'IRFZ34N N-MOSFET (29 A)', 3, 10, 29], ['IRFZ24N', 'IRFZ24N N-MOSFET (17 A)', 3, 8, 17], ['IRF630N', 'IRF630N N-MOSFET (9 A, 200 V)', 3.5, 4, 9],
    ['IRF640N', 'IRF640N N-MOSFET (18 A, 200 V)', 3.5, 8, 18], ['IRF730', 'IRF730 N-MOSFET (5.5 A, 400 V)', 3.5, 3, 5.5], ['IRF740', 'IRF740 N-MOSFET (10 A, 400 V)', 3.5, 5, 10],
    ['IRF830', 'IRF830 N-MOSFET (4.5 A, 500 V)', 3.5, 2, 4.5], ['IRF840', 'IRF840 N-MOSFET (8 A, 500 V)', 3.5, 4, 8], ['IRF1010E', 'IRF1010E N-MOSFET (84 A)', 3, 25, 84],
    ['IRF1405', 'IRF1405 N-MOSFET (169 A)', 3, 40, 169], ['IRF2807', 'IRF2807 N-MOSFET (82 A, 75 V)', 3, 25, 82], ['IRF3710', 'IRF3710 N-MOSFET (57 A, 100 V)', 3, 20, 57],
    ['IRFB3207', 'IRFB3207 N-MOSFET (180 A)', 3, 40, 180], ['IRFB4110', 'IRFB4110 N-MOSFET (180 A, 100 V)', 3, 40, 180], ['IRFB4115', 'IRFB4115 N-MOSFET (104 A, 150 V)', 4, 30, 104],
    ['STP16NF06', 'STP16NF06 N-MOSFET (16 A)', 3, 8, 16], ['STP36NF06L', 'STP36NF06L logic-level N-MOSFET', 1.7, 15, 30, false, true], ['FQP50N06', 'FQP50N06 N-MOSFET (50 A)', 3, 18, 50],
    ['FQP33N10', 'FQP33N10 N-MOSFET (33 A, 100 V)', 3, 12, 33], ['IRF9530N', 'IRF9530N P-MOSFET (−14 A)', 3, 5, 14, true], ['IRF9640', 'IRF9640 P-MOSFET (−11 A, 200 V)', 3, 4, 11, true],
    ['IRF5305', 'IRF5305 P-MOSFET (−31 A)', 3, 10, 31, true], ['FQP27P06', 'FQP27P06 P-MOSFET (−27 A)', 3, 10, 27, true], ['FQP17P06', 'FQP17P06 P-MOSFET (−17 A)', 3, 6, 17, true]],
  'mosfet-to92-sgd': [['VN2222LL', 'VN2222LL N-MOSFET (150 mA)', 1.6, 0.3, 0.15, false, true]],
  'mosfet-to92-dgs': [['ZVN4206A', 'ZVN4206A N-MOSFET (600 mA)', 2, 0.6, 0.6, false, true], ['ZVN3306A', 'ZVN3306A N-MOSFET (270 mA)', 1.8, 0.3, 0.27, false, true],
    ['ZVP2106A', 'ZVP2106A P-MOSFET (280 mA)', 2.5, 0.3, 0.28, true], ['ZVP3306A', 'ZVP3306A P-MOSFET (160 mA)', 2.5, 0.2, 0.16, true]],
};
export const FET_DROP = { 'mosfet-to92-sgd': ['2N7002'] };   // 2N7002 only exists in SOT-23

// =================================================================== diodes
const DIODE_KIND = {
  rect: ['Rectifier', 1.8], fast: ['Fast / ultra-fast recovery', 1.8], signal: ['Small-signal switching', 1.9], schottky: ['Schottky', 1.2],
  ge: ['Germanium point-contact', 1.3],
};
const diodeLook = (p) => (p.pkg === 'DO-35' ? (p.kind === 'ge' ? '0xd9e6ee|0x222222|1' : p.kind === 'schottky' ? '0xd2d5d0|0x202020|1' : '0xd98a3a|0x1d1d1d|1') : '0x1e1f21|0xd2d5d8|1');
const diode = family({
  type: 'diode', name: 'Diode', pins: axialPins(),
  description: 'Every common through-hole diode in one part: 1N400x / 1N540x rectifiers, 1N4148 signal, Schottky (1N58xx, SB5xx, BAT4x), fast recovery (UF400x, MUR, FR), germanium (1N34A, 1N60). The band marks the cathode. Pick the part number in Properties.',
  variants: V([
    ['1N4001', '1N4001 rectifier (1 A, 50 V)', 'rect', 0.75, 1, 50, 'DO-41'], ['1N4002', '1N4002 rectifier (1 A, 100 V)', 'rect', 0.75, 1, 100, 'DO-41'], ['1N4003', '1N4003 rectifier (1 A, 200 V)', 'rect', 0.75, 1, 200, 'DO-41'],
    ['1N4004', '1N4004 rectifier (1 A, 400 V)', 'rect', 0.75, 1, 400, 'DO-41'], ['1N4005', '1N4005 rectifier (1 A, 600 V)', 'rect', 0.75, 1, 600, 'DO-41'], ['1N4006', '1N4006 rectifier (1 A, 800 V)', 'rect', 0.75, 1, 800, 'DO-41'],
    ['1N4007', '1N4007 rectifier (1 A, 1000 V)', 'rect', 0.75, 1, 1000, 'DO-41'], ['1N5400', '1N5400 rectifier (3 A, 50 V)', 'rect', 0.8, 3, 50, 'DO-201'], ['1N5402', '1N5402 rectifier (3 A, 200 V)', 'rect', 0.8, 3, 200, 'DO-201'],
    ['1N5404', '1N5404 rectifier (3 A, 400 V)', 'rect', 0.8, 3, 400, 'DO-201'], ['1N5406', '1N5406 rectifier (3 A, 600 V)', 'rect', 0.8, 3, 600, 'DO-201'], ['1N5408', '1N5408 rectifier (3 A, 1000 V)', 'rect', 0.8, 3, 1000, 'DO-201'],
    ['6A10', '6A10 rectifier (6 A, 1000 V)', 'rect', 0.85, 6, 1000, 'R-6'], ['10A10', '10A10 rectifier (10 A, 1000 V)', 'rect', 0.85, 10, 1000, 'R-6'], ['RL207', 'RL207 rectifier (2 A, 1000 V)', 'rect', 0.8, 2, 1000, 'DO-15'],
    ['1N4148', '1N4148 small-signal (200 mA)', 'signal', 0.7, 0.2, 100, 'DO-35'], ['1N914', '1N914 small-signal', 'signal', 0.7, 0.2, 100, 'DO-35'], ['1N4448', '1N4448 small-signal', 'signal', 0.7, 0.2, 100, 'DO-35'],
    ['1N4151', '1N4151 small-signal', 'signal', 0.7, 0.2, 75, 'DO-35'], ['BAV21', 'BAV21 switching (250 V)', 'signal', 0.75, 0.25, 250, 'DO-35'],
    ['1N5817', '1N5817 Schottky (1 A, 20 V)', 'schottky', 0.32, 1, 20, 'DO-41'], ['1N5818', '1N5818 Schottky (1 A, 30 V)', 'schottky', 0.35, 1, 30, 'DO-41'], ['1N5819', '1N5819 Schottky (1 A, 40 V)', 'schottky', 0.38, 1, 40, 'DO-41'],
    ['1N5820', '1N5820 Schottky (3 A, 20 V)', 'schottky', 0.36, 3, 20, 'DO-201'], ['1N5821', '1N5821 Schottky (3 A, 30 V)', 'schottky', 0.38, 3, 30, 'DO-201'], ['1N5822', '1N5822 Schottky (3 A, 40 V)', 'schottky', 0.4, 3, 40, 'DO-201'],
    ['SB540', 'SB540 Schottky (5 A, 40 V)', 'schottky', 0.45, 5, 40, 'DO-201'], ['SB560', 'SB560 Schottky (5 A, 60 V)', 'schottky', 0.55, 5, 60, 'DO-201'], ['SB5100', 'SB5100 Schottky (5 A, 100 V)', 'schottky', 0.7, 5, 100, 'DO-201'],
    ['SR560', 'SR560 Schottky (5 A, 60 V)', 'schottky', 0.55, 5, 60, 'DO-201'], ['SR5100', 'SR5100 Schottky (5 A, 100 V)', 'schottky', 0.7, 5, 100, 'DO-201'], ['SB160', 'SB160 Schottky (1 A, 60 V)', 'schottky', 0.55, 1, 60, 'DO-41'],
    ['BAT85', 'BAT85 small Schottky', 'schottky', 0.3, 0.2, 30, 'DO-35'], ['BAT43', 'BAT43 small Schottky', 'schottky', 0.33, 0.2, 30, 'DO-35'], ['BAT46', 'BAT46 small Schottky (100 V)', 'schottky', 0.35, 0.15, 100, 'DO-35'],
    ['BAT41', 'BAT41 small Schottky', 'schottky', 0.4, 0.1, 100, 'DO-35'], ['BAT48', 'BAT48 small Schottky', 'schottky', 0.35, 0.35, 40, 'DO-35'], ['1N5711', '1N5711 Schottky (RF)', 'schottky', 0.41, 0.015, 70, 'DO-35'],
    ['UF4001', 'UF4001 ultra-fast (1 A, 50 V)', 'fast', 0.95, 1, 50, 'DO-41'], ['UF4004', 'UF4004 ultra-fast (1 A, 400 V)', 'fast', 1.0, 1, 400, 'DO-41'], ['UF4007', 'UF4007 ultra-fast (1 A, 1000 V)', 'fast', 1.2, 1, 1000, 'DO-41'],
    ['UF5408', 'UF5408 ultra-fast (3 A, 1000 V)', 'fast', 1.3, 3, 1000, 'DO-201'], ['FR107', 'FR107 fast recovery (1 A)', 'fast', 1.0, 1, 1000, 'DO-41'], ['FR207', 'FR207 fast recovery (2 A)', 'fast', 1.0, 2, 1000, 'DO-15'],
    ['FR307', 'FR307 fast recovery (3 A)', 'fast', 1.1, 3, 1000, 'DO-201'], ['MUR120', 'MUR120 ultra-fast (1 A, 200 V)', 'fast', 0.88, 1, 200, 'DO-41'], ['MUR160', 'MUR160 ultra-fast (1 A, 600 V)', 'fast', 1.1, 1, 600, 'DO-41'],
    ['MUR420', 'MUR420 ultra-fast (4 A, 200 V)', 'fast', 0.9, 4, 200, 'DO-201'], ['MUR460', 'MUR460 ultra-fast (4 A, 600 V)', 'fast', 1.2, 4, 600, 'DO-201'], ['BY399', 'BY399 fast (3 A, 800 V)', 'fast', 1.1, 3, 800, 'DO-201'],
    ['BA159', 'BA159 fast (1 A, 1000 V)', 'fast', 1.0, 1, 1000, 'DO-41'], ['1N4936', '1N4936 fast (1 A, 400 V)', 'fast', 1.0, 1, 400, 'DO-41'], ['1N4937', '1N4937 fast (1 A, 600 V)', 'fast', 1.0, 1, 600, 'DO-41'],
    ['1N34A', '1N34A germanium', 'ge', 0.3, 0.05, 60, 'DO-35'], ['1N60', '1N60 germanium detector', 'ge', 0.28, 0.05, 40, 'DO-35'], ['OA91', 'OA91 germanium', 'ge', 0.3, 0.05, 90, 'DO-35'],
  ], ([, , kind, vf, imax, vrrm, pkg]) => ({ kind, vf, imax, vrrm, pkg })),
  roleLabels: { D: 'Diode' },
  sim(ctx) {
    const { vf, kind, imax } = ctx.props;
    const n = DIODE_KIND[kind][1];
    ctx.add({ type: 'D', a: ctx.n('A'), b: ctx.n('K'), is: diodeIs(vf, Math.min(0.1, imax / 4), n), n }, 'D');
  },
  visual(ctx) { const i = ctx.current('D'); if (i > ctx.props.imax * 1.2) ctx.warn('i', `${ctx.props.mark} carries ${amps(i)}, above its ${amps(ctx.props.imax)} rating.`); },
  info: (ctx) => `${ctx.props.mark}: ${ctx.vd('A', 'K').toFixed(2)} V, ${amps(Math.max(0, ctx.current('D')))}`,
  summary: (p) => `${p.mark} diode`,
  specs: (p) => ({ 'Part number': p.mark, Type: DIODE_KIND[p.kind][0], 'Forward voltage': `≈ ${p.vf} V`, 'Max current': amps(p.imax), 'Reverse voltage': `${p.vrrm} V`, Package: `${p.pkg} axial`, Marking: 'Band = cathode' }),
  model: (p) => axial(`${p.pkg}|${diodeLook(p)}|4|${p.mark || ''}`),
});

// Zeners: breakdown K→A at Vz. The 1 W (DO-41) and 0.5 W glass (DO-35) parts are separate packages.
function zenerSim(ctx, vz, bi = false) {
  // Forward diode A→K (or a second breakdown for bidirectional parts), and reverse breakdown K→A at Vz.
  if (bi) {
    const y = ctx.internal('y');
    ctx.add({ type: 'D', a: ctx.n('A'), b: y, is: diodeIs(0.65, 0.01, 1.5), n: 1.5 }, 'Zr');
    ctx.add({ type: 'V', a: y, b: ctx.n('K'), v: vz - 0.65, r: 1 }, 'Zrv');
  } else ctx.add(siliconDiode(ctx.n('A'), ctx.n('K')), 'D');
  const x = ctx.internal('z');
  ctx.add({ type: 'D', a: ctx.n('K'), b: x, is: diodeIs(0.65, 0.01, 1.5), n: 1.5 }, 'Z');
  ctx.add({ type: 'V', a: x, b: ctx.n('A'), v: vz - 0.65, r: 1 }, 'Zv');
}
const Z1W = [3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1, 10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91, 100];
const Z05 = [2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1, 10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75];
const bzx = (v) => `BZX55C${String(v).replace('.', 'V')}${Number.isInteger(v) ? 'V' : ''}`.replace(/V$/, v < 10 && Number.isInteger(v) ? 'V0' : Number.isInteger(v) ? '' : '');
const zenerFam = (type, name, pkg, watts, rows, description) => family({
  type, name, pins: axialPins(), description,
  variants: rows.map(([mark, vz, alias]) => ({ id: mark, name: `${mark} Zener ${vz} V (${watts} W)`, props: { mark, vz }, aliases: [`${vz}v zener`, `${vz} v zener`, ...(alias ? [alias] : [])] })),
  roleLabels: { D: 'Forward', Z: 'Zener' },
  sim(ctx) { zenerSim(ctx, ctx.props.vz); },
  visual(ctx) { const i = Math.abs(ctx.current('Zv')); const imax = watts / ctx.props.vz; if (i > imax * 1.2) ctx.warn('p', `${ctx.props.mark}: ${amps(i)} through it is ${(i * ctx.props.vz).toFixed(2)} W, above its ${watts} W rating.`); },
  info: (ctx) => `${ctx.props.mark}: ${ctx.vd('K', 'A').toFixed(2)} V across (Vz ${ctx.props.vz} V)`,
  summary: (p) => `Zener ${p.vz} V (${p.mark})`,
  specs: (p) => ({ 'Part number': p.mark, 'Zener voltage': `${p.vz} V`, Power: `${watts} W`, 'Max current': amps(watts / p.vz), Package: `${pkg} axial`, Marking: 'Band = cathode (connect the band to +)' }),
  model: (p) => axial(`${pkg === 'DO-35' ? 'DO-35|0xe08a3a|0x1d1d1d|1' : 'DO-41|0x1e1f21|0xd2d5d8|1'}|4|${p.mark || ''}`),
});
const zener1w = zenerFam('zener-1w', 'Zener diode 1 W (1N47xx)', 'DO-41', 1,
  Z1W.map((v, i) => [`1N${4728 + i}A`, v]), 'The complete 1N4728A–1N4764A series, 3.3 V to 100 V at 1 W: references, clamps and simple regulators. Connect the band (cathode) toward +.');
const zener05 = zenerFam('zener-05w', 'Zener diode 0.5 W (BZX55 / 1N52xx)', 'DO-35', 0.5,
  Z05.map((v) => [`BZX55C${Number.isInteger(v) ? `${v}V` : String(v).replace('.', 'V')}`, v, `1N52${String(21 + Z05.indexOf(v)).padStart(2, '0')}B`]),
  'Small glass Zeners, 2.4 V to 75 V at 0.5 W (BZX55C / BZX79C; 1N5221B–1N5267B are the US equivalents).');
void bzx;

// TVS diodes: P6KE (600 W, DO-15) and 1.5KE (1500 W, DO-201); "CA" parts are bidirectional.
const tvsRows = (prefix, list) => list.flatMap((v) => [[`${prefix}${v}A`, v, 0], [`${prefix}${v}CA`, v, 1]]);
const TVS_V = [6.8, 7.5, 8.2, 10, 12, 15, 18, 20, 22, 24, 27, 30, 33, 36, 39, 47, 56, 68, 82, 100, 120, 150, 180, 200, 220, 250, 300, 350, 400, 440];
const tvsFam = (type, name, pkg, watts, prefix) => family({
  type, name, pins: axialPins(['A', 'K'], { A: 'Anode', K: 'Cathode (band)' }),
  description: `${watts} W transient-voltage suppressors: clamp surges and ESD across a supply or signal line. "A" parts are one-way (band to +); "CA" parts are bidirectional (no band).`,
  variants: tvsRows(prefix, TVS_V).map(([mark, vbr, bi]) => ({ id: mark, name: `${mark} TVS ${vbr} V ${bi ? 'bidirectional' : 'unidirectional'}`, props: { mark, vbr, bi } })),
  roleLabels: { Z: 'Clamp' },
  sim(ctx) { zenerSim(ctx, ctx.props.vbr, !!ctx.props.bi); },
  info: (ctx) => `${ctx.props.mark}: ${ctx.vd('K', 'A').toFixed(2)} V (breakdown ${ctx.props.vbr} V)`,
  summary: (p) => `${p.mark} TVS diode`,
  specs: (p) => ({ 'Part number': p.mark, Breakdown: `${p.vbr} V`, Direction: p.bi ? 'Bidirectional' : 'Unidirectional (band = cathode)', 'Peak power': `${watts} W (10/1000 µs)`, Package: `${pkg} axial` }),
  model: (p) => axial(`${pkg}|0x1e1f21|${p.bi ? '0x1e1f21' : '0xd2d5d8'}|1|4|${p.mark || ''}`),
});
const tvsP6 = tvsFam('tvs-p6ke', 'TVS diode P6KE (600 W)', 'DO-15', 600, 'P6KE');
const tvs15 = tvsFam('tvs-15ke', 'TVS diode 1.5KE (1500 W)', 'DO-201', 1500, '1.5KE');

// Bridge rectifiers: four diodes, ~ inputs and + / − outputs.
function bridgeSim(ctx) {
  const D = (a, b, r) => ctx.add({ type: 'D', a: ctx.n(a), b: ctx.n(b), is: diodeIs(ctx.props.vf, Math.min(0.1, ctx.props.imax / 4), 1.8), n: 1.8 }, r);
  D('AC1', 'PL', 'D1'); D('AC2', 'PL', 'D2'); D('M', 'AC1', 'D3'); D('M', 'AC2', 'D4');
}
const bridgeCommon = {
  roleLabels: { D1: 'Diode', D2: 'Diode', D3: 'Diode', D4: 'Diode' },
  sim: bridgeSim,
  info: (ctx) => `DC out ${ctx.vd('PL', 'M').toFixed(2)} V`,
  summary: (p) => `${p.mark} bridge rectifier`,
};
const brRows = (list, imax) => list.map(([mark, v]) => ({ id: mark, name: `${mark} bridge (${imax} A, ${v} V)`, props: { mark, vrrm: v, imax, vf: 1.0 } }));
const BRIDGES = [
  family({ type: 'bridge-db', name: 'Bridge rectifier DIP-4 (DB10x)', pins: db4Pins(), ...bridgeCommon,
    description: '1 A bridge in a 4-pin DIP: AC on one side, + and − on the other. Turns AC (or either polarity) into DC.',
    variants: brRows([['DB101', 50], ['DB102', 100], ['DB103', 200], ['DB104', 400], ['DB105', 600], ['DB106', 800], ['DB107', 1000], ['MB6S-DIP', 600]], 1),
    specs: (p) => ({ 'Part number': p.mark, Rating: `${p.imax} A, ${p.vrrm} V`, Package: 'DIP-4', Pinout: '~ ~ (AC) · − + (DC)' }),
    model: (p) => db4(p.mark) }),
  family({ type: 'bridge-round', name: 'Bridge rectifier round (W10M)', pins: roundBridgePins(), ...bridgeCommon,
    description: '1.5 A round bridge (WOG): four leads on a square, the + lead is marked on top.',
    variants: brRows([['W005M', 50], ['W01M', 100], ['W02M', 200], ['W04M', 400], ['W06M', 600], ['W08M', 800], ['W10M', 1000], ['RB156', 800]], 1.5),
    specs: (p) => ({ 'Part number': p.mark, Rating: `${p.imax} A, ${p.vrrm} V`, Package: 'WOG round', Pinout: '+ marked, − opposite, ~ on the other two' }),
    model: (p) => roundBridge(p.mark) }),
  family({ type: 'bridge-kbp', name: 'Bridge rectifier inline (KBP2xx)', ...bridgeCommon,
    pins: inlinePins(['PL', 'AC1', 'AC2', 'M'], { PL: '+ (DC)', AC1: '~ (AC)', AC2: '~ (AC)', M: '− (DC)' }, 2 * P),
    description: '2 A inline bridge (KBP series): + ~ ~ − from the chamfered + corner.',
    variants: brRows([['KBP201', 100], ['KBP202', 200], ['KBP204', 400], ['KBP206', 600], ['KBP208', 800], ['KBP210', 1000], ['2W10', 1000]], 2),
    specs: (p) => ({ 'Part number': p.mark, Rating: `${p.imax} A, ${p.vrrm} V`, Package: 'KBP inline', Pinout: '+ ~ ~ −' }),
    model: (p) => flatBridge(`${p.mark}|0`) }),
];

// =================================================================== thyristors
/** SCR: latches on when the gate is driven, stays on until the anode current falls below the holding current. */
function scrSim(ctx) {
  const s = ctx.state;
  ctx.add({ type: 'D', a: ctx.n('G'), b: ctx.n('K'), is: diodeIs(0.7, 0.01, 1.6), n: 1.6 }, 'GK');
  if (s.on) ctx.add({ type: 'D', a: ctx.n('A'), b: ctx.n('K'), is: diodeIs(1.0, Math.min(1, ctx.props.imax / 4), 1.8), n: 1.8 }, 'AK');
  else ctx.add({ type: 'R', a: ctx.n('A'), b: ctx.n('K'), r: 1e8 }, 'AK');
}
function scrVisual(ctx) {
  const s = ctx.state;
  if (!s.on && ctx.current('GK') > ctx.props.igt && ctx.vd('A', 'K') > 0.6) { s.on = 1; ctx.sim.invalidate(); }
  else if (s.on && ctx.current('AK') < ctx.props.ih) { s.on = 0; ctx.sim.invalidate(); }
}
/** Triac: either polarity, triggered by gate current into or out of MT1, holds while |I| ≥ IH. */
function triacSim(ctx) {
  const s = ctx.state;
  ctx.add({ type: 'R', a: ctx.n('G'), b: ctx.n('MT1'), r: 120 }, 'GT');
  if (s.on) {
    const is = diodeIs(1.1, Math.min(1, ctx.props.imax / 4), 1.8);
    ctx.add({ type: 'D', a: ctx.n('MT2'), b: ctx.n('MT1'), is, n: 1.8 }, 'F');
    ctx.add({ type: 'D', a: ctx.n('MT1'), b: ctx.n('MT2'), is, n: 1.8 }, 'R');
  } else ctx.add({ type: 'R', a: ctx.n('MT2'), b: ctx.n('MT1'), r: 1e8 }, 'F');
}
function triacVisual(ctx) {
  const s = ctx.state;
  const ig = Math.abs(ctx.current('GT'));
  const it = Math.abs(ctx.current('F')) + Math.abs(ctx.current('R'));
  if (!s.on && ig > ctx.props.igt && Math.abs(ctx.vd('MT2', 'MT1')) > 0.6) { s.on = 1; ctx.sim.invalidate(); }
  else if (s.on && it < ctx.props.ih) { s.on = 0; ctx.sim.invalidate(); }
}
const thyRows = (rows) => rows.map(([mark, name, imax, vdrm, igt, ih]) => ({ id: mark, name, props: { mark, imax, vdrm, igt, ih } }));
const thySpecs = (kind, pkg, pins) => (p) => ({ 'Part number': p.mark, Type: kind, 'On-state current': amps(p.imax), 'Blocking voltage': `${p.vdrm} V`, 'Gate trigger current': amps(p.igt), 'Holding current': amps(p.ih), Package: pkg, Pinout: pinoutText(pins) });
const scrPins92 = to92Pins(['K', 'G', 'A'], { K: 'Cathode', G: 'Gate', A: 'Anode' });
const scrPins220 = inlinePins(['K', 'A', 'G'], { K: 'Cathode', A: 'Anode (tab)', G: 'Gate' });
const scrPins126 = to92Pins(['K', 'A', 'G'], { K: 'Cathode', A: 'Anode', G: 'Gate' });
const triacPins220 = inlinePins(['MT1', 'MT2', 'G'], { MT1: 'MT1 (A1)', MT2: 'MT2 (A2, tab)', G: 'Gate' });
const triacPins92 = to92Pins(['MT1', 'G', 'MT2'], { MT1: 'MT1', G: 'Gate', MT2: 'MT2' });
const scrBase = { roleLabels: { AK: 'Anode', GK: 'Gate' }, sim: scrSim, visual: scrVisual, info: (ctx) => `${ctx.props.mark}: ${ctx.state.on ? 'ON (latched)' : 'off'} · Vak ${ctx.vd('A', 'K').toFixed(2)} V`, summary: (p) => `${p.mark} SCR` };
const triacBase = { roleLabels: { F: 'Main terminal', GT: 'Gate' }, sim: triacSim, visual: triacVisual, info: (ctx) => `${ctx.props.mark}: ${ctx.state.on ? 'ON' : 'off'} · V(MT2–MT1) ${ctx.vd('MT2', 'MT1').toFixed(2)} V`, summary: (p) => `${p.mark} triac` };
const THYRISTORS = [
  family({ type: 'scr-to92', name: 'SCR thyristor TO-92 (K-G-A)', pins: scrPins92, ...scrBase,
    description: 'Sensitive-gate SCRs (MCR100, 2N5060 …): a small gate pulse latches it on; it stays on until the anode current drops below the holding current.',
    variants: thyRows([['MCR100-6', 'MCR100-6 SCR (0.8 A, 400 V)', 0.8, 400, 0.0002, 0.005], ['MCR100-8', 'MCR100-8 SCR (0.8 A, 600 V)', 0.8, 600, 0.0002, 0.005],
      ['2N5060', '2N5060 SCR (0.8 A, 30 V)', 0.8, 30, 0.0002, 0.005], ['2N5062', '2N5062 SCR (0.8 A, 100 V)', 0.8, 100, 0.0002, 0.005], ['2N5064', '2N5064 SCR (0.8 A, 200 V)', 0.8, 200, 0.0002, 0.005]]),
    specs: thySpecs('Sensitive-gate SCR', 'TO-92', scrPins92), model: (p) => to92(`${p.mark}|SCR`) }),
  family({ type: 'scr-to220', name: 'SCR thyristor TO-220 (K-A-G)', pins: scrPins220, ...scrBase,
    description: 'Power SCRs (BT151, TYN612, 2N6504 …) for crowbars, phase control and latching switches.',
    variants: thyRows([['BT151-500R', 'BT151-500R SCR (12 A, 500 V)', 12, 500, 0.002, 0.007], ['BT151-650R', 'BT151-650R SCR (12 A, 650 V)', 12, 650, 0.002, 0.007],
      ['BT152-600R', 'BT152-600R SCR (20 A, 600 V)', 20, 600, 0.003, 0.01], ['TYN612', 'TYN612 SCR (12 A, 600 V)', 12, 600, 0.005, 0.03], ['TYN616', 'TYN616 SCR (16 A, 600 V)', 16, 600, 0.005, 0.03],
      ['2N6504', '2N6504 SCR (25 A, 50 V)', 25, 50, 0.009, 0.018], ['2N6507', '2N6507 SCR (25 A, 400 V)', 25, 400, 0.009, 0.018], ['2N6509', '2N6509 SCR (25 A, 800 V)', 25, 800, 0.009, 0.018]]),
    specs: thySpecs('SCR', 'TO-220', scrPins220), model: (p) => to220(`3|${p.mark}|SCR`) }),
  family({ type: 'scr-to126', name: 'SCR thyristor TO-126 (K-A-G)', pins: scrPins126, ...scrBase,
    description: 'C106 sensitive-gate SCRs in TO-126 (4 A): the classic latching alarm / crowbar thyristor.',
    variants: thyRows([['C106D', 'C106D SCR (4 A, 400 V)', 4, 400, 0.0002, 0.003], ['C106M', 'C106M SCR (4 A, 600 V)', 4, 600, 0.0002, 0.003], ['C106B', 'C106B SCR (4 A, 200 V)', 4, 200, 0.0002, 0.003]]),
    specs: thySpecs('Sensitive-gate SCR', 'TO-126', scrPins126), model: (p) => to126(`${p.mark}|SCR`) }),
  family({ type: 'triac-to220', name: 'Triac TO-220 (MT1-MT2-G)', pins: triacPins220, ...triacBase,
    description: 'Triacs for switching and dimming AC loads (BT136, BT137, BT138, BT139, BTA16 …). Fire the gate (through a MOC30xx opto for mains).',
    variants: thyRows([['BT136-600', 'BT136-600 triac (4 A, 600 V)', 4, 600, 0.035, 0.015], ['BT137-600', 'BT137-600 triac (8 A, 600 V)', 8, 600, 0.035, 0.02],
      ['BT138-600', 'BT138-600 triac (12 A, 600 V)', 12, 600, 0.035, 0.02], ['BT139-600', 'BT139-600 triac (16 A, 600 V)', 16, 600, 0.035, 0.02],
      ['BTA06-600', 'BTA06-600 triac (6 A, isolated)', 6, 600, 0.025, 0.025], ['BTA08-600', 'BTA08-600 triac (8 A, isolated)', 8, 600, 0.025, 0.025], ['BTA12-600', 'BTA12-600 triac (12 A, isolated)', 12, 600, 0.025, 0.025],
      ['BTA16-600', 'BTA16-600 triac (16 A, isolated)', 16, 600, 0.025, 0.025], ['BTA24-600', 'BTA24-600 triac (25 A, isolated)', 25, 600, 0.05, 0.05], ['BTA26-600', 'BTA26-600 triac (25 A, isolated)', 25, 600, 0.05, 0.05],
      ['BTB12-600', 'BTB12-600 triac (12 A)', 12, 600, 0.025, 0.025], ['BTB16-600', 'BTB16-600 triac (16 A)', 16, 600, 0.025, 0.025]]),
    specs: thySpecs('Triac (bidirectional)', 'TO-220', triacPins220), model: (p) => to220(`3|${p.mark}|TRIAC`) }),
  family({ type: 'triac-to92', name: 'Triac TO-92 (MT1-G-MT2)', pins: triacPins92, ...triacBase,
    description: 'Small sensitive-gate triacs (MAC97A6/A8, 0.6 A): drive them straight from a logic pin through a resistor.',
    variants: thyRows([['MAC97A6', 'MAC97A6 triac (0.6 A, 400 V)', 0.6, 400, 0.005, 0.01], ['MAC97A8', 'MAC97A8 triac (0.6 A, 600 V)', 0.6, 600, 0.005, 0.01]]),
    specs: thySpecs('Triac (bidirectional)', 'TO-92', triacPins92), model: (p) => to92(`${p.mark}|TRIAC`) }),
  family({ type: 'diac', name: 'DIAC (DB3 / DB4)', pins: axialPins(['A', 'K'], { A: 'Terminal 1', K: 'Terminal 2' }),
    description: 'Bidirectional trigger diode: blocks until about 32 V (DB3) in either direction, then snaps on. Used to fire triacs in dimmers.',
    variants: [['DB3', 32], ['DB4', 40], ['DB6', 60]].map(([mark, vbo]) => ({ id: mark, name: `${mark} DIAC (${vbo} V)`, props: { mark, vbo } })),
    roleLabels: { Z: 'Breakover', Zr: 'Breakover' },
    sim(ctx) { zenerSim(ctx, ctx.props.vbo, true); },
    info: (ctx) => `${ctx.props.mark}: ${ctx.vd('A', 'K').toFixed(1)} V (breakover ±${ctx.props.vbo} V)`,
    summary: (p) => `${p.mark} DIAC`,
    specs: (p) => ({ 'Part number': p.mark, 'Breakover voltage': `±${p.vbo} V`, Package: 'DO-35 glass', Polarity: 'None (symmetric)' }),
    model: () => axial('DO-35|0xd9b07a|0xd9b07a|0') }),
];

// =================================================================== TL431 shunt reference
const tl431Pins = to92Pins(['REF', 'A', 'K'], { REF: 'Reference', A: 'Anode', K: 'Cathode' });
const tl431 = family({
  type: 'ref-tl431', name: 'Shunt reference TL431 (TO-92)', pins: tl431Pins,
  description: 'Adjustable precision shunt regulator: it sinks current K→A until REF sits at 2.495 V. With REF tied to K it is a 2.5 V reference; with a divider it sets any voltage from 2.5 to 36 V (also the optocoupler error amp in most power supplies).',
  variants: [['TL431', 2.495, '2 %'], ['TL431A', 2.495, '1 %'], ['TL431B', 2.495, '0.5 %'], ['AZ431', 2.5, '1 %'], ['KA431', 2.495, '1 %'], ['LM431', 2.5, '2 %']]
    .map(([mark, vref, tol]) => ({ id: mark, name: `${mark} shunt reference (${tol})`, props: { mark, vref, tol } })),
  roleLabels: { G: 'Cathode' },
  sim(ctx) {
    // Error amplifier: current into K out of A grows with (REF − Vref). Body diode A→K.
    ctx.add({ type: 'R', a: ctx.n('REF'), b: ctx.n('A'), r: 1e7 }, 'Iref');
    const vref = ctx.internal('vr');
    ctx.add({ type: 'V', a: vref, b: ctx.n('A'), v: ctx.props.vref, r: 0.01 }, 'vref');
    ctx.add({ type: 'G', a: ctx.n('A'), b: ctx.n('K'), c: ctx.n('REF'), d: vref, gm: 5 }, 'G');
    ctx.add({ type: 'R', a: ctx.n('K'), b: ctx.n('A'), r: 2e5 }, 'Iq');
    ctx.add(siliconDiode(ctx.n('A'), ctx.n('K')), 'D');
  },
  info: (ctx) => `${ctx.props.mark}: K ${ctx.vd('K', 'A').toFixed(3)} V, REF ${ctx.vd('REF', 'A').toFixed(3)} V`,
  summary: (p) => `${p.mark} shunt reference`,
  specs: (p) => ({ 'Part number': p.mark, Reference: `${p.vref} V ±${p.tol}`, 'Cathode voltage': '2.5–36 V', 'Cathode current': '1–100 mA', Package: 'TO-92', Pinout: 'REF – A – K (flat side toward you)' }),
  model: (p) => to92(`${p.mark}|REF`),
});

// =================================================================== negative regulators (79xx)
const negReg = (type, name, pkg, rows) => {
  const pins = pkg === 'TO-92' ? to92Pins(['GND', 'IN', 'OUT'], { GND: 'Ground', IN: 'Input (negative)', OUT: 'Output (negative)' })
    : inlinePins(['GND', 'IN', 'OUT'], { GND: 'Ground', IN: 'Input (negative, tab)', OUT: 'Output (negative)' });
  return family({
    type, name, category: 'Power', pins,
    description: `Fixed negative linear regulators (${pkg}). Feed a negative voltage at least ~2 V beyond the output into IN; OUT sits that many volts below GND. Note the pinout differs from the 78xx: GND – IN – OUT.`,
    variants: rows.map(([mark, vout, imax]) => ({ id: mark, name: `${mark} −${vout} V regulator`, props: { mark, vout, imax, drop: 1.7 } })),
    roleLabels: { OUT: 'Output', Q: 'Quiescent' },
    sim(ctx) {
      const vin = ctx.vd('GND', 'IN');   // positive number when IN is below ground
      ctx.add({ type: 'R', a: ctx.n('GND'), b: ctx.n('IN'), r: 2000 }, 'Q');
      if (vin > 0.8) ctx.add({ type: 'V', a: ctx.n('GND'), b: ctx.n('OUT'), v: Math.min(ctx.props.vout, Math.max(0, vin - ctx.props.drop)), r: 0.1 }, 'OUT');
    },
    visual(ctx) { const vin = ctx.vd('GND', 'IN'); if (ctx.running && vin > 1 && vin < ctx.props.vout + ctx.props.drop - 0.05) ctx.warn('drop', `${ctx.props.mark}: input is only −${vin.toFixed(1)} V; it needs about −${(ctx.props.vout + ctx.props.drop).toFixed(1)} V.`); },
    info: (ctx) => `${ctx.props.mark}: IN ${(-ctx.vd('GND', 'IN')).toFixed(2)} V → OUT ${(-ctx.vd('GND', 'OUT')).toFixed(2)} V`,
    summary: (p) => `${p.mark} −${p.vout} V regulator`,
    specs: (p) => ({ 'Part number': p.mark, Output: `−${p.vout} V, ${amps(p.imax)}`, Dropout: `≈ ${p.drop} V`, Package: pkg, Pinout: 'GND – IN – OUT' }),
    model: (p) => (pkg === 'TO-92' ? to92(`${p.mark}|−${p.vout}V`) : to220(`3|${p.mark}|−${p.vout}V`)),
  });
};
const REG_NEG = [
  negReg('reg-79xx', 'Negative regulator 79xx (TO-220)', 'TO-220', [['L7905', 5, 1.5], ['L7906', 6, 1.5], ['L7908', 8, 1.5], ['L7909', 9, 1.5], ['L7912', 12, 1.5], ['L7915', 15, 1.5], ['L7918', 18, 1.5], ['L7924', 24, 1.5]]),
  negReg('reg-79lxx', 'Small negative regulator 79Lxx (TO-92)', 'TO-92', [['79L05', 5, 0.1], ['79L09', 9, 0.1], ['79L12', 12, 0.1], ['79L15', 15, 0.1]]),
];
export const REG_MORE = {
  'reg-78xx': [['L7805CV', 'L7805CV 5 V regulator', 5, 2, 1.5], ['L7810', 'L7810 10 V regulator', 10, 2, 1.5], ['L7818', 'L7818 18 V regulator', 18, 2, 1.5], ['L7820', 'L7820 20 V regulator', 20, 2, 1.5],
    ['LM2937ET-5.0', 'LM2937 5 V LDO (500 mA)', 5, 0.5, 0.5], ['LM2937ET-3.3', 'LM2937 3.3 V LDO (500 mA)', 3.3, 0.5, 0.5], ['L78S05', 'L78S05 5 V (2 A)', 5, 2, 2], ['L78S12', 'L78S12 12 V (2 A)', 12, 2, 2]],
  'reg-ld1117': [['LD1117V18', 'LD1117V18 1.8 V LDO', 1.8, 1.1, 0.8], ['LD1117V25', 'LD1117V25 2.5 V LDO', 2.5, 1.1, 0.8], ['LM1084IT-3.3', 'LM1084 3.3 V LDO (5 A)', 3.3, 1.3, 5],
    ['LM1084IT-5.0', 'LM1084 5 V LDO (5 A)', 5, 1.3, 5], ['LM1085IT-3.3', 'LM1085 3.3 V LDO (3 A)', 3.3, 1.3, 3], ['LM1085IT-5.0', 'LM1085 5 V LDO (3 A)', 5, 1.3, 3], ['LM1086IT-3.3', 'LM1086 3.3 V LDO (1.5 A)', 3.3, 1.3, 1.5]],
  'reg-78lxx': [['78L06', '78L06 6 V (100 mA)', 6, 1.7, 0.1], ['78L08', '78L08 8 V (100 mA)', 8, 1.7, 0.1], ['78L15', '78L15 15 V (100 mA)', 15, 1.7, 0.1],
    ['LP2950-3.3', 'LP2950 3.3 V LDO (100 mA)', 3.3, 0.38, 0.1], ['LP2950-5.0', 'LP2950 5 V LDO (100 mA)', 5, 0.38, 0.1]],
  'reg-mcp1700': [['MCP1700-1802', 'MCP1700 1.8 V LDO', 1.8, 0.18, 0.25], ['MCP1700-2502', 'MCP1700 2.5 V LDO', 2.5, 0.18, 0.25], ['MCP1700-2802', 'MCP1700 2.8 V LDO', 2.8, 0.18, 0.25],
    ['MCP1702-3302', 'MCP1702 3.3 V LDO', 3.3, 0.65, 0.25], ['MCP1702-5002', 'MCP1702 5 V LDO', 5, 0.65, 0.25], ['HT7533', 'HT7533 3.3 V LDO', 3.3, 0.1, 0.1],
    ['HT7550', 'HT7550 5 V LDO', 5, 0.1, 0.1], ['HT7130', 'HT7130 3.0 V LDO', 3.0, 0.1, 0.03], ['HT7150', 'HT7150 5 V LDO', 5, 0.1, 0.03]],
};

// =================================================================== Hall sensors (flat SIP-3, leads 1.27 mm formed to 2.54)
const sip3 = memo((mark) => {
  const b = new MeshBuilder();
  b.add(new THREE.BoxGeometry(4.1, 3.0, 1.55), std(0x1d1e20, 0.7), mat(0, 4.6, 0));
  for (let i = 0; i < 3; i++) {
    const x0 = (i - 1) * 1.27, x = (i - 1) * P;
    b.add(leadGeometry([[x0, 3.1, 0], [x0, 2.3, 0], [x, 1.3, 0], [x, -INSERT, 0]], 0.2, 0.4), NICKEL);
  }
  const g = new THREE.Group();
  g.add(b.build({ name: 'sip3' }));
  const lab = marking(3.8, 2.4, [mark]);
  lab.position.set(0, 4.6, 0.79);
  g.add(lab);
  return g;
});
const hallPins = to92Pins(['VCC', 'GND', 'OUT'], { VCC: 'VCC', GND: 'GND', OUT: 'Output' });
const HALL = [
  family({
    type: 'hall-switch', name: 'Hall switch (A3144)', category: 'Sensors', pins: hallPins,
    description: 'Hall-effect switch with an open-collector output: OUT pulls LOW while a magnet\'s south pole is near the marked face (add a 10 kΩ pull-up). Set the field strength in Properties.',
    variants: [['A3144', 'A3144 unipolar switch', 'unipolar', 35], ['A3141', 'A3141 unipolar switch', 'unipolar', 17], ['A3142', 'A3142 unipolar switch', 'unipolar', 25],
      ['US1881', 'US1881 latch (bipolar)', 'latch', 10], ['SS441A', 'SS441A unipolar switch', 'unipolar', 18], ['OH137', 'OH137 unipolar switch', 'unipolar', 20]]
      .map(([mark, name, mode, bop]) => ({ id: mark, name, props: { mark, mode, bop, field: 0 } })),
    inspector: [{ key: 'field', label: 'Magnetic field (mT, + = south)', type: 'range', min: -100, max: 100, step: 1 }],
    roleLabels: { OUT: 'Output' },
    sim(ctx) {
      if (!ctx.powered('VCC', 'GND', 3)) return;
      ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 1000 }, 'supply');
      const s = ctx.state, f = ctx.props.field, b = ctx.props.bop;
      if (ctx.props.mode === 'latch') { if (f >= b) s.on = 1; else if (f <= -b) s.on = 0; } else s.on = f >= b ? 1 : f < b * 0.7 ? 0 : s.on || 0;
      if (s.on) ctx.add({ type: 'R', a: ctx.n('OUT'), b: ctx.n('GND'), r: 25 }, 'OUT');
    },
    info: (ctx) => `${ctx.props.field} mT → OUT ${ctx.state.on ? 'LOW' : 'open (HIGH with pull-up)'}`,
    summary: (p) => `${p.mark} Hall switch`,
    specs: (p) => ({ 'Part number': p.mark, Type: p.mode === 'latch' ? 'Bipolar latch (S on, N off)' : 'Unipolar switch (south pole)', 'Operate point': `${p.bop} mT`, Output: 'Open collector, 25 mA', Supply: '4.5–24 V', Pinout: 'VCC – GND – OUT (marked face toward you)' }),
    model: (p) => sip3(p.mark),
  }),
  family({
    type: 'hall-linear', name: 'Linear Hall sensor (SS49E)', category: 'Sensors', pins: hallPins,
    description: 'Ratiometric linear Hall sensor: OUT sits at VCC/2 with no field and moves about 1.4 mV per gauss (14 mV/mT at 5 V). Measure magnets and currents with analogRead().',
    variants: [['SS49E', 'SS49E linear Hall', 1.4], ['SS495A', 'SS495A linear Hall', 3.125], ['A1302', 'A1302 linear Hall', 1.3], ['A1324', 'A1324 linear Hall', 5]]
      .map(([mark, name, mvg]) => ({ id: mark, name, props: { mark, mvg, field: 0 } })),
    inspector: [{ key: 'field', label: 'Magnetic field (mT, + = south)', type: 'range', min: -100, max: 100, step: 1 }],
    roleLabels: { OUT: 'Output' },
    sim(ctx) {
      if (!ctx.powered('VCC', 'GND', 2.7)) return;
      const vcc = ctx.vd('VCC', 'GND');
      ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 800 }, 'supply');
      const v = Math.max(0.2, Math.min(vcc - 0.2, vcc / 2 + (ctx.props.mvg / 1000) * 10 * ctx.props.field * (vcc / 5)));
      ctx.add({ type: 'V', a: ctx.n('OUT'), b: ctx.n('GND'), v, r: 50 }, 'OUT');
    },
    info: (ctx) => `${ctx.props.field} mT → OUT ${ctx.vd('OUT', 'GND').toFixed(3)} V`,
    summary: (p) => `${p.mark} linear Hall sensor`,
    specs: (p) => ({ 'Part number': p.mark, Sensitivity: `${p.mvg} mV/G (at 5 V)`, 'Zero-field output': 'VCC / 2', Supply: '2.7–6.5 V', Pinout: 'VCC – GND – OUT (marked face toward you)' }),
    model: (p) => sip3(p.mark),
  }),
];

// =================================================================== light sensors: photodiode and phototransistor
const lensModel = memo((key) => {
  const [kind, color] = key.split('|');
  const b = new MeshBuilder();
  const body = new THREE.MeshPhysicalMaterial({ color: Number(color), roughness: 0.08, transmission: kind === 'pt' ? 0.4 : 0, thickness: 2, transparent: kind === 'pt', opacity: 0.92, clearcoat: 1 });
  if (kind === 'pd') {
    b.add(new THREE.BoxGeometry(5.4, 4.3, 3.2), body, mat(0, 3.6, 0));
    b.box(2.7, 2.7, 0.05, std(0x2b3440, 0.3, 0.4), mat(0, 3.7, 1.63));
  } else {
    b.add(new THREE.CylinderGeometry(2.5, 2.5, 5.6, 32), body, mat(0, 4.3, 0));
    b.add(new THREE.SphereGeometry(2.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), body, mat(0, 7.1, 0));
    b.add(new THREE.CylinderGeometry(2.85, 2.85, 1, 32, 1, false, 0.3, Math.PI * 2 - 0.6), body, mat(0, 1.9, 0));
  }
  for (const s of [-1, 1]) b.add(leadGeometry([[s * 1.27, kind === 'pd' ? 1.5 : 1.4, 0], [s * 1.27, -INSERT, 0]], 0.23, 0.3), NICKEL);
  const g = new THREE.Group();
  g.add(b.build({ name: 'opto' }));
  return g;
});
const lightPins = (a, k) => [{ id: a[0], label: a[1], x: -1.27, y: 0, z: 0, kind: 'lead' }, { id: k[0], label: k[1], x: 1.27, y: 0, z: 0, kind: 'lead' }];
const LIGHT = [
  family({
    type: 'phototransistor', name: 'Phototransistor (5 mm / 3 mm)', category: 'Sensors', pins: lightPins(['C', 'Collector (short lead, flat)'], ['E', 'Emitter (long lead)']),
    description: 'NPN phototransistor: light on the lens lets current flow C→E (about 1 mA per 1000 lux). Use it with a pull-up resistor; set the light level in Properties.',
    variants: [['PT334-6C', 'PT334-6C clear 5 mm', 0xf3f5f7, 1.0], ['PT204-6B', 'PT204-6B black (IR) 3 mm', 0x15161a, 0.8], ['L-53P3C', 'L-53P3C clear 5 mm', 0xf3f5f7, 1.2], ['TEFT4300', 'TEFT4300 3 mm', 0xf3f5f7, 0.6], ['SFH309', 'SFH309 3 mm', 0xf3f5f7, 0.8]]
      .map(([mark, name, color, k]) => ({ id: mark, name, props: { mark, color, k, lux: 300 } })),
    inspector: [{ key: 'lux', label: 'Light (lux)', type: 'range', min: 0, max: 10000, step: 10 }],
    roleLabels: { CE: 'Collector' },
    sim(ctx) {
      // Collector current ≈ k mA per 1000 lux, limited by the external circuit (modelled as a current-limited switch).
      const i = Math.max(1e-7, ctx.props.k * 1e-6 * ctx.props.lux);
      const vce = Math.max(0.15, ctx.vd('C', 'E'));
      ctx.add({ type: 'R', a: ctx.n('C'), b: ctx.n('E'), r: Math.max(80, vce / i) }, 'CE');
    },
    info: (ctx) => `${ctx.props.lux} lux · Vce ${ctx.vd('C', 'E').toFixed(2)} V`,
    summary: (p) => `${p.mark} phototransistor`,
    specs: (p) => ({ 'Part number': p.mark, Type: 'NPN phototransistor', Sensitivity: `≈ ${p.k} mA per 1000 lux`, 'Peak wavelength': p.color === 0x15161a ? '940 nm (IR, daylight filter)' : '880 nm', Pinout: 'Short lead / flat = collector' }),
    model: (p) => lensModel(`pt|${p.color}`),
  }),
  family({
    type: 'photodiode', name: 'Photodiode BPW34', category: 'Sensors', pins: lightPins(['A', 'Anode'], ['K', 'Cathode (marked)']),
    description: 'Large-area PIN photodiode: produces a reverse current proportional to light (≈ 50 nA per lux… 70 µA in daylight). Read it with an op-amp transimpedance amplifier or a high-value resistor.',
    variants: [['BPW34', 'BPW34 PIN photodiode', 0.075], ['BPW21R', 'BPW21R photodiode', 0.009], ['SFH203', 'SFH203 photodiode', 0.08]].map(([mark, name, k]) => ({ id: mark, name, props: { mark, k, lux: 300 } })),
    inspector: [{ key: 'lux', label: 'Light (lux)', type: 'range', min: 0, max: 10000, step: 10 }],
    roleLabels: { D: 'Diode', PH: 'Photocurrent' },
    sim(ctx) {
      ctx.add(siliconDiode(ctx.n('A'), ctx.n('K')), 'D');
      // Photocurrent flows from K to A inside the diode (reverse direction), as a current source.
      ctx.add({ type: 'I', a: ctx.n('K'), b: ctx.n('A'), i: ctx.props.k * 1e-6 * ctx.props.lux }, 'PH');
    },
    info: (ctx) => `${ctx.props.lux} lux → ${(ctx.props.k * ctx.props.lux).toFixed(1)} µA`,
    summary: (p) => `${p.mark} photodiode`,
    specs: (p) => ({ 'Part number': p.mark, Type: 'PIN photodiode', Sensitivity: `≈ ${(p.k * 1000).toFixed(0)} nA per lux`, Pinout: 'Cathode marked' }),
    model: () => lensModel('pd|0x10121a'),
  }),
];

export const SEMIS = [...BJT, ...FET, diode, zener1w, zener05, tvsP6, tvs15, ...BRIDGES, ...THYRISTORS, tl431, ...LIGHT];
export const SEMI_POWER = [...REG_NEG];
export const SEMI_SENSORS = [...HALL];
