import * as THREE from 'three';
import { M } from '../render/materials.js';
import { leadGeometry } from '../render/leads.js';
import { MeshBuilder, mat } from '../render/builder.js';
import { canvasTexture } from '../render/textures.ts';
import { ldrOhms } from './sim-helpers.js';

/** Resistance at a light level: the part number's R at 10 lux and gamma when chosen, else the generic GL5528 curve. */
const ohmsOf = (p) => (p.r10 ? Math.min(p.rdark ?? 1e6, p.r10 * Math.pow(Math.max(p.lux, 0.01) / 10, -p.gamma)) : ldrOhms(p.lux));

const INSERT = 2.5;
const Y = 5.2;   // disk height above the board

let shared;
function sharedParts() {
  if (shared) return shared;
  // Ceramic disk with the orange CdS serpentine track between two electrodes.
  const face = canvasTexture(512, 512, (ctx, w) => {
    const c = w / 2;
    ctx.fillStyle = '#efe9dc'; ctx.fillRect(0, 0, w, w);
    ctx.save();
    ctx.beginPath(); ctx.arc(c, c, c * 0.86, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#c9592a'; ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = '#d7d2c8';
    const step = w / 11;
    for (let i = 0; i < 11; i++) {
      const y = i * step + step * 0.32;
      const x0 = i % 2 ? w * 0.18 : 0;
      ctx.fillRect(x0, y, w * 0.82, step * 0.36);
    }
    ctx.restore();
  });
  const b = new MeshBuilder()
    .cylinder(2.6, 2.6, 1.4, M.whitePlastic, mat(0, Y, 0), 40);
  for (const s of [-1, 1]) {
    b.add(leadGeometry([[s * 1.7, Y, 0], [s * 1.7, Y - 1.8, 0], [s * 2.54, Y - 2.8, 0], [s * 2.54, -INSERT, 0]], 0.25, 0.5), M.tin);
  }
  shared = {
    body: b.build({ name: 'ldr-body' }),
    face: new THREE.CircleGeometry(2.55, 48).rotateX(-Math.PI / 2).translate(0, Y + 0.71, 0),
    faceMat: new THREE.MeshPhysicalMaterial({ map: face, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 }),
  };
  return shared;
}

export default {
  type: 'ldr',
  name: 'Photoresistor (LDR)',
  category: 'Input',
  description: 'Light-dependent resistor: resistance falls as light increases.',
  leaded: true,
  insertDepth: INSERT,
  defaults: { lux: 300 },

  pins: () => [
    { id: '1', label: 'Lead 1', x: -2.54, y: 0, z: 0, kind: 'lead' },
    { id: '2', label: 'Lead 2', x: 2.54, y: 0, z: 0, kind: 'lead' },
  ],

  inspector: [{ key: 'lux', label: 'Light level (lux)', type: 'range', min: 1, max: 2000, step: 1 }],

  summary: (p) => `LDR, ${p.lux} lux`,

  simulated: true,
  roleLabels: { R: 'Across' },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ohmsOf(ctx.props) }, 'R'); },
  info: (ctx) => `Resistance: ${(ohmsOf(ctx.props) / 1000).toFixed(1)} kΩ`,

  build() {
    const s = sharedParts();
    const g = new THREE.Group();
    g.add(s.body.clone(), new THREE.Mesh(s.face, s.faceMat));
    return g;
  },
};
