import type { PartDef, Pin } from '../types.ts';
import arduinoUno from './arduino-uno.js';
import breadboard, { breadboardHalf, breadboardMini, breadboard270, breadboard830Split, breadboard1660, breadboard3320, breadboardSolderHalf, breadboardSolderFull } from './breadboard.js';
import resistor from './resistor.js';
import led from './led.js';
import pushbutton from './pushbutton.js';
import potentiometer from './potentiometer.js';
import ldr from './ldr.js';
import buzzer from './buzzer.ts';
import battery from './battery.js';
import { BOARDS } from './boards/boards.js';
import { raspberryPi4 } from './boards/raspberrypi.js';
import { BOARDS2 } from './boards/boards2.js';
import { BOARDS3 } from './boards/boards3.js';
import { DISCRETE } from './catalog/discrete.js';
import { ICS } from './catalog/ics.js';
import { SENSORS, INPUT_MODULES } from './catalog/sensors.js';
import { DISPLAYS } from './catalog/displays.js';
import { OUTPUTS, MOTOR_EXTRAS, AUDIO_EXTRAS } from './catalog/outputs.js';
import { MOTORS } from './catalog/motors.js';
import { POWER } from './catalog/power.ts';
import { CONNECTORS, HARDWARE } from './catalog/connectors.js';
import { VOICE } from './catalog/voice.js';
import { EXTRA } from './catalog/extra.js';
import { FAMILIES } from './catalog/families.js';
import { KITS } from './catalog/kits.js';
import { attachVariants } from './variants.js';
import { SEMIS, SEMI_POWER, SEMI_SENSORS } from './catalog/semis.js';
import { CHIPS, CHIP_POWER, IC_MORE, SUPERSEDED } from './catalog/chips.js';
import { MECH_CONNECTORS, MECH_HARDWARE } from './catalog/mech.js';
import { PASSIVES2, LDR_VARIANTS } from './catalog/passive2.js';
import { SENSORS2 } from './catalog/sensors2.js';
import { MODULES2 } from './catalog/modules2.js';
import { IO2 } from './catalog/io2.js';
import { GAPS } from './catalog/gaps.js';
import { FRAMES } from './catalog/frames.ts';
import { SHAPE_PARTS } from '../shapes/shapes.ts';
import { attachTransient } from './catalog/transient.js';
import { INSTRUMENTS } from './catalog/instruments.js';
import { attachAudio } from './catalog/audio.js';
import { attachSensors } from './catalog/sensorsim.js';
import { attachPinFamilies } from './catalog/families-pins.js';
import { ROBOT_CAR_PARTS } from '../robots/car.ts';
import { ROBOT_ARM_PARTS, ARM_FRAME, ARM_FRAME6, ARM_DESIGNERS } from '../robots/arm.ts';
import { ROBOT_DRONE_PARTS } from '../robots/drone.ts';

const defs: PartDef[] = [
  arduinoUno, ...BOARDS, ...BOARDS2.filter((b) => !/^rpi/.test(b.type)), raspberryPi4, ...BOARDS2.filter((b) => /^rpi/.test(b.type)), ...BOARDS3,
  breadboard, breadboard830Split, breadboardHalf, breadboard270, breadboardMini, breadboard1660, breadboard3320, breadboardSolderHalf, breadboardSolderFull,
  resistor, potentiometer, ...DISCRETE, ...EXTRA.passives, ...PASSIVES2, ...EXTRA.semis, ...FAMILIES.semis, ...SEMIS,
  pushbutton, ...INPUT_MODULES, ...EXTRA.inputs, ...KITS.inputs, ...IO2.inputs, ...GAPS.inputs,
  led, buzzer, ...OUTPUTS, ...EXTRA.outputs, ...KITS.outputs, ...IO2.outputs, ...GAPS.outputs,
  ...DISPLAYS, ...IO2.displays, ...GAPS.displays,
  ldr, ...SENSORS, ...EXTRA.sensors, ...KITS.sensors, ...SEMI_SENSORS, ...SENSORS2,
  ...MODULES2.comms,
  ...MOTORS, ...MOTOR_EXTRAS, ...EXTRA.motors, ...MODULES2.drivers, ...IO2.motors, ...GAPS.motors, ...FRAMES, ARM_FRAME as unknown as PartDef, ARM_FRAME6 as unknown as PartDef, ...(ARM_DESIGNERS as unknown as PartDef[]), ...SHAPE_PARTS, ...GAPS.connectors, ...GAPS.smd, ...INSTRUMENTS,
  battery, ...POWER, ...EXTRA.power, ...FAMILIES.power, ...SEMI_POWER, ...CHIP_POWER, ...MODULES2.power,
  ...AUDIO_EXTRAS, ...EXTRA.audio, ...KITS.audio, ...VOICE, ...MODULES2.audio,
  ...ICS, ...FAMILIES.ics, ...CHIPS,
  ...CONNECTORS, ...EXTRA.connectors, ...MECH_CONNECTORS, ...HARDWARE, ...EXTRA.hardware, ...MECH_HARDWARE,
  ...(ROBOT_CAR_PARTS as unknown as PartDef[]), ...(ROBOT_ARM_PARTS as unknown as PartDef[]), ...(ROBOT_DRONE_PARTS as unknown as PartDef[]),
];

// Categories of the original parts, aligned with the catalog.
const CATEGORY: Record<string, string> = { 'arduino-uno': 'Microcontrollers', resistor: 'Passives', potentiometer: 'Passives', pushbutton: 'Inputs', ldr: 'Sensors', led: 'Outputs', buzzer: 'Outputs' };
for (const d of defs) if (CATEGORY[d.type]) d.category = CATEGORY[d.type];
// The breadboard power supply lives with the boards it plugs into.
for (const d of defs) if (d.type === 'mb102-power') d.category = 'Breadboards';

export const PARTS: Record<string, PartDef> = Object.fromEntries(defs.map((d) => [d.type, d]));
/** Type ids defined twice (a later definition would silently replace an earlier one). Must stay empty. */
export const DUPLICATE_TYPES = defs.map((d) => d.type).filter((t, i, all) => all.indexOf(t) !== i);
attachVariants(PARTS);
attachTransient(PARTS);
attachAudio(PARTS);
attachSensors(PARTS);
// Header pins of boards and modules: soldered pins down (breadboard), pins up (male, for jumpers) or none.
for (const d of Object.values(PARTS)) {
  const pins: Pin[] = d.pins?.(d.defaults || {}) || [];
  if (!pins.some((p) => p.kind === 'lead' && p.padY !== undefined) || /^(mb102|breadboard)/.test(d.type)) continue;
  d.defaults = { ...(d.defaults || {}), headers: d.defaults?.headers ?? (/^rpi-pico/.test(d.type) ? 'up' : 'down') };
  d.modelProps = [...new Set([...(d.modelProps || []), 'headers'])];
  d.inspector = [{ key: 'headers', label: 'Header pins', type: 'select', static: true, options: [
    { value: 'down', label: 'Soldered, pins down (plugs into a breadboard)' }, { value: 'up', label: 'Soldered, pins up (male: connect jumper wires)' }, { value: 'none', label: 'No header (bare pads)' }] }, ...(d.inspector || [])];
}
// Parts replaced by a combined component (same package, part number picker) stay loadable but leave the panel.
for (const t of SUPERSEDED as string[]) if (PARTS[t]) PARTS[t].hidden = true;
// Size families (headers, terminals, connectors, sockets …): one card each, size chosen in Properties.
attachPinFamilies(PARTS);
for (const d of Object.values(PARTS)) if (d.familyName) { d.name = d.familyName; d.description = d.familyDescription; }
// LDR part numbers (same photocell, different curves).
if (PARTS.ldr) { PARTS.ldr.variants = [...(PARTS.ldr.variants || []), ...LDR_VARIANTS]; }
// More part numbers for chips that already exist with the same pinout.
for (const [t, marks] of Object.entries(IC_MORE as Record<string, string[]>)) {
  const d = PARTS[t];
  if (!d) continue;
  const base = d.defaults?.mark || d.variants?.[0]?.props?.mark || d.name.split(' ')[0];
  d.variants ||= [{ id: base, name: `${base} ${d.name.replace(/^\S+\s/, '')}`, props: { mark: base } }];
  d.defaults = { mark: base, ...d.defaults };
  for (const m of marks) if (!d.variants.some((v: { id: string }) => v.id === m)) d.variants.push({ id: m, name: `${m} ${d.name.replace(/^\S+\s/, '')}`, props: { ...d.variants[0].props, mark: m } });
  d.modelProps ||= ['mark'];
}
/** Total part numbers: every variant, or 1 for a model without variants. */
export const VARIANT_COUNT = defs.reduce((n, d) => n + Math.max(1, d.variants?.length || 0), 0);
export const CATEGORIES = ['Microcontrollers', 'Robots', 'Frames', 'Shapes', 'Breadboards', 'Instruments', 'Prototyping', 'Passives', 'Semiconductors', 'ICs', 'Inputs', 'Outputs', 'Displays', 'Sensors', 'Communication', 'Motors', 'Power', 'Audio & Voice', 'Connectors', 'Hardware'];
export const partDef = (type: string): PartDef => PARTS[type];

export interface PinSet { list: Pin[]; byId: Map<string, Pin> }
const pinCache = new Map<string, PinSet>();
/** Pins depend only on the part type (not props), so cache them per type. */
export function partPins(type: string): PinSet {
  if (!pinCache.has(type)) {
    const pins: Pin[] = PARTS[type].pins();
    pinCache.set(type, { list: pins, byId: new Map(pins.map((p) => [p.id, p])) });
  }
  return pinCache.get(type)!;
}
