// Prebuilt robot car: one configurable part (Properties: class, kit / professional, drive, motor driver,
// sensors, battery, controller board). Each configuration has a fixed, documented pin map; the board inside
// runs the user's code (its MCU profile decides C++ / Python). In the Play area it drives with physics and its
// sensors read the arena.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { CONTROLLERS, PinAlloc, bridgeSpeed, servoAngle, drive, release, COMPARE_NOTE, type ControllerId } from './common.ts';
import { buildCar } from './car-model.ts';
import { registerRobotProvider, type PlayCtx, type PlayRobot, type Spawn } from '../play/robots.ts';
import { registerBenchDocs } from '../docs/registry.ts';
import { partDef } from '../parts/registry.ts';
import { carStarter } from './car-code.ts';
import { carDoc } from './car-docs.ts';

export type CarStyle = 'edu2wd' | 'smart4wd' | 'mecanum' | 'racer' | 'tracked';
export type CarDrive = '2wd' | '4wd' | 'mecanum' | 'ackermann' | 'tracks';
export interface CarCfg {
  mode: 'kit' | 'pro'; style: CarStyle; drive: CarDrive; driver: 'l298n' | 'tb6612' | 'drv8833';
  line: 0 | 3 | 5; sonar: boolean; scan: boolean; ir: boolean; enc: boolean; camera: boolean; lidar: boolean;
  battery: '4xAA' | '2x18650' | '2S' | '3S'; color: string; controller: ControllerId;
}
export interface CarDims { L: number; W: number; H: number; R: number; track: number; base: number; mass: number; rpm: number; vNom: number }

/** The classes ("Company / class") with their typical size, motors and look. */
export const CAR_CLASSES: Record<CarStyle, { label: string; drive: CarDrive; dims: CarDims; color: string; compare: string; blurb: string }> = {
  edu2wd: { label: 'Educational 2WD smart car kit', drive: '2wd', color: '#f2c21b', compare: 'the classic Arduino smart-car kits (e.g. ELEGOO Smart Robot Car, Keyestudio, SunFounder kits)',
    blurb: 'The kit most schools start with: two TT gear motors, a caster ball, an L298N driver, line sensors and an ultrasonic sensor on a servo.',
    dims: { L: 200, W: 140, H: 45, R: 33, track: 150, base: 120, mass: 0.6, rpm: 200, vNom: 6 } },
  smart4wd: { label: '4WD smart car', drive: '4wd', color: '#2f80ed', compare: '4WD Arduino / ESP32 robot kits (e.g. Freenove 4WD Car, Adeept, Yahboom 4WD)',
    blurb: 'Four TT gear motors (two per side on one driver channel, skid steering) for more grip and power.',
    dims: { L: 230, W: 160, H: 50, R: 33, track: 165, base: 125, mass: 0.95, rpm: 200, vNom: 6 } },
  mecanum: { label: 'Mecanum omnidirectional ROS rover', drive: 'mecanum', color: '#3a3f47', compare: 'mecanum research rovers (e.g. Yahboom ROSMASTER, Hiwonder, DFRobot mecanum platforms)',
    blurb: 'Four independently driven mecanum wheels: drive forward, sideways and diagonally, and spin in place.',
    dims: { L: 260, W: 220, H: 60, R: 40, track: 190, base: 170, mass: 1.6, rpm: 330, vNom: 12 } },
  racer: { label: 'Ackermann autonomous racer (1/10 scale)', drive: 'ackermann', color: '#d63031', compare: '1/10-scale autonomous racing platforms (e.g. F1TENTH, Donkey Car, NVIDIA JetRacer)',
    blurb: 'A car-like robot: one drive motor and a steering servo (Ackermann geometry), used in autonomous racing classes.',
    dims: { L: 420, W: 230, H: 70, R: 52, track: 190, base: 320, mass: 2.8, rpm: 900, vNom: 7.4 } },
  tracked: { label: 'Tracked rover (tank)', drive: 'tracks', color: '#4b5320', compare: 'tracked robot tank kits (e.g. DFRobot Devastator, Keyestudio tank)',
    blurb: 'Rubber tracks on both sides: climbs small obstacles and turns in place (skid steering).',
    dims: { L: 260, W: 200, H: 55, R: 30, track: 170, base: 200, mass: 1.4, rpm: 160, vNom: 6 } },
};
const BATTERY_V: Record<CarCfg['battery'], number> = { '4xAA': 6, '2x18650': 7.4, '2S': 7.4, '3S': 11.1 };
const DRIVER_DROP: Record<CarCfg['driver'], number> = { l298n: 1.8, tb6612: 0.3, drv8833: 0.2 };
export const DRIVER_NAME: Record<CarCfg['driver'], string> = { l298n: 'L298N dual H-bridge', tb6612: 'TB6612FNG dual H-bridge', drv8833: 'DRV8833 dual H-bridge' };

export function carCfg(props: Record<string, any> = {}, controller: ControllerId): CarCfg {
  const style = (CAR_CLASSES[props.style as CarStyle] ? props.style : 'edu2wd') as CarStyle;
  return {
    mode: props.mode === 'pro' ? 'pro' : 'kit', style,
    drive: (props.drive || CAR_CLASSES[style].drive) as CarDrive,
    driver: props.driver || 'l298n', line: Number(props.line ?? 3) as 0 | 3 | 5,
    sonar: props.sonar !== false, scan: !!props.scan && props.sonar !== false, ir: !!props.ir, enc: !!props.enc, camera: !!props.camera, lidar: !!props.lidar,
    battery: props.battery || '2x18650', color: props.color || CAR_CLASSES[style].color, controller,
  };
}
export const carDims = (cfg: CarCfg): CarDims => CAR_CLASSES[cfg.style].dims;

export interface CarPins {
  motors: { id: string; en: number | null; a: number | null; b: number | null }[];
  steer: number | null; line: (number | null)[]; trig: number | null; echo: number | null; scan: number | null;
  irL: number | null; irR: number | null; encL: number | null; encR: number | null;
}
/** The pin map of a configuration: motors first (PWM pins), then encoders, line sensors, ultrasonic, servo, IR. */
export function carPins(cfg: CarCfg) {
  const al = new PinAlloc(CONTROLLERS[cfg.controller]);
  const ch = cfg.drive === 'mecanum' ? ['FL', 'FR', 'RL', 'RR'] : cfg.drive === 'ackermann' ? ['D'] : ['L', 'R'];
  const label: Record<string, string> = { L: 'left', R: 'right', D: 'drive', FL: 'front-left', FR: 'front-right', RL: 'rear-left', RR: 'rear-right' };
  const ins = cfg.driver === 'l298n' ? ['IN1', 'IN2', 'IN3', 'IN4'] : ['AIN1', 'AIN2', 'BIN1', 'BIN2'];
  const motors = ch.map((id, i) => {
    const pfx = ch.length > 2 ? `driver ${Math.floor(i / 2) + 1} ` : '';
    const n = i % 2;
    const en = cfg.driver === 'drv8833' ? null : al.take(`${label[id]} motor speed (${pfx}${cfg.driver === 'l298n' ? (n ? 'ENB' : 'ENA') : (n ? 'PWMB' : 'PWMA')})`, 'pwm');
    const pwmIn = cfg.driver === 'drv8833' ? 'pwm' : 'any';
    const a = al.take(`${label[id]} motor direction A (${pfx}${ins[n * 2]})`, pwmIn as 'pwm' | 'any');
    const b = al.take(`${label[id]} motor direction B (${pfx}${ins[n * 2 + 1]})`, pwmIn as 'pwm' | 'any');
    return { id, en, a, b };
  });
  const steer = cfg.drive === 'ackermann' ? al.take('steering servo (signal)', 'pwm') : null;
  const encL = cfg.enc ? al.take('left wheel encoder', 'int') : null;
  const encR = cfg.enc ? al.take('right wheel encoder', 'int') : null;
  const line: (number | null)[] = [];
  const names = cfg.line === 5 ? ['far-left', 'left', 'centre', 'right', 'far-right'] : ['left', 'centre', 'right'];
  // Analog pins first (the sensors' digital outputs read fine on them); a 5-channel array on an Uno runs out
  // of free analog pins (A4 / A5 stay free for I2C), so the rest go to digital pins.
  if (cfg.line) for (const n of names) {
    let g = al.take(`line sensor ${n}`, CONTROLLERS[cfg.controller].mcu.pins.some((p: any) => p.adc) ? 'adc' : 'any');
    if (g === null) { al.missing.pop(); g = al.take(`line sensor ${n}`, 'any'); }
    line.push(g);
  }
  const trig = cfg.sonar ? al.take('ultrasonic TRIG') : null;
  const echo = cfg.sonar ? al.take('ultrasonic ECHO') : null;
  const scan = cfg.scan ? al.take('scan servo (signal)', 'pwm') : null;
  const irL = cfg.ir ? al.take('IR obstacle left (OUT, LOW = obstacle)') : null;
  const irR = cfg.ir ? al.take('IR obstacle right (OUT, LOW = obstacle)') : null;
  const pins: CarPins = { motors, steer, line, trig, echo, scan, irL, irR, encL, encR };
  return { pins, alloc: al };
}

// ---------------------------------------------------------------- part definitions (one per controller)
const STYLE_OPTS = Object.entries(CAR_CLASSES).map(([value, c]) => ({ value, label: c.label }));
const inspector = (ctrl: ControllerId) => [
  { key: 'controller', label: 'Controller board', type: 'select', static: true, swap: { uno: 'robot-car', esp32: 'robot-car-esp32', pico: 'robot-car-pico', rpi: 'robot-car-rpi' },
    value: ctrl, options: Object.values(CONTROLLERS).map((c) => ({ value: c.id, label: c.label })) },
  { key: 'style', label: 'Company / class', type: 'select', options: STYLE_OPTS, static: true },
  { key: 'mode', label: 'Build', type: 'select', static: true, options: [{ value: 'kit', label: 'Kit (open frame, every part visible)' }, { value: 'pro', label: 'Professional (finished body)' }] },
  { key: 'drive', label: 'Drive', type: 'select', static: true, options: [{ value: '2wd', label: '2 wheels + caster (2WD)' }, { value: '4wd', label: '4 wheels (4WD skid steer)' }, { value: 'mecanum', label: '4 mecanum wheels (omnidirectional)' }, { value: 'ackermann', label: 'Car steering (Ackermann: drive motor + servo)' }, { value: 'tracks', label: 'Tracks (tank)' }] },
  { key: 'driver', label: 'Motor driver', type: 'select', static: true, options: [{ value: 'l298n', label: 'L298N (EN + IN1/IN2)' }, { value: 'tb6612', label: 'TB6612FNG (PWM + IN1/IN2)' }, { value: 'drv8833', label: 'DRV8833 (PWM on IN1/IN2)' }] },
  { key: 'line', label: 'Line sensors', type: 'select', static: true, options: [{ value: 0, label: 'None' }, { value: 3, label: '3-channel IR line sensor' }, { value: 5, label: '5-channel IR line array' }] },
  { key: 'sonar', label: 'Ultrasonic sensor (HC-SR04)', type: 'toggle', static: true },
  { key: 'scan', label: 'Ultrasonic on a scan servo', type: 'toggle', static: true },
  { key: 'ir', label: 'IR obstacle sensors (left + right)', type: 'toggle', static: true },
  { key: 'enc', label: 'Wheel encoders', type: 'toggle', static: true },
  { key: 'camera', label: 'Camera', type: 'toggle', static: true },
  { key: 'lidar', label: '360° LiDAR (RPLIDAR-class, /scan)', type: 'toggle', static: true },
  { key: 'ros', label: 'ROS 2 interface (topics, TF, actions)', type: 'toggle' },
  { key: 'rosNs', label: 'ROS 2 namespace', type: 'select', options: [{ value: '', label: '(none)' }, { value: '/robot1', label: '/robot1' }, { value: '/robot2', label: '/robot2' }, { value: '/robot3', label: '/robot3' }] },
  { key: 'rosNav', label: 'ROS 2 navigation (Nav2-lite)', type: 'select', options: [{ value: 'off', label: 'Off' }, { value: 'map', label: 'Known map (map_server + navigate_to_pose)' }, { value: 'slam', label: 'SLAM (build the map + navigate_to_pose)' }] },
  { key: 'battery', label: 'Battery', type: 'select', static: true, options: [{ value: '4xAA', label: '4 × AA (6 V)' }, { value: '2x18650', label: '2 × 18650 Li-ion (7.4 V)' }, { value: '2S', label: '2S LiPo (7.4 V)' }, { value: '3S', label: '3S LiPo (11.1 V)' }] },
];
const MODEL_PROPS = ['style', 'mode', 'drive', 'driver', 'line', 'sonar', 'scan', 'ir', 'enc', 'camera', 'lidar', 'battery', 'color'];

function carDef(type: string, ctrl: ControllerId) {
  const c = CONTROLLERS[ctrl];
  return {
    type, name: `Robot car (${c.label.split(' (')[0]})`, category: 'Robots', simulated: true, robot: 'car', controller: ctrl,
    hidden: ctrl !== 'uno',
    description: 'Prebuilt robot car: drive train, motor driver, sensors and a controller board, already wired. Change the class, wheels, driver, sensors and board in Properties; test it in the Play area. Its doc (parts, pin map, code) is in Docs.',
    aliases: ['robot car', 'smart car', 'line follower', 'rover', 'mecanum', 'tank', 'robot'],
    mcu: c.mcu,
    defaults: { style: 'edu2wd', mode: 'kit', drive: '2wd', driver: 'l298n', line: 3, sonar: true, scan: true, ir: false, enc: false, camera: false, battery: '2x18650' },
    modelProps: MODEL_PROPS,
    inspector: inspector(ctrl),
    pins: () => [],
    build: (props: any) => { const cfg = carCfg(props, ctrl); return buildCar(cfg, carDims(cfg)); },
    specs: (props: any) => {
      const cfg = carCfg(props, ctrl), d = carDims(cfg), cls = CAR_CLASSES[cfg.style];
      return {
        Class: cls.label, Drive: cfg.drive, 'Size (L × W)': `${d.L} × ${d.W} mm`, Mass: `${d.mass} kg`, Wheels: `${d.R * 2} mm`,
        'Motor driver': DRIVER_NAME[cfg.driver], Battery: `${cfg.battery} (${BATTERY_V[cfg.battery]} V)`, Controller: c.label,
        'Top speed (est.)': `${topSpeed(cfg).toFixed(2)} m/s`, Languages: c.langs.map((l) => (l === 'cpp' ? 'C++ (Arduino)' : ctrl === 'rpi' ? 'Python 3' : 'MicroPython')).join(', '),
      };
    },
    summary: (props: any) => `${CAR_CLASSES[carCfg(props, ctrl).style].label} · ${c.label.split(' (')[0]}`,
    /** Code generation uses this instead of the wiring (the robot is wired inside). */
    starterCode: (props: any, lang: string) => carStarter(carCfg(props, ctrl), lang),
    /** Spin the bench model's wheels and turn the scan servo with the board's outputs. */
    visual(ctx: any, g: THREE.Object3D) {
      const cfg = carCfg(ctx.props, ctrl), { pins } = carPins(cfg), sim = ctx.sim;
      const sp: Record<string, number> = {};
      for (const m of pins.motors) sp[m.id] = bridgeSpeed(sim, m);
      for (const w of g.userData.wheels || []) {
        const s = w.ch === 'S' ? sp.D || 0 : sp[w.ch] ?? 0;
        ctx.state[`w${w.obj.id}`] = (ctx.state[`w${w.obj.id}`] || 0) - s * 18 * (ctx.dt / 1000);
        w.obj.rotation.x = ctx.state[`w${w.obj.id}`];
      }
      const a = servoAngle(sim, pins.scan);
      if (a !== null && g.userData.scan) g.userData.scan.rotation.y = ((a - 90) * Math.PI) / 180;
      const st = servoAngle(sim, pins.steer);
      for (const s of g.userData.steer || []) s.rotation.y = st === null ? 0 : (-(st - 90) * Math.PI) / 180 * 0.6;
    },
    info: (ctx: any) => {
      const cfg = carCfg(ctx.props, ctrl), { pins } = carPins(cfg);
      return [pins.motors.map((m) => `${m.id} ${Math.round(bridgeSpeed(ctx.sim, m) * 100)}%`).join(' · ')];
    },
  };
}
export const ROBOT_CAR_PARTS = (['uno', 'esp32', 'pico', 'rpi'] as ControllerId[]).map((c) => carDef(c === 'uno' ? 'robot-car' : `robot-car-${c}`, c));
export const isCar = (type: string) => /^robot-car/.test(type);
export const carController = (type: string): ControllerId => (type === 'robot-car' ? 'uno' : (type.slice(10) as ControllerId));

function topSpeed(cfg: CarCfg) {
  const d = carDims(cfg);
  const v = Math.max(0, BATTERY_V[cfg.battery] - DRIVER_DROP[cfg.driver]);
  return (d.rpm / 60) * 2 * Math.PI * (d.R / 1000) * Math.min(1.6, v / d.vNom);
}

// ---------------------------------------------------------------- Play area robot
export class CarRobot implements PlayRobot {
  kind = 'car' as const;
  name: string;
  body!: CANNON.Body;
  mesh!: THREE.Object3D;
  cfg: CarCfg;
  d: CarDims;
  pins: CarPins;
  vmax: number;
  wheelAngle: Record<string, number> = {};
  encLevel = { L: 0, R: 0 };
  encAngle = { L: 0, R: 0 };
  lastDist = Infinity;
  lineState: number[] = [];
  speeds: Record<string, number> = {};
  tick = 0;
  id: string;
  props: any;
  ctx: PlayCtx;
  constructor(id: string, props: any, ctrl: ControllerId, ctx: PlayCtx) {
    this.id = id;
    this.props = props;
    this.ctx = ctx;
    this.cfg = carCfg(props, ctrl);
    this.d = carDims(this.cfg);
    this.pins = carPins(this.cfg).pins;
    this.vmax = topSpeed(this.cfg);
    this.name = CAR_CLASSES[this.cfg.style].label;
  }
  spawn(at: Spawn) {
    const { THREE: T, scene, physics } = this.ctx;
    this.mesh = this.model();
    this.mesh.scale.setScalar(0.001);
    scene.add(this.mesh);
    const L = this.d.L / 1000, W = this.d.W / 1000, R = this.d.R / 1000, H = Math.max(0.03, this.d.H / 1000);
    // Chassis box riding on low-friction contact spheres at the wheels: the drive model below produces all
    // traction (motor speed control, tyre grip), while cannon handles weight, slopes and collisions.
    const slide = new CANNON.Material('carSlide');
    // No contact friction: the drive model below is the tyre (cannon's friction would hold the car in place).
    physics.addContactMaterial(new CANNON.ContactMaterial(slide, this.ctx.materials.ground, { friction: 0, restitution: 0 }));
    this.body = new CANNON.Body({ mass: this.d.mass, material: slide, angularDamping: 0.4, linearDamping: 0.05 });
    this.body.addShape(new CANNON.Box(new CANNON.Vec3(W / 2, H / 2, L / 2)), new CANNON.Vec3(0, R + H / 2, 0));
    const zs = this.cfg.drive === '2wd' ? [-this.d.base * 0.25 / 1000, this.d.base * 0.42 / 1000] : [-this.d.base / 2000, this.d.base / 2000];
    for (const z of zs) for (const x of this.cfg.drive === '2wd' && z > 0 ? [0] : [-W / 2, W / 2]) {
      const r = this.cfg.drive === '2wd' && z > 0 ? R * 0.32 : R;
      this.body.addShape(new CANNON.Sphere(r), new CANNON.Vec3(x * 0.95, r, z));
    }
    physics.addBody(this.body);
    this.reset(at);
    void T;
  }
  reset(at: Spawn) {
    this.body.position.set(at.x, 0.02, at.z);
    this.body.quaternion.setFromEuler(0, at.heading, 0);
    this.body.velocity.setZero();
    this.body.angularVelocity.setZero();
    this.sync();
  }
  private local(v: CANNON.Vec3) { return this.body.quaternion.inverse().vmult(v); }
  /** Set by the ROS 2 bridge while /cmd_vel commands arrive (m/s, rad/s; x forward, y left). */
  rosTwist: { vx: number; vy: number; wz: number } | null = null;
  step(dt: number) {
    const sim = this.ctx.sim();
    const running = !!sim?.running;
    const sp: Record<string, number> = {};
    Object.assign(sp, running ? this.motorSpeeds(sim) : {});
    this.speeds = sp;
    const q = this.body.quaternion;
    const up = q.vmult(new CANNON.Vec3(0, 1, 0));
    const grounded = up.y > 0.7 && this.body.position.y < this.d.R / 1000 + 0.04;
    const lv = this.local(this.body.velocity);           // x: right, z: backward (forward is −z)
    const w = this.body.angularVelocity.y;
    // Target body motion from wheel speeds (kinematics of each drive type).
    const v = (s: number) => s * this.vmax;
    let vf = 0, vl = 0, wz = 0;
    const track = this.d.track / 1000;
    if (this.cfg.drive === 'mecanum') {
      const [fl, fr, rl, rr] = ['FL', 'FR', 'RL', 'RR'].map((k) => v(sp[k] || 0));
      vf = (fl + fr + rl + rr) / 4;
      vl = (fl - fr - rl + rr) / 4;                       // + = to the right
      wz = (-fl + fr - rl + rr) / (2 * (track + this.d.base / 1000));
    } else if (this.cfg.drive === 'ackermann') {
      vf = v(sp.D || 0);
      const a = servoAngle(sim, this.pins.steer);
      const delta = a === null ? 0 : Math.max(-0.55, Math.min(0.55, ((a - 90) * Math.PI) / 180));
      wz = (vf * Math.tan(delta)) / (this.d.base / 1000);
    } else {
      const vL = v(sp.L || 0), vR = v(sp.R || 0);
      vf = (vL + vR) / 2;
      wz = (vR - vL) / track * (this.cfg.drive === 'tracks' || this.cfg.drive === '4wd' ? 0.8 : 1);
    }
    // ROS 2: /cmd_vel drives the base directly (as diff_drive_controller would), within the robot's limits.
    const tw = this.rosTwist;
    if (tw) {
      vf = Math.max(-this.vmax, Math.min(this.vmax, tw.vx));
      vl = this.cfg.drive === 'mecanum' ? -Math.max(-this.vmax, Math.min(this.vmax, tw.vy)) : 0;
      wz = Math.max(-3, Math.min(3, tw.wz));
    }
    if (grounded) {
      const g = 9.81, mu = this.cfg.drive === 'mecanum' ? 0.7 : 1.0, k = 14;
      const ax = Math.max(-mu * g, Math.min(mu * g, (vl - lv.x) * k));
      const az = Math.max(-mu * g, Math.min(mu * g, (-vf - lv.z) * k));
      const F = q.vmult(new CANNON.Vec3(ax * this.d.mass, 0, az * this.d.mass));
      this.body.applyForce(F);   // at the centre of mass (the point argument is relative to it)
      const I = (this.d.mass * ((this.d.L / 1000) ** 2 + (this.d.W / 1000) ** 2)) / 12;
      const alpha = Math.max(-40, Math.min(40, (wz - w) * 12));
      this.body.applyTorque(new CANNON.Vec3(0, alpha * I, 0));
    }
    // Wheel spin for the model and the encoders.
    const wheelV: Record<string, number> = { L: -lv.z - (w * track) / 2, R: -lv.z + (w * track) / 2 };
    for (const k of ['L', 'R'] as const) {
      this.encAngle[k] += (wheelV[k] / (this.d.R / 1000)) * dt;
      const lvl = Math.floor(Math.abs(this.encAngle[k]) / ((2 * Math.PI) / 40)) % 2;
      if (running) drive(sim, k === 'L' ? this.pins.encL : this.pins.encR, lvl ? CONTROLLERS[this.cfg.controller].vcc : 0);
    }
    this.wheelAngle.L = this.encAngle.L;
    this.wheelAngle.R = this.encAngle.R;
    // Sensors at 60 Hz (ray casts are the costly part of a step).
    if (running && ++this.tick % 4 === 0) this.sense(sim);
  }
  /** Sensors: line sensors from the floor image, ultrasonic and IR by ray casts. */
  /** Motor speeds −1..1 per channel: from the robot's own driver pins (prebuilt). */
  protected motorSpeeds(sim: any): Record<string, number> {
    const sp: Record<string, number> = {};
    for (const m of this.pins.motors) sp[m.id] = bridgeSpeed(sim, m);
    return sp;
  }
  /** The 3D model in the Play area. */
  protected model() { return buildCar(this.cfg, this.d); }
  protected sense(sim: any) {
    const vcc = CONTROLLERS[this.cfg.controller].vcc;
    const p = this.body.position, q = this.body.quaternion;
    const toWorld = (x: number, y: number, z: number) => { const v = q.vmult(new CANNON.Vec3(x, y, z)); return new THREE.Vector3(p.x + v.x, p.y + v.y, p.z + v.z); };
    const front = -this.d.L / 2000;
    const n = this.pins.line.length;
    this.lineState = [];
    for (let i = 0; i < n; i++) {
      const x = n === 5 ? (i - 2) * 0.015 : (i - 1) * 0.016;
      const s = toWorld(x, 0, front + 0.014);
      const b = this.ctx.floor(s.x, s.z);
      const black = b < 0.45;
      this.lineState.push(black ? 1 : 0);
      // Module output: HIGH over the black line (no reflection), LOW on white; analog follows the darkness.
      drive(sim, this.pins.line[i], vcc * (black ? 0.9 + (0.45 - b) * 0.2 : 0.08 + (1 - b) * 0.3));
    }
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
    if (this.pins.echo !== null) {
      const a = servoAngle(sim, this.pins.scan);
      const dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a === null ? 0 : ((a - 90) * Math.PI) / 180);
      const from = toWorld(0, this.d.R / 1000 + 0.03, front - 0.005);
      this.lastDist = this.ctx.ray(from, dir, 4.0, this.mesh);
      const trig = this.pins.trig;
      sim.pulse.set(this.pins.echo, () => {
        const t = trig !== null ? sim.pins.get(trig) : null;
        if (t && t.lastHigh !== undefined && sim.t - t.lastHigh > 60 && t.out !== 1) return 0;   // no trigger pulse: no echo
        return this.lastDist <= 4 ? Math.round(this.lastDist * 100 * 58.3) : 0;
      });
    }
    for (const [pin, side] of [[this.pins.irL, -1], [this.pins.irR, 1]] as const) {
      if (pin === null) continue;
      const dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -side * 0.45);
      const dist = this.ctx.ray(toWorld(side * this.d.W / 2400, this.d.R / 1000 + 0.01, front), dir, 0.15, this.mesh);
      drive(sim, pin, dist < 0.15 ? 0 : vcc);   // LOW = obstacle (active-low comparator output)
    }
  }
  sync() {
    if (!this.mesh) return;
    this.mesh.position.copy(this.body.position as any);
    this.mesh.quaternion.copy(this.body.quaternion as any);
    const sim = this.ctx.sim();
    for (const w of this.mesh.userData.wheels || []) {
      if (w.axis === 'z') continue;   // chassis-kit wheels (built from scratch) spin in ScratchCar.sync
      const side = w.ch === 'L' || w.ch === 'FL' || w.ch === 'RL' ? 'L' : 'R';
      w.obj.rotation.x = -(this.wheelAngle[side] || 0) * (this.d.R / w.R);
    }
    const a = servoAngle(sim, this.pins.scan);
    if (a !== null && this.mesh.userData.scan) this.mesh.userData.scan.rotation.y = ((a - 90) * Math.PI) / 180;
    const st = servoAngle(sim, this.pins.steer);
    for (const s of this.mesh.userData.steer || []) s.rotation.y = st === null ? 0 : -((st - 90) * Math.PI) / 180 * 0.6;
  }
  dispose() {
    this.ctx.physics.removeBody(this.body);
    this.mesh?.removeFromParent();
    const p = this.pins;
    release(this.ctx.sim(), [...p.line, p.echo, p.irL, p.irR, p.encL, p.encR]);
  }
  position() { return new THREE.Vector3(this.body.position.x, this.body.position.y, this.body.position.z); }
  heading() { const e = new CANNON.Vec3(); this.body.quaternion.toEuler(e); return e.y; }
  size() { return this.d.L / 1000; }
  hasCamera() { return this.cfg.camera; }
  forward() { const q = this.body.quaternion; return new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)); }
  solids() { return this.mesh ? [this.mesh] : []; }
  cameraPose() {
    const cam = this.mesh?.userData.camera as THREE.Object3D | undefined;
    const p = this.position(), q = new THREE.Quaternion(this.body.quaternion.x, this.body.quaternion.y, this.body.quaternion.z, this.body.quaternion.w);
    if (cam) { cam.updateWorldMatrix(true, false); const pos = new THREE.Vector3(); const quat = new THREE.Quaternion(); cam.getWorldPosition(pos); cam.getWorldQuaternion(quat); return { pos, quat, fov: 62 }; }
    const pos = p.clone().add(new THREE.Vector3(0, 0.08, -this.d.L / 2000).applyQuaternion(q));
    return { pos, quat: q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.25)), fov: 62 };
  }
  telemetry() {
    const v = this.body.velocity;
    const t: Record<string, string> = {
      Speed: `${Math.hypot(v.x, v.z).toFixed(2)} m/s`,
      Heading: `${Math.round(((-this.heading() * 180) / Math.PI + 360) % 360)}°`,
      Motors: Object.entries(this.speeds).map(([k, s]) => `${k} ${Math.round(s * 100)}%`).join(' '),
    };
    if (this.pins.echo !== null) t.Ultrasonic = Number.isFinite(this.lastDist) ? `${(this.lastDist * 100).toFixed(0)} cm` : '> 400 cm';
    if (this.lineState.length) t.Line = this.lineState.map((b) => (b ? '■' : '□')).join('');
    return t;
  }
}

registerRobotProvider((state) => Object.values(state.parts as Record<string, any>).filter((p) => isCar(p.type)).map((p) => ({
  id: p.id, sig: `${p.type}|${MODEL_PROPS.map((k) => p.props[k]).join(',')}`,
  make: (ctx: PlayCtx) => new CarRobot(p.id, p.props, carController(p.type), ctx),
})));

registerBenchDocs((state) => Object.values(state.parts as Record<string, any>).filter((p) => isCar(p.type)).map((p) => {
  const cfg = carCfg(p.props, carController(p.type));
  return { id: `bench-${p.id}`, title: `${CAR_CLASSES[cfg.style].label}`, summary: `On your bench · ${CONTROLLERS[cfg.controller].label} · parts, pin map, code, testing`, icon: 'robot', group: 'On your bench' as const, body: () => carDoc(cfg, carPins(cfg), topSpeed(cfg), state.code?.lang) + `

## Build it step by step (2D circuit)
Every component as a separate part, wired exactly as this robot. **Properties › Break into components** puts this build on your bench.

\`\`\`circuit
${JSON.stringify({ robot: p.type, props: p.props })}
\`\`\`
` };
}));

export { COMPARE_NOTE, topSpeed };

// ---------------------------------------------------------------- built from scratch: a chassis kit + your wiring
// The motors turn with the real voltage across each motor's terminals (from the circuit you wired), and the
// sensors on the bench (line sensors, HC-SR04, IR obstacle) read the arena: their readings are written into
// the parts, so your code reads them exactly as it would from the real sensors.
const LINE_TYPES = ['line-tcrt5000', 'ky-033', 'line-5ch'];
class ScratchCar extends CarRobot {
  chassisId: string;
  four: boolean;
  private solveTick = 0;
  private cached: Record<string, number> = {};
  constructor(id: string, chassis: any, ctx: PlayCtx) {
    const four = chassis.type === 'chassis-4wd';
    const parts = Object.values(ctx.store.state.parts as Record<string, any>);
    super(id, { style: four ? 'smart4wd' : 'edu2wd', drive: four ? '4wd' : '2wd', line: 0, sonar: parts.some((p) => p.type === 'hc-sr04'), scan: false, mode: 'kit' }, 'uno', ctx);
    this.chassisId = chassis.id;
    this.four = four;
    this.name = four ? 'Your 4WD car (from scratch)' : 'Your 2WD car (from scratch)';
    // No pins of its own: speeds come from the circuit, sensors are the bench parts.
    this.pins = { motors: [], steer: null, line: [], trig: null, echo: null, scan: null, irL: null, irR: null, encL: null, encR: null };
  }
  protected model() {
    const def = partDef(this.ctx.store.state.parts[this.chassisId]?.type || 'chassis-2wd');
    const g = def.build({}) as THREE.Object3D;
    // Everything standing on the chassis deck (board, driver, battery, sensors …) rides along, as built.
    const w = this.ctx.world, st = this.ctx.store.state, base = w.poses.get(this.chassisId);
    if (base) for (const id of w.childrenOf(this.chassisId) as string[]) {
      const p = st.parts[id], pose = w.poses.get(id), cd = p && partDef(p.type);
      if (!cd?.build || !pose) continue;
      const m = cd.build({ ...(cd.defaults || {}), ...p.props }) as THREE.Object3D;
      // Chassis-local position (undo the chassis' quarter turns).
      const dx = pose.x - base.x, dz = pose.z - base.z, k = ((base.rot % 4) + 4) % 4;
      const [lx, lz] = k === 0 ? [dx, dz] : k === 1 ? [-dz, dx] : k === 2 ? [-dx, -dz] : [dz, -dx];
      m.position.set(lx, pose.y, lz);
      m.rotation.y = ((pose.rot - base.rot) * Math.PI) / 2;
      g.add(m);
    }
    // The chassis kit's wheels spin about z in its own model (forward = +x): turn it to face −z.
    const wrap = new THREE.Group();
    g.rotation.y = Math.PI / 2;
    g.position.y = -this.d.R * 0;
    wrap.add(g);
    wrap.userData.wheels = Object.entries((g as any).userData.wheels || {}).map(([k, obj]) => ({ obj, ch: k.endsWith('L') ? 'L' : 'R', R: this.d.R, axis: 'z' }));
    return wrap;
  }
  protected motorSpeeds(sim: any) {
    // Re-read the circuit 60 times a second (the solve is the costly part).
    if (this.solveTick++ % 4 === 0 && sim?.running) {
      const part = this.ctx.store.state.parts[this.chassisId];
      const res = sim.result || sim.solve?.();
      if (part && res) {
        const c = sim.ctxFor(part, res);
        const v = (a: string) => Math.max(-1.3, Math.min(1.3, c.vd(`${a}+`, `${a}-`) / 6));
        this.cached = this.four ? { L: (v('FL') + v('RL')) / 2, R: (v('FR') + v('RR')) / 2 } : { L: v('L'), R: v('R') };
      }
    }
    return this.cached;
  }
  protected sense(sim: any) {
    const parts = Object.values(this.ctx.store.state.parts as Record<string, any>);
    const p = this.body.position, q = this.body.quaternion;
    const toWorld = (x: number, z: number) => { const v = q.vmult(new CANNON.Vec3(x, 0, z)); return { x: p.x + v.x, z: p.z + v.z }; };
    const front = -this.d.L / 2000;
    // Line sensors, left to right as they are placed on the bench.
    // Fitted across the front of the chassis (a column along z: +z is the car's right side), or laid out in a
    // row along x beside it on the bench.
    const found = parts.filter((x) => LINE_TYPES.includes(x.type));
    const spread = (k: 'x' | 'z') => Math.max(...found.map((p) => p[k])) - Math.min(...found.map((p) => p[k]));
    const lines = found.sort(found.length > 1 && spread('z') > spread('x') ? (a, b) => a.z - b.z : (a, b) => a.x - b.x);
    const singles = lines.filter((x) => x.type !== 'line-5ch');
    let changed = false;
    const set = (part: any, k: string, v: unknown) => { if (part.props[k] !== v) { part.props[k] = v; changed = true; } };
    this.lineState = [];
    singles.forEach((part, i) => {
      const x = (i - (singles.length - 1) / 2) * 0.016;
      const s = toWorld(x, front + 0.014);
      const black = this.ctx.floor(s.x, s.z) < 0.45;
      this.lineState.push(black ? 1 : 0);
      if (part.type === 'ky-033') set(part, 'black', black ? 100 : 0);
      else set(part, 'reflect', black ? 5 : 90);
    });
    for (const part of lines.filter((x) => x.type === 'line-5ch')) {
      let hit = 0;
      for (let i = 0; i < 5; i++) { const s = toWorld((i - 2) * 0.015, front + 0.014); if (this.ctx.floor(s.x, s.z) < 0.45) { hit = i + 1; break; } }
      set(part, 'line', hit);
    }
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
    for (const part of parts.filter((x) => x.type === 'hc-sr04')) {
      const from = new THREE.Vector3(p.x, p.y + this.d.R / 1000 + 0.03, p.z).addScaledVector(fwd, -front + 0.005);
      this.lastDist = this.ctx.ray(from, fwd, 4, this.mesh);
      set(part, 'cm', Number.isFinite(this.lastDist) ? Math.max(2, Math.min(400, Math.round(this.lastDist * 100))) : 400);
    }
    for (const part of parts.filter((x) => x.type === 'ir-obstacle')) {
      const chp = this.ctx.store.state.parts[this.chassisId], dx = part.x - (chp?.x ?? 0), dz = part.z - (chp?.z ?? 0);
      const side = (Math.abs(dz) > Math.abs(dx) ? dz : dx) < 0 ? -1 : 1;
      const dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -side * 0.45);
      const d = this.ctx.ray(new THREE.Vector3(p.x, p.y + 0.04, p.z).addScaledVector(fwd, -front), dir, 0.15, this.mesh);
      set(part, 'obstacle', d < 0.15 ? 1 : 0);
    }
    if (changed && sim) sim.dirty = true;   // re-solve the circuit with the new sensor readings
  }
  sync() {
    super.sync();
    for (const w of this.mesh?.userData.wheels || []) if (w.axis === 'z') w.obj.rotation.z = -(this.wheelAngle[w.ch === 'L' ? 'L' : 'R'] || 0);
  }
}

registerRobotProvider((state, world) => Object.values(state.parts as Record<string, any>).filter((p) => p.type === 'chassis-2wd' || p.type === 'chassis-4wd').map((p) => ({
  id: p.id, sig: `${p.type}|scratch|${Object.values(state.parts as Record<string, any>).filter((x) => LINE_TYPES.includes(x.type) || x.type === 'hc-sr04').length}|${(world?.childrenOf(p.id) || []).map((c: string) => `${c}:${Math.round(state.parts[c]?.x)},${Math.round(state.parts[c]?.z)}`).join(';')}`,
  make: (ctx: PlayCtx) => new ScratchCar(p.id, p, ctx),
})));
