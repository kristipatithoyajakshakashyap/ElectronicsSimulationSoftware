// Docs for robot cars: the doc of a prebuilt car on the bench (made from its exact configuration) and the
// "Build a robot car from scratch" guide.
import { CONTROLLERS, COMPARE_NOTE } from './common.ts';
import { CAR_CLASSES, DRIVER_NAME, carDims, type CarCfg, type CarPins } from './car.ts';
import { carStarter } from './car-code.ts';
import { registerGuide } from '../docs/registry.ts';
import { expandRobots } from './expand.ts';
import { partDef } from '../parts/registry.ts';
import { priceOf, money } from '../parts/prices.ts';
import type { PinAlloc } from './common.ts';

/** The wiring as a 2D diagram spec (docs ```wiring block): board pins to the driver and sensors, driver to motors, power. */
export function carWiring(cfg: CarCfg, pm: { pins: CarPins; alloc: PinAlloc }) {
  const c = CONTROLLERS[cfg.controller];
  const net = (g: number | null) => (g === null ? null : pm.alloc.map.find((m) => m.gpio === g)?.net ?? String(g));
  const logicV = c.vcc === 5 ? '5V' : '3V3';
  const two = pm.pins.motors.length > 2;
  const drvName = cfg.driver === 'l298n' ? 'L298N' : cfg.driver === 'tb6612' ? 'TB6612FNG' : 'DRV8833';
  const parts: { id: string; title: string; subtitle?: string }[] = [];
  const wires: { a: string; b: string; color?: string; note?: string }[] = [];
  const drvPins = cfg.driver === 'l298n' ? [['ENA', 'IN1', 'IN2', 'OUT1', 'OUT2'], ['ENB', 'IN3', 'IN4', 'OUT3', 'OUT4']]
    : cfg.driver === 'tb6612' ? [['PWMA', 'AIN1', 'AIN2', 'AO1', 'AO2'], ['PWMB', 'BIN1', 'BIN2', 'BO1', 'BO2']]
      : [[null, 'IN1', 'IN2', 'OUT1', 'OUT2'], [null, 'IN3', 'IN4', 'OUT3', 'OUT4']];
  const nDrv = two ? 2 : 1;
  for (let i = 0; i < nDrv; i++) parts.push({ id: `drv${i}`, title: `${drvName}${two ? ` #${i + 1}` : ''}`, subtitle: 'motor driver' });
  pm.pins.motors.forEach((m, i) => {
    const drv = `drv${Math.floor(i / 2)}`, [en, a, b, o1, o2] = drvPins[i % 2];
    if (en && m.en !== null) wires.push({ a: `board:${net(m.en)}`, b: `${drv}:${en}`, note: 'speed (PWM)' });
    wires.push({ a: `board:${net(m.a)}`, b: `${drv}:${a}` }, { a: `board:${net(m.b)}`, b: `${drv}:${b}` });
    const name = { L: 'Left motor', R: 'Right motor', D: 'Drive motor', FL: 'Front-left motor', FR: 'Front-right motor', RL: 'Rear-left motor', RR: 'Rear-right motor' }[m.id] || m.id;
    parts.push({ id: `m${m.id}`, title: name, subtitle: cfg.drive === '4wd' && (m.id === 'L' || m.id === 'R') ? 'both motors of this side in parallel' : 'gear motor' });
    wires.push({ a: `${drv}:${o1}`, b: `m${m.id}:M+`, color: '#d42a2a' }, { a: `${drv}:${o2}`, b: `m${m.id}:M−`, color: '#1e1e20' });
  });
  if (pm.pins.line.length) {
    if (pm.pins.line.length === 5) {
      parts.push({ id: 'line', title: '5-channel line sensor', subtitle: 'HIGH = black' });
      pm.pins.line.forEach((g, i) => wires.push({ a: `board:${net(g)}`, b: `line:OUT${i + 1}` }));
      wires.push({ a: `board:${logicV}`, b: 'line:VCC' }, { a: 'board:GND', b: 'line:GND' });
    } else {
      ['left', 'centre', 'right'].forEach((n, i) => {
        parts.push({ id: `ln${i}`, title: `Line sensor (${n})`, subtitle: 'TCRT5000 module' });
        wires.push({ a: `board:${net(pm.pins.line[i])}`, b: `ln${i}:DO` }, { a: `board:${logicV}`, b: `ln${i}:VCC` }, { a: 'board:GND', b: `ln${i}:GND` });
      });
    }
  }
  if (pm.pins.trig !== null) {
    parts.push({ id: 'us', title: 'HC-SR04 ultrasonic', subtitle: c.vcc === 5 ? '5 V' : '5 V supply; ECHO through a 1k/2k divider to 3.3 V' });
    wires.push({ a: `board:${net(pm.pins.trig)}`, b: 'us:TRIG' }, { a: `board:${net(pm.pins.echo)}`, b: 'us:ECHO' }, { a: 'board:5V', b: 'us:VCC' }, { a: 'board:GND', b: 'us:GND' });
  }
  if (pm.pins.scan !== null || pm.pins.steer !== null) {
    const g = pm.pins.scan ?? pm.pins.steer;
    parts.push({ id: 'sv', title: pm.pins.steer !== null ? 'Steering servo' : 'Scan servo (SG90)', subtitle: 'brown GND · red 5V · orange signal' });
    wires.push({ a: `board:${net(g)}`, b: 'sv:SIG', color: '#f07c1a' }, { a: 'board:5V', b: 'sv:VCC' }, { a: 'board:GND', b: 'sv:GND' });
  }
  if (pm.pins.irL !== null) {
    ['left', 'right'].forEach((n, i) => {
      parts.push({ id: `ir${i}`, title: `IR obstacle (${n})`, subtitle: 'OUT LOW = obstacle' });
      wires.push({ a: `board:${net(i ? pm.pins.irR : pm.pins.irL)}`, b: `ir${i}:OUT` }, { a: `board:${logicV}`, b: `ir${i}:VCC` }, { a: 'board:GND', b: `ir${i}:GND` });
    });
  }
  parts.push({ id: 'bat', title: `Battery ${cfg.battery}`, subtitle: 'motor power' });
  const vm = cfg.driver === 'l298n' ? '12V' : cfg.driver === 'tb6612' ? 'VM' : 'VM';
  for (let i = 0; i < nDrv; i++) wires.push({ a: 'bat:+', b: `drv${i}:${vm}`, color: '#d42a2a' }, { a: 'bat:−', b: `drv${i}:GND`, color: '#1e1e20' });
  wires.push({ a: 'board:GND', b: 'drv0:GND', color: '#1e1e20', note: 'common ground' });
  return { board: { title: c.label.split(' (')[0], subtitle: `${c.vcc} V logic` }, parts, wires };
}

/** Code in every language the board runs, the selected one first. */
function codeSections(cfg: CarCfg, lang: string) {
  const c = CONTROLLERS[cfg.controller];
  const langs = [...c.langs].sort((a, b) => (a === lang ? -1 : b === lang ? 1 : 0));
  const langName = (l: string) => (l === 'cpp' ? 'Arduino C++' : cfg.controller === 'rpi' ? 'Python 3 (gpiozero)' : 'MicroPython');
  return langs.map((l, i) => `### ${i === 0 ? 'Program' : 'Same program in'} — ${langName(l)}${i === 0 && langs.length > 1 ? ' (the language selected in the Code panel)' : ''}
\`\`\`${l === 'cpp' ? 'cpp' : 'python'}
${carStarter(cfg, l)}\`\`\``).join('\n\n');
}

export function carDoc(cfg: CarCfg, pm: { pins: CarPins; alloc: PinAlloc }, vmax: number, codeLang?: string) {
  const cls = CAR_CLASSES[cfg.style], d = carDims(cfg), c = CONTROLLERS[cfg.controller];
  const lang = codeLang && (c.langs as string[]).includes(codeLang) ? codeLang : c.langs[0];
  const kit = kitPrice(cfg);
  const cur = (() => { try { return localStorage.getItem('openbench.currency') || 'USD'; } catch { return 'USD'; } })();
  const langName = (l: string) => (l === 'cpp' ? 'Arduino C++' : cfg.controller === 'rpi' ? 'Python 3 (gpiozero)' : 'MicroPython');
  const parts: [string, string, string][] = [
    ['Controller', c.label.split(' (')[0], `Runs your program. Languages: ${c.langs.map(langName).join(', ')}.`],
    ['Motor driver', DRIVER_NAME[cfg.driver], cfg.driver === 'l298n' ? 'Turns 5 V logic into motor power. EN pins set speed (PWM), IN pins set direction. Drops ~1.8 V.' : cfg.driver === 'tb6612' ? 'Efficient MOSFET H-bridge (drops ~0.3 V). PWM sets speed, IN1/IN2 direction, STBY tied high.' : 'Small MOSFET H-bridge: PWM directly on the IN pins (one at a time) sets speed and direction.'],
    ['Motors', cfg.drive === 'mecanum' ? '4 × JGB37 gear motors (12 V, 330 rpm)' : cfg.drive === 'ackermann' ? '1 × 540 brushed drive motor + steering servo' : cfg.drive === '4wd' ? '4 × TT gear motor 1:48 (two per side, in parallel)' : '2 × TT gear motor 1:48 (~200 rpm at 6 V)', 'Gearbox turns fast weak motor rotation into slow strong wheel rotation.'],
    ['Wheels', cfg.drive === 'mecanum' ? `4 × mecanum ${d.R * 2} mm (2 left- and 2 right-handed)` : cfg.drive === 'tracks' ? 'Rubber tracks with drive sprockets' : `${cfg.drive === '2wd' ? '2 drive wheels + caster ball' : '4 wheels'}, ${d.R * 2} mm`, ''],
    ['Battery', `${cfg.battery}`, 'Powers the motors through the driver, and the board through its regulator. Never power motors from the board\'s 5 V pin.'],
  ];
  if (cfg.line) parts.push(['Line sensor', `${cfg.line}-channel IR (TCRT5000)`, 'An IR LED and a photo-transistor per channel: white floor reflects (output LOW), black tape absorbs (output HIGH).']);
  if (cfg.sonar) parts.push(['Ultrasonic', 'HC-SR04', 'Sends a 40 kHz ping; the echo time ÷ 58 = distance in cm (2–400 cm).']);
  if (cfg.scan) parts.push(['Scan servo', 'SG90 micro servo', 'Turns the ultrasonic sensor to look left and right (0–180°).']);
  if (cfg.drive === 'ackermann') parts.push(['Steering', 'MG996R servo + Ackermann linkage', '90° = straight; the front wheels turn like a real car.']);
  if (cfg.ir) parts.push(['IR obstacle', '2 × IR obstacle module', 'Output goes LOW when something is within ~15 cm.']);
  if (cfg.enc) parts.push(['Encoders', '2 × slotted disc + photo-interrupter', '20 slots per wheel turn: count pulses to measure distance and speed.']);
  if (cfg.camera) parts.push(['Camera', 'Camera module', 'See *Camera & vision* in Docs.']);
  return `# ${cls.label}

${cls.blurb}

> **Note** — Comparable real products: ${cls.compare}. ${COMPARE_NOTE}

| Fact | Value |
|---|---|
| Build | ${cfg.mode === 'kit' ? 'Kit — open frame, every part visible' : 'Professional — finished body'} |
| Drive | ${cfg.drive} |
| Size | ${d.L} × ${d.W} mm, ${d.mass} kg |
| Top speed | about ${vmax.toFixed(2)} m/s |
| Controller | ${c.label} |
| Language${c.langs.length > 1 ? 's' : ''} | ${c.langs.map(langName).join(' or ')} |

## Parts and price
The kit price is the sum of the parts (typical single-unit retail prices, 2026).

| Part | Qty | Each | Total |
|---|---|---|---|
${kit.rows.map((r) => `| ${r.name} | ${r.qty} | ${money(r.unit, cur)} | ${money(r.unit * r.qty, cur)} |`).join('\n')}
| **Kit total** | | | **${money(kit.total, cur)}** |

## What it is made of
| Part | Model | What it does |
|---|---|---|
${parts.map(([a, b, x]) => `| ${a} | ${b} | ${x} |`).join('\n')}

## Wiring diagram
Every connection inside this robot, as you would wire it on a real one:

\`\`\`wiring
${JSON.stringify(carWiring(cfg, pm))}
\`\`\`

## Pin map (how it is wired inside)
The parts are already wired to these pins. Your code must use the same pins.

| Function | Board pin | In code |
|---|---|---|
${pm.alloc.map.map((m) => `| ${m.fn} | ${m.net} | \`${m.code}\` |`).join('\n')}
${pm.alloc.missing.length ? `\n> **Warning** — Not enough free pins on the ${c.label.split(' (')[0]} for: ${pm.alloc.missing.join(', ')}. Choose a bigger board or turn off a sensor.\n` : ''}
## How the motors are driven
${cfg.driver === 'drv8833'
    ? 'Each motor has two inputs. PWM on **A** with **B** low turns it forward; PWM on **B** with **A** low turns it backward. Both low = coast.'
    : `Each motor has a speed pin (**${cfg.driver === 'l298n' ? 'EN' : 'PWM'}**) and two direction pins: **A = HIGH, B = LOW** forward, **A = LOW, B = HIGH** backward, both LOW stop. The speed is the PWM duty: \`analogWrite(EN, 0..255)\`.`}
${cfg.drive === 'mecanum' ? '\nMecanum wheels: forward = all four forward; **strafe right** = front-left and rear-right forward, front-right and rear-left backward; **rotate** = left side backward, right side forward.\n' : cfg.drive === 'ackermann' ? '\nCar steering: the drive motor sets speed, the steering servo sets the front wheel angle (90° straight, 60° left, 120° right).\n' : '\nSkid steering: same speed both sides = straight; different speeds = turn; opposite = spin in place.\n'}
## Starter program
Generated for exactly this configuration and board. In the Code panel, **Generate** writes it into the editor; the C++ / Python switch changes the language (on boards that run both).

${codeSections(cfg, lang)}

## Test it in the Play area
1. Open the **Play area** and choose ${cfg.line ? '**Line track**' : cfg.sonar || cfg.ir ? '**Obstacle maze**' : '**Sandbox**'}.
2. Press **Run** (F5). ${cfg.line ? 'The car follows the black line.' : cfg.sonar ? 'The car drives and turns away from walls.' : 'The car drives the demo pattern.'}
3. Turn on **⌨ Keyboard → board** (next to the Serial Monitor) and drive with **W A S D**, space to stop, **M** for automatic.
4. Use **Reset** to put the car back at the start; **Chase** / **FPV** cameras follow it.

## Safety in the real world
- Lift the wheels off the table the first time you run new code.
- Li-ion / LiPo batteries: never short them, charge with a proper charger, and switch off when not in use.
- Keep fingers away from gear motors and wheels while running.
`;
}

registerGuide({
  id: 'build-car', title: 'Build a robot car from scratch', icon: 'robot', group: 'Build guides',
  summary: '2WD or 4WD: chassis, motor driver, board, sensors, wiring and the first program.',
  body: () => `# Build a robot car from scratch

You will build a **2WD line-following / obstacle-avoiding car** — the classic first robot. The same steps work for 4WD (two motors per side on the same driver channel).

## 1. What you need (all in the Parts library)
| Part | Search for | Why |
|---|---|---|
| Chassis with motors and wheels | *Robot car chassis 2WD* (or 4WD) | The frame, 2 TT gear motors, wheels, caster |
| Motor driver | *L298N* (or TB6612 / DRV8833) | Boards cannot power motors directly |
| Controller | *Arduino Uno* (C++), *ESP32* / *Pico* (C++ or MicroPython), *Raspberry Pi 4* (Python) | Runs your program |
| Battery | *18650 battery holder* (2 cells) or *4 × AA* | Motor power (6–8 V) |
| Line sensor (optional) | *TCRT5000 line sensor* × 3 or *5-channel line sensor* | Sees the black line |
| Ultrasonic (optional) | *HC-SR04* | Measures distance to obstacles |
| Jumper wires | — | Connections |

## 2. Place the parts
1. Put the **chassis** on the bench. Each motor has two terminals on the plate (**L+ / L−**, **R+ / R−**).
2. Put the **L298N**, the **board** and the **battery** next to it (on a real car they sit on the chassis plate).
3. Put the **line sensors** and the **HC-SR04** in a row: on the real car they go at the front, left to right in the same order.

## 3. Wire the power (do this first)
| From | To |
|---|---|
| Battery **+** | L298N **12V** |
| Battery **−** | L298N **GND** |
| L298N **GND** | Board **GND** (common ground — required!) |
| L298N **5V** (with its 5 V jumper on) | Arduino **VIN** or **5V** — *or power the board from USB* |

> **Warning** — The board and the motor driver must share **GND**, or the control signals have no reference and the motors do not respond.

## 4. Wire the motors
| From | To |
|---|---|
| L298N **OUT1 / OUT2** | Left motor **L+ / L−** |
| L298N **OUT3 / OUT4** | Right motor **R+ / R−** |

If a wheel turns backwards later, swap its two wires (or swap its two direction pins in code).

## 5. Wire the control signals (Arduino Uno example)
| L298N pin | Arduino pin | Meaning |
|---|---|---|
| ENA (remove the jumper) | D5 (PWM ~) | Left speed |
| IN1 | D7 | Left direction A |
| IN2 | D8 | Left direction B |
| IN3 | D9 | Right direction A |
| IN4 | D11 | Right direction B |
| ENB (remove the jumper) | D6 (PWM ~) | Right speed |

Sensors: line sensors **OUT → A0, A1, A2**, **VCC → 5V**, **GND → GND**; HC-SR04 **TRIG → D12**, **ECHO → D10**, **VCC → 5V**, **GND → GND**.

> **Tip** — The **Circuit assistant** checks the wiring as you go and tells you exactly which pin is missing.

## 6. The first program
Click **Generate code from the circuit** in the Code panel — OpenBench writes a sketch for your wiring. Or start from this one:

\`\`\`cpp
const int ENA = 5, IN1 = 7, IN2 = 8;    // left motor
const int ENB = 6, IN3 = 9, IN4 = 11;   // right motor

void setMotor(int en, int a, int b, int speed) {   // -255..255
  digitalWrite(a, speed > 0 ? HIGH : LOW);
  digitalWrite(b, speed < 0 ? HIGH : LOW);
  analogWrite(en, abs(speed));
}
void drive(int left, int right) { setMotor(ENA, IN1, IN2, left); setMotor(ENB, IN3, IN4, right); }

void setup() {
  for (int p : { ENA, IN1, IN2, ENB, IN3, IN4 }) pinMode(p, OUTPUT);
}

void loop() {
  int l = digitalRead(A0), c = digitalRead(A1), r = digitalRead(A2);   // HIGH = black
  if (c) drive(160, 160);         // line in the middle: straight
  else if (l) drive(-60, 170);    // line on the left: turn left
  else if (r) drive(170, -60);    // line on the right: turn right
  else drive(0, 0);
}
\`\`\`

## 7. Test it
1. Press **Run**, open the **Play area**, choose **Line track**.
2. The chassis you built appears there; its motors follow your code and the sensors read the floor.
3. Tune the speeds: too fast and it overshoots corners, too slow and it stalls.

## 8. Next steps
- Add the HC-SR04 and stop before obstacles (*Obstacle maze* arena).
- Drive it from the keyboard — see **Keyboard control**.
- Upgrade to **4WD** (more grip) or **mecanum** wheels (drives sideways) using the prebuilt *Robot car* to compare.

## Python on a Raspberry Pi
\`\`\`python
from gpiozero import Robot, DigitalInputDevice
from time import sleep

robot = Robot(left=(17, 27, 12), right=(22, 23, 13))   # (forward, backward, enable) BCM pins
line = [DigitalInputDevice(p) for p in (5, 6, 16)]       # 1 = black

while True:
    l, c, r = (s.value for s in line)
    if c:   robot.forward(0.6)
    elif l: robot.left(0.5)
    elif r: robot.right(0.5)
    else:   robot.stop()
    sleep(0.02)
\`\`\`
`,
});

/** Parts of a prebuilt car with their prices (from its expansion into real parts) and the kit total. */
export function kitPrice(cfg: CarCfg) {
  const type = cfg.controller === 'uno' ? 'robot-car' : `robot-car-${cfg.controller}`;
  const st = expandRobots({ version: 1, name: '', nextId: 1, parts: { r: { id: 'r', type, x: 0, z: 0, rot: 0, props: { ...cfg }, label: '' } }, wires: {}, code: { text: '', auto: true } } as any);
  const groups = new Map<string, { name: string; qty: number; unit: number }>();
  for (const p of Object.values(st.parts)) {
    const g = groups.get(p.type) || { name: partDef(p.type)?.name || p.type, qty: 0, unit: priceOf(p.type).usd };
    g.qty++;
    groups.set(p.type, g);
  }
  const wires = Object.keys(st.wires).length;
  const rows = [...groups.values(), { name: 'Jumper wires (Dupont, 20 cm)', qty: wires, unit: 0.06 }];
  return { rows, total: rows.reduce((t, r) => t + r.qty * r.unit, 0) };
}
