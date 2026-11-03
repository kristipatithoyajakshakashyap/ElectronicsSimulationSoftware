import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { M } from '../render/materials.js';
import { MeshBuilder, mat } from '../render/builder.js';
import { canvasTexture, text } from '../render/textures.ts';

const W = 26.5, D = 17.5, H = 46.4;  // case; the terminal cap adds ~2 mm
const TX = 6.35;                      // terminals are 12.7 mm apart

let shared;
function sharedParts() {
  if (shared) return shared;
  const label = canvasTexture(530, 928, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#1d2733'); g.addColorStop(0.5, '#2c3a4b'); g.addColorStop(1, '#1d2733');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f0a020'; ctx.fillRect(0, h * 0.06, w, h * 0.05);
    ctx.fillStyle = '#e8eef5'; ctx.fillRect(0, h * 0.13, w, h * 0.012);
    text(ctx, '9V', w / 2, h * 0.42, 210, { color: '#ffffff', weight: 800 });
    text(ctx, 'ALKALINE', w / 2, h * 0.6, 54, { color: '#f0a020', weight: 700 });
    text(ctx, '+   −', w / 2, h * 0.9, 70, { color: '#c9d3de', weight: 700 });
  });
  const b = new MeshBuilder()
    .add(new RoundedBoxGeometry(W, H, D, 4, 1.6), M.blackGloss, mat(0, H / 2, 0))
    .box(W - 1.2, 1.4, D - 1.2, M.steel, mat(0, H + 0.6, 0));
  // + : small round snap stud (male). − : larger hexagonal socket.
  b.cylinder(2.9, 2.9, 2.6, M.steel, mat(-TX, H + 2.5, 0), 32)
    .cylinder(2.3, 2.6, 0.6, M.steelDark, mat(-TX, H + 3.9, 0), 32)
    .cylinder(4.2, 4.2, 2.4, M.steel, mat(TX, H + 2.4, 0), 6)
    .cylinder(3.0, 3.0, 2.45, M.blackMatte, mat(TX, H + 2.45, 0), 6);
  const front = new THREE.PlaneGeometry(W - 3.2, H - 3.2);
  shared = {
    body: b.build({ name: 'battery-body' }),
    labelFront: front.clone().translate(0, H / 2, D / 2 + 0.02),
    labelBack: front.clone().rotateY(Math.PI).translate(0, H / 2, -D / 2 - 0.02),
    labelMat: new THREE.MeshStandardMaterial({ map: label, roughness: 0.35 }),
  };
  return shared;
}

export default {
  type: 'battery9v',
  name: '9V battery',
  category: 'Power',
  description: '9 V battery. The small round terminal is + , the large hexagonal one is −.',
  leaded: false,
  defaults: { volts: 9 },

  pins: () => [
    { id: '+', net: '+9V', label: 'Positive (+9 V)', x: -TX, y: H + 4.2, z: 0, kind: 'terminal' },
    { id: '-', net: 'BAT−', label: 'Negative (−)', x: TX, y: H + 3.6, z: 0, kind: 'terminal' },
  ],

  summary: () => '9 V battery',

  simulated: true,
  groundPin: '-',
  roleLabels: { BAT: 'Battery' },
  sim(ctx) { if (ctx.running) ctx.add({ type: 'V', a: ctx.n('+'), b: ctx.n('-'), v: ctx.props.volts ?? 9, r: 1.5 }, 'BAT'); },

  build() {
    const s = sharedParts();
    const g = new THREE.Group();
    const lf = new THREE.Mesh(s.labelFront, s.labelMat);
    const lb = new THREE.Mesh(s.labelBack, s.labelMat);
    g.add(s.body.clone(), lf, lb);
    return g;
  },
};
