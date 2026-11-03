// Docs for drones: the doc of a prebuilt drone on the bench (from its exact configuration) and the
// build-from-scratch guide used by the Build guide selector.
import { CONTROLLERS, COMPARE_NOTE, type ControllerId, type PinAlloc } from './common.ts';
import { DRONE_CLASSES, droneCfg, droneDims, dronePins, droneTuning, motorLayout, droneLine, type DroneCfg, type DronePins } from './drone.ts';
import { droneStarter, DRONE_FACADE_EXAMPLE } from './drone-code.ts';
import { registerRobotGuide } from '../docs/robot-guides.ts';
import { priceOf, money } from '../parts/prices.ts';

const FENCE = '```';
const langName = (cfg: DroneCfg, l: string) => (l === 'cpp' ? 'Arduino C++' : cfg.controller === 'rpi' ? 'Python 3 (DroneKit)' : 'MicroPython');

/** The drone's wiring as a 2D diagram spec. */
export function droneWiring(cfg: DroneCfg, pm: { pins: DronePins; alloc: PinAlloc }) {
  const c = CONTROLLERS[cfg.controller];
  const net = (g: number | null) => (g === null ? null : pm.alloc.map.find((m) => m.gpio === g)?.net ?? String(g));
  const lay = motorLayout(cfg.rotors), d = droneDims(cfg);
  const parts: { id: string; title: string; subtitle?: string }[] = [
    { id: 'bat', title: `${d.cells}S LiPo battery`, subtitle: `${(d.cells * 3.7).toFixed(1)} V · ${d.mah} mAh · XT60` },
    { id: 'pdb', title: 'Power distribution board', subtitle: 'battery → ESCs, 5 V BEC → board' },
    { id: 'imu', title: 'MPU-6050 IMU', subtitle: 'I2C 0x68 · gyro + accelerometer' },
    { id: 'baro', title: 'BMP280 barometer', subtitle: 'I2C 0x76 · altitude' },
  ];
  const wires: { a: string; b: string; color?: string; note?: string }[] = [
    { a: 'bat:+', b: 'pdb:BAT+', color: '#d42a2a' }, { a: 'bat:−', b: 'pdb:BAT−', color: '#1e1e20' },
    { a: 'pdb:5V', b: `board:${cfg.controller === 'uno' ? '5V' : cfg.controller === 'esp32' ? 'VIN' : cfg.controller === 'pico' ? 'VSYS' : '5V'}`, color: '#d42a2a', note: 'BEC 5 V' }, { a: 'pdb:GND', b: 'board:GND', color: '#1e1e20' },
    { a: `board:${net(pm.pins.sda)}`, b: 'imu:SDA' }, { a: `board:${net(pm.pins.scl)}`, b: 'imu:SCL' }, { a: `board:${c.vcc === 5 ? '5V' : '3V3'}`, b: 'imu:VCC', color: '#d42a2a' }, { a: 'board:GND', b: 'imu:GND', color: '#1e1e20' },
    { a: `board:${net(pm.pins.sda)}`, b: 'baro:SDA' }, { a: `board:${net(pm.pins.scl)}`, b: 'baro:SCL' }, { a: 'board:3V3', b: 'baro:VCC', color: '#d42a2a' }, { a: 'board:GND', b: 'baro:GND', color: '#1e1e20' },
  ];
  pm.pins.esc.forEach((g, i) => {
    parts.push({ id: `esc${i}`, title: `ESC ${i + 1} → motor ${i + 1}`, subtitle: `${lay[i].name}, ${lay[i].spin > 0 ? 'CW' : 'CCW'}` });
    wires.push({ a: `board:${net(g)}`, b: `esc${i}:SIG`, color: '#f5f6fa' }, { a: 'pdb:GND', b: `esc${i}:GND`, color: '#1e1e20' }, { a: 'pdb:BAT+', b: `esc${i}:BAT+`, color: '#d42a2a' });
  });
  if (cfg.gps) { parts.push({ id: 'gps', title: 'GPS (NEO-M8N)', subtitle: 'UART 9600 · on the mast' }); wires.push({ a: 'board:3V3', b: 'gps:VCC', color: '#d42a2a' }, { a: 'board:GND', b: 'gps:GND', color: '#1e1e20' }); }
  return { board: { title: c.label.split(' (')[0], subtitle: cfg.controller === 'rpi' ? 'companion + flight firmware' : 'flight controller' }, parts, wires };
}

function kit(cfg: DroneCfg) {
  const d = droneDims(cfg), c = CONTROLLERS[cfg.controller];
  const big = d.R > 0.3;
  const rows: { name: string; qty: number; unit: number }[] = [
    { name: cfg.controller === 'uno' ? 'Arduino Nano (flight controller)' : c.label.split(' (')[0], qty: 1, unit: priceOf(cfg.controller === 'uno' ? 'arduino-nano' : c.board).usd },
    { name: `Frame (${Math.round(d.R * 2000)} mm, ${cfg.rotors} arms)`, qty: 1, unit: big ? 380 * d.R : cfg.style === 'fpv5' ? 45 : 22 },
    { name: `Brushless motor ${d.motor}`, qty: cfg.rotors, unit: big ? 160 * d.R * 2 : cfg.style === 'fpv5' ? 22 : 12 },
    { name: `ESC ${big ? '60' : '30'} A`, qty: cfg.rotors, unit: big ? 45 : 11 },
    { name: `Propeller ${d.prop}″ (CW + CCW pairs)`, qty: cfg.rotors, unit: big ? 25 * d.R * 2 : 1.5 },
    { name: `${d.cells}S LiPo ${d.mah} mAh`, qty: 1, unit: Math.round(d.cells * d.mah * 0.0035 + 8) },
    { name: 'Power distribution board + XT60', qty: 1, unit: 6 },
    { name: 'MPU-6050 IMU', qty: 1, unit: priceOf('mpu6050').usd },
    { name: 'BMP280 barometer', qty: 1, unit: priceOf('bmp280').usd },
  ];
  if (cfg.gps) rows.push({ name: 'GPS NEO-M8N + mast', qty: 1, unit: 18 });
  if (cfg.camera !== 'off') rows.push({ name: cfg.camera === 'down' ? 'Downward camera' : 'Camera (gimbal / FPV)', qty: 1, unit: cfg.camera === 'down' ? 9 : 25 });
  if (cfg.controller === 'rpi') rows.push({ name: 'F4 flight controller with flight firmware (ArduPilot / PX4 class)', qty: 1, unit: 40 });
  return { rows, total: rows.reduce((t, r) => t + r.qty * r.unit, 0) };
}

const API_CPP = `| Call | Library | What it does |
|---|---|---|
| \`esc[i].attach(pin, 1000, 2000)\` | Servo / ESP32Servo | ESC signal pin, 1000–2000 µs pulses |
| \`esc[i].writeMicroseconds(us)\` | Servo | 1000 = stopped, 2000 = full throttle |
| \`mpu.begin()\`, \`mpu.getEvent(&a, &g, &t)\` | Adafruit_MPU6050 | acceleration (m/s²) and rotation (rad/s) |
| \`bmp.begin(0x76)\`, \`bmp.readAltitude(1013.25)\` | Adafruit_BMP280 | altitude (m) from air pressure |`;
const API_MPY = `| Call | Driver | What it does |
|---|---|---|
| \`PWM(Pin(p), freq=50)\`, \`duty_u16(us * 65535 // 20000)\` | machine | ESC pulse 1000–2000 µs |
| \`MPU6050(i2c)\`, \`imu.accel.xyz\`, \`imu.gyro.xyz\` | micropython-IMU | acceleration (g), rotation (°/s) |
| \`BMP280(i2c)\`, \`bmp.pressure\` | micropython-bmp280 | pressure (Pa) → altitude |`;
const API_PY = `| Call | Library | What it does |
|---|---|---|
| \`connect('/dev/serial0', baud=921600, wait_ready=True)\` | dronekit | connect to the flight controller (MAVLink) |
| \`vehicle.mode = VehicleMode("GUIDED")\` | dronekit | GUIDED, LOITER, LAND, RTL (return home), STABILIZE |
| \`vehicle.armed = True\` | dronekit | start the motors |
| \`vehicle.simple_takeoff(alt)\` | dronekit | climb to *alt* metres (returns at once: wait in a loop) |
| \`vehicle.simple_goto(LocationGlobalRelative(lat, lon, alt))\` | dronekit | fly to a GPS point |
| \`vehicle.location.global_relative_frame.alt\` | dronekit | altitude above home (also \`.lat\`, \`.lon\`) |
| \`vehicle.attitude.roll / pitch / yaw\`, \`vehicle.heading\`, \`vehicle.velocity\`, \`vehicle.battery.voltage\` | dronekit | telemetry |
| \`vehicle.send_velocity(north, east, down)\`, \`vehicle.condition_yaw(deg)\` | DroneKit example helpers (built in) | move at a speed (m/s) for 1 s; face a heading |`;

export function droneDoc(cfg: DroneCfg, pm: { pins: DronePins; alloc: PinAlloc }, codeLang?: string) {
  const cls = DRONE_CLASSES[cfg.style], d = droneDims(cfg), c = CONTROLLERS[cfg.controller], k = droneTuning(cfg);
  const lang = codeLang && (c.langs as string[]).includes(codeLang) ? codeLang : c.langs[0];
  const langs = [...c.langs].sort((a, b) => (a === lang ? -1 : b === lang ? 1 : 0));
  const cur = (() => { try { return localStorage.getItem('openbench.currency') || 'USD'; } catch { return 'USD'; } })();
  const kt = kit(cfg), lay = motorLayout(cfg.rotors);
  return `# ${cls.label}

${cls.blurb}

> **Note** — Comparable real products: ${cls.compare}. ${COMPARE_NOTE}

| Fact | Value |
|---|---|
| Rotors | ${cfg.rotors} (${cfg.rotors === 4 ? 'quadcopter X' : cfg.rotors === 5 ? 'pentacopter' : 'hexacopter'}) |
| Size | ${Math.round(d.R * 2000)} mm motor to motor · ${d.mass} kg |
| Motors / props | ${d.motor} · ${d.prop}″ |
| Battery | ${d.cells}S LiPo ${d.mah} mAh (${(d.cells * 3.7).toFixed(1)} V nominal) |
| Thrust / weight | ${d.tw} (hover at about ${Math.round(k.hover * 100)} % throttle) |
| Flight controller | ${c.label}${cfg.controller === 'rpi' ? ' as companion computer' : ''} |

## Parts and price
| Part | Qty | Each | Total |
|---|---|---|---|
${kt.rows.map((r) => `| ${r.name} | ${r.qty} | ${money(r.unit, cur)} | ${money(r.unit * r.qty, cur)} |`).join('\n')}
| **Kit total** | | | **${money(kt.total, cur)}** |

## Wiring diagram
${FENCE}wiring
${JSON.stringify(droneWiring(cfg, pm))}
${FENCE}

## Pin map
| Function | Board pin | In code |
|---|---|---|
${pm.alloc.map.map((m) => `| ${m.fn} | ${m.net} | \`${m.code}\` |`).join('\n')}

## Motor order and spin
Motor 1 is **front-right**, then clockwise seen from above. Neighbouring motors spin opposite ways so their reaction torques cancel; a yaw turn speeds up one set and slows the other.
| Motor | Position | Spin | Prop |
|---|---|---|---|
${lay.map((m, i) => `| ${i + 1} | ${m.name} | ${m.spin > 0 ? 'clockwise' : 'counter-clockwise'} | ${m.spin > 0 ? 'CW (R)' : 'CCW'} |`).join('\n')}

> **Warning** — Take the propellers **off** whenever the drone is on a desk with the battery connected. A spinning ${d.prop}-inch prop cuts skin.

## How it flies (the control loop)
Every 4 ms the flight controller:
1. **Reads the IMU** — the gyro says how fast it is rotating, the accelerometer where "down" is. A *complementary filter* fuses them: \`roll = 0.98 × (roll + gyro × dt) + 0.02 × accelerometer angle\`.
2. **Reads the barometer** — air pressure falls about 12 Pa per metre, so it gives the altitude.
3. **PID** — for each axis the error (target − measured) gives a correction: **P** pushes back in proportion, **D** (the rotation rate) damps the swing, **I** removes slow drift (used for altitude).
4. **Mixes** — motor *i* gets \`throttle·MIX_T + roll·MIX_R + pitch·MIX_P + yaw·MIX_Y\`. The mixer table comes from each motor's position and spin (on a quad simply −x, +y and −spin), so each command turns the drone about one axis only.
5. **Sends the pulses** — 1000 µs = stopped, 2000 µs = full.

Tuned gains for this airframe: hover ${k.hover}, angle P ${k.kpAngle}/°, rate D ${k.kdRate}/(°/s), yaw P ${k.kpYaw}, climb-rate P ${k.kpAlt}.

## Programming APIs
### Arduino C++ (flight controller on the board)
${API_CPP}
${cfg.controller !== 'uno' && cfg.controller !== 'rpi' ? `### MicroPython\n${API_MPY}\n` : ''}${cfg.controller === 'rpi' ? `### Python on the Raspberry Pi (companion computer)
The Pi does not stabilise the drone itself: a small flight controller with flight firmware (ArduPilot / PX4 class) does, and the Pi sends it high-level commands over MAVLink.
${API_PY}

**Beginner layer** — the \`Drone\` class does the waiting for you:
${FENCE}python
${DRONE_FACADE_EXAMPLE}
${FENCE}
` : ''}
## Starter program
**Generate** in the Code panel writes it into the editor.

${langs.map((l, i) => `### ${i ? 'Same in' : 'Program'} — ${langName(cfg, l)}
${FENCE}${l === 'cpp' ? 'cpp' : 'python'}
${droneStarter(cfg, l)}${FENCE}`).join('\n\n')}

## Fly it in the Play area
${cfg.camera === 'down' && !droneLine(cfg) ? '> **Tip** — Set **Starter program → Follow the line** to fly a camera line-follower.\n\n' : ''}
1. Open the **Play area** → **Flight field**.
2. Press **Run**. ${droneLine(cfg) ? 'On the **Line track** (choose it instead of the Flight field) the drone takes off to 0.8 m and follows the black tape with its downward camera: the line’s position under the drone steers it sideways, its direction ahead turns it, and it slows on bends.' : cfg.controller === 'rpi' ? 'The mission takes off to 2 m, flies a square and comes home.' : 'After 1 s the drone takes off to 1.5 m, hovers, darts forward and lands.'}
3. Turn on **⌨ Keyboard → board** to fly it yourself (keys are listed at the top of the program).
4. Use the **Chase** or **FPV** camera; the HUD shows altitude, attitude and each motor's throttle.
`;
}

/** Build guide: a drone from separate parts (frame, motors, ESCs, battery, IMU, board), for one board and language. */
function droneScratchGuide(ctrl: ControllerId, lang: string, opt: Record<string, any>) {
  const cfg = droneCfg({ style: 'kit450', rotors: opt.rotors || 4, mode: 'kit' }, ctrl);
  const pm = dronePins(cfg), d = droneDims(cfg), c = CONTROLLERS[ctrl], lay = motorLayout(cfg.rotors);
  const board = ctrl === 'uno' ? 'Arduino Nano' : c.label.split(' (')[0];
  return `# Build a drone from scratch — ${cfg.rotors} rotors, ${board}, ${langName(cfg, lang)}

A ${cfg.rotors === 4 ? 'quadcopter' : cfg.rotors === 5 ? 'pentacopter' : 'hexacopter'} on a 450 mm-class frame with ${d.motor} motors and ${d.prop}″ props.

## 1. Parts
| You need | Search for | Why |
|---|---|---|
| Frame, ${cfg.rotors} arms | *Drone frame* (Frames) | Holds everything; centre plate is the power board |
| ${cfg.rotors} × brushless motor | *A2212* | ${d.motor}: spins the prop |
| ${cfg.rotors} × ESC | *Brushless ESC 30 A* | Turns the board's pulses into 3-phase motor power |
| ${cfg.rotors} × propeller | ${d.prop}″ CW + CCW | Half spin each way |
| LiPo battery | *LiPo* ${d.cells}S | ${(d.cells * 3.7).toFixed(1)} V for the motors |
| IMU | *MPU-6050* | Senses tilt and rotation |
| Barometer | *BMP280* | Senses altitude |
| ${board} | *${board}* | The flight controller |

## 2. Assemble the frame (real drone)
1. Screw the arms to the bottom plate; the battery leads go to the plate's **+/− pads** (it is the power distribution board).
2. Mount a motor at the end of each arm. Motor 1 is **front-right**, then clockwise: ${lay.map((m, i) => `${i + 1} ${m.name} ${m.spin > 0 ? 'CW' : 'CCW'}`).join(', ')}.
3. Solder each ESC's power leads to the plate, and its three motor wires to the motor (swap any two to reverse the spin).
4. Fix the board and the IMU in the **centre**, the IMU flat with its arrow pointing forward, on soft foam (vibration).
5. Strap the battery underneath, centred, so the drone balances at its middle.

> **Tip** — Fit the props **last**, after the motors spin the right way in the test program. CW props on CW motors.

## 3. Wiring
${FENCE}wiring
${JSON.stringify(droneWiring(cfg, pm))}
${FENCE}

| From | To |
|---|---|
${pm.alloc.map.map((m) => `| **${m.net}** | ${m.fn} |`).join('\n')}
| ESC red (BEC 5 V) — **one ESC only** | board 5 V / VIN |
| every ESC black | board GND |

## 4. The program (${langName(cfg, lang)})
${FENCE}${lang === 'cpp' ? 'cpp' : 'python'}
${droneStarter(cfg, lang)}${FENCE}

## 5. First flight (safely)
1. Props off: run the program and check each motor's spin direction.
2. Props on, outdoors or in the **Play area → Flight field**: the mission takes off to 1.5 m and lands.
3. If it wobbles, lower **KP_ANGLE**; if it drifts slowly back and forth, raise **KD_RATE** a little.
`;
}
const guide = droneScratchGuide as any;
registerRobotGuide('drone', guide);
