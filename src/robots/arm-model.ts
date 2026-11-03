// 3D model of the prebuilt robot arm (millimetres, forward = −z). An articulated hierarchy:
// base → yaw (turntable) → shoulder → upper arm → elbow → forearm → wrist → roll → gripper (fingers / cup) → tip.
// Kit: servos and brackets visible, board (and PCA9685) on the base plate with the servo cables.
// Professional: smooth joint housings (cobot style). userData names the joints for posing and physics.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { placeModel, std } from './common.ts';
import type { ArmCfg, ArmDims } from './arm.ts';

const servoBox = (kind: 'sg90' | 'mg996r' | 'cobot') => {
  const g = new THREE.Group();
  const [w, h, d, c] = kind === 'sg90' ? [12.5, 23, 22.5, 0x2a6fdb] : [20, 41, 38, 0x1d1e20];
  g.add(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 1.2), std(c, 0.5)));
  const ears = new THREE.Mesh(new THREE.BoxGeometry(w, 2.5, d + (kind === 'sg90' ? 9 : 16)), std(c, 0.5));
  ears.position.y = h * 0.2;
  g.add(ears);
  return g;
};

/** bare: the frame kit alone (no board, servo driver or cable bundle: you add and wire those). */
export function buildArm(cfg: ArmCfg, d: ArmDims, { bare = false }: { bare?: boolean } = {}) {
  const root = new THREE.Group();
  const kit = cfg.mode === 'kit';
  const pro = !kit;
  const s = d.servo === 'sg90' ? 1 : d.servo === 'mg996r' ? 1.6 : 3.2;     // overall thickness scale
  const body = pro ? new THREE.MeshPhysicalMaterial({ color: cfg.color, roughness: 0.35, clearcoat: 0.5 }) : cfg.style === 'servo6' ? std(0xb9c0c8, 0.32, 0.75) : new THREE.MeshStandardMaterial({ color: cfg.color, roughness: 0.25, transparent: true, opacity: 0.9 });
  const ring = std(0x2f80ed, 0.4, 0.2);
  const links: THREE.Object3D[] = [];
  const link = (parent: THREE.Object3D, len: number, w: number, t: number, name: string) => {
    const m = pro
      ? new THREE.Mesh(new THREE.CapsuleGeometry(w * 0.5, Math.max(1, len - w), 8, 20), body)
      : new THREE.Mesh(new RoundedBoxGeometry(w, len, t, 2, Math.min(2, t * 0.4)), body);
    m.position.y = len / 2;
    m.name = name;
    m.userData.half = new THREE.Vector3(w / 2, len / 2, t / 2);
    parent.add(m);
    links.push(m);
    return m;
  };

  // ---------- base
  const yawY = d.H * 0.45;
  if (pro) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(d.H * 0.42, d.H * 0.5, yawY, 40), body);
    b.position.y = yawY / 2;
    root.add(b);
  } else {
    const plate = new THREE.Mesh(new RoundedBoxGeometry(d.H * 2.6 + 40, 4, d.H * 2.2 + 60, 3, 1.5), std(0x2d3436, 0.6));
    plate.position.set(0, 2, d.H * 0.55);
    root.add(plate);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(d.H * 0.38, d.H * 0.42, yawY - 4, 32), body);
    col.position.y = 4 + (yawY - 4) / 2;
    root.add(col);
    const bs = servoBox(d.servo);
    bs.position.set(0, yawY * 0.55, 0);
    root.add(bs);
    // Board (and servo driver) on the base plate, behind the arm, with the servo cable bundle.
    if (!bare) {
    const board = { uno: 'arduino-uno', esp32: 'esp32-devkit', pico: 'rpi-pico', rpi: 'rpi4' }[cfg.controller];
    placeModel(root, board, -d.H * 0.55, 4, d.H * 1.15, Math.PI / 2);
    if (cfg.driver === 'pca9685') placeModel(root, 'pca9685', d.H * 0.75, 4, d.H * 0.9);
    const bundle = new THREE.CatmullRomCurve3([new THREE.Vector3(d.H * (cfg.driver === 'pca9685' ? 0.75 : -0.4), 14, d.H * 0.75), new THREE.Vector3(d.H * 0.2, 18, d.H * 0.45), new THREE.Vector3(0, yawY * 0.6, d.H * 0.32)]);
    for (const [i, c] of [0x8b4513, 0xd42a2a, 0xf07c1a].entries()) {
      const m = new THREE.Mesh(new THREE.TubeGeometry(bundle, 24, 0.8, 6), std(c, 0.55));
      m.position.x = (i - 1) * 1.8;
      root.add(m);
    }
    }
  }

  // ---------- turntable (yaw)
  const yaw = new THREE.Group();
  yaw.position.y = yawY;
  root.add(yaw);
  const tt = new THREE.Mesh(new THREE.CylinderGeometry(d.H * 0.42, d.H * 0.42, 5 * s, 36), pro ? body : std(0xe9edf0, 0.4));
  tt.position.y = 2.5 * s;
  yaw.add(tt);
  if (pro) { const r = new THREE.Mesh(new THREE.TorusGeometry(d.H * 0.42, 2.5, 8, 36), ring); r.rotation.x = Math.PI / 2; r.position.y = 4 * s; yaw.add(r); }
  const tower = new THREE.Mesh(new RoundedBoxGeometry(d.L1 * 0.35, d.H - yawY, d.L1 * 0.32, 2, 2), body);
  tower.position.y = (d.H - yawY) / 2;
  yaw.add(tower);

  // ---------- shoulder → upper arm
  const shoulder = new THREE.Group();
  shoulder.position.y = d.H - yawY;
  yaw.add(shoulder);
  const jointMesh = (parent: THREE.Object3D, r: number) => {
    if (pro) {
      const j = new THREE.Mesh(new THREE.CylinderGeometry(r, r, r * 1.8, 32).rotateZ(Math.PI / 2), body);
      parent.add(j);
      const rr = new THREE.Mesh(new THREE.TorusGeometry(r * 0.98, r * 0.09, 8, 32).rotateY(Math.PI / 2), ring);
      rr.position.x = r * 0.9;
      parent.add(rr);
    } else {
      const sv = servoBox(d.servo);
      sv.rotation.z = Math.PI / 2;
      sv.position.x = -r * 0.9;
      parent.add(sv);
    }
  };
  jointMesh(shoulder, 9 * s);
  link(shoulder, d.L1, 10 * s, 5 * s, 'upper');
  const elbow = new THREE.Group();
  elbow.position.y = d.L1;
  shoulder.add(elbow);
  jointMesh(elbow, 8 * s);
  link(elbow, d.L2, 9 * s, 5 * s, 'forearm');
  const wrist = new THREE.Group();
  wrist.position.y = d.L2;
  elbow.add(wrist);
  if (cfg.dof >= 5) jointMesh(wrist, 6.5 * s);
  const roll = new THREE.Group();
  wrist.add(roll);

  // ---------- gripper
  const gBase = new THREE.Mesh(new RoundedBoxGeometry(18 * s, d.L3 * 0.3, 9 * s, 2, 1.5), pro ? body : std(0x2d3436, 0.5));
  gBase.position.y = d.L3 * 0.15;
  gBase.userData.half = new THREE.Vector3(9 * s, d.L3 * 0.15, 4.5 * s);
  roll.add(gBase);
  links.push(gBase);
  const fingers: THREE.Object3D[] = [];
  const tip = new THREE.Object3D();
  tip.position.y = d.L3 * 0.88;
  roll.add(tip);
  if (cfg.gripper === 'vacuum') {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(2 * s, 2 * s, d.L3 * 0.4, 16), std(0xc9cdd2, 0.3, 0.8));
    stem.position.y = d.L3 * 0.6;
    roll.add(stem);
    const cupMat = new THREE.MeshStandardMaterial({ color: 0x2f3542, roughness: 0.6, emissive: 0x2bb3a3, emissiveIntensity: 0 });
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(4 * s, 7 * s, 6 * s, 24, 1, true), cupMat);
    cup.position.y = d.L3 * 0.84;
    roll.add(cup);
    root.userData.cup = cup;
  } else {
    for (const side of [-1, 1]) {
      const f = new THREE.Group();
      const geo = cfg.gripper === 'parallel' ? new RoundedBoxGeometry(3 * s, d.L3 * 0.55, 10 * s, 2, 1) : new RoundedBoxGeometry(3 * s, d.L3 * 0.6, 7 * s, 2, 1).translate(0, 0, 0);
      const m = new THREE.Mesh(geo, pro ? std(0x2d3436, 0.4) : body);
      m.position.y = d.L3 * 0.62;
      if (cfg.gripper === 'claw') m.rotation.z = -side * 0.12;
      f.add(m);
      f.userData = { side, closed: 2.2 * s, travel: (cfg.gripper === 'parallel' ? 11 : 13) * s };
      roll.add(f);
      fingers.push(f);
    }
  }
  if (cfg.camera) {
    const cam = new THREE.Group();
    cam.add(new THREE.Mesh(new RoundedBoxGeometry(14 * s * 0.8, 6, 14 * s * 0.8, 2, 1), std(0x1f4f99, 0.5)));
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 4, 16), std(0x0d0e10, 0.1, 0.4));
    lens.position.y = 4;
    cam.add(lens);
    cam.position.set(0, d.L3 * 0.3, 8 * s);
    roll.add(cam);
    // Camera looks along the gripper (+y in the roll frame): eye-in-hand.
    const eye = new THREE.Object3D();
    eye.position.set(0, d.L3 * 0.35, 9 * s);
    eye.rotation.x = Math.PI / 2;
    roll.add(eye);
    root.userData.camera = eye;
  }
  Object.assign(root.userData, { yaw, shoulder, elbow, wrist, roll: cfg.dof === 6 ? roll : null, fingers, tip, links });
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}
