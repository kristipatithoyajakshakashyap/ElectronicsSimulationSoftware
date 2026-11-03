// 3D models of the prebuilt robot car (millimetres, forward = −z, wheels' axles along x).
// Kit mode: an open acrylic / aluminium chassis with the real component models on it (board, motor driver,
// battery, sensors) so every part can be seen and named. Professional mode: a finished shell over the same
// drive train. Wheels, the scan servo and the steering are tagged in userData for animation.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { placeModel, std, type ControllerId } from './common.ts';
import { partPins } from '../parts/registry.ts';
import { carPins, type CarCfg, type CarDims } from './car.ts';

/** A jumper wire through points (mm), as a smooth tube. */
function jumper(points: THREE.Vector3[], color: number, r = 0.7) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  return new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(12, points.length * 10), r, 6, false), std(color, 0.55));
}
/** Where a pin of a placed sub-model is, in the robot's frame (top of the header, where a jumper clips on). */
function pinAt(holder: THREE.Object3D | null, type: string, pin: string) {
  if (!holder) return null;
  const p = partPins(type).byId.get(pin);
  if (!p) return null;
  holder.updateWorldMatrix(true, true);
  const inner = holder.children[0];
  return new THREE.Vector3(p.x, Math.max(p.y, 2.5), p.z).applyMatrix4(inner.matrixWorld);
}
/** The board pin a GPIO is on (names as on the board's header). */
const boardPin = (ctrl: ControllerId, g: number) => (ctrl === 'uno' ? (g >= 14 ? `A${g - 14}` : `D${g}`) : ctrl === 'esp32' ? `D${g}` : ctrl === 'pico' ? `GP${g}` : `GPIO${g}`);
const SIGNAL = [0xf07c1a, 0xf2cf1d, 0x22a447, 0x2766d6, 0x8a44c9, 0xeeeeee, 0x8d9197, 0x7a4a24, 0x2bb3a3, 0xe056fd];

const rubber = std(0x1b1c1e, 0.9);
const yellow = std(0xf2c21b, 0.45);
const steel = std(0xc9cdd2, 0.3, 0.85);
const alu = std(0xb9c0c8, 0.35, 0.75);

/** Rubber tyre with tread and a coloured rim (spins about its local x axis). */
function wheel(R: number, w: number, rim: number) {
  const g = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(R, R, w, 48).rotateZ(Math.PI / 2), rubber);
  g.add(tyre);
  const treads = new THREE.InstancedMesh(new THREE.BoxGeometry(w * 0.92, R * 0.035, R * 0.06), std(0x0f1011, 0.95), 28);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    m.makeRotationX(a).setPosition(0, Math.sin(a) * R * 1.005, Math.cos(a) * R * 1.005);
    treads.setMatrixAt(i, m);
  }
  g.add(treads);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.64, R * 0.64, w * 1.04, 36).rotateZ(Math.PI / 2), std(rim, 0.45));
  g.add(hub);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, R * 0.5, R * 0.1), std(new THREE.Color(rim).multiplyScalar(0.8).getHex(), 0.5));
    spoke.rotation.x = a;
    g.add(spoke);
  }
  return g;
}

/** Mecanum wheel: hub and 9 rollers at 45°, mirrored for left / right handed wheels. */
function mecanum(R: number, hand: 1 | -1) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(R * 0.55, R * 0.55, R * 0.7, 32).rotateZ(Math.PI / 2), steel));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.17, R * 0.17, R * 0.78, 16), rubber);
    r.position.set(0, Math.sin(a) * R * 0.82, Math.cos(a) * R * 0.82);
    r.rotation.set(a, 0, 0, 'XYZ');
    r.rotateY(hand * Math.PI / 4);
    r.rotateZ(Math.PI / 2);
    g.add(r);
  }
  return g;
}

/** TT gear motor (yellow gearbox + can), axle along x. */
function ttMotor(side: number) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new RoundedBoxGeometry(38, 18, 22, 2, 1), yellow));
  const can = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 20, 24).rotateZ(Math.PI / 2), steel);
  can.position.set(-side * 26, 0, 0);
  g.add(can);
  return g;
}

/** One tank track: belt around two sprockets with tread plates; the sprocket groups spin. */
function track(len: number, R: number, w: number) {
  const g = new THREE.Group();
  const belt = new THREE.Mesh(new RoundedBoxGeometry(w, R * 2 + 6, len, 6, R), std(0x232427, 0.85));
  g.add(belt);
  const plates = new THREE.InstancedMesh(new THREE.BoxGeometry(w * 1.08, 3, 7), std(0x111214, 0.9), 40);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 40; i++) {
    const t = i / 40, top = t < 0.5;
    const z = -len / 2 + R + (top ? t * 2 : (t - 0.5) * 2) * (len - 2 * R);
    m.makeTranslation(0, top ? R + 4 : -R - 4, z);
    plates.setMatrixAt(i, m);
  }
  g.add(plates);
  const sprockets: THREE.Object3D[] = [];
  for (const z of [-len / 2 + R, len / 2 - R]) {
    const s = new THREE.Group();
    s.add(new THREE.Mesh(new THREE.CylinderGeometry(R * 0.8, R * 0.8, w * 1.12, 12).rotateZ(Math.PI / 2), alu));
    s.position.z = z;
    g.add(s);
    sprockets.push(s);
  }
  g.userData.sprockets = sprockets;
  return g;
}

export function buildCar(cfg: CarCfg, d: CarDims) {
  const root = new THREE.Group();
  const wheels: { obj: THREE.Object3D; ch: string; R: number }[] = [];
  const kit = cfg.mode === 'kit';
  const plateY = d.R + 6;                       // top of the drive train
  const chassisColor = new THREE.Color(cfg.color);
  // Sub-models the kit wiring connects.
  const parts: Parts = {};

  // ---------- drive train
  const halfTrack = d.track / 2;
  if (cfg.drive === 'tracks') {
    for (const s of [-1, 1]) {
      const t = track(d.L * 0.92, d.R, 34);
      t.position.set(s * halfTrack, d.R + 2, 0);
      root.add(t);
      for (const sp of t.userData.sprockets) wheels.push({ obj: sp, ch: s < 0 ? 'L' : 'R', R: d.R * 0.8 });
    }
  } else {
    const pts: [number, number, string][] = cfg.drive === '2wd'
      ? [[-1, -d.base * 0.25, 'L'], [1, -d.base * 0.25, 'R']]
      : [[-1, -d.base / 2, 'FL'], [1, -d.base / 2, 'FR'], [-1, d.base / 2, 'RL'], [1, d.base / 2, 'RR']];
    for (const [s, z, id] of pts) {
      const ch = cfg.drive === 'mecanum' ? id : cfg.drive === 'ackermann' ? (z < 0 ? 'S' : 'D') : s < 0 ? 'L' : 'R';
      const w = cfg.drive === 'mecanum' ? mecanum(d.R, (id === 'FL' || id === 'RR') ? 1 : -1) : wheel(d.R, d.R * 0.8, cfg.drive === 'ackermann' ? 0x2b2d31 : kit ? 0xf2c21b : 0x2f3542);
      const steer = new THREE.Group();
      steer.position.set(s * (halfTrack + d.R * 0.4), d.R, z);
      steer.add(w);
      root.add(steer);
      wheels.push({ obj: w, ch, R: d.R });
      if (ch === 'S') (root.userData.steer ||= []).push(steer);
      if (kit && cfg.drive !== 'ackermann') {
        const m = ttMotor(s);
        m.position.set(s * (halfTrack - 22), d.R, z);
        root.add(m);
      }
    }
    if (cfg.drive === '2wd') {
      const caster = new THREE.Mesh(new THREE.SphereGeometry(d.R * 0.32, 24, 16), steel);
      caster.position.set(0, d.R * 0.32, d.base * 0.42);
      root.add(caster);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, plateY - d.R * 0.6, 16), steel);
      post.position.set(0, (plateY + d.R * 0.6) / 2, d.base * 0.42);
      root.add(post);
    }
  }

  // ---------- chassis
  if (kit) {
    const mat = cfg.drive === 'mecanum' || cfg.style === 'racer' ? alu : new THREE.MeshStandardMaterial({ color: chassisColor, roughness: 0.18, transparent: true, opacity: 0.72 });
    const plate = new THREE.Mesh(new RoundedBoxGeometry(d.W, 3, d.L, 3, 1.4), mat);
    plate.position.y = plateY;
    root.add(plate);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const so = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 34, 6), std(0xc9a24a, 0.3, 0.9));
      so.position.set(x * (d.W / 2 - 10), plateY + 18, z * (d.L / 2 - 10));
      root.add(so);
    }
    const deck = new THREE.Mesh(new RoundedBoxGeometry(d.W * 0.9, 3, d.L * 0.72, 3, 1.4), mat);
    deck.position.set(0, plateY + 36, d.L * 0.08);   // above the motor driver's heatsink
    root.add(deck);
    // Electronics: battery and driver on the lower plate, the controller board on the deck.
    const batType = cfg.battery === '4xAA' ? 'battery-4aa' : 'battery-holder-18650';
    parts.battery = { h: placeModel(root, batType, 0, plateY + 1.5, d.L * 0.24, Math.PI / 2), type: batType };
    const drvType = cfg.driver === 'tb6612' ? 'tb6612-driver' : cfg.driver === 'drv8833' ? 'drv8833-driver' : 'l298n-driver';
    const two = cfg.drive === 'mecanum';
    parts.drivers = (two ? [-d.W * 0.2, d.W * 0.2] : [0]).map((x) => ({ h: placeModel(root, drvType, x, plateY + 1.5, -d.L * 0.12), type: drvType }));
    const board = { uno: 'arduino-uno', esp32: 'esp32-devkit', pico: 'rpi-pico', rpi: 'rpi4' }[cfg.controller];
    parts.board = { h: placeModel(root, board, 0, plateY + 37.5, d.L * 0.14, Math.PI / 2), type: board };
  } else {
    // Professional shell: a rounded body in the class colour with a dark sensor band and lights.
    const body = new THREE.Mesh(new RoundedBoxGeometry(d.W * 0.96, d.H, d.L, 6, Math.min(16, d.H * 0.45)), new THREE.MeshPhysicalMaterial({ color: chassisColor, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.2 }));
    body.position.y = plateY + d.H / 2 - 4;
    root.add(body);
    const band = new THREE.Mesh(new RoundedBoxGeometry(d.W * 0.8, d.H * 0.32, 6, 2, 2), new THREE.MeshPhysicalMaterial({ color: 0x0c0d10, roughness: 0.08, clearcoat: 1 }));
    band.position.set(0, plateY + d.H * 0.55, -d.L / 2 - 1);
    root.add(band);
    for (const s of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(4.5, 24), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1d6, emissiveIntensity: 0.9 }));
      lamp.position.set(s * d.W * 0.3, plateY + d.H * 0.55, -d.L / 2 - 4.2);
      lamp.rotation.y = Math.PI;
      root.add(lamp);
    }
    const top = new THREE.Mesh(new RoundedBoxGeometry(d.W * 0.7, 4, d.L * 0.55, 3, 1.8), std(0x22252b, 0.6));
    top.position.set(0, plateY + d.H - 2, d.L * 0.05);
    root.add(top);
    if (cfg.style === 'mecanum' || cfg.style === 'racer') {
      // 2D lidar puck, typical of ROS research rovers and autonomous racers.
      const lidar = new THREE.Group();
      lidar.add(new THREE.Mesh(new THREE.CylinderGeometry(19, 21, 14, 32), std(0x17181b, 0.4)));
      const win = new THREE.Mesh(new THREE.CylinderGeometry(17.5, 17.5, 6, 32, 1, true), new THREE.MeshPhysicalMaterial({ color: 0x1e3a5f, roughness: 0.05, transmission: 0.3 }));
      win.position.y = 3;
      lidar.add(win);
      lidar.position.set(0, plateY + d.H + 7, -d.L * 0.12);
      root.add(lidar);
    }
  }

  // ---------- sensors (both modes: they are part of the configuration)
  const frontZ = -d.L / 2;
  if (cfg.line > 0) {
    if (cfg.line === 5) parts.line = [{ h: placeModel(root, 'line-5ch', 0, Math.max(4, d.R * 0.25), frontZ + 14, Math.PI), type: 'line-5ch' }];
    else parts.line = [-16, 0, 16].map((x) => ({ h: placeModel(root, 'line-tcrt5000', x, Math.max(4, d.R * 0.25), frontZ + 12, Math.PI, {}, 0.8), type: 'line-tcrt5000' }));
  }
  // Ultrasonic head: on a scan servo (micro servo standing on the deck, horn up, an acrylic bracket on the horn
  // holding the HC-SR04 upright, facing forward) or on a fixed bracket. The group turns with the servo.
  const deckTop = kit ? plateY + 37.5 : plateY + d.H - 4;
  if (cfg.sonar) {
    const z0 = frontZ + (kit ? 20 : 14);
    let pivotY = deckTop;
    if (cfg.scan) {
      const servo = new THREE.Group();
      servo.add(new THREE.Mesh(new RoundedBoxGeometry(12.5, 22.5, 23, 2, 1.2), std(0x2a6fdb, 0.5)));
      const ears = new THREE.Mesh(new THREE.BoxGeometry(12.5, 2.5, 32), std(0x2a6fdb, 0.5));
      ears.position.y = 4;
      servo.add(ears);
      const boss = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 5.8, 4, 24), std(0x2a6fdb, 0.5));
      boss.position.set(0, 13, -5.5);
      servo.add(boss);
      servo.position.set(0, deckTop + 11.25, z0 + 5.5);
      root.add(servo);
      parts.servoPin = new THREE.Vector3(5, deckTop + 4, z0 + 14);
      pivotY = deckTop + 25;
    } else {
      const post = new THREE.Mesh(new THREE.BoxGeometry(8, 14, 8), std(0x1d1e20, 0.6));
      post.position.set(0, deckTop + 7, z0);
      root.add(post);
      pivotY = deckTop + 14;
    }
    const scan = new THREE.Group();
    scan.position.set(0, pivotY, z0);
    if (cfg.scan) {
      const horn = new THREE.Mesh(new RoundedBoxGeometry(5, 2, 20, 2, 0.8), std(0xf4f4f4, 0.4));
      horn.position.y = 1;
      scan.add(horn);
    }
    const bracket = new THREE.Mesh(new RoundedBoxGeometry(46, 3, 12, 2, 1), new THREE.MeshStandardMaterial({ color: 0xd8e3ea, roughness: 0.2, transparent: true, opacity: 0.85 }));
    bracket.position.y = 3.5;
    scan.add(bracket);
    // The HC-SR04 model already stands upright with its transducers towards +z: turn it to face forward (−z).
    const sonar = placeModel(scan, 'hc-sr04', 0, 5, -2, Math.PI);
    parts.sonar = { h: sonar, type: 'hc-sr04' };
    root.add(scan);
    root.userData.scan = scan;
  }
  if (cfg.ir) {
    parts.ir = [-1, 1].map((sx) => {
      const m = placeModel(root, 'ir-obstacle', sx * (d.W / 2 - 18), plateY + 2, frontZ + 6, Math.PI + sx * 0.5, {}, 0.8);
      if (m) m.rotation.x = -0.25;
      return { h: m, type: 'ir-obstacle' };
    });
  }
  if (cfg.camera) {
    // Camera on its own mast at the front edge, above and ahead of the ultrasonic head, looking down the road.
    const mastH = cfg.sonar ? 66 : 40;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, mastH, 12), std(0x1d1e20, 0.5, 0.4));
    mast.position.set(cfg.sonar ? 30 : 0, deckTop + mastH / 2, frontZ + 14);
    root.add(mast);
    const cam = new THREE.Group();
    cam.add(new THREE.Mesh(new RoundedBoxGeometry(25, 24, 9, 2, 1.5), std(0x1f4f99, 0.5)));
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 6, 20).rotateX(Math.PI / 2), std(0x0d0e10, 0.1, 0.4));
    lens.position.z = -6;
    cam.add(lens);
    cam.position.set(cfg.sonar ? 30 : 0, deckTop + mastH + 8, frontZ + 4);
    cam.rotation.x = -0.5;   // ~29° down: the line ahead fills the picture
    root.add(cam);
    root.userData.camera = cam;
  }
  if (cfg.lidar) {
    // 360° LiDAR (RPLIDAR-class): base on brass standoffs above the deck, the spinning optical turret on top.
    const lid = new THREE.Group();
    const base = new THREE.Mesh(new RoundedBoxGeometry(70, 10, 98, 2, 2), std(0x1b1c1f, 0.6));
    base.position.y = 5;
    lid.add(base);
    for (const [sx, sz] of [[-28, -40], [28, -40], [-28, 40], [28, 40]]) { const st = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 14, 8), std(0xc9a227, 0.35, 0.8)); st.position.set(sx, -7, sz); lid.add(st); }
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(35, 35, 22, 40), std(0x2a2c30, 0.4, 0.2));
    turret.position.set(0, 21, 10);
    lid.add(turret);
    const window_ = new THREE.Mesh(new THREE.CylinderGeometry(35.4, 35.4, 8, 40, 1, true), std(0x101012, 0.05, 0.1));
    window_.position.set(0, 22, 10);
    lid.add(window_);
    lid.position.set(0, deckTop + 14, -6);
    lid.userData.spin = turret;
    root.add(lid);
    root.userData.lidar = lid;
  }
  if (kit && parts.board?.h) wire(root, cfg, parts);
  root.userData.wheels = wheels;
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}

type Placed = { h: THREE.Object3D | null; type: string };
interface Parts { board?: Placed; drivers?: Placed[]; battery?: Placed; line?: Placed[]; sonar?: Placed; ir?: Placed[]; servoPin?: THREE.Vector3 }

/** The kit's jumper wires: every signal from the board to its part (the same pin map as the docs), plus power. */
function wire(root: THREE.Object3D, cfg: CarCfg, parts: Parts) {
  const { pins } = carPins(cfg);
  const b = parts.board!;
  const from = (g: number | null) => (g === null ? null : pinAt(b.h, b.type, boardPin(cfg.controller, g)));
  let n = 0;
  const run = (a: THREE.Vector3 | null, z: THREE.Vector3 | null, color?: number) => {
    if (!a || !z) return;
    const c = color ?? SIGNAL[n++ % SIGNAL.length];
    const lift = Math.max(a.y, z.y) + 10 + (n % 4) * 2.5;
    const mid = a.clone().lerp(z, 0.5);
    root.add(jumper([a, new THREE.Vector3(a.x, lift, a.z), new THREE.Vector3(mid.x, lift + 4, mid.z), new THREE.Vector3(z.x, lift, z.z), z], c));
  };
  const drvPins = cfg.driver === 'l298n' ? [['ENA', 'IN1', 'IN2'], ['ENB', 'IN3', 'IN4']] : cfg.driver === 'tb6612' ? [['PWMA', 'AIN1', 'AIN2'], ['PWMB', 'BIN1', 'BIN2']] : [[null, 'ANI1', 'ANI2'], [null, 'BNI1', 'BNI2']];
  pins.motors.forEach((m, i) => {
    const drv = parts.drivers?.[Math.floor(i / 2)];
    if (!drv) return;
    const [en, a, bb] = drvPins[i % 2];
    if (en) run(from(m.en), pinAt(drv.h, drv.type, en));
    run(from(m.a), pinAt(drv.h, drv.type, a!));
    run(from(m.b), pinAt(drv.h, drv.type, bb!));
  });
  if (parts.line?.length === 1) pins.line.forEach((g, i) => run(from(g), pinAt(parts.line![0].h, 'line-5ch', `OUT${i + 1}`)));
  else parts.line?.forEach((l, i) => run(from(pins.line[i]), pinAt(l.h, l.type, 'DO')));
  if (parts.sonar) { run(from(pins.trig), pinAt(parts.sonar.h, 'hc-sr04', 'TRIG')); run(from(pins.echo), pinAt(parts.sonar.h, 'hc-sr04', 'ECHO')); }
  if (parts.servoPin && pins.scan !== null) run(from(pins.scan), parts.servoPin, 0xf07c1a);
  parts.ir?.forEach((m, i) => run(from(i ? pins.irR : pins.irL), pinAt(m.h, 'ir-obstacle', 'OUT')));
  // Power: battery to the driver's motor supply, driver ground to the board ground (common ground).
  const drv = parts.drivers?.[0];
  if (drv && parts.battery?.h) {
    const vm = cfg.driver === 'l298n' ? '12V' : cfg.driver === 'tb6612' ? 'VM' : 'VCC';
    const plus = parts.battery.type === 'battery-4aa' ? '+' : 'BP', minus = parts.battery.type === 'battery-4aa' ? '-' : 'BM';
    run(pinAt(parts.battery.h, parts.battery.type, plus), pinAt(drv.h, drv.type, vm), 0xd42a2a);
    run(pinAt(parts.battery.h, parts.battery.type, minus), pinAt(drv.h, drv.type, 'GND'), 0x1e1e20);
    run(pinAt(drv.h, drv.type, 'GND'), pinAt(b.h, b.type, 'GND'), 0x1e1e20);
  }
}
