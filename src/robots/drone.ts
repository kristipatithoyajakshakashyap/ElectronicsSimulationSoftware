// Prebuilt drone: one configurable part (Properties: class, kit / professional, rotors 4 / 5 / 6, camera, GPS,
// controller board). The board inside is the flight controller: it reads the IMU (MPU-6050) and barometer
// (BMP280) on I2C and drives one ESC per motor with servo-style pulses (1000–2000 µs). On a Raspberry Pi the
// Pi is a companion computer: Python talks to the drone's built-in flight firmware (DroneKit-style API, or the
// beginner Drone class), or C++ flies it straight from the pins.
// In the Play area each rotor makes thrust ∝ throttle² at its arm, its spin makes yaw torque, and the motors
// lag their commands like real ones.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { CONTROLLERS, PinAlloc, pulseUs, COMPARE_NOTE, type ControllerId } from './common.ts';
import { buildDrone } from './drone-model.ts';
import { registerRobotProvider, type PlayCtx, type PlayRobot, type Spawn } from '../play/robots.ts';
import { registerBenchDocs } from '../docs/registry.ts';
import { partDef } from '../parts/registry.ts';
import { nodeKey } from '../circuit/netlist.ts';
import { frameArms, DRONE_FRAME } from '../parts/catalog/frames.ts';
import { droneStarter } from './drone-code.ts';
import { droneDoc } from './drone-docs.ts';

export type DroneStyle = 'kit450' | 'fpv5' | 'whoop' | 'foldable' | 'enterprise' | 'agri6';
export interface DroneCfg {
  mode: 'kit' | 'pro'; style: DroneStyle; rotors: 4 | 5 | 6; camera: 'off' | 'front' | 'down'; gps: boolean;
  color: string; controller: ControllerId;
  /** Starter program: the automatic mission, or follow a line on the floor with the downward camera. */
  program: 'mission' | 'line' | 'square';
}
/** R: centre-to-motor (m); mass (kg); tw: thrust-to-weight; prop (inch); kv; cells (LiPo S); tau: motor lag (s). */
export interface DroneDims { R: number; mass: number; tw: number; prop: number; motor: string; kv: number; cells: number; mah: number; tau: number; yawK: number }

export const DRONE_CLASSES: Record<DroneStyle, { label: string; rotors: 4 | 5 | 6; mode: 'kit' | 'pro'; color: string; dims: DroneDims; compare: string; blurb: string; gps: boolean }> = {
  kit450: { label: 'Quadcopter kit 450 mm (F450 class)', rotors: 4, mode: 'kit', color: '#e74c3c', gps: false, compare: 'the classic 450 mm glass-fibre frame kits (DJI F450 / F550 class)',
    blurb: 'The standard learning quad: a 450 mm frame with a power-distribution board in the centre plate, 2212 920 KV motors, 10-inch props and a 3S LiPo.',
    dims: { R: 0.225, mass: 1.2, tw: 2.2, prop: 10, motor: '2212 920 KV', kv: 920, cells: 3, mah: 2200, tau: 0.035, yawK: 0.016 } },
  fpv5: { label: '5-inch FPV racer', rotors: 4, mode: 'kit', color: '#2d3436', gps: false, compare: 'freestyle / racing 5-inch quads (iFlight Nazgul, GEPRC Mark, TBS Source One class)',
    blurb: 'A 220 mm carbon frame with 2207 motors, 5-inch tri-blade props and a 4S/6S battery: very light, very powerful (thrust-to-weight about 5).',
    dims: { R: 0.11, mass: 0.65, tw: 5, prop: 5, motor: '2207 1950 KV', kv: 1950, cells: 6, mah: 1100, tau: 0.018, yawK: 0.01 } },
  whoop: { label: 'Cinewhoop 3-inch (ducted)', rotors: 4, mode: 'pro', color: '#0984e3', gps: false, compare: 'ducted cinewhoops (DJI Avata, BetaFPV Pavo, GEPRC CineLog class)',
    blurb: 'Small ducted props for safe indoor flying close to people and objects; carries a stabilised camera.',
    dims: { R: 0.07, mass: 0.4, tw: 3, prop: 3, motor: '1404 3800 KV', kv: 3800, cells: 4, mah: 850, tau: 0.02, yawK: 0.008 } },
  foldable: { label: 'Consumer foldable camera drone', rotors: 4, mode: 'pro', color: '#636e72', gps: true, compare: 'foldable consumer camera drones (DJI Mavic / Air, Autel EVO, Potensic Atom class)',
    blurb: 'Folding arms, a 3-axis gimbal camera, GPS position hold and obstacle sensors, flown by built-in flight firmware.',
    dims: { R: 0.17, mass: 0.9, tw: 2.2, prop: 8, motor: '2005 1400 KV', kv: 1400, cells: 4, mah: 3850, tau: 0.03, yawK: 0.014 } },
  enterprise: { label: 'Enterprise inspection quad', rotors: 4, mode: 'pro', color: '#2d3436', gps: true, compare: 'enterprise / industrial quads (DJI Matrice 350, Skydio X10, Freefly Astro class)',
    blurb: 'A large weather-sealed quad for inspection and mapping: 21-inch props, dual batteries, RTK GPS and payload mounts.',
    dims: { R: 0.4, mass: 6, tw: 2, prop: 21, motor: '6010 170 KV', kv: 170, cells: 12, mah: 5880, tau: 0.06, yawK: 0.035 } },
  agri6: { label: 'Agricultural spray hexacopter', rotors: 6, mode: 'pro', color: '#00b894', gps: true, compare: 'agricultural spray drones (DJI Agras, XAG P-series, Hylio AG class)',
    blurb: 'Six large rotors carry a spray tank and booms over fields on a GPS route; with six motors it can lose one and still land.',
    dims: { R: 0.75, mass: 25, tw: 1.9, prop: 30, motor: '8120 100 KV', kv: 100, cells: 14, mah: 20000, tau: 0.08, yawK: 0.06 } },
};

export function droneCfg(props: Record<string, any> = {}, controller: ControllerId): DroneCfg {
  const style = (DRONE_CLASSES[props.style as DroneStyle] ? props.style : 'kit450') as DroneStyle;
  const cls = DRONE_CLASSES[style];
  const rotors = [4, 5, 6].includes(Number(props.rotors)) ? Number(props.rotors) as 4 | 5 | 6 : cls.rotors;
  return {
    mode: props.mode === 'pro' || props.mode === 'kit' ? props.mode : cls.mode, style, rotors,
    camera: props.camera === 'front' || props.camera === 'down' ? props.camera : props.camera === true ? 'front' : 'off',
    gps: props.gps === undefined || props.gps === 'auto' ? cls.gps : props.gps === true || props.gps === 'on',
    program: props.program === 'line' ? 'line' : props.program === 'square' ? 'square' : 'mission', color: props.color || cls.color, controller,
  };
}
export const droneDims = (cfg: DroneCfg) => DRONE_CLASSES[cfg.style].dims;
/** The line-following program needs the downward camera. */
export const droneLine = (cfg: DroneCfg) => cfg.program === 'line' && cfg.camera === 'down';

/** Motor layout: unit position (x right, y forward) and spin (+1 = clockwise seen from above). Motor 1 is front-right, then clockwise. */
export function motorLayout(n: number) {
  return Array.from({ length: n }, (_, i) => {
    const a = Math.PI / n + (2 * Math.PI * i) / n;   // clockwise from forward
    return { x: Math.sin(a), y: Math.cos(a), spin: i % 2 === 0 ? 1 : -1, name: motorName(a) };
  });
}
function motorName(a: number) {
  const d = ((a * 180) / Math.PI + 360) % 360;
  const fb = d < 67.5 || d > 292.5 ? 'front' : d > 112.5 && d < 247.5 ? 'rear' : '';
  const lr = d > 22.5 && d < 157.5 ? 'right' : d > 202.5 && d < 337.5 ? 'left' : '';
  return [fb, lr].filter(Boolean).join('-') || 'front';
}

/**
 * Motor mixer: how much of the throttle, roll, pitch and yaw commands each motor gets. It is the pseudo-inverse
 * of what each motor does (thrust 1, roll −x, pitch +y, yaw −spin), so each command moves only its own axis
 * — also on a pentacopter, where the spins do not pair up. Scaled so a quad gets ±x, ±y, ±spin.
 */
export function motorMixer(n: number) {
  const lay = motorLayout(n);
  const E = [lay.map(() => 1), lay.map((m) => -m.x), lay.map((m) => m.y), lay.map((m) => -m.spin)];   // 4 × n
  const EEt = E.map((a) => E.map((b) => a.reduce((s, v, i) => s + v * b[i], 0)));
  const inv = invert4(EEt);
  const scale = [n, n / 2, n / 2, n];
  return lay.map((_, i) => {
    const col = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].reduce((s, k) => s + E[k][i] * inv[k][r], 0) * scale[r]);
    return { t: col[0], r: col[1], p: col[2], y: col[3] };
  });
}
function invert4(m: number[][]) {
  const n = m.length, a = m.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c]; for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j]; }
  }
  return a.map((row) => row.slice(n));
}

export interface DronePins { esc: number[]; sda: number; scl: number; tx: number | null; rx: number | null }
export function dronePins(cfg: DroneCfg) {
  const c = CONTROLLERS[cfg.controller];
  const al = new PinAlloc(c);
  const i2c = { uno: [18, 19], esp32: [21, 22], pico: [4, 5], rpi: [2, 3] }[cfg.controller];
  const info = (g: number) => c.mcu.byGpio.get(g);
  for (const [k, g] of [['SDA (I2C data: IMU + barometer)', i2c[0]], ['SCL (I2C clock: IMU + barometer)', i2c[1]]] as const) {
    al.map.push({ fn: k, gpio: g, net: info(g)?.net ?? `GPIO${g}`, code: info(g)?.code ?? String(g) });
    al.used.add(g);
  }
  const lay = motorLayout(cfg.rotors);
  const esc = lay.map((m, i) => al.take(`ESC ${i + 1} signal (motor ${i + 1}, ${m.name}, ${m.spin > 0 ? 'CW' : 'CCW'})`, 'pwm') as number);
  let tx: number | null = null, rx: number | null = null;
  if (cfg.controller === 'rpi') {
    tx = 14; rx = 15;
    al.map.push({ fn: 'UART TX → flight controller RX (MAVLink)', gpio: 14, net: info(14)?.net ?? 'GPIO14', code: '14' }, { fn: 'UART RX ← flight controller TX (MAVLink)', gpio: 15, net: info(15)?.net ?? 'GPIO15', code: '15' });
  }
  return { pins: { esc, sda: i2c[0], scl: i2c[1], tx, rx } as DronePins, alloc: al };
}

/** Gains the starter programs use, scaled to the size of the drone (smaller drones turn faster). */
export function droneTuning(cfg: DroneCfg) {
  const d = droneDims(cfg);
  const hover = Math.sqrt(1 / d.tw);
  const s = d.R / 0.225;
  const hoverSlope = 2 * d.tw * hover;          // d(thrust/weight) / d(throttle) at hover
  return {
    hover: +hover.toFixed(3),
    kpAngle: +(0.0058 * s * 2.2 / (d.tw * hover * 1.414)).toFixed(5),   // throttle per degree of error
    kdRate: +(0.0008 * s * 2.2 / (d.tw * hover * 1.414)).toFixed(6),    // throttle per °/s
    kpYaw: +(0.0035 * s * 2.2 / (d.tw * hover * 1.414)).toFixed(6),
    kpAlt: +(0.145 * 2.8 / hoverSlope).toFixed(4), kdAlt: +(0.12 * 2.8 / hoverSlope).toFixed(4), kiAlt: +(0.05 * 2.8 / hoverSlope).toFixed(4),
  };
}

// ---------------------------------------------------------------- virtual I2C sensors (IMU + barometer)
export const SEA_HPA = 1013.25;
export const hpaAt = (alt: number) => SEA_HPA * Math.pow(1 - alt / 44330, 1 / 0.1903);
/** The drone's own MPU-6050 / BMP280: the I2C libraries find them as if they were wired to the board. */
function sensors(sim: any) {
  if (!sim) return null;
  sim.virtualI2c ||= new Map();
  if (!sim.virtualI2c.has('mpu6050')) {
    sim.virtualI2c.set('mpu6050', { id: 'drone-imu', type: 'mpu6050', props: { roll: 0, pitch: 0, gx: 0, gy: 0, gz: 0, celsius: 24 } });
    sim.virtualI2c.set('bmp280', { id: 'drone-baro', type: 'bmp280', props: { hpa: SEA_HPA, celsius: 24 } });
  }
  return { imu: sim.virtualI2c.get('mpu6050').props, baro: sim.virtualI2c.get('bmp280').props };
}

/** Commanded throttle 0..1 of each motor from its ESC pulse (null: no pulses on that pin). */
function escThrottle(sim: any, g: number) {
  const us = pulseUs(sim, g);
  return us === null ? null : Math.max(0, Math.min(1, (us - 1000) / 1000));
}

// ---------------------------------------------------------------- part definitions
const inspector = (ctrl: ControllerId) => [
  { key: 'controller', label: 'Flight controller', type: 'select', static: true, swap: { uno: 'robot-drone', esp32: 'robot-drone-esp32', pico: 'robot-drone-pico', rpi: 'robot-drone-rpi' },
    value: ctrl, options: [{ value: 'uno', label: 'Arduino (C++ flight controller)' }, { value: 'esp32', label: 'ESP32 (C++ / MicroPython)' }, { value: 'pico', label: 'Raspberry Pi Pico (C++ / MicroPython)' }, { value: 'rpi', label: 'Raspberry Pi 4 companion (Python high-level / C++)' }] },
  { key: 'style', label: 'Company / class', type: 'select', static: true, options: Object.entries(DRONE_CLASSES).map(([value, c]) => ({ value, label: c.label })) },
  { key: 'mode', label: 'Build', type: 'select', static: true, options: [{ value: 'auto', label: 'As the class' }, { value: 'kit', label: 'Kit (open frame, every part visible)' }, { value: 'pro', label: 'Professional (covered body)' }] },
  { key: 'rotors', label: 'Rotors', type: 'select', static: true, options: [{ value: 'auto', label: 'As the class' }, { value: 4, label: '4 — quadcopter (X)' }, { value: 5, label: '5 — pentacopter' }, { value: 6, label: '6 — hexacopter' }] },
  { key: 'camera', label: 'Camera', type: 'select', static: true, options: [{ value: 'off', label: 'None' }, { value: 'front', label: 'Front (gimbal / FPV)' }, { value: 'down', label: 'Downward (line / landing pad)' }] },
  { key: 'program', label: 'Starter program', type: 'select', static: true, options: [{ value: 'mission', label: 'Automatic mission' }, { value: 'square', label: 'Fly a square path (C++)' }, { value: 'line', label: 'Follow the line (downward camera)' }] },
  { key: 'gps', label: 'GPS', type: 'select', static: true, options: [{ value: 'auto', label: 'As the class' }, { value: 'on', label: 'On (position hold, return home)' }, { value: 'off', label: 'Off' }] },
  { key: 'ros', label: 'ROS 2 interface (topics, TF, actions)', type: 'toggle' },
  { key: 'rosNs', label: 'ROS 2 namespace', type: 'select', options: [{ value: '', label: '(none)' }, { value: '/robot1', label: '/robot1' }, { value: '/robot2', label: '/robot2' }, { value: '/robot3', label: '/robot3' }] },
];
const MODEL_PROPS = ['style', 'mode', 'rotors', 'camera', 'gps', 'color'];

function droneDef(type: string, ctrl: ControllerId) {
  const c = CONTROLLERS[ctrl];
  return {
    type, name: `Drone (${c.label.split(' (')[0]})`, category: 'Robots', simulated: true, robot: 'drone', controller: ctrl,
    hidden: ctrl !== 'uno',
    description: 'Prebuilt drone: frame, motors, ESCs, battery, IMU, barometer and a flight-controller board, already wired. Change the class, rotors, camera, GPS and board in Properties; fly it in the Play area (Flight field). Its doc (parts, pin map, motor order, PID, APIs, code) is in Docs.',
    aliases: ['drone', 'quadcopter', 'hexacopter', 'multirotor', 'uav', 'quad', 'fpv', 'robot'],
    mcu: c.mcu,
    defaults: { style: 'kit450', mode: 'auto', rotors: 'auto', camera: 'off', gps: 'auto' },
    modelProps: MODEL_PROPS,
    inspector: inspector(ctrl),
    pins: () => [],
    build: (props: any) => { const cfg = droneCfg(props, ctrl); return buildDrone(cfg, droneDims(cfg)); },
    specs: (props: any) => {
      const cfg = droneCfg(props, ctrl), d = droneDims(cfg);
      return {
        Class: DRONE_CLASSES[cfg.style].label, Rotors: `${cfg.rotors}`, 'Motor-to-motor': `${Math.round(d.R * 2000)} mm`, Weight: `${d.mass} kg`,
        Motors: d.motor, Props: `${d.prop}″`, Battery: `${d.cells}S LiPo ${d.mah} mAh (${(d.cells * 3.7).toFixed(1)} V)`, 'Thrust / weight': `${d.tw}`,
        'Flight controller': c.label,
      };
    },
    summary: (props: any) => `${DRONE_CLASSES[droneCfg(props, ctrl).style].label} · ${c.label.split(' (')[0]}`,
    starterCode: (props: any, lang: string) => droneStarter(droneCfg(props, ctrl), lang),
    visual(ctx: any, g: THREE.Object3D) {
      const cfg = droneCfg(ctx.props, ctrl), { pins } = dronePins(cfg);
      sensors(ctx.sim);
      const st = ctx.state;
      st.spin ||= pins.esc.map(() => 0);
      const props = g.userData.props as THREE.Object3D[] | undefined;
      pins.esc.forEach((p, i) => {
        const u = escThrottle(ctx.sim, p) ?? 0;
        st.spin[i] += (u > 0.02 ? 6 + u * 60 : 0) * (ctx.dt / 1000) * motorLayout(cfg.rotors)[i].spin;
        if (props?.[i]) props[i].rotation.y = -st.spin[i];
      });
    },
    reset: (g: THREE.Object3D) => { for (const p of (g.userData.props || []) as THREE.Object3D[]) p.rotation.y = 0; },
  };
}
export const ROBOT_DRONE_PARTS = (['uno', 'esp32', 'pico', 'rpi'] as ControllerId[]).map((c) => droneDef(c === 'uno' ? 'robot-drone' : `robot-drone-${c}`, c));
export const isDrone = (type: string) => /^robot-drone/.test(type);
export const droneController = (type: string): ControllerId => (type === 'robot-drone' ? 'uno' : (type.slice(12) as ControllerId));

// ---------------------------------------------------------------- built-in flight firmware (companion computer API)
/** Field origin for GPS positions (lat / lon of the arena centre). */
export const HOME = { lat: 47.397742, lon: 8.545594 };
const M_PER_DEG = 111320;

interface APState { mode: string; armed: boolean; tgt: { n: number; e: number; alt: number; yaw: number | null }; vel: { n: number; e: number; up: number; until: number } | null; yawRate: number }

/** Cascaded position → velocity → attitude controller of the built-in flight firmware (used by the Python API). */
class Autopilot {
  s: APState = { mode: 'STABILIZE', armed: false, tgt: { n: 0, e: 0, alt: 0, yaw: null }, vel: null, yawRate: 0 };
  altI = 0;
  cfg: DroneCfg;
  constructor(cfg: DroneCfg) { this.cfg = cfg; }
  /** Throttles 0..1 per motor, or null when disarmed. */
  update(st: FlightState, t: number, out: number[]) {
    const s = this.s, d = droneDims(this.cfg);
    if (!s.armed) return false;
    if (s.mode === 'LAND' || s.mode === 'RTL') {
      if (s.mode === 'RTL' && Math.hypot(st.n - 0, st.e - 0) > 0.3) { s.tgt.n = 0; s.tgt.e = 0; s.tgt.alt = Math.max(s.tgt.alt, 2); }
      else { s.tgt.n = st.n; s.tgt.e = st.e; s.tgt.alt = -1; }
      if (st.alt < 0.08 && Math.abs(st.vup) < 0.2) { s.armed = false; s.mode = 'LAND'; return false; }
    }
    const g = 9.81, clamp = (x: number, a: number) => Math.max(-a, Math.min(a, x));
    let vn: number, ve: number, vup: number;
    if (s.vel && t < s.vel.until) { vn = s.vel.n; ve = s.vel.e; vup = s.vel.up; s.tgt.n = st.n; s.tgt.e = st.e; s.tgt.alt = st.alt; }
    else {
      s.vel = null;
      vn = clamp(0.9 * (s.tgt.n - st.n), 3); ve = clamp(0.9 * (s.tgt.e - st.e), 3);
      vup = s.tgt.alt < 0 ? -0.6 : clamp(1.2 * (s.tgt.alt - st.alt), 1.5);
    }
    const an = clamp(1.8 * (vn - st.vn), 4), ae = clamp(1.8 * (ve - st.ve), 4);
    const cy = Math.cos(st.yaw), sy = Math.sin(st.yaw);
    const fwd = an * cy + ae * sy, right = -an * sy + ae * cy;
    const pitchT = clamp(-Math.atan2(fwd, g), 0.45), rollT = clamp(Math.atan2(right, g), 0.45);
    this.altI = clamp(this.altI + (vup - st.vup) * 0.004, 0.15);
    const az = 3.2 * (vup - st.vup);
    const tw = Math.max(0, (1 + az / g) / Math.max(0.5, Math.cos(st.roll) * Math.cos(st.pitch))) / d.tw;
    const base = Math.sqrt(tw) + this.altI;
    let yawRateT = s.yawRate;
    if (s.tgt.yaw !== null) yawRateT = clamp(2 * wrap(s.tgt.yaw - st.yaw), 1.2);
    const sc = d.R / 0.225, k = 2.2 / (d.tw * Math.sqrt(1 / d.tw) * 1.414);
    const rollOut = (0.33 * (rollT - st.roll) - 0.046 * st.p) * sc * k;
    const pitchOut = (0.33 * (pitchT - st.pitch) - 0.046 * st.q) * sc * k;
    const yawOut = 0.2 * (yawRateT - st.r) * sc * k;
    motorMixer(this.cfg.rotors).forEach((m, i) => { out[i] = Math.max(0, Math.min(1, base * m.t + m.r * rollOut + m.p * pitchOut + m.y * yawOut)); });
    return true;
  }
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Flight state in drone terms: north (-z) / east (+x) / altitude, roll (right down +), pitch (nose up +), yaw (clockwise from north). */
export interface FlightState { n: number; e: number; alt: number; vn: number; ve: number; vup: number; roll: number; pitch: number; yaw: number; p: number; q: number; r: number }

// ---------------------------------------------------------------- Play area robot
class DroneRobot implements PlayRobot {
  kind = 'drone' as const;
  id: string; props: any; ctx: PlayCtx; name: string;
  cfg: DroneCfg; d: DroneDims; pins: DronePins;
  lay: ReturnType<typeof motorLayout>;
  mesh!: THREE.Object3D;
  body!: CANNON.Body;
  /** Motor speeds 0..1 (lagging the commands) and spin angles of the props. */
  u: number[]; spin: number[];
  ap: Autopilot;
  st!: FlightState;
  crashed = false;
  /** Battery state of charge 0..1 and pack voltage (V); filtered barometer noise (m); gust factor. */
  charge = 1; volts = 0; baroNoise = 0; gust = 1; gustT = 0;
  flightTime = 0;
  lockstep = true;
  spawnAt: Spawn = { x: 0, z: 0, heading: 0 };
  constructor(id: string, props: any, ctrl: ControllerId, ctx: PlayCtx) {
    this.id = id; this.props = props; this.ctx = ctx;
    this.cfg = droneCfg(props, ctrl);
    this.d = droneDims(this.cfg);
    this.pins = dronePins(this.cfg).pins;
    this.lay = motorLayout(this.cfg.rotors);
    this.u = this.lay.map(() => 0); this.spin = this.lay.map(() => 0);
    this.ap = new Autopilot(this.cfg);
    this.name = DRONE_CLASSES[this.cfg.style].label;
  }
  /** The 3D model (a scratch build shows its own frame and mounted parts). */
  protected model() { return buildDrone(this.cfg, this.d); }
  /** ESC signal pin of each motor (null: not wired). */
  protected escPins(_sim: any): (number | null)[] { return this.pins.esc; }
  /** Spin of each motor's prop: ±1, or 0 when it has no prop (no thrust). */
  protected propSpin(i: number) { return this.lay[i].spin; }
  /** The built-in flight firmware answers the Python API (prebuilt drones only). */
  protected firmware = true;
  spawn(at: Spawn) {
    this.mesh = this.model();
    this.mesh.scale.setScalar(0.001);
    this.ctx.scene.add(this.mesh);
    const R = this.d.R, hy = Math.max(0.025, R * 0.12);
    this.body = new CANNON.Body({ mass: this.d.mass, material: this.ctx.materials.object, linearDamping: 0.25, angularDamping: 0.35 });
    // Inertia of the real airframe (motors at the arm ends): a flat box of about 0.6 R half-width.
    this.body.addShape(new CANNON.Box(new CANNON.Vec3(R * 0.62, hy, R * 0.62)), new CANNON.Vec3(0, hy, 0));
    this.ctx.physics.addBody(this.body);
    this.reset(at);
  }
  reset(at: Spawn) {
    this.spawnAt = at;
    this.body.position.set(at.x, 0.002, at.z);
    this.body.quaternion.setFromEuler(0, at.heading, 0);
    this.body.velocity.setZero(); this.body.angularVelocity.setZero();
    this.u.fill(0);
    this.crashed = false; this.flightTime = 0; this.charge = 1; this.baroNoise = 0;
    this.ap = new Autopilot(this.cfg);
    this.state();
    this.publish();
    this.sync();
  }
  /** Read the rigid body as flight state. */
  private state() {
    const b = this.body, q = new THREE.Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q), fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const w = new THREE.Vector3(b.angularVelocity.x, b.angularVelocity.y, b.angularVelocity.z).applyQuaternion(q.clone().invert());
    this.st = {
      n: -(b.position.z - this.spawnAt.z), e: b.position.x - this.spawnAt.x, alt: b.position.y,
      vn: -b.velocity.z, ve: b.velocity.x, vup: b.velocity.y,
      roll: Math.asin(Math.max(-1, Math.min(1, -right.y))), pitch: Math.asin(Math.max(-1, Math.min(1, fwd.y))), yaw: Math.atan2(fwd.x, -fwd.z),
      p: -w.z, q: w.x, r: -w.y,
    };
    return this.st;
  }
  /** Sensors back to the board: IMU (roll, pitch, rates) and barometer (pressure from altitude); the API state. */
  protected publish() {
    const sim = this.ctx.sim();
    const s = sensors(sim);
    const st = this.st, deg = 180 / Math.PI;
    if (s) {
      // Real sensors are noisy: gyro noise and motor vibration on the IMU, a slowly wandering barometer.
      const vib = 0.6 * this.u.reduce((a, x) => a + x, 0) / this.cfg.rotors, n = () => (Math.random() - 0.5) * 2;
      this.baroNoise += (0.012 * n() - this.baroNoise) * 0.02;
      Object.assign(s.imu, { roll: st.roll * deg + 0.15 * vib * n(), pitch: st.pitch * deg + 0.15 * vib * n(), gx: st.p * deg + (0.3 + vib) * n(), gy: st.q * deg + (0.3 + vib) * n(), gz: st.r * deg + 0.3 * n() });
      s.baro.hpa = hpaAt(st.alt + this.baroNoise);
    }
    if (sim) sim.drone = this.api();
  }
  step(dt: number) {
    const sim = this.ctx.sim();
    const running = !!sim?.running;
    this.state();
    const cmd = this.lay.map(() => 0);
    let any = false;
    if (running) this.escPins(sim).forEach((g, i) => { const u = g === null ? null : escThrottle(sim, g); if (u !== null) { cmd[i] = u; any = true; } });
    if (running && !any && this.firmware) any = this.ap.update(this.st, sim.t / 1000, cmd);
    if (this.crashed) cmd.fill(0);
    const b = this.body, d = this.d, g = 9.81;
    // Battery: the pack drains with the power drawn (about 12 min of hover from full), its voltage falls with
    // charge and sags under load, and a motor's top thrust goes with the voltage squared (rpm ∝ volts).
    const load = this.u.reduce((a, x) => a + x * x, 0) / this.cfg.rotors;
    this.charge = Math.max(0, this.charge - dt * load / (720 * 0.5));
    this.volts = d.cells * (3.5 + 0.7 * this.charge - 0.25 * load);
    const vFull = d.cells * 4.2 - 0.25 * d.cells * 0.5;
    const tm = ((d.tw * d.mass * g) / this.cfg.rotors) * Math.min(1, (this.volts / vFull) ** 2);   // max thrust of one motor (N)
    let yawTorque = 0;
    this.lay.forEach((m, i) => {
      this.u[i] += ((cmd[i] - this.u[i]) * Math.min(1, dt / d.tau));
      const spin = this.propSpin(i);
      const T = spin ? tm * this.u[i] * this.u[i] * groundEffect(this.st.alt, d.R) : 0;
      if (T > 0) b.applyLocalForce(new CANNON.Vec3(0, T, 0), new CANNON.Vec3(m.x * d.R, 0, -m.y * d.R));
      yawTorque += spin * d.yawK * T;
      this.spin[i] += (this.u[i] > 0.02 ? 8 + this.u[i] * 70 : 0) * dt * (spin || m.spin);
    });
    // CW props push the body counter-clockwise: torque about the body's up axis.
    const up = b.quaternion.vmult(new CANNON.Vec3(0, 1, 0));
    b.torque.vadd(up.scale(yawTorque), b.torque);
    const wind = this.ctx.wind();
    // Air drag: ½ ρ Cd A v² on the frame (A grows with the drone's size), against the motion through the air.
    const air = new CANNON.Vec3(b.velocity.x - (wind ? wind * this.gust : 0), b.velocity.y, b.velocity.z);
    const sp = air.length(), CdA = 0.035 * (d.R / 0.225) ** 2;
    if (sp > 0.01) b.applyForce(air.scale(-0.5 * 1.2 * CdA * sp));   // = −½ρCdA·|v|·v
    // Turbulent wind: slow gusts around the mean, plus a little buffeting.
    if (wind) {
      this.gustT += dt;
      this.gust = 1 + 0.35 * Math.sin(this.gustT * 0.9) * Math.sin(this.gustT * 0.37 + 1) + 0.08 * (Math.random() - 0.5);
      if (this.st.alt > 0.05) b.applyForce(new CANNON.Vec3(wind * 0.12 * d.mass * this.gust, 0, 0));
    }
    if (this.st.alt > 0.05) this.flightTime += dt;
    // Upside down on the ground: crashed (Reset to fly again).
    if (this.st.alt < 0.15 && up.y < 0.3 && b.velocity.length() < 1) this.crashed = true;
    this.publish();
  }
  sync() {
    const b = this.body;
    this.mesh.position.set(b.position.x, b.position.y, b.position.z);
    this.mesh.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
    const props = this.mesh.userData.props as THREE.Object3D[];
    props?.forEach((p, i) => { p.rotation.y = -this.spin[i]; const blur = p.userData.blur as THREE.Mesh | undefined; if (blur) (blur.material as THREE.MeshBasicMaterial).opacity = Math.min(0.35, this.u[i] * 0.6); });
  }
  dispose() {
    this.ctx.physics.removeBody(this.body);
    this.mesh?.removeFromParent();
    const sim = this.ctx.sim();
    if (sim?.drone?.owner === this) sim.drone = null;
  }
  position() { return new THREE.Vector3(this.body.position.x, this.body.position.y, this.body.position.z); }
  heading() { return -this.st.yaw; }
  forward() { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(this.body.quaternion.x, this.body.quaternion.y, this.body.quaternion.z, this.body.quaternion.w)); f.y = 0; return f.normalize(); }
  size() { return Math.max(0.3, this.d.R * 2.5); }
  hasCamera() { return this.cfg.camera !== 'off'; }
  solids() { return this.mesh ? [this.mesh] : []; }
  cameraPose() {
    const cam = this.mesh?.userData.camera as THREE.Object3D | undefined;
    if (!cam) return null;
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion();
    cam.getWorldPosition(pos); cam.getWorldQuaternion(quat);
    return { pos, quat, fov: this.cfg.camera === 'down' ? 78 : 84 };
  }
  telemetry() {
    const st = this.st, deg = 180 / Math.PI;
    return {
      Altitude: `${st.alt.toFixed(2)} m`, Speed: `${Math.hypot(st.vn, st.ve).toFixed(1)} m/s`,
      'Roll / pitch': `${(st.roll * deg).toFixed(0)}° / ${(st.pitch * deg).toFixed(0)}°`, Heading: `${((st.yaw * deg + 360) % 360).toFixed(0)}°`,
      Motors: this.u.map((u) => Math.round(u * 100)).join(' '), Battery: `${(this.volts || this.d.cells * 4.2).toFixed(1)} V · ${Math.round(this.charge * 100)} %`, ...(this.ap.s.armed ? { Mode: this.ap.s.mode } : {}),
      ...(this.crashed ? { State: 'CRASHED — Reset' } : {}),
    };
  }
  /** The flight firmware as the Python libraries see it (dronekit / drone). */
  private api() {
    const self = this, ap = this.ap;
    const lat = (n: number) => HOME.lat + n / M_PER_DEG, lon = (e: number) => HOME.lon + e / (M_PER_DEG * Math.cos((HOME.lat * Math.PI) / 180));
    return {
      owner: self,
      get state() { return { ...self.st, lat: lat(self.st.n), lon: lon(self.st.e), armed: ap.s.armed, mode: ap.s.mode, volts: self.volts || self.d.cells * 4.1, gps: self.cfg.gps, crashed: self.crashed }; },
      arm(on: boolean) { if (on && self.crashed) return false; ap.s.armed = on; if (on) { ap.s.tgt = { n: self.st.n, e: self.st.e, alt: 0, yaw: null }; ap.altI = 0; } return true; },
      mode(m: string) { ap.s.mode = m; if (m === 'LOITER' || m === 'GUIDED' || m === 'ALT_HOLD') { ap.s.tgt.n = self.st.n; ap.s.tgt.e = self.st.e; } },
      takeoff(alt: number) { if (!ap.s.armed) return false; ap.s.tgt = { n: self.st.n, e: self.st.e, alt, yaw: ap.s.tgt.yaw }; return true; },
      gotoLocal(n: number, e: number, alt: number) { ap.s.vel = null; ap.s.tgt.n = n; ap.s.tgt.e = e; ap.s.tgt.alt = alt; },
      gotoGlobal(la: number, lo: number, alt: number) { this.gotoLocal((la - HOME.lat) * M_PER_DEG, (lo - HOME.lon) * M_PER_DEG * Math.cos((HOME.lat * Math.PI) / 180), alt); },
      velocity(n: number, e: number, up: number, secs: number, tNow: number) { ap.s.vel = { n, e, up, until: tNow + secs }; },
      yawTo(deg: number) { ap.s.tgt.yaw = wrap((deg * Math.PI) / 180); },
      home: HOME,
    };
  }
}
/** More thrust close to the ground (rotor wash pushes on the floor). */
const groundEffect = (alt: number, R: number) => 1 + 0.25 * Math.max(0, 1 - alt / (R * 2));

registerRobotProvider((state) => Object.values(state.parts as Record<string, any>).filter((p) => isDrone(p.type)).map((p) => ({
  id: p.id, sig: `${p.type}|${MODEL_PROPS.map((k) => p.props[k]).join(',')}`,
  make: (ctx: PlayCtx) => new DroneRobot(p.id, p.props, droneController(p.type), ctx),
})));

// ---------------------------------------------------------------- built from scratch: a drone frame + your parts and wiring
/**
 * A drone frame with A2212 motors on its pads, propellers on the motors, ESCs wired to the motors (phases)
 * and to the board (signal), and an MPU-6050 / BMP280 wired to the board's I2C pins. The flight code drives
 * the ESCs you wired; your IMU and barometer read the flight; a missing prop gives no thrust and a prop of
 * the wrong spin makes the drone yaw — like the real thing.
 */
class ScratchDrone extends DroneRobot {
  frameId: string;
  constructor(frameId: string, props: any, ctx: PlayCtx) {
    super(frameId, { style: 'kit450', mode: 'kit', rotors: frameArms(props), camera: 'off', gps: 'off' }, 'uno', ctx);
    this.frameId = frameId;
    this.firmware = false;
    this.name = `Your drone (${this.cfg.rotors} arms)`;
    // An AI vision camera standing on the frame looks down at the floor (line following).
    if (this.camPart()) this.cfg.camera = 'down';
  }
  private camPart() { return this.kids().find((p: any) => p.type === 'ai-vision-camera') || null; }
  /** The camera sees only when its I2C pins are wired to the board. */
  hasCamera() {
    const c = this.camPart();
    if (!c) return false;
    const net = this.ctx.world?.netlist?.netOf.get(nodeKey(c.id, 'SDA'));
    return net !== undefined && !!this.ctx.sim()?.topo?.().netGpio.has(net);
  }
  private kids() {
    const w = this.ctx.world, st = this.ctx.store.state;
    return w.childrenOf(this.frameId).map((id: string) => st.parts[id]).filter(Boolean);
  }
  /** Motor (and its prop) on each pad. */
  private motors() {
    const w = this.ctx.world, st = this.ctx.store.state;
    const out: ({ id: string; prop: any } | null)[] = this.lay.map(() => null);
    for (const [id, m] of w.mountOf as Map<string, { frame: string; deck: any }>) {
      if (m.frame !== this.frameId || m.deck.kind !== 'motor' || st.parts[id]?.type !== 'bldc-a2212') continue;
      const propId = [...w.mountOf].find(([, mm]: any) => mm.frame === id)?.[0];
      out[m.deck.index] = { id, prop: propId ? st.parts[propId] : null };
    }
    return out;
  }
  protected propSpin(i: number) {
    const m = this.motors()[i];
    if (!m?.prop || m.prop.type !== 'propeller') return 0;
    return m.prop.props?.dir === 'ccw' ? -1 : 1;
  }
  /** ESC of each motor: the one whose A/B/C leads share nets with the motor; its SIG net gives the board pin. */
  protected escPins(sim: any) {
    const w = this.ctx.world, st = this.ctx.store.state;
    const net = (id: string, pin: string) => w.netlist.netOf.get(nodeKey(id, pin));
    const escs = Object.values(st.parts as Record<string, any>).filter((p) => p.type === 'esc-brushless' || p.type === 'esc-30a');
    return this.motors().map((m) => {
      if (!m) return null;
      const motorNets = ['A', 'B', 'C'].map((p) => net(m.id, p)).filter((n) => n !== undefined);
      const esc = escs.find((e) => ['A', 'B', 'C'].some((p) => motorNets.includes(net(e.id, p))));
      if (!esc) return null;
      const g = sim?.topo?.().netGpio.get(net(esc.id, 'SIG'));
      return g === undefined ? null : g;
    });
  }
  /** Your own MPU-6050 and BMP280 read the flight (the board finds them on its I2C pins as wired). */
  protected publish() {
    const st = this.st, deg = 180 / Math.PI, parts = this.ctx.store.state.parts as Record<string, any>;
    for (const p of Object.values(parts)) {
      const r = (x: number, k: number) => Math.round(x * k) / k;   // sensor resolution (also keeps Properties readable)
      if (p.type === 'mpu6050') Object.assign(p.props, { roll: r(st.roll * deg, 100), pitch: r(st.pitch * deg, 100), gx: r(st.p * deg, 10), gy: r(st.q * deg, 10), gz: r(st.r * deg, 10) });
      if (p.type === 'bmp280') p.props.hpa = r(hpaAt(st.alt), 1000);
    }
  }
  /** The frame and every part standing on it, from their bench models. */
  protected model() {
    const g = new THREE.Group();
    const w = this.ctx.world, st = this.ctx.store.state;
    const base = w.poses.get(this.frameId);
    const add = (p: any) => {
      const def = partDef(p.type), pose = w.poses.get(p.id);
      if (!def?.build || !pose) return null;
      const m = def.build({ ...(def.defaults || {}), ...p.props }) as THREE.Object3D;
      m.position.set(pose.x - base.x, pose.y, pose.z - base.z);
      m.rotation.y = ((pose.rot - base.rot) * Math.PI) / 2;
      g.add(m);
      return m;
    };
    add(st.parts[this.frameId]);
    const motors = this.motors();
    const props: THREE.Object3D[] = this.lay.map(() => new THREE.Group());
    for (const p of this.kids()) {
      const m = add(p);
      const i = motors.findIndex((mm) => mm?.prop?.id === p.id);
      if (m && i >= 0) props[i] = m;
    }
    g.userData.props = props;
    const cam = this.camPart(), cp = cam && w.poses.get(cam.id);
    if (cp) {
      // The camera's eye, under the centre plate between the landing legs, lens straight down.
      const eye = new THREE.Object3D();
      eye.position.set(cp.x - base.x, DRONE_FRAME.gear * 0.5, cp.z - base.z);
      eye.rotation.x = -Math.PI / 2;
      g.add(eye);
      g.userData.camera = eye;
    }
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    return g;
  }
  telemetry() {
    const t = super.telemetry();
    const missing = this.lay.map((_, i) => (this.propSpin(i) ? '' : String(i + 1))).filter(Boolean);
    return missing.length ? { ...t, 'No prop on': `motor ${missing.join(', ')}` } : t;
  }
}

registerRobotProvider((state, world) => Object.values(state.parts as Record<string, any>).filter((p) => p.type === 'frame-drone').map((p) => ({
  id: p.id,
  sig: `frame-drone|${frameArms(p.props)}|${world?.childrenOf(p.id).map((c: string) => c + ':' + state.parts[c]?.props?.dir + ':' + Math.round(state.parts[c]?.x) + ',' + Math.round(state.parts[c]?.z)).join(';')}`,
  make: (ctx: PlayCtx) => new ScratchDrone(p.id, p.props, ctx),
})));

registerBenchDocs((state) => Object.values(state.parts as Record<string, any>).filter((p) => isDrone(p.type)).map((p) => {
  const cfg = droneCfg(p.props, droneController(p.type));
  return { id: `bench-${p.id}`, title: DRONE_CLASSES[cfg.style].label, summary: `On your bench · ${CONTROLLERS[cfg.controller].label} · parts, motor order, PID, APIs, code`, icon: 'robot', group: 'On your bench' as const, body: () => droneDoc(cfg, dronePins(cfg), state.code?.lang) + `

## Build it step by step (2D circuit)
Every component as a separate part, wired exactly as this robot. **Properties › Break into components** puts this build on your bench.

\`\`\`circuit
${JSON.stringify({ robot: p.type, props: p.props })}
\`\`\`
` };
}));

export { COMPARE_NOTE };
