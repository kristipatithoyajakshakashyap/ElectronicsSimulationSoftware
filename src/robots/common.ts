// Shared by the prebuilt robots (car, arm, drone): the controller boards they can carry, how their pins are
// allocated (a fixed, documented pin map per configuration, like a real kit), reading the board's outputs
// (PWM duty, servo angle) and driving its inputs from the robot's sensors.
import * as THREE from 'three';
import { MCU } from '../parts/boards/mcu.js';
import { partDef } from '../parts/registry.ts';
import { footprint } from '../render/footprints.js';

export type ControllerId = 'uno' | 'esp32' | 'pico' | 'rpi';
export interface Controller {
  id: ControllerId;
  label: string;
  /** The real board model shown on kit robots. */
  board: string;
  mcu: any;
  /** Languages, in the board's order (first = default). */
  langs: ('cpp' | 'python')[];
  /** Pins the robot may use, in allocation order (serial, I2C and boot pins left free). */
  pool: number[];
  /** Pins that can trigger interrupts (encoders). */
  interrupts?: number[];
  vcc: number;
}

export const CONTROLLERS: Record<ControllerId, Controller> = {
  uno: { id: 'uno', label: 'Arduino Uno R3 (C++)', board: 'arduino-uno', mcu: MCU.atmega328p, langs: ['cpp'], vcc: 5,
    pool: [5, 6, 9, 10, 3, 11, 7, 8, 12, 4, 2, 13, 14, 15, 16, 17], interrupts: [2, 3] },
  esp32: { id: 'esp32', label: 'ESP32 DevKit (C++ / MicroPython)', board: 'esp32-devkit', mcu: MCU.esp32, langs: ['cpp', 'python'], vcc: 3.3,
    pool: [25, 26, 27, 14, 12, 13, 32, 33, 5, 18, 19, 23, 16, 17, 4, 15, 34, 35, 36, 39] },
  pico: { id: 'pico', label: 'Raspberry Pi Pico (C++ / MicroPython)', board: 'rpi-pico', mcu: MCU.rp2040, langs: ['cpp', 'python'], vcc: 3.3,
    pool: [6, 7, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 26, 27, 28] },
  rpi: { id: 'rpi', label: 'Raspberry Pi 4 (Python / C++)', board: 'rpi4', mcu: MCU.bcm2711, langs: ['python', 'cpp'], vcc: 3.3,
    pool: [12, 13, 17, 27, 22, 23, 24, 25, 5, 6, 16, 26, 19, 20, 21, 18, 4, 7, 8, 9, 10, 11] },
};

/** Pin facts from the MCU profile (code token, PWM / ADC capability). */
export const pinInfo = (c: Controller, gpio: number) => c.mcu.byGpio.get(gpio) as { net: string; code: string; gpio: number; pwm: boolean; adc: boolean } | undefined;

/** Hands out free pins: PWM / ADC / interrupt capable first when asked, then any. */
export class PinAlloc {
  used = new Set<number>();
  map: { fn: string; gpio: number; net: string; code: string; note?: string }[] = [];
  missing: string[] = [];
  c: Controller;
  constructor(c: Controller) { this.c = c; }
  take(fn: string, need: 'pwm' | 'adc' | 'int' | 'any' = 'any', note?: string): number | null {
    const free = this.c.pool.filter((g) => !this.used.has(g));
    const ok = (g: number) => (need === 'pwm' ? !!pinInfo(this.c, g)?.pwm : need === 'adc' ? !!pinInfo(this.c, g)?.adc : need === 'int' ? (this.c.interrupts ? this.c.interrupts.includes(g) : true) : true);
    // "any" prefers pins without special abilities, so PWM / ADC pins stay free for later needs.
    const pick = need === 'any' ? (free.find((g) => !pinInfo(this.c, g)?.pwm && !pinInfo(this.c, g)?.adc) ?? free.find((g) => !pinInfo(this.c, g)?.adc) ?? free[0]) : free.find(ok);
    if (pick === undefined) { this.missing.push(fn); return null; }
    this.used.add(pick);
    const info = pinInfo(this.c, pick)!;
    this.map.push({ fn, gpio: pick, net: info.net, code: info.code, note });
    return pick;
  }
  /** The token code uses for a pin: A0 on an Uno, 25 on an ESP32, 17 (BCM) on a Raspberry Pi. */
  code(g: number | null) { return g === null ? 'NONE' : pinInfo(this.c, g)!.code; }
}

// ---------------------------------------------------------------- reading the board's outputs
/** Output level of a pin as a 0..1 duty (PWM fraction, or 0 / 1). Undriven pins read 0. */
export function dutyOf(sim: any, gpio: number | null): number {
  if (gpio === null || !sim) return 0;
  const p = sim.pins?.get(gpio);
  if (!p || p.mode !== 1) return 0;
  if (p.servo) return p.servo.duty || 0;
  return p.pwm !== null && p.pwm !== undefined ? p.pwm / 255 : p.out ? 1 : 0;
}
export const isDriven = (sim: any, gpio: number | null) => gpio !== null && sim?.pins?.get(gpio)?.mode === 1;
/** Servo horn angle (degrees) commanded on a pin, or null when no servo pulses are sent. */
export function servoAngle(sim: any, gpio: number | null): number | null {
  if (gpio === null || !sim) return null;
  const s = sim.pins?.get(gpio)?.servo;
  return s ? s.angle : null;
}
/** Microseconds of the servo / ESC pulse on a pin (1000–2000 for ESCs), or null. */
export function pulseUs(sim: any, gpio: number | null): number | null {
  if (gpio === null || !sim) return null;
  const s = sim.pins?.get(gpio)?.servo;
  return s ? s.us : null;
}

/** H-bridge channel speed −1..1: L298N / TB6612 (EN = speed, IN1/IN2 = direction) or DRV8833 (PWM on IN1 / IN2). */
export function bridgeSpeed(sim: any, ch: { en: number | null; a: number | null; b: number | null }) {
  const a = dutyOf(sim, ch.a), b = dutyOf(sim, ch.b);
  if (ch.en === null) return Math.max(-1, Math.min(1, a - b));
  const en = dutyOf(sim, ch.en);
  const dir = (a > 0.5 ? 1 : 0) - (b > 0.5 ? 1 : 0);
  return en * dir;
}

// ---------------------------------------------------------------- inputs from the robot's sensors
/** Set what digitalRead / analogRead see on a pin (volts), as a sensor on the robot would drive it. */
export function drive(sim: any, gpio: number | null, volts: number) { if (gpio !== null && sim) sim.inject.set(gpio, volts); }
export function release(sim: any, pins: (number | null)[]) { for (const g of pins) if (g !== null) { sim?.inject.delete(g); sim?.pulse.delete(g); } }

// ---------------------------------------------------------------- models
const fpCache = new Map<string, any>();
/** A copy of another part's 3D model, centred on (x, z) with its bottom at y (mm), turned by ry. */
export function placeModel(parent: THREE.Object3D, type: string, x: number, y: number, z: number, ry = 0, props: Record<string, unknown> = {}, scale = 1) {
  const def = partDef(type);
  if (!def) return null;
  const key = `${type}|${JSON.stringify(props)}`;
  let fp = fpCache.get(key);
  if (!fp) { fp = footprint(type, { ...(def.defaults || {}), ...props }); fpCache.set(key, fp); }
  const g = def.build({ ...(def.defaults || {}), ...props }) as THREE.Object3D;
  const holder = new THREE.Group();
  g.position.set(-(fp.x0 + fp.x1) / 2, 0, -(fp.z0 + fp.z1) / 2);
  holder.add(g);
  holder.position.set(x, y, z);
  holder.rotation.y = ry;
  holder.scale.setScalar(scale);
  holder.userData.fp = fp;
  parent.add(holder);
  return holder;
}
export const fpOf = (type: string, props: Record<string, unknown> = {}) => footprint(type, { ...(partDef(type)?.defaults || {}), ...props });

export const std = (color: number | string, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** "Company / class" note: real products are named only as comparisons, for learning. */
export const COMPARE_NOTE = 'Designs here are original OpenBench models of each class; real products are named only for comparison.';
