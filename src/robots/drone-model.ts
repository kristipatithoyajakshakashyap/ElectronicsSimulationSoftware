// 3D model of the prebuilt drone (millimetres, forward = −z, up = +y). Kit: open frame with the arms, motors,
// ESCs on the arms, the flight-controller board and sensors on the centre plate, the battery strapped
// underneath and the ESC signal wires. Professional: a covered body with arms, landing gear and a gimbal
// camera (folding / ducted / industrial / agricultural by class).
// userData: props (one group per motor, spun by the simulation; userData.blur = the spinning disc) and camera.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { placeModel, std } from './common.ts';
import { motorLayout, type DroneCfg, type DroneDims } from './drone.ts';

const BOARD = { uno: 'arduino-nano', esp32: 'esp32-devkit', pico: 'rpi-pico', rpi: 'rpi4' } as const;

function prop(radius: number, blades: number, spin: number, color: number) {
  const g = new THREE.Group();
  const bladeMat = std(color, 0.45);
  for (let b = 0; b < blades; b++) {
    const shape = new THREE.Shape();
    const w = radius * 0.12;
    shape.moveTo(0, -w * 0.4);
    shape.quadraticCurveTo(radius * 0.5, -w * 1.1, radius, -w * 0.25);
    shape.lineTo(radius, w * 0.25);
    shape.quadraticCurveTo(radius * 0.5, w * 0.6, 0, w * 0.4);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.8, radius * 0.012), bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, bladeMat);
    m.rotation.y = (b * 2 * Math.PI) / blades;
    m.rotation.x = spin * 0.12;   // blade pitch
    g.add(m);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.07, radius * 0.07, radius * 0.06, 16), std(0x222222, 0.3, 0.6));
  g.add(hub);
  const blur = new THREE.Mesh(new THREE.CircleGeometry(radius, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9aa4ad, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  blur.position.y = 1;
  g.add(blur);
  g.userData.blur = blur;
  return g;
}

export function buildDrone(cfg: DroneCfg, d: DroneDims) {
  const root = new THREE.Group();
  const R = d.R * 1000;                       // centre to motor (mm)
  const pr = (d.prop * 25.4) / 2;             // prop radius (mm)
  const kit = cfg.mode === 'kit';
  const s = R / 225;                          // scale relative to a 450 mm frame
  const lay = motorLayout(cfg.rotors);
  const bodyMat = kit ? std(cfg.color, 0.5) : new THREE.MeshPhysicalMaterial({ color: cfg.color, roughness: 0.4, clearcoat: 0.6 });
  const carbon = std(0x1b1d20, 0.45, 0.2);
  const armMat = cfg.style === 'fpv5' ? carbon : kit ? std(cfg.color, 0.5) : bodyMat;
  const gearH = Math.max(18, (kit ? 60 : 45) * s);   // landing-gear height
  const deckY = gearH;
  const props: THREE.Object3D[] = [];

  // ---------- centre: plates (kit) or shell (pro)
  if (kit) {
    for (const [y, th] of [[deckY, 2], [deckY + 28 * s, 2]] as const) {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.36, R * 0.36, th, cfg.rotors * 2), cfg.style === 'fpv5' ? carbon : std(0xeeeeee, 0.6));
      plate.position.y = y;
      root.add(plate);
    }
    // Standoffs, flight controller, IMU + barometer, battery under the frame.
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const so = new THREE.Mesh(new THREE.CylinderGeometry(1.6 * s + 0.6, 1.6 * s + 0.6, 28 * s, 8), std(0xc0a040, 0.3, 0.8));
      so.position.set(Math.sin(a) * R * 0.22, deckY + 14 * s, Math.cos(a) * R * 0.22);
      root.add(so);
    }
    const sc = Math.min(1, (R * 0.5) / 70);
    placeModel(root, BOARD[cfg.controller], 0, deckY + 30 * s, 0, 0, {}, sc);
    placeModel(root, 'mpu6050', -R * 0.18, deckY + 2, R * 0.12, 0, {}, Math.min(1, s * 1.2));
    placeModel(root, 'bmp280', R * 0.18, deckY + 2, R * 0.12, 0, {}, Math.min(1, s * 1.2));
    const bat = new THREE.Mesh(new RoundedBoxGeometry(R * 0.32, 26 * s + 6, R * 0.62, 3, 3), std(0x2b4c7e, 0.5));
    bat.position.set(0, deckY - 13 * s - 4, 0);
    root.add(bat);
    const label = new THREE.Mesh(new THREE.BoxGeometry(R * 0.33, 8 * s + 2, R * 0.3), std(0xf1c40f, 0.6));
    label.position.copy(bat.position);
    root.add(label);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(R * 0.36, 27 * s + 7, 10 * s + 2), std(0x111111, 0.8));
    strap.position.copy(bat.position);
    root.add(strap);
  } else {
    // Body: a long, low fuselage (foldable), a square sealed hub (enterprise), a round hub (others).
    const shell = cfg.style === 'foldable'
      ? new THREE.Mesh(new RoundedBoxGeometry(R * 0.46, R * 0.3, R * 1.05, 6, R * 0.1), bodyMat)
      : cfg.style === 'enterprise'
        ? new THREE.Mesh(new RoundedBoxGeometry(R * 0.55, R * 0.22, R * 0.62, 5, R * 0.06), bodyMat)
        : new THREE.Mesh(new THREE.SphereGeometry(R * 0.38, 40, 24), bodyMat);
    if (cfg.style !== 'foldable' && cfg.style !== 'enterprise') shell.scale.set(cfg.style === 'agri6' ? 1 : 0.8, 0.42, 1.25);
    shell.position.y = deckY + R * 0.12;
    root.add(shell);
    if (cfg.style === 'foldable') {
      // Obstacle-sensing camera pairs at the nose and tail, and a battery seam on top.
      for (const zz of [-1, 1]) for (const xx of [-1, 1]) {
        const eye = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.022, R * 0.022, 3, 16).rotateX(Math.PI / 2), std(0x0b0c0e, 0.1, 0.5));
        eye.position.set(xx * R * 0.09, deckY + R * 0.16, zz * R * 0.53);
        root.add(eye);
      }
      const seam = new THREE.Mesh(new THREE.BoxGeometry(R * 0.4, 1.2, R * 0.55), std(0x1b1d20, 0.6));
      seam.position.set(0, deckY + R * 0.27, R * 0.12);
      root.add(seam);
    }
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(R * 0.2, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), std(0x111418, 0.15, 0.3));
    canopy.scale.set(1, 0.5, 1.2);
    canopy.position.set(0, deckY + R * 0.26, -R * 0.08);
    root.add(canopy);
    const led = new THREE.Mesh(new THREE.BoxGeometry(R * 0.12, 2, 3), new THREE.MeshStandardMaterial({ color: 0x00ff88, emissive: 0x00ff88, emissiveIntensity: 0.8 }));
    led.position.set(0, deckY + R * 0.1, R * 0.47);
    root.add(led);
    if (cfg.style === 'agri6') {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.2, R * 0.16, R * 0.35, 32), std(0xf5f6fa, 0.4));
      tank.position.y = deckY - R * 0.12;
      root.add(tank);
      for (const side of [-1, 1]) {
        const boom = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, R * 1.6, 12).rotateZ(Math.PI / 2), carbon);
        boom.position.set(0, deckY - R * 0.25, side * R * 0.3);
        root.add(boom);
      }
    }
  }

  // ---------- arms, motors, ESCs, props
  const armW = Math.max(6, 22 * s), armT = Math.max(3, 10 * s);
  const motorR = Math.max(5, 14 * Math.sqrt(s * (d.prop / 10)) + 2), motorH = motorR * 1.1;
  lay.forEach((m, i) => {
    const x = m.x * R, z = -m.y * R;
    const ang = Math.atan2(x, z);
    const folding = cfg.style === 'foldable' || cfg.style === 'enterprise';
    if (folding) {
      // A folding arm: hinged at the body corner, front arms above the rear ones (so they fold over each other).
      const front = m.y > 0;
      const hinge = new THREE.Vector3(Math.sign(x) * R * (cfg.style === 'foldable' ? 0.2 : 0.26), deckY + R * (front ? 0.17 : 0.07), Math.sign(z) * R * (cfg.style === 'foldable' ? 0.36 : 0.27));
      const tip = new THREE.Vector3(x, deckY + R * (front ? 0.13 : 0.05), z);
      const len = hinge.distanceTo(tip);
      const arm = new THREE.Mesh(cfg.style === 'enterprise' ? new THREE.CylinderGeometry(armW * 0.42, armW * 0.42, len, 20) : new RoundedBoxGeometry(armW * 0.9, armT * 1.3, len, 3, 2).rotateX(Math.PI / 2), cfg.style === 'enterprise' ? carbon : bodyMat);
      arm.position.copy(hinge).add(tip).multiplyScalar(0.5);
      arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, cfg.style === 'enterprise' ? 1 : 0, cfg.style === 'enterprise' ? 0 : 1), tip.clone().sub(hinge).normalize());
      root.add(arm);
      const pivot = new THREE.Mesh(new THREE.CylinderGeometry(armW * 0.55, armW * 0.55, armT * 1.6, 18), std(0x2d3436, 0.4, 0.4));
      pivot.position.copy(hinge);
      root.add(pivot);
      // Small foot under each motor (the legs of a foldable drone are under its arms).
      if (cfg.style === 'foldable') {
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(armW * 0.25, armW * 0.35, tip.y - 2, 12), bodyMat);
        foot.position.set(x * 0.92, (tip.y - 2) / 2, z * 0.92);
        root.add(foot);
      }
    } else {
      const arm = new THREE.Mesh(kit ? new RoundedBoxGeometry(armW, armT, R * 0.86, 2, 1.2) : new THREE.CylinderGeometry(armW * 0.38, armW * 0.5, R * 0.9, 16).rotateX(Math.PI / 2), armMat);
      arm.position.set(x * 0.55, deckY + 4 + (kit ? 0 : R * 0.05), z * 0.55);
      arm.rotation.y = ang;
      root.add(arm);
    }
    // Motor (bell + stator) and its mount.
    const my = cfg.style === 'foldable' || cfg.style === 'enterprise' ? deckY + R * (m.y > 0 ? 0.13 : 0.05) + armT * 0.6 : deckY + 4 + armT / 2;
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(motorR, motorR, motorH, 28), std(i % 2 ? 0x3d4148 : 0x8a8f96, 0.35, 0.8));
    bell.position.set(x, my + motorH / 2, z);
    root.add(bell);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(motorR * 0.98, motorR * 0.08, 6, 28).rotateX(Math.PI / 2), std(m.spin > 0 ? 0xd63031 : 0x0984e3, 0.4));
    ring.position.set(x, my + motorH * 0.85, z);
    root.add(ring);
    if (kit) {
      const esc = new THREE.Mesh(new RoundedBoxGeometry(armW * 0.9, 6 * s + 2, R * 0.2, 2, 1), std(0x1e3799, 0.5));
      esc.position.set(x * 0.6, deckY + 4 + armT / 2 + 3 * s + 1, z * 0.6);
      esc.rotation.y = ang;
      root.add(esc);
      // ESC signal wire back to the board (white / black twisted pair).
      const pts = [new THREE.Vector3(x * 0.5, deckY + armT + 6 * s, z * 0.5), new THREE.Vector3(x * 0.25, deckY + 22 * s, z * 0.25), new THREE.Vector3(x * 0.06, deckY + 32 * s, z * 0.06)];
      for (const [k, c] of [[0, 0xf5f6fa], [1, 0x222222]] as const) {
        const w = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => p.clone().add(new THREE.Vector3(k * 1.2, 0, 0)))), 16, 0.6 + 0.4 * s, 6), std(c, 0.6));
        root.add(w);
      }
    }
    const p = prop(pr, cfg.style === 'fpv5' || cfg.style === 'whoop' ? 3 : 2, m.spin, cfg.style === 'fpv5' ? 0xe84393 : kit ? 0x2d3436 : 0x3d3d3d);
    p.position.set(x, my + motorH + 2, z);
    root.add(p);
    props.push(p);
    if (cfg.style === 'whoop') {
      const duct = new THREE.Mesh(new THREE.TorusGeometry(pr * 1.08, pr * 0.1, 10, 40).rotateX(Math.PI / 2), std(0x2d3436, 0.5));
      duct.scale.y = 2.4;
      duct.position.set(x, my + motorH, z);
      root.add(duct);
    }
    if (cfg.style === 'agri6') {
      const noz = new THREE.Mesh(new THREE.ConeGeometry(10, 26, 12), std(0x2d3436, 0.5));
      noz.position.set(x, deckY - 10, z);
      root.add(noz);
    }
  });

  // ---------- landing gear
  const legMat = kit ? std(0xeeeeee, 0.5) : bodyMat;
  if (cfg.style === 'foldable') {
    /* feet under the motors (above) */
  } else if (cfg.style === 'fpv5' || cfg.style === 'whoop') {
    for (const m of lay) { const pad = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, gearH, 10), std(0x111111, 0.8)); pad.position.set(m.x * R * 0.9, gearH / 2, -m.y * R * 0.9); root.add(pad); }
  } else {
    for (const side of [-1, 1]) {
      const skid = new THREE.Mesh(new THREE.CylinderGeometry(3 * s + 1, 3 * s + 1, R * 0.9, 12).rotateX(Math.PI / 2), legMat);
      skid.position.set(side * R * 0.32, 3 * s + 1, 0);
      root.add(skid);
      for (const fz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(2.5 * s + 1, 2.5 * s + 1, gearH, 10), legMat);
        leg.position.set(side * R * 0.27, gearH / 2, fz * R * 0.25);
        leg.rotation.z = side * 0.18;
        root.add(leg);
      }
    }
  }

  // ---------- class details
  if (cfg.style === 'fpv5') {
    // Action camera on the top plate, tilted up 30°, held by a TPU mount; antenna tube at the back.
    const ac = new THREE.Mesh(new RoundedBoxGeometry(R * 0.38, R * 0.3, R * 0.22, 3, 3), std(0x15171a, 0.4));
    ac.position.set(0, deckY + 28 * s + R * 0.2, -R * 0.05);
    ac.rotation.x = 0.52;
    root.add(ac);
    const lensA = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.07, R * 0.07, 4, 20).rotateX(Math.PI / 2), std(0x0a0a0a, 0.1, 0.5));
    lensA.position.set(0, deckY + 28 * s + R * 0.25, -R * 0.17);
    lensA.rotation.x = 0.52;
    root.add(lensA);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, R * 0.5, 8), std(0xe84393, 0.5));
    ant.position.set(0, deckY + 28 * s + R * 0.2, R * 0.42);
    ant.rotation.x = -0.6;
    root.add(ant);
  }
  if (cfg.style === 'enterprise' && cfg.gps) {
    // Dual RTK GNSS antennas on masts (heading from two antennas).
    for (const side of [-1, 1]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, R * 0.35, 10), carbon);
      mast.position.set(side * R * 0.2, deckY + R * 0.32, 0);
      root.add(mast);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.08, R * 0.08, 8, 24), std(0xf5f6fa, 0.4));
      disc.position.set(side * R * 0.2, deckY + R * 0.5, 0);
      root.add(disc);
    }
  }

  // ---------- GPS mast, camera
  if (cfg.gps && cfg.style !== 'enterprise') {
    const mastH = kit ? 70 * s + 20 : R * 0.15;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, mastH, 8), carbon);
    mast.position.set(0, deckY + 30 * s + mastH / 2, R * 0.15);
    root.add(mast);
    const puck = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.12, R * 0.12, 10 * s + 3, 28), std(0x2d3436, 0.4));
    puck.position.set(0, deckY + 30 * s + mastH, R * 0.15);
    root.add(puck);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(R * 0.04, R * 0.08, 3).rotateX(-Math.PI / 2), std(0xf5f6fa, 0.4));
    arrow.position.set(0, deckY + 30 * s + mastH + 6 * s + 2, R * 0.13);
    root.add(arrow);
  }
  if (cfg.camera !== 'off') {
    const cam = new THREE.Group();
    const camS = Math.max(0.6, s);
    const housing = new THREE.Mesh(new RoundedBoxGeometry(28 * camS, 22 * camS, 24 * camS, 3, 3), std(0x1e272e, 0.4));
    cam.add(housing);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(7 * camS, 8 * camS, 8 * camS, 24).rotateX(Math.PI / 2), std(0x0a0a0a, 0.1, 0.5));
    lens.position.z = -14 * camS;
    cam.add(lens);
    const glass = new THREE.Mesh(new THREE.CircleGeometry(5.5 * camS, 24), new THREE.MeshPhysicalMaterial({ color: 0x224466, roughness: 0.05, metalness: 0.3, clearcoat: 1 }));
    glass.position.z = -18.1 * camS;
    glass.rotation.y = Math.PI;
    cam.add(glass);
    const eye = new THREE.Object3D();
    eye.position.z = -19 * camS;
    cam.add(eye);
    if (cfg.camera === 'down') {
      cam.position.set(0, deckY - (kit ? 30 * s + 10 : R * 0.1), -R * 0.12);
      cam.rotation.x = -Math.PI / 2;    // lens straight down
    } else {
      cam.position.set(0, deckY + (kit ? 6 : -R * 0.02), -R * (kit ? 0.42 : 0.5));
      cam.rotation.x = cfg.style === 'fpv5' ? 0.45 : -0.18;   // FPV cameras tilt up (the quad flies nose-down); a gimbal rests slightly down
    }
    root.add(cam);
    root.userData.camera = eye;
  }
  root.userData.props = props;
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh && o !== (o.parent?.userData.blur)) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}
