// "Build a robot car from scratch" for one board and language: parts, placement, the 2D wiring diagram,
// step-by-step wiring (power, motors, signals), the program, testing and troubleshooting. Used by the Build
// guide selector in Docs.
import { CONTROLLERS } from './common.ts';
import { carPins, type CarCfg } from './car.ts';
import { carStarter } from './car-code.ts';
import { carWiring } from './car-docs.ts';

const FENCE = '```';

export function carScratchGuide(cfg: CarCfg, lang: string) {
  const pm = carPins(cfg), c = CONTROLLERS[cfg.controller];
  const board = c.label.split(' (')[0];
  const langName = lang === 'cpp' ? 'Arduino C++' : cfg.controller === 'rpi' ? 'Python 3 (gpiozero)' : 'MicroPython';
  const drv = cfg.driver === 'l298n' ? 'L298N' : cfg.driver === 'tb6612' ? 'TB6612FNG' : 'DRV8833';
  const chassis = cfg.drive === '4wd' ? 'Robot car chassis 4WD' : 'Robot car chassis 2WD';
  const rows: [string, string, string][] = [
    [chassis, chassis, cfg.drive === '4wd' ? 'Frame, 4 TT gear motors and 4 wheels' : 'Frame, 2 TT gear motors, 2 wheels and a caster'],
    [`${drv} motor driver`, drv, "Gives the motors battery power under the board's control"],
    [board, board, `Runs your ${langName} program`],
    [`Battery (${cfg.battery})`, cfg.battery === '4xAA' ? '4 × AA battery holder' : '18650 battery holder', 'Motor power'],
  ];
  if (cfg.line === 3) rows.push(['3 × line sensor', 'TCRT5000 line sensor', 'See the black line']);
  if (cfg.line === 5) rows.push(['5-channel line sensor', '5-channel line sensor', 'See the black line (finer steering)']);
  if (cfg.sonar) rows.push(['Ultrasonic sensor', 'HC-SR04', 'Measure the distance to obstacles']);
  if (cfg.scan) rows.push(['Micro servo', 'SG90 servo', 'Turn the ultrasonic sensor left and right']);
  if (cfg.ir) rows.push(['2 × IR obstacle sensor', 'IR obstacle', 'Detect things close to the front corners']);
  const vm = cfg.driver === 'l298n' ? '12V' : 'VM';
  const purpose = (fn: string) => (/speed/.test(fn) ? 'PWM speed' : /direction/.test(fn) ? 'direction' : /line/.test(fn) ? 'sensor output' : /TRIG/.test(fn) ? 'starts a measurement' : /ECHO/.test(fn) ? 'echo pulse' : /servo/.test(fn) ? 'servo pulses' : /encoder/.test(fn) ? 'encoder pulses' : /IR/.test(fn) ? 'obstacle output' : '');
  return `# Build a robot car from scratch — ${board}, ${langName}

Follow the steps in order: each one names the part, the pin and the wire. The result is the same car as the prebuilt *Robot car* with these options, so you can compare any time.

## 1. Parts (search for them in the Parts library)
| You need | Search for | Why |
|---|---|---|
${rows.map(([a, b, x]) => `| ${a} | *${b}* | ${x} |`).join('\n')}
| Jumper wires | — | The connections below |

## 2. Place the parts
1. Drag the **${chassis}** onto the bench. Its motor terminals are on the plate: **${cfg.drive === '4wd' ? 'FL / RL (left) and FR / RR (right)' : 'L+ / L− and R+ / R−'}**.
2. Place the **${drv}**, the **${board}** and the **battery** next to it (on the real car they are screwed onto the plate).
3. Place the sensors in front of the chassis, left to right in the order of the diagram.

## 3. The complete wiring
${FENCE}wiring
${JSON.stringify(carWiring(cfg, pm))}
${FENCE}

## 4. Wire it, step by step
### Power first
1. Battery **+** → ${drv} **${vm}** (red wire).
2. Battery **−** → ${drv} **GND** (black wire).
3. ${drv} **GND** → ${board} **GND**: the *common ground*. Without it nothing moves.
4. Power the board from USB while testing${cfg.driver === 'l298n' && c.vcc === 5 ? ' (or ${drv} **5V** → Arduino **VIN** with the 5 V jumper fitted)'.replace('${drv}', drv) : ''}.

### Motors
1. Motor output A (**${cfg.driver === 'tb6612' ? 'AO1 / AO2' : 'OUT1 / OUT2'}**) → left motor${cfg.drive === '4wd' ? 's (both left motors in parallel)' : ''}.
2. Motor output B (**${cfg.driver === 'tb6612' ? 'BO1 / BO2' : 'OUT3 / OUT4'}**) → right motor${cfg.drive === '4wd' ? 's' : ''}.

### Control signals
| ${board} pin | Goes to | Purpose |
|---|---|---|
${pm.alloc.map.map((m) => `| **${m.net}** | ${m.fn} | ${purpose(m.fn)} |`).join('\n')}
${cfg.driver === 'l298n' ? '\n> **Note** — Pull off the **ENA / ENB jumpers** so the board controls the speed.\n' : cfg.driver === 'tb6612' ? '\n> **Note** — Tie **STBY** to the logic supply (3.3 V / 5 V) or the TB6612 stays off.\n' : ''}${c.vcc < 5 && cfg.sonar ? '\n> **Warning** — The HC-SR04 runs on 5 V and its ECHO pin outputs 5 V. On a 3.3 V board, put a 1 kΩ / 2 kΩ divider in the ECHO line.\n' : ''}
## 5. Check the wiring
Open **Assistant** in the side panel: it lists any missing or wrong connection with the exact pin to fix.

## 6. The program (${langName})
In the Code panel, **Generate** writes a program for your wiring, or copy this one (same pins as above):

${FENCE}${lang === 'cpp' ? 'cpp' : 'python'}
${carStarter(cfg, lang)}${FENCE}

## 7. Test it
1. Press **Run** (F5) and open the **Play area** — choose ${cfg.line ? '**Line track**' : cfg.sonar ? '**Obstacle maze**' : '**Sandbox**'}.
2. Turn on **⌨ Keyboard → board** and drive with **W A S D** (space stops, **M** = automatic).
3. A wheel turns the wrong way? Swap that motor's two wires (or its two direction pins in the code).

## Troubleshooting
| Symptom | Fix |
|---|---|
| Nothing moves | Common GND missing; ENA / ENB jumpers still on; battery off |
| One side runs backwards | Swap that motor's two wires |
| Spins instead of following the line | Left and right sensor wires swapped |
| Ultrasonic always 0 | TRIG and ECHO swapped, or no 5 V on VCC |
`;
}
