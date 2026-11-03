import * as THREE from 'three';
import { M } from '../render/materials.js';
import { leadGeometry } from '../render/leads.js';
import { MeshBuilder, mat } from '../render/builder.js';

const INSERT = 2.5;
const CAP_COLORS = { black: 0x1c1c1e, red: 0xc92a2a, blue: 0x2457c5, green: 0x2a9a46, yellow: 0xe8b81c, white: 0xeeeeee };

let shared;
function sharedParts() {
  if (shared) return shared;
  const b = new MeshBuilder()
    .box(6.0, 3.3, 6.0, M.blackMatte, mat(0, 0.25 + 1.65, 0))
    .box(6.2, 0.25, 6.2, M.steel, mat(0, 3.65, 0))
    // Side tabs of the metal cover, folded down.
    .box(1.6, 2.2, 0.2, M.steel, mat(0, 2.6, 3.12))
    .box(1.6, 2.2, 0.2, M.steel, mat(0, 2.6, -3.12))
    .box(3.6, 0.35, 3.6, M.blackPlastic, mat(0, 3.9, 0));
  for (const x of [-2.54, 2.54]) {
    for (const z of [-1, 1]) {
      b.add(leadGeometry([[x, 1.2, z * 2.6], [x, 1.2, z * 3.81], [x, -INSERT, z * 3.81]], 0.32, 0.6), M.tin);
    }
  }
  shared = { body: b.build({ name: 'button-body' }), cap: new THREE.CylinderGeometry(1.75, 1.75, 1.5, 32).translate(0, 4.75, 0) };
  return shared;
}

export default {
  type: 'pushbutton',
  name: 'Push button',
  category: 'Input',
  description: '6 mm tactile switch. Legs on the same side of the channel are always connected; pressing joins the two sides.',
  leaded: true,
  insertDepth: INSERT,
  defaults: { color: 'black' },

  pins: () => [
    { id: '1a', label: 'Pin 1a', x: -2.54, y: 0, z: -3.81, kind: 'lead' },
    { id: '1b', label: 'Pin 1b', x: -2.54, y: 0, z: 3.81, kind: 'lead' },
    { id: '2a', label: 'Pin 2a', x: 2.54, y: 0, z: -3.81, kind: 'lead' },
    { id: '2b', label: 'Pin 2b', x: 2.54, y: 0, z: 3.81, kind: 'lead' },
  ],
  groups: () => [['1a', '1b'], ['2a', '2b']],

  inspector: [
    { key: 'color', label: 'Cap color', type: 'select', options: Object.keys(CAP_COLORS).map((k) => ({ value: k, label: k[0].toUpperCase() + k.slice(1) })) },
  ],

  summary: () => '6 mm tactile switch',

  build(props) {
    const s = sharedParts();
    const capMat = new THREE.MeshStandardMaterial({ roughness: 0.5 });
    const cap = new THREE.Mesh(s.cap, capMat);
    cap.castShadow = true;
    const g = new THREE.Group();
    g.add(s.body.clone(), cap);
    g.userData = { capMat, cap };
    capMat.color.setHex(CAP_COLORS[props.color] ?? CAP_COLORS.black);
    return g;
  },

  update(group, props) { group.userData.capMat.color.setHex(CAP_COLORS[props.color] ?? CAP_COLORS.black); },

  setPressed(group, pressed) { group.userData.cap.position.y = pressed ? -0.35 : 0; },

  simulated: true,
  interact: 'press',
  roleLabels: { SW: 'Switch' },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1a'), b: ctx.n('2a'), r: ctx.input.pressed ? 0.05 : 1e9 }, 'SW'); },
  info: (ctx) => (ctx.input.pressed ? 'Pressed (closed)' : 'Released (open)'),
  reset(g) { this.setPressed(g, false); },
};
