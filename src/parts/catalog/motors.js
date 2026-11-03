// Motors and drivers: 130 DC motor, TT gear motor with wheel, SG90 servo, 28BYJ-48 stepper + ULN2003 board, L298N driver.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshBuilder, mat } from '../../render/builder.js';
import { canvasTexture, text } from '../../render/textures.ts';
import { KM, PartKit, setStatusLed } from '../kit/kit.js';
import { moduleDef, pads } from './module.ts';

const P = 2.54;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const term = (id, label, x, y, z, kind = 'terminal') => ({ id, label, x, y, z, kind });

/** Smooth wire bundle (tube) through points. */
function cable(points, color, r = 0.55) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, r, 8), std(color, 0.45));
  m.castShadow = true;
  return m;
}

// ------------------------------------------------------------ 130 DC motor with propeller
function dcMotorBuild() {
  const Y = 10.2;   // shaft height: the can rests on the bench
  const b = new MeshBuilder();
  const can = new THREE.CylinderGeometry(10.2, 10.2, 25, 40).scale(1, 1, 0.74).rotateZ(Math.PI / 2);
  b.add(can, KM.steel, mat(2, Y, 0));
  b.add(new THREE.CylinderGeometry(9.6, 9.6, 5, 40).scale(1, 1, 0.74).rotateZ(Math.PI / 2), std(0xf2f0e8, 0.5), mat(-13, Y, 0));
  b.add(new THREE.CylinderGeometry(0.9, 0.9, 9, 12).rotateZ(Math.PI / 2), KM.steel, mat(18.5, Y, 0));
  b.add(new THREE.CylinderGeometry(3, 3, 1.4, 24).rotateZ(Math.PI / 2), KM.steel, mat(15, Y, 0));
  for (const z of [-3.5, 3.5]) b.box(1.6, 5.5, 0.4, std(0xc98a5a, 0.35, 0.8), mat(-15.7, Y + 6.5, z));
  const g = new THREE.Group();
  g.add(b.build());
  // Red pulley on the shaft with a white mark, so the rotation is visible.
  const rotor = new THREE.Group();
  rotor.add(new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 3, 32).rotateZ(Math.PI / 2), std(0xe0503e, 0.45)));
  const mark = new THREE.Mesh(new THREE.BoxGeometry(3.1, 6, 1.2), KM.white);
  mark.position.y = 3.2;
  rotor.add(mark);
  rotor.position.set(21, Y, 0);
  g.add(rotor);
  g.userData.rotor = rotor;
  return g;
}// ------------------------------------------------------------ yellow "BO" DC gear motor (the classic hobby / robot DC motor)
function boBuild() {
  const yellow = std(0xf3c42f, 0.42);
  const yellowDark = std(0xdcae22, 0.5);
  const b = new MeshBuilder();
  const Y = 11.3;   // output shaft height: the gearbox rests on the bench
  // Two-shell gearbox with the parting line, ribs and the long mounting ear.
  b.add(new RoundedBoxGeometry(37, 22.6, 11, 2, 1.4), yellow, mat(0, Y, -5.6));
  b.add(new RoundedBoxGeometry(37, 22.6, 11, 2, 1.4), yellow, mat(0, Y, 5.6));
  b.box(37.4, 22.9, 0.5, yellowDark, mat(0, Y, 0));
  for (const x of [-12, 0, 12]) b.box(1.2, 18, 0.6, yellowDark, mat(x, Y, 11.2));
  b.add(new RoundedBoxGeometry(10, 3, 22.4, 2, 1), yellow, mat(22.5, 1.5, 0));
  for (const z of [-5.5, 5.5]) b.cylinder(1.6, 1.6, 3.2, KM.dark, mat(22.5, 1.5, z), 16);
  for (const [x, y] of [[-14, Y + 8], [14, Y + 8], [-14, Y - 8], [14, Y - 8]]) b.add(new THREE.CylinderGeometry(1.3, 1.3, 0.6, 16).rotateX(Math.PI / 2), KM.steel, mat(x, y, 11.3));
  // Motor can behind the gearbox with its plastic end cap and copper solder tabs.
  b.add(new THREE.CylinderGeometry(10, 10, 21, 36).scale(1, 0.76, 1).rotateZ(Math.PI / 2), KM.steel, mat(-28.5, Y, 0));
  b.add(new THREE.CylinderGeometry(9.4, 9.4, 3.2, 36).scale(1, 0.76, 1).rotateZ(Math.PI / 2), std(0xf2f0e8, 0.5), mat(-40.4, Y, 0));
  b.add(new THREE.CylinderGeometry(1.8, 1.8, 1.6, 16).rotateZ(Math.PI / 2), KM.steel, mat(-42.6, Y, 0));
  for (const z of [-3.5, 3.5]) b.box(0.4, 6, 1.6, std(0xc98a5a, 0.35, 0.8), mat(-42.3, Y + 4.6, z));
  const g = new THREE.Group();
  g.add(b.build());
  // Red (+) and black (−) leads soldered to the tabs, ending in male pins on the bench.
  g.add(cable([[-42.3, Y + 7.5, -3.5], [-46, Y + 9, -6], [-52, 4, -9], [-58, 1, -9]], 0xd42a2a, 0.6));
  g.add(cable([[-42.3, Y + 7.5, 3.5], [-46, Y + 9, 6], [-52, 4, 7], [-58, 1, 7]], 0x1e1e20, 0.6));
  for (const z of [-9, 7]) {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 4, 12).rotateZ(Math.PI / 2), KM.tin);
    tip.position.set(-60, 1, z);
    g.add(tip);
  }
  // White double-D output shaft on both sides, with a hub so the rotation is visible.
  const rotor = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 37, 24).rotateX(Math.PI / 2), KM.white);
  const hubMat = std(0xf6f6f2, 0.45);
  for (const z of [-17.5, 17.5]) {
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.2, 2.2, 32).rotateX(Math.PI / 2), hubMat);
    hub.position.z = z;
    const mark = new THREE.Mesh(new THREE.BoxGeometry(1.4, 5, 2.4), std(0xd23a3a, 0.45));
    mark.position.set(0, 2.4, z);
    rotor.add(hub, mark);
  }
  rotor.add(shaft);
  rotor.position.set(8, Y, 0);
  g.add(rotor);
  g.userData.rotor = rotor;
  return g;
}
const boMotor = {
  type: 'dc-motor', name: 'DC motor (yellow gear motor)', category: 'Motors', simulated: true,
  description: 'Yellow 1:48 "BO" gear motor (3–6 V, ~150 mA running, ~200 rpm at 6 V) with red/black leads — the standard hobby and robot-car DC motor. Never drive it from a pin directly: use a transistor, L293D or L298N.',
  leaded: false, defaults: {},
  pins: () => [term('+', 'Red lead (+)', -62, 1, -9, 'terminal'), term('-', 'Black lead (−)', -62, 1, 7, 'terminal')],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 22 }, 'M'); },
  visual(ctx, g) {
    const v = ctx.vd('+', '-');
    const rpm = 200 * Math.max(-1.2, Math.min(1.2, v / 6));
    // Seen from the wheel's own side, "forward" turns the same way whichever side it is on: a wheel on the
    // left shaft (or a reversed motor) turns the other way around the shared axle.
    const dir = (ctx.props.side === 'left' ? -1 : 1) * (truthy(ctx.props.reverse) ? -1 : 1);
    ctx.state.angle = (ctx.state.angle || 0) - dir * (rpm / 60) * Math.PI * 2 * (ctx.dt / 1000);
    g.userData.rotor.rotation.z = ctx.state.angle;
    if (Math.abs(v) > 1) ctx.sound(60 + Math.abs(rpm) / 4, { type: 'sawtooth', volume: 0.2 });
    const i = Math.abs(ctx.current('M'));
    if (i > 0.04 && ctx.sim.topo().netGpio.has(ctx.n('+'))) ctx.warn('pin', `${ctx.name} is wired straight to a board pin (${(i * 1000).toFixed(0)} mA) — a real pin would be damaged. Use a transistor or motor driver.`);
  },
  info: (ctx) => `${ctx.vd('+', '-').toFixed(2)} V → about ${Math.round(200 * ctx.vd('+', '-') / 6)} rpm`,
  summary: () => 'Yellow DC gear motor',
  build() { return boBuild(); },
};

const dcMotor = {
  type: 'dc-motor-130', name: 'DC motor 130 (bare)', category: 'Motors', simulated: true,
  description: 'Small brushed DC motor (3–6 V, ~0.3 A running). Speed follows the voltage. Drive it with a transistor or motor driver, never straight from a pin.',
  leaded: false, defaults: {},
  pins: () => [term('+', 'Terminal +', -15.7, 19.5, -3.5), term('-', 'Terminal −', -15.7, 19.5, 3.5)],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 15 }, 'M'); },
  visual(ctx, g) {
    const v = ctx.vd('+', '-');
    const rpm = 9000 * Math.max(-1.2, Math.min(1.2, v / 6));
    // Shown at 1/20 speed so the rotation stays visible (a real 130 motor spins far too fast to see).
    ctx.state.angle = (ctx.state.angle || 0) + (rpm / 60) * Math.PI * 2 * (ctx.dt / 1000) / 20;
    g.userData.rotor.rotation.x = ctx.state.angle;
    if (Math.abs(v) > 1) ctx.sound(80 + Math.abs(rpm) / 60, { type: 'sawtooth', volume: 0.25 });
  },
  info: (ctx) => `${ctx.vd('+', '-').toFixed(2)} V → about ${Math.round(9000 * ctx.vd('+', '-') / 6)} rpm`,
  summary: () => 'DC motor',
  build() { return dcMotorBuild(); },
};

// ------------------------------------------------------------ TT gear motor with wheel
/** side: 'right' puts the wheel on the +Z output shaft, 'left' on the −Z one (a TT gearbox has a shaft on both sides). */
function ttBuild(side = 'right') {
  const sz = side === 'left' ? -1 : 1;
  const yellow = std(0xf2c230, 0.45);
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(37, 18.8, 22.5, 2, 1), yellow, mat(0, 11.2, 0));
  b.add(new THREE.CylinderGeometry(10, 10, 22, 32).scale(1, 0.74, 1).rotateZ(Math.PI / 2), KM.steel, mat(-29, 11.2, 0));
  b.add(new THREE.CylinderGeometry(9.4, 9.4, 3, 32).scale(1, 0.74, 1).rotateZ(Math.PI / 2), std(0xf2f0e8, 0.5), mat(-41, 11.2, 0));
  for (const z of [-3.5, 3.5]) b.box(0.4, 5.5, 1.6, std(0xc98a5a, 0.35, 0.8), mat(-42.8, 14, z));
  b.add(new THREE.CylinderGeometry(2.5, 2.5, 10, 16).rotateX(Math.PI / 2), KM.white, mat(8, 11.2, 14 * sz));
  b.add(new THREE.CylinderGeometry(2.5, 2.5, 3, 16).rotateX(Math.PI / 2), KM.white, mat(8, 11.2, -12.7 * sz));   // the other shaft stub
  const g = new THREE.Group();
  g.add(b.build());
  const wheel = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.TorusGeometry(29, 3.6, 16, 64), std(0x1d1e20, 0.9));
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(26, 26, 7, 48).rotateX(Math.PI / 2), std(0xf2c230, 0.4));
  wheel.add(tire, rim);
  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(3, 20, 7.6), std(0xe8b81c, 0.4));
    spoke.rotation.z = (i / 6) * Math.PI;
    wheel.add(spoke);
  }
  wheel.position.set(8, 33, 22 * sz);
  g.add(wheel);
  g.userData.rotor = wheel;
  return g;
}
const truthy = (v) => v === true || v === 'true';
const ttMotor = {
  type: 'tt-motor', name: 'TT gear motor + wheel', category: 'Motors', simulated: true,
  description: 'Yellow 1:48 gear motor (3–6 V) with a 65 mm wheel — the usual robot-car motor. Spins ~200 rpm at 6 V.',
  leaded: false, defaults: { side: 'right', reverse: false },
  modelProps: ['side'],
  inspector: [
    { key: 'side', label: 'Wheel side', type: 'select', options: [{ value: 'right', label: 'Right (front shaft)' }, { value: 'left', label: 'Left (back shaft)' }] },
    { key: 'reverse', label: 'Spin direction', type: 'select', options: [{ value: false, label: 'Normal (+ → forward)' }, { value: true, label: 'Reversed (as if the wires were swapped)' }] },
  ],
  pins: () => [term('+', 'Terminal +', -42.8, 17, -3.5), term('-', 'Terminal −', -42.8, 17, 3.5)],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('+'), b: ctx.n('-'), r: 20 }, 'M'); },
  visual(ctx, g) {
    const v = ctx.vd('+', '-');
    const rpm = 200 * Math.max(-1.2, Math.min(1.2, v / 6));
    ctx.state.angle = (ctx.state.angle || 0) - (rpm / 60) * Math.PI * 2 * (ctx.dt / 1000);
    g.userData.rotor.rotation.z = ctx.state.angle;
    if (Math.abs(v) > 1) ctx.sound(60 + Math.abs(rpm) / 4, { type: 'sawtooth', volume: 0.2 });
  },
  info: (ctx) => `${ctx.vd('+', '-').toFixed(2)} V → about ${Math.round(200 * ctx.vd('+', '-') / 6)} rpm${truthy(ctx.props.reverse) ? ' (reversed)' : ''}`,
  summary: (p) => `TT gear motor, wheel on the ${p.side === 'left' ? 'left' : 'right'}`,
  build(props = {}) { return ttBuild(props.side); },
};

// ------------------------------------------------------------ SG90 micro servo
const CONN = { x: -34, z: 18 };   // where the servo cable's female connector lies
function servoBuild() {
  const blue = new THREE.MeshPhysicalMaterial({ color: 0x2f6fd6, roughness: 0.35, transmission: 0.15, thickness: 3 });
  const b = new MeshBuilder();
  b.add(new RoundedBoxGeometry(22.8, 22.7, 12.2, 2, 0.6), blue, mat(0, 11.35, 0));
  b.add(new RoundedBoxGeometry(32.3, 2.5, 12.2, 2, 0.4), blue, mat(0, 16.6, 0));
  b.add(new RoundedBoxGeometry(14, 4.2, 11.6, 2, 2), blue, mat(5.4 - 2, 24.6, 0));
  b.cylinder(2.4, 2.4, 3, KM.white, mat(5.4, 27.5, 0), 20);
  for (const s of [-1, 1]) b.add(new THREE.CylinderGeometry(1.1, 1.1, 2.6, 16), KM.black, mat(s * 13.9, 16.6, 0));
  // Connector: brown/red/orange leads into a black 3-pin female housing.
  b.add(new RoundedBoxGeometry(7.6, 14, 2.6, 2, 0.3), KM.black, mat(CONN.x, 7, CONN.z));
  const g = new THREE.Group();
  g.add(b.build());
  const colors = [0x6b3a1f, 0xd42a2a, 0xf07c1a];
  colors.forEach((c, i) => g.add(cable([[-11, 3 + i * 0.1, -1.2 + i * 1.2], [-20, 1, 4 + i], [-28, 1, 12 + i], [CONN.x - P + i * P, 14.5, CONN.z]], c, 0.5)));
  const horn = new THREE.Group();
  const arm = new THREE.Mesh(new RoundedBoxGeometry(20, 1.6, 5, 2, 0.6), KM.white);
  arm.position.x = 7;
  horn.add(arm, new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 1.8, 24), KM.white));
  horn.position.set(5.4, 29.6, 0);
  g.add(horn);
  const label = canvasTexture(400, 120, (ctx, w, h) => { ctx.clearRect(0, 0, w, h); text(ctx, 'TowerPro SG90', w / 2, h * 0.4, h * 0.28, { color: '#e8eef8', weight: 700 }); text(ctx, '9 g micro servo', w / 2, h * 0.75, h * 0.2, { color: '#c8d4ec' }); });
  const lab = new THREE.Mesh(new THREE.PlaneGeometry(18, 5.4), new THREE.MeshStandardMaterial({ map: label, transparent: true }));
  lab.position.set(0, 9, 6.12);
  g.add(lab);
  g.userData.horn = horn;
  return g;
}
const sg90 = {
  type: 'servo-sg90', name: 'Servo motor SG90', category: 'Motors', simulated: true,
  description: '9 g micro servo, 0–180°. Plug jumpers into its connector: brown = GND, red = 5 V, orange = signal. Use the Servo library.',
  leaded: false, defaults: {},
  pins: () => [
    term('GND', 'Brown: GND', CONN.x - P, 14, CONN.z, 'socket'),
    term('VCC', 'Red: +5 V', CONN.x, 14, CONN.z, 'socket'),
    term('SIG', 'Orange: signal (PWM)', CONN.x + P, 14, CONN.z, 'socket'),
  ],
  sim(ctx) { ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 500 }, 'supply'); },
  visual(ctx, g) {
    const gpio = ctx.sim.topo().netGpio.get(ctx.n('SIG'));
    const servo = gpio !== undefined ? ctx.sim.pins.get(gpio)?.servo : null;
    const powered = ctx.powered('VCC', 'GND', 4);
    const target = servo && powered ? servo.angle : ctx.state.angle ?? 90;
    const cur = ctx.state.angle ?? 90;
    const step = 600 * (ctx.dt / 1000);   // 0.1 s per 60°
    const next = Math.abs(target - cur) <= step ? target : cur + Math.sign(target - cur) * step;
    ctx.state.angle = next;
    g.userData.horn.rotation.y = -((next - 90) * Math.PI) / 180;
    if (Math.abs(next - cur) > 0.01) ctx.sound(320 + Math.random() * 40, { type: 'sawtooth', volume: 0.25 });
    if (servo && !powered && ctx.running) ctx.warn('pwr', `${ctx.name} has a signal but no power: connect red to 5 V and brown to GND.`);
  },
  reset(g) { g.userData.horn.rotation.y = 0; },
  info: (ctx) => `Angle ${Math.round(ctx.state.angle ?? 90)}°`,
  summary: () => 'SG90 servo',
  build() { return servoBuild(); },
};

// ------------------------------------------------------------ 28BYJ-48 stepper + ULN2003 driver board
const HALF = ['1000', '1100', '0100', '0110', '0010', '0011', '0001', '1001'];
const stepperSpec = {
  w: 35, d: 32, color: '#4f9c6a',
  headers: [
    { kind: 'terminal', bx: 2.5, by: 19 + 1.5 * P, dir: 'y', pins: [['IN1', 'IN1'], ['IN2', 'IN2'], ['IN3', 'IN3'], ['IN4', 'IN4']] },
    { kind: 'terminal', bx: 2.5 + 7.6, by: 4, dir: 'x', pins: [['VCC', '+ (5–12 V)'], ['GND', '− (GND)']] },
  ],
};
const stepper = {
  type: 'stepper-28byj48', name: 'Stepper 28BYJ-48 + ULN2003', category: 'Motors', simulated: true,
  description: '5 V geared stepper (4096 half-steps per turn) with its ULN2003 driver board. Use Stepper(2048, IN1, IN3, IN2, IN4) or drive IN1–IN4 yourself.',
  leaded: false, defaults: {},
  pins: () => [
    ...stepperSpec.headers[0].pins.map(([id, label], i) => term(id, label, 2.5 - 17.5, 1.6 + 8.6, -(19 + 1.5 * P - i * P - 16))),
    ...stepperSpec.headers[1].pins.map(([id, label], i) => term(id, label, 2.5 + 7.6 + i * P - 17.5, 1.6 + 8.6, -(4 - 16))),
  ],
  build() {
    const k = new PartKit({
      ...stepperSpec, key: 'stepper-board',
      draw(Pt) {
        pads(Pt, stepperSpec.headers[0]); pads(Pt, stepperSpec.headers[1]);
        ['IN1', 'IN2', 'IN3', 'IN4'].forEach((s, i) => Pt.text(s, 5.2, 19 + 1.5 * P - i * P, 0.9, { align: 'left' }));
        Pt.text('+', 10.1, 6.6, 1.2); Pt.text('−', 12.7, 6.6, 1.2);
        ['A', 'B', 'C', 'D'].forEach((s, i) => Pt.text(s, 31, 27 - i * 3.2, 0.9));
      },
    }).pcb();
    k.header(4, 2.5, 19 + 1.5 * P, { dir: 'y', pins: 'up' });
    k.header(2, 10.1, 4, { pins: 'up' });
    k.dip(16, 17, 16, ['ULN2003APG'], { ry: Math.PI / 2 });
    k.box(12.5, 6, 6, KM.white, 26, 4.5, { round: 0.3 });
    ['A', 'B', 'C', 'D'].forEach((s, i) => k.statusLed(s, 0xff3020, 28.5, 27 - i * 3.2, 0));
    const g = k.build({ name: 'uln2003-board' });
    // Motor to the right of the board.
    const b = new MeshBuilder();
    b.cylinder(14, 14, 19, KM.steel, mat(48, 9.5, -4), 48);
    b.box(42, 0.9, 7, KM.steel, mat(48, 18.6, -4));
    for (const s of [-1, 1]) b.add(new THREE.RingGeometry(1.8, 3.5, 24).rotateX(-Math.PI / 2), KM.steel, mat(48 + s * 17.5, 19.1, -4));
    b.cylinder(4.5, 4.5, 1.5, KM.steel, mat(48, 19.5, -12));
    b.add(new THREE.BoxGeometry(17, 16, 6), std(0x2f6fd6, 0.4), mat(48, 8, 10));
    g.add(b.build({ name: 'stepper-motor' }));
    ['#2f6fd6', '#e05aa0', '#f2c230', '#f07c1a', '#d42a2a'].forEach((c, i) => g.add(cable([[48 - 4 + i * 2, 4, 13], [40, 3, 20], [20, 3, 16], [8.5 + (i - 2) * 2.4, 4, 12]], new THREE.Color(c).getHex(), 0.45)));
    const shaft = new THREE.Group();
    shaft.add(new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 9, 20), std(0xd9b45a, 0.3, 0.8)));
    const flat = new THREE.Mesh(new THREE.BoxGeometry(3.2, 6, 1.2), KM.dark);
    flat.position.set(0, 1.5, 1.6);
    shaft.add(flat);
    shaft.position.set(48, 24.5, -12);
    g.add(shaft);
    g.userData.shaft = shaft;
    return g;
  },
  onPin(ctx) {
    const pat = ['IN1', 'IN2', 'IN3', 'IN4'].map((p) => ctx.logic(p)).join('');
    const idx = HALF.indexOf(pat);
    if (idx < 0) return;
    const s = ctx.state;
    if (s.idx !== undefined) {
      const d = (idx - s.idx + 8) % 8;
      const delta = d > 0 && d < 4 ? d : d > 4 ? d - 8 : 0;
      s.halfSteps = (s.halfSteps || 0) + delta;
    }
    s.idx = idx;
  },
  sim(ctx) {
    const powered = ctx.powered('VCC', 'GND', 4);
    for (const p of ['IN1', 'IN2', 'IN3', 'IN4']) {
      ctx.add({ type: 'R', a: ctx.n(p), b: ctx.n('GND'), r: 3700 }, `in${p}`);
      if (powered && ctx.logic(p)) ctx.add({ type: 'R', a: ctx.n('VCC'), b: ctx.n('GND'), r: 70 }, `coil${p}`);
    }
  },
  visual(ctx, g) {
    ['IN1', 'IN2', 'IN3', 'IN4'].forEach((p, i) => setStatusLed(g, 'ABCD'[i], ctx.logic(p) ? 1 : 0));
    const angle = ((ctx.state.halfSteps || 0) / 4096) * Math.PI * 2;
    g.userData.shaft.rotation.y = -angle;
  },
  reset(g) { for (const n of 'ABCD') setStatusLed(g, n, 0); },
  info: (ctx) => `${((((ctx.state.halfSteps || 0) / 4096) * 360) % 360).toFixed(1)}° · ${ctx.state.halfSteps || 0} half-steps`,
  summary: () => '28BYJ-48 stepper + ULN2003',
};

// ------------------------------------------------------------ L298N dual H-bridge module
const l298Ctrl = { kind: 'terminal', bx: 21.5 - 2.5 * P, by: 3, dir: 'x', pins: [['ENA', 'ENA (PWM speed A)'], ['IN1', 'IN1'], ['IN2', 'IN2'], ['IN3', 'IN3'], ['IN4', 'IN4'], ['ENB', 'ENB (PWM speed B)']] };
const l298 = moduleDef({
  type: 'l298n-driver', name: 'Motor driver L298N', category: 'Motors',
  description: 'Dual H-bridge (2 A per channel). IN1/IN2 set motor A direction, ENA its speed (remove the jumper to use PWM). Powers motors from 12V and provides 5 V.',
  spec: {
    w: 43, d: 43, color: '#c8504a', holes: [[3, 3, 1.5], [40, 3, 1.5], [3, 40, 1.5], [40, 40, 1.5]],
    headers: [
      l298Ctrl,
      { kind: 'socket', bx: 3.5, by: 26 + 5.08, dir: 'y', pitch: 5.08, height: 9.95, pins: [['OUT1', 'OUT1 (motor A)'], ['OUT2', 'OUT2 (motor A)']] },
      { kind: 'socket', bx: 39.5, by: 26 + 5.08, dir: 'y', pitch: 5.08, height: 9.95, pins: [['OUT3', 'OUT3 (motor B)'], ['OUT4', 'OUT4 (motor B)']] },
      { kind: 'socket', bx: 6, by: 9, dir: 'x', pitch: 5.08, height: 9.95, pins: [['12V', '+12V (motor supply)'], ['GND', 'GND'], ['5V', '+5V (out with jumper)']] },
    ],
    draw(Pt) {
      pads(Pt, l298Ctrl);
      ['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB'].forEach((s, i) => Pt.text(s, l298Ctrl.bx + i * P, 6.2, 0.75, { rotate: -Math.PI / 2, align: 'left' }));
      Pt.text('12V GND 5V', 11, 13.5, 0.9); Pt.text('OUT1/2', 3.5, 37, 0.9); Pt.text('OUT3/4', 39.5, 37, 0.9);
    },
  },
  defaults: { jumperA: 1, jumperB: 1, jumper5v: 1 },
  inspector: [
    { key: 'jumperA', label: 'ENA jumper', type: 'select', options: [{ value: 1, label: 'On (full speed)' }, { value: 0, label: 'Off (use ENA pin)' }] },
    { key: 'jumperB', label: 'ENB jumper', type: 'select', options: [{ value: 1, label: 'On (full speed)' }, { value: 0, label: 'Off (use ENB pin)' }] },
  ],
  build(k) {
    k.header(6, l298Ctrl.bx, l298Ctrl.by, { pins: 'up' });
    k.screwTerminal(2, 3.5, 26 + 5.08, { dir: 'y' });
    k.screwTerminal(2, 39.5, 26 + 5.08, { dir: 'y' });
    k.screwTerminal(3, 6, 9, { dir: 'x' });
    // Finned heatsink over the L298.
    k.box(23, 3, 16, KM.black, 21.5, 30, {});
    for (let i = 0; i < 9; i++) k.box(1.2, 22, 16, KM.black, 11.5 + i * 2.5, 30, { y0: k.T + 3 });
    k.ecap(30, 17, { r: 3.2, h: 7, label: ['220', '35V'], smd: false });
    k.ecap(13, 17, { r: 3.2, h: 7, label: ['220', '35V'], smd: false });
    k.box(10, 4.4, 6, KM.black, 21.5, 17, {});
    k.statusLed('PWR', 0xff4040, 36, 12);
    return (g) => {
      const caps = {};
      for (const [key, idx] of [['A', 0], ['B', 5]]) {
        const cap = new THREE.Mesh(new RoundedBoxGeometry(2.6, 6, 5.2, 2, 0.4), KM.black);
        cap.position.set(l298Ctrl.bx + idx * P - 21.5, 1.6 + 2.5 + 4.5, -(3 - 21.5) - 1.27);
        g.add(cap);
        caps[key] = cap;
      }
      g.userData.jumpers = caps;
    };
  },
  update(g, props) {
    const j = g.userData.jumpers;
    if (j) { j.A.visible = !!props.jumperA; j.B.visible = !!props.jumperB; }
  },
  sim(ctx) {
    const vs = ctx.vd('12V', 'GND');
    for (const p of ['IN1', 'IN2', 'IN3', 'IN4', 'ENA', 'ENB']) ctx.add({ type: 'R', a: ctx.n(p), b: ctx.n('GND'), r: 10000 }, `in${p}`);
    if (vs < 4.5) return;
    ctx.add({ type: 'R', a: ctx.n('12V'), b: ctx.n('GND'), r: 400 }, 'supply');
    if (vs > 7 && ctx.props.jumper5v) ctx.add({ type: 'V', a: ctx.n('5V'), b: ctx.n('GND'), v: 5, r: 0.5 }, '5V');
    const out = Math.max(0, vs - 2);   // the L298's bipolar bridge drops ~2 V
    for (const [en, a, b, oa, ob, jumper] of [['ENA', 'IN1', 'IN2', 'OUT1', 'OUT2', 'jumperA'], ['ENB', 'IN3', 'IN4', 'OUT3', 'OUT4', 'jumperB']]) {
      const duty = ctx.props[jumper] ? 1 : ctx.duty(en);
      if (duty <= 0) continue;
      ctx.add({ type: 'V', a: ctx.n(oa), b: ctx.n('GND'), v: ctx.logic(a) ? out * duty : 0, r: 1 }, oa);
      ctx.add({ type: 'V', a: ctx.n(ob), b: ctx.n('GND'), v: ctx.logic(b) ? out * duty : 0, r: 1 }, ob);
    }
  },
  visual(ctx, g) { setStatusLed(g, 'PWR', ctx.vd('12V', 'GND') > 4.5 ? 1 : 0); },
  reset(g) { setStatusLed(g, 'PWR', 0); },
});

export const MOTORS = [boMotor, dcMotor, ttMotor, sg90, stepper, l298];
export { sg90, cable, term, CONN as SERVO_CONN };
