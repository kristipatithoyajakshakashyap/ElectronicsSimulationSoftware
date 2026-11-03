// Connectors and mechanical hardware. A different pin count is a different pinout, so each size is its own
// component; colours, lengths and materials are part-number variants of one component.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { KM } from '../kit/kit.js';
import { pinHeader } from './connectors.js';
import { P, INSERT, NICKEL, marking, memo } from './packages.js';

const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const GOLD = std(0xd9b45a, 0.28, 0.95);
const PLASTIC = std(0x1f2124, 0.6);
const group = (b, name) => { const g = new THREE.Group(); g.add(b.build({ name })); return g; };
const lead = (id, label, x, z = 0) => ({ id, label, x, y: 0, z, kind: 'lead' });
const socketTop = (id, label, x, y, z = 0) => ({ id, label, x, y, z, kind: 'socket' });
const base = (type, name, category, description, pins, build, extra = {}) => ({
  type, name, category, description, simulated: true, leaded: true, insertDepth: INSERT, defaults: {},
  pins: () => pins, summary: () => name, build, ...extra,
});
/** Square-hole texture for the tops of sockets (one shared image, repeated per hole). */
let holeImg;
const holeMat = (nx, nz) => {
  holeImg ||= canvasTexture(64, 64, (ctx, w) => {
    ctx.fillStyle = '#25272a'; ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = '#4d5157'; ctx.fillRect(w * 0.22, w * 0.22, w * 0.56, w * 0.56);
    ctx.fillStyle = '#0d0e0f'; ctx.fillRect(w * 0.31, w * 0.31, w * 0.38, w * 0.38);
  }, { repeat: true });
  const t = holeImg.clone();
  t.repeat.set(nx, nz);
  t.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 });
};

// =================================================================== pin headers 1×N (every size), 2×N, right-angle
const EXISTING = { male: [2, 3, 4, 6, 10], female: [4, 8] };
const H1 = [];
for (let n = 1; n <= 40; n++) {
  if (!EXISTING.male.includes(n)) H1.push(pinHeader(n, false));
  if (!EXISTING.female.includes(n)) H1.push(pinHeader(n, true));
}

const dualHeader = memo((key) => {
  const [nS, f] = key.split('|');
  const n = Number(nS), female = f === 'F', len = n * P;
  const b = new MeshBuilder();
  b.add(new THREE.BoxGeometry(len, female ? 8.5 : 2.5, 2 * P), PLASTIC, mat(0, female ? 4.25 : 1.25, 0));
  for (let i = 0; i < n; i++) for (const z of [-P / 2, P / 2]) {
    const x = (i - (n - 1) / 2) * P;
    if (!female) b.box(0.64, 6.1, 0.64, GOLD, mat(x, 2.5 + 3.05, z));
    b.box(0.64, INSERT + 0.5, 0.64, GOLD, mat(x, -INSERT / 2 + 0.25, z));
  }
  const g = group(b, 'hdr2');
  if (female) {
    const top = new THREE.Mesh(new THREE.PlaneGeometry(len, 2 * P).rotateX(-Math.PI / 2), holeMat(n, 2));
    top.position.y = 8.52;
    g.add(top);
  }
  return g;
});
function header2(n, female) {
  const pins = [];
  for (let i = 0; i < n; i++) for (const [row, z] of [['A', P / 2], ['B', -P / 2]]) {
    const x = (i - (n - 1) / 2) * P, k = 2 * i + (row === 'A' ? 1 : 2);
    pins.push(lead(`${k}`, `Pin ${k} (leg)`, x, z));
    pins.push({ id: `T${k}`, label: `Pin ${k} (top)`, x, y: female ? 8.5 : 8.6, z, kind: female ? 'socket' : 'terminal' });
  }
  return base(`${female ? 'female' : 'male'}-header-2x${n}`, `${female ? 'Female' : 'Male'} pin header 2×${n}`, 'Connectors',
    `${female ? 'Double-row female socket' : 'Double-row male pin strip'} (2 × ${n}, 2.54 mm): ${female ? 'plug it into the breadboard or push it onto a 2-row male header such as the Raspberry Pi GPIO, then plug 2-row modules (NRF24L01, ESP-01) or jumpers into it' : 'IDC cables and jumpers fit on the pins'}. Odd pins on one row, even on the other.`,
    pins, () => dualHeader(`${n}|${female ? 'F' : 'M'}`), { groups: () => pins.filter((p) => p.kind === 'lead').map((p) => [p.id, `T${p.id}`]), ...(female ? { mates: 'male', mateDepth: 6.1 } : {}) });
}
const H2 = [];
for (let n = 2; n <= 40; n++) { H2.push(header2(n, false)); H2.push(header2(n, true)); }

const raHeader = memo((nS) => {
  const n = Number(nS), len = n * P;
  const b = new MeshBuilder();
  b.add(new THREE.BoxGeometry(len, 2.5, 2.5), PLASTIC, mat(0, 1.27 + 0.2, -1.5));
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * P;
    b.add(leadGeometry([[x, -INSERT, 0], [x, 1.47, 0], [x, 1.47, -9]], 0.32, 0.6), GOLD);
  }
  return group(b, 'rahdr');
});
const RA = [];
for (let n = 2; n <= 12; n++) {
  const pins = [];
  for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * P; pins.push(lead(`${i + 1}`, `Pin ${i + 1} (leg)`, x)); pins.push({ id: `T${i + 1}`, label: `Pin ${i + 1} (tip)`, x, y: 1.5, z: -9, kind: 'terminal' }); }
  RA.push(base(`male-header-ra-${n}`, `Right-angle pin header 1×${n}`, 'Connectors', `Male pins bent 90°: the tips point sideways for edge connections (FTDI, sensors lying flat).`,
    pins, () => raHeader(String(n)), { groups: () => [...Array(n)].map((_, i) => [`${i + 1}`, `T${i + 1}`]) }));
}

// =================================================================== screw terminals 5.08 mm, 2–12 ways (2 and 3 exist)
const screwBlock = memo((key) => {
  const [nS, color] = key.split('|');
  const n = Number(nS);
  const b = new MeshBuilder();
  const body = std(Number(color), 0.5);
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 2 * P;
    b.add(new RoundedBoxGeometry(4.98, 9.5, 7.6, 2, 0.5), body, mat(x, 4.75 + 0.6, 0));
    b.cylinder(1.6, 1.6, 0.6, KM.steel, mat(x, 10.4, 1.4), 20);
    b.box(2.6, 0.25, 0.5, KM.dark, mat(x, 10.75, 1.4));
    b.box(3.2, 3.2, 0.3, KM.black, mat(x, 4, -3.85));
    b.add(leadGeometry([[x, 0.8, 0], [x, -INSERT, 0]], 0.45), NICKEL);
  }
  return group(b, 'screwterm');
});
const SCREW = [];
for (let n = 4; n <= 12; n++) {
  const pins = [...Array(n)].flatMap((_, i) => { const x = (i - (n - 1) / 2) * 2 * P; return [lead(`${i + 1}`, `Leg ${i + 1}`, x), socketTop(`S${i + 1}`, `Screw ${i + 1}`, x, 10.7, 1.4)]; });
  SCREW.push(base(`screw-terminal-${n}`, `Screw terminal (${n}-way)`, 'Connectors', `5.08 mm ${n}-way screw terminal block (KF301 / DG301): clamp wires; each screw connects to the leg under it.`,
    pins, (p) => screwBlock(`${n}|${p?.color ?? 0x2f78c8}`), {
      groups: () => [...Array(n)].map((_, i) => [`${i + 1}`, `S${i + 1}`]),
      variants: [['blue', 0x2f78c8], ['green', 0x3a9a5b], ['black', 0x222326]].map(([c, v]) => ({ id: c, name: `${n}-way screw terminal, ${c}`, props: { color: v } })),
      defaults: { color: 0x2f78c8 }, modelProps: ['color'],
    }));
}

// =================================================================== JST XH (2.50 mm) vertical headers
const jstModel = memo((nS) => {
  const n = Number(nS), len = (n - 1) * 2.5 + 4.9;
  const b = new MeshBuilder();
  const wall = std(0xf1ede0, 0.55);
  b.add(new RoundedBoxGeometry(len, 7, 5.75, 2, 0.25), wall, mat(0, 3.5, 0));
  b.add(new THREE.BoxGeometry(len - 1.4, 6.2, 4.2), std(0x2a2b2e, 0.8), mat(0, 4.0, 0.2));
  b.box(len * 0.5, 2.5, 0.8, wall, mat(0, 5.6, -2.5));
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * P;
    b.box(0.64, 5.5, 0.64, GOLD, mat(x, 3.6, 0.3));
    b.box(0.64, INSERT, 0.64, GOLD, mat(x, -INSERT / 2, 0));
  }
  return group(b, 'jstxh');
});
const JST = [];
for (let n = 2; n <= 8; n++) {
  const pins = [...Array(n)].flatMap((_, i) => { const x = (i - (n - 1) / 2) * P; return [lead(`${i + 1}`, `Pin ${i + 1}`, x), { id: `T${i + 1}`, label: `Pin ${i + 1} (mating)`, x, y: 6.5, z: 0.3, kind: 'terminal' }]; });
  JST.push(base(`jst-xh-${n}`, `JST XH connector ${n}-pin (2.50 mm)`, 'Connectors', `JST XH ${n}-pin vertical header: battery balance leads, fans and sensors with XH plugs. Polarised by the side ramp.`,
    pins, () => jstModel(String(n)), { groups: () => [...Array(n)].map((_, i) => [`${i + 1}`, `T${i + 1}`]) }));
}

// =================================================================== IC sockets (chips plug into the top) and ZIF
const icSocket = memo((key) => {
  const [nS, w, zif] = key.split('|');
  const n = Number(nS), half = n / 2, row = w === 'W' ? 7.62 : 3.81, len = half * P + 1.2;
  const b = new MeshBuilder();
  if (zif === '1') {
    b.add(new RoundedBoxGeometry(len + 10, 5, row * 2 + 5, 2, 0.4), std(0x2a5fbf, 0.5), mat(5, 3, 0));
    b.add(leadGeometry([[len / 2 + 4, 6, row + 1.5], [len / 2 + 4, 6, row + 1.5 + 0.01], [len / 2 + 4, 16, row + 1.5]], 0.6, 0.5), KM.steel);
    b.add(new THREE.SphereGeometry(1.2, 16, 12), std(0x1f2023, 0.5), mat(len / 2 + 4, 16.5, row + 1.5));
  } else {
    b.add(new RoundedBoxGeometry(len, 3.2, row * 2 + 2.6, 2, 0.3), PLASTIC, mat(0, 1.9, 0));
    b.add(new THREE.BoxGeometry(len - 2.6, 3.3, row * 2 - 2.6), std(0x0e0f10, 0.9), mat(0, 1.9, 0));
  }
  for (let k = 0; k < half; k++) for (const s of [-1, 1]) {
    const x = (k - (half - 1) / 2) * P;
    b.box(0.5, INSERT + 0.3, 0.25, NICKEL, mat(x, -INSERT / 2 + 0.15, s * row));
  }
  const g = group(b, 'socket');
  const tex = canvasTexture(Math.round(len * 24), Math.round((row * 2 + 2.4) * 24), (ctx, cw, ch) => {
    ctx.clearRect(0, 0, cw, ch);
    for (let k = 0; k < half; k++) for (const s of [-1, 1]) {
      const cx = ((k - (half - 1) / 2) * P + len / 2) * 24, cy = (s * row + row + 1.2) * 24;
      ctx.fillStyle = zif === '1' ? '#1d3f80' : '#3b3e44'; ctx.beginPath(); ctx.arc(cx, cy, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0b0c0d'; ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.arc(0, ch / 2, ch * 0.08, -Math.PI / 2, Math.PI / 2); ctx.fill();
  });
  const top = new THREE.Mesh(new THREE.PlaneGeometry(len, row * 2 + 2.4).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, transparent: true }));
  top.position.set(0, zif === '1' ? 5.52 : 3.52, 0);
  g.add(top);
  return g;
});
const SOCKETS = [];
for (const [n, wide, zif] of [[6], [8], [14], [16], [18], [20], [22], [24], [28], [24, 1], [28, 1], [32, 1], [40, 1], [28, 1, 1], [40, 1, 1]]) {
  const half = n / 2, row = wide ? 7.62 : 3.81, top = zif ? 5.5 : 3.5;
  const pins = [];
  for (let i = 0; i < n; i++) {
    const bottom = i < half, k = bottom ? i : n - 1 - i, x = (k - (half - 1) / 2) * P, z = bottom ? row : -row;
    pins.push(lead(`${i + 1}`, `Pin ${i + 1} (leg)`, x, z));
    pins.push(socketTop(`S${i + 1}`, `Pin ${i + 1} (socket)`, x, top, z));
  }
  const name = zif ? `ZIF socket ${n}-pin (0.6")` : `IC socket DIP-${n}${wide ? ' (0.6")' : ''}`;
  SOCKETS.push(base(zif ? `zif-socket-${n}` : `ic-socket-${n}${wide ? 'w' : ''}`, name, 'Connectors',
    zif ? `Zero-insertion-force socket: drop a DIP-${n} chip in and lock the lever (programmers, swapping chips).` : `Turned / dual-wipe IC socket for DIP-${n}${wide ? ' wide (0.6")' : ''} chips: solder or plug the socket, then press the chip into the top.`,
    pins, () => icSocket(`${n}|${wide ? 'W' : 'N'}|${zif ? 1 : 0}`), { groups: () => [...Array(n)].map((_, i) => [`${i + 1}`, `S${i + 1}`]) }));
}

// =================================================================== small breakout boards for connectors
function breakoutBoard(key, w, d, color, drawExtra) {
  return memo(() => {
    const b = new MeshBuilder();
    b.add(new RoundedBoxGeometry(w, 1.6, d, 2, 0.5), std(color, 0.45), mat(0, 2.5 + 0.8, 0));
    drawExtra(b);
    return group(b, key);
  })(key);
}
const rowPins = (ids, labels, y = 0) => ids.map((id, i) => lead(id, labels?.[id] || id, (i - (ids.length - 1) / 2) * P, y));
const BREAKOUTS = [
  base('usb-c-breakout', 'USB-C breakout (power / data)', 'Connectors', 'USB Type-C receptacle on a small board with 5.1 kΩ CC resistors, so any charger supplies 5 V on VBUS. D+ / D− are brought out too.',
    rowPins(['VBUS', 'GND', 'DP', 'DN', 'CC'], { VBUS: 'VBUS (5 V)', GND: 'GND', DP: 'D+', DN: 'D−', CC: 'CC' }), () => breakoutBoard('usbc', 16, 12, 0x2f3a8f, (b) => {
      b.add(new RoundedBoxGeometry(8.9, 3.2, 7.4, 3, 1.4), KM.steel, mat(0, 4.1 + 1.6, -1.5));
      for (let i = 0; i < 5; i++) b.box(0.64, INSERT + 2.6, 0.64, GOLD, mat((i - 2) * P, 0.0, 0));
    }), {
      sim(ctx) {
        // A connected USB source: 5 V on VBUS (most breakouts are used to power the bench).
        ctx.add({ type: 'V', a: ctx.n('VBUS'), b: ctx.n('GND'), v: ctx.props.on === 0 ? 0 : 5, r: 0.15 }, 'VBUS');
      }, groundPin: 'GND', defaults: { on: 1 }, inspector: [{ key: 'on', label: 'USB cable', type: 'select', options: [{ value: 1, label: 'Plugged in (5 V)' }, { value: 0, label: 'Unplugged' }] }],
    }),
  base('usb-micro-breakout', 'Micro-USB breakout', 'Connectors', 'Micro-USB B socket on a board: 5 V power and data from a phone charger or PC.',
    rowPins(['VBUS', 'DN', 'DP', 'ID', 'GND'], { VBUS: 'VBUS (5 V)', DN: 'D−', DP: 'D+', ID: 'ID', GND: 'GND' }), () => breakoutBoard('usbmicro', 15, 12, 0x2f3a8f, (b) => {
      b.add(new RoundedBoxGeometry(7.6, 2.8, 5.2, 2, 0.6), KM.steel, mat(0, 4.1 + 1.4, -2.5));
      for (let i = 0; i < 5; i++) b.box(0.64, INSERT + 2.6, 0.64, GOLD, mat((i - 2) * P, 0.0, 0));
    }), {
      sim(ctx) { ctx.add({ type: 'V', a: ctx.n('VBUS'), b: ctx.n('GND'), v: ctx.props.on === 0 ? 0 : 5, r: 0.2 }, 'VBUS'); },
      groundPin: 'GND', defaults: { on: 1 }, inspector: [{ key: 'on', label: 'USB cable', type: 'select', options: [{ value: 1, label: 'Plugged in (5 V)' }, { value: 0, label: 'Unplugged' }] }],
    }),
  base('usb-a-breakout', 'USB-A female breakout', 'Connectors', 'USB-A socket on a board: power a USB gadget (fan, light) from your circuit, or tap its data lines.',
    rowPins(['VBUS', 'DN', 'DP', 'GND'], { VBUS: 'VBUS', DN: 'D−', DP: 'D+', GND: 'GND' }), () => breakoutBoard('usba', 16, 18, 0x2f3a8f, (b) => {
      b.add(new THREE.BoxGeometry(13.2, 5.8, 14), KM.steel, mat(0, 4.1 + 2.9, -2));
      b.add(new THREE.BoxGeometry(11.2, 1.6, 14.05), std(0x2b4fb0, 0.5), mat(0, 4.1 + 2.9, -2));
      for (let i = 0; i < 4; i++) b.box(0.64, INSERT + 2.6, 0.64, GOLD, mat((i - 1.5) * P, 0.0, 6));
    }), { sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VBUS'), b: ctx.n('GND'), r: 1e6 }, 'leak'); } }),
  base('audio-jack-breakout', '3.5 mm audio jack breakout (TRRS)', 'Connectors', 'Headphone / AUX jack (PJ-320) on a board: T = left, R1 = right, R2 = mic or ground, S = sleeve.',
    rowPins(['T', 'R1', 'R2', 'S'], { T: 'Tip (left)', R1: 'Ring 1 (right)', R2: 'Ring 2 (mic / GND)', S: 'Sleeve' }), () => breakoutBoard('jack', 14, 14, 0x23262b, (b) => {
      b.add(new THREE.BoxGeometry(6, 5, 12), PLASTIC, mat(0, 4.1 + 2.5, -1));
      b.add(new THREE.CylinderGeometry(2.5, 2.5, 3, 24).rotateX(Math.PI / 2), PLASTIC, mat(0, 4.1 + 2.5, -8));
      for (let i = 0; i < 4; i++) b.box(0.64, INSERT + 2.6, 0.64, GOLD, mat((i - 1.5) * P, 0.0, 5.5));
    }), { simulated: false }),
  base('rj45-breakout', 'RJ45 Ethernet jack breakout', 'Connectors', 'RJ45 (8P8C) socket with its 8 contacts brought out to a header: Ethernet, RS-485 or any 8-wire cable.',
    rowPins(['1', '2', '3', '4', '5', '6', '7', '8'], {}), () => breakoutBoard('rj45', 24, 22, 0x2f3a8f, (b) => {
      b.add(new THREE.BoxGeometry(16, 13.5, 16), KM.steel, mat(0, 4.1 + 6.75, -2));
      b.add(new THREE.BoxGeometry(11.7, 7, 0.2), std(0x0c0c0d, 0.9), mat(0, 4.1 + 5.5, -10.05));
      for (let i = 0; i < 8; i++) b.box(0.64, INSERT + 2.6, 0.64, GOLD, mat((i - 3.5) * P, 0.0, 8));
    }), { simulated: false }),
  base('banana-binding-post', 'Binding post pair (banana)', 'Connectors', '4 mm banana binding posts (red and black) for bench supply leads: clamp a wire or plug a banana lead.',
    [lead('PLUS', '+ (red)', -3 * P), lead('MINUS', '− (black)', 3 * P), socketTop('TP', '+ post', -3 * P, 16), socketTop('TM', '− post', 3 * P, 16)], () => memo(() => {
      const b = new MeshBuilder();
      for (const [x, c] of [[-3 * P, 0xc8342c], [3 * P, 0x1f2023]]) {
        b.add(new THREE.CylinderGeometry(4.2, 4.6, 9, 6), std(c, 0.35), mat(x, 4.5, 0));
        b.add(new THREE.CylinderGeometry(3.4, 3.4, 6, 24), std(c, 0.35), mat(x, 12, 0));
        b.add(new THREE.CylinderGeometry(1.1, 1.1, 1.2, 16), NICKEL, mat(x, 15.6, 0));
        b.add(leadGeometry([[x, 0.5, 0], [x, -INSERT, 0]], 0.6), NICKEL);
      }
      return group(b, 'banana');
    })('b'), { groups: () => [['PLUS', 'TP'], ['MINUS', 'TM']] }),
];
// IDC box headers (shrouded 2×N)
const idcModel = memo((nS) => {
  const n = Number(nS), len = n * P + 7.7;
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(len, 9, 8.9, 2, 0.3), PLASTIC, mat(0, 4.5, 0));
  b.add(new THREE.BoxGeometry(len - 2.2, 8.2, 6.3), std(0x0b0c0d, 0.9), mat(0, 5.0, 0));
  b.box(4.5, 6, 1.4, std(0x0b0c0d, 0.9), mat(0, 5.5, 4.4));
  for (let i = 0; i < n; i++) for (const z of [-P / 2, P / 2]) {
    const x = (i - (n - 1) / 2) * P;
    b.box(0.64, 6.5, 0.64, GOLD, mat(x, 4.6, z));
    b.box(0.64, INSERT, 0.64, GOLD, mat(x, -INSERT / 2, z));
  }
  return group(b, 'idc');
});
const IDC = [5, 7, 8, 10, 13, 17, 20].map((n) => {
  const pins = [];
  for (let i = 0; i < n; i++) for (const [row, z] of [['A', P / 2], ['B', -P / 2]]) { const x = (i - (n - 1) / 2) * P, k = 2 * i + (row === 'A' ? 1 : 2); pins.push(lead(`${k}`, `Pin ${k}`, x, z)); }
  return base(`idc-header-2x${n}`, `IDC box header 2×${n} (${2 * n}-pin)`, 'Connectors', `Shrouded ${2 * n}-pin box header with a keying slot for ribbon-cable IDC connectors (${{ 5: 'ISP / JTAG 10-pin', 7: 'JTAG 14-pin', 8: '16-pin LCD', 10: '20-pin JTAG', 13: '26-pin', 17: '34-pin floppy', 20: '40-pin Raspberry Pi GPIO' }[n]}).`,
    pins, () => idcModel(String(n)));
});

// =================================================================== jumper links of every span
const linkModel = memo((key) => {
  const [spanS, color] = key.split('|');
  const span = Number(spanS) * P;
  const b = new MeshBuilder();
  b.add(leadGeometry([[-span / 2, -INSERT, 0], [-span / 2, 0.8, 0], [span / 2, 0.8, 0], [span / 2, -INSERT, 0]], 0.32, 0.6), NICKEL);
  if (span > 2.2 * P) b.add(new THREE.CylinderGeometry(0.75, 0.75, span - 2.2, 12).rotateZ(Math.PI / 2), std(Number(color), 0.45), mat(0, 0.8, 0));
  return group(b, 'link');
});
const LINK_COLORS = { 1: 0xc8a032, 2: 0xd42a2a, 3: 0xe8954a, 5: 0x3a9a5b, 6: 0x2f78c8, 7: 0x8a52c4, 8: 0x8b8f94, 9: 0xf2f2f2, 10: 0x6b4a2b };
const LINKS = [1, 2, 3, 5, 6, 7, 8, 9, 10].map((n) => base(`jumper-link-${n}`, `Pre-bent jumper link ${n} hole${n > 1 ? 's' : ''}`, 'Connectors',
  `Flat breadboard jumper spanning ${n} hole${n > 1 ? 's' : ''} (${(n * P).toFixed(2)} mm), colour-coded by length like the boxed kits.`,
  [lead('1', 'End 1', -n * P / 2), lead('2', 'End 2', n * P / 2)], () => linkModel(`${n}|${LINK_COLORS[n]}`),
  { sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: 0.02 }, 'W'); } }));

// =================================================================== hardware (3D only, sizes and materials are variants)
function hw(type, name, description, variants, model, defaults) {
  return { type, name, category: 'Hardware', simulated: false, leaded: false, description, variants, defaults: defaults || { ...variants[0].props }, modelProps: Object.keys(variants[0].props), pins: () => [], summary: (p) => variants.find((v) => Object.entries(v.props).every(([k, x]) => p[k] === x))?.name || name, build: (p) => model(p) };
}
const BRASS = std(0xc9a646, 0.3, 0.9), NYLON = std(0xf0ece2, 0.6), BLACKN = std(0x1c1d1f, 0.55), STEEL = std(0xc4c8cc, 0.3, 0.9), ALU = std(0x2b2d31, 0.55, 0.6), ALUS = std(0xb9bdc3, 0.35, 0.8);
const MATS = { brass: BRASS, nylon: NYLON, black: BLACKN, steel: STEEL };
const standoffModel = memo((key) => {
  const [m, len, matName, mf] = key.split('|');
  const d = Number(m), L = Number(len), af = d === 2 ? 4 : d === 2.5 ? 5 : 5.5;
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(af / Math.sqrt(3), af / Math.sqrt(3), L, 6), MATS[matName], mat(0, L / 2, 0));
  if (mf === 'MF') b.add(new THREE.CylinderGeometry(d / 2, d / 2, 6, 16), MATS[matName], mat(0, L + 3, 0));
  return group(b, 'standoff');
});
const STANDOFF_V = [];
for (const m of [2, 2.5, 3]) for (const L of [5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40]) for (const mtl of ['brass', 'nylon', 'black']) for (const mf of ['FF', 'MF'])
  STANDOFF_V.push({ id: `M${m}x${L}-${mtl}-${mf}`, name: `M${m} × ${L} mm ${mtl} standoff (${mf === 'FF' ? 'female–female' : 'male–female'})`, props: { m, len: L, mtl, mf } });
const screwModel = memo((key) => {
  const [m, len, head, matName] = key.split('|');
  const d = Number(m), L = Number(len);
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(d / 2, d / 2, L, 16), MATS[matName], mat(0, L / 2, 0));
  if (head === 'pan') b.add(new THREE.SphereGeometry(d, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.6, 1), MATS[matName], mat(0, L, 0));
  else if (head === 'socket') b.add(new THREE.CylinderGeometry(d * 0.8, d * 0.8, d, 24), MATS[matName], mat(0, L + d / 2, 0));
  else b.add(new THREE.CylinderGeometry(d, d / 2, d * 0.6, 24), MATS[matName], mat(0, L + d * 0.3, 0));
  b.box(d * 1.2, 0.35, d * 0.25, std(0x111111, 0.8), mat(0, L + (head === 'socket' ? d : head === 'pan' ? d * 0.6 : d * 0.6) + 0.05, 0));
  return group(b, 'screw');
});
const SCREW_V = [];
for (const m of [2, 2.5, 3, 4]) for (const L of [4, 5, 6, 8, 10, 12, 16, 20, 25, 30]) for (const head of ['pan', 'socket', 'flat']) for (const mtl of ['steel', 'black', 'nylon'])
  SCREW_V.push({ id: `M${m}x${L}-${head}-${mtl}`, name: `M${m} × ${L} mm ${head} head screw (${mtl})`, props: { m, len: L, head, mtl } });
const nutModel = memo((key) => {
  const [m, kind, matName] = key.split('|');
  const d = Number(m), af = d * 1.75;
  const b = new MeshBuilder();
  if (kind === 'washer') b.add(new THREE.CylinderGeometry(d * 1.05, d * 1.05, 0.5, 24), MATS[matName], mat(0, 0.25, 0));
  else b.add(new THREE.CylinderGeometry(af / Math.sqrt(3), af / Math.sqrt(3), d * 0.8, 6), MATS[matName], mat(0, d * 0.4, 0));
  return group(b, 'nut');
});
const NUT_V = [];
for (const m of [2, 2.5, 3, 4, 5]) for (const kind of ['nut', 'washer', 'lock nut']) for (const mtl of ['steel', 'nylon', 'brass'])
  NUT_V.push({ id: `M${m}-${kind}-${mtl}`, name: `M${m} ${kind} (${mtl})`, props: { m, kind, mtl } });
const sinkModel = memo((key) => {
  const [w, h, fins] = key.split('|').map(Number);
  const b = new MeshBuilder();
  b.box(w, 2, 12, ALU, mat(0, 1, 0));
  for (let i = 0; i < fins; i++) b.box(1.1, h, 12, ALU, mat(-w / 2 + 0.55 + i * ((w - 1.1) / (fins - 1)), 1 + h / 2, 0));
  return group(b, 'sink');
});
const SINK_V = [['15x10x20', 15, 18, 4], ['21x15x25', 21, 23, 6], ['20x15x10', 20, 8, 5], ['25x23x16', 25, 14, 7], ['30x30x20', 30, 18, 8], ['40x40x20', 40, 18, 10], ['14x14x6 (Pi)', 14, 4, 6], ['9x9x5 (chip)', 9, 3, 4], ['50x25x10', 50, 8, 12]]
  .map(([id, w, h, f]) => ({ id, name: `Aluminium heat sink ${id} mm`, props: { hs: `${w}|${h}|${f}` } }));
const boardModel = memo((key) => {
  const [w, h, kind] = key.split('|');
  const W = Number(w) * 10, H = Number(h) * 10;
  const nx = Math.floor((W - 3) / P), nz = Math.floor((H - 3) / P);
  const tex = canvasTexture(Math.round(W * 10), Math.round(H * 10), (ctx, cw, ch) => {
    ctx.fillStyle = kind === 'strip' ? '#c9a26b' : kind === 'pcb' ? '#2f6b45' : '#4f9c6a'; ctx.fillRect(0, 0, cw, ch);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const cx = (W / 2 + (i - (nx - 1) / 2) * P) * 10, cy = (H / 2 + (j - (nz - 1) / 2) * P) * 10;
      if (kind === 'strip') { ctx.fillStyle = '#c47a3a'; ctx.fillRect(0, cy - 10, cw, 20); }
      ctx.fillStyle = kind === 'strip' ? '#d58d4a' : '#d9dde2'; ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#26282b'; ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
    }
  });
  const edge = std(kind === 'strip' ? 0xb08a55 : 0x3f7f55, 0.6);
  const board = new THREE.Mesh(new THREE.BoxGeometry(W, 1.6, H), [edge, edge, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }), edge, edge, edge]);
  board.position.y = 3.8;
  board.castShadow = board.receiveShadow = true;
  const g = new THREE.Group();
  g.add(board);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 3, 6), BRASS); leg.position.set(sx * (W / 2 - 3), 1.5, sz * (H / 2 - 3)); g.add(leg); }
  return g;
});
const BOARD_V = [];
for (const [w, h] of [[2, 8], [3, 7], [4, 6], [5, 7], [6, 8], [7, 9], [8, 12], [9, 15], [10, 22]]) for (const [kind, label] of [['perf', 'perfboard (double-sided)'], ['strip', 'stripboard (Veroboard)'], ['pcb', 'perfboard (single-sided)']])
  BOARD_V.push({ id: `${w}x${h}-${kind}`, name: `${w} × ${h} cm ${label}`, props: { bw: w, bh: h, kind } });
const boxModel = memo((key) => {
  const [w, d, h, c] = key.split('|');
  const b = new MeshBuilder();
  const m = std(Number(c), 0.5);
  b.add(new RoundedBoxGeometry(Number(w), Number(h), Number(d), 3, 2), m, mat(0, Number(h) / 2, 0));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.add(new THREE.CylinderGeometry(1.6, 1.6, 0.4, 16), STEEL, mat(sx * (Number(w) / 2 - 4), Number(h) + 0.2, sz * (Number(d) / 2 - 4)));
  return group(b, 'box');
});
const BOX_V = [];
for (const [w, d, h] of [[100, 60, 25], [100, 68, 50], [115, 90, 55], [158, 90, 60], [200, 120, 75], [70, 45, 30], [83, 58, 33], [150, 70, 50]]) for (const [c, cn] of [[0x2a2b2e, 'black'], [0xe9e6de, 'grey-white'], [0xb7c9d8, 'clear blue']])
  BOX_V.push({ id: `${w}x${d}x${h}-${cn}`, name: `Project box ${w} × ${d} × ${h} mm (${cn})`, props: { box: `${w}|${d}|${h}|${c}` } });
const magnetModel = memo((key) => {
  const [dia, th] = key.split('|').map(Number);
  const b = new MeshBuilder();
  b.add(new THREE.CylinderGeometry(dia / 2, dia / 2, th, 32), std(0xc7cbd0, 0.25, 0.95), mat(0, th / 2, 0));
  return group(b, 'magnet');
});
const MAG_V = [[3, 1], [5, 2], [6, 3], [8, 3], [10, 2], [10, 5], [12, 3], [15, 5], [20, 5], [25, 10]].map(([d, t]) => ({ id: `N52-${d}x${t}`, name: `Neodymium magnet ${d} × ${t} mm (N52)`, props: { mag: `${d}|${t}` } }));

const HW = [
  hw('standoff', 'Standoff / spacer (M2 – M3)', 'Hex spacers for mounting boards: thread size, length, material (brass, nylon, black) and female–female or male–female.', STANDOFF_V, (p) => standoffModel(`${p.m}|${p.len}|${p.mtl}|${p.mf}`)),
  hw('machine-screw', 'Machine screw (M2 – M4)', 'Metric screws: pan, socket-cap or countersunk head, steel / black / nylon.', SCREW_V, (p) => screwModel(`${p.m}|${p.len}|${p.head}|${p.mtl}`)),
  hw('nut-washer', 'Nut / washer (M2 – M5)', 'Hex nuts, lock nuts and flat washers.', NUT_V, (p) => nutModel(`${p.m}|${p.kind === 'washer' ? 'washer' : 'nut'}|${p.mtl}`)),
  hw('heatsink', 'Heat sink (sizes)', 'Extruded aluminium heat sinks for TO-220 / TO-247 parts, regulators, Raspberry Pi and driver chips.', SINK_V, (p) => sinkModel(p.hs)),
  hw('proto-board', 'Prototyping board (perf / strip)', 'Solderable prototyping boards in common sizes: double-sided perfboard, single-sided, or stripboard with copper strips.', BOARD_V, (p) => boardModel(`${p.bw}|${p.bh}|${p.kind}`)),
  hw('project-box', 'Project enclosure (ABS)', 'ABS project boxes in common sizes and colours.', BOX_V, (p) => boxModel(p.box)),
  hw('magnet', 'Neodymium magnet (disc)', 'N52 disc magnets: bring one near a Hall sensor or reed switch.', MAG_V, (p) => magnetModel(p.mag)),
];

export const MECH_CONNECTORS = [...H1, ...H2, ...RA, ...SCREW, ...JST, ...SOCKETS, ...BREAKOUTS, ...IDC, ...LINKS];
export const MECH_HARDWARE = HW;
void text; void marking; void ALUS;
