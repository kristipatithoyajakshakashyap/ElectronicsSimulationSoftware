// A prebuilt robot as real parts and wires: the board, motor driver, chassis with its motors, battery and
// sensors, wired exactly as its pin map. The schematic, the 2D breadboard diagram, the parts list with prices
// and the build kit work on this expanded circuit, so every component inside a prebuilt robot is shown and
// priced (the kit price is the sum of its parts).
import { partDef, partPins } from '../parts/registry.ts';
import { CONTROLLERS, type ControllerId } from './common.ts';
import { carCfg, carPins, isCar, carController } from './car.ts';
import { armCfg, armPins, armDims, isArm, armController } from './arm.ts';
import { droneCfg, dronePins, droneDims, isDrone, droneController } from './drone.ts';
import type { PartInstance, Project, Wire } from '../types.ts';
import { robotComponents } from './components.ts';

const BOARD: Record<ControllerId, string> = { uno: 'arduino-uno', esp32: 'esp32-devkit', pico: 'rpi-pico', rpi: 'rpi4' };
const boardPin = (ctrl: ControllerId, g: number) => (ctrl === 'uno' ? (g >= 14 ? `A${g - 14}` : `D${g}`) : ctrl === 'esp32' ? `D${g}` : ctrl === 'pico' ? `GP${g}` : `GPIO${g}`);
const POWER: Record<ControllerId, { v5: string; v3: string; gnd: string }> = {
  uno: { v5: '5V', v3: '3V3', gnd: 'GND' }, esp32: { v5: 'VIN', v3: '3V3', gnd: 'GND' }, pico: { v5: 'VSYS', v3: '3V3', gnd: 'GND' }, rpi: { v5: '5V', v3: '3V3', gnd: 'GND' },
};

export const isPrebuiltRobot = (type: string) => !!partDef(type)?.robot;
export const hasPrebuilt = (state: Project) => Object.values(state.parts).some((p) => isPrebuiltRobot(p.type));

/** The project with every prebuilt robot replaced by its parts and wires (ids "<robot>#<part>"). */
export function expandRobots(state: Project): Project {
  if (!hasPrebuilt(state)) return state;
  const parts: Record<string, PartInstance> = {};
  const wires: Record<string, Wire> = { ...state.wires };
  const boardOf = new Map<string, string>();
  for (const p of Object.values(state.parts)) {
    // Preferred: the robot as its components mounted on its frame (the same build as "Break into components":
    // a clear 2D diagram). Robots that cannot be built from components use the flat layout below.
    let c: ReturnType<typeof robotComponents> | null = null;
    try { c = isPrebuiltRobot(p.type) ? robotComponents(p.type, p.props, p.x, p.z) : null; } catch (e) { console.warn('robot components', p.type, e); c = null; }
    if (c && !('error' in c)) {
      const id = (k: string) => `${p.id}#${k}`;
      for (const q of Object.values(c.build.p.parts)) parts[id(q.id)] = { ...q, id: id(q.id) };
      for (const w of Object.values(c.build.p.wires)) wires[id(w.id)] = { ...w, id: id(w.id), a: { ...w.a, part: id(w.a.part) }, b: { ...w.b, part: id(w.b.part) } };
      boardOf.set(p.id, id(c.board));
      continue;
    }
    if (isCar(p.type)) expandCar(p, parts, wires);
    else if (isArm(p.type)) expandArm(p, parts, wires);
    else if (isDrone(p.type)) expandDrone(p, parts, wires);
    else parts[p.id] = p;
  }
  const board = (rid: string) => boardOf.get(rid) || `${rid}#board`;
  // The active board: the robot's own board when the robot ran the code.
  const ab = state.activeBoard && state.parts[state.activeBoard] && isPrebuiltRobot(state.parts[state.activeBoard].type) ? board(state.activeBoard) : state.activeBoard;
  const firstRobot = Object.values(state.parts).find((p) => isPrebuiltRobot(p.type));
  return { ...state, parts, wires, activeBoard: ab || (firstRobot ? board(firstRobot.id) : undefined) };
}

/** Helpers that place the parts of one robot and wire them (right-angled routes on their own lanes). */
function kit(robot: PartInstance, parts: Record<string, PartInstance>, wires: Record<string, Wire>) {
  const id = (k: string) => `${robot.id}#${k}`;
  const add = (k: string, type: string, dx: number, dz: number, props: Record<string, unknown> = {}) => {
    if (!partDef(type)) return id(k);
    parts[id(k)] = { id: id(k), type, x: robot.x + dx, z: robot.z + dz, rot: 0, props: { ...(partDef(type)?.defaults || {}), ...props }, label: '' };
    return id(k);
  };
  let n = 0;
  /** A pin's position on the bench (parts are not rotated here). */
  const at = ([pid, pin]: [string, string]) => { const p = parts[pid], q = partPins(p.type).byId.get(pin)!; return { x: p.x + q.x, z: p.z + q.z }; };
  const wire = (a: [string, string], b: [string, string], color: string) => {
    if (!partPins(parts[a[0]].type).byId.has(a[1]) || !partPins(parts[b[0]].type).byId.has(b[1])) return;
    const wid = `${robot.id}#w${n++}`;
    // Right-angled route on its own lane: out of pin A sideways, along the lane, into pin B (clear 2D diagram).
    const pa = at(a), pb = at(b);
    const lane = Math.min(pa.x, pb.x) + 14 + (n % 18) * 3.2;
    const waypoints: [number, number, number][] = Math.abs(pa.z - pb.z) < 1 ? [] : [[lane, 14, pa.z], [lane, 14, pb.z]];
    wires[wid] = { id: wid, a: { part: a[0], pin: a[1] }, b: { part: b[0], pin: b[1] }, color, waypoints };
  };
  const SIG = ['orange', 'yellow', 'green', 'blue', 'purple', 'white', 'gray', 'brown'];
  let s = 0;
  const sig = () => SIG[s++ % SIG.length];
  return { add, wire, sig };
}

function expandCar(robot: PartInstance, parts: Record<string, PartInstance>, wires: Record<string, Wire>) {
  const ctrl = carController(robot.type);
  const cfg = carCfg(robot.props, ctrl);
  const { pins } = carPins(cfg);
  const c = CONTROLLERS[ctrl];
  const { add, wire, sig } = kit(robot, parts, wires);
  const board = add('board', BOARD[ctrl], -230, 0);
  const four = cfg.drive === '4wd' || cfg.drive === 'mecanum';
  const chassis = add('chassis', four ? 'chassis-4wd' : 'chassis-2wd', 200, -40);
  const drvType = cfg.driver === 'tb6612' ? 'tb6612-driver' : cfg.driver === 'drv8833' ? 'drv8833-driver' : 'l298n-driver';
  const nDrv = pins.motors.length > 2 ? 2 : 1;
  const drivers = Array.from({ length: nDrv }, (_, i) => add(`drv${i}`, drvType, -40 + i * 80, -130));
  const bat = add('battery', cfg.battery === '4xAA' ? 'battery-4aa' : 'battery-holder-18650', 170, -190);
  const pw = POWER[ctrl];
  const logic = c.vcc === 5 ? pw.v5 : pw.v3;
  // Driver pins per channel: [speed, dirA, dirB, outA, outB]
  const ch = cfg.driver === 'l298n' ? [['ENA', 'IN1', 'IN2', 'OUT1', 'OUT2'], ['ENB', 'IN3', 'IN4', 'OUT3', 'OUT4']]
    : cfg.driver === 'tb6612' ? [['PWMA', 'AIN1', 'AIN2', 'AO1', 'AO2'], ['PWMB', 'BIN1', 'BIN2', 'BO1', 'BO2']]
      : [[null, 'ANI1', 'ANI2', 'AO1', 'AO2'], [null, 'BNI1', 'BNI2', 'BO1', 'BO2']];
  const motorTerm: Record<string, string[]> = four
    ? { L: ['FL', 'RL'], R: ['FR', 'RR'], FL: ['FL'], FR: ['FR'], RL: ['RL'], RR: ['RR'], D: ['RL', 'RR'] }
    : { L: ['L'], R: ['R'], D: ['L', 'R'], FL: ['L'], FR: ['R'], RL: ['L'], RR: ['R'] };
  pins.motors.forEach((m, i) => {
    const drv = drivers[Math.floor(i / 2)];
    const [en, a, b, oa, ob] = ch[i % 2];
    if (en && m.en !== null) wire([board, boardPin(ctrl, m.en)], [drv, en], sig());
    if (m.a !== null) wire([board, boardPin(ctrl, m.a)], [drv, a!], sig());
    if (m.b !== null) wire([board, boardPin(ctrl, m.b)], [drv, b!], sig());
    for (const t of motorTerm[m.id] || []) { wire([drv, oa!], [chassis, `${t}+`], 'red'); wire([drv, ob!], [chassis, `${t}-`], 'black'); }
  });
  const vm = cfg.driver === 'l298n' ? '12V' : cfg.driver === 'tb6612' ? 'VM' : 'VCC';
  const [bp, bm] = cfg.battery === '4xAA' ? ['+', '-'] : ['BP', 'BM'];
  for (const d of drivers) { wire([bat, bp], [d, vm], 'red'); wire([bat, bm], [d, 'GND'], 'black'); }
  wire([drivers[0], 'GND'], [board, pw.gnd], 'black');
  if (cfg.driver === 'tb6612') for (const d of drivers) { wire([board, logic], [d, 'VCC'], 'red'); wire([board, logic], [d, 'STBY'], 'red'); }
  if (pins.line.length === 5) {
    const l = add('line', 'line-5ch', -60, 150);
    pins.line.forEach((g, i) => g !== null && wire([board, boardPin(ctrl, g)], [l, `OUT${i + 1}`], sig()));
    wire([board, logic], [l, '5V'], 'red'); wire([board, pw.gnd], [l, 'GND'], 'black');
  } else pins.line.forEach((g, i) => {
    const l = add(`line${i}`, 'line-tcrt5000', -100 + i * 50, 150);
    if (g !== null) wire([board, boardPin(ctrl, g)], [l, 'DO'], sig());
    wire([board, logic], [l, 'VCC'], 'red'); wire([board, pw.gnd], [l, 'GND'], 'black');
  });
  if (pins.trig !== null) {
    const u = add('sonar', 'hc-sr04', 60, 150);
    wire([board, boardPin(ctrl, pins.trig)], [u, 'TRIG'], sig()); if (pins.echo !== null) wire([board, boardPin(ctrl, pins.echo)], [u, 'ECHO'], sig());
    wire([board, pw.v5], [u, 'VCC'], 'red'); wire([board, pw.gnd], [u, 'GND'], 'black');
  }
  for (const [k, g] of [['scan', pins.scan], ['steer', pins.steer]] as const) {
    if (g === null) continue;
    const sv = add(k, k === 'steer' ? 'servo-mg996r' : 'servo-sg90', 140, 150);
    wire([board, boardPin(ctrl, g)], [sv, 'SIG'], 'orange'); wire([board, pw.v5], [sv, 'VCC'], 'red'); wire([board, pw.gnd], [sv, 'GND'], 'black');
  }
  [pins.irL, pins.irR].forEach((g, i) => {
    if (g === null) return;
    const ir = add(`ir${i}`, 'ir-obstacle', 220 + i * 50, 150);
    wire([board, boardPin(ctrl, g)], [ir, 'OUT'], sig()); wire([board, logic], [ir, 'VCC'], 'red'); wire([board, pw.gnd], [ir, 'GND'], 'black');
  });
  if (cfg.camera && partDef('esp32-cam')) add('camera', 'esp32-cam', -230, 150);
}

function expandArm(robot: PartInstance, parts: Record<string, PartInstance>, wires: Record<string, Wire>) {
  const ctrl = armController(robot.type);
  const cfg = armCfg(robot.props, ctrl);
  const { pins } = armPins(cfg);
  const c = CONTROLLERS[ctrl];
  const { add, wire, sig } = kit(robot, parts, wires);
  const pw = POWER[ctrl];
  const logic = c.vcc === 5 ? pw.v5 : pw.v3;
  const servoType = armDims(cfg).servo === 'sg90' ? 'servo-sg90' : 'servo-mg996r';
  const board = add('board', BOARD[ctrl], -230, 0);
  // Separate 5–6 V servo supply (4 × AA), its ground joined to the board.
  const bat = add('battery', 'battery-4aa', 170, -190);
  wire([bat, '-'], [board, pw.gnd], 'black');
  let driver: string | null = null;
  if (cfg.driver === 'pca9685') {
    driver = add('pca', 'pca9685', -20, -110);
    wire([board, boardPin(ctrl, pins.sda!)], [driver, 'SDA'], 'blue');
    wire([board, boardPin(ctrl, pins.scl!)], [driver, 'SCL'], 'yellow');
    wire([board, logic], [driver, 'VCC'], 'red'); wire([board, pw.gnd], [driver, 'GND'], 'black');
    wire([bat, '+'], [driver, 'VPLUS'], 'red'); wire([bat, '-'], [driver, 'GND'], 'black');
  }
  pins.servos.forEach((sv, i) => {
    const k = add(`servo${i}`, servoType, -160 + i * (servoType === 'servo-sg90' ? 60 : 90), 150);
    if (driver && sv.ch !== null) wire([driver, `PWM${sv.ch}`], [k, 'SIG'], 'orange');
    else if (sv.gpio !== null) wire([board, boardPin(ctrl, sv.gpio)], [k, 'SIG'], sig());
    wire([bat, '+'], [k, 'VCC'], 'red'); wire([bat, '-'], [k, 'GND'], 'black');
  });
  if (pins.pump !== null) {
    const q = add('pump-fet', 'mosfet-to220-gds', 260, 60);
    const pump = add('pump', 'pump-air', 300, 150);
    wire([board, boardPin(ctrl, pins.pump)], [q, 'G'], sig());
    wire([bat, '+'], [pump, '+'], 'red'); wire([pump, '-'], [q, 'D'], 'black'); wire([q, 'S'], [bat, '-'], 'black');
  }
  if (cfg.camera && partDef('esp32-cam')) add('camera', 'esp32-cam', -230, 150);
}

function expandDrone(robot: PartInstance, parts: Record<string, PartInstance>, wires: Record<string, Wire>) {
  const ctrl = droneController(robot.type);
  const cfg = droneCfg(robot.props, ctrl);
  const { pins } = dronePins(cfg);
  const pw = POWER[ctrl];
  const { add, wire } = kit(robot, parts, wires);
  const board = add('board', ctrl === 'uno' ? 'arduino-nano' : BOARD[ctrl], -230, 0);
  const nanoPin = (g: number) => (ctrl === 'uno' ? (g >= 14 ? `A${g - 14}` : `D${g}`) : boardPin(ctrl, g));
  const dd = droneDims(cfg);
  const bat = add('battery', 'battery-lipo', 200, -200, { cells: dd.cells, mah: dd.mah, charge: 100 });
  const imu = add('imu', 'mpu6050', -60, -150);
  const baro = add('baro', 'bmp280', 40, -150);
  for (const s of [imu, baro]) {
    wire([board, nanoPin(pins.sda)], [s, 'SDA'], 'blue'); wire([board, nanoPin(pins.scl)], [s, 'SCL'], 'yellow');
    wire([board, pw.v3], [s, 'VCC'], 'red'); wire([board, pw.gnd], [s, 'GND'], 'black');
  }
  pins.esc.forEach((g, i) => {
    const esc = add(`esc${i}`, 'esc-brushless', -160 + i * 75, 140);
    const mot = add(`motor${i}`, 'bldc-a2212', -160 + i * 75, 230);
    wire([board, nanoPin(g)], [esc, 'SIG'], 'white');
    wire([esc, 'GND'], [board, pw.gnd], 'black');
    wire([bat, 'BP'], [esc, 'BAT+'], 'red'); wire([bat, 'BM'], [esc, 'BAT-'], 'black');
    for (const ph of ['A', 'B', 'C']) wire([esc, ph], [mot, ph], ph === 'A' ? 'yellow' : ph === 'B' ? 'blue' : 'green');
    if (i === 0) wire([esc, 'BEC'], [board, pw.v5], 'red');
  });
  if (cfg.gps) { const gps = add('gps', 'gps-neo-m8n', 140, -60); wire([board, pw.v3], [gps, 'VCC'], 'red'); wire([board, pw.gnd], [gps, 'GND'], 'black'); }
  if (cfg.camera !== 'off' && partDef('esp32-cam')) add('camera', 'esp32-cam', -230, 150);
}
