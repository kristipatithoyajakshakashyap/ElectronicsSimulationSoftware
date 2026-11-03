// Connectors and hardware: screw terminal, male/female pin headers, perfboard, jumper link.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { leadGeometry } from '../../render/leads.js';
import { canvasTexture } from '../../render/textures.ts';
import { M } from '../../render/materials.js';
import { KM } from '../kit/kit.js';

const P = 2.54;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

// ------------------------------------------------------------ 2-way screw terminal (5.08 mm), breadboard legs
const screwShared = (() => {
  let g;
  return () => {
    if (g) return g;
    const b = new MeshBuilder();
    const blue = std(0x2f78c8, 0.5);
    for (const x of [-P, P]) {
      b.add(new RoundedBoxGeometry(4.98, 9.5, 7.6, 2, 0.5), blue, mat(x, 4.75 + 0.6, 0));
      b.cylinder(1.6, 1.6, 0.6, KM.steel, mat(x, 10.4, 1.4), 20);
      b.box(2.6, 0.25, 0.5, KM.dark, mat(x, 10.75, 1.4));
      b.box(3.2, 3.2, 0.3, KM.black, mat(x, 4, -3.85));
      b.add(leadGeometry([[x, 0.8, 0], [x, -2.5, 0]], 0.45), M.tin);
    }
    g = new THREE.Group();
    g.add(b.build());
    return g;
  };
})();
const screwTerminal = {
  type: 'screw-terminal-2', name: 'Screw terminal (2-way)', category: 'Connectors', simulated: true,
  description: '5.08 mm screw terminal block for breadboards: clamp motor or power leads, the legs connect them to the board.',
  leaded: true, insertDepth: 2.5, defaults: {},
  pins: () => [
    { id: '1', label: 'Leg 1', x: -P, y: 0, z: 0, kind: 'lead' },
    { id: '2', label: 'Leg 2', x: P, y: 0, z: 0, kind: 'lead' },
    { id: 'S1', label: 'Screw 1', x: -P, y: 10.7, z: 1.4, kind: 'socket' },
    { id: 'S2', label: 'Screw 2', x: P, y: 10.7, z: 1.4, kind: 'socket' },
  ],
  groups: () => [['1', 'S1'], ['2', 'S2']],
  summary: () => '2-way screw terminal',
  build() { return screwShared().clone(); },
};

// ------------------------------------------------------------ pin headers
function headerBuild(n, female) {
  const b = new MeshBuilder();
  const len = n * P;
  if (female) {
    b.box(len, 8.5, 2.54, KM.header, mat(0, 4.25, 0));
  } else {
    b.box(len, 2.5, 2.54, KM.header, mat(0, 1.25, 0));
  }
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * P;
    if (!female) b.box(0.64, 6.1, 0.64, KM.gold, mat(x, 2.5 + 3.05, 0));
    b.box(0.64, 3, 0.64, KM.gold, mat(x, -1.5, 0));
  }
  const g = new THREE.Group();
  g.add(b.build());
  if (female) {
    const tex = canvasTexture(128, 128, (ctx, w) => {
      ctx.fillStyle = '#2c2f33'; ctx.fillRect(0, 0, w, w);
      ctx.fillStyle = '#5a5f66'; ctx.fillRect(w * 0.2, w * 0.2, w * 0.6, w * 0.6);
      ctx.fillStyle = '#16181a'; ctx.fillRect(w * 0.29, w * 0.29, w * 0.42, w * 0.42);
    }, { repeat: true });
    tex.repeat.set(n, 1);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.54).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex }));
    top.position.y = 8.52;
    g.add(top);
  }
  return g;
}
function pinHeader(n, female) {
  let shared;
  const pins = [];
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * P;
    pins.push({ id: `${i + 1}`, label: `Pin ${i + 1} (leg)`, x, y: 0, z: 0, kind: 'lead' });
    pins.push({ id: `T${i + 1}`, label: `Pin ${i + 1} (top)`, x, y: female ? 8.5 : 8.6, z: 0, kind: female ? 'socket' : 'terminal' });
  }
  return {
    type: `${female ? 'female' : 'male'}-header-${n}`, name: `${female ? 'Female' : 'Male'} pin header 1×${n}`, category: 'Connectors', simulated: true,
    description: female
      ? 'Female socket strip: plug it into the breadboard, or push it onto male header pins (Raspberry Pi GPIO, module headers); then plug modules or male jumpers into the top.'
      : 'Male pin strip in the breadboard: slide female jumpers or module sockets onto the pins.',
    leaded: true, insertDepth: 2.5, defaults: {},
    // Female strips also slide onto male header pins (Raspberry Pi GPIO, module headers).
    ...(female ? { mates: 'male', mateDepth: 6.1 } : {}),
    pins: () => pins,
    groups: () => Array.from({ length: n }, (_, i) => [`${i + 1}`, `T${i + 1}`]),
    summary: () => `1×${n} ${female ? 'female' : 'male'} header`,
    build() { shared ||= headerBuild(n, female); return shared.clone(); },
  };
}

// ------------------------------------------------------------ jumper link (U-shaped breadboard wire)
function linkBuild(span) {
  const b = new MeshBuilder();
  const ins = std(0xd42a2a, 0.45);
  b.add(leadGeometry([[-span / 2, -2.5, 0], [-span / 2, 0.8, 0], [span / 2, 0.8, 0], [span / 2, -2.5, 0]], 0.32, 0.6), M.tin);
  b.add(new THREE.CylinderGeometry(0.75, 0.75, span - 2.2, 12).rotateZ(Math.PI / 2), ins, mat(0, 0.8, 0));
  const g = new THREE.Group();
  g.add(b.build());
  return g;
}
let linkShared;
const jumperLink = {
  type: 'jumper-link-4', name: 'Pre-bent jumper link', category: 'Connectors', simulated: true,
  description: 'Short flat breadboard jumper spanning 4 holes (10.16 mm) — tidy rail and row connections.',
  leaded: true, insertDepth: 2.5, defaults: {},
  pins: () => [{ id: '1', label: 'End 1', x: -2 * P, y: 0, z: 0, kind: 'lead' }, { id: '2', label: 'End 2', x: 2 * P, y: 0, z: 0, kind: 'lead' }],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: 0.02 }, 'W'); },
  summary: () => 'Jumper link',
  build() { linkShared ||= linkBuild(4 * P); return linkShared.clone(); },
};

// ------------------------------------------------------------ perfboard (3D only)
let perfShared;
const perfboard = {
  type: 'perfboard', name: 'Perfboard 7×5 cm', category: 'Hardware', simulated: false,
  description: 'Double-sided prototyping board with tinned holes (2.54 mm grid). Shown in 3D for planning soldered builds.',
  leaded: false, defaults: {},
  pins: () => [],
  summary: () => 'Perfboard 70 × 50 mm',
  build() {
    if (!perfShared) {
      const tex = canvasTexture(1400, 1000, (ctx, w, h) => {
        ctx.fillStyle = '#4f9c6a'; ctx.fillRect(0, 0, w, h);
        for (let x = 0; x < 26; x++) for (let y = 0; y < 18; y++) {
          const cx = w * (0.04 + x * 0.0369), cy = h * (0.05 + y * 0.0529);
          ctx.fillStyle = '#d9dde2'; ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#26282b'; ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
        }
      });
      const board = new THREE.Mesh(new THREE.BoxGeometry(70, 1.6, 50), [std(0x3f7f55), std(0x3f7f55), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }), std(0x3f7f55), std(0x3f7f55), std(0x3f7f55)]);
      board.position.y = 0.8 + 3;
      board.castShadow = board.receiveShadow = true;
      perfShared = new THREE.Group();
      perfShared.add(board);
      for (const [x, z] of [[-32, -22], [32, -22], [-32, 22], [32, 22]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 3, 6), KM.gold);
        leg.position.set(x, 1.5, z);
        perfShared.add(leg);
      }
    }
    return perfShared.clone();
  },
};

export { pinHeader, headerBuild };
export const CONNECTORS = [screwTerminal, pinHeader(2, false), pinHeader(3, false), pinHeader(4, false), pinHeader(6, false), pinHeader(10, false), pinHeader(4, true), pinHeader(8, true), jumperLink];
export const HARDWARE = [perfboard];
