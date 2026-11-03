// DIP integrated circuits that straddle the breadboard channel: 74HC595, L293D, ULN2003A, LM358, 74HC00,
// PC817, NE555, ATtiny85. Pin 1 is bottom-left (next to the notch); numbering runs counter-clockwise.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { KM } from '../kit/kit.js';
import { diodeIs } from '../../circuit/mna.ts';
import { dip } from './packages.js';

const P = 2.54;
const INSERT = 2.5;
const ROW = 3.81;        // half of the 0.3" row spacing
const BODY_Y = 0.9;      // body bottom above the breadboard

/** Pin positions of a DIP-n package centred on the channel. */
export function dipPins(names, n = names.length) {
  const half = n / 2;
  return names.map((label, i) => {
    const bottom = i < half;
    const k = bottom ? i : n - 1 - i;
    const x = (k - (half - 1) / 2) * P;
    const [id, text2] = Array.isArray(label) ? label : [label, label];
    return { id, label: `${i + 1}: ${text2}`, x, y: 0, z: bottom ? ROW : -ROW, kind: 'lead' };
  });
}

function dipBuild(n, lines, { wide = false } = {}) {
  const half = n / 2;
  const len = half * P + 0.4, w = wide ? 13.6 : 6.4, h = 3.4;
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(len, h, w, 2, 0.3), KM.chip, mat(0, BODY_Y + h / 2, 0));
  for (let k = 0; k < half; k++) {
    const x = (k - (half - 1) / 2) * P;
    for (const s of [-1, 1]) {
      b.box(0.55, 0.3, 1.6, KM.pin, mat(x, BODY_Y + 1.1, s * (w / 2 + 0.6)));
      b.box(1.2, 1.6, 0.3, KM.pin, mat(x, BODY_Y + 0.4, s * ROW));
      b.box(0.5, BODY_Y + INSERT, 0.25, KM.pin, mat(x, (BODY_Y - INSERT) / 2, s * ROW));
    }
  }
  const g = new THREE.Group();
  g.add(b.build({ name: 'dip' }));
  const tex = canvasTexture((len - 0.8) * 40, (w - 0.6) * 40, (ctx, cw, ch) => {
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#26282b';
    ctx.beginPath(); ctx.arc(0, ch / 2, ch * 0.15, -Math.PI / 2, Math.PI / 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cw * 0.06, ch * 0.77, ch * 0.07, 0, Math.PI * 2); ctx.fill();
    const size = Math.min(ch * 0.26, (cw * 1.6) / Math.max(6, ...lines.map((l) => l.length)));
    lines.forEach((l, i) => text(ctx, l, cw / 2, ch * (lines.length === 1 ? 0.5 : 0.38 + i * 0.3), i ? size * 0.7 : size, { color: i ? '#a6aaaf' : '#c9ccd0', weight: i ? 500 : 650 }));
  });
  const label = new THREE.Mesh(new THREE.PlaneGeometry(len - 0.8, w - 0.6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6 }));
  label.position.y = BODY_Y + h + 0.02;
  g.add(label);
  return g;
}

function ic({ type, name, description, pins, lines, simulated = true, ...rest }) {
  const list = dipPins(pins);
  return {
    type, name, category: 'ICs', description, simulated, leaded: true, insertDepth: INSERT, defaults: {},
    pins: () => list,
    summary: () => name,
    // The marking follows the chosen part number when the part has variants.
    build(props) { return dip(props?.mark || lines[0], pins.length, { maker: lines[1] || '' }); },
    ...rest,
  };
}

/** Logic output: drives `pin` to VCC×level through 50 Ω while the chip is powered. */
const drive = (ctx, pin, level, vccPin = 'VCC', gndPin = 'GND', role = pin) => {
  const vcc = Math.max(0, ctx.vd(vccPin, gndPin));
  ctx.add({ type: 'V', a: ctx.n(pin), b: ctx.n(gndPin), v: level ? vcc : 0, r: 50 }, role);
};

const sr595 = ic({
  type: 'ic-74hc595', name: '74HC595 shift register', lines: ['74HC595N', 'TI 2041'],
  description: '8-bit serial-in, parallel-out shift register. Use shiftOut() on DS/SHCP, then pulse STCP to update Q0–Q7.',
  pins: [['Q1', 'Q1'], ['Q2', 'Q2'], ['Q3', 'Q3'], ['Q4', 'Q4'], ['Q5', 'Q5'], ['Q6', 'Q6'], ['Q7', 'Q7'], ['GND', 'GND'],
    ['Q7S', "Q7' (serial out)"], ['MR', 'MR (reset, active low)'], ['SHCP', 'SHCP (shift clock)'], ['STCP', 'STCP (latch clock)'],
    ['OE', 'OE (output enable, active low)'], ['DS', 'DS (serial data)'], ['Q0', 'Q0'], ['VCC', 'VCC']],
  onPin(ctx, pin, level) {
    const s = ctx.state;
    s.shift ??= 0; s.latch ??= 0;
    if (!ctx.logic('MR')) { s.shift = 0; }
    if (pin === 'SHCP' && level === 1) s.shift = ((s.shift << 1) | ctx.logic('DS')) & 0xff;
    if (pin === 'STCP' && level === 1) { s.latch = s.shift; ctx.sim.invalidate(); }
    if (pin === 'MR' && level === 0) s.shift = 0;
  },
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 2)) return;
    const latch = ctx.state.latch ?? 0;
    ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 50000 }, 'supply');
    if (ctx.logic('OE')) return;   // outputs disabled (high impedance)
    for (let i = 0; i < 8; i++) drive(ctx, `Q${i}`, (latch >> i) & 1);
    drive(ctx, 'Q7S', ((ctx.state.shift ?? 0) >> 7) & 1);
  },
  info: (ctx) => `Latched: ${(ctx.state.latch ?? 0).toString(2).padStart(8, '0')} (Q7…Q0)`,
});

const l293d = ic({
  type: 'ic-l293d', name: 'L293D motor driver', lines: ['L293D', 'H-BRIDGE'],
  description: 'Dual H-bridge: drives two DC motors (or one stepper) up to 600 mA. VCC1 = 5 V logic, VCC2 = motor supply.',
  pins: [['EN12', '1,2EN'], ['1A', '1A'], ['1Y', '1Y'], ['GND', 'GND'], ['GND2', 'GND'], ['2Y', '2Y'], ['2A', '2A'], ['VCC2', 'VCC2 (motor)'],
    ['EN34', '3,4EN'], ['3A', '3A'], ['3Y', '3Y'], ['GND3', 'GND'], ['GND4', 'GND'], ['4Y', '4Y'], ['4A', '4A'], ['VCC1', 'VCC1 (logic 5 V)']],
  groups: () => [['GND', 'GND2', 'GND3', 'GND4']],
  sim(ctx) {
    if (!ctx.powered('VCC1', 'GND', 4)) return;
    ctx.add({ type: 'R', a: ctx.n('VCC1'), b: ctx.n('GND'), r: 200 }, 'supply');
    const vs = Math.max(0, ctx.vd('VCC2', 'GND'));
    for (const [ch, en] of [['1', 'EN12'], ['2', 'EN12'], ['3', 'EN34'], ['4', 'EN34']]) {
      if (!ctx.logic(en)) continue;
      const hi = ctx.logic(`${ch}A`);
      ctx.add({ type: 'V', a: ctx.n(`${ch}Y`), b: ctx.n('GND'), v: hi ? Math.max(0, vs - 1.4) : 0.2, r: 1.5 }, `${ch}Y`);
    }
  },
});

const uln2003 = ic({
  type: 'ic-uln2003', name: 'ULN2003A Darlington array', lines: ['ULN2003A', 'ST 2041'],
  description: 'Seven 500 mA low-side switches. A HIGH on INn pulls OUTn to ground — for relays, steppers and LED strips.',
  pins: [['IN1', 'IN1'], ['IN2', 'IN2'], ['IN3', 'IN3'], ['IN4', 'IN4'], ['IN5', 'IN5'], ['IN6', 'IN6'], ['IN7', 'IN7'], ['GND', 'GND'],
    ['COM', 'COM (flyback)'], ['OUT7', 'OUT7'], ['OUT6', 'OUT6'], ['OUT5', 'OUT5'], ['OUT4', 'OUT4'], ['OUT3', 'OUT3'], ['OUT2', 'OUT2'], ['OUT1', 'OUT1']],
  sim(ctx) {
    for (let i = 1; i <= 7; i++) {
      ctx.add({ type: 'R', a: ctx.n(`IN${i}`), b: ctx.n('GND'), r: 3700 }, `in${i}`);
      if (ctx.vd(`IN${i}`, 'GND') > 1.6 || ctx.logic(`IN${i}`)) ctx.add({ type: 'V', a: ctx.n(`OUT${i}`), b: ctx.n('GND'), v: 0.9, r: 2 }, `OUT${i}`);
    }
  },
});

const lm358 = ic({
  type: 'ic-lm358', name: 'LM358 dual op-amp', lines: ['LM358P', 'TI 2041'],
  description: 'Two general-purpose op-amps (single supply). Works as amplifier or comparator; output swings 0 to VCC−1.5 V.',
  pins: [['OUT1', 'OUT1'], ['IN1-', 'IN1−'], ['IN1+', 'IN1+'], ['GND', 'GND'], ['IN2+', 'IN2+'], ['IN2-', 'IN2−'], ['OUT2', 'OUT2'], ['VCC', 'VCC']],
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 3)) return;
    const vcc = ctx.vd('VCC', 'GND');
    ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 10000 }, 'supply');
    for (const [o, p, m] of [['OUT1', 'IN1+', 'IN1-'], ['OUT2', 'IN2+', 'IN2-']]) {
      const prev = ctx.vd(o, 'GND');
      const target = 1e5 * (ctx.vd(p, 'GND') - ctx.vd(m, 'GND'));
      const hi = vcc - 1.5;
      // Linear region: exact VCCS (works with feedback). Saturated: clamp to the rail.
      if (prev >= hi - 0.01 && target >= hi) ctx.add({ type: 'V', a: ctx.n(o), b: ctx.n('GND'), v: hi, r: 50 }, o);
      else if (prev <= 0.02 && target <= 0) ctx.add({ type: 'V', a: ctx.n(o), b: ctx.n('GND'), v: 0.01, r: 50 }, o);
      else {
        ctx.add({ type: 'R', a: ctx.n(o), b: ctx.n('GND'), r: 50 }, `${o}r`);
        ctx.add({ type: 'G', a: ctx.n(o), b: ctx.n('GND'), c: ctx.n(p), d: ctx.n(m), gm: 1e5 / 50 }, o);
      }
    }
  },
});

const nand = ic({
  type: 'ic-74hc00', name: '74HC00 quad NAND', lines: ['74HC00N', 'NXP'],
  description: 'Four 2-input NAND gates. Output is LOW only when both inputs are HIGH.',
  pins: [['1A', '1A'], ['1B', '1B'], ['1Y', '1Y'], ['2A', '2A'], ['2B', '2B'], ['2Y', '2Y'], ['GND', 'GND'], ['3Y', '3Y'], ['3A', '3A'], ['3B', '3B'], ['4Y', '4Y'], ['4A', '4A'], ['4B', '4B'], ['VCC', 'VCC']],
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 2)) return;
    for (const g of ['1', '2', '3', '4']) drive(ctx, `${g}Y`, !(ctx.logic(`${g}A`) && ctx.logic(`${g}B`)));
  },
});

const pc817 = {
  ...ic({
    type: 'ic-pc817', name: 'PC817 optocoupler', lines: ['PC817', 'SHARP'],
    description: 'LED + phototransistor in one package: isolates a control signal. Pins: 1 anode, 2 cathode, 3 emitter, 4 collector.',
    pins: [['A', 'Anode'], ['K', 'Cathode'], ['E', 'Emitter'], ['C', 'Collector']],
    sim(ctx) {
      ctx.add({ type: 'D', a: ctx.n('A'), b: ctx.n('K'), is: diodeIs(1.2, 0.02, 1.8), n: 1.8 }, 'LED');
      ctx.add({ type: 'R', a: ctx.n('C'), b: ctx.n('E'), r: ctx.vd('A', 'K') > 1.0 ? 150 : 1e9 }, 'CE');
    },
  }),
};

const ne555 = ic({
  type: 'ic-ne555', name: 'NE555 timer', simulated: false, lines: ['NE555P', 'TI 2041'],
  description: 'Classic timer IC (astable/monostable). Shown in 3D; its RC timing needs transient simulation, which comes later.',
  pins: [['GND', 'GND'], ['TRIG', 'TRIG'], ['OUT', 'OUT'], ['RESET', 'RESET'], ['CTRL', 'CTRL'], ['THR', 'THR'], ['DIS', 'DIS'], ['VCC', 'VCC']],
});

const attiny = ic({
  type: 'ic-attiny85', name: 'ATtiny85 microcontroller', simulated: false, lines: ['ATTINY85-20PU', 'Microchip'],
  description: '8-pin AVR microcontroller. Shown in 3D (programming it is not simulated yet).',
  pins: [['PB5', 'PB5 / RESET'], ['PB3', 'PB3'], ['PB4', 'PB4'], ['GND', 'GND'], ['PB0', 'PB0'], ['PB1', 'PB1'], ['PB2', 'PB2'], ['VCC', 'VCC']],
});

// ------------------------------------------------------------ more 74HC logic (same quad-gate pinout as the 74HC00)
const QUAD = [['1A', '1A'], ['1B', '1B'], ['1Y', '1Y'], ['2A', '2A'], ['2B', '2B'], ['2Y', '2Y'], ['GND', 'GND'], ['3Y', '3Y'], ['3A', '3A'], ['3B', '3B'], ['4Y', '4Y'], ['4A', '4A'], ['4B', '4B'], ['VCC', 'VCC']];
const quadGate = (type, name, part, fn, rule) => ic({
  type, name, lines: [part, 'NXP'], pins: QUAD,
  description: `Four 2-input ${name.split(' ').pop()} gates. ${rule}`,
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 2)) return;
    ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 100000 }, 'supply');
    for (const g of ['1', '2', '3', '4']) drive(ctx, `${g}Y`, fn(ctx.logic(`${g}A`), ctx.logic(`${g}B`)));
  },
  info: (ctx) => ['1', '2', '3', '4'].map((g) => `${g}Y=${fn(ctx.logic(`${g}A`), ctx.logic(`${g}B`)) ? 1 : 0}`).join(' '),
});
const and08 = quadGate('ic-74hc08', '74HC08 quad AND', '74HC08N', (a, b) => a && b, 'Output is HIGH only when both inputs are HIGH.');
const or32 = quadGate('ic-74hc32', '74HC32 quad OR', '74HC32N', (a, b) => a || b, 'Output is HIGH when either input is HIGH.');
const xor86 = quadGate('ic-74hc86', '74HC86 quad XOR', '74HC86N', (a, b) => a !== b, 'Output is HIGH when the inputs differ.');

const inv04 = ic({
  type: 'ic-74hc04', name: '74HC04 hex inverter', lines: ['74HC04N', 'NXP'],
  description: 'Six NOT gates: each output is the opposite of its input.',
  pins: [['1A', '1A'], ['1Y', '1Y'], ['2A', '2A'], ['2Y', '2Y'], ['3A', '3A'], ['3Y', '3Y'], ['GND', 'GND'], ['4Y', '4Y'], ['4A', '4A'], ['5Y', '5Y'], ['5A', '5A'], ['6Y', '6Y'], ['6A', '6A'], ['VCC', 'VCC']],
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 2)) return;
    ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 100000 }, 'supply');
    for (let g = 1; g <= 6; g++) drive(ctx, `${g}Y`, !ctx.logic(`${g}A`));
  },
});

// ------------------------------------------------------------ CD4017 decade counter (one of ten outputs HIGH, advances on CLK rising edges)
const CD4017_Q = [3, 2, 4, 7, 10, 1, 5, 6, 9, 11];   // physical pin of Q0..Q9
const cd4017 = ic({
  type: 'ic-cd4017', name: 'CD4017 decade counter', lines: ['CD4017BE', 'TI'],
  description: 'Johnson counter with 10 decoded outputs: each rising edge on CLK moves the HIGH output from Q0 to Q9 (the "LED chaser" chip). RST HIGH returns to Q0; CE must be LOW.',
  pins: Array.from({ length: 16 }, (_, i) => {
    const pin = i + 1;
    const q = CD4017_Q.indexOf(pin);
    if (q >= 0) return [`Q${q}`, `Q${q}`];
    return { 8: ['GND', 'VSS (GND)'], 12: ['CO', 'CO (carry out)'], 13: ['CE', 'CE (clock enable, LOW)'], 14: ['CLK', 'CLK'], 15: ['RST', 'RST (reset, HIGH)'], 16: ['VCC', 'VDD'] }[pin];
  }),
  onPin(ctx, pin, level) {
    const s = ctx.state;
    s.count ??= 0;
    if (pin === 'RST' && level) { s.count = 0; ctx.sim.invalidate(); }
    if (pin === 'CLK' && level && !ctx.logic('CE') && !ctx.logic('RST')) { s.count = (s.count + 1) % 10; ctx.sim.invalidate(); }
  },
  sim(ctx) {
    if (!ctx.powered('VCC', 'GND', 3)) return;
    ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 100000 }, 'supply');
    const c = ctx.logic('RST') ? 0 : ctx.state.count ?? 0;
    for (let q = 0; q < 10; q++) drive(ctx, `Q${q}`, q === c);
    drive(ctx, 'CO', c < 5);
  },
  info: (ctx) => `Count ${ctx.state.count ?? 0} → Q${ctx.state.count ?? 0} HIGH`,
});

// ------------------------------------------------------------ MCP3008 8-channel 10-bit ADC (SPI) — gives the Raspberry Pi analog inputs
const mcp3008 = ic({
  type: 'ic-mcp3008', name: 'MCP3008 8-channel ADC', lines: ['MCP3008-I/P', 'Microchip'],
  description: '10-bit analog-to-digital converter on SPI. The Raspberry Pi has no analog pins: wire CLK→GPIO11, DOUT→GPIO9, DIN→GPIO10, CS→GPIO8 and read it with gpiozero.MCP3008(channel=n).',
  pins: [['CH0', 'CH0'], ['CH1', 'CH1'], ['CH2', 'CH2'], ['CH3', 'CH3'], ['CH4', 'CH4'], ['CH5', 'CH5'], ['CH6', 'CH6'], ['CH7', 'CH7'],
    ['DGND', 'DGND'], ['CS', 'CS/SHDN'], ['DIN', 'DIN (MOSI)'], ['DOUT', 'DOUT (MISO)'], ['CLK', 'CLK (SCLK)'], ['AGND', 'AGND'], ['VREF', 'VREF'], ['VDD', 'VDD']],
  groups: () => [['DGND', 'AGND']],
  sim(ctx) {
    ctx.add({ type: 'R', a: ctx.n('VDD'), b: ctx.n('DGND'), r: 20000 }, 'supply');
    for (let c = 0; c < 8; c++) ctx.add({ type: 'R', a: ctx.n(`CH${c}`), b: ctx.n('AGND'), r: 1e8 }, `in${c}`);   // high-impedance inputs
  },
  info: (ctx) => {
    const vref = ctx.vd('VREF', 'AGND');
    if (vref < 0.5) return 'VREF not connected';
    return Array.from({ length: 8 }, (_, c) => `CH${c} ${Math.round(Math.max(0, Math.min(1, ctx.vd(`CH${c}`, 'AGND') / vref)) * 1023)}`).slice(0, 4).join(' · ');
  },
});

export { ic, drive, dipBuild };
export const ICS = [sr595, l293d, uln2003, lm358, nand, and08, or32, xor86, inv04, cd4017, mcp3008, pc817, ne555, attiny];
