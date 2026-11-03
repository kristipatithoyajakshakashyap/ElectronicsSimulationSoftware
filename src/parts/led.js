import * as THREE from 'three';
import { M } from '../render/materials.js';
import { leadGeometry } from '../render/leads.js';
import { MeshBuilder, mat } from '../render/builder.js';
import { ledElement, ledBrightness } from './sim-helpers.js';

const INSERT = 2.5;
const BASE = 4.0;     // flange height above the board (legs visible below)
const R = 2.5;        // 5 mm LED

export const LED_COLORS = {
  red: { body: 0xd8301f, glow: 0xff2a12, vf: 2.0 },
  green: { body: 0x2fbf4a, glow: 0x3dff5a, vf: 2.1 },
  blue: { body: 0x2f6ff0, glow: 0x3d7dff, vf: 3.0 },
  yellow: { body: 0xf2c21b, glow: 0xffd21a, vf: 2.1 },
  white: { body: 0xe9edf2, glow: 0xf4f7ff, vf: 3.1 },
  orange: { body: 0xf07a1a, glow: 0xff7a10, vf: 2.0 },
  warm: { body: 0xf3e6c8, glow: 0xffd49a, vf: 3.0 },
  pink: { body: 0xf06aa6, glow: 0xff5cb0, vf: 3.1 },
  uv: { body: 0x7b48d8, glow: 0x9a3cff, vf: 3.3 },
};
const COLOR_NAMES = { warm: 'Warm white', uv: 'UV / purple' };

let shared;
function sharedGeometry() {
  if (shared) return shared;
  // Epoxy body: cylinder + hemispherical dome, built as a lathe profile.
  const prof = [new THREE.Vector2(0, 1.0), new THREE.Vector2(R, 1.0), new THREE.Vector2(R, 5.6)];
  for (let i = 1; i <= 16; i++) {
    const a = (i / 16) * (Math.PI / 2);
    prof.push(new THREE.Vector2(R * Math.cos(a), 5.6 + R * Math.sin(a)));
  }
  const body = new THREE.LatheGeometry(prof, 48).translate(0, BASE, 0);

  // Flange with the flat on the cathode (−X) side.
  const s = new THREE.Shape();
  const fr = 2.9, flatX = -2.55;
  const a0 = Math.acos(flatX / fr);
  s.absarc(0, 0, fr, -a0, a0, false);
  s.lineTo(flatX, -fr * Math.sin(a0));
  const flange = new THREE.ExtrudeGeometry(s, { depth: 1.0, bevelEnabled: false, curveSegments: 40 })
    .rotateX(-Math.PI / 2).translate(0, BASE, 0);

  // Lead frame inside the epoxy: big "anvil" (cathode) and small "post" (anode).
  const inner = new MeshBuilder()
    .box(0.5, 4.2, 0.4, M.steel, mat(-1.27, BASE + 2.1, 0))
    .box(0.5, 3.6, 0.4, M.steel, mat(1.27, BASE + 1.8, 0))
    .box(1.9, 1.4, 0.45, M.steel, mat(-0.75, BASE + 4.5, 0))
    .box(0.9, 0.9, 0.45, M.steel, mat(0.95, BASE + 4.0, 0))
    .cylinder(0.75, 0.45, 0.6, M.steel, mat(-0.75, BASE + 5.45, 0), 20)
    .build({ castShadow: false });

  const legs = [
    leadGeometry([[-1.27, BASE + 0.2, 0], [-1.27, -INSERT, 0]], 0.25, 0.5),
    leadGeometry([[1.27, BASE + 0.2, 0], [1.27, BASE - 1.0, 0], [1.27, BASE - 1.6, 0.5], [1.27, BASE - 2.2, 0], [1.27, -INSERT, 0]], 0.25, 0.4),
  ];
  shared = { body, flange, inner, legs, die: new THREE.SphereGeometry(0.32, 16, 12).translate(-0.75, BASE + 5.85, 0) };
  return shared;
}

function applyColor(group, props) {
  const c = LED_COLORS[props.color] || LED_COLORS.red;
  const { bodyMat, dieMat, light } = group.userData;
  bodyMat.color.setHex(c.body);
  // Size: 3 / 5 / 10 mm. The epoxy body scales about the flange; the leads stay on the 2.54 mm grid.
  const k = (props.size || 5) / 5;
  for (const m of group.userData.sized || []) { m.scale.set(k, k, k); m.position.y = BASE * (1 - k); }
  group.userData.light.position.y = BASE + 6 * k;
  bodyMat.attenuationColor.setHex(c.body);
  bodyMat.emissive.setHex(c.glow);
  dieMat.emissive.setHex(c.glow);
  light.color.setHex(c.glow);
}

export default {
  type: 'led',
  name: 'LED',
  category: 'Output',
  description: 'Light-emitting diode. Longer leg is the anode (+); the flat side marks the cathode (−).',
  leaded: true,
  insertDepth: INSERT,
  defaults: { color: 'red', size: 5 },

  pins: () => [
    { id: 'K', label: 'Cathode (−)', x: -1.27, y: 0, z: 0, kind: 'lead' },
    { id: 'A', label: 'Anode (+)', x: 1.27, y: 0, z: 0, kind: 'lead' },
  ],

  inspector: [
    { key: 'color', label: 'Color', type: 'select', options: Object.keys(LED_COLORS).map((k) => ({ value: k, label: COLOR_NAMES[k] || k[0].toUpperCase() + k.slice(1) })) },
    { key: 'size', label: 'Size', type: 'select', options: [3, 5, 8, 10].map((v) => ({ value: v, label: `${v} mm` })) },
  ],

  summary: (p) => `${COLOR_NAMES[p.color] || p.color} LED ${p.size || 5} mm`,

  build(props) {
    const s = sharedGeometry();
    const bodyMat = new THREE.MeshPhysicalMaterial({
      roughness: 0.18, transmission: 0.55, thickness: 4, ior: 1.5,
      attenuationDistance: 6, clearcoat: 1, clearcoatRoughness: 0.08,
      emissiveIntensity: 0,
    });
    const dieMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissiveIntensity: 0 });
    const g = new THREE.Group();
    const body = new THREE.Mesh(s.body, bodyMat);
    const flange = new THREE.Mesh(s.flange, bodyMat);
    body.castShadow = flange.castShadow = true;
    const inner = s.inner.clone(), die = new THREE.Mesh(s.die, dieMat);
    g.add(body, flange, inner, die);
    for (const lg of s.legs) {
      const m = new THREE.Mesh(lg, M.tin);
      m.castShadow = true;
      g.add(m);
    }
    // Always present (intensity 0 when off) so toggling never forces a shader recompile.
    const light = new THREE.PointLight(0xffffff, 0, 70, 2);
    light.position.set(0, BASE + 6, 0);
    g.add(light);
    g.userData = { bodyMat, dieMat, light, sized: [body, flange, inner, die] };
    applyColor(g, props);
    return g;
  },

  update(group, props) { applyColor(group, props); },

  simulated: true,
  roleLabels: { D: 'LED' },
  sim(ctx) { ctx.add(ledElement(ctx.n('A'), ctx.n('K'), ctx.props.color), 'D'); },
  visual(ctx, g) {
    const i = Math.max(0, ctx.current('D'));
    this.setBrightness(g, ledBrightness(i));
    if (i > 0.03) ctx.warn('over', `${ctx.name} is carrying ${(i * 1000).toFixed(0)} mA. Real LEDs are rated about 20 mA, so this one would burn out. Add a series resistor (220 Ω or more).`);
  },
  reset(g) { this.setBrightness(g, 0); },

  /** brightness 0..1 (driven by the simulator). */
  setBrightness(group, b) {
    const { bodyMat, dieMat, light } = group.userData;
    bodyMat.emissiveIntensity = 1.4 * b;
    dieMat.emissiveIntensity = 40 * b;
    light.intensity = 900 * b;
  },
};
