import type { Object3D } from 'three';

// Shared types of the OpenBench engine. Plain JS modules use them through JSDoc
// (`/** @type {import('./types').PartDef} */`); new modules can be written in TypeScript and import them.

/** A pin on a part: a breadboard lead, a female socket or a terminal / header pin. */
export interface Pin {
  id: string;
  label?: string;
  x: number;
  y: number;
  z: number;
  kind: 'lead' | 'socket' | 'terminal';
  /** Name of the board net this pin belongs to (D13, GND, 5V …), for boards and supplies. */
  net?: string;
  /** Height of a solder pad above the PCB (flat boards with lead pins). */
  padY?: number;
}

/** One part on the bench (saved in the project). */
export interface PartInstance {
  id: string;
  type: string;
  x: number;
  z: number;
  /** Quarter turns, 0–3. */
  rot: number;
  props: Record<string, unknown>;
  label: string;
}

export interface WireEnd { part: string; pin: string }
export interface Wire {
  id: string;
  a: WireEnd;
  b: WireEnd;
  color: string;
  waypoints: [number, number, number][];
  /** Jumper end types, e.g. 'MF' (male–female). */
  ends?: 'MM' | 'MF' | 'FM' | 'FF';
}

export interface Project {
  version: 1;
  name: string;
  nextId: number;
  parts: Record<string, PartInstance>;
  wires: Record<string, Wire>;
  code: { text: string; auto: boolean; lang?: 'cpp' | 'python'; other?: Record<string, unknown>; [k: string]: any };
  /** Extra code files the user wrote for the same circuit (the generated sketch is the 'main' file). */
  codeFiles?: CodeFile[];
  /** Which code file Run uploads: 'main' (the generated sketch) or a CodeFile id. */
  runFile?: string;
  activeBoard?: string;
  /** Your own PCB design (PCB view › Custom design). */
  pcbCustom?: any;
  /** Debugger: breakpoints per file, watch expressions, break on error. */
  debug?: { breakpoints?: Record<string, { line: number; enabled: boolean; cond?: string; hitCount?: number; log?: string }[]>; watches?: string[]; breakOnError?: boolean };
  /** Play area: the chosen arena and objects the user added to it. */
  arena?: { id: string; extra?: any[] };
  /** Circuit and code of the last run that worked (used by the build kit). */
  finalBuild?: { at: number; name: string; parts: Record<string, PartInstance>; wires: Record<string, Wire>; code: { text: string; lang: string; file?: string }; activeBoard?: string };
}

/** A code file written by the user next to the generated sketch. */
export interface CodeFile { id: string; name: string; lang: 'cpp' | 'python'; text: string; /** Board part id this program runs on (besides the main board); unset = the main board. */ board?: string }

/** Circuit elements for the MNA solver (defined next to the solver). */
export type { Element } from './circuit/mna.ts';
import type { Element } from './circuit/mna.ts';

/** What a part's sim() receives (also afterStep / pulseIn / onPin). */
export interface SimCtx {
  id: string;
  props: Record<string, any>;
  part: Record<string, any>;
  state: Record<string, any>;
  input: Record<string, any>;
  running: boolean;
  t: number;
  /** Net index of one of this part's pins (undefined: the pin is not part of any net yet). */
  n(pin: string): number | undefined;
  /** Voltage of a pin in the previous solution. */
  v(pin: string): number;
  /** Voltage between two pins (previous solution). */
  vd(a: string, b: string): number;
  /** Logic level (0 / 1) of a pin: exact when an MCU output drives it. */
  logic(pin: string): number;
  /** PWM duty (0..1) of a pin driven by the MCU, else its logic level. */
  duty(pin: string): number;
  /** Private node inside a part model. */
  internal(name: string): string;
  powered(vcc: string, gnd: string, minV?: number): boolean;
  /** Current through one of this part's elements (previous solution). */
  current(role: string): number;
  /** Add a circuit element on nets (net ids from n(); unconnected nets are dropped). */
  add(el: { type: Element['type']; [k: string]: any }, role?: string): void;
  /** Capacitor / inductor whose state carries over between transient steps. */
  cap(a: string, b: string, farads: number, role?: string): void;
  ind(a: string, b: string, henries: number, role?: string): void;
  [extra: string]: any;
}

/** What a part's visual() receives: the sim context plus drawing / sound helpers. */
export interface VisualCtx extends SimCtx {
  dt: number;
  name: string;
  peak(role: string): number;
  warn(key: string, msg: string): void;
  sound(freq: number, opts?: { type?: OscillatorType; volume?: number }): void;
  toneOnNet(net: number | undefined): number;
  sounder(pos: string, role: string, minA: number, fallback: number, opts?: { type?: OscillatorType; volume?: number }, neg?: string): void;
  click(): void;
}

export interface InspectorField {
  key: string;
  label: string;
  type: 'select' | 'range' | 'number' | 'text' | 'toggle' | 'audio-slots';
  options?: { value: unknown; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  /** Not a live control while running (it changes the model / wiring). */
  static?: boolean;
  [extra: string]: any;
}

/** A mounting surface: a rectangle (part-local x / z, mm) at height y; kind names what fits (e.g. 'motor'). */
export interface Deck { x0: number; x1: number; z0: number; z1: number; y: number; kind?: string; index?: number }

/** A part type in the catalog. */
/** The documented fields of a part type (see PartDef for the open version used across the catalog). */
export interface PartDefBase {
  type: string;
  name: string;
  category: string;
  description?: string;
  aliases?: string[];
  hidden?: boolean;
  simulated?: boolean;
  leaded?: boolean;
  insertDepth?: number;
  /** Mounting surfaces of a frame (part-local mm): a part dropped inside one sits on it and moves with the frame. */
  decks?: Deck[] | ((props: Record<string, any>) => Deck[]);
  defaults?: Record<string, unknown>;
  /** Props that change the 3D model (it is rebuilt when they change). */
  modelProps?: string[];
  inspector?: InspectorField[];
  pins(props?: Record<string, unknown>): Pin[];
  groups?(): string[][];
  /** The 3D model (three.js group; userData holds moving parts for visual()). */
  build(props?: Record<string, any>): Object3D;
  update?(group: Object3D, props: Record<string, any>): void;
  /** Back to the idle look when the simulation stops. */
  reset?(group: Object3D, props?: Record<string, any>): void;
  sim?(ctx: SimCtx): void;
  visual?(ctx: VisualCtx, group: Object3D): void;
  info?(ctx: VisualCtx): string;
  summary?(props: Record<string, any>): string;
  value?(props: Record<string, any>): string;
  specs?: Record<string, string> | ((props: Record<string, any>) => Record<string, string>);
  /** Microcontroller profile (boards only). */
  mcu?: { id: string; name: string; vcc: number; adcMax: number; langs?: ('cpp' | 'python')[]; [k: string]: any };
}
/** A part type in the catalog: the documented fields plus part-specific extras (variants, families, audio, transient hooks …). */
export interface PartDef extends PartDefBase {
  [extra: string]: any;
}

/** Output of world.circuitDescription(). */
export interface CircuitDescription {
  hasBoard: boolean;
  board?: { id: string; type: string; name: string; vcc: number; adcMax: number; ledBuiltin?: number | null; mcu: string; langs: string[]; i2c: { sda: string; scl: string } | null; io: Record<string, { code: string; gpio: number; pwm: boolean; adc: boolean; out: boolean; note?: string }> };
  nets: { id: number; named: string[]; devices: number; members?: WireEnd[]; wires?: number }[];
  parts: { id: string; type: string; name: string; props: Record<string, any>; pins: Record<string, number>; holes?: Record<string, string>; supply?: string; category: string; leaded?: boolean; pinLabels: Record<string, string> }[];
  unplugged: { id: string; name: string; type?: string; pinLabels?: Record<string, string>; [k: string]: unknown }[];
}

/** A circuit assistant message. */
export interface Check {
  key: string;
  level: 'error' | 'warning' | 'suggestion' | 'run';
  runLevel?: 'error' | 'warning';
  title: string;
  detail: string;
  steps: string[];
  fix?: string;
  partId?: string | null;
  pins?: ({ part: string; pin: string } | { part: string; net: string })[];
}
