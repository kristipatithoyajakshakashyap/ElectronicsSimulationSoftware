// A prebuilt robot as individual components: its frame (chassis, drone frame, arm kit) with every component
// mounted on it as a real part (board, motor driver, motors, ESCs, propellers, sensors, camera, battery) and
// wired with real wires exactly as the prebuilt robot's pin map, plus the same starter program. In the Play area
// the frame and its parts drive / fly / move like the prebuilt one; on the bench each component can be
// selected, changed in Properties, moved or rewired. Used by "Break into components" and by the examples.
import { partDef, partPins } from '../parts/registry.ts';
import { CONTROLLERS, type ControllerId } from './common.ts';
import { carCfg, carPins, isCar, carController } from './car.ts';
import { armCfg, armPins, armDims, isArm, armController, jointsOf, ARM_KITS, frameArmCfg } from './arm.ts';
import { armStarter } from './arm-code.ts';
import { droneCfg, dronePins, droneDims, isDrone, droneController } from './drone.ts';
import { armAt } from '../parts/catalog/frames.ts';
import { Build } from '../examples/build.ts';

const BOARD: Record<ControllerId, string> = { uno: 'arduino-uno', esp32: 'esp32-devkit', pico: 'rpi-pico', rpi: 'rpi4' };
/** The pin of the controller board that is GPIO g (from the board's own pin map, not guessed from a name). */
const pinCache = new Map<string, Map<number, string>>();
const boardPin = (ctrl: ControllerId, g: number) => {
  const type = BOARD[ctrl];
  if (!pinCache.has(type)) {
    const mcu = partDef(type).mcu!, m = new Map<number, string>();
    for (const pin of partPins(type).list) { const prof = mcu.byNet.get(pin.net); if (prof && !m.has(prof.gpio)) m.set(prof.gpio, pin.id); }
    pinCache.set(type, m);
  }
  const id = pinCache.get(type)!.get(g);
  if (!id) throw new Error(`${type} has no pin for GPIO ${g}`);
  return id;
};
const POWER: Record<ControllerId, { v5: string; v3: string; gnd: string }> = {
  uno: { v5: '5V', v3: '3V3', gnd: 'GND' }, esp32: { v5: 'VIN', v3: '3V3', gnd: 'GND' }, pico: { v5: 'VSYS', v3: '3V3', gnd: 'GND' }, rpi: { v5: '5V', v3: '3V3', gnd: 'GND' },
};
const SIG = ['orange', 'yellow', 'green', 'blue', 'purple', 'white', 'gray', 'brown'];

export type Components = { build: Build; board: string; lang: 'cpp' | 'python'; arena: string } | { error: string };

/** Components of a prebuilt robot type with these props, placed with the frame at (x, z). */
export function robotComponents(type: string, props: Record<string, any>, x = 0, z = 0, name = '', lang?: 'cpp' | 'python'): Components {
  if (isCar(type)) return carParts(type, props, x, z, name, lang);
  if (isDrone(type)) return droneParts(type, props, x, z, name);
  if (isArm(type)) return armParts(type, props, x, z, name);
  return { error: 'This part is not a prebuilt robot.' };
}

function langFor(ctrl: ControllerId, want?: 'cpp' | 'python'): 'cpp' | 'python' {
  const langs = CONTROLLERS[ctrl].mcu.langs || ['cpp'];
  return want && langs.includes(want) ? want : (langs[0] as 'cpp' | 'python');
}

// ---------------------------------------------------------------- car: chassis kit + driver + board + sensors
function carParts(type: string, props: Record<string, any>, x: number, z: number, name: string, want?: 'cpp' | 'python'): Components {
  const ctrl = carController(type);
  const cfg = carCfg(props, ctrl);
  if (cfg.drive !== '2wd' && cfg.drive !== '4wd') return { error: 'Only 2WD and 4WD cars can be built from components so far (mecanum, Ackermann and tracked drives stay prebuilt).' };
  if (cfg.scan || cfg.camera || cfg.enc) return { error: 'The scanning servo, wheel encoders and camera of the car stay prebuilt for now: turn them off in Properties to build the car from components.' };
  const { pins } = carPins({ ...cfg, scan: false, camera: false, enc: false });
  const four = cfg.drive === '4wd';
  const b = new Build(name || (four ? 'Robot car 4WD (components)' : 'Robot car 2WD (components)'));
  const pw = POWER[ctrl], logic = CONTROLLERS[ctrl].vcc === 5 ? pw.v5 : pw.v3;
  let s = 0;
  const sig = () => SIG[s++ % SIG.length];
  // Chassis-local layout: +x = front of the car, +z = its right side (the deck is 190 × 130 mm).
  const at = (dx: number, dz: number) => [x + dx, z + dz] as const;
  b.step('Chassis and motors', `Place the ${four ? '4WD' : '2WD'} chassis kit: its geared motors and wheels are already fitted. The front of the car is to the right (+x).`);
  const ch = b.part(four ? 'chassis-4wd' : 'chassis-2wd', x, z);
  b.step('Battery and motor driver', 'Stand the battery holder and the motor driver on the deck. The battery powers the motors through the driver; join the driver GND to the board GND.');
  const bat = b.part(cfg.battery === '4xAA' ? 'battery-4aa' : 'battery-holder-18650', ...at(-38, 38));
  const drvType = cfg.driver === 'tb6612' ? 'tb6612-driver' : cfg.driver === 'drv8833' ? 'drv8833-driver' : 'l298n-driver';
  const nDrv = pins.motors.length > 2 ? 2 : 1;
  const drivers = Array.from({ length: nDrv }, (_, i) => b.part(drvType, ...at(26 + i * 40, i ? 30 : -6)));
  const [bp, bm] = cfg.battery === '4xAA' ? ['+', '-'] : ['BP', 'BM'];
  const vm = cfg.driver === 'l298n' ? '12V' : cfg.driver === 'tb6612' ? 'VM' : 'VCC';
  for (const d of drivers) { b.wire([bat, bp], [d, vm], 'red'); b.wire([bat, bm], [d, 'GND'], 'black'); }
  const ch2 = cfg.driver === 'l298n' ? [['ENA', 'IN1', 'IN2', 'OUT1', 'OUT2'], ['ENB', 'IN3', 'IN4', 'OUT3', 'OUT4']]
    : cfg.driver === 'tb6612' ? [['PWMA', 'AIN1', 'AIN2', 'AO1', 'AO2'], ['PWMB', 'BIN1', 'BIN2', 'BO1', 'BO2']]
      : [[null, 'ANI1', 'ANI2', 'AO1', 'AO2'], [null, 'BNI1', 'BNI2', 'BO1', 'BO2']];
  const motorTerm: Record<string, string[]> = four
    ? { L: ['FL', 'RL'], R: ['FR', 'RR'], FL: ['FL'], FR: ['FR'], RL: ['RL'], RR: ['RR'], D: ['RL', 'RR'] }
    : { L: ['L'], R: ['R'], D: ['L', 'R'], FL: ['L'], FR: ['R'], RL: ['L'], RR: ['R'] };
  b.step('Motors to the driver', 'Each motor goes to one output channel of the driver (red to the first output, black to the second). Swap the two wires of a motor if it turns the wrong way.');
  pins.motors.forEach((m, i) => {
    const [, , , oa, ob] = ch2[i % 2];
    for (const t of motorTerm[m.id] || []) { b.wire([drivers[Math.floor(i / 2)], oa!], [ch, `${t}+`], 'red'); b.wire([drivers[Math.floor(i / 2)], ob!], [ch, `${t}-`], 'black'); }
  });
  b.step('Controller board', `Stand the ${CONTROLLERS[ctrl].label} on the deck and wire the driver inputs: a PWM pin sets each side's speed, two pins set its direction.`);
  const board = b.part(BOARD[ctrl], ...at(-45, -28));
  b.wire([drivers[0], 'GND'], [board, pw.gnd], 'black');
  if (cfg.driver === 'tb6612') for (const d of drivers) { b.wire([board, logic], [d, 'VCC'], 'red'); b.wire([board, logic], [d, 'STBY'], 'red'); }
  pins.motors.forEach((m, i) => {
    const drv = drivers[Math.floor(i / 2)];
    const [en, a, bb] = ch2[i % 2];
    if (en && m.en !== null) b.wire([board, boardPin(ctrl, m.en)], [drv, en], sig());
    if (m.a !== null) b.wire([board, boardPin(ctrl, m.a)], [drv, a!], sig());
    if (m.b !== null) b.wire([board, boardPin(ctrl, m.b)], [drv, bb!], sig());
  });
  if (pins.line.length) {
    b.step('Line sensors', 'Fit the line sensors at the front, looking at the floor, left to right. Each one outputs HIGH over the black line.');
    if (pins.line.length === 5) {
      const l = b.part('line-5ch', ...at(88, 0), {}, 1);
      pins.line.forEach((g, i) => g !== null && b.wire([board, boardPin(ctrl, g)], [l, `OUT${i + 1}`], sig()));
      b.wire([board, logic], [l, '5V'], 'red'); b.wire([board, pw.gnd], [l, 'GND'], 'black');
    } else pins.line.forEach((g, i) => {
      const l = b.part('line-tcrt5000', ...at(90, (i - (pins.line.length - 1) / 2) * 22), {}, 1);
      if (g !== null) b.wire([board, boardPin(ctrl, g)], [l, 'DO'], sig());
      b.wire([board, logic], [l, 'VCC'], 'red'); b.wire([board, pw.gnd], [l, 'GND'], 'black');
    });
  }
  if (pins.trig !== null) {
    b.step('Ultrasonic sensor', 'Fit the HC-SR04 at the front, its "eyes" looking forward. TRIG starts a ping, ECHO is HIGH for as long as the echo takes to come back.');
    const u = b.part('hc-sr04', ...at(70, 0), {}, 1);
    b.wire([board, boardPin(ctrl, pins.trig)], [u, 'TRIG'], sig()); if (pins.echo !== null) b.wire([board, boardPin(ctrl, pins.echo)], [u, 'ECHO'], sig());
    b.wire([board, pw.v5], [u, 'VCC'], 'red'); b.wire([board, pw.gnd], [u, 'GND'], 'black');
  }
  [pins.irL, pins.irR].forEach((g, i) => {
    if (g === null) return;
    if (i === 0) b.step('IR obstacle sensors', 'One IR obstacle sensor on each front corner: its output goes LOW when something is close.');
    const ir = b.part('ir-obstacle', ...at(80, i ? 50 : -50), {}, 1);
    b.wire([board, boardPin(ctrl, g)], [ir, 'OUT'], sig()); b.wire([board, logic], [ir, 'VCC'], 'red'); b.wire([board, pw.gnd], [ir, 'GND'], 'black');
  });
  const lang = langFor(ctrl, want);
  b.code(partDef(type).starterCode!({ ...props, scan: false, camera: false, enc: false }, lang), lang);
  b.p.activeBoard = board;
  return { build: b, board, lang, arena: pins.line.length ? 'line' : 'maze' };
}

// ---------------------------------------------------------------- drone: frame + motors + props + ESCs + FC
function droneParts(type: string, props: Record<string, any>, x: number, z: number, name: string): Components {
  const ctrl = droneController(type);
  if (ctrl !== 'uno') return { error: 'Drones are built from components with the Arduino flight controller (Uno / Nano class). Switch the controller to Arduino first.' };
  const cfg = droneCfg(props, ctrl);
  const n = cfg.rotors;
  if (![4, 5, 6].includes(n)) return { error: 'Drone frames have 4, 5 or 6 arms (coaxial Y6 stays prebuilt).' };
  const { pins } = dronePins(cfg);
  const dd = droneDims(cfg);
  const line = cfg.program === 'line';
  const b = new Build(name || `Drone ${n} rotors (components)`);
  const at = (dx: number, dz: number) => [x + dx, z + dz] as const;
  const D = (g: number) => (g >= 14 ? `A${g - 14}` : `D${g}`);
  b.step('Frame', `Place the ${n}-arm drone frame. Its centre plate carries the electronics, each arm ends in a motor pad, and the power-distribution pads (BAT+ / BAT−, M1…M${n}) feed the ESCs.`);
  const f = b.part('frame-drone', x, z, { arms: n });
  b.step('Motors and propellers', 'Put an A2212 brushless motor on every pad and a propeller on every motor. Neighbouring props spin opposite ways (CW / CCW) so their torques cancel; a wrong one makes the drone spin.');
  const motors: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = armAt(n, i);
    motors.push(b.part('bldc-a2212', ...at(a.x, a.z)));
    b.part('propeller', ...at(a.x, a.z), { dir: i % 2 === 0 ? 'cw' : 'ccw' });
  }
  b.step('ESCs', 'Strap one ESC on each arm. Its three thick wires go to the motor (any order: swap two if it spins backwards), its power leads to the frame\'s M pads.');
  const escs: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = armAt(n, i);
    const e = b.part('esc-brushless', ...at(a.x * 0.55, a.z * 0.55));
    escs.push(e);
    for (const ph of ['A', 'B', 'C']) b.wire([e, ph], [motors[i], ph], ph === 'A' ? 'yellow' : ph === 'B' ? 'blue' : 'green');
    if (i < 4) { b.wire([f, `M${i + 1}+`], [e, 'BAT+'], 'red'); b.wire([f, `M${i + 1}-`], [e, 'BAT-'], 'black'); }
  }
  b.step('Flight controller and sensors', 'An Arduino Nano is the flight controller. The MPU-6050 (gyro + accelerometer) and the BMP280 (barometer) share its I2C bus: SDA → A4, SCL → A5, power from 3.3 V.');
  const nano = b.part('arduino-nano', ...at(-45, 0), {}, 1);
  const imu = b.part('mpu6050', ...at(0, 5));
  const baro = b.part('bmp280', ...at(25, 5));
  for (const sn of [imu, baro]) { b.wire([sn, 'SDA'], [nano, D(pins.sda)], 'blue'); b.wire([sn, 'SCL'], [nano, D(pins.scl)], 'yellow'); b.wire([sn, 'VCC'], [nano, '3V3'], 'red'); b.wire([sn, 'GND'], [nano, 'GND'], 'black'); }
  b.step('ESC signals', 'Each ESC\'s signal wire goes to a PWM-capable pin of the Nano, in motor order (motor 1 = front right, then clockwise). The first ESC\'s BEC (5 V) powers the Nano.');
  escs.forEach((e, i) => { const g = pins.esc[i]; if (g !== undefined) b.wire([e, 'SIG'], [nano, D(g)], 'white'); b.wire([e, 'GND'], [nano, 'GND'], 'black'); });
  b.wire([escs[0], 'BEC'], [nano, '5V'], 'red');
  if (line) {
    b.step('Downward camera', 'Stand the AI vision camera on the plate: on a drone frame it looks down at the floor. It talks I2C on the same bus (SDA → A4, SCL → A5) and runs line tracking itself.');
    const cam = b.part('ai-vision-camera', ...at(0, -32));
    b.wire([cam, 'SDA'], [nano, D(pins.sda)], 'blue'); b.wire([cam, 'SCL'], [nano, D(pins.scl)], 'yellow');
    b.wire([cam, 'VCC'], [nano, '5V'], 'red'); b.wire([cam, 'GND'], [nano, 'GND'], 'black');
  }
  b.step('Battery', `Strap the ${dd.cells}S LiPo on the plate and connect it to the frame's BAT+ / BAT− pads last (props off while you work on a real drone).`);
  const bat = b.part('battery-lipo', ...at(0, 38), { cells: dd.cells, mah: dd.mah, charge: 100 });
  b.wire([bat, 'BP'], [f, 'BAT+'], 'red'); b.wire([bat, 'BM'], [f, 'BAT-'], 'black');
  b.code(partDef(type).starterCode!(props, 'cpp'), 'cpp');
  b.p.activeBoard = nano;
  return { build: b, board: nano, lang: 'cpp', arena: line ? 'line' : 'flight' };
}

// ---------------------------------------------------------------- arm: frame kit + board + servo supply (+ camera)
function armParts(type: string, props: Record<string, any>, x: number, z: number, name: string): Components {
  const ctrl = armController(type);
  if (ctrl !== 'uno') return { error: 'Robot arms are built from components with an Arduino Uno so far. Switch the controller to Arduino first.' };
  const base = armCfg(props, ctrl);
  if (base.style !== 'desk4' && base.style !== 'servo6') return { error: 'The 4-DOF desktop arm and the 6-DOF servo arm can be built from components; SCARA, delta and the cobot stay prebuilt.' };
  const six = base.style === 'servo6';
  const vision = six && base.camera && base.program === 'vision';
  return armFrameParts(six ? 'frame-arm6' : 'frame-arm', six ? { camera: vision } : {}, x, z, name || (six ? 'Robot arm 6-DOF (components)' : 'Robot arm 4-DOF (components)'));
}

/**
 * An arm frame kit (4-DOF, 6-DOF or your own design from the Robot arm designer) wired to an Uno and a servo
 * battery, with the pick-and-place (or camera sorting) program for exactly that arm.
 */
export function armFrameParts(frameType: string, frameProps: Record<string, any>, x: number, z: number, name: string): Components {
  const kit = ARM_KITS[frameType];
  if (!kit) return { error: 'Not a robot arm frame kit.' };
  const cfg = frameArmCfg(frameType, frameProps);
  const { pins } = armPins(cfg);
  const vision = cfg.camera && cfg.program === 'vision';
  const b = new Build(name);
  const at = (dx: number, dz: number) => [x + dx, z + dz] as const;
  const servoName = armDims(cfg).servo === 'sg90' ? 'SG90' : 'MG996R';
  b.step(kit.custom ? 'Your arm design' : 'Arm kit', kit.custom
    ? `Place the Robot arm designer kit: ${kit.dof} ${servoName} servos (${jointsOf(cfg).join(', ')}) on the links you chose; their connectors are on the servo breakout board at the back of the base plate.`
    : kit.dof === 6 ? 'Place the 6-DOF metal arm kit: six MG996R servos (base, shoulder, elbow, wrist pitch, wrist roll, claw) are fitted, their connectors on the servo breakout board at the back of the base plate.' : 'Place the 4-DOF arm kit: four SG90 servos (base, shoulder, elbow, claw) are fitted, their connectors on the servo breakout board at the back of the base plate.');
  const fr = b.part(frameType, x, z, frameProps);
  b.step('Board and servo supply', 'Stand the Uno on the base plate, turned so its digital pins face the servo breakout board. The servos get their own supply (4 × AA, 6 V) on the SERVO POWER terminal: a USB port cannot deliver the current of several servos. Join the battery − to the Uno GND as well, so the signals share a ground.');
  const uno = b.part('arduino-uno', ...at(0, 70), {}, 2);
  const bat = b.part('battery-4aa', ...at(-10, 182));
  b.wire([bat, '+'], [fr, 'SERVO_V'], 'red');
  b.wire([bat, '-'], [fr, 'SERVO_GND'], 'black');
  b.wire([fr, 'SERVO_GND'], [uno, 'GND'], 'black');
  b.step('Servo signals', 'Each servo is already plugged into the breakout board. Wire every pin of the SERVO SIGNALS header to the Uno pin the program uses for that joint (left to right, no wire crosses another).');
  jointsOf(cfg).forEach((j, i) => {
    const sv = pins.servos[i];
    if (sv?.gpio !== null && sv?.gpio !== undefined) b.wire([fr, `${j.toUpperCase()}_SIG`], [uno, boardPin('uno', sv.gpio)], SIG[i % SIG.length]);
  });
  if (vision) {
    b.step('Wrist camera', 'The AI vision camera on the wrist talks I2C. Wire the CAMERA I2C header: SDA → the SDA pin of the Uno, SCL → SCL (next to AREF), VCC → 5 V, GND → GND.');
    b.wire([fr, 'CAM_SDA'], [uno, 'SDA'], 'blue'); b.wire([fr, 'CAM_SCL'], [uno, 'SCL'], 'yellow');
    b.wire([fr, 'CAM_VCC'], [uno, '5V'], 'red'); b.wire([fr, 'CAM_GND'], [uno, 'GND'], 'black');
  }
  b.code(armStarter(cfg, 'cpp'), 'cpp');
  b.p.activeBoard = uno;
  return { build: b, board: uno, lang: 'cpp', arena: 'warehouse' };
}
