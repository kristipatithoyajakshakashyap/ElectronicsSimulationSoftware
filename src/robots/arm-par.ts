// SCARA and delta (parallel) robot arms: 3D models, posing from servo angles, and the delta's forward
// kinematics. Coordinates in the code / docs: x forward, y left, z up (mm); in the model (three.js):
// forward = −z, left = −x, up = +y.
// SCARA: base (shoulder yaw) and elbow (yaw) swing two horizontal links; a lift servo drives the quill down
// a lead screw (0° = top, 180° = bottom of the stroke); roll turns the gripper.
// Delta: three servos on a top plate swing three upper arms (90° = horizontal, more = down); parallelogram
// rods keep the effector level and carry it to wherever the three arms put it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { std, placeModel } from './common.ts';
import type { ArmCfg, ArmDims } from './arm.ts';

const P3 = (x: number, y: number, z: number) => new THREE.Vector3(-y, z, -x);   // code (x fwd, y left, z up) → model
const rad = (d: number) => (d * Math.PI) / 180;
/** Stretch a unit-height mesh between two points. */
function between(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  const d = b.clone().sub(a), len = d.length();
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  m.scale.set(1, Math.max(1e-3, len), 1);
}
const rod = (r: number, mat: THREE.Material) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 12), mat);

/** A gripper pointing down from its group's origin (claw / parallel jaw / vacuum cup); tip at y = −L. */
function gripper(cfg: ArmCfg, L: number, s: number, mat: THREE.Material) {
  const g = new THREE.Group(), fingers: THREE.Object3D[] = [];
  const base = new THREE.Mesh(new RoundedBoxGeometry(18 * s, L * 0.2, 10 * s, 2, 1.5), mat);
  base.position.y = -L * 0.1;
  base.userData.half = new THREE.Vector3(9 * s, L * 0.1, 5 * s);
  g.add(base);
  let cup: THREE.Mesh | null = null;
  if (cfg.gripper === 'vacuum') {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(2 * s, 2 * s, L * 0.55, 12), std(0xc9cdd2, 0.3, 0.8));
    stem.position.y = -L * 0.55;
    g.add(stem);
    cup = new THREE.Mesh(new THREE.CylinderGeometry(7 * s, 4 * s, 6 * s, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x2f3542, roughness: 0.6, emissive: 0x2bb3a3, emissiveIntensity: 0 }));
    cup.position.y = -L * 0.86;
    g.add(cup);
  } else {
    for (const side of [-1, 1]) {
      const f = new THREE.Group();
      const m = new THREE.Mesh(new RoundedBoxGeometry(3 * s, L * 0.55, cfg.gripper === 'parallel' ? 10 * s : 7 * s, 2, 1), std(0x2d3436, 0.45));
      m.position.y = -L * 0.62;
      f.add(m);
      f.userData = { side, closed: 2.2 * s, travel: (cfg.gripper === 'parallel' ? 11 : 13) * s };
      g.add(f);
      fingers.push(f);
    }
  }
  const tip = new THREE.Object3D();
  tip.position.y = -L * 0.88;
  g.add(tip);
  return { g, fingers, tip, cup, base };
}
function camera(parent: THREE.Object3D, y: number, z: number) {
  const cam = new THREE.Mesh(new RoundedBoxGeometry(14, 6, 14, 2, 1), std(0x1f4f99, 0.5));
  cam.position.set(0, y, z);
  parent.add(cam);
  const eye = new THREE.Object3D();
  eye.position.set(0, y - 4, z);
  eye.rotation.x = -Math.PI / 2;     // looks straight down, beside the gripper
  parent.add(eye);
  return eye;
}

// ---------------------------------------------------------------- SCARA
export function buildScara(cfg: ArmCfg, d: ArmDims) {
  const root = new THREE.Group();
  const pro = cfg.mode === 'pro';
  const body = pro ? new THREE.MeshPhysicalMaterial({ color: cfg.color, roughness: 0.35, clearcoat: 0.5 }) : std(0xb9c0c8, 0.32, 0.75);
  const dark = std(0x2d3436, 0.5);
  const links: THREE.Object3D[] = [];
  const Hc = d.H;                        // height of the first link's underside
  // Base and column.
  const foot = new THREE.Mesh(new RoundedBoxGeometry(110, 14, 110, 3, 4), dark);
  foot.position.y = 7;
  root.add(foot);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(34, 40, Hc - 14, 32), body);
  col.position.y = 14 + (Hc - 14) / 2;
  root.add(col);
  if (!pro) placeModel(root, { uno: 'arduino-uno', esp32: 'esp32-devkit', pico: 'rpi-pico', rpi: 'rpi4' }[cfg.controller], -40, 14, 70, Math.PI / 2, {}, 0.8);
  // Link 1 (shoulder yaw) and link 2 (elbow yaw), horizontal, forward = −z.
  const j1 = new THREE.Group();
  j1.position.y = Hc;
  root.add(j1);
  const link = (parent: THREE.Object3D, len: number, w: number, t: number) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, t, len + w, 3, Math.min(8, t / 2)), body);
    m.position.set(0, t / 2, -len / 2);
    m.userData.half = new THREE.Vector3(w / 2, t / 2, (len + w) / 2);
    parent.add(m);
    links.push(m);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.55, w * 0.55, t + 4, 28), pro ? std(0x2f80ed, 0.4, 0.2) : dark);
    hub.position.y = t / 2;
    parent.add(hub);
  };
  link(j1, d.L1, 46, 26);
  const j2 = new THREE.Group();
  j2.position.set(0, 26, -d.L1);
  j1.add(j2);
  link(j2, d.L2, 38, 22);
  // Quill: a vertical shaft at the end of link 2 that the lift moves down.
  const quillTop = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 30, 24), body);
  quillTop.position.set(0, 26, -d.L2);
  j2.add(quillTop);
  const lift = new THREE.Group();
  lift.position.set(0, 0, -d.L2);
  j2.add(lift);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, (d.stroke ?? 120) + 60, 16), std(0xd8dde2, 0.2, 0.9));
  shaft.position.y = ((d.stroke ?? 120) + 60) / 2 - 30;
  lift.add(shaft);
  const roll = new THREE.Group();
  roll.position.y = -30;
  lift.add(roll);
  const gr = gripper(cfg, d.L3, 1.2, pro ? body : dark);
  roll.add(gr.g);
  links.push(gr.base);
  let eye: THREE.Object3D | null = null;
  if (cfg.camera) eye = camera(roll, -6, 18);
  Object.assign(root.userData, { kind: 'scara', j1, j2, lift, roll, fingers: gr.fingers, tip: gr.tip, cup: gr.cup, links, camera: eye });
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}
export function poseScara(g: THREE.Object3D, d: ArmDims, v: (k: string) => number) {
  const u = g.userData;
  u.j1.rotation.y = rad(v('base') - 90);
  u.j2.rotation.y = rad(v('elbow') - 90);
  // Tip height: zTop at lift 0°, zTop − stroke at 180°. The lift group sits at the link-2 plane (y = Hc + 26 − Hc).
  const zTip = (d.zTop ?? 120) - (Math.max(0, Math.min(180, v('lift'))) / 180) * (d.stroke ?? 120);
  u.lift.position.y = zTip + d.L3 * 0.88 + 30 - (d.H + 26);
  u.roll.rotation.y = rad(v('roll') - 90);
}

// ---------------------------------------------------------------- Delta
export const DELTA_PHI = [0, 120, 240];   // arm directions, degrees from forward toward the left
export function deltaJoint(d: ArmDims, i: number) { const p = rad(DELTA_PHI[i]); return { u: [Math.cos(p), Math.sin(p)] as [number, number] }; }
/** Effector centre (code coords, mm) for the three arm angles (servo degrees: 90 = horizontal, more = down). */
export function deltaFK(d: ArmDims, servo: [number, number, number]) {
  const HB = d.hb!, RB = d.rb!, A = d.a!, B = d.b!, RE = d.re!;
  const c = servo.map((sv, i) => {
    const th = rad(sv - 90), [ux, uy] = deltaJoint(d, i).u;
    const r = RB + A * Math.cos(th) - RE;
    return new THREE.Vector3(r * ux, r * uy, HB - A * Math.sin(th));
  });
  // Trilateration: the point at distance B from all three sphere centres (the lower one).
  const ex = c[1].clone().sub(c[0]); const dd = ex.length(); ex.normalize();
  const c3 = c[2].clone().sub(c[0]); const i = ex.dot(c3);
  const ey = c3.clone().addScaledVector(ex, -i).normalize(); const j = ey.dot(c3);
  const ez = new THREE.Vector3().crossVectors(ex, ey);
  const x = dd / 2, y = (i * i + j * j) / (2 * j) - (i / j) * x;
  const z2 = B * B - x * x - y * y;
  if (z2 < 0 || !Number.isFinite(z2)) return null;
  const p1 = c[0].clone().addScaledVector(ex, x).addScaledVector(ey, y);
  const z = Math.sqrt(z2);
  const a = p1.clone().addScaledVector(ez, z), b = p1.clone().addScaledVector(ez, -z);
  return a.z < b.z ? a : b;
}
export function buildDelta(cfg: ArmCfg, d: ArmDims) {
  const root = new THREE.Group();
  const pro = cfg.mode === 'pro';
  const body = pro ? new THREE.MeshPhysicalMaterial({ color: cfg.color, roughness: 0.35, clearcoat: 0.5 }) : std(0xb9c0c8, 0.32, 0.75);
  const dark = std(0x2d3436, 0.5), alu = std(0xc8ccd2, 0.3, 0.85);
  const HB = d.hb!, RB = d.rb!, RP = 220;
  // Frame: three posts and a top triangle (aluminium profile), or a hood for the industrial class.
  for (const a of [60, 180, 300]) {
    const p = P3(Math.cos(rad(a)) * RP, Math.sin(rad(a)) * RP, 0);
    const post = new THREE.Mesh(new THREE.BoxGeometry(20, HB + 40, 20), pro ? body : alu);
    post.position.set(p.x, (HB + 40) / 2, p.z);
    root.add(post);
    const foot = new THREE.Mesh(new RoundedBoxGeometry(44, 8, 44, 2, 2), dark);
    foot.position.set(p.x, 4, p.z);
    root.add(foot);
  }
  const top = new THREE.Mesh(new THREE.CylinderGeometry(RP + 20, RP + 20, 12, 3), pro ? body : std(0x2d3436, 0.6));
  top.rotation.y = Math.PI / 2;
  top.position.y = HB + 40;
  root.add(top);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(RB + 30, RB + 30, 10, 36), pro ? body : dark);
  plate.position.y = HB + 14;
  root.add(plate);
  if (!pro) placeModel(root, { uno: 'arduino-uno', esp32: 'esp32-devkit', pico: 'rpi-pico', rpi: 'rpi4' }[cfg.controller], 0, HB + 46, 0, 0, {}, 0.8);
  const uppers: THREE.Mesh[] = [], lowers: THREE.Mesh[][] = [];
  for (let i = 0; i < 3; i++) {
    const [ux, uy] = deltaJoint(d, i).u;
    const servo = new THREE.Mesh(new RoundedBoxGeometry(22, 30, 40, 2, 2), pro ? std(0x2f80ed, 0.4, 0.2) : std(0x1d1e20, 0.5));
    const sp = P3(ux * RB, uy * RB, HB + 8);
    servo.position.copy(sp);
    servo.rotation.y = rad(DELTA_PHI[i]);
    root.add(servo);
    const up = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 1, 14), pro ? body : alu);
    root.add(up);
    uppers.push(up);
    lowers.push([0, 1].map(() => { const r = rod(2.2, std(0x1b1d20, 0.4, 0.3)); root.add(r); return r; }));
  }
  const eff = new THREE.Group();
  root.add(eff);
  const effPlate = new THREE.Mesh(new THREE.CylinderGeometry(d.re! + 10, d.re! + 10, 8, 3), pro ? body : dark);
  effPlate.rotation.y = Math.PI / 2;
  effPlate.userData.half = new THREE.Vector3(d.re! + 10, 4, d.re! + 10);
  eff.add(effPlate);
  const gr = gripper(cfg, d.L3, 1, pro ? body : dark);
  gr.g.position.y = -4;
  eff.add(gr.g);
  let eye: THREE.Object3D | null = null;
  if (cfg.camera) eye = camera(eff, -10, d.re! + 6);
  Object.assign(root.userData, { kind: 'delta', uppers, lowers, eff, fingers: gr.fingers, tip: gr.tip, cup: gr.cup, links: [effPlate, gr.base], camera: eye });
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}
export function poseDelta(g: THREE.Object3D, d: ArmDims, v: (k: string) => number) {
  const u = g.userData;
  const s: [number, number, number] = [v('arm1'), v('arm2'), v('arm3')];
  const P = deltaFK(d, s);
  if (!P) return;
  u.eff.position.copy(P3(P.x, P.y, P.z));
  for (let i = 0; i < 3; i++) {
    const [ux, uy] = deltaJoint(d, i).u, th = rad(s[i] - 90);
    const j = P3(ux * d.rb!, uy * d.rb!, d.hb!);
    const r = d.rb! + d.a! * Math.cos(th);
    const e = P3(ux * r, uy * r, d.hb! - d.a! * Math.sin(th));
    between(u.uppers[i], j, e);
    // Two parallel rods 12 mm apart (tangential) from the elbow to the effector's edge.
    const tx = -uy, ty = ux;
    [-6, 6].forEach((o, k) => {
      const a = P3(ux * r + tx * o, uy * r + ty * o, d.hb! - d.a! * Math.sin(th));
      const b = P3(P.x + ux * d.re! + tx * o, P.y + uy * d.re! + ty * o, P.z);
      between(u.lowers[i][k], a, b);
    });
  }
}
