// Prebuilt robot arm: one configurable part (Properties: class, kit / professional, degrees of freedom,
// gripper, servo driver, camera, controller board). The board inside runs the user's code; servos are driven
// straight from pins (Servo library / PWM) or through a PCA9685 (Adafruit_PWMServoDriver / ServoKit).
// In the Play area the joints follow the servo pulses at the servo's real speed and the gripper picks objects.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { CONTROLLERS, PinAlloc, servoAngle, isDriven, dutyOf, COMPARE_NOTE, type ControllerId } from './common.ts';
import { buildArm } from './arm-model.ts';
import { buildScara, buildDelta, poseScara, poseDelta } from './arm-par.ts';
import { registerRobotProvider, type PlayCtx, type PlayRobot, type Spawn } from '../play/robots.ts';
import { registerBenchDocs } from '../docs/registry.ts';
import { nodeKey } from '../circuit/netlist.ts';
import { armStarter } from './arm-code.ts';
import { armDoc } from './arm-docs.ts';

export type ArmStyle = 'desk4' | 'servo6' | 'cobot6' | 'scara4' | 'delta3';
/** serial: a jointed arm (base, shoulder, elbow …); scara: two horizontal links + a lift; delta: three parallel arms. */
export type ArmKind = 'serial' | 'scara' | 'delta';
export interface ArmCfg {
  mode: 'kit' | 'pro'; style: ArmStyle; kind: ArmKind; dof: 3 | 4 | 5 | 6; gripper: 'claw' | 'parallel' | 'vacuum';
  driver: 'direct' | 'pca9685'; camera: boolean; color: string; controller: ControllerId;
  /** Starter program: sort the cubes at known places, or find them with the camera. */
  program: 'sort' | 'vision';
  /** Your own arm (Robot arm designer): link lengths and servos instead of the class's. */
  custom?: Partial<ArmDims>;
}
/** Link lengths (mm): base height H to the shoulder axis, L1 shoulder→elbow, L2 elbow→wrist, L3 wrist→gripper tip. */
export interface ArmDims {
  H: number; L1: number; L2: number; L3: number; servo: 'sg90' | 'mg996r' | 'cobot'; speed: number; mass: number; payload: number;
  /** Radius of the base body in the Play area (mm; 0 = none). */
  baseR?: number;
  /** SCARA: tip height at lift 0° and the lift stroke (mm). */
  zTop?: number; stroke?: number;
  /** Delta: servo plate height, servo radius, upper arm, lower rods, effector radius (mm). */
  hb?: number; rb?: number; a?: number; b?: number; re?: number;
}

export const ARM_CLASSES: Record<ArmStyle, { label: string; kind: ArmKind; dof: 3 | 4 | 5 | 6; dims: ArmDims; color: string; compare: string; blurb: string }> = {
  desk4: { label: 'Desktop servo arm (kit, 3–4 DOF)', kind: 'serial', dof: 4, color: '#e17055', compare: 'small acrylic servo arms (e.g. MeArm, the small uArm-class arms)',
    blurb: 'Four SG90 micro servos: base, shoulder, elbow and a claw. A parallel linkage keeps the claw level. The classic first robot arm.',
    dims: { H: 58, L1: 80, L2: 80, L3: 58, servo: 'sg90', speed: 600, mass: 0.25, payload: 0.03 } },
  servo6: { label: 'Desktop 6-DOF metal-gear servo arm', kind: 'serial', dof: 6, color: '#2d3436', compare: 'aluminium 6-DOF servo arms (e.g. Hiwonder / LewanSoul xArm, Waveshare RoArm, SunFounder 6-DOF kits)',
    blurb: 'Six MG996R metal-gear servos on aluminium brackets: base, shoulder, elbow, wrist pitch, wrist roll and gripper.',
    dims: { H: 78, L1: 105, L2: 100, L3: 80, servo: 'mg996r', speed: 300, mass: 1.1, payload: 0.25 } },
  cobot6: { label: 'Collaborative 6-axis arm (industrial class)', kind: 'serial', dof: 6, color: '#dfe6e9', compare: 'collaborative robot arms (e.g. Universal Robots UR3e, Kinova Gen3 lite, UFACTORY xArm 6)',
    blurb: 'A cobot: six joints in smooth housings, made to work safely next to people. Here its joints take servo-style commands like the smaller arms, so the same code drives it.',
    dims: { H: 150, L1: 260, L2: 240, L3: 110, servo: 'cobot', speed: 180, mass: 11, payload: 3 } },
  scara4: { label: 'SCARA 4-axis arm (assembly class)', kind: 'scara', dof: 4, color: '#f5f6fa', compare: 'SCARA robots (e.g. Epson T-series, Yamaha YK-XE, Dobot MG400 class)',
    blurb: 'Selective Compliance Assembly Robot Arm: two horizontal links swing like a human arm on a table, a vertical lift moves the tool up and down and a roll axis turns it. Fast and stiff for pick-and-place and assembly.',
    dims: { H: 170, L1: 120, L2: 100, L3: 60, servo: 'mg996r', speed: 300, mass: 4, payload: 0.5, baseR: 40, zTop: 110, stroke: 110 } },
  delta3: { label: 'Delta pick-and-place robot (parallel)', kind: 'delta', dof: 3, color: '#dfe6e9', compare: 'delta "spider" robots (e.g. ABB FlexPicker IRB 360, FANUC M-1iA, desktop delta kits)',
    blurb: 'Three motors on a top plate swing three light arms; parallelogram rods keep the tool level. The fastest pick-and-place robot: used to sort chocolates and parcels on conveyors.',
    dims: { H: 40, L1: 120, L2: 260, L3: 40, servo: 'mg996r', speed: 500, mass: 3, payload: 0.2, baseR: 0, hb: 280, rb: 60, a: 120, b: 260, re: 25 } },
};
export const JOINTS: Record<3 | 4 | 5 | 6, string[]> = {
  3: ['base', 'shoulder', 'elbow'],
  4: ['base', 'shoulder', 'elbow', 'gripper'],
  5: ['base', 'shoulder', 'elbow', 'wrist', 'gripper'],
  6: ['base', 'shoulder', 'elbow', 'wrist', 'roll', 'gripper'],
};
export const HOME: Record<string, number> = { base: 90, shoulder: 90, elbow: 90, wrist: 90, roll: 90, gripper: 30, lift: 40, arm1: 110, arm2: 110, arm3: 110 };
/** The servos of an arm, in order (the gripper servo last; none with a vacuum cup). */
export function jointsOf(cfg: ArmCfg) {
  const list = cfg.kind === 'scara' ? ['base', 'elbow', 'lift', 'roll', 'gripper'] : cfg.kind === 'delta' ? ['arm1', 'arm2', 'arm3', 'gripper'] : JOINTS[cfg.dof];
  return list.filter((j) => !(j === 'gripper' && cfg.gripper === 'vacuum'));
}

export function armCfg(props: Record<string, any> = {}, controller: ControllerId): ArmCfg {
  const style = (ARM_CLASSES[props.style as ArmStyle] ? props.style : 'desk4') as ArmStyle;
  const kind = ARM_CLASSES[style].kind;
  // SCARA and delta have a fixed number of axes; a 3-DOF serial arm carries a vacuum cup (no gripper servo).
  const dof = kind !== 'serial' ? ARM_CLASSES[style].dof : [3, 4, 5, 6].includes(Number(props.dof)) ? Number(props.dof) as 3 | 4 | 5 | 6 : ARM_CLASSES[style].dof;
  return {
    mode: props.mode === 'pro' ? 'pro' : style === 'cobot6' || style === 'scara4' || style === 'delta3' ? (props.mode === 'kit' ? 'kit' : 'pro') : 'kit', style, kind, dof,
    gripper: kind === 'serial' && dof === 3 ? 'vacuum' : props.gripper === 'vacuum' || props.gripper === 'parallel' ? props.gripper : 'claw',
    // A Raspberry Pi has only two hardware PWM channels: its servos always go through a PCA9685.
    driver: controller === 'rpi' || props.driver === 'pca9685' ? 'pca9685' : 'direct',
    camera: !!props.camera, color: props.color || ARM_CLASSES[style].color, controller,
    program: props.program === 'vision' ? 'vision' : 'sort',
    ...(props.custom ? { custom: props.custom } : {}),
  };
}
export const armDims = (cfg: ArmCfg): ArmDims => (cfg.custom ? { ...ARM_CLASSES[cfg.style].dims, ...cfg.custom } : ARM_CLASSES[cfg.style].dims);

export interface ArmPins { servos: { joint: string; gpio: number | null; ch: number | null }[]; pump: number | null; sda: number | null; scl: number | null }
export function armPins(cfg: ArmCfg) {
  const c = CONTROLLERS[cfg.controller];
  const al = new PinAlloc(c);
  const joints = jointsOf(cfg);
  let sda: number | null = null, scl: number | null = null;
  if (cfg.driver === 'pca9685') {
    const i2c = { uno: [18, 19], esp32: [21, 22], pico: [4, 5], rpi: [2, 3] }[cfg.controller];
    sda = i2c[0]; scl = i2c[1];
    const info = (g: number) => c.mcu.byGpio.get(g);
    al.map.push({ fn: 'PCA9685 SDA (I2C data)', gpio: sda, net: info(sda)?.net ?? `GPIO${sda}`, code: info(sda)?.code ?? String(sda) });
    al.map.push({ fn: 'PCA9685 SCL (I2C clock)', gpio: scl, net: info(scl)?.net ?? `GPIO${scl}`, code: info(scl)?.code ?? String(scl) });
    al.used.add(sda); al.used.add(scl);
  }
  const servos = joints.map((joint, i) => cfg.driver === 'pca9685'
    ? { joint, gpio: null, ch: i }
    : { joint, gpio: al.take(`${joint} servo (signal)`, cfg.controller === 'uno' ? 'any' : 'pwm'), ch: null });
  const pump = cfg.gripper === 'vacuum' ? al.take('vacuum pump (MOSFET / relay IN)') : null;
  // C++ camera program: an AI vision camera on the I2C bus (shared with the PCA9685 when there is one).
  if (armVision(cfg) && cfg.controller !== 'rpi' && sda === null) {
    const i2c = { uno: [18, 19], esp32: [21, 22], pico: [4, 5], rpi: [2, 3] }[cfg.controller];
    sda = i2c[0]; scl = i2c[1];
    const info = (g: number) => c.mcu.byGpio.get(g);
    al.map.push({ fn: 'AI camera SDA (I2C data)', gpio: sda, net: info(sda)?.net ?? `GPIO${sda}`, code: info(sda)?.code ?? String(sda) });
    al.map.push({ fn: 'AI camera SCL (I2C clock)', gpio: scl, net: info(scl)?.net ?? `GPIO${scl}`, code: info(scl)?.code ?? String(scl) });
  }
  return { pins: { servos, pump, sda, scl } as ArmPins, alloc: al };
}

/** Commanded servo angle of a joint (null = no pulses). PCA9685 channels use the same 500–2500 µs scale as servos. */
export function jointCommand(sim: any, s: { gpio: number | null; ch: number | null }) {
  if (s.ch !== null) { const us = sim?.pca?.get(s.ch); return us === undefined ? null : Math.max(0, Math.min(180, ((us - 500) / 2000) * 180)); }
  return servoAngle(sim, s.gpio);
}

// ---------------------------------------------------------------- part definitions
const inspector = (ctrl: ControllerId) => [
  { key: 'controller', label: 'Controller board', type: 'select', static: true, swap: { uno: 'robot-arm', esp32: 'robot-arm-esp32', pico: 'robot-arm-pico', rpi: 'robot-arm-rpi' },
    value: ctrl, options: Object.values(CONTROLLERS).map((c) => ({ value: c.id, label: c.label })) },
  { key: 'style', label: 'Company / class', type: 'select', static: true, options: Object.entries(ARM_CLASSES).map(([value, c]) => ({ value, label: c.label })) },
  { key: 'mode', label: 'Build', type: 'select', static: true, options: [{ value: 'kit', label: 'Kit (servos and brackets visible)' }, { value: 'pro', label: 'Professional (covered joints)' }] },
  { key: 'dof', label: 'Degrees of freedom (jointed arms)', type: 'select', static: true, options: [{ value: 'auto', label: 'As the class' }, { value: 3, label: '3 — base, shoulder, elbow + suction cup' }, { value: 4, label: '4 — base, shoulder, elbow, gripper' }, { value: 5, label: '5 — + wrist pitch' }, { value: 6, label: '6 — + wrist pitch and roll' }] },
  { key: 'gripper', label: 'Gripper', type: 'select', static: true, options: [{ value: 'claw', label: 'Claw (servo)' }, { value: 'parallel', label: 'Parallel jaw (servo)' }, { value: 'vacuum', label: 'Vacuum suction cup (pump)' }] },
  { key: 'driver', label: 'Servo driver', type: 'select', static: true, options: [{ value: 'direct', label: 'Direct from board pins' }, { value: 'pca9685', label: 'PCA9685 16-channel (I2C)' }] },
  { key: 'camera', label: 'Camera on the wrist', type: 'toggle', static: true },
  { key: 'program', label: 'Starter program', type: 'select', static: true, options: [{ value: 'sort', label: 'Sort the cubes (known places)' }, { value: 'vision', label: 'Find and sort by colour (camera)' }] },
  { key: 'ros', label: 'ROS 2 interface (topics, TF, actions)', type: 'toggle' },
  { key: 'rosNs', label: 'ROS 2 namespace', type: 'select', options: [{ value: '', label: '(none)' }, { value: '/robot1', label: '/robot1' }, { value: '/robot2', label: '/robot2' }, { value: '/robot3', label: '/robot3' }] },
];
const MODEL_PROPS = ['style', 'mode', 'dof', 'gripper', 'driver', 'camera', 'color'];
/** The camera program needs a camera that can look straight down over the work area. */
export const armVision = (cfg: ArmCfg) => cfg.program === 'vision' && cfg.camera && cfg.style !== 'desk4' && (cfg.kind !== 'serial' || cfg.dof >= 5);

function armDef(type: string, ctrl: ControllerId) {
  const c = CONTROLLERS[ctrl];
  return {
    type, name: `Robot arm (${c.label.split(' (')[0]})`, category: 'Robots', simulated: true, robot: 'arm', controller: ctrl,
    hidden: ctrl !== 'uno',
    description: 'Prebuilt robot arm: servos, gripper and a controller board, already wired. Change the class, degrees of freedom, gripper, servo driver and board in Properties; test it in the Play area (Pick & place). Its doc (parts, pin map, IK, code) is in Docs.',
    aliases: ['robot arm', 'robotic arm', 'servo arm', 'manipulator', 'pick and place', 'cobot', 'robot'],
    mcu: c.mcu,
    defaults: { style: 'desk4', mode: 'kit', dof: 'auto', gripper: 'claw', driver: ctrl === 'rpi' ? 'pca9685' : 'direct', camera: false },
    modelProps: MODEL_PROPS,
    inspector: inspector(ctrl),
    pins: () => [],
    build: (props: any) => { const cfg = armCfg(props, ctrl); return buildAnyArm(cfg, armDims(cfg)); },
    specs: (props: any) => {
      const cfg = armCfg(props, ctrl), d = armDims(cfg);
      return {
        Class: ARM_CLASSES[cfg.style].label, Type: { serial: 'jointed (serial)', scara: 'SCARA', delta: 'delta (parallel)' }[cfg.kind], 'Degrees of freedom': `${cfg.dof}`, Reach: cfg.kind === 'delta' ? 'Ø 400 mm work area' : `${d.L1 + d.L2 + (cfg.kind === 'scara' ? 0 : d.L3)} mm`, Payload: `${d.payload * 1000} g`,
        Servos: d.servo === 'sg90' ? 'SG90 micro (1.8 kg·cm)' : d.servo === 'mg996r' ? 'MG996R metal gear (11 kg·cm)' : 'Integrated joint drives',
        Gripper: cfg.gripper, 'Servo driver': cfg.driver === 'pca9685' ? 'PCA9685 (I2C, address 0x40)' : 'Board pins', Controller: c.label,
      };
    },
    summary: (props: any) => `${ARM_CLASSES[armCfg(props, ctrl).style].label} · ${c.label.split(' (')[0]}`,
    starterCode: (props: any, lang: string) => armStarter(armCfg(props, ctrl), lang),
    visual(ctx: any, g: THREE.Object3D) {
      const cfg = armCfg(ctx.props, ctrl), { pins } = armPins(cfg);
      const st = ctx.state;
      const rate = armDims(cfg).speed * (ctx.dt / 1000);
      for (const s of pins.servos) {
        const want = jointCommand(ctx.sim, s);
        const cur = st[s.joint] ?? HOME[s.joint];
        st[s.joint] = want === null ? cur : cur + Math.max(-rate, Math.min(rate, want - cur));
      }
      if (pins.pump !== null) st.pump = isDriven(ctx.sim, pins.pump) && dutyOf(ctx.sim, pins.pump) > 0.5;
      poseArm(g, cfg, st);
    },
    reset: (g: THREE.Object3D, props: any) => poseArm(g, armCfg(props || {}, ctrl), {}),
  };
}
export const ROBOT_ARM_PARTS = (['uno', 'esp32', 'pico', 'rpi'] as ControllerId[]).map((c) => armDef(c === 'uno' ? 'robot-arm' : `robot-arm-${c}`, c));
export const isArm = (type: string) => /^robot-arm/.test(type);
export const armController = (type: string): ControllerId => (type === 'robot-arm' ? 'uno' : (type.slice(10) as ControllerId));

/** The model of any arm kind. */
export function buildAnyArm(cfg: ArmCfg, d: ArmDims, opts: { bare?: boolean } = {}) {
  return cfg.kind === 'scara' ? buildScara(cfg, d) : cfg.kind === 'delta' ? buildDelta(cfg, d) : buildArm(cfg, d, opts);
}

/** Set the joints of the model from angles (degrees, servo convention: 90 = home). */
export function poseArm(g: THREE.Object3D, cfg: ArmCfg, a: Record<string, number>) {
  const u = g.userData;
  const v = (k: string) => (a[k] ?? HOME[k]);
  const rad = (d: number) => (d * Math.PI) / 180;
  if (u.kind === 'scara' || u.kind === 'delta') {
    (u.kind === 'scara' ? poseScara : poseDelta)(g, armDims(cfg), v);
    const open = Math.max(0, Math.min(1, (110 - v('gripper')) / 80));
    for (const f of u.fingers || []) f.position.x = f.userData.side * (f.userData.closed + open * f.userData.travel);
    if (u.cup) u.cup.material.emissiveIntensity = a.pump ? 0.6 : 0;
    return;
  }
  if (!u.yaw) return;
  u.yaw.rotation.y = rad(v('base') - 90);
  const e1 = rad(v('shoulder'));                  // elevation of the upper arm
  u.shoulder.rotation.x = e1 - Math.PI / 2;
  const rel2 = rad(v('elbow') - 180);              // forearm relative to the upper arm
  u.elbow.rotation.x = rel2;
  const l2 = e1 + rel2;
  u.wrist.rotation.x = cfg.dof <= 4 ? -l2 : rad(v('wrist') - 90);   // 3–4 DOF: a parallel linkage keeps the tool level
  if (u.roll) u.roll.rotation.y = rad(v('roll') - 90);
  const open = Math.max(0, Math.min(1, (110 - v('gripper')) / 80));
  for (const f of u.fingers || []) f.position.x = f.userData.side * (f.userData.closed + open * f.userData.travel);
  if (u.cup) u.cup.material.emissiveIntensity = a.pump ? 0.6 : 0;
}

// ---------------------------------------------------------------- Play area robot
class ArmRobot implements PlayRobot {
  /** Joint targets (degrees, 90 = home) from ROS 2 (/joint_trajectory, follow_joint_trajectory). */
  rosJoints: Record<string, number> | null = null;
  /** A scratch build shows the frame kit only (its board and wiring are your own parts on the bench). */
  protected bare = false;
  kind = 'arm' as const;
  id: string; props: any; ctx: PlayCtx;
  name: string;
  cfg: ArmCfg; d: ArmDims; pins: ArmPins;
  mesh!: THREE.Object3D;
  base!: CANNON.Body;
  links: { body: CANNON.Body; obj: THREE.Object3D; half: THREE.Vector3 }[] = [];
  angles: Record<string, number> = { ...HOME };
  vel: Record<string, number> = {};
  held: { body: CANNON.Body; offset: THREE.Vector3 } | null = null;
  spawnAt: Spawn = { x: 0, z: 0, heading: 0 };
  constructor(id: string, props: any, ctrl: ControllerId, ctx: PlayCtx) {
    this.id = id; this.props = props; this.ctx = ctx;
    this.cfg = armCfg(props, ctrl);
    this.d = armDims(this.cfg);
    this.pins = armPins(this.cfg).pins;
    this.name = ARM_CLASSES[this.cfg.style].label;
  }
  spawn(at: Spawn) {
    this.spawnAt = at;
    this.mesh = buildAnyArm(this.cfg, this.d, { bare: this.bare });
    this.mesh.scale.setScalar(0.001);
    this.ctx.scene.add(this.mesh);
    // The base is bolted down; each link is a kinematic box that follows the joints (it pushes objects).
    // The base column as modelled (radius 0.42–0.5 H, height 0.45 H for a jointed arm).
    const br = (this.d.baseR ?? this.d.H * 0.5) / 1000;
    this.baseH = (this.d.baseR !== undefined ? this.d.H : this.d.H * 0.45) / 1000;
    this.base = new CANNON.Body({ mass: 0, shape: new CANNON.Cylinder(Math.max(0.001, br * 0.84), Math.max(0.001, br), this.baseH, 16) });
    if (br > 0) this.ctx.physics.addBody(this.base);
    for (const obj of this.mesh.userData.links as THREE.Object3D[]) {
      const half = new THREE.Vector3().copy(obj.userData.half).multiplyScalar(0.001);
      const body = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, shape: new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z)) });
      this.ctx.physics.addBody(body);
      this.links.push({ body, obj, half });
    }
    this.reset(at);
  }
  reset(at: Spawn) {
    this.spawnAt = at;
    this.mesh.position.set(at.x, 0, at.z);
    this.mesh.rotation.y = at.heading;
    this.base.position.set(at.x, this.baseH / 2, at.z);
    this.angles = { ...HOME };
    this.vel = {};
    this.release();
    this.sync();
  }
  step(dt: number) {
    const sim = this.ctx.sim();
    const running = !!sim?.running;
    // Each servo accelerates and brakes (its motor and gearbox have inertia) up to its top speed.
    const vmax = this.d.speed, acc = vmax * 8;
    for (const s of this.pins.servos) {
      const want = this.rosJoints?.[s.joint] ?? (running ? jointCommand(sim, s) : null);
      if (want === null) continue;
      const cur = this.angles[s.joint], v = this.vel[s.joint] || 0;
      const err = want - cur, brake = Math.sqrt(2 * acc * Math.abs(err));   // fastest speed that can still stop in time
      const vWant = Math.sign(err) * Math.min(vmax, brake, Math.abs(err) / dt);
      const v2 = v + Math.max(-acc * dt, Math.min(acc * dt, vWant - v));
      this.vel[s.joint] = v2;
      this.angles[s.joint] = cur + v2 * dt;
    }
    this.angles.pump = running && this.pins.pump !== null && isDriven(sim, this.pins.pump) && dutyOf(sim, this.pins.pump) > 0.5 ? 1 : 0;
    poseArm(this.mesh, this.cfg, this.angles);
    this.mesh.updateMatrixWorld(true);
    // Links follow the model (velocity from the move, so a link sweeping into an object pushes it).
    const p = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const l of this.links) {
      l.obj.getWorldPosition(p);
      l.obj.getWorldQuaternion(q);
      const b = l.body;
      b.velocity.set((p.x - b.position.x) / dt, (p.y - b.position.y) / dt, (p.z - b.position.z) / dt);
      b.position.set(p.x, p.y, p.z);
      b.quaternion.set(q.x, q.y, q.z, q.w);
    }
    if (this.letGo > 0) this.letGo -= dt;
    for (const l of this.links) l.body.collisionResponse = this.letGo <= 0;
    this.grip();
    // A servo arm pushes things at its own speed: never let a deep contact fling an object across the room.
    const max = Math.max(0.6, (this.d.L1 + this.d.L2) * 0.004);
    for (const l of this.ctx.loose()) {
      const v = l.body.velocity, s = v.length();
      if (s > max && l.body.position.distanceTo(this.base.position) < this.size() * 1.6) v.scale(max / s, v);
    }
  }
  /** Grab an object when the gripper closes on it (or the cup touches it with the pump on); let go on opening. */
  private grip() {
    const tip = new THREE.Vector3();
    (this.mesh.userData.tip as THREE.Object3D).getWorldPosition(tip);
    const vacuum = this.cfg.gripper === 'vacuum';
    const closed = vacuum ? this.angles.pump === 1 : this.angles.gripper > 95;
    if (this.held) {
      if (!closed) { this.release(); return; }
      const b = this.held.body;
      b.position.set(tip.x + this.held.offset.x, tip.y + this.held.offset.y, tip.z + this.held.offset.z);
      b.velocity.setZero();
      b.angularVelocity.setZero();
      return;
    }
    if (!closed) return;
    const reach = vacuum ? 0.025 : 0.03 * Math.max(1, this.d.L3 / 58);
    for (const l of this.ctx.loose()) {
      const d = tip.distanceTo(new THREE.Vector3(l.body.position.x, l.body.position.y, l.body.position.z));
      if (d < reach && (l.body.mass || 0) <= this.d.payload + 1e-9) {
        this.held = { body: l.body, offset: new THREE.Vector3(l.body.position.x - tip.x, l.body.position.y - tip.y, l.body.position.z - tip.z) };
        l.body.type = CANNON.Body.KINEMATIC;
        l.body.updateMassProperties();
        return;
      }
    }
  }
  private release() {
    if (!this.held) return;
    const b = this.held.body;
    b.type = CANNON.Body.DYNAMIC;
    b.updateMassProperties();
    b.velocity.setZero();
    b.wakeUp();
    this.held = null;
    this.letGo = 0.3;   // the opening gripper does not shove what it just released
  }
  private letGo = 0;
  private baseH = 0;
  sync() { /* the model is posed in step() */ }
  dispose() {
    this.release();
    if (this.base.world) this.ctx.physics.removeBody(this.base);
    for (const l of this.links) this.ctx.physics.removeBody(l.body);
    this.mesh?.removeFromParent();
  }
  position() { return new THREE.Vector3(this.spawnAt.x, (this.cfg.kind === 'delta' ? (this.d.hb ?? 280) * 0.6 : this.d.H + this.d.L1 * 0.6) / 1000, this.spawnAt.z); }
  heading() { return this.spawnAt.heading; }
  forward() { return new THREE.Vector3(-Math.sin(this.spawnAt.heading), 0, -Math.cos(this.spawnAt.heading)); }
  size() { return (this.d.L1 + this.d.L2) / 1000; }
  hasCamera() { return this.cfg.camera; }
  solids() { return this.mesh ? [this.mesh] : []; }
  cameraPose() {
    const cam = this.mesh?.userData.camera as THREE.Object3D | undefined;
    if (!cam) return null;
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion();
    cam.getWorldPosition(pos);
    cam.getWorldQuaternion(quat);
    return { pos, quat, fov: 66 };
  }
  telemetry() {
    const t: Record<string, string> = {};
    for (const s of this.pins.servos) t[s.joint[0].toUpperCase() + s.joint.slice(1)] = `${Math.round(this.angles[s.joint])}°`;
    if (this.pins.pump !== null) t.Pump = this.angles.pump ? 'on' : 'off';
    t.Holding = this.held ? 'object' : '—';
    return t;
  }
}

registerRobotProvider((state) => Object.values(state.parts as Record<string, any>).filter((p) => isArm(p.type)).map((p) => ({
  id: p.id, sig: `${p.type}|${MODEL_PROPS.map((k) => p.props[k]).join(',')}`,
  make: (ctx: PlayCtx) => new ArmRobot(p.id, p.props, armController(p.type), ctx),
})));

////// ---------------------------------------------------------------- built from scratch: the arm frame kit + your board and wiring
// Two kits: 'frame-arm' = 4-DOF acrylic (4 × SG90), 'frame-arm6' = 6-DOF metal (6 × MG996R) with an AI vision
// camera on the wrist. Like real kits, the servos are plugged into a servo breakout board at the back of the
// base plate: one 3-pin socket per servo (signal, V+, GND), V+ and GND bussed on the board. You wire:
//   - the signal header (one male pin per joint, labelled) to the board's pins,
//   - the SERVO POWER screw terminal (V+ / GND) to a 5–6 V supply, its GND also to the board's GND,
//   - (6-DOF) the 4-pin camera header (SDA, SCL, VCC, GND) to the board's I2C pins.
// Robot arm designer ('frame-arm-d4' / '-d5' / '-d6'): your own arm, with the base height, link lengths,
// servo type and gripper you choose (Properties); the 3D model, the physics, the IK and the starter program
// all follow the design.
export const ARM_KITS: Record<string, { dof: 4 | 5 | 6; base: 'desk4' | 'servo6'; camera: boolean; custom: boolean }> = {
  'frame-arm': { dof: 4, base: 'desk4', camera: false, custom: false },
  'frame-arm6': { dof: 6, base: 'servo6', camera: true, custom: false },
  'frame-arm-d4': { dof: 4, base: 'desk4', camera: false, custom: true },
  'frame-arm-d5': { dof: 5, base: 'servo6', camera: false, custom: true },
  'frame-arm-d6': { dof: 6, base: 'servo6', camera: false, custom: true },
};
const isSix = (type: string) => ARM_KITS[type]?.camera === true;
/** The design of a designer kit, clamped to what the base plate takes. */
export function designOf(props: Record<string, any> = {}): Partial<ArmDims> {
  const n = (k: string, d: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number(props[k] ?? d) || d));
  const servo = props.servo === 'sg90' ? 'sg90' : 'mg996r';
  return { H: n('H', 70, 45, 80), L1: n('L1', 105, 60, 180), L2: n('L2', 100, 60, 180), L3: n('L3', 70, 40, 120), servo, speed: servo === 'sg90' ? 600 : 300, payload: servo === 'sg90' ? 0.03 : 0.2, mass: servo === 'sg90' ? 0.3 : 1 };
}
/** Reach of an arm design (the Pick & place table needs about 230 mm). */
export function reachOf(d: Partial<ArmDims>) { return Math.round((d.L1 || 0) + (d.L2 || 0) + (d.L3 || 0) * 0.88); }
const frameCfg = (type: string, props: Record<string, any> = {}) => {
  const k = ARM_KITS[type] || ARM_KITS['frame-arm'];
  const camera = k.camera && props.camera !== false;
  return {
    style: k.base, mode: 'kit', dof: k.dof, gripper: k.custom && props.gripper === 'parallel' ? 'parallel' : 'claw', driver: 'direct',
    camera, program: camera ? 'vision' : 'sort', ...(k.custom ? { custom: designOf(props) } : {}),
  };
};
const frameJoints = (type: string) => JOINTS[(ARM_KITS[type] || ARM_KITS['frame-arm']).dof];
const JOINT_TAG: Record<string, string> = { base: 'BASE', shoulder: 'SHLD', elbow: 'ELBW', wrist: 'WRST', roll: 'ROLL', gripper: 'GRIP' };
/** Breakout board geometry (frame-local mm): along the back edge of the base plate. */
const BRK = { z: 112, top: 4 + 1.6, pinTop: 4 + 1.6 + 2.5 + 6, pitch: 2.54 };
function breakoutLayout(type: string) {
  const joints = frameJoints(type), P = BRK.pitch;
  const cam = isSix(type);
  // Power terminal on the left, signal header in the middle, camera header on the right (the order of the
  // board pins they go to, so no wire crosses another).
  const sigX0 = -((joints.length - 1) * P) / 2;
  const sig = joints.map((j, i) => ({ joint: j, x: sigX0 + i * P }));
  const pwrX0 = sigX0 - 9 - 5.08;
  const pwr = [{ id: 'SERVO_V', label: 'V+', x: pwrX0 }, { id: 'SERVO_GND', label: 'GND', x: pwrX0 + 5.08 }];
  const camX0 = sigX0 + (joints.length - 1) * P + 7;
  const camPins = cam ? ['SDA', 'SCL', 'VCC', 'GND'].map((k, i) => ({ k, x: camX0 + i * P })) : [];
  const x0 = pwrX0 - 5, x1 = (cam ? camX0 + 3 * P : sigX0 + (joints.length - 1) * P) + 5;
  return { sig, camPins, pwr, x0, x1 };
}
const framePins = (type: string) => {
  const L = breakoutLayout(type);
  const pins: any[] = L.sig.map((s) => ({ id: `${s.joint.toUpperCase()}_SIG`, label: `${s.joint} servo signal`, x: s.x, y: BRK.pinTop, z: BRK.z, kind: 'terminal' as const }));
  for (const p of L.pwr) pins.push({ id: p.id, label: `servo power ${p.label} (screw terminal)`, x: p.x, y: BRK.top + 9, z: BRK.z, kind: 'terminal' as const });
  for (const c of L.camPins) pins.push({ id: `CAM_${c.k}`, label: `wrist camera ${c.k}`, x: c.x, y: BRK.pinTop, z: BRK.z, kind: 'terminal' as const });
  return pins;
};
/** The servo breakout board: PCB, signal / camera headers, the servos' plugs in their sockets, power terminal. */
function buildBreakout(type: string) {
  const L = breakoutLayout(type), P = BRK.pitch, g = new THREE.Group();
  const std = (c: number, r = 0.55, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const pcbMat = std(0x1d3f9c, 0.6), black = std(0x141414, 0.6), gold = std(0xd8b75a, 0.3, 0.9), green = std(0x1f9e4a, 0.5), steel = std(0xb9bec4, 0.35, 0.9);
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y + h / 2, z); o.castShadow = true; g.add(o); return o; };
  const w = L.x1 - L.x0, cx = (L.x0 + L.x1) / 2;
  box(w, 1.6, 22, pcbMat, cx, 4, BRK.z - 2);
  // Silkscreen labels (canvas texture on the PCB).
  const cv = document.createElement('canvas'), K = 12;
  cv.width = Math.round(w * K); cv.height = 22 * K;
  const c2 = cv.getContext('2d')!;
  c2.fillStyle = '#1d3f9c'; c2.fillRect(0, 0, cv.width, cv.height);
  c2.fillStyle = '#fff'; c2.textAlign = 'center'; c2.textBaseline = 'middle';
  const X = (x: number) => (x - L.x0) * K, Z = (z: number) => (z - (BRK.z - 13)) * K;
  c2.font = `700 ${1.5 * K}px sans-serif`;
  for (const s of L.sig) { c2.save(); c2.translate(X(s.x), Z(BRK.z + 3.4)); c2.rotate(-Math.PI / 2); c2.fillText(JOINT_TAG[s.joint] || s.joint, 0, 0); c2.restore(); }
  for (const cp of L.camPins) { c2.save(); c2.translate(X(cp.x), Z(BRK.z + 3.4)); c2.rotate(-Math.PI / 2); c2.fillText(cp.k, 0, 0); c2.restore(); }
  for (const p of L.pwr) c2.fillText(p.label, X(p.x), Z(BRK.z + 5.5));
  c2.font = `800 ${1.7 * K}px sans-serif`;
  c2.fillText('SERVO SIGNALS', X((L.sig[0].x + L.sig[L.sig.length - 1].x) / 2), Z(BRK.z - 9));
  if (L.camPins.length) c2.fillText('CAMERA I2C', X((L.camPins[0].x + L.camPins[3].x) / 2), Z(BRK.z - 9));
  c2.fillText('SERVO POWER 5–6 V', X((L.pwr[0].x + L.pwr[1].x) / 2), Z(BRK.z - 9));
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const silk = new THREE.Mesh(new THREE.PlaneGeometry(w, 22), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  silk.rotation.x = -Math.PI / 2;
  silk.position.set(cx, BRK.top + 0.02, BRK.z - 2);
  g.add(silk);
  // Male header rows (black plastic strip + gold square pins), as the wires plug onto them.
  const header = (xs: number[]) => {
    const a = Math.min(...xs) - P / 2, b = Math.max(...xs) + P / 2;
    box(b - a, 2.5, P, black, (a + b) / 2, BRK.top, BRK.z);
    for (const x of xs) box(0.64, 8.5, 0.64, gold, x, BRK.top - 0.5, BRK.z);
  };
  header(L.sig.map((s) => s.x));
  if (L.camPins.length) header(L.camPins.map((c) => c.x));
  // Each servo's 3-wire cable plugged into its socket behind the signal pin (brown GND, red V+, orange signal).
  for (const s of L.sig) {
    box(P, 6, 3 * P, black, s.x, BRK.top, BRK.z - 8);
    for (const [k, col] of [[-1, 0x6b3a1e], [0, 0xd42a2a], [1, 0xf07c1a]] as const) {
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 18, 8), std(col, 0.6));
      wire.rotation.x = Math.PI / 2 - 0.35;
      wire.position.set(s.x + k * 0.55, BRK.top + 6.5, BRK.z - 8 - 3 * P / 2 - 8.5);
      g.add(wire);
    }
  }
  // Two-way screw terminal for the servo supply.
  for (const p of L.pwr) {
    box(5, 9, 7.5, green, p.x, BRK.top, BRK.z);
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.6, 16), steel);
    screw.position.set(p.x, BRK.top + 9.3, BRK.z + 0.8);
    g.add(screw);
  }
  return g;
}
/** Board pin driving each joint's servo, from the wiring (null: not wired to a board pin). */
function frameServoPins(sim: any, world: any, id: string, type: string) {
  return frameJoints(type).map((joint) => {
    const net = world?.netlist?.netOf.get(nodeKey(id, `${joint.toUpperCase()}_SIG`));
    const g = net === undefined ? undefined : sim?.topo?.().netGpio.get(net);
    return { joint, gpio: g === undefined ? null : g, ch: null };
  });
}
function armFrame(type: string): any {
  const six = isSix(type);
  const n = frameJoints(type).length;
  if (ARM_KITS[type].custom) return designerKit(type, n);
  return {
    type, name: six ? 'Robot arm frame kit 6-DOF (6 × MG996R, wrist camera)' : 'Robot arm frame kit 4-DOF (4 × SG90)', category: 'Frames', simulated: true, leaded: false,
    description: six
      ? 'Metal 6-DOF arm with its six MG996R servos fitted (base, shoulder, elbow, wrist pitch, wrist roll, claw) and an AI vision camera on the wrist. The servos plug into the servo breakout board at the back of the base: wire its SERVO SIGNALS header to your board\'s pins, the SERVO POWER terminal to a 6 V supply (GND also to the board), and the CAMERA I2C header to SDA / SCL.'
      : 'Laser-cut acrylic 4-DOF arm with its four SG90 servos fitted (base, shoulder, elbow, claw). The servos plug into the servo breakout board at the back of the base: wire its SERVO SIGNALS header (BASE, SHLD, ELBW, GRIP) to your board\'s pins and the SERVO POWER terminal to a 5 V supply (GND also to the board), then move it with the Servo library (C++), machine.PWM (MicroPython) or gpiozero / a PCA9685 (Pi). A board or driver dropped on the base plate stands on it.',
    aliases: six ? ['6dof arm kit', 'robot arm frame', 'metal arm kit', 'frame'] : ['robot arm frame', 'arm kit', 'meArm', 'servo arm kit', 'frame'],
    defaults: six ? { camera: true } : {},
    inspector: six ? [{ key: 'camera', label: 'AI vision camera on the wrist', type: 'toggle', static: true }] : [],
    pins: () => framePins(type),
    decks: [{ x0: -95, x1: 95, z0: 30, z1: 98, y: 4, kind: 'plate' }],
    sim(ctx: any) {
      // The servos idle on the bussed supply (each about 10 mA at rest, more while moving).
      ctx.add({ type: 'R', a: ctx.n('SERVO_V'), b: ctx.n('SERVO_GND'), r: (six ? 150 : 500) / n }, 'servos');
      if (frameCfg(type, ctx.props).camera) ctx.add({ type: 'R', a: ctx.n('CAM_VCC'), b: ctx.n('CAM_GND'), r: 25 }, 'camera');
    },
    build: (props?: Record<string, any>) => {
      const cfg = armCfg(frameCfg(type, props), 'uno');
      const g = buildArm(cfg, armDims(cfg), { bare: true });
      g.add(buildBreakout(type));
      return g;
    },
    visual: (ctx: any, g: THREE.Object3D) => kitVisual(type, ctx, g),
    reset: (g: THREE.Object3D, props?: Record<string, any>) => poseArm(g, armCfg(frameCfg(type, props), 'uno'), {}),
    summary: () => (six ? 'Arm frame kit 6-DOF' : 'Arm frame kit 4-DOF'),
    specs: () => (six
      ? { Joints: 'base, shoulder, elbow, wrist pitch, wrist roll, claw', Servos: '6 × MG996R (included)', Connections: 'servo breakout: 6 signal pins, SERVO POWER terminal, camera I2C header', Reach: '330 mm', Payload: '150 g', Power: '6 V, 5 A for the servos', Camera: 'AI vision camera on the wrist (I2C)' }
      : { Joints: 'base, shoulder, elbow, claw', Servos: '4 × SG90 (included)', Connections: 'servo breakout: 4 signal pins, SERVO POWER terminal', Reach: '218 mm', Payload: '30 g', Power: '5 V, 2 A for the servos' }),
  };
}
/** The servos follow the board's pulses (when the servo supply is on). */
function kitVisual(type: string, ctx: any, g: THREE.Object3D) {
  const cfg = armCfg(frameCfg(type, ctx.props), 'uno'), st = ctx.state, rate = armDims(cfg).speed * (ctx.dt / 1000);
  const powered = ctx.vd('SERVO_V', 'SERVO_GND') > 3.5;
  for (const j of frameJoints(type)) {
    const net = ctx.n(`${j.toUpperCase()}_SIG`), gpio = ctx.sim.topo().netGpio.get(net);
    const want = gpio === undefined || !powered ? null : servoAngle(ctx.sim, gpio);
    const cur = st[j] ?? HOME[j];
    st[j] = want === null ? cur : cur + Math.max(-rate, Math.min(rate, want - cur));
  }
  if (!powered && Object.keys(st).length) ctx.warn?.('nopower', 'The servos of the arm have no power: wire the SERVO POWER terminal (V+ / GND) to a 5–6 V supply and its GND to the GND of the board.');
  poseArm(g, cfg, st);
}
/** Robot arm designer kit: link lengths, servos and gripper set in Properties. */
function designerKit(type: string, n: number) {
  const dof = ARM_KITS[type].dof;
  const swap = { 4: 'frame-arm-d4', 5: 'frame-arm-d5', 6: 'frame-arm-d6' };
  return {
    type, name: `Robot arm designer (${dof}-DOF, your own design)`, category: 'Frames', simulated: true, leaded: false,
    description: `Design your own ${dof}-DOF robot arm: choose the base height, the length of the upper arm, forearm and wrist / claw, the servos (SG90 micro or MG996R metal-gear) and the gripper. The 3D model, the Play-area physics, the inverse kinematics and the starter program follow your design. The servos plug into the servo breakout board at the back of the base, as on the arm kits.`,
    aliases: ['arm designer', 'custom robot arm', 'design robot arm', 'build your own arm', 'frame'],
    defaults: { H: 70, L1: 105, L2: 100, L3: 70, servo: 'mg996r', gripper: 'claw' },
    inspector: [
      { key: 'dof', label: 'Degrees of freedom', type: 'select', static: true, swap, value: dof, options: [{ value: 4, label: '4 — base, shoulder, elbow, gripper' }, { value: 5, label: '5 — + wrist pitch' }, { value: 6, label: '6 — + wrist pitch and roll' }] },
      { key: 'H', label: 'Base height to the shoulder (mm)', type: 'range', min: 45, max: 80, step: 1, static: true },
      { key: 'L1', label: 'Upper arm: shoulder → elbow (mm)', type: 'range', min: 60, max: 180, step: 1, static: true },
      { key: 'L2', label: 'Forearm: elbow → wrist (mm)', type: 'range', min: 60, max: 180, step: 1, static: true },
      { key: 'L3', label: 'Wrist → claw tip (mm)', type: 'range', min: 40, max: 120, step: 1, static: true },
      { key: 'servo', label: 'Servos', type: 'select', static: true, options: [{ value: 'mg996r', label: 'MG996R metal gear (11 kg·cm)' }, { value: 'sg90', label: 'SG90 micro (1.8 kg·cm, light loads)' }] },
      { key: 'gripper', label: 'Gripper', type: 'select', static: true, options: [{ value: 'claw', label: 'Claw' }, { value: 'parallel', label: 'Parallel jaw' }] },
    ],
    pins: () => framePins(type),
    decks: [{ x0: -95, x1: 95, z0: 42, z1: 98, y: 4, kind: 'plate' }],
    sim(ctx: any) { ctx.add({ type: 'R', a: ctx.n('SERVO_V'), b: ctx.n('SERVO_GND'), r: (designOf(ctx.props).servo === 'sg90' ? 500 : 150) / n }, 'servos'); },
    build: (props?: Record<string, any>) => {
      const cfg = armCfg(frameCfg(type, props), 'uno');
      const g = buildArm(cfg, armDims(cfg), { bare: true });
      g.add(buildBreakout(type));
      return g;
    },
    visual: (ctx: any, g: THREE.Object3D) => kitVisual(type, ctx, g),
    reset: (g: THREE.Object3D, props?: Record<string, any>) => poseArm(g, armCfg(frameCfg(type, props), 'uno'), {}),
    summary: (props?: Record<string, any>) => `Your ${dof}-DOF arm · reach ${reachOf(designOf(props))} mm`,
    specs: (props?: Record<string, any>) => {
      const d = designOf(props), r = reachOf(d);
      return {
        Joints: JOINTS[dof].join(', '), Servos: `${dof} × ${d.servo === 'sg90' ? 'SG90' : 'MG996R'}`,
        Links: `H ${d.H} · upper arm ${d.L1} · forearm ${d.L2} · wrist ${d.L3} mm`,
        Reach: `${r} mm${r < 230 ? ' — too short for the Pick & place table (it needs about 230 mm)' : r > 340 ? ' — long: slower and weaker at full reach' : ' — reaches the Pick & place table'}`,
        Payload: d.servo === 'sg90' ? 'about 30 g' : 'about 150–250 g', Power: d.servo === 'sg90' ? '5 V, 2 A' : '6 V, 5 A',
      };
    },
  };
}
export const ARM_FRAME = armFrame('frame-arm');
export const ARM_FRAME6 = armFrame('frame-arm6');
export const ARM_DESIGNERS = ['frame-arm-d4', 'frame-arm-d5', 'frame-arm-d6'].map(armFrame);
/** The arm configuration (Uno, servos on direct pins) of a frame kit or a design: for the starter program. */
export const frameArmCfg = (type: string, props: Record<string, any> = {}) => armCfg(frameCfg(type, props), 'uno');

class ScratchArm extends ArmRobot {
  frameType: string;
  constructor(id: string, type: string, props: Record<string, any>, ctx: PlayCtx) {
    super(id, frameCfg(type, props), 'uno', ctx);
    this.frameType = type;
    this.bare = true;
    this.name = ARM_KITS[type]?.custom ? `Your ${ARM_KITS[type].dof}-DOF arm design` : isSix(type) ? 'Your 6-DOF robot arm (frame kit)' : 'Your robot arm (frame kit)';
  }
  /** The wrist camera sees only when its I2C cable is wired to the board. */
  hasCamera() {
    if (!this.cfg.camera) return false;
    const net = this.ctx.world?.netlist?.netOf.get(nodeKey(this.id, 'CAM_SDA'));
    return net !== undefined && !!this.ctx.sim()?.topo?.().netGpio.has(net);
  }
  step(dt: number) {
    this.pins.servos = frameServoPins(this.ctx.sim(), this.ctx.world, this.id, this.frameType);
    super.step(dt);
  }
}
registerRobotProvider((state) => Object.values(state.parts as Record<string, any>).filter((p) => ARM_KITS[p.type]).map((p) => ({
  id: p.id, sig: `${p.type}|${JSON.stringify(p.props || {})}`, make: (ctx: PlayCtx) => new ScratchArm(p.id, p.type, p.props || {}, ctx),
})));

registerBenchDocs((state) => Object.values(state.parts as Record<string, any>).filter((p) => isArm(p.type)).map((p) => {
  const cfg = armCfg(p.props, armController(p.type));
  return { id: `bench-${p.id}`, title: ARM_CLASSES[cfg.style].label, summary: `On your bench · ${CONTROLLERS[cfg.controller].label} · parts, pin map, IK, code`, icon: 'robot', group: 'On your bench' as const, body: () => armDoc(cfg, armPins(cfg), state.code?.lang) + `

## Build it step by step (2D circuit)
Every component as a separate part, wired exactly as this robot. **Properties › Break into components** puts this build on your bench.

\`\`\`circuit
${JSON.stringify({ robot: p.type, props: p.props })}
\`\`\`
` };
}));

export { COMPARE_NOTE };
