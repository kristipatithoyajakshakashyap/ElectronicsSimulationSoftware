import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../render/builder.js';
import { canvasTexture, text } from '../render/textures.ts';
import { UNO, toLocal, MOUNT_HOLES, HEADERS, ICSP, unoPins, unoInternalNets } from './uno-layout.js';
import { MCU } from './boards/mcu.js';

const IN = 25.4;
const PX = 28;                 // silkscreen pixels per mm
const T = UNO.pcb;
const C = {
  pcb: '#00828a', pcbEdge: 0xd9cba4, silk: '#ffffff', trace: 'rgba(150,240,240,0.16)',
  gold: '#d6b35c', header: 0x2c2f33, chip: 0x34373b, chipText: '#c9ccd0',
};

// Board outline in board coordinates (mm), including the stepped right edge.
const OUTLINE = [[0, 0], [66.04, 0], [68.58, 2.54], [68.58, 38.1], [66.04, 40.64], [66.04, 51.82], [64.52, 53.34], [0, 53.34]];

// Component placement (board mm), following the real R3 layout.
const POS = {
  reset: [6.6, 49.2], usb: [9.3, 38.1], jack: [6.6, 8.9],
  icsp2: [22.6, 44.2], u16u2: [20.5, 34.6], reg: [17.2, 26.6], diode: [10.6, 22.0],
  caps: [[18.4, 19.4], [26.2, 19.4]], crystal: [33.4, 29.6], chip: [1.95 * IN, 15.2],
  leds: { L: [31.6, 43.6], TX: [31.6, 41.0], RX: [31.6, 38.4], ON: [60.0, 37.0] },
};

const px = (bx, by) => [bx * PX, (UNO.depth - by) * PX];

function drawSilkscreen(ctx, w, h) {
  ctx.fillStyle = C.pcb;
  ctx.fillRect(0, 0, w, h);

  // Faint traces under the solder mask.
  ctx.strokeStyle = C.trace;
  ctx.lineWidth = 0.28 * PX;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const trace = (pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(...px(x, y)) : ctx.moveTo(...px(x, y)))); ctx.stroke(); };
  for (let i = 0; i < 10; i++) {
    const x = 1.74 * IN - i * 2.54;
    trace([[x, 49], [x, 45 - i * 0.3], [36 + i * 1.2, 38 - i * 0.6], [36 + i * 1.2, 22]]);
  }
  for (let i = 0; i < 8; i++) {
    const x = (2.6 - i * 0.1) * IN;
    trace([[x, 49], [x, 44], [56 - i * 0.5, 36 - i * 0.5], [56 - i * 0.5, 22]]);
  }
  for (let i = 0; i < 6; i++) trace([[(2.0 + i * 0.1) * IN, 4], [(2.0 + i * 0.1) * IN, 8.5]]);
  trace([[12, 30], [14, 32], [17, 32]]);
  trace([[24, 37], [28, 37], [30, 35], [30, 31]]);
  trace([[8, 26], [12, 26]]);

  const lbl = (s, bx, by, size, opts = {}) => text(ctx, s, ...px(bx, by), size * PX, { color: C.silk, ...opts });

  // Header outlines and pin labels.
  for (const hdr of HEADERS) {
    const top = hdr.y > 1;
    for (const [net, x] of hdr.pins) {
      const name = net === '3V3' ? '3.3V' : net.replace(/^D(\d+)$/, '$1');
      lbl(name, x * IN, top ? hdr.y * IN - 2.4 : hdr.y * IN + 2.4, 0.95, { rotate: -Math.PI / 2, align: top ? 'right' : 'left', weight: 700 });
    }
  }
  lbl('DIGITAL (PWM ~)', 1.92 * IN, 42.4, 1.75, { weight: 800 });
  lbl('POWER', 1.45 * IN, 11.0, 1.6, { weight: 800 });
  lbl('ANALOG IN', 2.25 * IN, 11.0, 1.6, { weight: 800 });
  for (const n of [3, 5, 6, 9, 10, 11]) {
    const x = n < 8 ? (2.6 - n * 0.1) * IN : { 9: 1.64, 10: 1.54, 11: 1.44 }[n] * IN;
    lbl('~', x, 44.0, 1.3, { weight: 800 });
  }

  // Arduino infinity logo (− and + in the loops) with the ARDUINO wordmark, above the board name.
  {
    const r = 2.2 * PX, [cx, cy] = px(45.4, 38.2);
    ctx.save();
    ctx.strokeStyle = C.silk; ctx.lineWidth = 0.75 * PX; ctx.lineCap = 'round';
    for (const dx of [-r * 0.98, r * 0.98]) { ctx.beginPath(); ctx.arc(cx + dx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
    ctx.lineWidth = 0.42 * PX;
    ctx.beginPath(); ctx.moveTo(cx - r * 0.98 - r * 0.45, cy); ctx.lineTo(cx - r * 0.98 + r * 0.45, cy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + r * 0.98 - r * 0.45, cy); ctx.lineTo(cx + r * 0.98 + r * 0.45, cy); ctx.moveTo(cx + r * 0.98, cy - r * 0.45); ctx.lineTo(cx + r * 0.98, cy + r * 0.45); ctx.stroke();
    ctx.restore();
    lbl('ARDUINO', 56.6, 38.2, 1.9, { weight: 900 });
  }
  // Large board name.
  lbl('UNO', 51.0, 30.0, 9.6, { weight: 900 });
  lbl('R3', 60.0, 23.0, 2.4, { weight: 900 });
  lbl('OPEN HARDWARE', 49.5, 23.6, 1.15, { weight: 700 });

  // Small labels.
  lbl('L', 29.2, 43.6, 1.05, { weight: 700 });
  lbl('TX', 29.0, 41.0, 1.05, { weight: 700 });
  lbl('RX', 29.0, 38.4, 1.05, { weight: 700 });
  lbl('ON', 62.8, 37.0, 1.05, { weight: 700 });
  lbl('RESET', 12.2, 52.0, 0.95, { weight: 700 });
  lbl('ICSP', ICSP.x - 0.5, ICSP.y + 5.6, 1.0, { weight: 700 });
  lbl('ICSP', POS.icsp2[0], POS.icsp2[1] + 4.6, 0.9, { weight: 700 });
  // Pin-1 markers next to the ICSP headers.
  for (const [x, y] of [[ICSP.x - 3.6, ICSP.y + 2.54], [POS.icsp2[0] - 3.4, POS.icsp2[1] + 2.54]]) {
    ctx.fillStyle = C.silk;
    ctx.beginPath(); ctx.arc(...px(x, y), 0.45 * PX, 0, Math.PI * 2); ctx.fill();
  }

  // Gold mounting rings with dark centers.
  for (const [x, y] of MOUNT_HOLES) {
    ctx.fillStyle = C.gold;
    ctx.beginPath(); ctx.arc(...px(x, y), 3.1 * PX, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#26282b';
    ctx.beginPath(); ctx.arc(...px(x, y), 1.65 * PX, 0, Math.PI * 2); ctx.fill();
  }
}

function boardGeometry() {
  const shape = new THREE.Shape();
  OUTLINE.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 24 });
  g.rotateX(-Math.PI / 2).translate(-UNO.width / 2, 0, UNO.depth / 2);
  return g;
}

/** Flat label decal (a plane with a canvas texture) lying on top of a component. */
function decal(w, h, draw, pxPerMm = 40) {
  const tex = canvasTexture(w * pxPerMm, h * pxPerMm, (ctx, cw, ch) => draw(ctx, cw, ch));
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, transparent: true }),
  );
  m.receiveShadow = true;
  return m;
}

function headerTopTexture() {
  return canvasTexture(128, 128, (ctx, w) => {
    ctx.fillStyle = '#2c2f33'; ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = '#5a5f66'; ctx.fillRect(w * 0.2, w * 0.2, w * 0.6, w * 0.6);
    ctx.fillStyle = '#16181a'; ctx.fillRect(w * 0.29, w * 0.29, w * 0.42, w * 0.42);
  }, { repeat: true });
}

let shared;
function sharedParts() {
  if (shared) return shared;
  const std = (color, roughness = 0.55, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const M = {
    header: std(C.header, 0.6), chip: std(C.chip, 0.55), lightGray: std(0xd9dcdf, 0.5), midGray: std(0xb9bdc2, 0.5),
    dark: std(0x2a2c2f, 0.55), pin: std(0xcfd3d7, 0.3, 0.8), gold: std(0xd9b45a, 0.3, 0.9), red: std(0xe86f5a, 0.45),
    capSide: std(0x3a3d41, 0.5), beige: std(0xd9c8a4, 0.55), black: std(0x222326, 0.5), white: std(0xf4f5f6, 0.5),
  };
  const sw = UNO.width * PX, sh = UNO.depth * PX;
  const silkTex = canvasTexture(sw, sh, (ctx) => drawSilkscreen(ctx, sw, sh));
  silkTex.repeat.set(1 / UNO.width, 1 / UNO.depth);   // ExtrudeGeometry caps use mm as UVs
  const pcbTop = new THREE.MeshStandardMaterial({ map: silkTex, roughness: 0.62 });
  const pcb = new THREE.Mesh(boardGeometry(), [pcbTop, std(C.pcbEdge, 0.7)]);
  pcb.castShadow = pcb.receiveShadow = true;

  const L = (bx, by) => toLocal(bx, by);
  const b = new MeshBuilder();
  const extras = [];   // meshes with their own textures

  // Female headers with framed holes.
  const holeTex = headerTopTexture();
  for (const hdr of HEADERS) {
    const xs = hdr.pins.map(([, x]) => x * IN);
    const n = hdr.pins.length;
    const { x, z } = L((Math.min(...xs) + Math.max(...xs)) / 2, hdr.y * IN);
    const t = holeTex.clone();
    t.repeat.set(n, 1);
    t.needsUpdate = true;
    const top = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(n * 2.54, UNO.header, 2.54), [M.header, M.header, top, M.header, M.header, M.header]);
    mesh.position.set(x, T + UNO.header / 2, z);
    mesh.castShadow = mesh.receiveShadow = true;
    extras.push(mesh);
  }

  // ICSP headers (2x3 male): one for the ATmega328P, one for the USB chip.
  for (const [cx, cy] of [[ICSP.x, ICSP.y], POS.icsp2]) {
    const { x, z } = L(cx, cy);
    b.box(5.08, 2.5, 7.62, M.header, mat(x, T + 1.25, z));
    for (const dx of [-1.27, 1.27]) for (const dz of [-2.54, 0, 2.54]) b.box(0.64, 8.6, 0.64, M.gold, mat(x + dx, T + 4.3, z + dz));
  }

  // Reset button: gray square base, red round cap.
  {
    const { x, z } = L(...POS.reset);
    b.add(new RoundedBoxGeometry(6, 3.1, 6, 2, 0.5), M.lightGray, mat(x, T + 1.55, z));
    b.cylinder(1.9, 1.9, 1.6, M.red, mat(x, T + 3.9, z), 32);
  }

  // USB-B: light-gray two-tone block overhanging the left edge.
  {
    const { x, z } = L(...POS.usb);
    b.add(new RoundedBoxGeometry(16.3, 10.9, 12.0, 3, 0.9), M.lightGray, mat(x - 7.0, T + 5.45, z));
    b.add(new RoundedBoxGeometry(7.4, 11.0, 12.1, 3, 0.9), M.midGray, mat(x - 2.4, T + 5.45, z));
    b.box(0.4, 8.0, 8.6, M.dark, mat(x - 15.2, T + 5.4, z));
    b.box(0.6, 2.6, 5.4, M.white, mat(x - 15.1, T + 5.4, z));
  }

  // DC barrel jack: dark block.
  {
    const { x, z } = L(...POS.jack);
    b.add(new RoundedBoxGeometry(14.2, 10.9, 8.9, 3, 0.7), M.dark, mat(x - 1.8, T + 5.45, z));
    b.add(new THREE.CylinderGeometry(3.1, 3.1, 0.6, 32), M.black, mat(x - 8.95, T + 6.3, z, 0, 0, Math.PI / 2));
    b.add(new THREE.CylinderGeometry(1.0, 1.0, 0.8, 16), M.pin, mat(x - 8.9, T + 6.3, z, 0, 0, Math.PI / 2));
  }

  // ATmega328P (DIP-28) with silver legs.
  const chipC = L(...POS.chip);
  const chipLen = 35.6, chipW = 7.3, chipH = 3.6;
  b.add(new RoundedBoxGeometry(chipLen, chipH, chipW, 2, 0.35), M.chip, mat(chipC.x, T + 0.6 + chipH / 2, chipC.z));
  for (let i = 0; i < 14; i++) {
    const x = chipC.x - 16.51 + i * 2.54;
    for (const s of [-1, 1]) {
      b.box(0.55, 0.3, 1.3, M.pin, mat(x, T + 1.9, chipC.z + s * (chipW / 2 + 0.55)));
      b.box(0.55, 1.9, 0.3, M.pin, mat(x, T + 0.95, chipC.z + s * (chipW / 2 + 1.1)));
    }
  }
  {
    const d = decal(chipLen - 0.8, chipW - 0.8, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#26282b';
      ctx.beginPath(); ctx.arc(w * 0.035, h * 0.72, h * 0.09, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, h / 2, h * 0.13, -Math.PI / 2, Math.PI / 2); ctx.fill();
      text(ctx, 'ATMEGA328P-PU', w / 2, h * 0.36, h * 0.2, { color: C.chipText, weight: 600 });
      text(ctx, '8-bit AVR   ·   2041   ·   OB01', w / 2, h * 0.66, h * 0.13, { color: '#a6aaaf', weight: 500 });
    });
    d.position.set(chipC.x, T + 0.6 + chipH + 0.02, chipC.z);
    extras.push(d);
  }

  // USB-interface chip (QFN, rotated 45°) with marking.
  {
    const { x, z } = L(...POS.u16u2);
    b.box(5.2, 1.0, 5.2, M.chip, mat(x, T + 0.5, z, 0, Math.PI / 4, 0));
    const d = decal(4.6, 4.6, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      text(ctx, '16U2', w / 2, h * 0.38, h * 0.26, { color: C.chipText, weight: 700 });
      text(ctx, 'MU', w / 2, h * 0.68, h * 0.2, { color: '#a6aaaf', weight: 600 });
      ctx.fillStyle = '#9da1a6'; ctx.beginPath(); ctx.arc(w * 0.12, h * 0.12, h * 0.05, 0, Math.PI * 2); ctx.fill();
    });
    d.position.set(x, T + 1.02, z);
    d.rotation.y = Math.PI / 4;
    extras.push(d);
  }

  // 3.3 V/5 V regulator (SOT-223) "1117".
  {
    const { x, z } = L(...POS.reg);
    b.box(3.6, 1.7, 6.6, M.chip, mat(x, T + 0.85, z));
    b.box(1.8, 0.3, 3.2, M.pin, mat(x - 2.6, T + 0.15, z));
    for (const dz of [-2.3, 0, 2.3]) b.box(1.6, 0.3, 0.7, M.pin, mat(x + 2.5, T + 0.15, z + dz));
    const d = decal(3.0, 6.0, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      text(ctx, '1117', w / 2, h / 2, w * 0.42, { color: C.chipText, weight: 700, rotate: -Math.PI / 2 });
    });
    d.position.set(x, T + 1.72, z);
    extras.push(d);
  }
  {
    const { x, z } = L(...POS.diode);
    b.box(2.6, 1.2, 4.2, M.black, mat(x, T + 0.6, z));
    b.box(2.62, 1.22, 0.6, M.midGray, mat(x, T + 0.6, z - 1.5));
  }

  // Electrolytic capacitors (47 µF / 16 V) with printed white tops.
  for (const [cx, cy] of POS.caps) {
    const { x, z } = L(cx, cy);
    b.cylinder(3.15, 3.15, 5.2, M.capSide, mat(x, T + 0.4 + 2.6, z), 40);
    b.add(new RoundedBoxGeometry(6.6, 0.8, 6.6, 2, 0.4), M.black, mat(x, T + 0.4, z));
    const d = decal(6.1, 6.1, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#eef0f2'; ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d0d4d8'; ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.46, Math.PI * 0.62, Math.PI * 1.38); ctx.lineTo(w / 2, h / 2); ctx.fill();
      text(ctx, '47', w / 2, h * 0.43, h * 0.22, { color: '#3a3d41', weight: 700 });
      text(ctx, '16V', w / 2, h * 0.66, h * 0.13, { color: '#55595e', weight: 700 });
    });
    d.position.set(x, T + 5.62, z);
    extras.push(d);
  }

  // 16 MHz crystal (HC-49/S): light-gray rounded can with marking.
  {
    const { x, z } = L(...POS.crystal);
    b.add(new RoundedBoxGeometry(11.2, 3.6, 4.7, 4, 1.7), M.lightGray, mat(x, T + 1.8, z));
    const d = decal(8.6, 2.6, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      text(ctx, '16.000', w / 2, h / 2, h * 0.5, { color: '#6d7278', weight: 700 });
    });
    d.position.set(x, T + 3.61, z);
    extras.push(d);
  }

  // Small SMD resistors/capacitors (beige) and transistors (black).
  const smd = [
    [26.5, 46.6, 0], [26.5, 36.0, 1], [14.5, 30.4, 1], [14.5, 34.5, 1], [24.5, 28.5, 0], [24.5, 25.5, 0],
    [31.0, 33.6, 0], [41.0, 36.0, 1], [44.0, 39.5, 0], [47.0, 36.5, 1], [59.5, 36.5, 0], 
    [64.5, 33.5, 0], [12.0, 17.5, 1], [29.0, 15.0, 1], [30.0, 23.4, 0], [38.5, 24.5, 1], [62.0, 22.0, 1],
    [52.0, 37.0, 0], [35.0, 38.0, 1], [14.0, 41.0, 0], [57.0, 22.0, 0],
  ];
  smd.forEach(([sx, sy, rot], i) => {
    const p = L(sx, sy);
    const r = rot * Math.PI / 2;
    if (i % 5 === 4) {
      b.box(1.4, 0.9, 1.4, M.black, mat(p.x, T + 0.45, p.z, 0, r, 0));
    } else {
      b.box(1.7, 0.55, 0.85, M.beige, mat(p.x, T + 0.28, p.z, 0, r, 0));
      for (const s of [-1, 1]) b.box(0.32, 0.57, 0.87, M.pin, mat(p.x + (rot ? 0 : s * 0.72), T + 0.29, p.z + (rot ? s * 0.72 : 0), 0, r, 0));
    }
  });
  for (const [sx, sy] of [[63.6, 40.2], [63.6, 43.0], [61.2, 43.0]]) {
    const p = L(sx, sy);
    b.box(1.6, 0.9, 1.3, M.black, mat(p.x, T + 0.45, p.z));
  }

  // Gold rings around the mounting holes (slightly raised for a metallic sheen).
  const ring = new THREE.RingGeometry(1.7, 3.1, 40).rotateX(-Math.PI / 2);
  for (const [hx, hy] of MOUNT_HOLES) {
    const { x, z } = L(hx, hy);
    b.add(ring, M.gold, mat(x, T + 0.03, z));
  }

  shared = { pcb, body: b.build({ name: 'uno-body' }), extras };
  return shared;
}

const LED_POS = POS.leds;
const LED_COLOR = { ON: 0x3dff6a, L: 0xffa020, TX: 0xffd040, RX: 0xffd040 };

export default {
  type: 'arduino-uno',
  name: 'Arduino Uno R3',
  category: 'Boards',
  description: 'ATmega328P board: 14 digital I/O (6 PWM), 6 analog inputs, 5 V and 3.3 V supply pins.',
  leaded: false,
  simulated: true,
  mcu: MCU.atmega328p,
  power: { gnd: 'GND', supplies: [['5V', 5, 0.05], ['3V3', 3.3, 0.5]] },
  boardLeds: { power: 'ON', builtin: 'L', tx: 'TX' },
  defaults: {},
  pins: () => unoPins(),
  groups: () => unoInternalNets(),
  summary: () => 'Arduino Uno R3',

  build() {
    const s = sharedParts();
    const g = new THREE.Group();
    g.add(s.pcb.clone(), s.body.clone(), ...s.extras.map((m) => m.clone()));
    const ledMeshes = {};
    const ledGeo = new THREE.BoxGeometry(1.6, 0.6, 0.85);
    for (const [name, [bx, by]] of Object.entries(LED_POS)) {
      const { x, z } = toLocal(bx, by);
      const m = new THREE.Mesh(ledGeo, new THREE.MeshStandardMaterial({ color: 0xf3f0dc, emissive: LED_COLOR[name], emissiveIntensity: 0, roughness: 0.3 }));
      m.position.set(x, T + 0.3, z);
      ledMeshes[name] = m;
      g.add(m);
    }
    // Anatomy callouts: the board's main sub-components at their real R3 positions.
    const F = (kind, label, [bx, by], h, desc) => { const { x, z } = toLocal(bx, by); return { kind, label, desc, p: [x, T + h, z] }; };
    const features = [
      F('usb', 'USB port', POS.usb, 11, 'USB-B: uploads sketches and powers the board from your computer.'),
      F('jack', 'Power jack', POS.jack, 11, 'Run the board from a 7–12 V adapter or battery.'),
      F('chip', 'Microcontroller', POS.chip, 4, 'ATmega328P: the 8-bit chip that runs your code at 16 MHz.'),
      F('chip', 'USB chip (16U2)', POS.u16u2, 1.2, 'Turns USB into serial so your computer can talk to the board.'),
      F('crystal', '16 MHz crystal', POS.crystal, 3.5, 'Keeps time for the USB interface chip.'),
      F('button', 'Reset button', POS.reset, 4, 'Restarts your sketch from the top.'),
      F('chip', 'Voltage regulator', POS.reg, 1.8, 'Makes the 5 V and 3.3 V supplies.'),
      F('capacitor', 'Capacitors', POS.caps[0], 6, 'Smooth the supply voltage.'),
      F('header', 'ICSP header', [ICSP.x, ICSP.y], 9, 'Programming header for the microcontroller (SPI).'),
      F('led', 'Status LEDs', POS.leds.TX, 0.7, 'L (pin 13), TX / RX (serial activity) and ON (power).'),
    ];
    g.userData = { ledMeshes, features };
    return g;
  },

  /** Board status LEDs: ON, L, TX, RX. */
  setLed(group, name, b) {
    const m = group.userData.ledMeshes[name];
    if (m) m.material.emissiveIntensity = 16 * b;
  },
};
