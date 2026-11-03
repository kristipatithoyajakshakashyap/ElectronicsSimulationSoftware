// Frames: what a robot is built on. Parts dropped onto a frame's deck stand on it and move with it
// (world.mountOf); in the Play area a frame with its mounted parts becomes a robot.
// - Drone frame (4 / 5 / 6 arms, 450 mm class): centre plate for the flight controller and sensors, motor pads
//   at the arm ends (an A2212 motor dropped on a pad is mounted there), and the power-distribution pads.
// - Propeller (10 × 4.5″, CW or CCW): drops onto a motor's shaft.
// The car chassis kits (2WD / 4WD) and the robot-arm frame are listed in this section too.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { PartDef, Pin, Deck } from '../../types.ts';

const std = (color: number, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const term = (id: string, label: string, x: number, y: number, z: number): Pin => ({ id, label, x, y, z, kind: 'terminal' });

/** Drone frame geometry (mm). */
export const DRONE_FRAME = { R: 225, gear: 55, plate: 57, armTop: 65, pad: 68, top: 87 };
export const frameArms = (props?: Record<string, any>) => ([4, 5, 6].includes(Number(props?.arms)) ? Number(props?.arms) : 4);
/** Arm i at azimuth π/n + 2πi/n clockwise from forward (−z): motor 1 front-right, then clockwise. */
export const armAt = (n: number, i: number) => { const a = Math.PI / n + (2 * Math.PI * i) / n; return { x: Math.sin(a) * DRONE_FRAME.R, z: -Math.cos(a) * DRONE_FRAME.R }; };

const droneFrame = {
  type: 'frame-drone', name: 'Drone frame 450 mm (4 / 5 / 6 arms)', category: 'Frames', simulated: true, leaded: false,
  description: 'Glass-fibre multirotor frame with a power-distribution bottom plate. Drop an A2212 motor on each motor pad, a propeller on each motor, the ESCs, battery, IMU, barometer and the flight-controller board on the centre plate, wire them, then fly it in the Play area. Arms: 4 (quad X), 5 or 6 (hexa) in Properties.',
  aliases: ['drone frame', 'quadcopter frame', 'hexacopter frame', 'f450', 'f550', 'multirotor frame', 'frame'],
  defaults: { arms: 4 },
  modelProps: ['arms'],
  inspector: [{ key: 'arms', label: 'Arms (motors)', type: 'select', static: true, options: [{ value: 4, label: '4 — quadcopter' }, { value: 5, label: '5 — pentacopter' }, { value: 6, label: '6 — hexacopter' }] }],
  // Power-distribution pads on the bottom plate: battery in, one +/− pair out per ESC.
  pins: (props: Record<string, any>) => {
    const n = frameArms(props), F = DRONE_FRAME;
    const out: Pin[] = [term('BAT+', 'Battery + (XT60)', -10, F.plate + 1, 62), term('BAT-', 'Battery − (XT60)', 10, F.plate + 1, 62)];
    for (let i = 0; i < n; i++) {
      const a = armAt(n, i), k = 0.3;
      out.push(term(`M${i + 1}+`, `ESC ${i + 1} power +`, a.x * k - 4, F.plate + 1, a.z * k), term(`M${i + 1}-`, `ESC ${i + 1} power −`, a.x * k + 4, F.plate + 1, a.z * k));
    }
    return out;
  },
  sim(ctx: any) {
    const n = frameArms(ctx.props);
    for (let i = 1; i <= n; i++) {
      ctx.add({ type: 'R', a: ctx.n('BAT+'), b: ctx.n(`M${i}+`), r: 0.002 }, `p${i}`);
      ctx.add({ type: 'R', a: ctx.n('BAT-'), b: ctx.n(`M${i}-`), r: 0.002 }, `n${i}`);
    }
  },
  decks: (props: Record<string, any>): Deck[] => {
    const n = frameArms(props), F = DRONE_FRAME;
    const pads = Array.from({ length: n }, (_, i) => { const a = armAt(n, i); return { x0: a.x - 18, x1: a.x + 18, z0: a.z - 18, z1: a.z + 18, y: F.pad, kind: 'motor', index: i }; });
    // Middle of each arm: an ESC (or a sensor) strapped there rides on the arm.
    const arms = Array.from({ length: n }, (_, i) => { const a = armAt(n, i); return { x0: a.x * 0.55 - 20, x1: a.x * 0.55 + 20, z0: a.z * 0.55 - 20, z1: a.z * 0.55 + 20, y: F.armTop + 0.5, kind: 'arm', index: i }; });
    return [{ x0: -58, x1: 58, z0: -58, z1: 58, y: F.top, kind: 'plate', index: -1 }, ...pads, ...arms];
  },
  summary: (props: Record<string, any>) => `Drone frame, ${frameArms(props)} arms`,
  specs: (props: Record<string, any>) => ({ Arms: `${frameArms(props)}`, 'Motor to motor': '450 mm', 'Motor mount': '16 / 19 mm (2212 class)', Weight: '280 g', Props: 'up to 10″' }),
  build(props: Record<string, any>) {
    const g = new THREE.Group();
    const n = frameArms(props), F = DRONE_FRAME;
    const glass = std(0xf2f2f2, 0.55), red = std(0xd63031, 0.5), dark = std(0x1d1e20, 0.5);
    const plate = (y: number, r: number, mat: THREE.Material) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 2, n * 2), mat); m.position.y = y; g.add(m); };
    plate(F.plate - 1, 78, std(0x2d7d46, 0.5));   // bottom plate = power board (green PCB)
    plate(F.top - 1, 70, glass);
    for (let i = 0; i < n; i++) {
      const a = armAt(n, i), ang = Math.atan2(a.x, a.z);
      const arm = new THREE.Mesh(new RoundedBoxGeometry(24, 8, F.R * 0.82, 2, 1.5), i < n / 2 && n % 2 === 0 ? red : glass);
      arm.position.set(a.x * 0.55, F.plate + 4, a.z * 0.55);
      arm.rotation.y = ang;
      g.add(arm);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(17, 17, 3, 24), i < n / 2 && n % 2 === 0 ? red : glass);
      pad.position.set(a.x, F.armTop + 1.5, a.z);
      g.add(pad);
      for (let h = 0; h < 4; h++) {
        const hole = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 3.2, 10), dark);
        hole.position.set(a.x + Math.cos((h * Math.PI) / 2) * 9.5, F.armTop + 1.5, a.z + Math.sin((h * Math.PI) / 2) * 9.5);
        g.add(hole);
      }
      // Copper pads for the ESC power leads.
      for (const [dx, c] of [[-4, 0xd4a03a], [4, 0x9a9a9a]] as const) {
        const cu = new THREE.Mesh(new THREE.BoxGeometry(5, 0.4, 6), std(c, 0.3, 0.9));
        cu.position.set(a.x * 0.3 + dx, F.plate + 0.2, a.z * 0.3);
        g.add(cu);
      }
      // Arm stands between the plates.
      const so = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, F.top - F.plate - 2, 10), std(0xc9a24a, 0.3, 0.9));
      so.position.set(a.x * 0.22, (F.top + F.plate) / 2 - 1, a.z * 0.22);
      g.add(so);
    }
    // XT60 battery lead.
    const xt = new THREE.Mesh(new RoundedBoxGeometry(16, 8, 8, 2, 1), std(0xf1c40f, 0.5));
    xt.position.set(0, F.plate + 4, 70);
    g.add(xt);
    // Landing legs.
    for (const [x, z] of [[-60, -60], [60, -60], [-60, 60], [60, 60]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 4.5, F.gear, 10), glass);
      leg.position.set(x, F.gear / 2, z);
      g.add(leg);
    }
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  },
};

const propeller = {
  type: 'propeller', name: 'Propeller 10 × 4.5″ (CW / CCW)', category: 'Frames', simulated: true, leaded: false,
  description: 'Two-blade 10-inch propeller. Drop it on a brushless motor\'s shaft. Half the props of a drone spin clockwise (CW, marked R) and half counter-clockwise: match each prop to its motor\'s spin, or the drone yaws out of control.',
  aliases: ['propeller', 'prop', '1045', 'rotor blade'],
  defaults: { dir: 'cw', size: 10 },
  modelProps: ['dir', 'size'],
  inspector: [
    { key: 'dir', label: 'Spin', type: 'select', static: true, options: [{ value: 'cw', label: 'Clockwise (CW, "R")' }, { value: 'ccw', label: 'Counter-clockwise (CCW)' }] },
    { key: 'size', label: 'Size', type: 'select', static: true, options: [{ value: 5, label: '5″' }, { value: 8, label: '8″' }, { value: 10, label: '10″' }] },
  ],
  pins: () => [] as Pin[],
  summary: (props: Record<string, any>) => `${props.size || 10}″ prop ${props.dir === 'ccw' ? 'CCW' : 'CW'}`,
  build(props: Record<string, any>) {
    const g = new THREE.Group();
    const r = ((Number(props.size) || 10) * 25.4) / 2, s = props.dir === 'ccw' ? -1 : 1;
    const mat = std(props.dir === 'ccw' ? 0x2d3436 : 0xe17055, 0.45);
    for (const b of [0, 1]) {
      const shape = new THREE.Shape();
      const w = r * 0.12;
      shape.moveTo(0, -w * 0.4); shape.quadraticCurveTo(r * 0.5, -w * 1.1, r, -w * 0.25); shape.lineTo(r, w * 0.25); shape.quadraticCurveTo(r * 0.5, w * 0.6, 0, w * 0.4);
      const m = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: false }).rotateX(-Math.PI / 2), mat);
      m.rotation.y = b * Math.PI;
      m.rotation.x = s * 0.12;
      g.add(m);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 6, 20), mat);
    hub.position.y = 1;
    g.add(hub);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    return g;
  },
};

export const FRAMES = [droneFrame, propeller] as unknown as PartDef[];
