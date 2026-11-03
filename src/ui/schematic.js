// Schematic view: a live 2D circuit diagram generated from the bench netlist. Parts get their standard
// symbols (resistor, capacitor, diode, LED, transistor, MOSFET, switch, battery …), boards / ICs / modules a
// pin box, ground and supply nets get power symbols, and every other net is routed as orthogonal wires
// (or shown as net labels). Breadboards, headers and jumper links are only wiring, so they do not appear.
import { partDef, partPins } from '../parts/registry.ts';
import { nodeKey } from '../circuit/netlist.ts';
import { designators } from '../render/labels.js';
import { displayName } from '../core/world.ts';
import { pinNumber, footprintOf, symbolOf } from '../circuit/pcbinfo.ts';

const NS = 'http://www.w3.org/2000/svg';
const G = 10;                     // grid
const STUB = 20;                  // pin stub length
const PITCH = 20;                 // pin spacing on boxes
const COL_GAP = 170;              // column spacing
const PASS = /^(breadboard|perfboard|proto-board|male-header|female-header|jumper-link|ic-socket|zif-socket|idc-header|screw-terminal|jst-xh|banana-binding)/;
const GND_RE = /^(GND\w*|VSS|AGND|DGND|PGND|GND_\d+|−|-|BM|VM|M|VINM|INM|OUTM|VOUTM|PM|COM)$/i;
const SUP_RE = /^(VCC\w*|VDD\w*|5V\w*|3V3\w*|3\.3V|VIN|VBUS|V\+|VS|VMOT|VM|IOREF|RAW|\+|BP|VP)$/i;

// ------------------------------------------------------------------ symbols
// Each symbol: { w, h, pins: [{ id, x, y, dir }], draw(add) } in local coordinates (centre at 0, 0).
const line = (x1, y1, x2, y2, extra = {}) => ['line', { x1, y1, x2, y2, ...extra }];
const path = (d, extra = {}) => ['path', { d, ...extra }];
const circ = (cx, cy, r, extra = {}) => ['circle', { cx, cy, r, ...extra }];
const rect = (x, y, w, h, extra = {}) => ['rect', { x, y, width: w, height: h, ...extra }];
const txt = (x, y, s, extra = {}) => ['text', { x, y, ...extra }, s];
const arrows = (x, y, out, color) => {
  const d = out ? [[0, 0, 8, -8], [6, 4, 14, -4]] : [[8, -8, 0, 0], [14, -4, 6, 4]];
  return d.flatMap(([a, b, c, e]) => [line(x + a, y + b, x + c, y + e, { stroke: color }), path(`M${x + c} ${y + e} l${out ? -4 : 4} ${out ? 1 : -1} l${out ? 1 : -1} ${out ? 3 : -3}z`, { fill: color, stroke: color })]);
};
const twoPin = (a, b, body, w = 60) => ({ w, h: 30, pins: [{ id: a, x: -w / 2, y: 0, dir: 'l' }, { id: b, x: w / 2, y: 0, dir: 'r' }], draw: body });
const SYM = {
  resistor: (a, b) => twoPin(a, b, () => [line(-30, 0, -18, 0), path('M-18 0 l3 -7 l6 14 l6 -14 l6 14 l6 -14 l6 14 l3 -7'), line(18, 0, 30, 0)]),
  thermistor: (a, b) => twoPin(a, b, () => [line(-30, 0, -15, 0), rect(-15, -6, 30, 12), line(15, 0, 30, 0), path('M-14 12 L14 -12 h6')]),
  ldr: (a, b) => twoPin(a, b, () => [line(-30, 0, -15, 0), rect(-15, -6, 30, 12), line(15, 0, 30, 0), ...arrows(-14, -20, false, '#222')]),
  varistor: (a, b) => twoPin(a, b, () => [line(-30, 0, -15, 0), rect(-15, -6, 30, 12), line(15, 0, 30, 0), path('M-20 12 h6 L14 -12')]),
  fuse: (a, b) => twoPin(a, b, () => [line(-30, 0, 30, 0), rect(-15, -5, 30, 10)]),
  cap: (a, b) => twoPin(a, b, () => [line(-30, 0, -4, 0), line(-4, -12, -4, 12), line(4, -12, 4, 12), line(4, 0, 30, 0)]),
  polcap: (a, b) => twoPin(a, b, () => [line(-30, 0, -4, 0), line(-4, -12, -4, 12), path('M8 -12 Q2 0 8 12'), line(5, 0, 30, 0), txt(-14, -8, '+', { 'font-size': 11 })]),
  inductor: (a, b) => twoPin(a, b, () => [line(-30, 0, -20, 0), path('M-20 0 a5 5 0 0 1 10 0 a5 5 0 0 1 10 0 a5 5 0 0 1 10 0 a5 5 0 0 1 10 0'), line(20, 0, 30, 0)]),
  crystal: (a, b) => twoPin(a, b, () => [line(-30, 0, -9, 0), line(-9, -10, -9, 10), rect(-5, -8, 10, 16), line(9, -10, 9, 10), line(9, 0, 30, 0)]),
  diode: (a, b) => twoPin(a, b, () => [line(-30, 0, -8, 0), path('M-8 -9 L8 0 L-8 9 Z', { fill: '#fff' }), line(8, -9, 8, 9), line(8, 0, 30, 0)]),
  zener: (a, b) => twoPin(a, b, () => [line(-30, 0, -8, 0), path('M-8 -9 L8 0 L-8 9 Z', { fill: '#fff' }), path('M4 -11 L8 -9 L8 9 L12 11'), line(8, 0, 30, 0)]),
  led: (a, b, color = '#d62f2f') => twoPin(a, b, () => [line(-30, 0, -8, 0), path('M-8 -9 L8 0 L-8 9 Z', { fill: color, 'fill-opacity': 0.25 }), line(8, -9, 8, 9), line(8, 0, 30, 0), ...arrows(0, -14, true, color)]),
  photodiode: (a, b) => twoPin(a, b, () => [line(-30, 0, -8, 0), path('M-8 -9 L8 0 L-8 9 Z', { fill: '#fff' }), line(8, -9, 8, 9), line(8, 0, 30, 0), ...arrows(-6, -16, false, '#222')]),
  battery: (a, b) => twoPin(a, b, () => [line(-30, 0, -5, 0), line(-5, -13, -5, 13), line(5, -7, 5, 7, { 'stroke-width': 3 }), line(5, 0, 30, 0), txt(-15, -10, '+', { 'font-size': 11 })]),
  switch: (a, b) => twoPin(a, b, () => [line(-30, 0, -12, 0), circ(-12, 0, 2), circ(12, 0, 2), line(12, 0, 30, 0), line(-14, -8, 14, -8), line(0, -8, 0, -16)]),
  toggle: (a, b) => twoPin(a, b, () => [line(-30, 0, -12, 0), circ(-12, 0, 2), circ(12, 0, 2), line(12, 0, 30, 0), line(-12, 0, 10, -10)]),
  lamp: (a, b) => twoPin(a, b, () => [line(-30, 0, -10, 0), circ(0, 0, 10, { fill: '#fff' }), line(-7, -7, 7, 7), line(-7, 7, 7, -7), line(10, 0, 30, 0)]),
  motor: (a, b) => twoPin(a, b, () => [line(-30, 0, -11, 0), circ(0, 0, 11, { fill: '#fff' }), txt(0, 4, 'M', { 'font-size': 12, 'font-weight': 700 }), line(11, 0, 30, 0)]),
  buzzer: (a, b) => twoPin(a, b, () => [line(-30, 0, -10, 0), path('M-10 -10 h20 v8 a10 10 0 0 1 -20 0 z', { fill: '#fff' }), line(10, 0, 30, 0), txt(-14, -10, '+', { 'font-size': 11 })]),
  speaker: (a, b) => twoPin(a, b, () => [line(-30, 0, -8, 0), rect(-8, -6, 7, 12), path('M-1 -6 L8 -13 L8 13 L-1 6'), line(8, 0, 30, 0)]),
  pot: (a, w, b) => ({ w: 60, h: 40, pins: [{ id: a, x: -30, y: 0, dir: 'l' }, { id: b, x: 30, y: 0, dir: 'r' }, { id: w, x: 0, y: 30, dir: 'd' }],
    draw: () => [line(-30, 0, -15, 0), rect(-15, -6, 30, 12), line(15, 0, 30, 0), line(0, 30, 0, 9), path('M0 7 l-4 6 h8 z', { fill: '#222' })] }),
  spdt: (c, x, y) => ({ w: 60, h: 40, pins: [{ id: c, x: -30, y: 0, dir: 'l' }, { id: x, x: 30, y: -10, dir: 'r' }, { id: y, x: 30, y: 10, dir: 'r' }],
    draw: () => [line(-30, 0, -10, 0), circ(-10, 0, 2), circ(12, -10, 2), circ(12, 10, 2), line(-10, 0, 11, -8), line(12, -10, 30, -10), line(12, 10, 30, 10)] }),
  bjt: (b, c, e, pnp) => ({ w: 50, h: 60, pins: [{ id: b, x: -30, y: 0, dir: 'l' }, { id: c, x: 10, y: -30, dir: 'u' }, { id: e, x: 10, y: 30, dir: 'd' }],
    draw: () => [circ(0, 0, 18, { fill: '#fff' }), line(-30, 0, -6, 0), line(-6, -11, -6, 11, { 'stroke-width': 3 }), line(-6, -5, 10, -16), line(10, -16, 10, -30), line(-6, 5, 10, 16), line(10, 16, 10, 30),
      pnp ? path('M-4 6 l7 1 l-3 5 z', { fill: '#222' }) : path('M10 16 l-8 -1 l3 -5 z', { fill: '#222' })] }),
  relay: (c1, c2, com, no, nc) => ({ w: 90, h: 60, pins: [{ id: c1, x: -45, y: -20, dir: 'l' }, { id: c2, x: -45, y: 20, dir: 'l' }, { id: com, x: 45, y: 20, dir: 'r' }, { id: no, x: 45, y: -20, dir: 'r' }, { id: nc, x: 45, y: 0, dir: 'r' }],
    draw: () => [line(-45, -20, -25, -20), line(-25, -20, -25, -12), rect(-33, -12, 16, 24, { fill: '#fff' }), line(-29, -12, -21, 12), line(-25, 12, -25, 20), line(-25, 20, -45, 20),
      line(-14, 0, 6, 0, { 'stroke-dasharray': '3 3' }), line(45, 20, 20, 20), circ(20, 20, 2), line(20, 20, 30, -16), circ(32, -20, 2), line(34, -20, 45, -20), circ(32, 0, 2), line(34, 0, 45, 0)] }),
  scr: (a, k, g) => ({ w: 60, h: 40, pins: [{ id: a, x: -30, y: 0, dir: 'l' }, { id: k, x: 30, y: 0, dir: 'r' }, { id: g, x: 8, y: 20, dir: 'd' }],
    draw: () => [line(-30, 0, -8, 0), path('M-8 -9 L8 0 L-8 9 Z', { fill: '#fff' }), line(8, -9, 8, 9), line(8, 0, 30, 0), line(8, 6, 8, 20)] }),
  triac: (t1, t2, g) => ({ w: 60, h: 44, pins: [{ id: t1, x: -30, y: 0, dir: 'l' }, { id: t2, x: 30, y: 0, dir: 'r' }, { id: g, x: 8, y: 22, dir: 'd' }],
    draw: () => [line(-30, 0, -8, 0), line(-8, -12, -8, 12), line(8, -12, 8, 12), path('M-8 -12 L8 -2 L-8 -2 Z', { fill: '#fff' }), path('M8 2 L-8 12 L8 12 Z', { fill: '#fff' }), line(8, 0, 30, 0), line(4, 12, 8, 22)] }),
  bridge: (ac1, ac2, p, m) => ({ w: 70, h: 70, pins: [{ id: ac1, x: 0, y: -35, dir: 'u' }, { id: ac2, x: 0, y: 35, dir: 'd' }, { id: p, x: 35, y: 0, dir: 'r' }, { id: m, x: -35, y: 0, dir: 'l' }],
    draw: () => [path('M0 -25 L25 0 L0 25 L-25 0 Z', { fill: '#fff' }), line(0, -35, 0, -25), line(0, 25, 0, 35), line(25, 0, 35, 0), line(-25, 0, -35, 0),
      ...[[-12.5, -12.5, 45], [12.5, -12.5, 135], [-12.5, 12.5, -45], [12.5, 12.5, -135]].map(([x, y, r]) => path('M-4 -4 L4 0 L-4 4 Z', { fill: '#222', transform: `translate(${x} ${y}) rotate(${r})` })),
      txt(30, -6, '+', { 'font-size': 11 }), txt(-33, -6, '−', { 'font-size': 11 })] }),
  transformer: (p1, p2, s1, ct, s2) => ({ w: 80, h: 70, pins: [{ id: p1, x: -40, y: -25, dir: 'l' }, { id: p2, x: -40, y: 25, dir: 'l' }, { id: s1, x: 40, y: -25, dir: 'r' }, { id: ct, x: 40, y: 0, dir: 'r' }, { id: s2, x: 40, y: 25, dir: 'r' }],
    draw: () => [line(-40, -25, -12, -25), line(-40, 25, -12, 25), path('M-12 -25 a5 5 0 0 0 0 10 a5 5 0 0 0 0 10 a5 5 0 0 0 0 10 a5 5 0 0 0 0 10 a5 5 0 0 0 0 10'), line(-3, -27, -3, 27), line(3, -27, 3, 27),
      path('M12 -25 a5 5 0 0 1 0 10 a5 5 0 0 1 0 10 a5 5 0 0 1 0 10 a5 5 0 0 1 0 10 a5 5 0 0 1 0 10'), line(12, -25, 40, -25), line(12, 25, 40, 25), line(12, 0, 40, 0)] }),
  stepper: (ap, am, bp, bm) => ({ w: 80, h: 80, pins: [{ id: ap, x: -40, y: -20, dir: 'l' }, { id: am, x: -40, y: 20, dir: 'l' }, { id: bp, x: 40, y: -20, dir: 'r' }, { id: bm, x: 40, y: 20, dir: 'r' }],
    draw: () => [circ(0, 0, 16, { fill: '#fff' }), txt(0, 4, 'M', { 'font-size': 12, 'font-weight': 700, 'text-anchor': 'middle' }), line(-40, -20, -26, -20), path('M-26 -20 a4 4 0 0 1 0 8 a4 4 0 0 1 0 8 a4 4 0 0 1 0 8 a4 4 0 0 1 0 8 a4 4 0 0 1 0 8'), line(-26, 20, -40, 20),
      line(40, -20, 26, -20), path('M26 -20 a4 4 0 0 0 0 8 a4 4 0 0 0 0 8 a4 4 0 0 0 0 8 a4 4 0 0 0 0 8 a4 4 0 0 0 0 8'), line(26, 20, 40, 20)] }),
  opto: (a, k, c, e) => ({ w: 90, h: 60, pins: [{ id: a, x: -45, y: -20, dir: 'l' }, { id: k, x: -45, y: 20, dir: 'l' }, { id: c, x: 45, y: -20, dir: 'r' }, { id: e, x: 45, y: 20, dir: 'r' }],
    draw: () => [rect(-32, -28, 64, 56, { fill: '#fff' }), line(-45, -20, -20, -20), line(-20, -20, -20, -8), path('M-28 -8 L-12 -8 L-20 6 Z', { fill: '#fff' }), line(-28, 6, -12, 6), line(-20, 6, -20, 20), line(-20, 20, -45, 20),
      ...arrows(-8, 0, true, '#222'), line(14, -12, 14, 12, { 'stroke-width': 3 }), line(14, -5, 26, -16), line(26, -16, 26, -20), line(26, -20, 45, -20), line(14, 5, 26, 16), line(26, 16, 26, 20), line(26, 20, 45, 20), path('M26 16 l-7 -1 l3 -5 z', { fill: '#222' })] }),
  rgb: (r, g, b, com, ca) => ({ w: 80, h: 70, pins: [{ id: r, x: -40, y: -20, dir: 'l' }, { id: g, x: -40, y: 0, dir: 'l' }, { id: b, x: -40, y: 20, dir: 'l' }, { id: com, x: 40, y: 0, dir: 'r' }],
    draw: () => [...[[-20, '#d62f2f'], [0, '#1f9a3c'], [20, '#2a5bd7']].flatMap(([y, c]) => [line(-40, y, -10, y), path(ca ? `M8 ${y - 6} L-8 ${y} L8 ${y + 6} Z` : `M-8 ${y - 6} L8 ${y} L-8 ${y + 6} Z`, { fill: c, 'fill-opacity': 0.3 }), line(ca ? -8 : 8, y - 6, ca ? -8 : 8, y + 6), line(8, y, 20, y)]), line(20, -20, 20, 20), line(20, 0, 40, 0)] }),
  photoQ: (c, e) => ({ w: 50, h: 60, pins: [{ id: c, x: 10, y: -30, dir: 'u' }, { id: e, x: 10, y: 30, dir: 'd' }],
    draw: () => [circ(0, 0, 18, { fill: '#fff' }), line(-6, -11, -6, 11, { 'stroke-width': 3 }), line(-6, -5, 10, -16), line(10, -16, 10, -30), line(-6, 5, 10, 16), line(10, 16, 10, 30), path('M10 16 l-8 -1 l3 -5 z', { fill: '#222' }), ...arrows(-30, -14, false, '#222')] }),
  fet: (g, d, s, pch) => ({ w: 50, h: 60, pins: [{ id: g, x: -30, y: 0, dir: 'l' }, { id: d, x: 10, y: -30, dir: 'u' }, { id: s, x: 10, y: 30, dir: 'd' }],
    draw: () => [circ(0, 0, 18, { fill: '#fff' }), line(-30, 0, -9, 0), line(-9, -10, -9, 10), line(-4, -12, -4, -6), line(-4, -3, -4, 3), line(-4, 6, -4, 12), line(-4, -9, 10, -9), line(10, -9, 10, -30), line(-4, 9, 10, 9), line(10, 9, 10, 30), line(-4, 0, 10, 0), line(10, 0, 10, 9),
      pch ? path('M6 0 l-6 -3 v6 z', { fill: '#222' }) : path('M-3 0 l6 -3 v6 z', { fill: '#222' })] }),
};

/** Pick the schematic symbol for a part, or null for a pin box. */
function symbolFor(p, def, pins) {
  const t = p.type, ids = pins.map((q) => q.id), has = (...x) => x.every((i) => ids.includes(i));
  const two = ids.length === 2;
  if (/^resistor($|-power|-cement)/.test(t) && two) return SYM.resistor(ids[0], ids[1]);
  if (/ntc|thermistor/.test(t) && two) return SYM.thermistor(ids[0], ids[1]);
  if (t === 'ldr' && two) return SYM.ldr(ids[0], ids[1]);
  if (/varistor/.test(t)) return SYM.varistor(ids[0], ids[1]);
  if (/fuse/.test(t) && two) return SYM.fuse(ids[0], ids[1]);
  if (/electrolytic|tantalum|supercap/.test(t) && has('+', '-')) return SYM.polcap('+', '-');
  if (/^cap-/.test(t) && two) return SYM.cap(ids[0], ids[1]);
  if (/^inductor/.test(t) && two) return SYM.inductor(ids[0], ids[1]);
  if (/crystal|resonator/.test(t) && two) return SYM.crystal(ids[0], ids[1]);
  if (/^led($|-ir)/.test(t) && has('A', 'K')) return SYM.led('A', 'K', { red: '#d62f2f', green: '#1f9a3c', blue: '#2a5bd7', yellow: '#c79a00', white: '#888', orange: '#e0731b', ir: '#7a3cd1' }[p.props?.color] || '#d62f2f');
  if (t === 'photodiode') return SYM.photodiode('A', 'K');
  if (/zener|tvs/.test(t) && has('A', 'K')) return SYM.zener('A', 'K');
  if (/^diode|diac/.test(t) && has('A', 'K')) return SYM.diode('A', 'K');
  if (/battery|cell|adapter|bench-supply|solar|lipo/.test(t) && two) return SYM.battery(ids[0], ids[1]);
  if (/^pushbutton|tact|button-/.test(t)) { const a = ids.find((i) => /^1/.test(i)) || ids[0], b = ids.find((i) => /^2/.test(i)) || ids[1]; return SYM.switch(a, b); }
  if (/switch-(reed|tilt)|float-switch|toggle-spst|rocker-2/.test(t) && two) return SYM.toggle(ids[0], ids[1]);
  if (t === 'switch-slide' && has('A', 'C', 'B')) return SYM.spdt('C', 'A', 'B');
  if (/lamp/.test(t) && two) return SYM.lamp(ids[0], ids[1]);
  if (/dc-motor|vibration-motor|tt-motor|water-pump/.test(t) && two) return SYM.motor(ids[0], ids[1]);
  if (/speaker/.test(t) && two) return SYM.speaker(ids[0], ids[1]);
  if (/^buzzer|piezo/.test(t) && two) return SYM.buzzer(ids[0], ids[1]);
  if (/potentiometer|trimpot|^pot-(rv16|rv24|rv09)/.test(t) && has('1', 'W', '3')) return SYM.pot('1', 'W', '3');
  if (/^bjt|^npn|^pnp|darlington/.test(t) && has('B', 'C', 'E')) return SYM.bjt('B', 'C', 'E', p.props?.pol === 'PNP' || /^pnp/.test(t));
  if (/^mosfet|jfet|sot23-[np]?mosfet|sot23-pmosfet/.test(t) && has('G', 'D', 'S')) return SYM.fet('G', 'D', 'S', !!p.props?.pch || /pmosfet/.test(t));
  if (t === 'sot23-npn' && has('B', 'C', 'E')) return SYM.bjt('B', 'C', 'E', !!p.props?.pnp);
  if (/^relay-srd/.test(t)) return SYM.relay('C1', 'C2', 'COM', 'NO', 'NC');
  if (/^scr-/.test(t) && has('A', 'K', 'G')) return SYM.scr('A', 'K', 'G');
  if (/^triac-/.test(t) && has('MT1', 'MT2', 'G')) return SYM.triac('MT1', 'MT2', 'G');
  if (t === 'diac') return SYM.diode('A', 'K');
  if (/^bridge-/.test(t) && has('AC1', 'AC2', 'PL', 'M')) return SYM.bridge('AC1', 'AC2', 'PL', 'M');
  if (t === 'transformer-mains') return SYM.transformer('P1', 'P2', 'S1', 'CT', 'S2');
  if (/^stepper-nema/.test(t) && has('A+', 'A-', 'B+', 'B-')) return SYM.stepper('A+', 'A-', 'B+', 'B-');
  if (/pc817|4n35|optocoupler/.test(t) && has('A', 'K', 'C', 'E')) return SYM.opto('A', 'K', 'C', 'E');
  if (/^led-rgb/.test(t) && has('R', 'G', 'B')) return SYM.rgb('R', 'G', 'B', ids.includes('A') ? 'A' : 'K', ids.includes('A'));
  if (t === 'phototransistor' && has('C', 'E')) return SYM.photoQ('C', 'E');
  if (/^(toggle-spdt|rocker-3|slide-spdt)/.test(t) && has('A', 'C', 'B')) return SYM.spdt('C', 'A', 'B');
  if (/^(toggle-spst|rocker-2|key-switch)/.test(t) && two) return SYM.toggle(ids[0], ids[1]);
  if (/^(keyboard-switch|tact-switch-2pin)/.test(t) && two) return SYM.switch(ids[0], ids[1]);
  if (/^(dc-motor-can|gearmotor-n20|gearmotor-jga|gearmotor-jgy|vibration-coin|pump-|fan-)/.test(t) && two) return SYM.motor(ids[0], ids[1]);
  if (/^(piezo-disc|buzzer-passive)/.test(t) && two) return SYM.buzzer(ids[0], ids[1]);
  if (/^lamp-e10/.test(t) && two) return SYM.lamp(ids[0], ids[1]);
  if (/^ferrite-bead/.test(t) && two) return SYM.inductor(ids[0], ids[1]);
  if (/^igbt/.test(t) && has('G', 'C', 'E')) return SYM.fet('G', 'C', 'E', false);
  return null;
}

/**
 * Pin box for boards, ICs and modules, laid out like a KiCad symbol: every pin is shown with its number;
 * supply pins on top, ground pins at the bottom, inputs on the left, outputs and the rest on the right.
 * Boards keep their header order (power and analog on the left, digital on the right).
 */
const IN_RE = /^(IN\w*|[+-]?IN[+-]?\d*|AIP|AIM|LIN|RIN|VINP|DIN|DI|SDI|MOSI|SDA|SCL|SCK|SCLK|CLK\w*|CP|RX\w*|RXD|CS\w*|SS|CE|EN\w*|STB|TRIG\w*|THR\w*|CTRL\w*|RESET|RST\w*|MR|SET|S\d?|R\d?|J\d?|K\d?|D\d?|T|A\d?|B\d?|C\d?|DATA|SIG|ADJ|FB|IO\d|PWM\w*|DIR|STEP|MS\d|ECHO|TRIGGER|E|RS|RW|LE|OE|G\d?|INA|INB|IN\d|ENA|ENB|PSB)$/i;
function boxSymbol(p, def, pins) {
  const isBoard = !!def.mcu;
  const label = (q) => (q.label || q.id).replace(/^\d+:\s*/, '').split(' (')[0];
  const num = (q) => pinNumber(p.type, q.id);
  let left = [], right = [], top = [], bottom = [];
  if (isBoard) {
    const power = (q) => GND_RE.test(q.id) || SUP_RE.test(q.id) || /GND|VCC|VIN|5V|3V3|RESET|AREF|IOREF|^A\d+$/i.test(q.net || q.id);
    left = pins.filter(power);
    right = pins.filter((q) => !power(q));
  } else {
    for (const q of pins) {
      const id = q.id;
      if (GND_RE.test(id) && !/^(M|COM|−|-)$/i.test(id)) bottom.push(q);
      else if (SUP_RE.test(id) && !/^(\+|M|VM)$/.test(id)) top.push(q);
      else if (IN_RE.test(id)) left.push(q);
      else right.push(q);
    }
    // Lopsided boxes read badly: balance the sides.
    while (left.length > right.length + 3) right.unshift(left.pop());
    while (right.length > left.length + 3) left.push(right.shift());
    if (top.length > 4) { left.push(...top.slice(4)); top = top.slice(0, 4); }
    if (bottom.length > 4) { left.push(...bottom.slice(4)); bottom = bottom.slice(0, 4); }
  }
  const maxL = Math.max(0, ...left.map((q) => label(q).length)), maxR = Math.max(0, ...right.map((q) => label(q).length));
  const tb = Math.max(top.length, bottom.length);
  const w = Math.max(90, Math.ceil(((maxL + maxR) * 6.2 + 40) / G) * G, (tb + 1) * 40);
  const rows = Math.max(left.length, right.length, 2);
  const h = (rows + 1) * PITCH + (top.length ? 16 : 0) + (bottom.length ? 16 : 0);
  const y0 = -h / 2 + (top.length ? 16 : 0);
  const out = [];
  left.forEach((q, i) => out.push({ id: q.id, x: -w / 2 - STUB, y: y0 + (i + 1) * PITCH, dir: 'l', name: label(q), side: 'l', num: num(q) }));
  right.forEach((q, i) => out.push({ id: q.id, x: w / 2 + STUB, y: y0 + (i + 1) * PITCH, dir: 'r', name: label(q), side: 'r', num: num(q) }));
  const spread = (list, y, dir) => list.forEach((q, i) => out.push({ id: q.id, x: Math.round(((i + 1) * w / (list.length + 1) - w / 2) / G) * G, y, dir, name: label(q), side: dir === 'u' ? 't' : 'b', num: num(q) }));
  spread(top, -h / 2 - STUB, 'u');
  spread(bottom, h / 2 + STUB, 'd');
  return {
    w: w + 2 * STUB, h: h + (top.length || bottom.length ? 2 * STUB : 0), pins: out, box: true, boxW: w, boxH: h,
    draw: () => [
      rect(-w / 2, -h / 2, w, h, { fill: isBoard ? '#eef4fb' : '#fffdf4', rx: 2 }),
      ...out.flatMap((q) => {
        if (q.side === 'l' || q.side === 'r') {
          const edge = q.side === 'l' ? -w / 2 : w / 2;
          return [line(q.x, q.y, edge, q.y),
            txt(q.side === 'l' ? -w / 2 + 4 : w / 2 - 4, q.y + 3.5, q.name, { 'font-size': 9.5, 'text-anchor': q.side === 'l' ? 'start' : 'end', fill: '#1d3557' }),
            txt((q.x + edge) / 2, q.y - 3, q.num, { 'font-size': 7.5, 'text-anchor': 'middle', fill: '#8a8f96' })];
        }
        const edge = q.side === 't' ? -h / 2 : h / 2;
        return [line(q.x, q.y, q.x, edge),
          txt(q.x, edge + (q.side === 't' ? 11 : -4), q.name, { 'font-size': 9, 'text-anchor': 'middle', fill: '#1d3557' }),
          txt(q.x + 3, (q.y + edge) / 2 + 3, q.num, { 'font-size': 7.5, 'text-anchor': 'start', fill: '#8a8f96' })];
      }),
    ],
  };
}

// ------------------------------------------------------------------ model: visible parts, pins, nets
function buildModel(store, world) {
  const parts = store.state.parts;
  const des = designators(parts);
  const vis = Object.values(parts).filter((p) => { const d = partDef(p.type); return d && !PASS.test(p.type) && d.category !== 'Hardware'; });
  const netOf = (pid, pin) => world.netlist?.netOf.get(nodeKey(pid, pin));
  // Nodes per net, only on visible parts; a part's internally tied pins (button legs) count once.
  const nets = new Map();
  const items = [];
  const counters = {};
  const usedRefs = new Set([...des.values()]);
  for (const p of vis) {
    const def = partDef(p.type);
    const all = partPins(p.type).list.filter((q) => q.kind !== 'lead' || true);
    const tied = new Map();
    for (const g of def.groups?.() || []) g.forEach((id) => tied.set(id, g[0]));
    const seenGroup = new Set();
    const merged = all.filter((q) => {
      const g = tied.get(q.id);
      if (!g) return true;
      if (seenGroup.has(g)) return false;
      seenGroup.add(g);
      return true;
    });
    // Internally tied pins merge only into a standard symbol (a 4-leg button is one switch); boards, ICs and
    // modules show every physical pin, so each wire lands on the exact pin it is connected to.
    const pins = symbolFor(p, def, merged) ? merged : all;
    const fallback = def.mcu ? 'U' : def.category === 'Motors' ? 'M' : def.category === 'ICs' ? 'U' : def.category === 'Displays' ? 'DS' : def.category === 'Power' ? 'PS' : 'X';
    // Reference designators must be unique (PCB netlists match parts by them): boards and modules take the
    // next free number after the ones the bench labels already use.
    let ref = des.get(p.id);
    if (!ref) { do { counters[fallback] = (counters[fallback] || 0) + 1; ref = `${fallback}${counters[fallback]}`; } while (usedRefs.has(ref)); }
    usedRefs.add(ref);
    items.push({ p, def, pins, des: ref, value: def.value?.(p.props) ?? (def.summary?.(p.props) || '') });
    for (const q of pins) {
      const n = netOf(p.id, q.id);
      if (n === undefined) continue;
      if (!nets.has(n)) nets.set(n, []);
      nets.get(n).push({ part: p.id, pin: q.id, label: q.label || q.id });
    }
  }
  const netInfo = new Map();
  for (const [id, nodes] of nets) {
    const net = world.netlist.nets[id];
    const named = net?.named || [];
    // Ground: a board GND net, or any net that only gathers ground pins (GND / VSS) and a supply's negative.
    // Power symbols only for real supply / ground nets: a net that reaches a board signal pin (D7, GP15 …)
    // is a signal, whatever the module pins on it are called.
    const ioPin = named.some((n) => !/^(GND\w*|5V|3V3|3\.3V|VIN|VCC|VBUS|IOREF|VSYS|V\+|AREF|RESET|RUN|3V3_EN|ADC_VREF)$/i.test(n));
    const ground = named.some((n) => /^GND/i.test(n)) || (!ioPin && nodes.some((n) => /^(GND|VSS|AGND|DGND|GND_\d+)$/i.test(n.pin)));
    const supplyName = named.find((n) => /^(5V|3V3|3\.3V|VIN|VCC|VBUS|IOREF|VSYS|V\+)$/i.test(n))
      || (!ioPin ? nodes.find((n) => /^(VCC|VDD|5V|3V3|VIN)$/i.test(n.pin))?.pin.toUpperCase() : undefined);
    const boardPin = nodes.find((n) => partDef(parts[n.part].type).mcu);
    const name = ground ? 'GND' : supplyName || (named[0]) || (boardPin ? boardPin.label.split(' (')[0].replace(/^\d+:\s*/, '') : `N${id}`);
    netInfo.set(id, { id, nodes, name, ground, supply: !ground && !!supplyName });
  }
  return { items, nets: netInfo, netOf };
}

// ------------------------------------------------------------------ layout
function layout(model) {
  const { items, nets, netOf } = model;
  const byId = new Map(items.map((it) => [it.p.id, it]));
  // Connected pin sets (to another visible part through a signal or power net).
  for (const it of items) {
    it.connected = new Set(it.pins.filter((q) => { const n = nets.get(netOf(it.p.id, q.id)); return n && n.nodes.some((x) => x.part !== it.p.id); }).map((q) => q.id));
    it.sym = symbolFor(it.p, it.def, it.pins) || boxSymbol(it.p, it.def, it.pins, it.connected);
  }
  // Graph over signal nets (power nets are drawn as symbols and do not pull parts together).
  const adj = new Map(items.map((it) => [it.p.id, new Map()]));
  for (const n of nets.values()) {
    if (n.ground || n.supply) continue;
    for (const a of n.nodes) for (const b of n.nodes) if (a.part !== b.part) adj.get(a.part).set(b.part, n.id);
  }
  const hubs = items.filter((it) => it.def.mcu);
  if (!hubs.length && items.length) hubs.push([...items].sort((a, b) => adj.get(b.p.id).size - adj.get(a.p.id).size || b.pins.length - a.pins.length)[0]);
  const pos = new Map();
  let hy = 0;
  for (const h of hubs) { pos.set(h.p.id, { x: 0, y: hy + h.sym.h / 2, flip: false }); hy += h.sym.h + 80; }
  // Breadth-first from the hubs; side = which side of the hub the first connection leaves from.
  const layer = new Map(hubs.map((h) => [h.p.id, { n: 0, side: 1 }]));
  const queue = hubs.map((h) => h.p.id);
  while (queue.length) {
    const id = queue.shift();
    const L = layer.get(id);
    for (const [nb, netId] of adj.get(id)) {
      if (layer.has(nb)) continue;
      let side = L.side;
      if (L.n === 0) {
        const it = byId.get(id);
        const pin = it.sym.pins.find((q) => netOf(id, q.id) === netId);
        side = pin && pin.dir === 'l' ? -1 : 1;
      }
      layer.set(nb, { n: L.n + 1, side, from: id, net: netId });
      queue.push(nb);
    }
  }
  // Parts reached only through power nets (or nothing): next to the hub on the right.
  for (const it of items) if (!layer.has(it.p.id)) layer.set(it.p.id, { n: 1, side: 1, loose: true });
  const hubW = Math.max(...hubs.map((h) => h.sym.w), 120);
  const pinWorld = (id, pinId) => { const it = byId.get(id), ps = pos.get(id), q = it.sym.pins.find((x) => x.id === pinId); return q && ps ? { x: ps.x + (ps.flip ? -q.x : q.x), y: ps.y + q.y } : null; };
  const maxN = Math.max(0, ...[...layer.values()].map((l) => l.n));
  for (let n = 1; n <= maxN; n++) for (const side of [1, -1]) {
    const col = items.filter((it) => { const l = layer.get(it.p.id); return l.n === n && l.side === side; });
    if (!col.length) continue;
    const x = side * (hubW / 2 + COL_GAP * n);
    for (const it of col) {
      const l = layer.get(it.p.id);
      // Desired height: the pins of already placed parts this one connects to.
      const ys = [];
      for (const q of it.sym.pins) {
        const net = nets.get(netOf(it.p.id, q.id));
        if (!net || net.ground || net.supply) continue;
        for (const o of net.nodes) if (o.part !== it.p.id && pos.has(o.part)) { const w = pinWorld(o.part, o.pin); if (w) ys.push(w.y); }
      }
      it.want = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : (l.loose ? 1e6 : 0);
      // Two-pin parts face the part they hang from: the connecting pin points back toward the hub.
      let flip = false;
      if (it.sym.pins.length === 2 && l.net !== undefined) {
        const toward = it.sym.pins.find((q) => netOf(it.p.id, q.id) === l.net);
        if (toward) flip = side === 1 ? toward.dir === 'r' : toward.dir === 'l';
      } else if (it.sym.box && side === -1) flip = false;
      it.flip = flip;
      it.x = x;
    }
    col.sort((a, b) => a.want - b.want);
    let bottom = -Infinity;
    const looseStart = Math.max(...[...pos.values()].map((p2) => p2.y), 0) + 120;
    for (const it of col) {
      const want = it.want >= 1e6 ? looseStart : it.want;
      // Keep the connecting pin level with its partner: offset by that pin's local y.
      const l = layer.get(it.p.id);
      const tp = l.net !== undefined ? it.sym.pins.find((q) => netOf(it.p.id, q.id) === l.net) : null;
      let y = Math.round((want - (tp ? tp.y : 0)) / G) * G;
      // Room for the reference and power symbols above, the value / footprint and ground symbols below.
      const padTop = it.sym.pins.some((q2) => q2.dir === 'u') ? 30 : 0, padBottom = (it.sym.pins.some((q2) => q2.dir === 'd') ? 34 : 0) + 22;
      y = Math.max(y, bottom + it.sym.h / 2 + padTop + 50);
      pos.set(it.p.id, { x: it.x, y, flip: it.flip });
      bottom = y + it.sym.h / 2 + padBottom;
    }
  }
  return { pos, pinWorld, byId };
}

// ------------------------------------------------------------------ routing
function route(model, lay, mode) {
  const out = [];   // { net, kind: 'wire'|'dot'|'gnd'|'sup'|'label', ... }
  const { nets } = model;
  let k = 0;
  for (const n of nets.values()) {
    const ends = [];
    for (const node of n.nodes) {
      const it = lay.byId.get(node.part);
      const ps = lay.pos.get(node.part);
      if (!it || !ps) continue;
      const q = it.sym.pins.find((x) => x.id === node.pin);
      if (!q) continue;
      const sx = ps.flip ? -1 : 1;
      const x = ps.x + q.x * sx, y = ps.y + q.y;
      const dir = { l: [-1, 0], r: [1, 0], u: [0, -1], d: [0, 1] }[q.dir];
      const dx = dir[0] * sx, dy = dir[1];
      ends.push({ x, y, sx: x + dx * (it.sym.box ? 0 : STUB / 2), sy: y + dy * (it.sym.box ? 0 : STUB / 2), dx, dy, part: node.part, pin: node.pin, box: !!it.sym.box });
    }
    if (!ends.length) continue;
    if (n.ground || n.supply) {
      for (const e of ends) {
        out.push({ net: n.id, kind: 'wire', pts: [[e.x, e.y], [e.sx, e.sy]] });
        // Components keep the classic look (ground down, supply up); stacked box pins point along the pin.
        const dy = e.dy !== 0 || e.box ? e.dy : (n.ground ? 1 : -1);
        out.push({ net: n.id, kind: n.ground ? 'gnd' : 'sup', x: e.sx, y: e.sy, dx: e.dx, dy, name: n.name });
      }
      continue;
    }
    if (ends.length < 2) { for (const e of ends) out.push({ net: n.id, kind: 'nc', x: e.sx, y: e.sy }); continue; }
    if (mode === 'labels' || ends.length > 6) {
      for (const e of ends) { out.push({ net: n.id, kind: 'wire', pts: [[e.x, e.y], [e.sx + e.dx * 10, e.sy + e.dy * 10]] }); out.push({ net: n.id, kind: 'label', x: e.sx + e.dx * 10, y: e.sy + e.dy * 10, dx: e.dx, dy: e.dy, name: n.name }); }
      continue;
    }
    const lane = ((k++ % 7) - 3) * 6;
    for (const e of ends) out.push({ net: n.id, kind: 'wire', pts: [[e.x, e.y], [e.sx, e.sy]] });
    if (ends.length === 2) {
      const [a, b] = ends;
      if (a.dy === 0 && b.dy === 0) {
        const mx = Math.round(((a.sx + b.sx) / 2 + lane) / 2) * 2;
        out.push({ net: n.id, kind: 'wire', pts: [[a.sx, a.sy], [mx, a.sy], [mx, b.sy], [b.sx, b.sy]] });
      } else if (a.dy !== 0 && b.dy !== 0) {
        const my = Math.round(((a.sy + b.sy) / 2 + lane) / 2) * 2;
        out.push({ net: n.id, kind: 'wire', pts: [[a.sx, a.sy], [a.sx, my], [b.sx, my], [b.sx, b.sy]] });
      } else {
        const [h, v] = a.dy === 0 ? [a, b] : [b, a];
        out.push({ net: n.id, kind: 'wire', pts: [[h.sx, h.sy], [v.sx, h.sy], [v.sx, v.sy]] });
      }
    } else {
      // Trunk: a vertical bus between the pins, each pin joins it with a tee (junction dot).
      const bx = Math.round((ends.reduce((s, e) => s + e.sx, 0) / ends.length + lane) / 2) * 2;
      const ys = [];
      for (const e of ends) {
        if (e.dy !== 0) { const ty = e.sy; out.push({ net: n.id, kind: 'wire', pts: [[e.sx, e.sy], [e.sx, ty], [bx, ty]] }); ys.push(ty); } else { out.push({ net: n.id, kind: 'wire', pts: [[e.sx, e.sy], [bx, e.sy]] }); ys.push(e.sy); }
      }
      out.push({ net: n.id, kind: 'wire', pts: [[bx, Math.min(...ys)], [bx, Math.max(...ys)]] });
      const sorted = [...ys].sort((a, b) => a - b);
      sorted.slice(1, -1).forEach((y) => out.push({ net: n.id, kind: 'dot', x: bx, y }));
      if (ends.length >= 3) out.push({ net: n.id, kind: 'dot', x: bx, y: sorted[0] === sorted[sorted.length - 1] ? sorted[0] : sorted[Math.floor(sorted.length / 2)] });
    }
  }
  return out;
}

// ------------------------------------------------------------------ exports for PCB design
const q = (x) => `"${String(x).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
/** KiCad netlist (S-expression, version E): components with footprints and every net with its pins. */
export function kicadNetlist(model, store) {
  const lines = ['(export (version "E")', `  (design (source ${q(store.state.name || 'OpenBench circuit')}) (date ${q(new Date().toISOString())}) (tool "OpenBench"))`, '  (components'];
  for (const it of model.items) {
    const [lib, part] = symbolOf(it.p.type);
    lines.push(`    (comp (ref ${q(it.des)}) (value ${q(it.value || it.def.name)}) (footprint ${q(footprintOf(it.p.type, it.p.props))}) (description ${q(it.def.name)}) (libsource (lib ${q(lib)}) (part ${q(part)})))`);
  }
  lines.push('  )', '  (nets');
  let code = 1;
  const byPart = new Map(model.items.map((it) => [it.p.id, it]));
  for (const n of model.nets.values()) {
    const nodes = n.nodes.filter((x) => byPart.has(x.part));
    if (!nodes.length) continue;
    lines.push(`    (net (code ${q(code++)}) (name ${q(n.name)})`);
    for (const x of nodes) { const it = byPart.get(x.part); lines.push(`      (node (ref ${q(it.des)}) (pin ${q(pinNumber(it.p.type, x.pin))}) (pinfunction ${q(x.pin)}))`); }
    lines.push('    )');
  }
  lines.push('  )', ')');
  return lines.join('\n');
}
/** Bill of materials: identical parts grouped, with references, value, footprint and quantity. */
export function bomCsv(model) {
  const groups = new Map();
  for (const it of model.items) {
    const fp = footprintOf(it.p.type, it.p.props);
    const key = `${it.def.name}|${it.value}|${fp}`;
    if (!groups.has(key)) groups.set(key, { name: it.def.name, value: it.value, fp, refs: [] });
    groups.get(key).refs.push(it.des);
  }
  const cell = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
  const rows = [['Item', 'Qty', 'References', 'Part', 'Value', 'Footprint'].map(cell).join(',')];
  [...groups.values()].sort((a, b) => a.refs[0].localeCompare(b.refs[0], undefined, { numeric: true }))
    .forEach((g, i) => rows.push([i + 1, g.refs.length, g.refs.join(' '), g.name, g.value, g.fp].map(cell).join(',')));
  return rows.join('\r\n');
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ------------------------------------------------------------------ view
const CSS = `
#schematic { position: absolute; inset: 0; z-index: 6; display: flex; flex-direction: column; background: #f7f6f2; }
#schematic[hidden] { display: none; }
#schematic .sch-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: #23262b; color: #e6e8eb; font: 600 12px var(--ui-font, system-ui); border-bottom: 1px solid #111; }
#schematic .sch-bar .sp { flex: 1; }
#schematic .sch-bar button { background: #31353b; color: #e6e8eb; border: 1px solid #454a52; border-radius: 6px; padding: 4px 10px; font: 600 12px var(--ui-font, system-ui); cursor: pointer; }
#schematic .sch-bar button:hover { background: #3c4148; }
#schematic .sch-bar button.on { background: #2b6fd6; border-color: #3d82ea; }
#schematic svg { flex: 1; width: 100%; height: 100%; cursor: grab; user-select: none; }
#schematic svg.drag { cursor: grabbing; }
#schematic .net { stroke: #1d6b2a; stroke-width: 1.6; fill: none; }
#schematic .net.hot { stroke: #e0731b; stroke-width: 2.6; }
#schematic .part { cursor: pointer; }
#schematic .part:hover .body { stroke: #2b6fd6; }
#schematic .part.sel .body { stroke: #2b6fd6; stroke-width: 2.2; }
#schematic .body { stroke: #222; stroke-width: 1.5; fill: none; }
#schematic text { font-family: "Segoe UI", system-ui, sans-serif; fill: #222; stroke: none; }
#schematic .ref { font-size: 11px; font-weight: 700; fill: #8a1c1c; }
#schematic .val { font-size: 10px; fill: #444; }
#schematic .pwr { stroke: #b3261e; stroke-width: 1.6; fill: none; }
#schematic .pwrtext { font-size: 10px; font-weight: 700; fill: #b3261e; }
#schematic .lbl { font-size: 10px; font-weight: 700; fill: #1d6b2a; }
#schematic .empty { font-size: 16px; fill: #777; }
#schematic .fp { font-size: 8.5px; fill: #7d8590; font-family: "JetBrains Mono", Consolas, monospace; }
`;

export function createSchematic({ host, store, world, onSelect, getSelection, toast }) {
  if (!document.getElementById('schematic-css')) { const st = document.createElement('style'); st.id = 'schematic-css'; st.textContent = CSS; document.head.append(st); }
  const el = document.createElement('div');
  el.id = 'schematic';
  el.hidden = true;
  el.innerHTML = `<div class="sch-bar"><span>Schematic</span><span class="sch-info" style="font-weight:400;color:#aab0b8"></span><span class="sp"></span>
    <button data-a="wires" class="on" title="Draw nets as wires">Wires</button><button data-a="labels" title="Draw nets as net labels">Net labels</button>
    <button data-a="fp" class="on" title="Show the PCB footprint of each part">Footprints</button>
    <button data-a="fit" title="Fit the whole schematic">Fit</button><button data-a="svg" title="Download the schematic as SVG">Export SVG</button>
    <button data-a="net" title="KiCad netlist (.net): import it into the KiCad PCB editor">KiCad netlist</button><button data-a="bom" title="Bill of materials (CSV)">BOM</button><button data-a="close" title="Back to the 3D bench">Close</button></div>
    <svg xmlns="${NS}"><g class="cam"></g></svg>`;
  host.append(el);
  const svg = el.querySelector('svg'), cam = el.querySelector('.cam'), info = el.querySelector('.sch-info');
  let showFp = true;
  let mode = 'wires', view = { x: 0, y: 0, k: 1 }, fitted = false, hotNet = null, last = null;

  const mk = (tag, attrs = {}, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k2, v] of Object.entries(attrs)) n.setAttribute(k2, v);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const apply = () => cam.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);

  function render() {
    if (el.hidden) return;
    const model = buildModel(store, world);
    cam.replaceChildren();
    if (!model.items.length) {
      cam.append(mk('text', { x: 0, y: 0, class: 'empty', 'text-anchor': 'middle' }, 'Place parts and wire them on the bench: the schematic draws itself here.'));
      info.textContent = '';
      if (!fitted) fit();
      return;
    }
    const lay = layout(model);
    const segs = route(model, lay, mode);
    const sel = getSelection?.();
    const selIds = new Set(sel?.kind === 'part' ? [sel.id] : sel?.parts || []);
    // Nets first (under the symbols).
    const netG = mk('g');
    for (const s of segs) {
      const cls = `net${s.net === hotNet ? ' hot' : ''}`;
      if (s.kind === 'wire') netG.append(mk('polyline', { points: s.pts.map((p) => p.join(',')).join(' '), class: cls, 'data-net': s.net }));
      else if (s.kind === 'dot') netG.append(mk('circle', { cx: s.x, cy: s.y, r: 3, fill: s.net === hotNet ? '#e0731b' : '#1d6b2a' }));
      else if (s.kind === 'nc') netG.append(mk('path', { d: `M${s.x - 4} ${s.y - 4} l8 8 m0 -8 l-8 8`, class: 'net', 'data-net': s.net }));
      else if (s.kind === 'gnd') {
        const x = s.x, y = s.y;
        let d;
        if (s.dy < 0) d = `M${x} ${y} v-6 M${x - 9} ${y - 6} h18 M${x - 6} ${y - 10} h12 M${x - 3} ${y - 14} h6`;
        else if (s.dy > 0) d = `M${x} ${y} v6 M${x - 9} ${y + 6} h18 M${x - 6} ${y + 10} h12 M${x - 3} ${y + 14} h6`;
        else {
          // Horizontal pin: the ground symbol points along the pin, so stacked pins (boards) do not collide.
          const sx = s.dx < 0 ? -1 : 1;
          d = `M${x} ${y} h${6 * sx} M${x + 6 * sx} ${y - 8} v16 M${x + 10 * sx} ${y - 5} v10 M${x + 14 * sx} ${y - 2} v4`;
        }
        netG.append(mk('path', { d, class: 'pwr' }));
      } else if (s.kind === 'sup') {
        if (s.dy !== 0) {
          const up = s.dy < 0;
          const y2 = up ? s.y - 10 : s.y + 10;
          netG.append(mk('path', { d: `M${s.x} ${s.y} V${y2} M${s.x - 8} ${y2} h16`, class: 'pwr' }));
          netG.append(mk('text', { x: s.x, y: up ? y2 - 4 : y2 + 12, class: 'pwrtext', 'text-anchor': 'middle' }, s.name));
        } else {
          const sx = s.dx < 0 ? -1 : 1, x2 = s.x + 8 * sx;
          netG.append(mk('path', { d: `M${s.x} ${s.y} H${x2} M${x2} ${s.y - 7} v14`, class: 'pwr' }));
          netG.append(mk('text', { x: x2 + 3 * sx, y: s.y + 3.5, class: 'pwrtext', 'text-anchor': sx < 0 ? 'end' : 'start' }, s.name));
        }
      } else if (s.kind === 'label') {
        const right = s.dx >= 0;
        netG.append(mk('text', { x: s.x + (right ? 3 : -3), y: s.y + 3.5, class: 'lbl', 'text-anchor': right ? 'start' : 'end', 'data-net': s.net }, s.name));
      }
    }
    cam.append(netG);
    // Parts.
    for (const it of model.items) {
      const ps = lay.pos.get(it.p.id);
      if (!ps) continue;
      const g = mk('g', { class: `part${selIds.has(it.p.id) ? ' sel' : ''}`, transform: `translate(${ps.x} ${ps.y})`, 'data-part': it.p.id });
      // Invisible hit area so the whole symbol is clickable, not only its strokes.
      g.append(mk('rect', { x: -it.sym.w / 2, y: -it.sym.h / 2, width: it.sym.w, height: it.sym.h, fill: 'transparent', 'pointer-events': 'all' }));
      const body = mk('g', { class: 'body', transform: ps.flip ? 'scale(-1 1)' : '' });
      for (const [tag, attrs, text] of it.sym.draw()) {
        const n = mk(tag, attrs, text);
        if (tag === 'text') { n.setAttribute('class', 'pin-txt'); if (ps.flip) n.setAttribute('transform', `scale(-1 1)`), n.setAttribute('x', -attrs.x); }
        body.append(n);
      }
      g.append(body);
      // Keep the reference and texts clear of power symbols on top / bottom pins.
      const upPins = it.sym.box && it.sym.pins.some((q2) => q2.dir === 'u'), downPins = it.sym.box && it.sym.pins.some((q2) => q2.dir === 'd');
      const top = -it.sym.h / 2 - 6 - (upPins ? 22 : 0);
      g.append(mk('text', { x: 0, y: top - (it.sym.box ? 0 : 6), class: 'ref', 'text-anchor': 'middle' }, it.des));
      const v = String(it.value || '').slice(0, 34);
      let below = it.sym.h / 2 + (it.sym.box ? 14 : 10) + (downPins ? 20 : 0);
      if (it.sym.box) g.append(mk('text', { x: 0, y: below, class: 'val', 'text-anchor': 'middle' }, displayName(it.p)));
      else if (v) g.append(mk('text', { x: 0, y: below, class: 'val', 'text-anchor': 'middle' }, v));
      else below -= 11;
      // PCB footprint of the part (KiCad library name), the link to a future board layout.
      const fp = footprintOf(it.p.type, it.p.props);
      if (fp && showFp) g.append(mk('text', { x: 0, y: below + 11, class: 'fp', 'text-anchor': 'middle' }, fp.split(':').pop().slice(0, 44)));
      cam.append(g);
    }
    const signal = [...model.nets.values()].filter((n) => !n.ground && !n.supply && n.nodes.length > 1).length;
    info.textContent = `${model.items.length} parts · ${signal} signal nets`;
    last = { model, lay, segs };
    if (!fitted) fit();
    apply();
  }

  function fit() {
    const b = cam.getBBox?.();
    const r = svg.getBoundingClientRect();
    if (!b || !r.width || !b.width) { view = { x: r.width / 2 || 400, y: r.height / 2 || 300, k: 1 }; apply(); return; }
    const k = Math.min(2.2, 0.9 * Math.min(r.width / b.width, r.height / b.height));
    view = { k, x: r.width / 2 - (b.x + b.width / 2) * k, y: r.height / 2 - (b.y + b.height / 2) * k };
    fitted = true;
    apply();
  }

  // Pan / zoom / hover / select
  let drag = null;
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const k = Math.min(8, Math.max(0.15, view.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    view = { k, x: mx - ((mx - view.x) / view.k) * k, y: my - ((my - view.y) / view.k) * k };
    apply();
  }, { passive: false });
  svg.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; svg.classList.add('drag'); try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } });
  svg.addEventListener('pointermove', (e) => {
    if (drag) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 3) drag.moved = true;
      view.x = drag.vx + e.clientX - drag.x; view.y = drag.vy + e.clientY - drag.y; apply();
      return;
    }
    const n = e.target.closest?.('[data-net]');
    const net = n ? Number(n.getAttribute('data-net')) : null;
    if (net !== hotNet) { hotNet = net; render(); }
  });
  svg.addEventListener('pointerup', (e) => {
    svg.classList.remove('drag');
    const moved = drag?.moved;
    drag = null;
    if (moved) return;
    const pg = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-part]');
    onSelect?.(pg ? { kind: 'part', id: pg.getAttribute('data-part') } : null);
  });
  el.querySelector('.sch-bar').addEventListener('click', (e) => {
    const a = e.target.closest('button')?.dataset.a;
    if (!a) return;
    if (a === 'close') api.close();
    else if (a === 'fit') { fitted = false; render(); }
    else if (a === 'fp') { showFp = !showFp; e.target.classList.toggle('on', showFp); render(); }
    else if (a === 'net') { download((store.state.name || 'circuit') + '.net', kicadNetlist(buildModel(store, world), store), 'text/plain'); toast?.('KiCad netlist saved: in KiCad open the PCB editor, File > Import > Netlist.'); }
    else if (a === 'bom') { download((store.state.name || 'circuit') + '-bom.csv', bomCsv(buildModel(store, world)), 'text/csv'); toast?.('Bill of materials saved (CSV).'); }
    else if (a === 'wires' || a === 'labels') {
      mode = a;
      el.querySelectorAll('[data-a="wires"],[data-a="labels"]').forEach((b) => b.classList.toggle('on', b.dataset.a === a));
      render();
    } else if (a === 'svg') {
      const blob = new Blob([svgText()], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = `${store.state.name || 'schematic'}.svg`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast?.('Schematic saved as SVG.');
    }
  });

  /** The whole schematic as a standalone SVG file (rendered on demand, also while the view is closed). */
  function svgText() {
    const wasHidden = el.hidden;
    if (wasHidden) { el.hidden = false; render(); }
    const clone = svg.cloneNode(true);
    clone.setAttribute('xmlns', NS);
    const b = cam.getBBox();
    clone.setAttribute('viewBox', `${b.x - 20} ${b.y - 20} ${b.width + 40} ${b.height + 40}`);
    clone.setAttribute('width', Math.round(b.width + 40));
    clone.setAttribute('height', Math.round(b.height + 40));
    clone.querySelector('.cam').removeAttribute('transform');
    clone.querySelectorAll('.sel').forEach((n) => n.classList.remove('sel'));
    clone.prepend(mk('rect', { x: b.x - 20, y: b.y - 20, width: b.width + 40, height: b.height + 40, fill: '#ffffff' }));
    clone.prepend(mk('style', {}, CSS.replace(/#schematic /g, '')));
    if (wasHidden) el.hidden = true;
    return `<?xml version="1.0" encoding="UTF-8"?>\n${clone.outerHTML}`;
  }

  let raf = 0;
  const api = {
    svgText,
    model: () => buildModel(store, world),
    get open() { return !el.hidden; },
    show() { el.hidden = false; fitted = false; render(); },
    close() { el.hidden = true; api.onToggle?.(false); },
    toggle() { if (el.hidden) api.show(); else api.close(); api.onToggle?.(!el.hidden); },
    refresh() { if (el.hidden || raf) return; raf = requestAnimationFrame(() => { raf = 0; render(); }); },
    get last() { return last; },
    netlist: () => kicadNetlist(buildModel(store, world), store),
    bom: () => bomCsv(buildModel(store, world)),
  };
  return api;
}
