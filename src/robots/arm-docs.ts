// Docs for robot arms: the doc of a prebuilt arm on the bench (from its exact configuration) and the
// build-from-scratch guide used by the Build guide selector.
import { CONTROLLERS, COMPARE_NOTE, type ControllerId, type PinAlloc } from './common.ts';
import { ARM_CLASSES, armCfg, armDims, armPins, armVision, type ArmCfg, type ArmPins } from './arm.ts';
import { armStarter } from './arm-code.ts';
import { registerRobotGuide } from '../docs/robot-guides.ts';
import { priceOf, money } from '../parts/prices.ts';

const FENCE = '```';
const langName = (cfg: ArmCfg, l: string) => (l === 'cpp' ? 'Arduino C++' : cfg.controller === 'rpi' ? 'Python 3' : 'MicroPython');

/** The arm's wiring as a 2D diagram spec. */
export function armWiring(cfg: ArmCfg, pm: { pins: ArmPins; alloc: PinAlloc }) {
  const c = CONTROLLERS[cfg.controller];
  const net = (g: number | null) => (g === null ? null : pm.alloc.map.find((m) => m.gpio === g)?.net ?? String(g));
  const parts: { id: string; title: string; subtitle?: string }[] = [];
  const wires: { a: string; b: string; color?: string; note?: string }[] = [];
  const servo = armDims(cfg).servo === 'sg90' ? 'SG90' : 'MG996R';
  parts.push({ id: 'psu', title: '5–6 V servo supply', subtitle: `${armDims(cfg).servo === 'sg90' ? '2' : '5'} A or more` });
  if (cfg.driver === 'pca9685') {
    parts.push({ id: 'pca', title: 'PCA9685 servo driver', subtitle: 'I2C 0x40 · 16 channels' });
    wires.push({ a: `board:${net(pm.pins.sda)}`, b: 'pca:SDA' }, { a: `board:${net(pm.pins.scl)}`, b: 'pca:SCL' }, { a: `board:${c.vcc === 5 ? '5V' : '3V3'}`, b: 'pca:VCC', color: '#d42a2a' }, { a: 'board:GND', b: 'pca:GND', color: '#1e1e20' });
    wires.push({ a: 'psu:+', b: 'pca:V+', color: '#d42a2a', note: 'servo power' }, { a: 'psu:−', b: 'pca:GND', color: '#1e1e20' });
    for (const s of pm.pins.servos) {
      parts.push({ id: `s${s.ch}`, title: `${s.joint} servo`, subtitle: `${servo} · plugs into channel ${s.ch}` });
      wires.push({ a: `pca:CH${s.ch}`, b: `s${s.ch}:SIG`, color: '#f07c1a' });
    }
  } else {
    for (const [i, s] of pm.pins.servos.entries()) {
      parts.push({ id: `s${i}`, title: `${s.joint} servo`, subtitle: `${servo} · brown GND · red V+ · orange signal` });
      wires.push({ a: `board:${net(s.gpio)}`, b: `s${i}:SIG`, color: '#f07c1a' }, { a: 'psu:+', b: `s${i}:V+`, color: '#d42a2a' }, { a: 'psu:−', b: `s${i}:GND`, color: '#1e1e20' });
    }
    wires.push({ a: 'board:GND', b: 'psu:−', color: '#1e1e20', note: 'common ground' });
  }
  if (pm.pins.pump !== null) {
    parts.push({ id: 'pump', title: 'Vacuum pump + MOSFET module', subtitle: 'IN high = suction' });
    wires.push({ a: `board:${net(pm.pins.pump)}`, b: 'pump:IN' }, { a: 'psu:+', b: 'pump:V+', color: '#d42a2a' }, { a: 'psu:−', b: 'pump:GND', color: '#1e1e20' });
  }
  return { board: { title: c.label.split(' (')[0], subtitle: `${c.vcc} V logic` }, parts, wires };
}

function kit(cfg: ArmCfg, pm: { pins: ArmPins }) {
  const d = armDims(cfg);
  const servoType = d.servo === 'sg90' ? 'servo-sg90' : 'servo-mg996r';
  const rows: { name: string; qty: number; unit: number }[] = [
    { name: CONTROLLERS[cfg.controller].label.split(' (')[0], qty: 1, unit: priceOf(CONTROLLERS[cfg.controller].board).usd },
    { name: d.servo === 'sg90' ? 'SG90 micro servo' : d.servo === 'mg996r' ? 'MG996R metal-gear servo' : 'Cobot joint module', qty: pm.pins.servos.length, unit: d.servo === 'cobot' ? 450 : priceOf(servoType).usd },
    { name: cfg.style === 'desk4' ? 'Acrylic arm frame (laser-cut)' : cfg.style === 'servo6' ? 'Aluminium servo brackets + base' : 'Cobot links, base and cabling', qty: 1, unit: cfg.style === 'desk4' ? 9 : cfg.style === 'servo6' ? 35 : 2400 },
    { name: '5–6 V servo power supply', qty: 1, unit: d.servo === 'sg90' ? 6 : 12 },
  ];
  if (cfg.driver === 'pca9685') rows.push({ name: 'PCA9685 16-channel servo driver', qty: 1, unit: priceOf('pca9685').usd });
  if (cfg.gripper === 'vacuum') rows.push({ name: 'Vacuum pump, suction cup and MOSFET', qty: 1, unit: 9 });
  if (cfg.camera) rows.push({ name: 'Camera module', qty: 1, unit: 9 });
  rows.push({ name: 'Jumper wires and servo extensions', qty: 1, unit: 3 });
  return { rows, total: rows.reduce((t, r) => t + r.qty * r.unit, 0) };
}

export function armDoc(cfg: ArmCfg, pm: { pins: ArmPins; alloc: PinAlloc }, codeLang?: string) {
  const cls = ARM_CLASSES[cfg.style], d = armDims(cfg), c = CONTROLLERS[cfg.controller];
  const lang = codeLang && (c.langs as string[]).includes(codeLang) ? codeLang : c.langs[0];
  const langs = [...c.langs].sort((a, b) => (a === lang ? -1 : b === lang ? 1 : 0));
  const cur = (() => { try { return localStorage.getItem('openbench.currency') || 'USD'; } catch { return 'USD'; } })();
  const k = kit(cfg, pm);
  return `# ${cls.label}

${cls.blurb}

> **Note** — Comparable real products: ${cls.compare}. ${COMPARE_NOTE}

| Fact | Value |
|---|---|
| Joints | ${pm.pins.servos.map((s) => s.joint).join(', ')}${cfg.gripper === 'vacuum' ? ' + vacuum pump' : ''} |
| Reach | ${d.L1 + d.L2 + d.L3} mm (upper arm ${d.L1}, forearm ${d.L2}, gripper ${d.L3}) |
| Payload | ${d.payload * 1000} g |
| Servo driver | ${cfg.driver === 'pca9685' ? 'PCA9685 over I2C' : 'board pins'} |
| Controller | ${c.label} |

## Parts and price
| Part | Qty | Each | Total |
|---|---|---|---|
${k.rows.map((r) => `| ${r.name} | ${r.qty} | ${money(r.unit, cur)} | ${money(r.unit * r.qty, cur)} |`).join('\n')}
| **Kit total** | | | **${money(k.total, cur)}** |

## Wiring diagram
${FENCE}wiring
${JSON.stringify(armWiring(cfg, pm))}
${FENCE}

> **Warning** — Never power several servos from the board's 5 V pin: they draw up to ${d.servo === 'sg90' ? '0.7' : '2.5'} A each when they move. Use a separate 5–6 V supply and connect its **GND** to the board **GND**.

## Pin map
| Function | Board pin | In code |
|---|---|---|
${pm.alloc.map.map((m) => `| ${m.fn} | ${m.net} | \`${m.code}\` |`).join('\n')}
${cfg.driver === 'pca9685' ? pm.pins.servos.map((s) => `| ${s.joint} servo | PCA9685 channel ${s.ch} | \`${s.ch}\` |`).join('\n') : ''}

${armJointsDoc(cfg, `## How the joints work
Every joint is a hobby servo: a **pulse every 20 ms** sets its angle (≈ 0.5 ms = 0°, 1.5 ms = 90°, 2.5 ms = 180°). All angles here use the servo scale, **90° = home**.
| Joint | 90° means | Larger angle |
|---|---|---|
| base | arm faces forward | turns left |
| shoulder | upper arm vertical | leans back (smaller = forward) |
| elbow | forearm at right angles to the upper arm | opens up (180 = straight) |
${cfg.dof >= 5 ? '| wrist | gripper in line with the forearm | bends up |\n' : ''}${cfg.dof === 6 ? '| roll | gripper square | rotates the gripper |\n' : ''}${cfg.gripper === 'vacuum' ? '| pump | — | pin HIGH = suction on |' : '| gripper | — | 30 = open, 110 = closed |'}

## Inverse kinematics (moving the tip to x, y, z)
To put the gripper at a point you need the joint angles — that is *inverse kinematics*. With the base angle from \`atan2(y, x)\` the rest is a triangle of the upper arm (**L1**), the forearm (**L2**) and the distance **d** from the shoulder to the wrist:
- law of cosines: elbow = acos((L1² + L2² − d²) / (2·L1·L2))
- shoulder = atan2(height, reach) + acos((L1² + d² − L2²) / (2·L1·d))
${cfg.dof <= 4 ? '- the claw stays level (parallel linkage), so the wrist point is *TIP* mm behind the target.' : '- the gripper points down, so the wrist point is *TIP* mm above the target, and wrist = −(forearm angle). When that is out of reach the gripper stays level instead (wrist point *TIP* mm behind the target, wrist = 90 − forearm angle).'}
The \`ik()\` function in the program below does exactly this.

`)}
## Starter program
${armVision(cfg) ? 'Finds the coloured objects with the camera and sorts them: the arm moves to a **look pose** above the table, the camera reports each object (colour and pixel position), and a **hand-eye calibration** (pixel → table millimetres, measured for this arm at that pose) turns each into a pick position. Farthest objects first, so the arm never swings over one it still has to pick. Green goes to bin B, the rest to bin A.' : 'Picks the red, blue and green cubes of the **Pick & place** arena and sorts them into the bins.'}${cfg.camera && !armVision(cfg) ? ' Set **Starter program → Find and sort by colour** to use the camera' + (cfg.style === 'desk4' ? ' (needs a larger arm whose gripper can point down: 6-DOF, cobot, SCARA or delta).' : (cfg.kind === 'serial' && cfg.dof < 5 ? ' (needs a wrist: 5 or 6 DOF).' : '.')) : ''} **Generate** in the Code panel writes it into the editor.

${langs.map((l, i) => `### ${i ? 'Same program in' : 'Program'} — ${langName(cfg, l)}
${FENCE}${l === 'cpp' ? 'cpp' : 'python'}
${armStarter(cfg, l)}${FENCE}`).join('\n\n')}

## Test it in the Play area
1. Open the **Play area** → **Pick & place**.
2. Press **Run**: the arm picks the cubes and drops them in the bins.
3. Turn on **⌨ Keyboard → board** and jog the joints with **Q/A, W/S, E/D${cfg.kind === 'serial' && cfg.dof >= 5 ? ', R/F' : ''}${pm.pins.servos.some((x) => x.joint === 'roll') ? ', T/G' : ''}**; space toggles the grip.
`;
}

/** Build guide: an arm from separate parts (servos, frame, driver, board), for one board and language. */
function armScratchGuide(ctrl: ControllerId, lang: string, opt: Record<string, any>) {
  const cfg = armCfg({ style: opt.armStyle || 'desk4', dof: opt.dof || 4, gripper: opt.gripper || 'claw', driver: opt.armDriver || 'direct' }, ctrl);
  const pm = armPins(cfg), d = armDims(cfg), c = CONTROLLERS[ctrl];
  const board = c.label.split(' (')[0];
  return `# Build a robot arm from scratch — ${board}, ${langName(cfg, lang)}

A ${cfg.dof}-DOF arm (${pm.pins.servos.map((s) => s.joint).join(', ')}) with ${d.servo === 'sg90' ? 'SG90 micro' : 'MG996R metal-gear'} servos${cfg.driver === 'pca9685' ? ' on a PCA9685 servo driver' : ''}.

## 1. Parts
| You need | Search for | Why |
|---|---|---|
| ${board} | *${board}* | Runs the program |
| ${pm.pins.servos.length} × servo | *${d.servo === 'sg90' ? 'SG90' : 'MG996R'}* | One per joint |
${cfg.driver === 'pca9685' ? '| Servo driver | *PCA9685* | 16 servo channels over two I2C wires |\n' : ''}| Servo power | *4 × AA battery holder* (6 V) or a 5 V 3 A supply | Servos need their own supply |
| Arm frame | *Robot arm frame* (Frames) or the prebuilt arm to copy | Brackets and links |

## 2. Assemble the frame (real arm)
1. Fix the **base servo** in the base, horn up; screw the turntable onto its horn **at 90°**.
2. Mount the **shoulder servo** on the turntable, then the upper arm (${d.L1} mm) on its horn **pointing straight up at 90°**.
3. Mount the **elbow servo** at the end of the upper arm; the forearm (${d.L2} mm) goes on at **right angles at 90°**.
${cfg.dof >= 5 ? '4. Mount the **wrist servo**; at 90° the gripper is in line with the forearm.\n' : ''}${cfg.dof === 6 ? '5. Mount the **roll servo** on the wrist so it turns the gripper.\n' : ''}6. Mount the gripper; at 30° it is open, at 110° closed.

> **Tip** — Centre every servo at 90° (power it from the program below with all angles 90) *before* you screw on the horns. Then home really is home.

## 3. Wiring
${FENCE}wiring
${JSON.stringify(armWiring(cfg, pm))}
${FENCE}

| From | To |
|---|---|
${pm.alloc.map.map((m) => `| **${m.net}** | ${m.fn} |`).join('\n')}
${cfg.driver === 'pca9685' ? pm.pins.servos.map((s) => `| PCA9685 channel **${s.ch}** | ${s.joint} servo (orange signal, red V+, brown GND) |`).join('\n') : pm.pins.servos.map((s) => `| servo red / brown | servo supply + / − (${s.joint}) |`).join('\n')}

> **Warning** — Join the servo supply **GND** to the board **GND** (common ground), and never take servo power from the board.

## 4. The program (${langName(cfg, lang)})
${FENCE}${lang === 'cpp' ? 'cpp' : 'python'}
${armStarter(cfg, lang)}${FENCE}

## 5. Test it
Press **Run** with the Play area on **Pick & place**. Compare with the prebuilt *Robot arm* (same options) if something differs.
`;
}
const guide = armScratchGuide as any;
registerRobotGuide('arm', guide);

/** The joints and inverse-kinematics sections for SCARA and delta arms (jointed arms use the serial text). */
function armJointsDoc(cfg: ArmCfg, serial: string) {
  const d = armDims(cfg);
  const grip = cfg.gripper === 'vacuum' ? '| pump | — | pin HIGH = suction on |' : '| gripper | — | 30 = open, 110 = closed |';
  if (cfg.kind === 'scara') return `## How the joints work
Every axis is driven by a servo (a pulse every 20 ms: ≈ 0.5 ms = 0°, 1.5 ms = 90°, 2.5 ms = 180°).
| Joint | 90° means | Larger angle |
|---|---|---|
| base | inner link points forward | swings left |
| elbow | outer link in line with the inner one | bends left |
| lift | (0° = tool at the top) | tool lower: 180° = ${d.stroke} mm down |
| roll | tool square | turns the tool |
${grip}

## Inverse kinematics of a SCARA
The two links (**L1** = ${d.L1} mm, **L2** = ${d.L2} mm) work in the horizontal plane, so the reach to (x, y) is a triangle:
- elbow = acos((x² + y² − L1² − L2²) / (2·L1·L2)) — negative for a right-handed elbow
- base = atan2(y, x) − atan2(L2·sin(elbow), L1 + L2·cos(elbow))
- lift = (ZTOP − z) / STROKE × 180 (the height is separate: that is what makes a SCARA stiff and fast)

The program moves in **straight lines** (many small IK steps). It keeps the elbow on one side during a line, and switches sides (left- / right-handed) with a joint move when the next target is on the other side.
`;
  if (cfg.kind === 'delta') return `## How the joints work
Three servos on the top plate point their arms out at 0°, 120° and 240°. **90° = arm horizontal**, larger = arm down. The parallel rods keep the tool level, so three angles give one point (x, y, z).
| Joint | 90° means | Larger angle |
|---|---|---|
| arm1 / arm2 / arm3 | upper arm horizontal | arm swings down |
${grip}

## Inverse kinematics of a delta robot
Each arm is solved on its own. Seen from one servo, the tool's joint is **r** out, **t** sideways and **h** below (h < 0); the rod (length **B** = ${d.b} mm) from the elbow to it gives
- a·cos θ + b·sin θ = K, with a = −2·A·r, b = 2·A·h, K = B² − A² − (r² + t² + h²) (**A** = ${d.a} mm upper arm)
- θ = atan2(b, a) ± acos(K / √(a² + b²)) — take the one with the elbow pointing out; servo = 90 + θ

The program moves in **straight lines** (many small IK steps), as delta controllers do, so the tool never swings down through other objects.
`;
  return serial;
}
