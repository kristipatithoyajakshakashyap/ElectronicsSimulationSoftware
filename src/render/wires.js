// Dupont jumper wires: a PVC tube along a smooth arched curve, with a plastic housing at each end.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { M } from './materials.js';

export const WIRE_COLORS = {
  red: 0xd42a2a, black: 0x1e1e20, orange: 0xf07c1a, yellow: 0xf2cf1d, green: 0x22a447,
  blue: 0x2766d6, purple: 0x8a44c9, gray: 0x8d9197, white: 0xeeeeee, brown: 0x7a4a24,
};
export const AUTO_COLORS = ['orange', 'yellow', 'green', 'blue', 'purple', 'white', 'gray', 'brown'];

const RADIUS = 0.75;
const HOUSING = 14;
const housingGeo = new RoundedBoxGeometry(2.5, HOUSING, 2.5, 2, 0.35).translate(0, HOUSING / 2, 0);
const pinGeo = new THREE.BoxGeometry(0.64, 4, 0.64).translate(0, -2, 0);
const handleGeo = new THREE.SphereGeometry(1.6, 20, 14);
const handleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x35d0ff, emissiveIntensity: 0.6, roughness: 0.3 });

/** Bottom of the housing: on a male pin (terminal) the female housing slides 6 mm down over it. */
const housingBase = (end) => end.y - (end.kind === 'terminal' ? 6 : 0);

/** Smooth arched path from the top of housing A to the top of housing B through optional waypoints. */
export function wireCurve(a, b, waypoints = []) {
  const p0 = new THREE.Vector3(a.x, housingBase(a) + HOUSING, a.z);
  const p3 = new THREE.Vector3(b.x, b.free ? b.y : housingBase(b) + HOUSING, b.z);
  const dist = p0.distanceTo(p3);
  const rise = Math.min(6, 2 + dist * 0.08);
  const pts = [p0, p0.clone().setY(p0.y + rise)];
  if (waypoints.length) {
    for (const w of waypoints) pts.push(new THREE.Vector3(...w));
  } else {
    const arc = THREE.MathUtils.clamp(dist * 0.2, 4, 40);
    pts.push(p0.clone().lerp(p3, 0.5).setY(Math.max(p0.y, p3.y) + rise + arc));
  }
  if (!b.free) pts.push(p3.clone().setY(p3.y + rise));
  pts.push(p3);
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
}

/** Standard jumper lengths (mm): a wire is the shortest one that reaches with a little slack. */
const JUMPERS = [60, 100, 150, 200, 300, 400];

/**
 * A jumper wire as it really hangs: a rope of its real length, leaving each housing straight up, sagging under
 * gravity with some stiffness, lying on the bench and resting on top of the flat parts it crosses (boards,
 * breadboards, modules) instead of passing through them. Position-based (Verlet) simulation, deterministic.
 * obstacles: Box3s of the flat parts on the bench.
 */
export function drapeCurve(a, b, obstacles = []) {
  const p0 = new THREE.Vector3(a.x, housingBase(a) + HOUSING, a.z);
  const p3 = new THREE.Vector3(b.x, housingBase(b) + HOUSING, b.z);
  const lead = 5;   // the wire leaves the housing straight for a few mm (stiff crimp + heat shrink)
  const q0 = p0.clone().setY(p0.y + lead), q3 = p3.clone().setY(p3.y + lead);
  const d = q0.distanceTo(q3);
  const need = d * 1.06 + 10;
  const L = JUMPERS.find((l) => l >= need) ?? need * 1.04;
  const n = THREE.MathUtils.clamp(Math.round(L / 4), 14, 90);
  const seg = L / (n - 1);
  // Start from a high arch of the right length (so the rope falls into place rather than stretching).
  const pts = [], prev = [];
  const sag = Math.sqrt(Math.max(0, (L * L - d * d) / 8)) + 4;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const p = q0.clone().lerp(q3, t);
    p.y += Math.sin(Math.PI * t) * sag;
    pts.push(p); prev.push(p.clone());
  }
  const R = RADIUS + 0.15;
  // Only the parts the wire can reach.
  const reach = new THREE.Box3().setFromPoints([q0, q3]).expandByScalar(L / 2 + 2);
  const boxes = obstacles.filter((o) => o.intersectsBox(reach)).map((o) => o.clone().expandByScalar(R));
  const collide = (p) => {
    if (p.y < R) p.y = R;
    for (const bx of boxes) {
      if (!bx.containsPoint(p)) continue;
      // Out through the top (a wire rests on a board); through a side only when it is much closer.
      const up = bx.max.y - p.y, side = Math.min(p.x - bx.min.x, bx.max.x - p.x, p.z - bx.min.z, bx.max.z - p.z);
      if (up <= side * 3) p.y = bx.max.y;
      else if (p.x - bx.min.x === side) p.x = bx.min.x; else if (bx.max.x - p.x === side) p.x = bx.max.x; else if (p.z - bx.min.z === side) p.z = bx.min.z; else p.z = bx.max.z;
    }
  };
  const g = -0.35;
  for (let it = 0; it < 140; it++) {
    for (let i = 1; i < n - 1; i++) {
      const p = pts[i], o = prev[i];
      const vx = (p.x - o.x) * 0.9, vy = (p.y - o.y) * 0.9, vz = (p.z - o.z) * 0.9;
      o.copy(p);
      p.x += vx; p.y += vy + g; p.z += vz;
    }
    for (let k = 0; k < 4; k++) {
      pts[0].copy(q0); pts[n - 1].copy(q3);
      for (let i = 0; i < n - 1; i++) {
        const A = pts[i], B = pts[i + 1];
        const dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, len = Math.hypot(dx, dy, dz) || 1e-6;
        const diff = (len - seg) / len / 2;
        const wa = i === 0 ? 0 : 1, wb = i + 1 === n - 1 ? 0 : 1, sum = wa + wb || 1;
        A.x += dx * diff * 2 * wa / sum; A.y += dy * diff * 2 * wa / sum; A.z += dz * diff * 2 * wa / sum;
        B.x -= dx * diff * 2 * wb / sum; B.y -= dy * diff * 2 * wb / sum; B.z -= dz * diff * 2 * wb / sum;
      }
      // Stiffness: each node is pulled a little toward its neighbours' middle (no kinks), the ones next to the
      // housings toward the straight lead-out.
      for (let i = 1; i < n - 1; i++) {
        const A = pts[i - 1], B = pts[i + 1], P = pts[i], s = i === 1 || i === n - 2 ? 0.22 : 0.06;
        P.x += ((A.x + B.x) / 2 - P.x) * s; P.y += ((A.y + B.y) / 2 - P.y) * s; P.z += ((A.z + B.z) / 2 - P.z) * s;
        if (k === 3) collide(P);
      }
    }
  }
  // The first few mm above each housing stay vertical.
  const out = [p0, q0, ...pts.slice(1, -1), q3, p3];
  const curve = new THREE.CatmullRomCurve3(out, false, 'centripetal', 0.5);
  curve.userData = { length: L };
  return curve;
}

export function wireMaterial(color) {
  return new THREE.MeshStandardMaterial({ color: WIRE_COLORS[color] ?? WIRE_COLORS.blue, roughness: 0.42, metalness: 0 });
}

export const wireHex = (color) => `#${(WIRE_COLORS[color] ?? WIRE_COLORS.blue).toString(16).padStart(6, '0')}`;

const haloMat = { sel: new THREE.MeshBasicMaterial({ color: 0x35d0ff, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.BackSide }),
  net: new THREE.MeshBasicMaterial({ color: 0x35d0ff, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.BackSide }) };

/**
 * Selection / net highlight as a translucent shell around the tube, so the wire keeps its true color
 * (tinting the wire itself made a selected red wire look pink and a blue one cyan).
 */
export function setWireHalo(group, level) {
  let halo = group.userData.halo;
  if (!level) { if (halo) halo.visible = false; return; }
  if (!halo) {
    const curve = group.userData.curve;
    halo = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(300, Math.max(24, Math.ceil(curve.getLength()))), RADIUS * 2.1, 8, false), haloMat.sel);
    halo.name = 'wire-halo';
    halo.raycast = () => {};
    halo.renderOrder = 5;
    group.add(halo);
    group.userData.halo = halo;
  }
  halo.material = haloMat[level];
  halo.visible = true;
}

/**
 * Build a wire group. Ends: { x, y, z, kind } of the attached pins. `b.free` marks a preview end that follows the cursor.
 */
export function buildWire(a, b, { color = 'blue', waypoints = [], material, obstacles = null } = {}) {
  const g = new THREE.Group();
  const mat = material || wireMaterial(color);
  // Real drape for placed wires (no bend points of your own); the quick arch while a wire is being drawn.
  const curve = !b.free && !waypoints.length && obstacles ? drapeCurve(a, b, obstacles) : wireCurve(a, b, waypoints);
  const len = curve.getLength();
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(400, Math.max(32, Math.ceil(len * 1.2))), RADIUS, 10, false), mat);
  tube.castShadow = true;
  tube.name = 'wire-tube';
  g.add(tube);
  for (const end of b.free ? [a] : [a, b]) {
    const h = new THREE.Mesh(housingGeo, M.blackPlastic);
    h.position.set(end.x, housingBase(end), end.z);
    h.castShadow = true;
    g.add(h);
    // A dab of the wire color at the exit, like the heat-shrink on real jumpers.
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 2.2, 14), mat);
    sleeve.position.set(end.x, housingBase(end) + HOUSING + 0.6, end.z);
    g.add(sleeve);
    if (end.kind !== 'terminal') {
      const pin = new THREE.Mesh(pinGeo, M.gold);
      pin.position.set(end.x, housingBase(end), end.z);
      g.add(pin);
    }
  }
  if (b.free) {
    // Loose end: show the male pin hanging below the housing.
    const h = new THREE.Mesh(housingGeo, M.blackPlastic);
    h.position.set(b.x, b.y - HOUSING, b.z);
    const pin = new THREE.Mesh(pinGeo, M.gold);
    pin.position.set(b.x, b.y - HOUSING, b.z);
    g.add(h, pin);
  }
  g.userData.material = mat;
  g.userData.curve = curve;
  if (curve.userData?.length) g.userData.lengthMm = curve.userData.length;
  return g;
}

export function waypointHandle(position, index) {
  const m = new THREE.Mesh(handleGeo, handleMat);
  m.position.set(...position);
  m.userData.waypoint = index;
  m.renderOrder = 10;
  return m;
}

export function disposeWire(group) {
  group.traverse((o) => {
    if (o.isMesh && (o.name === 'wire-tube' || o.name === 'wire-halo')) o.geometry.dispose();
    if (o.isMesh && o.name === 'wire-flow') { o.geometry.dispose(); o.material.map.dispose(); o.material.dispose(); }
    if (o.isMesh && o.geometry.type === 'CylinderGeometry') o.geometry.dispose();
  });
}

// ------------------------------------------------------------------ current flow
// Glowing pulses that travel along a wire while current flows: speed and brightness follow the current
// (log scale), direction follows the conventional current (+ to −).
let flowImg = null;
const flowTexture = () => {
  flowImg ||= (() => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 8;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.35, 'rgba(255,255,255,0.15)');
    g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(0.62, 'rgba(255,255,255,0.15)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 8);
    return c;
  })();
  const t = new THREE.CanvasTexture(flowImg);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
export const FLOW_COLORS = { dark: 0x9ff3ff, light: 0x0f8f8c, signal: 0xffb347 };

/** Show (amps ≠ 0) or hide the flow pulses on a wire group; returns the pulse speed in mm/s. */
export function setWireFlow(group, amps, color = FLOW_COLORS.dark, signal = false) {
  const a = Math.abs(amps);
  let flow = group.userData.flow;
  // Below 0.5 mA (pull-up leakage, meter inputs) nothing visible flows; signals always show.
  if (!signal && a < 5e-4) { if (flow) flow.visible = false; return 0; }
  if (!flow) {
    const curve = group.userData.curve;
    const len = curve.getLength();
    const map = flowTexture();
    map.repeat.set(Math.max(1, len / 9), 1);
    flow = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(400, Math.max(32, Math.ceil(len * 1.2))), RADIUS * 1.22, 10, false),
      new THREE.MeshBasicMaterial({ map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    flow.name = 'wire-flow';
    flow.raycast = () => {};
    flow.renderOrder = 6;
    group.add(flow);
    group.userData.flow = flow;
    group.userData.flowLen = len;
  }
  flow.visible = true;
  flow.material.color.setHex(color);
  if (signal) { flow.material.opacity = 0.95; return Math.sign(amps) * 45; }
  const level = Math.min(1, Math.max(0, (Math.log10(a) + 4.7) / 4));   // 20 µA … 200 mA
  flow.material.opacity = 0.35 + 0.65 * level;
  return Math.sign(amps) * (12 + 70 * level);
}

/** Move a wire's pulses by `mmPerS` for `dtMs`. */
export function stepWireFlow(group, mmPerS, dtMs) {
  const flow = group.userData.flow;
  if (!flow?.visible) return;
  const len = group.userData.flowLen || 1;
  // Texture u runs from end a to end b; pulses move toward b for positive current.
  flow.material.map.offset.x -= (mmPerS * dtMs) / 1000 / len * flow.material.map.repeat.x;
}
