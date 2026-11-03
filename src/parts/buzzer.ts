import * as THREE from 'three';
import { M } from '../render/materials.js';
import { leadGeometry } from '../render/leads.js';
import { MeshBuilder, mat } from '../render/builder.js';
import { canvasTexture, text } from '../render/textures.ts';
import type { PartDef } from '../types.ts';

const INSERT = 2.5;
const H = 9.5;

let shared: { body: THREE.Object3D; top: THREE.BufferGeometry; topMat: THREE.Material } | undefined;
function sharedParts() {
  if (shared) return shared;
  const top = canvasTexture(512, 512, (ctx, w) => {
    const c = w / 2;
    ctx.fillStyle = '#121214'; ctx.fillRect(0, 0, w, w);
    const g = ctx.createRadialGradient(c, c, 0, c, c, w * 0.09);
    g.addColorStop(0, '#000'); g.addColorStop(1, '#2a2a2c');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(c, c, w * 0.085, 0, Math.PI * 2); ctx.fill();
    // Polarity printed on top, over each leg (+ at +x, − at −x), as on real active buzzers.
    text(ctx, '+', w * 0.8, c, 96, { color: '#e6e6e6', weight: 700 });
    text(ctx, '−', w * 0.2, c, 96, { color: '#e6e6e6', weight: 700 });
  });
  const b = new MeshBuilder()
    .cylinder(6, 6, H - 0.4, M.blackGloss, mat(0, 0.4 + (H - 0.4) / 2, 0), 48)
    .cylinder(5.6, 5.6, 0.4, M.blackMatte, mat(0, 0.2, 0), 48);
  b.add(leadGeometry([[3.81, 0.6, 0], [3.81, -INSERT, 0]], 0.3), M.tin);
  b.add(leadGeometry([[-3.81, 0.6, 0], [-3.81, -INSERT, 0]], 0.3), M.tin);
  shared = {
    body: b.build({ name: 'buzzer-body' }),
    top: new THREE.CircleGeometry(6, 48).rotateX(-Math.PI / 2).translate(0, H + 0.01, 0),
    topMat: new THREE.MeshStandardMaterial({ map: top, roughness: 0.3 }),
  };
  return shared;
}

export default {
  type: 'buzzer',
  name: 'Buzzer',
  category: 'Output',
  description: '12 mm piezo buzzer. The + leg is marked on top.',
  leaded: true,
  insertDepth: INSERT,
  defaults: {},

  pins: () => [
    { id: '-', label: 'Negative (−)', x: -3.81, y: 0, z: 0, kind: 'lead' },
    { id: '+', label: 'Positive (+)', x: 3.81, y: 0, z: 0, kind: 'lead' },
  ],

  summary: () => 'Piezo buzzer',

  simulated: true,
  roleLabels: { BZ: 'Buzzer' },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 160 }, 'BZ'); },
  visual(ctx) {
    // Active buzzer: beeps ~2.3 kHz on DC; with tone() on its pin it follows that frequency.
    ctx.sounder('+', 'BZ', 0.003, 2300);
  },

  build() {
    const s = sharedParts();
    const g = new THREE.Group();
    g.add(s.body.clone(), new THREE.Mesh(s.top, s.topMat));
    return g;
  },
} satisfies PartDef;
