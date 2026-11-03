import * as THREE from 'three';
import { M } from '../render/materials.js';
import { leadGeometry } from '../render/leads.js';
import { canvasTexture, redraw } from '../render/textures.ts';
import { BAND_COLORS, resistorBands, formatResistance, TOLERANCES } from './resistor-code.js';

const L = 6.4;          // body length
const H = 2.5;          // body axis height above the board
const SPAN = 5.08;      // lead half-span: leads sit 4 holes (10.16 mm) apart
const INSERT = 2.5;

// Dog-bone body profile (radius along the axis), sampled uniformly so UV.v tracks axial position.
function bodyGeometry() {
  const pts = [new THREE.Vector2(0, 0)];
  const N = 90;
  for (let i = 0; i <= N; i++) {
    const y = (i / N) * L;
    const e = Math.min(y, L - y); // distance from nearest end
    let r;
    if (e < 0.45) r = 0.5 + 0.8 * Math.sqrt(1 - ((0.45 - e) / 0.45) ** 2);
    else if (e < 1.5) r = 1.3;
    else if (e < 2.0) r = 1.3 - 0.22 * (0.5 - 0.5 * Math.cos(Math.PI * (e - 1.5) / 0.5));
    else r = 1.08;
    pts.push(new THREE.Vector2(r, y));
  }
  pts.push(new THREE.Vector2(0, L));
  const g = new THREE.LatheGeometry(pts, 40);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setY(i, pos.getY(i) / L);
  g.translate(0, -L / 2, 0).rotateZ(-Math.PI / 2).translate(0, H, 0);
  return g;
}

// Body size by power rating (all fit the 4-hole span); larger ratings use the "Power resistor" part.
const WATT_SCALE = { 0.125: 0.78, 0.25: 1, 0.5: 1.32 };
const geoms = new Map();
function geomsFor(watts) {
  const s = WATT_SCALE[watts] ?? 1;
  if (!geoms.has(s)) {
    const body = bodyGeometry().translate(0, -H, 0).scale(s, s, s).translate(0, H * Math.max(1, s), 0);
    const half = (L * s) / 2, h = H * Math.max(1, s);
    geoms.set(s, { body, leads: [-1, 1].map((d) => leadGeometry([[d * (half - 0.3), h, 0], [d * SPAN, h, 0], [d * SPAN, -INSERT, 0]], 0.3 * Math.max(1, s * 0.9), 0.9)) });
  }
  return geoms.get(s);
}

export function drawBands(ctx, w, h, props) {
  const code = resistorBands(props.ohms, props.tolerance);
  const precision = props.tolerance <= 2;
  // Carbon-film parts are beige, metal-film (1 %, 2 %) parts are light blue.
  const base = precision ? ['#5f97d3', '#79aee3'] : ['#cdb68a', '#dcc89f'];
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, base[0]); grad.addColorStop(0.5, base[1]); grad.addColorStop(1, base[0]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  if (!code) return;
  const n = code.bands.length;
  const at = n === 5 ? [0.13, 0.25, 0.37, 0.49, 0.83] : [0.15, 0.29, 0.43, 0.82];
  const bw = n === 5 ? 0.07 : 0.085;
  code.bands.forEach((c, i) => {
    ctx.fillStyle = BAND_COLORS[c];
    const v0 = at[i] - bw / 2;
    ctx.fillRect(0, (1 - v0 - bw) * h, w, bw * h);
  });
}

export default {
  type: 'resistor',
  name: 'Resistor',
  category: 'Passive',
  description: 'Axial through-hole resistor. Value and tolerance set the color bands.',
  leaded: true,
  insertDepth: INSERT,
  defaults: { ohms: 220, tolerance: 5, watts: 0.25 },
  modelProps: ['watts'],

  pins: () => [
    { id: '1', label: 'Lead 1', x: -SPAN, y: 0, z: 0, kind: 'lead' },
    { id: '2', label: 'Lead 2', x: SPAN, y: 0, z: 0, kind: 'lead' },
  ],

  inspector: [
    { key: 'ohms', label: 'Resistance', type: 'resistance' },
    { key: 'tolerance', label: 'Tolerance', type: 'select', options: TOLERANCES.map((t) => ({ value: t, label: `±${t} %` })) },
    { key: 'watts', label: 'Power rating', type: 'select', options: [[0.125, '⅛ W'], [0.25, '¼ W'], [0.5, '½ W']].map(([value, label]) => ({ value, label })) },
  ],

  summary: (p) => `${formatResistance(p.ohms)} ±${p.tolerance} %${p.watts && p.watts !== 0.25 ? ` ${p.watts === 0.5 ? '½' : '⅛'} W` : ''}`,

  simulated: true,
  roleLabels: { R: 'Across' },
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('1'), b: ctx.n('2'), r: ctx.props.ohms }, 'R'); },
  visual(ctx) {
    const i = ctx.current('R');
    const watts = i * i * ctx.props.ohms;
    const rating = ctx.props.watts ?? 0.25;
    if (watts > rating) ctx.warn('hot', `${ctx.name} is dissipating ${watts.toFixed(2)} W; a ${rating} W resistor would overheat.`);
  },

  build(props) {
    const { body: bodyGeom, leads: leadGeoms } = geomsFor(props?.watts ?? 0.25);
    const tex = canvasTexture(16, 1024, (ctx, w, h) => drawBands(ctx, w, h, props));
    const bodyMat = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.48, clearcoat: 0.5, clearcoatRoughness: 0.35 });
    const g = new THREE.Group();
    const body = new THREE.Mesh(bodyGeom, bodyMat);
    g.add(body);
    for (const lg of leadGeoms) g.add(new THREE.Mesh(lg, M.tin));
    g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    g.userData.bandTexture = tex;
    return g;
  },

  update(group, props) {
    redraw(group.userData.bandTexture, (ctx, w, h) => drawBands(ctx, w, h, props));
  },
};
