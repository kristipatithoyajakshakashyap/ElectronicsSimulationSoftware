// Integrated circuits in DIP packages. Chips that share a pinout (and differ only by part number / logic
// function / ratings) are ONE component with a "Part number" picker in Properties; a different pinout is a
// separate component. Logic, multiplexers, op-amps, comparators, instrumentation amps, LED bar drivers,
// gate drivers and optocouplers are simulated; the rest (MCUs, memories, converters, interface chips,
// timers needing transient analysis) are shown with their exact datasheet pinout.
import { diodeIs } from '../../circuit/mna.ts';
import { drive } from './ics.js';
import { P, INSERT, dip, dipPins, to220, inlinePins, multiwatt, multiwattPins, oscCan, oscPins } from './packages.js';

const amps = (a) => (a >= 1 ? `${a} A` : `${Math.round(a * 1000)} mA`);
/** "ID=Label_text ID2 …" -> [[id, label]] */
const pinList = (s) => s.trim().split(/\s+/).map((t) => { const [id, l] = t.split('='); return [id, (l ?? id).replace(/_/g, ' ')]; });
/** Variants: [mark, name, props] rows or a comma list of marks. */
const vars = (rows) => (typeof rows === 'string' ? rows.split(',').map((m) => [m.trim(), m.trim(), {}]) : rows)
  .map(([mark, name, props = {}]) => ({ id: mark, name: name || mark, props: { mark, ...props } }));

const NOT_SIM = ' Shown in 3D with its exact datasheet pinout; its internal function is not simulated.';
const FN = {
  nand: (a) => !a.every(Boolean), and: (a) => a.every(Boolean), or: (a) => a.some(Boolean), nor: (a) => !a.some(Boolean),
  xor: (a) => a.filter(Boolean).length % 2 === 1, xnor: (a) => a.filter(Boolean).length % 2 === 0, inv: (a) => !a[0], buf: (a) => !!a[0],
};
const FN_NAME = { nand: 'NAND', and: 'AND', or: 'OR', nor: 'NOR', xor: 'XOR', xnor: 'XNOR', inv: 'inverter', buf: 'buffer' };

/**
 * One DIP chip. pins: "ID=Label …" in pin order. variants: rows / mark list (first = default).
 * logic(L, s, props) -> { pin: level | null } for logic chips; edges { PIN: (s, L, rising, props) } for clocks.
 * sim(ctx) for analog chips. Neither -> 3D only.
 */
function chip({ type, name, pins, wide = false, maker = '', variants, description, logic, edges, sim, vcc = 'VCC', gnd = 'GND', cmos = false, openDrain, specs, info, groups, category = 'ICs', ...rest }) {
  const list = pinList(pins);
  const n = list.length;
  const vs = vars(variants);
  const simulated = !!(logic || sim);
  const def = {
    type, name, category, simulated, leaded: true, insertDepth: INSERT,
    description: simulated ? description : description + NOT_SIM,
    variants: vs, defaults: { ...vs[0].props }, modelProps: ['mark'],
    pins: () => dipPins(list, { wide }),
    groups: groups ? () => groups : undefined,
    value: (p) => p.mark,
    summary: (p) => `${p.mark} ${name.replace(/\s*\(.*\)$/, '')}`,
    build: (p) => dip(p.mark || vs[0].props.mark, n, { wide, maker: p.maker || maker }),
    specs: (p) => ({ 'Part number': p.mark, ...(specs ? specs(p) : {}), Package: `DIP-${n} (${wide ? '0.6"' : '0.3"'} rows)`, Pinout: list.map(([id], i) => `${i + 1} ${id}`).join(', ') }),
    ...rest,
  };
  if (logic) {
    const minV = cmos ? 2.5 : 2;
    const od = (props, pin) => props.od || openDrain?.includes(pin);
    def.onPin = edges ? (ctx, pin, level) => {
      if (!edges[pin]) return;
      const s = ctx.state, prev = s[`_${pin}`] ?? 0;
      s[`_${pin}`] = level;
      if (prev === level) return;
      edges[pin](s, (q) => ctx.logic(q), level === 1, ctx.props);
      ctx.sim.invalidate();
    } : undefined;
    def.sim = (ctx) => {
      if (!ctx.powered(vcc, gnd, minV)) return;
      ctx.add({ type: 'R', a: ctx.n(vcc), b: ctx.n(gnd), r: 50000 }, 'supply');
      const out = logic((q) => ctx.logic(q), ctx.state, ctx.props);
      for (const [pin, lvl] of Object.entries(out)) {
        if (lvl === null || lvl === undefined) continue;
        if (od(ctx.props, pin)) { if (!lvl) ctx.add({ type: 'R', a: ctx.n(pin), b: ctx.n(gnd), r: 30 }, pin); continue; }
        drive(ctx, pin, lvl, vcc, gnd);
      }
    };
    if (edges) {
      // Clock edges that come from other chips or switches (not an MCU pin) are caught each frame.
      def.visual = (ctx) => {
        if (!ctx.powered(vcc, gnd, minV)) return;
        for (const pin of Object.keys(edges)) {
          const lvl = ctx.logic(pin), prev = ctx.state[`_${pin}`];
          if (prev === undefined) { ctx.state[`_${pin}`] = lvl; continue; }
          if (prev !== lvl) { ctx.state[`_${pin}`] = lvl; edges[pin](ctx.state, (q) => ctx.logic(q), lvl === 1, ctx.props); ctx.sim.invalidate(); }
        }
      };
    }
    def.info = info || ((ctx) => Object.entries(logic((q) => ctx.logic(q), { ...ctx.state }, ctx.props)).slice(0, 8).map(([k, v]) => `${k}=${v === null ? 'Z' : v ? 1 : 0}`).join(' '));
  } else if (sim) {
    def.sim = sim;
    if (info) def.info = info;
  }
  return def;
}
const bits = (L, names) => names.reduce((v, nm, i) => v | (L(nm) ? 1 << i : 0), 0);
const outBits = (names, v, inv = false) => Object.fromEntries(names.map((nm, i) => [nm, !!((v >> i) & 1) !== inv]));
const gateRows = (rows) => rows.map(([mark, fn, od, note]) => [mark, `${mark} ${note || ''}${FN_NAME[fn]}${od ? ' (open drain)' : ''}`.replace(/\s+/g, ' '), { fn, od: od ? 1 : 0 }]);
const gateSpecs = (p) => ({ Function: `${FN_NAME[p.fn]}${p.od ? ', open-drain outputs (need pull-ups)' : ''}`, Family: /^CD|^HEF/.test(p.mark) ? 'CMOS 4000 (3–15 V)' : /LS/.test(p.mark) ? 'TTL 74LS (5 V)' : /HCT/.test(p.mark) ? '74HCT (5 V, TTL inputs)' : '74HC (2–6 V)' });

// =================================================================== gates
const QUAD74 = '1A 1B 1Y 2A 2B 2Y GND 3Y 3A 3B 4Y 4A 4B VCC';
const QUAD4000 = '1A 1B 1Y 2Y 2A 2B GND=VSS 3A 3B 3Y 4Y 4A 4B VCC=VDD';
const quadLogic = (L, s, p) => Object.fromEntries([1, 2, 3, 4].map((g) => [`${g}Y`, FN[p.fn]([L(`${g}A`), L(`${g}B`)])]));
const GATES = [
  chip({
    type: 'ic-quad-gate', name: 'Quad 2-input gate (74xx00 pinout)', pins: QUAD74, logic: quadLogic, specs: gateSpecs,
    description: 'Four 2-input gates, 74xx00 pinout: NAND 00, AND 08, OR 32, XOR 86, Schmitt NAND 132, open-drain 03 / 09. Pick the part number to change the logic function.',
    variants: gateRows([['74HC00', 'nand'], ['74HCT00', 'nand'], ['74LS00', 'nand'], ['74HC08', 'and'], ['74HCT08', 'and'], ['74LS08', 'and'], ['74HC32', 'or'], ['74HCT32', 'or'], ['74LS32', 'or'],
      ['74HC86', 'xor'], ['74HCT86', 'xor'], ['74LS86', 'xor'], ['74HC132', 'nand', 0, 'Schmitt-trigger'], ['74LS132', 'nand', 0, 'Schmitt-trigger'],
      ['74HC03', 'nand', 1], ['74LS03', 'nand', 1], ['74HC09', 'and', 1], ['74LS09', 'and', 1], ['74ACT00', 'nand'], ['74ACT08', 'and'], ['74ACT32', 'or'], ['74ACT86', 'xor']]),
  }),
  chip({
    type: 'ic-quad-gate-4000', name: 'Quad 2-input gate (4000 pinout)', pins: QUAD4000, logic: quadLogic, specs: gateSpecs, cmos: true,
    description: 'Four 2-input gates with the CD4011 pinout (outputs on pins 3, 4, 10, 11): CD4011 NAND, CD4001 NOR, CD4081 AND, CD4071 OR, CD4070/4030 XOR, CD4077 XNOR, CD4093 Schmitt NAND, and the 74HC7266 / 74LS266 XNORs.',
    variants: gateRows([['CD4011', 'nand'], ['HEF4011', 'nand'], ['CD4001', 'nor'], ['HEF4001', 'nor'], ['CD4081', 'and'], ['HEF4081', 'and'], ['CD4071', 'or'], ['HEF4071', 'or'],
      ['CD4070', 'xor'], ['CD4030', 'xor'], ['HEF4070', 'xor'], ['CD4077', 'xnor'], ['CD4093', 'nand', 0, 'Schmitt-trigger'], ['HEF4093', 'nand', 0, 'Schmitt-trigger'],
      ['74HC7266', 'xnor'], ['74HC266', 'xnor', 1], ['74LS266', 'xnor', 1]]),
  }),
  chip({
    type: 'ic-hex-gate', name: 'Hex inverter / buffer (74xx04 pinout)', pins: '1A 1Y 2A 2Y 3A 3Y GND 4Y 4A 5Y 5A 6Y 6A VCC', specs: gateSpecs,
    logic: (L, s, p) => Object.fromEntries([1, 2, 3, 4, 5, 6].map((g) => [`${g}Y`, FN[p.fn]([L(`${g}A`)])])),
    description: 'Six inverters or buffers: 74HC04, 74HC14 Schmitt, open-drain 05/06/07/17, and the CMOS CD4069 / CD40106 / CD4584 (same pinout, VDD on 14).',
    variants: gateRows([['74HC04', 'inv'], ['74HCT04', 'inv'], ['74LS04', 'inv'], ['74AC04', 'inv'], ['74HC14', 'inv', 0, 'Schmitt-trigger'], ['74HCT14', 'inv', 0, 'Schmitt-trigger'], ['74LS14', 'inv', 0, 'Schmitt-trigger'],
      ['74HC05', 'inv', 1], ['74LS05', 'inv', 1], ['74LS06', 'inv', 1, 'high-voltage'], ['74HC07', 'buf', 1], ['74LS07', 'buf', 1, 'high-voltage'], ['74LS17', 'buf', 1, 'high-voltage'],
      ['CD4069UB', 'inv'], ['HEF4069', 'inv'], ['CD40106B', 'inv', 0, 'Schmitt-trigger'], ['CD4584B', 'inv', 0, 'Schmitt-trigger']]),
  }),
  chip({
    type: 'ic-triple-gate', name: 'Triple 3-input gate (74xx10 pinout)', pins: '1A 1B 2A 2B 2C 2Y GND 3Y 3A 3B 3C 1Y 1C VCC', specs: gateSpecs,
    logic: (L, s, p) => Object.fromEntries([1, 2, 3].map((g) => [`${g}Y`, FN[p.fn]([L(`${g}A`), L(`${g}B`), L(`${g}C`)])])),
    description: 'Three 3-input gates: 74HC10 NAND, 74HC11 AND, 74HC27 NOR.',
    variants: gateRows([['74HC10', 'nand'], ['74LS10', 'nand'], ['74HC11', 'and'], ['74LS11', 'and'], ['74HC27', 'nor'], ['74LS27', 'nor']]),
  }),
  chip({
    type: 'ic-dual4-gate', name: 'Dual 4-input gate (74xx20 pinout)', pins: '1A 1B NC1=NC 1C 1D 1Y GND 2Y 2A 2B NC2=NC 2C 2D VCC', specs: gateSpecs,
    logic: (L, s, p) => Object.fromEntries([1, 2].map((g) => [`${g}Y`, FN[p.fn](['A', 'B', 'C', 'D'].map((c) => L(`${g}${c}`)))])),
    description: 'Two 4-input gates: 74HC20 NAND, 74HC21 AND.',
    variants: gateRows([['74HC20', 'nand'], ['74LS20', 'nand'], ['74HC21', 'and'], ['74LS21', 'and']]),
  }),
  chip({
    type: 'ic-dual4-gate-4000', name: 'Dual 4-input gate (4000 pinout)', pins: '1Y 1A 1B 1C 1D NC1=NC GND=VSS NC2=NC 2A 2B 2C 2D 2Y VCC=VDD', specs: gateSpecs, cmos: true,
    logic: (L, s, p) => Object.fromEntries([1, 2].map((g) => [`${g}Y`, FN[p.fn](['A', 'B', 'C', 'D'].map((c) => L(`${g}${c}`)))])),
    description: 'Two 4-input CMOS gates: CD4012 NAND, CD4002 NOR, CD4082 AND, CD4072 OR (74HC4002 is the HC version of the 4002).',
    variants: gateRows([['CD4012', 'nand'], ['CD4002', 'nor'], ['74HC4002', 'nor'], ['CD4082', 'and'], ['CD4072', 'or']]),
  }),
  chip({
    type: 'ic-74hc30', name: '8-input NAND (74xx30)', pins: 'A B C D E F GND Y NC1=NC NC2=NC G H NC3=NC VCC', variants: '74HC30,74LS30',
    logic: (L) => ({ Y: !['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].every((c) => L(c)) }),
    description: 'One 8-input NAND gate: output LOW only when all eight inputs are HIGH (address decoding).',
  }),
  chip({
    type: 'ic-cd4049', name: 'Hex inverter / buffer (CD4049 / CD4050)', pins: 'VCC=VDD 1Y 1A 2Y 2A 3Y 3A GND=VSS 4A 4Y 5A 5Y NC1=NC 6A 6Y NC2=NC', cmos: true, specs: gateSpecs,
    logic: (L, s, p) => Object.fromEntries([1, 2, 3, 4, 5, 6].map((g) => [`${g}Y`, FN[p.fn]([L(`${g}A`)])])),
    description: 'Six CMOS inverters (CD4049) or buffers (CD4050) in DIP-16 with VDD on pin 1. Their inputs accept up to 15 V even at a lower VDD: a classic 5 V → 3.3 V level shifter.',
    variants: gateRows([['CD4049UB', 'inv'], ['HEF4049', 'inv'], ['74HC4049', 'inv'], ['CD4050B', 'buf'], ['HEF4050', 'buf'], ['74HC4050', 'buf']]),
  }),
];

// =================================================================== flip-flops, latches, registers
const jkStep = (q, j, k) => (j && k ? (q ? 0 : 1) : j ? 1 : k ? 0 : q);
const SEQ = [
  chip({
    type: 'ic-cd4027', name: 'Dual JK flip-flop (CD4027)', cmos: true, variants: 'CD4027,HEF4027',
    pins: '2Q 2QN=2Q̅ 2CLK 2RST=2RESET 2K 2J 2SET GND=VSS 1SET 1J 1K 1RST=1RESET 1CLK 1QN=1Q̅ 1Q VCC=VDD',
    description: 'Two JK flip-flops, rising-edge clocked, with active-HIGH SET and RESET. J=K=1 toggles on every clock: the classic divide-by-2.',
    edges: Object.fromEntries([1, 2].map((g) => [`${g}CLK`, (s, L, up) => { if (up && !L(`${g}SET`) && !L(`${g}RST`)) s[`q${g}`] = jkStep(s[`q${g}`] || 0, L(`${g}J`), L(`${g}K`)); }])),
    logic: (L, s) => {
      for (const g of [1, 2]) { if (L(`${g}SET`)) s[`q${g}`] = 1; else if (L(`${g}RST`)) s[`q${g}`] = 0; }
      return { '1Q': !!s.q1, '1QN': !s.q1, '2Q': !!s.q2, '2QN': !s.q2 };
    },
  }),
  chip({
    type: 'ic-74hc112', name: 'Dual JK flip-flop (74xx112)', variants: '74HC112,74LS112',
    pins: '1CLK=1CLK̅ 1K 1J 1PRE=1PRE̅ 1Q 1QN=1Q̅ 2QN=2Q̅ GND 2Q 2PRE=2PRE̅ 2J 2K 2CLK=2CLK̅ 2CLR=2CLR̅ 1CLR=1CLR̅ VCC',
    description: 'Two JK flip-flops clocked on the FALLING edge, with active-LOW preset and clear.',
    edges: Object.fromEntries([1, 2].map((g) => [`${g}CLK`, (s, L, up) => { if (!up && L(`${g}PRE`) && L(`${g}CLR`)) s[`q${g}`] = jkStep(s[`q${g}`] || 0, L(`${g}J`), L(`${g}K`)); }])),
    logic: (L, s) => {
      for (const g of [1, 2]) { if (!L(`${g}CLR`)) s[`q${g}`] = 0; else if (!L(`${g}PRE`)) s[`q${g}`] = 1; }
      return { '1Q': !!s.q1, '1QN': !s.q1, '2Q': !!s.q2, '2QN': !s.q2 };
    },
  }),
  chip({
    type: 'ic-74hc174', name: 'Hex D flip-flop (74xx174)', variants: '74HC174,74LS174', pins: 'MR=MR̅ Q0 D0 D1 Q1 D2 Q2 GND CP Q3 D3 Q4 D4 D5 Q5 VCC',
    description: 'Six D flip-flops sharing one clock: on each rising CP the six D inputs are stored. MR̅ LOW clears all.',
    edges: { CP: (s, L, up) => { if (up && L('MR')) s.q = bits(L, ['D0', 'D1', 'D2', 'D3', 'D4', 'D5']); } },
    logic: (L, s) => { if (!L('MR')) s.q = 0; return outBits(['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5'], s.q || 0); },
  }),
  chip({
    type: 'ic-74hc175', name: 'Quad D flip-flop (74xx175)', variants: '74HC175,74LS175', pins: 'MR=MR̅ Q0 Q0N=Q̅0 D0 D1 Q1N=Q̅1 Q1 GND CP Q2 Q2N=Q̅2 D2 D3 Q3N=Q̅3 Q3 VCC',
    description: 'Four D flip-flops with true and complement outputs, common clock and active-LOW clear.',
    edges: { CP: (s, L, up) => { if (up && L('MR')) s.q = bits(L, ['D0', 'D1', 'D2', 'D3']); } },
    logic: (L, s) => { if (!L('MR')) s.q = 0; const q = s.q || 0; return { ...outBits(['Q0', 'Q1', 'Q2', 'Q3'], q), ...outBits(['Q0N', 'Q1N', 'Q2N', 'Q3N'], q, true) }; },
  }),
  chip({
    type: 'ic-74hc273', name: 'Octal D flip-flop with clear (74xx273)', variants: '74HC273,74LS273', pins: 'MR=MR̅ Q0 D0 D1 Q1 Q2 D2 D3 Q3 GND CP Q4 D4 D5 Q5 Q6 D6 D7 Q7 VCC',
    description: 'Eight D flip-flops: stores a byte on each rising CP edge; MR̅ LOW clears.',
    edges: { CP: (s, L, up) => { if (up && L('MR')) s.q = bits(L, ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7']); } },
    logic: (L, s) => { if (!L('MR')) s.q = 0; return outBits(['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'], s.q || 0); },
  }),
  chip({
    type: 'ic-74hc373', name: 'Octal latch / flip-flop (74xx373 / 374)', pins: 'OE=OE̅ Q0 D0 D1 Q1 Q2 D2 D3 Q3 GND LE=LE_/_CP Q4 D4 D5 Q5 Q6 D6 D7 Q7 VCC',
    variants: [['74HC373', '74HC373 transparent latch', { edge: 0 }], ['74LS373', '74LS373 transparent latch', { edge: 0 }], ['74HC374', '74HC374 edge-triggered flip-flop', { edge: 1 }], ['74LS374', '74LS374 edge-triggered flip-flop', { edge: 1 }]],
    description: 'Eight tri-state latches (373: Q follows D while LE is HIGH) or flip-flops (374: stored on the rising CP edge). OE̅ HIGH floats the outputs.',
    edges: { LE: (s, L, up, p) => { if (p.edge && up) s.q = bits(L, ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7']); } },
    logic: (L, s, p) => {
      if (!p.edge && L('LE')) s.q = bits(L, ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7']);
      if (L('OE')) return Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`Q${i}`, null]));
      return outBits(['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'], s.q || 0);
    },
  }),
  chip({
    type: 'ic-74hc573', name: 'Octal latch / flip-flop flow-through (74xx573 / 574)', pins: 'OE=OE̅ D0 D1 D2 D3 D4 D5 D6 D7 GND LE=LE_/_CP Q7 Q6 Q5 Q4 Q3 Q2 Q1 Q0 VCC',
    variants: [['74HC573', '74HC573 transparent latch', { edge: 0 }], ['74HCT573', '74HCT573 transparent latch', { edge: 0 }], ['74HC574', '74HC574 edge-triggered flip-flop', { edge: 1 }], ['74HCT574', '74HCT574 edge-triggered flip-flop', { edge: 1 }]],
    description: 'Like the 373/374 but with inputs on one side and outputs on the other (easy PCB routing).',
    edges: { LE: (s, L, up, p) => { if (p.edge && up) s.q = bits(L, ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7']); } },
    logic: (L, s, p) => {
      if (!p.edge && L('LE')) s.q = bits(L, ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7']);
      if (L('OE')) return Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`Q${i}`, null]));
      return outBits(['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'], s.q || 0);
    },
  }),
  chip({
    type: 'ic-74hc259', name: '8-bit addressable latch (74xx259)', variants: '74HC259,74LS259,CD4099', pins: 'A0 A1 A2 Q0 Q1 Q2 Q3 GND Q4 Q5 Q6 Q7 D LE=LE̅ MR=MR̅ VCC',
    description: 'Writes D into the output selected by A0–A2 while LE̅ is LOW; MR̅ LOW clears (or, with LE̅ LOW, acts as a 1-of-8 demultiplexer).',
    logic: (L, s) => {
      const a = bits(L, ['A0', 'A1', 'A2']);
      let q = s.q || 0;
      if (!L('MR') && L('LE')) q = 0;
      else if (!L('MR') && !L('LE')) q = L('D') ? 1 << a : 0;
      else if (!L('LE')) q = L('D') ? q | (1 << a) : q & ~(1 << a);
      s.q = q;
      return outBits(['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'], q);
    },
  }),
  chip({
    type: 'ic-74hc194', name: '4-bit universal shift register (74xx194)', variants: '74HC194,74LS194', pins: 'MR=MR̅ DSR D0 D1 D2 D3 DSL GND S0 S1 CP Q3 Q2 Q1 Q0 VCC',
    description: 'Shift left, shift right, parallel load or hold, chosen by S1 S0 (00 hold, 01 right, 10 left, 11 load) on each rising CP.',
    edges: {
      CP: (s, L, up) => {
        if (!up || !L('MR')) return;
        const q = s.q || 0, m = L('S0') + 2 * L('S1');
        if (m === 1) s.q = ((q << 1) | L('DSR')) & 15;
        else if (m === 2) s.q = (q >> 1) | (L('DSL') << 3);
        else if (m === 3) s.q = bits(L, ['D0', 'D1', 'D2', 'D3']);
      },
    },
    logic: (L, s) => { if (!L('MR')) s.q = 0; return outBits(['Q0', 'Q1', 'Q2', 'Q3'], s.q || 0); },
  }),
  chip({
    type: 'ic-74hc4094', name: '8-bit shift register with latch (4094)', cmos: true, variants: 'CD4094,HEF4094,74HC4094',
    pins: 'STR D CP QP0=Q1 QP1=Q2 QP2=Q3 QP3=Q4 GND=VSS QS1=QS QS2=Q̅S QP7=Q8 QP6=Q7 QP5=Q6 QP4=Q5 OE VCC=VDD',
    description: 'Serial in on D at each rising CP; while STROBE is HIGH the outputs follow the register. OE LOW floats Q1–Q8. QS / Q̅S cascade to the next chip.',
    edges: { CP: (s, L, up) => { if (up) { s.sr = (((s.sr || 0) << 1) | L('D')) & 255; s.qs = ((s.sr >> 7) & 1); } else s.qs2 = ((s.sr || 0) >> 7) & 1; } },
    logic: (L, s) => {
      if (L('STR')) s.st = s.sr || 0;
      const o = L('OE') ? outBits(['QP0', 'QP1', 'QP2', 'QP3', 'QP4', 'QP5', 'QP6', 'QP7'], s.st || 0) : Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`QP${i}`, null]));
      return { ...o, QS1: !!s.qs, QS2: !!s.qs2 };
    },
  }),
  chip({
    type: 'ic-cd4015', name: 'Dual 4-bit shift register (CD4015)', cmos: true, variants: 'CD4015,HEF4015', pins: 'CLKB Q4B Q3A Q2A Q1A RSTA DA GND=VSS CLKA Q4A Q3B Q2B Q1B RSTB DB VCC=VDD',
    description: 'Two serial-in, parallel-out 4-bit registers: D shifts into Q1 on each rising CLK; RESET HIGH clears.',
    edges: Object.fromEntries(['A', 'B'].map((g) => [`CLK${g}`, (s, L, up) => { if (up && !L(`RST${g}`)) s[g] = (((s[g] || 0) << 1) | L(`D${g}`)) & 15; }])),
    logic: (L, s) => {
      const o = {};
      for (const g of ['A', 'B']) { if (L(`RST${g}`)) s[g] = 0; Object.assign(o, outBits([`Q1${g}`, `Q2${g}`, `Q3${g}`, `Q4${g}`], s[g] || 0)); }
      return o;
    },
  }),
  chip({
    type: 'ic-cd4021', name: '8-bit parallel-in shift register (CD4021)', cmos: true, variants: 'CD4021,HEF4021', pins: 'P8 Q6 Q8 P4 P3 P2 P1 GND=VSS PS=P/S CLK SER Q7 P5 P6 P7 VCC=VDD',
    description: 'Reads 8 inputs (NES controller chip): P/S HIGH loads P1–P8, then each rising CLK shifts toward Q8 with SER entering stage 1.',
    edges: { CLK: (s, L, up) => { if (up && !L('PS')) s.sr = (((s.sr || 0) << 1) | L('SER')) & 255; } },
    logic: (L, s) => {
      if (L('PS')) s.sr = bits(L, ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']);
      const v = s.sr || 0;
      return { Q6: !!((v >> 5) & 1), Q7: !!((v >> 6) & 1), Q8: !!((v >> 7) & 1) };
    },
  }),
];

// =================================================================== counters
const COUNT = [
  chip({
    type: 'ic-74hc161', name: '4-bit synchronous counter (74xx161 / 163 / 160 / 162)', pins: 'MR=MR̅ CP D0 D1 D2 D3 CEP GND PE=PE̅ CET Q3 Q2 Q1 Q0 TC VCC',
    variants: [['74HC161', '74HC161 binary, async clear', { mod: 16, sync: 0 }], ['74LS161', '74LS161 binary, async clear', { mod: 16, sync: 0 }], ['74HC163', '74HC163 binary, sync clear', { mod: 16, sync: 1 }],
      ['74LS163', '74LS163 binary, sync clear', { mod: 16, sync: 1 }], ['74HC160', '74HC160 decade, async clear', { mod: 10, sync: 0 }], ['74HC162', '74HC162 decade, sync clear', { mod: 10, sync: 1 }]],
    description: 'Presettable synchronous counter: counts on the rising CP while CEP and CET are HIGH; PE̅ LOW loads D0–D3; TC goes HIGH at the last count for cascading.',
    edges: {
      CP: (s, L, up, p) => {
        if (!up) return;
        if (p.sync && !L('MR')) s.c = 0;
        else if (!L('PE')) s.c = bits(L, ['D0', 'D1', 'D2', 'D3']);
        else if (L('CEP') && L('CET')) s.c = ((s.c || 0) + 1) % p.mod;
      },
    },
    logic: (L, s, p) => { if (!p.sync && !L('MR')) s.c = 0; const c = s.c || 0; return { ...outBits(['Q0', 'Q1', 'Q2', 'Q3'], c), TC: !!L('CET') && c === p.mod - 1 }; },
  }),
  chip({
    type: 'ic-74hc191', name: 'Up/down counter, single clock (74xx191 / 190)', pins: 'D1 Q1 Q0 CE=CE̅ UD=U/D̅ Q2 Q3 GND D3 D2 PL=PL̅ TC RC=RC̅ CP D0 VCC',
    variants: [['74HC191', '74HC191 binary', { mod: 16 }], ['74LS191', '74LS191 binary', { mod: 16 }], ['74HC190', '74HC190 decade', { mod: 10 }], ['74LS190', '74LS190 decade', { mod: 10 }]],
    description: 'Counts up (U/D̅ LOW) or down (HIGH) on each rising CP while CE̅ is LOW. PL̅ LOW loads D0–D3 asynchronously.',
    edges: { CP: (s, L, up, p) => { if (up && !L('CE') && L('PL')) s.c = ((s.c || 0) + (L('UD') ? p.mod - 1 : 1)) % p.mod; } },
    logic: (L, s, p) => {
      if (!L('PL')) s.c = bits(L, ['D0', 'D1', 'D2', 'D3']) % p.mod;
      const c = s.c || 0, tc = L('UD') ? c === 0 : c === p.mod - 1;
      return { ...outBits(['Q0', 'Q1', 'Q2', 'Q3'], c), TC: tc, RC: !(tc && !L('CE') && !L('CP')) };
    },
  }),
  chip({
    type: 'ic-74hc193', name: 'Up/down counter, dual clock (74xx193 / 192)', pins: 'D1 Q1 Q0 CPD CPU Q2 Q3 GND D3 D2 PL=PL̅ TCU=TCU̅ TCD=TCD̅ MR D0 VCC',
    variants: [['74HC193', '74HC193 binary', { mod: 16 }], ['74LS193', '74LS193 binary', { mod: 16 }], ['74HC192', '74HC192 decade', { mod: 10 }], ['74LS192', '74LS192 decade', { mod: 10 }]],
    description: 'Separate count-up (CPU) and count-down (CPD) clocks, asynchronous MR (HIGH) and parallel load (PL̅ LOW). TCU̅ / TCD̅ cascade to the next counter.',
    edges: {
      CPU: (s, L, up, p) => { if (up && L('CPD') && L('PL') && !L('MR')) s.c = ((s.c || 0) + 1) % p.mod; },
      CPD: (s, L, up, p) => { if (up && L('CPU') && L('PL') && !L('MR')) s.c = ((s.c || 0) + p.mod - 1) % p.mod; },
    },
    logic: (L, s, p) => {
      if (L('MR')) s.c = 0; else if (!L('PL')) s.c = bits(L, ['D0', 'D1', 'D2', 'D3']) % p.mod;
      const c = s.c || 0;
      return { ...outBits(['Q0', 'Q1', 'Q2', 'Q3'], c), TCU: !(c === p.mod - 1 && !L('CPU')), TCD: !(c === 0 && !L('CPD')) };
    },
  }),
  chip({
    type: 'ic-74hc390', name: 'Dual decade counter (74xx390)', variants: '74HC390,74LS390', pins: '1CP0=1CP̅0 1MR 1Q0 1CP1=1CP̅1 1Q1 1Q2 1Q3 GND 2Q3 2Q2 2Q1 2CP1=2CP̅1 2Q0 2MR 2CP0=2CP̅0 VCC',
    description: 'Each half is a ÷2 (CP̅0 → Q0) plus a ÷5 (CP̅1 → Q1–Q3), both counting on falling edges. Tie Q0 to CP̅1 for a BCD decade counter. MR HIGH clears.',
    edges: Object.fromEntries([1, 2].flatMap((g) => [
      [`${g}CP0`, (s, L, up) => { if (!up && !L(`${g}MR`)) s[`a${g}`] = (s[`a${g}`] || 0) ^ 1; }],
      [`${g}CP1`, (s, L, up) => { if (!up && !L(`${g}MR`)) s[`b${g}`] = ((s[`b${g}`] || 0) + 1) % 5; }],
    ])),
    logic: (L, s) => {
      const o = {};
      for (const g of [1, 2]) {
        if (L(`${g}MR`)) { s[`a${g}`] = 0; s[`b${g}`] = 0; }
        o[`${g}Q0`] = !!s[`a${g}`];
        Object.assign(o, outBits([`${g}Q1`, `${g}Q2`, `${g}Q3`], s[`b${g}`] || 0));
      }
      return o;
    },
  }),
  chip({
    type: 'ic-cd4020', name: '14-stage binary counter (CD4020)', cmos: true, variants: 'CD4020,HEF4020,74HC4020', pins: 'Q12 Q13 Q14 Q6 Q5 Q7 Q4 GND=VSS Q1 CP=CP̅ MR Q9 Q8 Q10 Q11 VCC=VDD',
    description: 'Ripple counter / frequency divider: counts falling clock edges; Q1 = ÷2 … Q14 = ÷16384 (Q2 and Q3 are not brought out). MR HIGH resets.',
    edges: { CP: (s, L, up) => { if (!up && !L('MR')) s.c = ((s.c || 0) + 1) & 16383; } },
    logic: (L, s) => { if (L('MR')) s.c = 0; const c = s.c || 0; return Object.fromEntries([1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((k) => [`Q${k}`, !!((c >> (k - 1)) & 1)])); },
    info: (ctx) => `Count ${ctx.state.c || 0}`,
  }),
  chip({
    type: 'ic-cd4024', name: '7-stage binary counter (CD4024)', cmos: true, variants: 'CD4024,HEF4024,74HC4024', pins: 'CP=CP̅ MR Q7 Q6 Q5 Q4 GND=VSS NC1=NC Q3 NC2=NC Q2 Q1 NC3=NC VCC=VDD',
    description: 'Seven-stage ripple counter counting falling clock edges (Q1 = ÷2 … Q7 = ÷128). MR HIGH resets.',
    edges: { CP: (s, L, up) => { if (!up && !L('MR')) s.c = ((s.c || 0) + 1) & 127; } },
    logic: (L, s) => { if (L('MR')) s.c = 0; return outBits(['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'], s.c || 0); },
  }),
  chip({
    type: 'ic-cd4060', name: '14-stage counter + oscillator (CD4060)', cmos: true, variants: 'CD4060,HEF4060,74HC4060', pins: 'Q12 Q13 Q14 Q6 Q5 Q7 Q4 GND=VSS PO=φO POB=φO̅ PI=φI MR Q9 Q8 Q10 VCC=VDD',
    description: 'Counter with a built-in oscillator stage (add an RC or a 32.768 kHz crystal on φI/φO/φO̅). Here φI can also be clocked directly: outputs Q4–Q14 divide it by 16 … 16384.',
    edges: { PI: (s, L, up) => { if (!up && !L('MR')) s.c = ((s.c || 0) + 1) & 16383; } },
    logic: (L, s) => {
      if (L('MR')) s.c = 0;
      const c = s.c || 0;
      return { ...Object.fromEntries([4, 5, 6, 7, 8, 9, 10, 12, 13, 14].map((k) => [`Q${k}`, !!((c >> (k - 1)) & 1)])), PO: !L('PI'), POB: !!L('PI') };
    },
    info: (ctx) => `Count ${ctx.state.c || 0}`,
  }),
  chip({
    type: 'ic-cd4022', name: 'Octal counter / divider (CD4022)', cmos: true, variants: 'CD4022,HEF4022', pins: 'Q1 Q0 Q2 Q5 Q6 NC1=NC Q3 GND=VSS NC2=NC Q7 Q4 CO CE=CE̅ CLK RST VCC=VDD',
    description: 'Like the CD4017 but with 8 decoded outputs: each rising CLK moves the HIGH output from Q0 to Q7. CO is HIGH for counts 0–3.',
    edges: { CLK: (s, L, up) => { if (up && !L('CE') && !L('RST')) s.c = ((s.c || 0) + 1) % 8; } },
    logic: (L, s) => { if (L('RST')) s.c = 0; const c = s.c || 0; return { ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((k) => [`Q${k}`, k === c])), CO: c < 4 }; },
    info: (ctx) => `Q${ctx.state.c || 0} HIGH`,
  }),
  chip({
    type: 'ic-cd4510', name: 'Presettable up/down counter (CD4510 / CD4516)', cmos: true, pins: 'PE=PRESET_EN Q4 P4 P1 CI=CI̅ Q1 CO=CO̅ GND=VSS RST UD=UP/DN Q2 P2 P3 Q3 CLK VCC=VDD',
    variants: [['CD4510', 'CD4510 BCD (0–9)', { mod: 10 }], ['CD4516', 'CD4516 binary (0–15)', { mod: 16 }], ['HEF4510', 'HEF4510 BCD', { mod: 10 }], ['HEF4516', 'HEF4516 binary', { mod: 16 }]],
    description: 'Counts up (UP/DN HIGH) or down on each rising CLK while CI̅ is LOW. PRESET ENABLE HIGH loads P1–P4; RESET HIGH clears.',
    edges: { CLK: (s, L, up, p) => { if (up && !L('CI') && !L('RST') && !L('PE')) s.c = ((s.c || 0) + (L('UD') ? 1 : p.mod - 1)) % p.mod; } },
    logic: (L, s, p) => {
      if (L('RST')) s.c = 0; else if (L('PE')) s.c = bits(L, ['P1', 'P2', 'P3', 'P4']) % p.mod;
      const c = s.c || 0;
      return { ...outBits(['Q1', 'Q2', 'Q3', 'Q4'], c), CO: !(!L('CI') && (L('UD') ? c === p.mod - 1 : c === 0)) };
    },
  }),
  chip({
    type: 'ic-cd4518', name: 'Dual counter (CD4518 BCD / CD4520 binary)', cmos: true, pins: 'CLKA ENA Q1A Q2A Q3A Q4A RSTA GND=VSS CLKB ENB Q1B Q2B Q3B Q4B RSTB VCC=VDD',
    variants: [['CD4518', 'CD4518 dual BCD counter', { mod: 10 }], ['CD4520', 'CD4520 dual binary counter', { mod: 16 }], ['HEF4518', 'HEF4518 dual BCD', { mod: 10 }], ['HEF4520', 'HEF4520 dual binary', { mod: 16 }]],
    description: 'Two synchronous counters: count on the rising CLK while ENABLE is HIGH (or on the falling ENABLE while CLK is LOW). RESET HIGH clears.',
    edges: Object.fromEntries(['A', 'B'].flatMap((g) => [
      [`CLK${g}`, (s, L, up, p) => { if (up && L(`EN${g}`) && !L(`RST${g}`)) s[g] = ((s[g] || 0) + 1) % p.mod; }],
      [`EN${g}`, (s, L, up, p) => { if (!up && !L(`CLK${g}`) && !L(`RST${g}`)) s[g] = ((s[g] || 0) + 1) % p.mod; }],
    ])),
    logic: (L, s) => {
      const o = {};
      for (const g of ['A', 'B']) { if (L(`RST${g}`)) s[g] = 0; Object.assign(o, outBits([`Q1${g}`, `Q2${g}`, `Q3${g}`, `Q4${g}`], s[g] || 0)); }
      return o;
    },
  }),
];

// =================================================================== decoders, encoders, mux, arithmetic
const SEG7 = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];   // a..g, 6 and 9 with tails
const SEG7_NOTAIL = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7c, 0x07, 0x7f, 0x67];
const segOut = (code, activeLow = false) => Object.fromEntries('abcdefg'.split('').map((x, i) => [x, !!((code >> i) & 1) !== activeLow]));
const DEC = [
  chip({
    type: 'ic-74hc139', name: 'Dual 2-to-4 decoder (74xx139 / 4555 / 4556)', pins: '1E=1E̅ 1A0 1A1 1Y0 1Y1 1Y2 1Y3 GND 2Y3 2Y2 2Y1 2Y0 2A1 2A0 2E=2E̅ VCC',
    variants: [['74HC139', '74HC139 active-LOW outputs', { hi: 0 }], ['74LS139', '74LS139 active-LOW outputs', { hi: 0 }], ['CD4556', 'CD4556 active-LOW outputs', { hi: 0 }], ['CD4555', 'CD4555 active-HIGH outputs', { hi: 1 }]],
    description: 'Two 1-of-4 decoders with active-LOW enables: the selected output goes active (LOW on 139/4556, HIGH on 4555).',
    logic: (L, s, p) => {
      const o = {};
      for (const g of [1, 2]) { const a = L(`${g}A0`) + 2 * L(`${g}A1`), en = !L(`${g}E`); for (let i = 0; i < 4; i++) o[`${g}Y${i}`] = (en && i === a) === !!p.hi; }
      return o;
    },
  }),
  chip({
    type: 'ic-74hc42', name: 'BCD to decimal decoder (74xx42)', variants: '74HC42,74LS42', pins: 'Y0 Y1 Y2 Y3 Y4 Y5 Y6 GND Y7 Y8 Y9 D=A3 C=A2 B=A1 A=A0 VCC',
    description: 'Turns a BCD number (A0–A3) into one of ten active-LOW outputs; codes 10–15 select none.',
    logic: (L) => { const v = bits(L, ['A', 'B', 'C', 'D']); return Object.fromEntries([...Array(10)].map((_, i) => [`Y${i}`, i !== v])); },
  }),
  chip({
    type: 'ic-cd4028', name: 'BCD to decimal decoder (CD4028)', cmos: true, variants: 'CD4028,HEF4028', pins: 'Q4 Q2 Q0 Q7 Q9 Q5 Q6 GND=VSS Q8 A D C B Q1 Q3 VCC=VDD',
    description: 'CMOS 1-of-10 decoder with active-HIGH outputs (A = 1, B = 2, C = 4, D = 8).',
    logic: (L) => { const v = bits(L, ['A', 'B', 'C', 'D']); return Object.fromEntries([...Array(10)].map((_, i) => [`Q${i}`, i === v])); },
  }),
  chip({
    type: 'ic-74ls47', name: 'BCD to 7-segment driver (74xx47 / 48 / 247 / 248)', pins: 'B C LT=LT̅ BI=BI̅/RBO̅ RBI=RBI̅ D A GND e d c b a g f VCC',
    variants: [['74LS47', '74LS47 open-collector, common-anode', { low: 1, od: 1, tails: 0 }], ['74LS247', '74LS247 open-collector, tails on 6 and 9', { low: 1, od: 1, tails: 1 }],
      ['74LS48', '74LS48 active-HIGH, common-cathode', { low: 0, od: 0, tails: 0 }], ['74LS248', '74LS248 active-HIGH, tails on 6 and 9', { low: 0, od: 0, tails: 1 }], ['DM7447A', 'DM7447A open-collector, common-anode', { low: 1, od: 1, tails: 0 }]],
    description: 'Drives a 7-segment display straight from 4 BCD bits. The 47/247 sink current for common-anode displays (add segment resistors); the 48/248 drive common-cathode. LT̅ LOW lights every segment; BI̅ LOW blanks.',
    logic: (L, s, p) => {
      if (!L('LT')) return segOut(0x7f, !!p.low);
      const v = bits(L, ['A', 'B', 'C', 'D']);
      const code = !L('BI') || v > 9 || (!L('RBI') && v === 0) ? 0 : (p.tails ? SEG7 : SEG7_NOTAIL)[v];
      return segOut(code, !!p.low);
    },
  }),
  chip({
    type: 'ic-cd4543', name: 'BCD to 7-segment latch/driver for LCD / LED (CD4543)', cmos: true, variants: 'CD4543,HEF4543', pins: 'LD C B D A PH BI GND=VSS a b c d e g f VCC=VDD',
    description: 'BCD to 7-segment with a latch (LD HIGH = transparent) and a phase input PH: LOW for common-cathode LEDs, HIGH for common-anode, or the LCD backplane square wave. BI HIGH blanks.',
    logic: (L, s, p) => {
      if (L('LD')) s.v = bits(L, ['A', 'B', 'C', 'D']);
      const v = s.v ?? 0;
      const code = L('BI') || v > 9 ? 0 : SEG7_NOTAIL[v];
      return segOut(code, !!L('PH'));
    },
  }),
  chip({
    type: 'ic-74hc85', name: '4-bit magnitude comparator (74xx85)', variants: '74HC85,74LS85', pins: 'B3 IALTB=I(A<B) IAEQB=I(A=B) IAGTB=I(A>B) OAGTB=A>B OAEQB=A=B OALTB=A<B GND B0 A0 B1 A1 A2 B2 A3 VCC',
    description: 'Compares two 4-bit numbers A and B: one of A>B, A=B, A<B goes HIGH. Cascade inputs extend it to 8, 12 … bits (tie I(A=B) HIGH on the first chip).',
    logic: (L) => {
      const a = bits(L, ['A0', 'A1', 'A2', 'A3']), b = bits(L, ['B0', 'B1', 'B2', 'B3']);
      if (a !== b) return { OAGTB: a > b, OAEQB: false, OALTB: a < b };
      return { OAGTB: !!L('IAGTB') && !L('IAEQB'), OAEQB: !!L('IAEQB'), OALTB: !!L('IALTB') && !L('IAEQB') };
    },
  }),
  chip({
    type: 'ic-74hc147', name: '10-to-4 priority encoder (74xx147)', variants: '74HC147,74LS147', pins: 'I4 I5 I6 I7 I8 A2=C A1=B GND A0=A I9 I1 I2 I3 A3=D NC VCC',
    description: 'Keypad encoder: the highest active-LOW input (I1–I9) appears as an inverted BCD code on A–D.',
    logic: (L) => { let v = 0; for (let i = 9; i >= 1; i--) if (!L(`I${i}`)) { v = i; break; } return outBits(['A0', 'A1', 'A2', 'A3'], v, true); },
  }),
  chip({
    type: 'ic-74hc148', name: '8-to-3 priority encoder (74xx148)', variants: '74HC148,74LS148', pins: 'I4 I5 I6 I7 EI=EI̅ A2 A1 GND A0 I0 I1 I2 I3 GS=GS̅ EO=EO̅ VCC',
    description: 'Encodes the highest active-LOW input I0–I7 as an inverted 3-bit code. GS̅ LOW = some input active; EO̅ cascades to a lower chip.',
    logic: (L) => {
      if (L('EI')) return { A0: true, A1: true, A2: true, GS: true, EO: true };
      let v = -1; for (let i = 7; i >= 0; i--) if (!L(`I${i}`)) { v = i; break; }
      if (v < 0) return { A0: true, A1: true, A2: true, GS: true, EO: false };
      return { ...outBits(['A0', 'A1', 'A2'], v, true), GS: false, EO: true };
    },
  }),
  chip({
    type: 'ic-74hc151', name: '8-to-1 data selector (74xx151)', variants: '74HC151,74LS151', pins: 'I3 I2 I1 I0 Y W=Y̅ E=E̅ GND S2 S1 S0 I7 I6 I5 I4 VCC',
    description: 'Routes one of eight logic inputs (chosen by S0–S2) to Y (and inverted to Y̅). E̅ HIGH forces Y LOW.',
    logic: (L) => { const y = !L('E') && !!L(`I${bits(L, ['S0', 'S1', 'S2'])}`); return { Y: y, W: !y }; },
  }),
  chip({
    type: 'ic-74hc153', name: 'Dual 4-to-1 data selector (74xx153)', variants: '74HC153,74LS153', pins: '1E=1E̅ S1 1I3 1I2 1I1 1I0 1Y GND 2Y 2I0 2I1 2I2 2I3 S0 2E=2E̅ VCC',
    description: 'Two 4-input multiplexers sharing select lines S0/S1, each with an active-LOW enable.',
    logic: (L) => { const s = bits(L, ['S0', 'S1']); return { '1Y': !L('1E') && !!L(`1I${s}`), '2Y': !L('2E') && !!L(`2I${s}`) }; },
  }),
  chip({
    type: 'ic-74hc157', name: 'Quad 2-to-1 data selector (74xx157 / 158)', pins: 'S 1I0 1I1 1Y 2I0 2I1 2Y GND 3Y 3I1 3I0 4Y 4I1 4I0 E=E̅ VCC',
    variants: [['74HC157', '74HC157 non-inverting', { inv: 0 }], ['74LS157', '74LS157 non-inverting', { inv: 0 }], ['74HC158', '74HC158 inverting', { inv: 1 }], ['74LS158', '74LS158 inverting', { inv: 1 }]],
    description: 'Four 2-input multiplexers: S LOW selects the I0 inputs, HIGH the I1 inputs. E̅ HIGH forces the outputs inactive.',
    logic: (L, s, p) => Object.fromEntries([1, 2, 3, 4].map((g) => [`${g}Y`, (!L('E') && !!L(`${g}I${L('S')}`)) !== !!p.inv])),
  }),
  chip({
    type: 'ic-74hc283', name: '4-bit binary full adder (74xx283)', variants: '74HC283,74LS283', pins: 'S2=Σ2 B2 A2 S1=Σ1 A1 B1 C0=C_in GND C4=C_out S4=Σ4 B4 A4 S3=Σ3 A3 B3 VCC',
    description: 'Adds two 4-bit numbers plus a carry-in: Σ1–Σ4 and carry-out C4. Chain C4 to the next C0 for 8 bits and more.',
    logic: (L) => { const sum = bits(L, ['A1', 'A2', 'A3', 'A4']) + bits(L, ['B1', 'B2', 'B3', 'B4']) + L('C0'); return { ...outBits(['S1', 'S2', 'S3', 'S4'], sum), C4: sum > 15 }; },
  }),
  chip({
    type: 'ic-74hc240', name: 'Octal tri-state buffer (74xx240 / 244)', pins: '1OE=1OE̅ 1A1 2Y4 1A2 2Y3 1A3 2Y2 1A4 2Y1 GND 2A1 1Y4 2A2 1Y3 2A3 1Y2 2A4 1Y1 2OE=2OE̅ VCC',
    variants: [['74HC244', '74HC244 non-inverting', { inv: 0 }], ['74HCT244', '74HCT244 non-inverting', { inv: 0 }], ['74LS244', '74LS244 non-inverting', { inv: 0 }], ['74HC240', '74HC240 inverting', { inv: 1 }], ['74LS240', '74LS240 inverting', { inv: 1 }]],
    description: 'Two groups of four line drivers, each with an active-LOW output enable (HIGH floats the outputs).',
    logic: (L, s, p) => {
      const o = {};
      for (const g of [1, 2]) for (let i = 1; i <= 4; i++) o[`${g}Y${i}`] = L(`${g}OE`) ? null : !!L(`${g}A${i}`) !== !!p.inv;
      return o;
    },
  }),
  chip({
    type: 'ic-74hc541', name: 'Octal tri-state buffer flow-through (74xx540 / 541)', pins: 'OE1=OE̅1 A0 A1 A2 A3 A4 A5 A6 A7 GND Y7 Y6 Y5 Y4 Y3 Y2 Y1 Y0 OE2=OE̅2 VCC',
    variants: [['74HC541', '74HC541 non-inverting', { inv: 0 }], ['74HCT541', '74HCT541 non-inverting', { inv: 0 }], ['74HC540', '74HC540 inverting', { inv: 1 }]],
    description: 'Eight buffers with inputs on one side and outputs on the other; both OE̅ pins must be LOW to drive.',
    logic: (L, s, p) => Object.fromEntries([...Array(8)].map((_, i) => [`Y${i}`, L('OE1') || L('OE2') ? null : !!L(`A${i}`) !== !!p.inv])),
  }),
  chip({
    type: 'ic-cd4514', name: '4-to-16 latched decoder (CD4514 / CD4515)', cmos: true, wide: true,
    pins: 'STB=STROBE D1 D2 S7 S6 S5 S4 S3 S1 S2 S0 GND=VSS S13 S12 S15 S14 S9 S8 S11 S10 D3 D4 INH=INHIBIT VCC=VDD',
    variants: [['CD4514', 'CD4514 active-HIGH outputs', { hi: 1 }], ['CD4515', 'CD4515 active-LOW outputs', { hi: 0 }], ['HEF4514', 'HEF4514 active-HIGH outputs', { hi: 1 }]],
    description: 'Latches a 4-bit address while STROBE is HIGH and activates one of 16 outputs. INHIBIT HIGH deselects all.',
    logic: (L, s, p) => {
      if (L('STB')) s.a = bits(L, ['D1', 'D2', 'D3', 'D4']);
      return Object.fromEntries([...Array(16)].map((_, i) => [`S${i}`, (!L('INH') && i === (s.a || 0)) === !!p.hi]));
    },
  }),
];

// =================================================================== CMOS display counters
const counterDisplay = (rbi) => chip({
  type: rbi ? 'ic-cd4033' : 'ic-cd4026', name: rbi ? 'Decade counter / 7-segment driver with blanking (CD4033)' : 'Decade counter / 7-segment driver (CD4026)', cmos: true,
  variants: rbi ? 'CD4033,HEF4033' : 'CD4026,HEF4026',
  pins: rbi ? 'CLK INH=CLK_INH RBI RBO CO f g GND=VSS d a e b c LT RST VCC=VDD' : 'CLK INH=CLK_INH DEI=DISP_EN_IN DEO=DISP_EN_OUT CO f g GND=VSS d a e b c UC=UNGATED_C RST VCC=VDD',
  description: rbi
    ? 'Counts rising CLK edges 0–9 and drives a common-cathode display directly; RBI/RBO blank leading zeros; LT HIGH tests all segments. CO divides by 10.'
    : 'Counts rising CLK edges 0–9 and drives a common-cathode 7-segment display directly (one-chip stopwatch digit). DISPLAY ENABLE IN must be HIGH; CO divides by 10.',
  edges: { CLK: (s, L, up) => { if (up && !L('INH') && !L('RST')) s.c = ((s.c || 0) + 1) % 10; } },
  logic: (L, s) => {
    if (L('RST')) s.c = 0;
    const c = s.c || 0;
    const segs = segOut(SEG7_NOTAIL[c]);
    let o;
    if (rbi) {
      const blank = L('RBI') && c === 0;
      o = L('LT') ? segOut(0x7f) : blank ? segOut(0) : segs;
      o.RBO = blank;
    } else {
      o = L('DEI') ? segs : segOut(0);
      o.DEO = !!L('DEI');
      o.UC = segs.c;
    }
    return { ...o, CO: c < 5 };
  },
  info: (ctx) => `Count ${ctx.state.c || 0}`,
});
DEC.push(counterDisplay(false), counterDisplay(true));

// =================================================================== analog switches / multiplexers
const analogMux = (ctx, map) => {
  if (!ctx.powered('VCC', 'GND', 2.5)) return;
  ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 100000 }, 'supply');
  map.forEach(([a, b, on], i) => ctx.add({ type: 'R', a: ctx.n(a), b: ctx.n(b), r: on ? 80 : 1e9 }, `S${i}`));
};
const MUX = [
  chip({
    type: 'ic-cd4052', name: 'Dual 4-channel analog multiplexer (CD4052)', cmos: true, variants: 'CD4052,HEF4052,74HC4052', pins: 'Y0 Y2 YC=Y_COM Y3 Y1 INH VEE GND=VSS B A X3 X0 XC=X_COM X1 X2 VCC=VDD',
    description: 'Two 4-to-1 analog switches selected together by A and B (≈ 80 Ω on). INH HIGH opens all. Passes audio and analog signals.',
    sim: (ctx) => { const s = ctx.logic('A') + 2 * ctx.logic('B'), on = !ctx.logic('INH'); analogMux(ctx, [0, 1, 2, 3].flatMap((k) => [['XC', `X${k}`, on && k === s], ['YC', `Y${k}`, on && k === s]])); },
    info: (ctx) => (ctx.logic('INH') ? 'All off (INH)' : `X/Y COM ↔ channel ${ctx.logic('A') + 2 * ctx.logic('B')}`),
  }),
  chip({
    type: 'ic-cd4053', name: 'Triple 2-channel analog switch (CD4053)', cmos: true, variants: 'CD4053,HEF4053,74HC4053', pins: 'BY BX CY CC=C_COM CX INH VEE GND=VSS C B A AX AY AC=A_COM BC=B_COM VCC=VDD',
    description: 'Three SPDT analog switches: control LOW connects COM to X, HIGH to Y. INH HIGH opens all.',
    sim: (ctx) => { const on = !ctx.logic('INH'); analogMux(ctx, ['A', 'B', 'C'].flatMap((g) => [[`${g}C`, `${g}X`, on && !ctx.logic(g)], [`${g}C`, `${g}Y`, on && !!ctx.logic(g)]])); },
  }),
  chip({
    type: 'ic-cd4067', name: '16-channel analog multiplexer (CD4067 / 74HC4067)', cmos: true, wide: true, variants: 'CD4067,74HC4067,HEF4067',
    pins: 'COM I7 I6 I5 I4 I3 I2 I1 I0 S0=A S1=B GND S3=D S2=C INH=INH_/_E̅ I15 I14 I13 I12 I11 I10 I9 I8 VCC',
    description: 'Connects COM to one of 16 channels chosen by S0–S3 (≈ 70 Ω): read 16 sensors with one analog pin. INH / E̅ HIGH opens all.',
    sim: (ctx) => { const s = ctx.logic('S0') + 2 * ctx.logic('S1') + 4 * ctx.logic('S2') + 8 * ctx.logic('S3'), on = !ctx.logic('INH'); analogMux(ctx, [...Array(16)].map((_, k) => ['COM', `I${k}`, on && k === s])); },
    info: (ctx) => (ctx.logic('INH') ? 'All off' : `COM ↔ I${ctx.logic('S0') + 2 * ctx.logic('S1') + 4 * ctx.logic('S2') + 8 * ctx.logic('S3')}`),
  }),
];

// =================================================================== op-amps, comparators, instrumentation
/** Op-amp output stage between the rails (drop = how close the output gets to each rail). */
function opamp(ctx, o, p, m, vcc, gnd, drop) {
  const top = ctx.vd(vcc, gnd) - drop, prev = ctx.vd(o, gnd), target = 1e5 * (ctx.vd(p, gnd) - ctx.vd(m, gnd));
  if (prev >= top - 0.01 && target >= top) ctx.add({ type: 'V', a: ctx.n(o), b: ctx.n(gnd), v: top, r: 30 }, o);
  else if (prev <= drop + 0.02 && target <= drop) ctx.add({ type: 'V', a: ctx.n(o), b: ctx.n(gnd), v: drop, r: 30 }, o);
  else { ctx.add({ type: 'R', a: ctx.n(o), b: ctx.n(gnd), r: 30 }, `${o}r`); ctx.add({ type: 'G', a: ctx.n(o), b: ctx.n(gnd), c: ctx.n(p), d: ctx.n(m), gm: 1e5 / 30 }, o); }
}
const opRows = (rows) => rows.map(([mark, desc, drop, low]) => [mark, `${mark} ${desc}`, { drop, low: low ?? (drop <= 0.1 ? 1 : 0) }]);
const opSpecs = (p) => ({ 'Output swing': p.drop <= 0.1 ? 'Rail-to-rail' : `to within ≈ ${p.drop} V of each rail`, Supply: p.drop <= 0.1 ? 'single 1.8–6 V (typ.)' : 'single or split, see datasheet' });
const OPAMPS = [
  chip({
    type: 'ic-opamp-single', name: 'Single op-amp 8-pin (741 pinout)', pins: 'NULL1=Offset_null IN-=IN− IN+ VEE=V− NULL2=Offset_null OUT VCC=V+ NC=NC_/_comp', specs: opSpecs,
    variants: opRows([['LM741', 'classic', 2], ['UA741', 'classic', 2], ['TL071', 'low-noise JFET', 1.5], ['TL081', 'JFET', 1.5], ['LF351', 'JFET', 1.5], ['LF356', 'JFET wideband', 1.5], ['LF411', 'low-offset JFET', 1.5],
      ['OP07', 'precision', 1.5], ['OP27', 'low-noise precision', 1.5], ['OP37', 'low-noise, fast', 1.5], ['NE5534', 'low-noise audio', 1.5], ['OPA134', 'audio', 1], ['OPA604', 'audio FET', 1.5],
      ['CA3140', 'BiMOS', 0.6], ['CA3130', 'CMOS output', 0.05], ['AD711', 'precision FET', 1.5], ['MCP601', 'single-supply CMOS', 0.05], ['LMC6081', 'precision CMOS', 0.05], ['TLC271', 'LinCMOS', 0.05]]),
    description: 'Single op-amps with the standard 8-pin pinout (IN− 2, IN+ 3, V− 4, OUT 6, V+ 7). Pick the part to set how close the output swings to the rails.',
    sim: (ctx) => { if (!ctx.powered('VCC', 'VEE', 2.5)) return; ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('VEE'), r: 5000 }, 'supply'); opamp(ctx, 'OUT', 'IN+', 'IN-', 'VCC', 'VEE', ctx.props.drop); },
    info: (ctx) => `OUT ${ctx.vd('OUT', 'VEE').toFixed(2)} V`,
  }),
  chip({
    type: 'ic-opamp-dual8', name: 'Dual op-amp 8-pin (LM358 pinout)', pins: 'OUT1 IN1-=IN1− IN1+ GND=V−_/_GND IN2+ IN2-=IN2− OUT2 VCC=V+', specs: opSpecs,
    variants: opRows([['LM358', 'single-supply', 1.5, 1], ['LM2904', 'single-supply automotive', 1.5, 1], ['LM358A', 'single-supply', 1.5, 1], ['TL072', 'low-noise JFET', 1.5], ['TL082', 'JFET', 1.5], ['TL062', 'low-power JFET', 1.5],
      ['LF353', 'JFET', 1.5], ['LF412', 'low-offset JFET', 1.5], ['NE5532', 'low-noise audio', 1.5], ['MC33078', 'low-noise audio', 1.5], ['LM833', 'audio', 1.5], ['OPA2134', 'audio', 1], ['OPA2604', 'audio FET', 1.5],
      ['OPA2132', 'FET audio', 1.5], ['AD822', 'rail-to-rail output', 0.1], ['MCP6002', 'rail-to-rail CMOS', 0.05], ['MCP602', 'single-supply CMOS', 0.05], ['TLC272', 'LinCMOS', 0.05], ['TLC2272', 'rail-to-rail', 0.05],
      ['LMC6482', 'rail-to-rail CMOS', 0.05], ['TLV2372', 'rail-to-rail', 0.05], ['CA3240', 'BiMOS', 0.6], ['JRC4558', 'audio (4558)', 1.5], ['RC4558', 'audio', 1.5], ['NJM2068', 'low-noise audio', 1.5], ['LM4562', 'hi-fi audio', 1.2]]),
    description: 'Two op-amps in DIP-8 with the universal LM358 / TL072 / NE5532 pinout. Pick the part number to match its output swing and input type.',
    sim: (ctx) => {
      if (!ctx.powered('VCC', 'GND', 2.5)) return;
      ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 10000 }, 'supply');
      for (const k of [1, 2]) opamp(ctx, `OUT${k}`, `IN${k}+`, `IN${k}-`, 'VCC', 'GND', ctx.props.drop);
    },
    info: (ctx) => `OUT1 ${ctx.vd('OUT1', 'GND').toFixed(2)} V · OUT2 ${ctx.vd('OUT2', 'GND').toFixed(2)} V`,
  }),
  chip({
    type: 'ic-opamp-quad', name: 'Quad op-amp 14-pin (LM324 pinout)', pins: 'OUT1 IN1-=IN1− IN1+ VCC=V+ IN2+ IN2-=IN2− OUT2 OUT3 IN3-=IN3− IN3+ GND=V−_/_GND IN4+ IN4-=IN4− OUT4', specs: opSpecs,
    variants: opRows([['LM324', 'single-supply', 1.5], ['LM2902', 'single-supply automotive', 1.5], ['LM348', '741-type quad', 1.5], ['TL074', 'low-noise JFET', 1.5], ['TL084', 'JFET', 1.5], ['TL064', 'low-power JFET', 1.5],
      ['LF347', 'JFET', 1.5], ['MC33079', 'low-noise', 1.5], ['MCP6004', 'rail-to-rail CMOS', 0.05], ['TLC274', 'LinCMOS', 0.05], ['TLC2274', 'rail-to-rail', 0.05], ['OPA4134', 'audio', 1], ['LMC6484', 'rail-to-rail CMOS', 0.05], ['TLV2374', 'rail-to-rail', 0.05]]),
    description: 'Four op-amps with the standard quad pinout (V+ on 4, V− / GND on 11).',
    sim: (ctx) => {
      if (!ctx.powered('VCC', 'GND', 2.5)) return;
      ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 10000 }, 'supply');
      for (let k = 1; k <= 4; k++) opamp(ctx, `OUT${k}`, `IN${k}+`, `IN${k}-`, 'VCC', 'GND', ctx.props.drop);
    },
    info: (ctx) => [1, 2, 3, 4].map((k) => `OUT${k} ${ctx.vd(`OUT${k}`, 'GND').toFixed(2)} V`).join(' · '),
  }),
  chip({
    type: 'ic-lm311', name: 'Comparator LM311', variants: 'LM311,LM211,LM111', pins: 'EMIT=GND_/_emitter IN+ IN-=IN− VEE=V− BAL=Balance STROBE=Balance_/_strobe OUT VCC=V+',
    description: 'Fast single comparator with an open-collector output (pin 7) and the emitter on pin 1 (usually to GND): OUT pulls LOW when IN+ < IN−. Add a pull-up.',
    sim: (ctx) => {
      if (!ctx.powered('VCC', 'VEE', 3)) return;
      ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('VEE'), r: 10000 }, 'supply');
      ctx.add({ type: 'R', a: ctx.n('OUT'), b: ctx.n('EMIT'), r: ctx.vd('IN+', 'VEE') < ctx.vd('IN-', 'VEE') ? 20 : 1e9 }, 'OUT');
    },
    info: (ctx) => `OUT ${ctx.vd('IN+', 'VEE') < ctx.vd('IN-', 'VEE') ? 'LOW' : 'open'}`,
  }),
  chip({
    type: 'ic-inamp', name: 'Instrumentation amplifier (AD620 / INA128)', pins: 'RG1=RG IN-=−IN IN+=+IN VEE=−VS REF OUT VCC=+VS RG2=RG',
    variants: [['AD620', 'AD620 (G = 1 + 49.4 kΩ / RG)', { rint: 24700 }], ['INA128', 'INA128 (G = 1 + 50 kΩ / RG)', { rint: 25000 }], ['INA129', 'INA129 (G = 1 + 49.4 kΩ / RG)', { rint: 24700 }], ['AD623', 'AD623 (G = 1 + 100 kΩ / RG)', { rint: 50000 }]],
    description: 'Three-op-amp instrumentation amplifier: OUT = REF + G·(+IN − −IN), with the gain set by one resistor RG between pins 1 and 8 (none = G 1). For strain gauges, load cells and bridges.',
    sim: (ctx) => {
      if (!ctx.powered('VCC', 'VEE', 3)) return;
      ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('VEE'), r: 20000 }, 'supply');
      const x1 = ctx.internal('x1'), x2 = ctx.internal('x2'), g = 1e4;
      // Input buffers: drive x1 / x2 until RG1 = −IN and RG2 = +IN, through the internal feedback resistors.
      ctx.add({ type: 'R', a: x1, b: ctx.n('VEE'), r: 1 }, 'x1r');
      ctx.add({ type: 'G', a: x1, b: ctx.n('VEE'), c: ctx.n('IN-'), d: ctx.n('RG1'), gm: g }, 'A1');
      ctx.add({ type: 'R', a: x1, b: ctx.n('RG1'), r: ctx.props.rint }, 'R1');
      ctx.add({ type: 'R', a: x2, b: ctx.n('VEE'), r: 1 }, 'x2r');
      ctx.add({ type: 'G', a: x2, b: ctx.n('VEE'), c: ctx.n('IN+'), d: ctx.n('RG2'), gm: g }, 'A2');
      ctx.add({ type: 'R', a: x2, b: ctx.n('RG2'), r: ctx.props.rint }, 'R2');
      // Difference stage: OUT = REF + (x2 − x1).
      ctx.add({ type: 'R', a: ctx.n('OUT'), b: ctx.n('REF'), r: 0.02 }, 'Ro');
      ctx.add({ type: 'G', a: ctx.n('OUT'), b: ctx.n('REF'), c: x2, d: x1, gm: 50 }, 'A3');
    },
    info: (ctx) => `OUT ${ctx.vd('OUT', 'REF').toFixed(3)} V above REF · input ${(ctx.vd('IN+', 'IN-') * 1000).toFixed(2)} mV`,
  }),
  chip({
    type: 'ic-lm3914', name: 'LED bar / dot display driver (LM3914 / 3915 / 3916)', pins: 'L1=LED1 VEE=V− VCC=V+ RLO=RLO SIG RHI=RHI REFOUT=REF_OUT REFADJ=REF_ADJ MODE L10=LED10 L9=LED9 L8=LED8 L7=LED7 L6=LED6 L5=LED5 L4=LED4 L3=LED3 L2=LED2',
    variants: [['LM3914', 'LM3914 linear (10 equal steps)', { scale: 'lin' }], ['LM3915', 'LM3915 logarithmic (3 dB steps)', { scale: 'log' }], ['LM3916', 'LM3916 VU meter scale', { scale: 'vu' }]],
    description: 'Lights 1–10 LEDs (common anode to V+) according to SIG between RLO and RHI: bar mode with MODE at V+, dot mode with MODE open. REF OUT gives 1.25 V above REF ADJ for setting the full scale.',
    groups: [],
    sim: (ctx) => {
      if (!ctx.powered('VCC', 'VEE', 3)) return;
      ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('VEE'), r: 2000 }, 'supply');
      ctx.add({ type: 'V', a: ctx.n('REFOUT'), b: ctx.n('REFADJ'), v: 1.25, r: 1 }, 'ref');
      const lo = ctx.vd('RLO', 'VEE'), hi = ctx.vd('RHI', 'VEE'), sig = ctx.vd('SIG', 'VEE');
      const frac = hi > lo ? (sig - lo) / (hi - lo) : 0;
      const STEPS = { lin: [...Array(10)].map((_, i) => (i + 1) / 10), log: [...Array(10)].map((_, i) => 10 ** ((-27 + 3 * i) / 20)), vu: [-20, -10, -7, -5, -3, -1, 0, 1, 2, 3].map((db) => 10 ** ((db - 3) / 20)) }[ctx.props.scale];
      const lit = STEPS.filter((t) => frac >= t - 1e-9).length;
      const bar = ctx.vd('MODE', 'VEE') > ctx.vd('VCC', 'VEE') - 0.5;
      for (let i = 1; i <= 10; i++) {
        const on = bar ? i <= lit : i === lit;
        ctx.add({ type: 'R', a: ctx.n(`L${i}`), b: ctx.n('VEE'), r: on ? 180 : 1e9 }, `L${i}`);
      }
    },
    info: (ctx) => `SIG ${ctx.vd('SIG', 'VEE').toFixed(2)} V of ${ctx.vd('RHI', 'VEE').toFixed(2)} V full scale`,
  }),
];

// =================================================================== drivers
const DRIVERS = [
  chip({
    type: 'ic-tc4427', name: 'Dual MOSFET gate driver (TC4426 / 4427 / 4428)', pins: 'NC1=NC INA=IN_A GND INB=IN_B OUTB=OUT_B VCC=VDD OUTA=OUT_A NC2=NC',
    variants: [['TC4427', 'TC4427 non-inverting', { ia: 0, ib: 0 }], ['TC4426', 'TC4426 inverting', { ia: 1, ib: 1 }], ['TC4428', 'TC4428 A inverting, B non-inverting', { ia: 1, ib: 0 }], ['MCP1407-2', 'MCP14E4 non-inverting', { ia: 0, ib: 0 }]],
    description: '1.5 A peak gate drivers: switch big MOSFET gates fast from a logic pin, with the outputs swinging rail to rail (4.5–18 V VDD).',
    logic: (L, s, p) => ({ OUTA: !!L('INA') !== !!p.ia, OUTB: !!L('INB') !== !!p.ib }),
  }),
  chip({
    type: 'ic-tc4420', name: 'Single 6 A MOSFET gate driver (TC4420 / TC4429)', pins: 'VCC=VDD IN NC GND GND2=GND OUT OUT2=OUT VCC2=VDD', groups: [['GND', 'GND2'], ['OUT', 'OUT2'], ['VCC', 'VCC2']],
    variants: [['TC4420', 'TC4420 non-inverting', { inv: 0 }], ['TC4429', 'TC4429 inverting', { inv: 1 }]],
    description: '6 A peak single gate driver for large MOSFETs and IGBTs.',
    logic: (L, s, p) => ({ OUT: !!L('IN') !== !!p.inv }),
  }),
  chip({
    type: 'ic-l9110', name: 'Motor driver L9110 (single H-bridge)', variants: 'L9110,L9110S,HG7881', pins: 'OA VCC VCC2=VCC OB GND IA IB GND2=GND', groups: [['VCC', 'VCC2'], ['GND', 'GND2']],
    description: 'Small 800 mA H-bridge for one DC motor (2.5–12 V): IA HIGH / IB LOW drives OA HIGH, the reverse swaps direction, both LOW coasts.',
    sim: (ctx) => {
      if (!ctx.powered('VCC', 'GND', 2.5)) return;
      ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 5000 }, 'supply');
      const v = ctx.vd('VCC', 'GND'), a = ctx.logic('IA'), b = ctx.logic('IB');
      if (a || b) {
        ctx.add({ type: 'V', a: ctx.n('OA'), b: ctx.n('GND'), v: a && !b ? Math.max(0, v - 0.6) : 0.15, r: 1.5 }, 'OA');
        ctx.add({ type: 'V', a: ctx.n('OB'), b: ctx.n('GND'), v: b && !a ? Math.max(0, v - 0.6) : 0.15, r: 1.5 }, 'OB');
      }
    },
    info: (ctx) => (ctx.logic('IA') && !ctx.logic('IB') ? 'Forward' : ctx.logic('IB') && !ctx.logic('IA') ? 'Reverse' : ctx.logic('IA') ? 'Brake' : 'Coast'),
  }),
  chip({
    type: 'ic-tpic6b595', name: 'Power shift register TPIC6B595', wide: false, variants: 'TPIC6B595,TPIC6C595',
    pins: 'NC1=NC VCC SER=SER_IN DR0=DRAIN0 DR1=DRAIN1 DR2=DRAIN2 DR3=DRAIN3 SRCLR=SRCLR̅ G=G̅ GND RCK SRCK DR4=DRAIN4 DR5=DRAIN5 DR6=DRAIN6 DR7=DRAIN7 SEROUT=SER_OUT GND2=GND GND3=GND NC2=NC',
    groups: [['GND', 'GND2', 'GND3']],
    description: 'A 74HC595 with 150 mA open-drain outputs (50 V): shift with SRCK, latch with RCK; an output ON sinks its load to GND. Drives relays, big LEDs and solenoids.',
    edges: {
      SRCK: (s, L, up) => { if (up && L('SRCLR')) s.sr = (((s.sr || 0) << 1) | L('SER')) & 255; },
      RCK: (s, L, up) => { if (up) s.q = s.sr || 0; },
    },
    logic: (L, s) => {
      if (!L('SRCLR')) s.sr = 0;
      const q = L('G') ? 0 : s.q || 0;
      return { ...Object.fromEntries([...Array(8)].map((_, i) => [`DR${i}`, !((q >> i) & 1)])), SEROUT: !!(((s.sr || 0) >> 7) & 1) };
    },
    openDrain: ['DR0', 'DR1', 'DR2', 'DR3', 'DR4', 'DR5', 'DR6', 'DR7'],
  }),
];

// =================================================================== optocouplers
const ledIn = (ctx, a = 'A', k = 'K') => ctx.add({ type: 'D', a: ctx.n(a), b: ctx.n(k), is: diodeIs(1.2, 0.02, 1.8), n: 1.8 }, `LED${a}`);
const OPTO = [
  chip({
    type: 'ic-6n137', name: 'High-speed optocoupler 6N137 (logic output)', pins: 'NC1=NC A=Anode K=Cathode NC2=NC GND VO=VO VE=Enable VCC',
    variants: '6N137,HCPL-2601,HCPL-2611'.split(',').map((m) => [m, `${m} 10 Mbit/s optocoupler`, {}]),
    description: '10 Mbit/s optocoupler with an open-collector logic output: LED ON pulls VO LOW (inverting). Needs a pull-up on VO; leave VE open or HIGH.',
    sim: (ctx) => {
      ledIn(ctx);
      if (!ctx.powered('VCC', 'GND', 4)) return;
      ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 500 }, 'supply');
      if (ctx.vd('A', 'K') > 1.1 && ctx.vd('VE', 'GND') > -0.5) ctx.add({ type: 'R', a: ctx.n('VO'), b: ctx.n('GND'), r: 20 }, 'VO');
    },
    info: (ctx) => `LED ${ctx.vd('A', 'K') > 1.1 ? 'on → VO LOW' : 'off → VO open'}`,
  }),
  chip({
    type: 'ic-6n136', name: 'Optocoupler 6N135 / 6N136 / 6N138 / 6N139', pins: 'NC1=NC A=Anode K=Cathode NC2=NC GND VO VB=Base VCC',
    variants: [['6N136', '6N136 1 Mbit/s transistor output', { ctr: 0.3 }], ['6N135', '6N135 transistor output', { ctr: 0.1 }], ['6N138', '6N138 Darlington (low input current)', { ctr: 5 }], ['6N139', '6N139 Darlington (0.5 mA input)', { ctr: 8 }], ['HCPL-4503', 'HCPL-4503 transistor output', { ctr: 0.3 }]],
    description: 'Optocouplers with a separate photodiode and output transistor (MIDI inputs use the 6N138). LED current pulls VO toward GND.',
    sim: (ctx) => {
      ledIn(ctx);
      const i = Math.max(0, ctx.current('LEDA'));
      ctx.add({ type: 'R', a: ctx.n('VO'), b: ctx.n('GND'), r: i > 1e-5 ? Math.max(40, 1 / (i * ctx.props.ctr * 3000)) : 1e9 }, 'VO');
    },
  }),
  chip({
    type: 'ic-h11l1', name: 'Schmitt optocoupler H11L1 (6-pin)', variants: 'H11L1,H11L2,H11L3', pins: 'A=Anode K=Cathode NC VO GND VCC',
    description: 'Opto-isolator with a Schmitt-trigger open-collector output: clean, snappy logic transitions (turns ON above about 1.6 mA LED current, VO goes LOW).',
    sim: (ctx) => {
      ledIn(ctx);
      if (!ctx.powered('VCC', 'GND', 3)) return;
      ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 2000 }, 'supply');
      const on = ctx.current('LEDA') > 0.0016;
      if (on) ctx.add({ type: 'R', a: ctx.n('VO'), b: ctx.n('GND'), r: 25 }, 'VO');
    },
  }),
  chip({
    type: 'ic-opto-triac', name: 'Triac driver optocoupler (MOC30xx)', pins: 'A=Anode K=Cathode NC1=NC MT1=Main_terminal NC2=NC_(substrate) MT2=Main_terminal',
    variants: [['MOC3021', 'MOC3021 random-phase (15 mA)', { zc: 0 }], ['MOC3020', 'MOC3020 random-phase (30 mA)', { zc: 0 }], ['MOC3022', 'MOC3022 random-phase (10 mA)', { zc: 0 }], ['MOC3023', 'MOC3023 random-phase (5 mA)', { zc: 0 }],
      ['MOC3041', 'MOC3041 zero-crossing (15 mA)', { zc: 1 }], ['MOC3043', 'MOC3043 zero-crossing (5 mA)', { zc: 1 }], ['MOC3061', 'MOC3061 zero-crossing, 600 V', { zc: 1 }], ['MOC3063', 'MOC3063 zero-crossing, 600 V', { zc: 1 }],
      ['MOC3081', 'MOC3081 zero-crossing, 800 V', { zc: 1 }], ['MOC3083', 'MOC3083 zero-crossing, 800 V', { zc: 1 }]],
    description: 'LED-triggered photo-triac that fires a power triac\'s gate from a logic pin while keeping mains isolated. The zero-crossing versions switch only near 0 V (no inrush) — not for dimming.',
    sim: (ctx) => { ledIn(ctx); ctx.add({ type: 'R', a: ctx.n('MT1'), b: ctx.n('MT2'), r: ctx.current('LEDA') > 0.005 ? 40 : 1e9 }, 'T'); },
    info: (ctx) => `LED ${(Math.max(0, ctx.current('LEDA')) * 1000).toFixed(1)} mA → triac ${ctx.current('LEDA') > 0.005 ? 'ON' : 'off'}`,
  }),
  chip({
    type: 'ic-tlp250', name: 'Gate-drive optocoupler TLP250', variants: 'TLP250,TLP350,HCPL-3120', pins: 'NC1=NC A=Anode K=Cathode NC2=NC GND=VEE VO VO2=VO VCC', groups: [['VO', 'VO2']],
    description: 'Isolated 1.5 A gate driver: LED on drives VO up to VCC (15 V typ.) to switch a MOSFET or IGBT on the far side of an isolation barrier.',
    sim: (ctx) => {
      ledIn(ctx);
      if (!ctx.powered('VCC', 'GND', 8)) return;
      ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 2000 }, 'supply');
      ctx.add({ type: 'V', a: ctx.n('VO'), b: ctx.n('GND'), v: ctx.current('LEDA') > 0.005 ? ctx.vd('VCC', 'GND') - 1 : 0.1, r: 5 }, 'VO');
    },
  }),
  chip({
    type: 'ic-pc847', name: 'Quad optocoupler PC847 / LTV-847', variants: 'PC847,LTV-847,TLP521-4', pins: 'A1 K1 A2 K2 A3 K3 A4 K4 E4 C4 E3 C3 E2 C2 E1 C1',
    description: 'Four PC817-type LED + phototransistor channels in one DIP-16.',
    sim: (ctx) => { for (let k = 1; k <= 4; k++) { ledIn(ctx, `A${k}`, `K${k}`); ctx.add({ type: 'R', a: ctx.n(`C${k}`), b: ctx.n(`E${k}`), r: ctx.vd(`A${k}`, `K${k}`) > 1 ? 150 : 1e9 }, `CE${k}`); } },
  }),
];

// =================================================================== 3D-only chips with exact pinouts
const D3 = (type, name, pins, variants, description, extra = {}) => chip({ type, name, pins, variants, description, ...extra });
const MISC = [
  // timers / oscillators / signal
  D3('ic-555', 'Timer 555', 'GND TRIG OUT RESET CTRL=CONT THR=THRES DIS=DISCH VCC', 'NE555P,LM555,SE555,NA555,ICM7555,TLC555,LMC555,TS555',
    'The 555 timer (astable, monostable, PWM). ICM7555 / TLC555 / LMC555 are the low-power CMOS versions with the same pinout.'),
  D3('ic-556', 'Dual timer 556', 'DIS1=DISCH1 THR1=THRES1 CTRL1=CONT1 RST1=RESET1 OUT1 TRIG1 GND TRIG2 OUT2 RST2=RESET2 CTRL2=CONT2 THR2=THRES2 DIS2=DISCH2 VCC', 'NE556N,LM556,ICM7556,TLC556',
    'Two 555 timers in one DIP-14.'),
  D3('ic-lm567', 'Tone decoder LM567', 'OUTF=Output_filter LOOPF=Loop_filter IN=Input VCC=V+ RT=Timing_R CT=Timing_C GND OUT', 'LM567,NE567,LMC567',
    'PLL tone decoder: OUT goes LOW when a tone within the bandwidth of f0 ≈ 1.1 / (RT·CT) is present.'),
  D3('ic-xr2206', 'Function generator XR2206', 'AMSI=AM_input STO=Sine/saw_out MO=Mult_out VCC TC1=Timing_cap TC2=Timing_cap TR1=Timing_R1 TR2=Timing_R2 FSKI=FSK_input BIAS SYNCO=Sync_out GND WAVEA1=Wave_adj WAVEA2=Wave_adj SYMA1=Sym_adj SYMA2=Sym_adj', 'XR2206CP',
    'Sine / triangle / square function-generator IC (0.01 Hz – 1 MHz).'),
  D3('ic-icl8038', 'Waveform generator ICL8038', 'SADJ1=Sine_adj SINE=Sine_out TRI=Triangle_out DUTY1=Duty/freq_A DUTY2=Duty/freq_B VCC=V+ FMB=FM_bias FMS=FM_sweep_in SQ=Square_out CT=Timing_cap VEE=V−_/_GND SADJ2=Sine_adj NC1=NC NC2=NC', 'ICL8038CCPD',
    'Precision sine / triangle / square oscillator (0.001 Hz – 300 kHz).'),
  D3('ic-lm331', 'Voltage-to-frequency converter LM331', 'IOUT=Current_out IREF=Ref_current FOUT=Freq_out GND RC=R/C THR=Threshold CIN=Comparator_in VCC=VS', 'LM331N,LM231',
    'Precision voltage-to-frequency (and frequency-to-voltage) converter up to 100 kHz.'),
  D3('ic-lm723', 'Adjustable voltage regulator LM723', 'NC1=NC CL=Current_limit CS=Current_sense INV=Inverting_in NINV=Non-inv_in VREF V-=V− NC2=NC VZ VOUT VC=Vc V+ COMP=Freq_comp NC3=NC', 'LM723CN,UA723',
    'Classic adjustable linear regulator controller (2–37 V) for bench supplies with an external pass transistor.'),
  D3('ic-lm386', 'Audio amplifier LM386', 'G1=Gain IN-=−IN IN+=+IN GND OUT=Vout VCC=VS BYP=Bypass G8=Gain', 'LM386N-1,LM386N-3,LM386N-4,NJM386',
    'Low-voltage audio power amplifier (0.3–1 W into 8 Ω). Gain 20, or 200 with 10 µF between pins 1 and 8.'),
  D3('ic-tda2822', 'Dual audio amplifier TDA2822M', 'OUT1 VCC OUT2 GND IN2-=IN2− IN2+ IN1+ IN1-=IN1−', 'TDA2822M,TDA2822',
    'Dual low-voltage power amplifier (stereo or bridged, 1.8–15 V) for headphones and small speakers.'),
  // interface
  D3('ic-max232', 'RS-232 transceiver MAX232', 'C1+ VS+=V+ C1-=C1− C2+ C2-=C2− VS-=V− T2OUT R2IN R2OUT T2IN T1IN R1OUT R1IN T1OUT GND VCC', 'MAX232CPE,MAX232N,MAX3232CPE,ST232,HIN232',
    'Converts TTL serial to RS-232 levels (±7–10 V) with four external capacitors. MAX3232 runs from 3.3 V.'),
  D3('ic-max485', 'RS-485 transceiver MAX485', 'RO RE=RE̅ DE DI GND A B VCC', 'MAX485CPA,SN75176BP,MAX481,MAX487,ADM485,SP485',
    'Half-duplex RS-485 / RS-422 transceiver: long-distance differential serial (Modbus, DMX512).'),
  D3('ic-mcp2551', 'CAN transceiver MCP2551', 'TXD VSS VDD RXD VREF CANL CANH RS', 'MCP2551-I/P,MCP2562-E/P',
    'High-speed CAN bus transceiver (1 Mbit/s): connects a CAN controller to the CANH/CANL bus.'),
  D3('ic-mcp2515', 'CAN controller MCP2515 (SPI)', 'TXCAN RXCAN CLKOUT TX0RTS=TX0RTS̅ TX1RTS=TX1RTS̅ TX2RTS=TX2RTS̅ OSC2 OSC1 VSS RX1BF=RX1BF̅ RX0BF=RX0BF̅ INT=INT̅ SCK SI SO CS=CS̅ RESET=RESET̅ VDD', 'MCP2515-I/P',
    'Stand-alone CAN 2.0B controller with SPI; pair it with an MCP2551 transceiver.'),
  D3('ic-enc28j60', 'Ethernet controller ENC28J60', 'VCAP VSS CLKOUT INT=INT̅ NC SO SI SCK CS=CS̅ RESET=RESET̅ VSSRX TPIN-=TPIN− TPIN+ RBIAS VDDTX TPOUT-=TPOUT− TPOUT+ VSSTX VDDRX VDDPLL VSSPLL VSSOSC OSC1 OSC2 VDDOSC LEDB LEDA VDD', 'ENC28J60-I/SP',
    '10BASE-T Ethernet controller with SPI (the chip on most cheap Arduino Ethernet modules).'),
  D3('ic-pcf8574', 'I/O expander PCF8574 (I2C)', 'A0 A1 A2 P0 P1 P2 P3 VSS P4 P5 P6 P7 INT=INT̅ SCL SDA VDD', 'PCF8574P,PCF8574AP',
    '8 quasi-bidirectional I/O pins over I2C (PCF8574 at 0x20–0x27, PCF8574A at 0x38–0x3F) — the chip on LCD I2C backpacks.'),
  D3('ic-mcp23017', 'I/O expander MCP23017 (I2C)', 'GPB0 GPB1 GPB2 GPB3 GPB4 GPB5 GPB6 GPB7 VDD VSS NC1=NC SCL SDA NC2=NC A0 A1 A2 RESET=RESET̅ INTB INTA GPA0 GPA1 GPA2 GPA3 GPA4 GPA5 GPA6 GPA7', 'MCP23017-E/SP',
    '16 extra I/O pins over I2C (address 0x20–0x27).'),
  D3('ic-mcp23s17', 'I/O expander MCP23S17 (SPI)', 'GPB0 GPB1 GPB2 GPB3 GPB4 GPB5 GPB6 GPB7 VDD VSS CS=CS̅ SCK SI SO A0 A1 A2 RESET=RESET̅ INTB INTA GPA0 GPA1 GPA2 GPA3 GPA4 GPA5 GPA6 GPA7', 'MCP23S17-E/SP',
    '16 extra I/O pins over SPI (10 MHz).'),
  D3('ic-mcp23008', 'I/O expander MCP23008 (I2C)', 'SCL SDA A2 A1 A0 RESET=RESET̅ NC INT VSS GP0 GP1 GP2 GP3 GP4 GP5 GP6 GP7 VDD', 'MCP23008-E/P,MCP23S08-E/P',
    '8 extra I/O pins over I2C.'),
  // memory
  D3('ic-eeprom-i2c', 'Serial EEPROM 24Cxx (I2C)', 'A0 A1 A2 GND=VSS SDA SCL WP VCC',
    [['24LC256', '24LC256 (32 KB)'], ['AT24C256', 'AT24C256 (32 KB)'], ['24LC512', '24LC512 (64 KB)'], ['24LC128', '24LC128 (16 KB)'], ['24LC64', '24LC64 (8 KB)'], ['24LC32', '24LC32 (4 KB)'],
      ['24C16', '24C16 (2 KB)'], ['24C08', '24C08 (1 KB)'], ['24C04', '24C04 (512 B)'], ['24C02', '24C02 (256 B)'], ['AT24C02', 'AT24C02 (256 B)'], ['24FC1025', '24FC1025 (128 KB)']].map(([m, n]) => [m, n, {}]),
    'I2C serial EEPROM (address 0x50–0x57 set by A0–A2). WP HIGH write-protects.'),
  D3('ic-eeprom-93c', 'Serial EEPROM 93Cxx (Microwire)', 'CS CLK DI DO VSS ORG NC VCC', '93C46,93C56,93C66,93LC46B,93LC66',
    'Three-wire Microwire EEPROM; ORG selects 8- or 16-bit words.'),
  D3('ic-spi-mem', 'SPI flash / EEPROM / SRAM (DIP-8)', 'CS=CS̅ SO=SO_/_IO1 WP=WP̅_/_IO2 VSS SI=SI_/_IO0 SCK HOLD=HOLD̅_/_IO3 VCC',
    [['W25Q32JVDIQ', 'W25Q32 SPI flash (4 MB)'], ['W25Q64JVDIQ', 'W25Q64 SPI flash (8 MB)'], ['W25Q16JVDIQ', 'W25Q16 SPI flash (2 MB)'], ['W25Q80DV', 'W25Q80 SPI flash (1 MB)'],
      ['25LC640', '25LC640 SPI EEPROM (8 KB)'], ['25LC1024', '25LC1024 SPI EEPROM (128 KB)'], ['25AA512', '25AA512 SPI EEPROM (64 KB)'], ['23LC1024', '23LC1024 SPI SRAM (128 KB)'], ['23K256', '23K256 SPI SRAM (32 KB)'], ['AT25DF041', 'AT25DF041 SPI flash (512 KB)']].map(([m, n]) => [m, n, {}]),
    'SPI serial memories with the common 8-pin pinout.'),
  D3('ic-mem-32k', '32K × 8 memory (JEDEC DIP-28)', 'A14 A12 A7 A6 A5 A4 A3 A2 A1 A0 D0 D1 D2 GND D3 D4 D5 D6 D7 CE=CE̅ A10 OE=OE̅ A11 A9 A8 A13 WE=WE̅ VCC',
    [['62256', '62256 static RAM (32 KB)'], ['AS6C62256', 'AS6C62256 static RAM (32 KB)'], ['HM62256', 'HM62256 static RAM'], ['AT28C256', 'AT28C256 parallel EEPROM (32 KB)']].map(([m, n]) => [m, n, {}]),
    'Byte-wide 32 KB SRAM or EEPROM for retro computers (6502 / Z80 builds).', { wide: true }),
  D3('ic-eprom-27c256', 'EPROM 27C256 (DIP-28)', 'VPP A12 A7 A6 A5 A4 A3 A2 A1 A0 D0 D1 D2 GND D3 D4 D5 D6 D7 CE=CE̅ A10 OE=OE̅ A11 A9 A8 A13 A14 VCC', 'AT27C256R,27C256,W27C512',
    'UV / OTP EPROM (32 KB): pin 1 is VPP and pin 27 is A14.', { wide: true }),
  D3('ic-mem-2k', '2K × 8 memory (DIP-24)', 'A7 A6 A5 A4 A3 A2 A1 A0 D0 D1 D2 GND D3 D4 D5 D6 D7 CE=CE̅ A10 OE=OE̅ WE=WE̅ A9 A8 VCC',
    [['6116', '6116 static RAM (2 KB)'], ['AT28C16', 'AT28C16 parallel EEPROM (2 KB)']].map(([m, n]) => [m, n, {}]), 'Byte-wide 2 KB SRAM / EEPROM (Ben Eater style computers).', { wide: true }),
  // converters
  D3('ic-adc0804', '8-bit ADC ADC0804', 'CS=CS̅ RD=RD̅ WR=WR̅ CLKIN=CLK_IN INTR=INTR̅ VIN+ VIN-=VIN− AGND VREF2=VREF/2 DGND DB7 DB6 DB5 DB4 DB3 DB2 DB1 DB0 CLKR=CLK_R VCC', 'ADC0804LCN,ADC0803',
    '8-bit parallel-output ADC (single channel, 100 µs).'),
  D3('ic-adc0809', '8-bit 8-channel ADC ADC0808 / ADC0809', 'IN3 IN4 IN5 IN6 IN7 START EOC D3=2⁻⁵ OE CLK VCC VREF+ GND D1=2⁻⁷ D2=2⁻⁶ VREF-=VREF− D0=2⁻⁸ D4=2⁻⁴ D5=2⁻³ D6=2⁻² D7=2⁻¹ ALE ADDC=ADD_C ADDB=ADD_B ADDA=ADD_A IN0 IN1 IN2',
    'ADC0809CCN,ADC0808CCN', '8-bit ADC with an 8-input analog multiplexer and parallel output.', { wide: true }),
  D3('ic-mcp3004', '10-bit ADC MCP3004 (4-channel SPI)', 'CH0 CH1 CH2 CH3 NC1=NC NC2=NC DGND CS=CS̅/SHDN DIN DOUT CLK AGND VREF VDD', 'MCP3004-I/P',
    '4-channel 10-bit SPI ADC.'),
  D3('ic-mcp3202', '12-bit ADC MCP3202 (2-channel SPI)', 'CS=CS̅ CH0 CH1 VSS DIN DOUT CLK VDD', 'MCP3202-CI/P,MCP3002-I/P',
    '2-channel SPI ADC (MCP3202 12-bit, MCP3002 10-bit).'),
  D3('ic-mcp3208', '12-bit ADC MCP3208 (8-channel SPI)', 'CH0 CH1 CH2 CH3 CH4 CH5 CH6 CH7 DGND CS=CS̅/SHDN DIN DOUT CLK AGND VREF VDD', 'MCP3208-CI/P,MCP3204-CI/P',
    '8-channel 12-bit SPI ADC (MCP3204: 4 channels, 14-pin variant).'),
  D3('ic-pcf8591', '8-bit ADC + DAC PCF8591 (I2C)', 'AIN0 AIN1 AIN2 AIN3 A0 A1 A2 VSS SDA SCL OSC EXT AGND VREF AOUT VDD', 'PCF8591P',
    'Four 8-bit analog inputs and one analog output over I2C (address 0x48–0x4F).'),
  D3('ic-mcp4921', '12-bit DAC MCP4921 (SPI)', 'VDD CS=CS̅ SCK SDI LDAC=LDAC̅ VREFA AVSS VOUTA', 'MCP4921-E/P,MCP4911-E/P,MCP4901-E/P',
    'Single-channel SPI DAC (12 / 10 / 8-bit) with a buffered reference input.'),
  D3('ic-mcp4922', 'Dual 12-bit DAC MCP4922 (SPI)', 'VDD NC1=NC CS=CS̅ SCK SDI NC2=NC NC3=NC LDAC=LDAC̅ SHDN=SHDN̅ VOUTB VREFB AVSS VREFA VOUTA', 'MCP4922-E/P,MCP4912-E/P,MCP4902-E/P',
    'Two-channel SPI DAC (12 / 10 / 8-bit).'),
  D3('ic-dac0808', '8-bit DAC DAC0808', 'NC GND VEE IOUT A1=A1_(MSB) A2 A3 A4 A5 A6 A7 A8=A8_(LSB) VCC VREF+ VREF-=VREF− COMP', 'DAC0808LCN,MC1408',
    'Current-output 8-bit multiplying DAC.'),
  D3('ic-tlc5615', '10-bit DAC TLC5615 (SPI)', 'DIN SCLK CS=CS̅ DOUT AGND REFIN OUT VDD', 'TLC5615CP',
    'Serial 10-bit voltage-output DAC.'),
  D3('ic-mcp41xxx', 'Digital potentiometer MCP41xxx / MCP4131 (SPI)', 'CS=CS̅ SCK SI=SI_/_SDI/SDO VSS PA0=P0A PW0=P0W PB0=P0B VDD',
    [['MCP41010', 'MCP41010 10 kΩ, 256 steps'], ['MCP41050', 'MCP41050 50 kΩ'], ['MCP41100', 'MCP41100 100 kΩ'], ['MCP4131-103', 'MCP4131 10 kΩ, 129 steps'], ['MCP4151-103', 'MCP4151 10 kΩ, 257 steps'], ['MCP4131-503', 'MCP4131 50 kΩ']].map(([m, n]) => [m, n, {}]),
    'SPI-controlled potentiometer: the wiper (P0W) moves between P0A and P0B.'),
  D3('ic-x9c', 'Digital potentiometer X9C10x (up/down)', 'INC=INC̅ UD=U/D̅ VH=VH_/_RH VSS VW=VW_/_RW VL=VL_/_RL CS=CS̅ VCC',
    [['X9C103', 'X9C103 10 kΩ, 100 steps'], ['X9C104', 'X9C104 100 kΩ'], ['X9C102', 'X9C102 1 kΩ'], ['X9C503', 'X9C503 50 kΩ']].map(([m, n]) => [m, n, {}]),
    'Non-volatile digital pot stepped by INC̅ pulses in the direction set by U/D̅.'),
  // clocks
  D3('ic-ds1307', 'Real-time clock DS1307 (I2C)', 'X1 X2 VBAT GND SDA SCL SQW=SQW/OUT VCC', 'DS1307N',
    'Battery-backed RTC (address 0x68): add a 32.768 kHz crystal on X1/X2 and a CR2032 on VBAT.'),
  D3('ic-ds1302', 'Real-time clock DS1302 (3-wire)', 'VCC2 X1 X2 GND CE=CE_(RST) IO=I/O SCLK VCC1', 'DS1302',
    'Trickle-charge RTC with a 3-wire serial interface.'),
  D3('ic-pcf8563', 'Real-time clock PCF8563 (I2C)', 'OSCI OSCO INT=INT̅ VSS SDA SCL CLKOUT VDD', 'PCF8563P',
    'Low-power RTC with alarm and timer (address 0x51).'),
  // LED drivers
  D3('ic-max7219', 'LED display driver MAX7219', 'DIN DIG0 DIG4 GND DIG6 DIG2 DIG3 DIG7 GND2=GND DIG5 DIG1 LOAD=LOAD_(CS) CLK SEGA=SEG_A SEGF=SEG_F SEGB=SEG_B SEGG=SEG_G ISET VCC=V+ SEGC=SEG_C SEGE=SEG_E SEGDP=SEG_DP SEGD=SEG_D DOUT',
    'MAX7219CNG,MAX7221CNG', 'Drives 8 seven-segment digits or a 64-LED matrix over SPI (one resistor on ISET sets the segment current). Use the MAX7219 matrix module to simulate one.', { groups: [['GND', 'GND2']] }),
  D3('ic-tlc5940', '16-channel PWM LED driver TLC5940', 'OUT1 OUT2 OUT3 OUT4 OUT5 OUT6 OUT7 OUT8 OUT9 OUT10 OUT11 OUT12 OUT13 OUT14 OUT15 XERR SOUT GSCLK DCPRG IREF VCC GND BLANK XLAT SCLK SIN VPRG OUT0', 'TLC5940NT',
    '16 constant-current sink channels with 12-bit PWM each (grayscale) and 6-bit dot correction.', { wide: true }),
  D3('ic-ws2811', 'RGB LED driver WS2811', 'OUTR OUTG OUTB GND DOUT DIN SET VDD', 'WS2811',
    'The single-wire RGB driver inside addressable LED strings (800 kHz data, cascades DIN → DOUT).'),
  // power / gate drivers / switch-mode
  D3('ic-ir2110', 'Half-bridge gate driver IR2110', 'LO COM VCC NC1=NC VS VB HO NC2=NC VDD HIN SD LIN VSS NC3=NC', 'IR2110PBF,IR2113PBF',
    'High- and low-side MOSFET / IGBT driver (500 V / 600 V) with bootstrap supply.'),
  D3('ic-ir2104', 'Half-bridge gate driver IR2104', 'VCC IN SD=SD̅ COM LO VS HO VB', 'IR2104PBF,IR2184PBF',
    'Single-input half-bridge driver with built-in dead time.'),
  D3('ic-l297', 'Stepper motor controller L297', 'SYNC GND HOME A INH1 B C INH2 D EN=ENABLE CTRL=CONTROL VS SENS2 SENS1 VREF OSC CW=CW/CCW̅ CLOCK HALF=HALF/FULL̅ RESET=RESET̅', 'L297',
    'Step / direction controller that drives an L298 for bipolar steppers with chopper current control.'),
  D3('ic-mc34063', 'DC-DC converter controller MC34063', 'SWC=Switch_collector SWE=Switch_emitter CT=Timing_cap GND CINV=Comparator_in VCC IPK=Ipk_sense DRC=Driver_collector', 'MC34063AP,MC33063AP',
    '1.5 A switching regulator controller: buck, boost or inverting with a few parts.'),
  D3('ic-tl494', 'PWM controller TL494', '1IN+ 1IN-=1IN− FB=Feedback DTC CT RT GND C1 E1 E2 C2 VCC OC=Output_ctrl REF 2IN-=2IN− 2IN+', 'TL494CN,KA7500',
    'Classic PWM controller for SMPS and inverters (two error amps, dead-time control).'),
  D3('ic-sg3525', 'PWM controller SG3525', 'INV=Inv_input NI=Non-inv_input SYNC OSC=Osc_out CT RT DIS=Discharge SS=Soft_start COMP SD=Shutdown OUTA GND VC OUTB VCC VREF', 'SG3525AN,KA3525',
    'PWM controller with push-pull outputs for converters and inverters.'),
  D3('ic-uc384x', 'Current-mode PWM controller UC3842 family', 'COMP VFB ISENSE=I_SENSE RTCT=RT/CT GND OUT VCC VREF', 'UC3842,UC3843,UC3844,UC3845,UC2842',
    'Single-ended current-mode PWM controller for offline flyback supplies.'),
  // MCUs
  D3('ic-avr-8', 'AVR microcontroller 8-pin (ATtiny85 family)', 'PB5=PB5_/_RESET PB3 PB4 GND PB0=PB0_/_MOSI/SDA PB1=PB1_/_MISO PB2=PB2_/_SCK/SCL VCC', 'ATTINY85-20PU,ATTINY45-20PU,ATTINY25-20PU,ATTINY13A-PU',
    '8-pin AVR (8 KB flash on the ATtiny85). Program it with an Arduino as ISP.'),
  D3('ic-avr-14', 'AVR microcontroller 14-pin (ATtiny84 family)', 'VCC PB0=PB0_/_XTAL1 PB1=PB1_/_XTAL2 PB3=PB3_/_RESET PB2 PA7 PA6=PA6_/_MOSI PA5=PA5_/_MISO PA4=PA4_/_SCK PA3 PA2 PA1 PA0 GND', 'ATTINY84A-PU,ATTINY44A-PU,ATTINY24A-PU',
    '14-pin AVR with 11 I/O pins.'),
  D3('ic-avr-20', 'AVR microcontroller 20-pin (ATtiny2313)', 'PA2=PA2_/_RESET PD0=PD0_/_RXD PD1=PD1_/_TXD PA1=PA1_/_XTAL2 PA0=PA0_/_XTAL1 PD2=PD2_/_INT0 PD3=PD3_/_INT1 PD4 PD5 GND PD6 PB0 PB1 PB2 PB3 PB4 PB5=PB5_/_MOSI PB6=PB6_/_MISO PB7=PB7_/_SCK VCC',
    'ATTINY2313A-PU,ATTINY4313-PU', '20-pin AVR with a hardware UART.'),
  D3('ic-avr-28', 'AVR microcontroller 28-pin (ATmega328P family)', 'PC6=PC6_/_RESET PD0=PD0_/_RXD PD1=PD1_/_TXD PD2=PD2_/_INT0 PD3=PD3_/_INT1 PD4 VCC GND PB6=PB6_/_XTAL1 PB7=PB7_/_XTAL2 PD5 PD6 PD7 PB0 PB1 PB2=PB2_/_SS PB3=PB3_/_MOSI PB4=PB4_/_MISO PB5=PB5_/_SCK AVCC AREF GND2=GND PC0=PC0_/_ADC0 PC1=PC1_/_ADC1 PC2=PC2_/_ADC2 PC3=PC3_/_ADC3 PC4=PC4_/_SDA PC5=PC5_/_SCL',
    'ATMEGA328P-PU,ATMEGA328-PU,ATMEGA168PA-PU,ATMEGA88PA-PU,ATMEGA48PA-PU,ATMEGA8A-PU', 'The Uno\'s microcontroller in DIP-28 for "breadboard Arduino" builds (add a 16 MHz crystal and 22 pF caps). Program it through an Uno.', { groups: [['GND', 'GND2']] }),
  D3('ic-avr-40', 'AVR microcontroller 40-pin (ATmega16 / 32 / 644 / 1284)', 'PB0 PB1 PB2=PB2_/_INT2 PB3 PB4=PB4_/_SS PB5=PB5_/_MOSI PB6=PB6_/_MISO PB7=PB7_/_SCK RESET VCC GND XTAL2 XTAL1 PD0=PD0_/_RXD PD1=PD1_/_TXD PD2 PD3 PD4 PD5 PD6 PD7 PC0=PC0_/_SCL PC1=PC1_/_SDA PC2 PC3 PC4 PC5 PC6 PC7 AVCC GND2=GND AREF PA7 PA6 PA5 PA4 PA3 PA2 PA1 PA0',
    'ATMEGA32A-PU,ATMEGA16A-PU,ATMEGA644PA-PU,ATMEGA1284P-PU,ATMEGA324PA-PU,ATMEGA164PA-PU,ATMEGA8535-16PU', '40-pin AVR with 32 I/O (MightyCore).', { wide: true, groups: [['GND', 'GND2']] }),
  D3('ic-pic-8', 'PIC microcontroller 8-pin (PIC12F)', 'VDD GP5 GP4 GP3=GP3_/_MCLR GP2 GP1=GP1_/_ICSPCLK GP0=GP0_/_ICSPDAT VSS', 'PIC12F675-I/P,PIC12F629-I/P,PIC12F683-I/P,PIC12F1840-I/P,PIC12F508-I/P',
    '8-pin PIC with 6 I/O.'),
  D3('ic-pic-14', 'PIC microcontroller 14-pin (PIC16F684 / 688)', 'VDD RA5 RA4 RA3=RA3_/_MCLR RC5 RC4 RC3 RC2 RC1 RC0 RA2 RA1=RA1_/_ICSPCLK RA0=RA0_/_ICSPDAT VSS', 'PIC16F684-I/P,PIC16F688-I/P,PIC16F1825-I/P',
    '14-pin PIC with 12 I/O.'),
  D3('ic-pic-18', 'PIC microcontroller 18-pin (PIC16F628A / 84A / 88)', 'RA2 RA3 RA4 RA5=RA5_/_MCLR VSS RB0=RB0_/_INT RB1=RB1_/_RX RB2=RB2_/_TX RB3 RB4 RB5 RB6=RB6_/_PGC RB7=RB7_/_PGD VDD RA6=RA6_/_OSC2 RA7=RA7_/_OSC1 RA0 RA1',
    'PIC16F628A-I/P,PIC16F648A-I/P,PIC16F84A-04/P,PIC16F88-I/P,PIC16F819-I/P,PIC16F1827-I/P', '18-pin PIC (the hobby classic).'),
  D3('ic-pic-28', 'PIC microcontroller 28-pin (PIC16F876A / 18F2550)', 'MCLR RA0 RA1 RA2 RA3 RA4 RA5 VSS OSC1 OSC2 RC0 RC1 RC2 RC3 RC4 RC5 RC6=RC6_/_TX RC7=RC7_/_RX VSS2=VSS VDD RB0 RB1 RB2 RB3 RB4 RB5 RB6 RB7',
    'PIC16F876A-I/SP,PIC16F886-I/SP,PIC18F2550-I/SP,PIC18F2520-I/SP,PIC18F25K22-I/SP', '28-pin skinny-DIP PIC.', { groups: [['VSS', 'VSS2']] }),
  D3('ic-pic-40', 'PIC microcontroller 40-pin (PIC16F877A / 18F4550)', 'MCLR RA0 RA1 RA2 RA3 RA4 RA5 RE0 RE1 RE2 VDD VSS OSC1 OSC2 RC0 RC1 RC2 RC3=RC3_/_SCL RD0 RD1 RD2 RD3 RC4=RC4_/_SDA RC5 RC6=RC6_/_TX RC7=RC7_/_RX RD4 RD5 RD6 RD7 VSS2=VSS VDD2=VDD RB0 RB1 RB2 RB3 RB4 RB5 RB6 RB7',
    'PIC16F877A-I/P,PIC16F887-I/P,PIC18F4550-I/P,PIC18F452-I/P,PIC18F4520-I/P,PIC18F45K22-I/P', '40-pin PIC with 33 I/O.', { wide: true, groups: [['VSS', 'VSS2'], ['VDD', 'VDD2']] }),
  D3('ic-8051-40', '8051 microcontroller (AT89S52)', 'P10=P1.0 P11=P1.1 P12=P1.2 P13=P1.3 P14=P1.4 P15=P1.5_/_MOSI P16=P1.6_/_MISO P17=P1.7_/_SCK RST P30=P3.0_/_RXD P31=P3.1_/_TXD P32=P3.2_/_INT0 P33=P3.3_/_INT1 P34=P3.4_/_T0 P35=P3.5_/_T1 P36=P3.6_/_WR P37=P3.7_/_RD XTAL2 XTAL1 GND P20=P2.0 P21=P2.1 P22=P2.2 P23=P2.3 P24=P2.4 P25=P2.5 P26=P2.6 P27=P2.7 PSEN=PSEN̅ ALE EA=EA̅_/_VPP P07=P0.7 P06=P0.6 P05=P0.5 P04=P0.4 P03=P0.3 P02=P0.2 P01=P0.1 P00=P0.0 VCC',
    'AT89S52-24PU,AT89S51-24PU,AT89C51,STC89C52RC,P89V51RD2', 'The classic 8051 family (4 × 8-bit ports).', { wide: true }),
  D3('ic-8051-20', '8051 microcontroller 20-pin (AT89C2051)', 'RST P30=P3.0_/_RXD P31=P3.1_/_TXD XTAL2 XTAL1 P32=P3.2_/_INT0 P33=P3.3_/_INT1 P34=P3.4_/_T0 P35=P3.5_/_T1 GND P37=P3.7 P10=P1.0_/_AIN0 P11=P1.1_/_AIN1 P12=P1.2 P13=P1.3 P14=P1.4 P15=P1.5 P16=P1.6 P17=P1.7 VCC',
    'AT89C2051-24PU,AT89C4051-24PU', '20-pin 8051 with an analog comparator.'),
  D3('ic-msp430-20', 'MSP430 microcontroller 20-pin (MSP430G2553)', 'DVCC P10=P1.0 P11=P1.1_/_RXD P12=P1.2_/_TXD P13=P1.3 P14=P1.4 P15=P1.5 P20=P2.0 P21=P2.1 P22=P2.2 P23=P2.3 P24=P2.4 P25=P2.5 P16=P1.6_/_SCL P17=P1.7_/_SDA RST=RST̅ TEST XOUT=XOUT_/_P2.7 XIN=XIN_/_P2.6 DVSS',
    'MSP430G2553IN20,MSP430G2452IN20', 'TI ultra-low-power 16-bit MCU (LaunchPad chip).'),
];

// Multiwatt / TO-220-5 power ICs (separate packages).
const L298_PINS = [['SENSA', 'Sense A'], ['OUT1', 'Out 1'], ['OUT2', 'Out 2'], ['VS', 'VS (motor)'], ['IN1', 'In 1'], ['ENA', 'Enable A'], ['IN2', 'In 2'], ['GND', 'GND'], ['VSS', 'VSS (logic 5 V)'], ['IN3', 'In 3'], ['ENB', 'Enable B'], ['IN4', 'In 4'], ['OUT3', 'Out 3'], ['OUT4', 'Out 4'], ['SENSB', 'Sense B']];
const TDA7294_PINS = [['STBYGND', 'Stand-by GND'], ['IN-', 'IN−'], ['IN+', 'IN+'], ['INMUTE', 'IN+ mute'], ['NC5', 'NC'], ['BOOT', 'Bootstrap'], ['VSP', '+VS signal'], ['VSN', '−VS signal'], ['STBY', 'Stand-by'], ['MUTE', 'Mute'], ['NC11', 'NC'], ['NC12', 'NC'], ['VPP', '+VS power'], ['OUT', 'Output'], ['VPN', '−VS power']];
function multiwattChip(type, name, pinsArr, variants, description, sim) {
  const list = multiwattPins(pinsArr);
  const vs = vars(variants);
  return {
    type, name, category: 'ICs', simulated: !!sim, leaded: true, insertDepth: INSERT,
    description: sim ? description : description + NOT_SIM,
    variants: vs, defaults: { ...vs[0].props }, modelProps: ['mark'],
    pins: () => list, value: (p) => p.mark, summary: (p) => `${p.mark} ${name.replace(/\s*\(.*\)$/, '')}`,
    build: (p) => multiwatt(`${p.mark}|`),
    specs: (p) => ({ 'Part number': p.mark, Package: 'Multiwatt-15 (two staggered rows)', Pinout: pinsArr.map(([id], i) => `${i + 1} ${id}`).join(', ') }),
    ...(sim ? { sim } : {}),
  };
}
const POWER_ICS = [
  multiwattChip('ic-l298', 'Dual H-bridge L298N (Multiwatt-15)', L298_PINS, 'L298N,L298HN', 'The 2 A dual H-bridge chip on L298N motor modules: IN1/IN2 steer OUT1/OUT2 while ENA is HIGH.', (ctx) => {
    if (!ctx.powered('VSS', 'GND', 4)) return;
    ctx.add({ type: 'R', a: ctx.n('VSS'), b: ctx.n('GND'), r: 500 }, 'supply');
    const vs = Math.max(0, ctx.vd('VS', 'GND'));
    for (const [en, a, b, oa, ob, sense] of [['ENA', 'IN1', 'IN2', 'OUT1', 'OUT2', 'SENSA'], ['ENB', 'IN3', 'IN4', 'OUT3', 'OUT4', 'SENSB']]) {
      if (!ctx.logic(en)) continue;
      ctx.add({ type: 'V', a: ctx.n(oa), b: ctx.n(sense), v: ctx.logic(a) ? Math.max(0, vs - 1.8) : 0.6, r: 1 }, oa);
      ctx.add({ type: 'V', a: ctx.n(ob), b: ctx.n(sense), v: ctx.logic(b) ? Math.max(0, vs - 1.8) : 0.6, r: 1 }, ob);
    }
  }),
  multiwattChip('ic-tda7294', 'Audio amplifier TDA7294 (Multiwatt-15)', TDA7294_PINS, 'TDA7294V,TDA7293V', '100 W DMOS audio power amplifier (±40 V).'),
];
const TO2205 = (type, name, order, labels, variants, description, category = 'ICs') => {
  const vs = vars(variants);
  const pins = inlinePins(order, labels);
  return {
    type, name, category, simulated: false, leaded: true, insertDepth: INSERT, description: description + NOT_SIM,
    variants: vs, defaults: { ...vs[0].props }, modelProps: ['mark'],
    pins: () => pins, value: (p) => p.mark, summary: (p) => `${p.mark} ${name.replace(/\s*\(.*\)$/, '')}`,
    build: (p) => to220(`5|${p.mark}|`),
    specs: (p) => ({ 'Part number': p.mark, Package: 'TO-220-5 (leads formed to 2.54 mm)', Pinout: order.map((id, i) => `${i + 1} ${labels[id] || id}`).join(', ') }),
  };
};
POWER_ICS.push(
  TO2205('reg-lm2596', 'Buck regulator LM2596 / LM2576 (TO-220-5)', ['VIN', 'OUT', 'GND', 'FB', 'ON'], { VIN: 'VIN', OUT: 'Output (switch)', GND: 'GND (tab)', FB: 'Feedback', ON: 'ON/OFF̅' },
    [['LM2596T-5.0', 'LM2596 5 V, 3 A'], ['LM2596T-3.3', 'LM2596 3.3 V, 3 A'], ['LM2596T-12', 'LM2596 12 V, 3 A'], ['LM2596T-ADJ', 'LM2596 adjustable, 3 A'], ['LM2576T-5.0', 'LM2576 5 V, 3 A'], ['LM2576T-ADJ', 'LM2576 adjustable, 3 A'], ['LM2575T-5.0', 'LM2575 5 V, 1 A']].map(([m, n]) => [m, n, {}]),
    'Simple-switcher step-down regulator: add an inductor, a Schottky diode and two capacitors.', 'Power'),
  TO2205('reg-lm2577', 'Boost regulator LM2577 (TO-220-5)', ['COMP', 'FB', 'GND', 'SW', 'VIN'], { COMP: 'Compensation', FB: 'Feedback', GND: 'GND (tab)', SW: 'Switch', VIN: 'VIN' },
    'LM2577T-ADJ,LM2577T-12,LM2577T-15', 'Step-up (boost) switching regulator, 3 A switch.', 'Power'),
  TO2205('ic-tda2030', 'Audio amplifier TDA2030 / LM1875 (TO-220-5)', ['IN+', 'IN-', 'VEE', 'OUT', 'VCC'], { 'IN+': '+IN', 'IN-': '−IN', VEE: '−VS', OUT: 'Output', VCC: '+VS (tab)' },
    'TDA2030A,TDA2050,LM1875T', '14–30 W audio power amplifier (single or split supply).'),
  TO2205('ic-tda2003', 'Audio amplifier TDA2003 (TO-220-5)', ['IN+', 'IN-', 'GND', 'OUT', 'VS'], { 'IN+': '+IN', 'IN-': '−IN', GND: 'GND (tab)', OUT: 'Output', VS: 'Supply' },
    'TDA2003,TDA2002', '10 W car-radio audio amplifier (8–18 V).'),
);

// Crystal oscillator cans (frequency is the part number).
const OSC_F = [1, 1.8432, 4, 8, 10, 11.0592, 12, 14.31818, 16, 20, 24, 25, 27, 32, 40, 48, 50, 100];
const oscillator = (half) => {
  const vs = OSC_F.map((f) => ({ id: `${half ? 'H' : 'F'}${f}`, name: `${f} MHz oscillator (${half ? 'half' : 'full'} size)`, props: { mark: `${f} MHz`, mhz: f }, aliases: [`${f}mhz`, `${f} mhz oscillator`] }));
  const pins = oscPins(half);
  return {
    type: half ? 'osc-half' : 'osc-full', name: `Crystal oscillator, ${half ? 'half size (DIP-8)' : 'full size (DIP-14)'}`, category: 'ICs', simulated: false, leaded: true, insertDepth: INSERT,
    description: `Complete clock oscillator in a metal can: power it and OUT gives a square wave at the marked frequency (pins ${pins.map((p) => p.label).join(', ')}).${NOT_SIM}`,
    variants: vs, defaults: { ...vs[8].props }, modelProps: ['mark'],
    pins: () => pins, value: (p) => p.mark, summary: (p) => `${p.mark} oscillator`,
    build: (p) => oscCan(`${half ? 1 : 0}|${p.mark}`),
    specs: (p) => ({ Frequency: p.mark, Output: 'CMOS / TTL square wave', Supply: '5 V (3.3 V parts exist)', Package: half ? 'Half-size metal can (DIP-8 footprint)' : 'Full-size metal can (DIP-14 footprint)' }),
  };
};

export const CHIPS = [...GATES, ...SEQ, ...COUNT, ...DEC, ...MUX, ...OPAMPS, ...DRIVERS, ...OPTO, ...MISC, ...POWER_ICS.filter((d) => d.category === 'ICs'), oscillator(false), oscillator(true)];
export const CHIP_POWER = POWER_ICS.filter((d) => d.category === 'Power');
/** Extra part numbers for existing parts with the same pinout. */
export const IC_MORE = {
  'ic-pc817': ['LTV-817', 'EL817', 'TLP521-1', 'PS2501-1', 'K817P', 'PC123'],
  'ic-opto-6pin': ['4N26', '4N27', '4N28', '4N32', '4N36', '4N37', 'CNY17-1', 'CNY17-2', 'CNY17-3', 'CNY17-4', 'H11A1', 'H11B1', 'TIL111', 'MCT2E'],
  'ic-lm393': ['LM293', 'LM193', 'TLC393', 'LM393A'],
  'ic-lm339': ['LM239', 'LM139', 'TLC339', 'LM339A'],
  'ic-cd4051': ['74HCT4051', 'CD4051BE'],
  'ic-cd4066': ['CD4016', 'HEF4016', '74HC4016'],
  'ic-l293d': ['SN754410NE', 'L293B', 'L293NE'],
  'ic-uln2003': ['ULN2004A', 'TD62003APG', 'ULN2001'],
  'ic-uln2803': ['ULN2804A', 'TD62083APG'],
  'ic-74hc595': ['74HCT595', 'SN74HC595N', '74LV595'],
  'ic-cd4017': ['HEF4017', '74HC4017', 'CD4017BE'],
  'ic-74hc125': ['74HC126'],
  'ic-cd4040': ['74HC4040'],
  'ic-mcp3008': ['MCP3008-I/P'],
};
/** Old parts replaced by a combined component above; hidden from the panel, still loadable in saved projects. */
export const SUPERSEDED = [
  'ic-74hc00', 'ic-74hc08', 'ic-74hc32', 'ic-74hc86', 'ic-74hc7266', 'ic-74hc04', 'ic-74hc14', 'ic-cd4069', 'ic-74hc10', 'ic-74hc11', 'ic-74hc27', 'ic-74hc20', 'ic-74hc21',
  'ic-cd4011', 'ic-cd4001', 'ic-cd4081', 'ic-cd4071', 'ic-cd4070', 'ic-lm741', 'ic-lm358', 'ic-opamp-dual', 'ic-lm324',
  'ic-atmega328p', 'ic-attiny84', 'ic-attiny85', 'ic-24lc256', 'ic-ne556', 'ic-ne555', 'ic-moc3021', 'ic-l293dd',
  'diode-1n4007', 'diode-1n5819', 'diode-axial', 'diode-zener', 'npn-2n2222', 'pnp-2n3906', 'npn-bc547', 'mosfet-irlz44n', 'mosfet-irf540n', 'reg-7805', 'darlington-tip120',
  'standoff-m3', 'heatsink-to220', 'perfboard', 'crystal-16mhz', 'thermistor-ntc',
  'servo-sg90', 'servo-mg996r', 'dc-motor-130', 'stepper-nema17', 'fan-5v',
];
void P;
