import * as THREE from 'three';
import { M } from '../render/materials.js';
import { leadGeometry } from '../render/leads.js';
import { MeshBuilder, mat } from '../render/builder.js';
import { canvasTexture } from '../render/textures.ts';
import { formatResistance } from './resistor-code.js';

const INSERT = 2.5;
const BZ = -4.2;      // body center Z (pins in front of it)
const TOP = 6.4;      // top of the body

let shared;
function sharedParts() {
  if (shared) return shared;
  const b = new MeshBuilder()
    .box(9.8, 5.6, 9.8, M.bluePlastic, mat(0, 0.8 + 2.8, BZ))
    .cylinder(3.6, 3.6, 2.2, M.steel, mat(0, TOP + 1.1, BZ), 32)       // threaded bushing
    .cylinder(4.4, 4.4, 0.3, M.steelDark, mat(0, TOP + 0.15, BZ), 32);  // washer
  for (const x of [-2.54, 0, 2.54]) {
    b.add(leadGeometry([[x, 1.6, BZ + 4.6], [x, 1.6, 0], [x, -INSERT, 0]], 0.32, 0.7), M.tin);
  }
  // Knob: knurled-looking black plastic with a white pointer line on top.
  const top = canvasTexture(256, 256, (ctx, w) => {
    ctx.fillStyle = '#18181a'; ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = '#f2f2f2'; ctx.fillRect(w / 2 - 9, 14, 18, w * 0.42);
  });
  shared = {
    body: b.build({ name: 'pot-body' }),
    knob: new THREE.CylinderGeometry(4.6, 4.9, 6.5, 30),
    knobTop: new THREE.CircleGeometry(4.6, 40).rotateX(-Math.PI / 2),
    knobTopMat: new THREE.MeshStandardMaterial({ map: top, roughness: 0.55 }),
  };
  return shared;
}

const KNOB_MAT = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.6, flatShading: true });

// Value printed on the front of the body, as on real pots: "B10K" (B = linear taper).
const labelMats = new Map();
function valueLabel(ohms = 10000) {
  const code = `B${ohms >= 1e6 ? `${ohms / 1e6}M` : ohms >= 1e3 ? `${ohms / 1e3}K` : ohms}`;
  if (!labelMats.has(code)) {
    const tex = canvasTexture(256, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#f2f4f8';
      ctx.font = `700 ${h * 0.5}px Bahnschrift, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(code, w / 2, h / 2);
    });
    labelMats.set(code, new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6, depthWrite: false }));
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(7, 3.5), labelMats.get(code));
  m.position.set(0, 0.8 + 2.8, BZ + 4.91);
  return m;
}

export default {
  type: 'potentiometer',
  name: 'Potentiometer',
  category: 'Passive',
  description: 'Rotary potentiometer. Outer pins are the track ends, middle pin is the wiper.',
  leaded: true,
  insertDepth: INSERT,
  defaults: { ohms: 10000, position: 0.5 },
  modelProps: ['ohms'],   // the printed value changes with it

  pins: () => [
    { id: '1', label: 'Pin 1 (track end)', x: -2.54, y: 0, z: 0, kind: 'lead' },
    { id: 'W', label: 'Wiper', x: 0, y: 0, z: 0, kind: 'lead' },
    { id: '3', label: 'Pin 3 (track end)', x: 2.54, y: 0, z: 0, kind: 'lead' },
  ],

  inspector: [
    { key: 'ohms', label: 'Resistance', type: 'select', options: [1000, 5000, 10000, 50000, 100000].map((v) => ({ value: v, label: formatResistance(v) })) },
    { key: 'position', label: 'Knob position', type: 'range', min: 0, max: 1, step: 0.01 },
  ],

  summary: (p) => `${formatResistance(p.ohms)} pot, ${Math.round(p.position * 100)} %`,

  build(props) {
    const s = sharedParts();
    const knob = new THREE.Group();
    const k = new THREE.Mesh(s.knob, KNOB_MAT);
    k.position.y = 3.25;
    const t = new THREE.Mesh(s.knobTop, s.knobTopMat);
    t.position.y = 6.51;
    k.castShadow = true;
    knob.add(k, t);
    knob.position.set(0, TOP + 2.2, BZ);
    const g = new THREE.Group();
    g.add(s.body.clone(), knob, valueLabel(props.ohms));
    g.userData = { knob };
    this.update(g, props);
    return g;
  },

  simulated: true,
  interact: 'knob',
  roleLabels: { R1: 'Pin 1–wiper', R2: 'Wiper–pin 3' },
  sim(ctx) {
    const { ohms, position } = ctx.props;
    const pos = Math.min(1, Math.max(0, position));
    ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('W'), r: ohms * pos + 0.5 }, 'R1');
    ctx.add({ type: 'R', a: ctx.n('W'), b: ctx.n('3'), r: ohms * (1 - pos) + 0.5 }, 'R2');
  },

  update(group, props) {
    // 270° of travel, pointer at the back (−Z) when centered.
    group.userData.knob.rotation.y = -(props.position - 0.5) * 1.5 * Math.PI;
  },
};
