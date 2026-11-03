// Runs the sketch on the active board against the solved circuit and drives the 3D parts.
//
// Parts plug in through optional hooks on their definitions:
//   sim(ctx)              add MNA elements (ctx.add) — may read previous-pass voltages (ctx.v) for behaviour
//   visual(vctx, group)   update the 3D model from the solution (currents, voltages, internal state)
//   onPin(ctx, pin, level) digital edge from an MCU pin wired directly to one of the part's pins
//   pulseIn(ctx, pin)     answer pulseIn() on a pin (e.g. ultrasonic echo)
// Boards expose `mcu`, `power` and `boardLeds`.
import { Interpreter, formatNumber } from '../lang/interpreter.js';
import { CodeError } from '../lang/lexer.js';
import { solveDC, GROUND } from '../circuit/mna.ts';
import { wireCurrents } from './flow.js';
import { nodeKey } from '../circuit/netlist.ts';
import { partDef, partPins } from '../parts/registry.ts';
import { displayName } from '../core/world.ts';
import { netSignal } from '../parts/catalog/audio.js';
import { resolvePin } from '../parts/boards/mcu.js';
import { makeLibraries } from './libs.js';
import { PyInterpreter, parsePy } from '../lang/python.js';
import { codeForRun } from '../core/code-files.ts';
import { UartPort, uartPins, extraSerials, bytesOf, textOf, byteMs, garble, wiredLink, crossedCheck, usbDevices, nativeUsb, resetsOnOpen } from './uart.ts';
import { makePythonHost, pythonFlavor } from './pyhost.js';
import { Debugger } from './debug.ts';
import { Trace } from './trace.ts';
import { Net } from './net.ts';
import { RosGraph } from './ros/graph.ts';
import type { Element, Solution } from '../circuit/mna.ts';
import type { Store } from '../core/store.ts';
import type { World } from '../core/world.ts';
import type { PartDef, PartInstance, SimCtx, VisualCtx } from '../types.ts';

/** State of one MCU pin as the running code left it. mode: 0 input, 1 output, 2 input pull-up, 3 pull-down. */
export interface PinState {
  mode: number;
  out: number;
  pwm: number | null;
  pwmFreq?: number;
  tone: { freq: number; until: number | null } | null;
  servo: { duty: number; [k: string]: any } | null;
  lastRead: number;
  lastHigh: number;
  lastEdge?: number;
  lastPulse?: number;
  [k: string]: any;
}
/** Which part (and which of its elements) an MNA element belongs to. */
export interface Owner { part: string; role: string }
/** Elements before mapping nets to solver nodes (net ids may be missing). */
type RawElement = { type: Element['type']; a?: number | null; b?: number | null; c?: number | null; d?: number | null; [k: string]: any };
export interface Circuit { elements: Element[]; owners: Owner[]; index: Map<number, number>; groundNet: number | null }
/** A solved circuit, PWM-averaged: node voltages, element currents (and their peaks). */
export interface Solved { circ: Circuit; v: Float64Array; currents: number[]; peak: number[]; voltOfNet(net: number | null | undefined): number }
export interface Topology {
  board: PartInstance | null;
  gpioNet: Map<number, number>;
  netGpio: Map<number, number>;
  listeners: Map<number, { part: PartInstance; pin: string }[]>;
  dynamic: boolean;
}
export interface SimOptions {
  store: Store;
  world: World;
  view: any;
  onSerial?: (text: string) => void;
  onError?: (e: any) => void;
  onState?: () => void;
  toast?: (msg: string, level?: string) => void;
}
/** A problem reported while running (kept for the circuit assistant). */
export interface RunMessage { key: string; msg: string; partId: string | null }

/** A board's supply may be named by pin id ('5V') or by net ('VIN' on a pin with id '5V'). */
function supplyPin(def: PartDef, name: string): string {
  const pins = def.pins();
  return pins.some((p) => p.id === name) ? name : (pins.find((p) => p.net === name)?.id ?? name);
}
const PIN_ROUT = 25;          // GPIO output resistance (Ω)
const PULLUP = 35000;         // internal pull-up (Ω)
const PIN_ABS_MAX = 0.04;     // per-pin absolute maximum (A)

/** Macros the real Arduino cores define, so #ifdef ESP32 / #if defined(__AVR__) work. */
const BOARD_DEFINES: Record<string, Record<string, string | number>> = {
  atmega328p: { __AVR__: 1, __AVR_ATmega328P__: 1, ARDUINO_AVR_UNO: 1, ARDUINO_ARCH_AVR: 1, F_CPU: '16000000L' },
  atmega328p_nano: { __AVR__: 1, __AVR_ATmega328P__: 1, ARDUINO_AVR_NANO: 1, ARDUINO_ARCH_AVR: 1, F_CPU: '16000000L' },
  atmega2560: { __AVR__: 1, __AVR_ATmega2560__: 1, ARDUINO_AVR_MEGA2560: 1, ARDUINO_ARCH_AVR: 1, F_CPU: '16000000L' },
  esp32: { ESP32: 1, ARDUINO_ARCH_ESP32: 1, ARDUINO_ESP32_DEV: 1, F_CPU: '240000000L' },
  esp8266: { ESP8266: 1, ARDUINO_ARCH_ESP8266: 1, ARDUINO_ESP8266_NODEMCU: 1, F_CPU: '80000000L' },
  atmega32u4: { __AVR__: 1, __AVR_ATmega32U4__: 1, ARDUINO_AVR_LEONARDO: 1, ARDUINO_ARCH_AVR: 1, F_CPU: '16000000L' },
  atmega4809: { __AVR__: 1, __AVR_ATmega4809__: 1, ARDUINO_AVR_NANO_EVERY: 1, ARDUINO_ARCH_MEGAAVR: 1, F_CPU: '16000000L' },
  ra4m1: { ARDUINO_UNOR4_MINIMA: 1, ARDUINO_ARCH_RENESAS: 1, F_CPU: '48000000L' },
  esp32s3: { ESP32: 1, CONFIG_IDF_TARGET_ESP32S3: 1, ARDUINO_ARCH_ESP32: 1, F_CPU: '240000000L' },
  esp32c3: { ESP32: 1, CONFIG_IDF_TARGET_ESP32C3: 1, ARDUINO_ARCH_ESP32: 1, F_CPU: '160000000L' },
  stm32f103: { ARDUINO_ARCH_STM32: 1, STM32F1xx: 1, F_CPU: '72000000L' },
  rp2040: { ARDUINO_ARCH_RP2040: 1, ARDUINO_RASPBERRY_PI_PICO: 1, PICO_RP2040: 1, F_CPU: '133000000L' },
  rp2350: { ARDUINO_ARCH_RP2040: 1, ARDUINO_RASPBERRY_PI_PICO_2: 1, PICO_RP2350: 1, F_CPU: '150000000L' },
  esp32s2: { ESP32: 1, CONFIG_IDF_TARGET_ESP32S2: 1, ARDUINO_ARCH_ESP32: 1, F_CPU: '240000000L' },
  esp32c6: { ESP32: 1, CONFIG_IDF_TARGET_ESP32C6: 1, ARDUINO_ARCH_ESP32: 1, F_CPU: '160000000L' },
  esp32h2: { ESP32: 1, CONFIG_IDF_TARGET_ESP32H2: 1, ARDUINO_ARCH_ESP32: 1, F_CPU: '96000000L' },
  sam3x: { ARDUINO_ARCH_SAM: 1, ARDUINO_SAM_DUE: 1, __SAM3X8E__: 1, F_CPU: '84000000L' },
  samd21: { ARDUINO_ARCH_SAMD: 1, __SAMD21G18A__: 1, F_CPU: '48000000L' },
  samd51: { ARDUINO_ARCH_SAMD: 1, __SAMD51__: 1, F_CPU: '120000000L' },
  nrf52840: { ARDUINO_ARCH_NRF52840: 1, NRF52840_XXAA: 1, F_CPU: '64000000L' },
  nrf52833: { ARDUINO_ARCH_NRF5: 1, NRF52833_XXAA: 1, F_CPU: '64000000L' },
  nrf51822: { ARDUINO_ARCH_NRF5: 1, NRF51: 1, F_CPU: '16000000L' },
  imxrt1062: { TEENSYDUINO: 159, __IMXRT1062__: 1, F_CPU: '600000000L' },
  mk20dx256: { TEENSYDUINO: 159, __MK20DX256__: 1, F_CPU: '72000000L' },
  mkl26z64: { TEENSYDUINO: 159, __MKL26Z64__: 1, F_CPU: '48000000L' },
  mk66fx1m0: { TEENSYDUINO: 159, __MK66FX1M0__: 1, F_CPU: '180000000L' },
  atmega32u4_teensy: { __AVR__: 1, __AVR_ATmega32U4__: 1, TEENSYDUINO: 159, ARDUINO_ARCH_AVR: 1, F_CPU: '16000000L' },
  at90usb1286: { __AVR__: 1, __AVR_AT90USB1286__: 1, TEENSYDUINO: 159, ARDUINO_ARCH_AVR: 1, F_CPU: '16000000L' },
  attiny85: { __AVR__: 1, __AVR_ATtiny85__: 1, ARDUINO_ARCH_AVR: 1, F_CPU: '16500000L' },
  attiny84: { __AVR__: 1, __AVR_ATtiny84__: 1, ARDUINO_ARCH_AVR: 1, F_CPU: '8000000L' },
  stm32f411: { ARDUINO_ARCH_STM32: 1, STM32F4xx: 1, F_CPU: '100000000L' },
  stm32f401: { ARDUINO_ARCH_STM32: 1, STM32F4xx: 1, F_CPU: '84000000L' },
  stm32f405: { ARDUINO_ARCH_STM32: 1, STM32F4xx: 1, F_CPU: '168000000L' },
  stm32g431: { ARDUINO_ARCH_STM32: 1, STM32G4xx: 1, F_CPU: '170000000L' },
  stm32nucleo: { ARDUINO_ARCH_STM32: 1, F_CPU: '84000000L' },
  stm32h747: { ARDUINO_ARCH_MBED: 1, STM32H747xx: 1, F_CPU: '480000000L' },
  stm32u585: { ARDUINO_ARCH_ZEPHYR: 1, STM32U585xx: 1, F_CPU: '160000000L' },
  ra6m5: { ARDUINO_ARCH_RENESAS: 1, ARDUINO_PORTENTA_C33: 1, F_CPU: '200000000L' },
  mgm240: { ARDUINO_ARCH_SILABS: 1, F_CPU: '78000000L' },
  apollo3: { ARDUINO_ARCH_APOLLO3: 1, F_CPU: '48000000L' },
  curie: { ARDUINO_ARCH_ARC32: 1, F_CPU: '32000000L' },
  pic32: { ARDUINO_ARCH_PIC32: 1, __PIC32MX__: 1, F_CPU: '80000000L' },
};

// wiringPi pin numbers and physical header positions to BCM GPIO numbers.
const WPI_TO_BCM = [17, 18, 27, 22, 23, 24, 25, 4, 2, 3, 8, 7, 10, 9, 11, 14, 15, 28, 29, 30, 31, 5, 6, 13, 19, 26, 12, 16, 20, 21, 0, 1];
const PHYS_TO_BCM: Record<number, number> = { 3: 2, 5: 3, 7: 4, 8: 14, 10: 15, 11: 17, 12: 18, 13: 27, 15: 22, 16: 23, 18: 24, 19: 10, 21: 9, 22: 25, 23: 11, 24: 8, 26: 7, 27: 0, 28: 1, 29: 5, 31: 6, 32: 12, 33: 13, 35: 19, 36: 16, 37: 26, 38: 20, 40: 21 };
/** std::cout / std::cerr / std::endl for Linux C++ programs (appended after the user's code). */
const webkitAudio = () => (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
const LINUX_PRELUDE = `class __OStream { public: int fd; };
__OStream cout;
__OStream cerr;
const char endl = '\\n';`;

export class Simulator {
  store!: Store;
  world!: World;
  view: any;
  onSerial?: (text: string) => void;
  onError?: (e: any) => void;
  onState?: () => void;
  toast?: (msg: string, level?: string) => void;
  /** Called when a run-time problem is reported (the circuit assistant lists it). */
  onMessage?: () => void;
  /** The simulator only advances while the app drives it (tests set this). */
  manual?: boolean;

  running = false;
  /** The debugger (one for the whole bench: kept on the main simulator). */
  private _debugger: Debugger | null = null;
  get debugger(): Debugger { const r = this.root; return r._debugger || (r._debugger = new Debugger()); }
  /** The bench is paused by the debugger: nothing runs and no time passes. */
  get paused(): boolean { return !!this.root._debugger?.paused; }
  /** Timeline of pin changes and serial output of every board (kept on the main simulator). */
  private _trace: Trace | null = null;
  get trace(): Trace { const r = this.root; return r._trace || (r._trace = new Trace()); }
  /** The simulated network (WiFi, TCP, HTTP, MQTT) shared by every board on the bench. */
  private _net: Net | null = null;
  /** The ROS 2 graph (one DDS domain for the bench). */
  private _ros: RosGraph | null = null;
  get ros(): RosGraph { const r = this.root; return r._ros || (r._ros = new RosGraph(() => r.t)); }
  get net(): Net {
    const r = this.root;
    return r._net || (r._net = new Net(() => r.t, () => (r.store.state as any).net || {}, () => ({})));
  }
  /** Part id -> user interaction state (pressed, …). */
  inputs = new Map<string, Record<string, any>>();
  private _dirty = true;
  /** The circuit needs solving again. Boards running beside the main one share its circuit (and this flag). */
  get dirty(): boolean { return this.parent ? this.parent.dirty : this._dirty; }
  set dirty(v: boolean) { if (this.parent) this.parent.dirty = v; else this._dirty = v; }

  // ---------- several boards ----------
  /** The main simulator (this one, or the one this board runs beside). */
  get root(): Simulator { return this.parent || this; }
  /** Set on a board that runs its own program beside the main (active) board: the main board's simulator. */
  parent: Simulator | null = null;
  /** The board this simulator runs (boards beside the main one); null = the active board. */
  fixedBoard: string | null = null;
  /** Simulators of the other boards that run a program (main simulator only). */
  companions: Simulator[] = [];
  /** More than one board runs a program: Serial Monitor lines are tagged with the board. */
  multi = false;
  /** Board name used in messages and Serial Monitor tags. */
  label = '';
  langAtStart: 'cpp' | 'python' = 'cpp';
  /** Serial ports opened by the program (see uart.ts). */
  ports = new Map<string, UartPort>();
  /** Reset by the USB host (DTR): bytes are lost while the bootloader runs; millis() restarts. */
  bootUntil = 0;
  tBoot = 0;
  private linkCache = new Map<UartPort, UartPort[]>();
  private linkGen = 0;
  private linkAt = -1;
  private owners: Map<string, Simulator> | null = null;
  private monitorBuf = new Map<string, string>();
  /** Part id -> playing oscillator. */
  sounds = new Map<string, { osc: OscillatorNode; gain: GainNode }>();
  /** Looping audio players (voice modules, MP3 players). */
  loops?: Map<string, any>;
  audioCtx: AudioContext | null = null;
  messages?: Map<string, RunMessage>;

  // Run state (reset() on every start).
  t = 0;
  wake = 0;
  /** Transient analysis: capacitor / inductor states are committed at tCommit; tEval is the time being solved. */
  tCommit = 0;
  tEval: number | null = null;
  transient = false;
  pins = new Map<number, PinState>();
  state = new Map<string, Record<string, any>>();
  lastTx = -1e9;
  warned = new Set<string>();
  result: Solved | null = null;
  prevV: Float64Array | null = null;
  /** I²C address -> device buffer written by libraries. */
  i2c = new Map<number, any>();
  /** Other library devices keyed by control pin (TM1637, MAX7219, NeoPixel). */
  devices = new Map<string | number, any>();
  topology: Topology | null = null;
  lastGuess?: Float64Array;
  lastDt?: number;
  flowDirty?: boolean;
  flowAt?: number;
  interp: any = null;
  gen: Generator<any, any, any> | null = null;
  codeAtStart?: string;
  /** Keyboard → code: keys held right now (names as in Python's keyboard module) and presses not yet read. */
  keys = new Set<string>();
  /**
   * Inputs driven by parts that are not wired on the bench: the sensors inside a prebuilt robot (line sensors,
   * echo of its ultrasonic, encoders). inject: gpio -> volts seen by digitalRead / analogRead; pulse: gpio -> echo µs.
   */
  inject = new Map<number, number>();
  /** PCA9685 servo driver channels: pulse width in µs (Adafruit_PWMServoDriver / ServoKit). */
  pca?: Map<number, number>;
  /** I2C modules built into a prebuilt robot (type → { props }), found by the I2C libraries like wired modules. */
  virtualI2c?: Map<string, { id: string; type: string; props: Record<string, number> }>;
  /** The flight firmware of a drone in the Play area (dronekit / drone Python modules). */
  drone?: any;
  /** The Play area advances the code in step with its physics (drones): the bench clock does not. */
  lockstep?: boolean;
  /** The robot camera in the Play area: frame(w, h) → BGR image (sim/vision.ts), or null. */
  camera?: { frame: (w?: number, h?: number) => any } | null;
  pulse = new Map<number, () => number | null>();
  keyPresses: string[] = [];
  /** The code file the running program came from ('main' = the generated sketch). */
  fileAtStart?: string;
  pinNumbering: ((n: number) => number | null | undefined) | null = null;
  /** Bytes typed into the Serial Monitor, waiting for Serial.read(). */
  serialIn: number[] = [];

  constructor({ store, world, view, onSerial, onError, onState, toast }: SimOptions) {
    Object.assign(this, { store, world, view, onSerial, onError, onState, toast });
    this.running = false;
    this.dirty = true;
    this.audioCtx = null;
    this.reset();
  }

  reset() {
    this.pca?.clear();
    this.t = 0;
    this.wake = 0;
    // Transient analysis: capacitor / inductor states are committed at tCommit; tEval is the time being solved.
    this.tCommit = 0;
    this.tEval = null;
    this.transient = false;
    this.pins = new Map();
    this.state = new Map();
    this.lastTx = -1e9;
    this.warned = new Set();
    this.result = null;
    this.prevV = null;
    this.i2c = new Map();         // address -> device buffer written by libraries
    this.devices = new Map();     // other library devices keyed by control pin (TM1637, MAX7219, NeoPixel)
    this.topology = null;
    this.ports = new Map();
    this.linkCache = new Map();
    this.linkGen++;
    this.owners = null;
    this.bootUntil = 0;
    this.tBoot = 0;
  }

  // ---------- board ----------
  board(): PartInstance | null {
    if (this.fixedBoard) { const p = this.store.state.parts[this.fixedBoard]; return p && partDef(p.type).mcu ? p : null; }
    const parts = Object.values(this.store.state.parts);
    const want = this.store.state.activeBoard;
    return parts.find((p) => p.id === want && partDef(p.type).mcu) || parts.find((p) => partDef(p.type).mcu) || null;
  }

  /** MCU profile of the active board. Only used while a board exists (start() checks that first). */
  get mcu(): NonNullable<PartDef['mcu']> { const b = this.board(); return (b ? partDef(b.type).mcu : null)!; }

  pin(gpio: number): PinState {
    if (!this.pins.has(gpio)) this.pins.set(gpio, { mode: 0, out: 0, pwm: null, tone: null, lastRead: 0, servo: null, lastHigh: -1e9 });
    return this.pins.get(gpio)!;
  }

  partState(id: string) {
    if (!this.state.has(id)) this.state.set(id, {});
    return this.state.get(id)!;
  }

  input(id: string) {
    if (!this.inputs.has(id)) this.inputs.set(id, {});
    return this.inputs.get(id)!;
  }

  /** Board pin nets and digital listeners; rebuilt whenever the wiring changes. */
  topo(): Topology {
    if (this.topology) return this.topology;
    const board = this.board();
    const gpioNet = new Map<number, number>(), netGpio = new Map<number, number>();
    if (board) {
      const mcu = partDef(board.type).mcu!;
      for (const pin of partPins(board.type).list) {
        const prof = mcu.byNet.get(pin.net);
        if (!prof || gpioNet.has(prof.gpio)) continue;
        const net = this.world.netlist.netOf.get(nodeKey(board.id, pin.id))!;
        gpioNet.set(prof.gpio, net);
        netGpio.set(net, prof.gpio);
      }
    }
    const listeners = new Map<number, { part: PartInstance; pin: string }[]>();   // net -> [{ part, pin }]
    for (const p of Object.values(this.store.state.parts)) {
      const def = partDef(p.type);
      if (!def.onPin) continue;
      for (const pin of partPins(p.type).list) {
        const net = this.world.netlist.netOf.get(nodeKey(p.id, pin.id))!;
        if (!listeners.has(net)) listeners.set(net, []);
        listeners.get(net)!.push({ part: p, pin: pin.id });
      }
    }
    const dynamic = Object.values(this.store.state.parts).some((p) => partDef(p.type).dynamic);
    if (Object.values(this.store.state.parts).some((p) => partDef(p.type).transient)) this.transient = true;
    this.topology = { board, gpioNet, netGpio, listeners, dynamic };
    return this.topology;
  }

  // ---------- run control ----------
  /** Forget the problems reported while running (they are reported again if they still happen). */
  clearMessages() {
    for (const k of this.messages?.keys() || []) this.warned.delete(k);
    this.messages?.clear();
  }

  start() {
    this.stop(false);
    this.debugger.reset();
    this.trace.clear();
    this.net.reset();
    this.ros.reset();
    this.reset();
    this.clearMessages();
    const board = this.board();
    if (!board) {
      this.onError?.(new CodeError('Add a microcontroller board (Arduino, ESP32, …) to run code', 1, 1, 'No board'));
      return false;
    }
    this.label = displayName(board);
    const others = this.companionFiles();
    this.multi = others.length > 0;
    this.monitorBuf.clear();
    if (!this.boot(codeForRun(this.store.state))) return false;
    this.running = true;
    this.dirty = true;
    // The other boards with a program of their own start at the same moment.
    for (const f of others) this.startCompanion(f.board!, { id: f.id, text: f.text, lang: f.lang });
    this.onState?.();
    return true;
  }

  /** Code files assigned to another board on the bench (each board runs at most one). */
  companionFiles() {
    const st = this.store.state, mine = this.board()?.id, seen = new Set<string>();
    return (st.codeFiles || []).filter((f) => {
      if (!f.board || f.board === mine || seen.has(f.board)) return false;
      const b = st.parts[f.board];
      if (!b || !partDef(b.type).mcu) return false;
      seen.add(f.board);
      return true;
    });
  }

  startCompanion(boardId: string, run: { id: string; text: string; lang: 'cpp' | 'python' }) {
    const c = new Simulator({ store: this.store, world: this.world, view: this.view, toast: this.toast });
    c.parent = this;
    c.fixedBoard = boardId;
    c.label = displayName(this.store.state.parts[boardId]);
    c.manual = this.manual;
    this.companions.push(c);
    this.owners = null;
    c.share();
    if (c.boot(run)) c.running = true;
    return c;
  }

  /** A companion shares the bench state of the main simulator (part state, user input, keys). */
  share() {
    const r = this.parent!;
    this.state = r.state;
    this.inputs = r.inputs;
    this.keys = r.keys;
    this.keyPresses = r.keyPresses;
    this.t = r.t;
  }

  /** Load a program into the interpreter (start, or a reset by the USB host). */
  boot(run: { id: string; text: string; lang: 'cpp' | 'python' }) {
    const board = this.board()!;
    const code = run.text;
    const lang = run.lang;
    const def = partDef(board.type);
    const mcu = def.mcu!;
    this.langAtStart = lang;
    this.fileAtStart = run.id;   // errors while compiling point at this file
    this.interp = null;          // (a compile error has no running program to show in the debugger)
    try {
      if (lang === 'python') {
        if (!pythonFlavor(mcu)) throw new CodeError(`The ${def.name} does not run Python. Switch the code language to C++ (Arduino).`, 1, 1, 'Error');
        const py = makePythonHost(this);
        const host = this.host();
        const interp = new PyInterpreter(code, { modules: py.modules, print: (s: any) => host.print(s), readLine: () => py.readLine() });
        this.interp = interp;
        py.attach(interp);
        this.gen = (function* () {
          try { yield* interp.run(); } catch (e) { if ((e as { pyExit?: boolean })?.pyExit) return; throw e; }
          yield* py.idle();
        })();
        // MicroPython's REPL is always listening on USB.
        if (mcu.id !== 'bcm2711') this.port('Serial').open = true;
      } else {
        if (mcu.langs && !mcu.langs.includes('cpp')) throw new CodeError(`The ${def.name} runs Python, not Arduino C++. Switch the code language to Python.`, 1, 1, 'Error');
        // Raspberry Pi: a Linux C++ program (wiringPi, printf, std::cout). The stream helper is appended after
        // the user's code so line numbers in errors stay the same.
        const linux = mcu.id === 'bcm2711';
        this.pinNumbering = null;
        this.interp = new Interpreter(linux ? `${code}
${LINUX_PRELUDE}` : code, { ...this.host(), ...(linux ? this.linuxHost() : {}) });
        this.gen = this.interp.run();
      }
    } catch (e) {
      this.fail(e);
      return false;
    }
    this.codeAtStart = code;
    this.fileAtStart = run.id;
    this.attachDebugger();
    return true;
  }

  /** The interpreter reports each statement to the debugger (with the file and board it runs on). */
  attachDebugger() {
    const it = this.interp as any;
    if (!it) return;
    it.dbg = this.debugger;
    it.dbgFile = this.fileAtStart || 'main';
    it.dbgBoard = this.board()?.id || '';
    it.dbgBoardLabel = this.label || (this.board() ? displayName(this.board()!) : '');
  }

  /**
   * The USB host opened this board's serial port: DTR resets an Uno / Nano / Mega / ESP32. The program starts
   * again (millis() from 0, pins back to inputs) and bytes sent during the ~1 s bootloader are lost.
   */
  reboot() {
    if (!this.codeAtStart) return;
    for (const g of [...this.pins.keys()]) this.setPinOut(g, (p) => { p.mode = 0; p.out = 0; p.pwm = null; p.tone = null; p.servo = null; });
    for (const p of this.ports.values()) { p.clear(); if (!p.usbDev) p.open = false; }
    this.ports = new Map([...this.ports].filter(([, p]) => p.usbDev));
    this.linkGen++;
    this.tBoot = this.t;
    this.bootUntil = this.t + 1000;
    this.wake = this.bootUntil;
    this.i2c = new Map();
    this.devices = new Map();
    const run = { id: this.fileAtStart || 'main', text: this.codeAtStart, lang: this.langAtStart };
    if (this.boot(run)) this.running = true;
    this.dirty = true;
  }

  /** Compile a program for the active board without running it (Verify). Returns the first error, or null. */
  verify(code: string, lang: 'cpp' | 'python'): CodeError | null {
    const board = this.board();
    if (!board) return new CodeError('Add a microcontroller board (Arduino, ESP32, …) to verify code', 1, 1, 'No board');
    const def = partDef(board.type);
    const mcu = def.mcu!;
    try {
      if (lang === 'python') {
        if (!pythonFlavor(mcu)) throw new CodeError(`The ${def.name} does not run Python. Switch the code language to C++ (Arduino).`, 1, 1, 'Error');
        parsePy(code);
      } else {
        if (mcu.langs && !mcu.langs.includes('cpp')) throw new CodeError(`The ${def.name} runs Python, not Arduino C++. Switch the code language to Python.`, 1, 1, 'Error');
        const linux = mcu.id === 'bcm2711';
        // Constructing the interpreter preprocesses and parses the whole program; nothing runs.
        new Interpreter(linux ? `${code}\n${LINUX_PRELUDE}` : code, { ...this.host(), ...(linux ? this.linuxHost() : {}) });
      }
      return null;
    } catch (e: any) {
      return e instanceof CodeError ? e : new CodeError(String(e?.message || e), e?.line || 1, 1, 'Compile error');
    }
  }

  /** A key went down / up while "Keyboard → board" is on. */
  keyInput(name: string, down: boolean) {
    if (down) { this.keys.add(name); this.keyPresses.push(name); if (this.keyPresses.length > 64) this.keyPresses.shift(); }
    else this.keys.delete(name);
  }

  stop(notify = true) {
    if (this._net && !this.parent) for (const h of [...this._net.hosts.values()]) if (h.kind === 'board') this._net.dropHost(h.id);
    this.running = false;
    this.gen = null;
    for (const c of this.companions) { c.running = false; c.gen = null; }
    this.companions = [];
    this.owners = null;
    this.flushMonitor();
    if (this.parent) return;
    for (const [id, inp] of this.inputs) { if (inp.pressed) { inp.pressed = false; this.refreshInput(id); } }
    this.stopAllSound();
    this.clearVisuals();
    if (notify) this.onState?.();
  }

  fail(e: any) {
    this.running = false;
    // Debugging: stop on the error with the call stack and variables of that moment.
    const dbg = this._debugger || this.root._debugger;
    if (dbg?.enabled && this.interp && e?.line !== undefined && !(e instanceof CodeError && /Compile/.test(e.kind || ''))) dbg.stoppedOnError(this.interp, e, this.board()?.id || '', this.label, this.fileAtStart || 'main');
    if (this.parent) {
      // Another board's program failed: that board stops, the others keep running (as on a real bench).
      if (!(e instanceof CodeError)) { console.error(e); e = new CodeError(String(e?.message || e), this.interp?.line || 1, 1, 'Simulator error'); }
      e.file = this.fileAtStart;
      e.board = this.label;
      this.parent.onError?.(e);
      return;
    }
    this.stopAllSound();
    this.clearVisuals();
    if (e instanceof CodeError) this.onError?.(e);
    else { console.error(e); this.onError?.(new CodeError(String(e.message || e), this.interp?.line || 1, 1, 'Simulator error')); }
    this.onState?.();
  }

  invalidate() {
    this.dirty = true; this.topology = null; this.flowDirty = true; this.owners = null; this.linkGen++;
    for (const c of this.companions) { c.topology = null; }
  }

  /** User pressed/released an interactive part (button, switch…). */
  press(partId: string, down: boolean) {
    this.input(partId).pressed = down;
    this.refreshInput(partId);
    this.dirty = true;
  }

  refreshInput(partId: string) {
    const p = this.store.state.parts[partId];
    const g = this.view.partGroup(partId);
    if (p && g) partDef(p.type).setPressed?.(g, !!this.input(partId).pressed, p.props);
  }

  // ---------- time ----------
  advance(dtMs: number) {
    if (this.parent || !this.running) return;   // boards beside the main one advance with it
    const dbg = this._debugger;
    if (dbg?.paused) return;   // the debugger holds the whole bench
    // Pause pressed while every board waits (delay, sleep): stop at the line it waits on.
    if (dbg?.mode === 'pause') {
      const s = [this, ...this.companions].find((x) => x.running && x.interp) || this;
      const it = s.interp as any;
      if (it) { dbg.mode = 'run'; dbg.paused = { board: it.dbgBoard, boardLabel: it.dbgBoardLabel, file: it.dbgFile, line: it.line, reason: dbg.pinDetail ? 'pin' : 'pause', detail: dbg.pinDetail || (s.wake > s.t ? 'waiting (delay / sleep)' : ''), interp: it, frames: (it.frames || []).map((f: any) => ({ ...f })) }; dbg.pinDetail = ''; dbg.onChange(); return; }
    }
    const end = this.t + dtMs;
    const t0 = performance.now();
    if (!this.companions.length) { if (!this.runCode(end, t0)) return; } else {
      // Several boards: run them in 2 ms slices so bytes sent between them arrive in time.
      let t = this.t;
      while (this.running && t < end - 1e-9) {
        t = Math.min(end, t + 2);
        for (const s of [this, ...this.companions]) { if (s.running && !s.runCode(t, t0) && s === this) return; if (dbg?.paused) break; }
        if (dbg?.paused) break;
        for (const c of this.companions) if (!c.running) c.t = Math.max(c.t, this.t);
        if (performance.now() - t0 > 12) break;
      }
    }
    this._net?.pump();
    this._ros?.pump();
    for (const s of [this, ...this.companions]) for (const p of s.pins.values()) if (p.tone?.until != null && p.tone.until <= s.t) { p.tone = null; this.dirty = true; }
    // Time-varying sources (microphones) and voice modules need a fresh solution every frame.
    if (this.topo().dynamic) this.dirty = true;
    if (this.transient) this.stepTransient(t0);
    this.lastDt = dtMs;
    this.updateVisuals();
  }

  /** Run the program up to time `end` (ms), at most ~10 ms of compute per frame. */
  runCode(end: number, t0: number): boolean {
    let n = 0;
    try {
      while (this.running && this.t < end) {
        if (this.wake > this.t) { this.t = Math.min(this.wake, end); continue; }
        const r = this.gen!.next();
        if (r.done) { this.running = false; break; }
        const y = r.value;
        if (y?.pause) break;   // stopped by the debugger (breakpoint, step, pause)
        if (y?.delay) this.wake = this.t + y.delay;
        else if (y?.asleep !== undefined) this.wake = this.t + y.asleep;   // asyncio.sleep outside an event loop
        else if (y?.tick) this.t += y.tick * 0.0006;   // ≈ 0.6 µs per statement
        if (++n % 64 === 0 && performance.now() - t0 > 10) break;
      }
    } catch (e) {
      this.fail(e);
      return false;
    }
    return true;
  }

  /**
   * March capacitors / inductors / oscillators from tCommit to the current time in small backward-Euler steps.
   * The step is the smallest any part asks for (maxStep, ms), at most 0.25 ms; a frame stops sub-stepping after
   * ~10 ms of compute and covers the rest in one larger (still stable) step.
   */
  stepTransient(t0: number) {
    let h = 0.25;
    for (const p of Object.values(this.store.state.parts)) { const m = partDef(p.type).maxStep?.(p.props, this.partState(p.id)); if (m) h = Math.min(h, m); }
    while (this.running && this.tCommit < this.t - 1e-9) {
      // Out of time this frame: keep the remainder for the next frame (fast oscillators run in slow motion)
      // unless the circuit has fallen more than 100 ms behind the code, then catch up in one step.
      if (performance.now() - t0 > 10 && this.t - this.tCommit < 100) break;
      const late = performance.now() - t0 > 10;
      const next = late ? this.t : Math.min(this.t, this.tCommit + h);
      this.tEval = next;
      this.dirty = true;
      const res = this.solve();
      this.commit(res);
      this.tCommit = next;
    }
    this.tEval = null;
    this.dirty = true;
  }

  /** Store each capacitor's voltage and inductor's current for the next step. */
  commit(res: Solved) {
    const { elements, owners } = res.circ;
    const V = (i: number) => (i === GROUND ? 0 : res.v[i]);
    elements.forEach((e: any, k: number) => {
      if (e.type === 'C') this.partState(owners[k].part)[`C:${owners[k].role}`] = V(e.a) - V(e.b);
      else if (e.type === 'L') this.partState(owners[k].part)[`L:${owners[k].role}`] = res.currents[k];
    });
    for (const p of Object.values(this.store.state.parts)) partDef(p.type).afterStep?.(this.ctxFor(p, res));
  }

  // ---------- circuit ----------
  /** The simulator whose board drives this part's pins (another board's when it is wired only to that one). */
  ownerOf(p: PartInstance): Simulator {
    const root = this.parent || this;
    if (!root.companions.length) return root;
    if (!root.owners) root.owners = new Map();
    let o = root.owners.get(p.id);
    if (o) return o;
    o = root;
    if (partDef(p.type).mcu) o = root.simForBoard(p.id) || root;
    else {
      const nets = partPins(p.type).list.map((pin) => this.world.netlist.netOf.get(nodeKey(p.id, pin.id)));
      const mine = root.topo().netGpio;
      if (!nets.some((n) => n !== undefined && mine.has(n))) o = root.companions.find((c) => nets.some((n) => n !== undefined && c.topo().netGpio.has(n))) || root;
    }
    root.owners.set(p.id, o);
    return o;
  }

  /** The running simulator of a board, if that board runs a program. */
  simForBoard(id: string): Simulator | null {
    const root = this.parent || this;
    if (root.board()?.id === id) return root;
    return root.companions.find((c) => c.fixedBoard === id) || null;
  }

  /** The MCU pin (of any running board) that drives this net as an output. */
  driverOn(net: number | null | undefined): { sim: Simulator; gpio: number; pin: PinState } | null {
    if (net === undefined || net === null) return null;
    const root = this.parent || this;
    let found: { sim: Simulator; gpio: number; pin: PinState } | null = null;
    for (const s of [root, ...root.companions]) {
      const g = s.topo().netGpio.get(net);
      if (g === undefined) continue;
      const pin = s.pins.get(g);
      if (pin?.mode === 1) return { sim: s, gpio: g, pin };
      if (!found && pin) found = { sim: s, gpio: g, pin };
    }
    return found;
  }

  ctxFor(p: PartInstance, prev: Solved | null): SimCtx {
    const sim = this.ownerOf(p);
    const netOf = (pin: any) => this.world.netlist.netOf.get(nodeKey(p.id, pin));
    const v = (pin: any) => (prev ? prev.voltOfNet(netOf(pin)) : 0);
    return {
      id: p.id, props: p.props, part: p, sim, running: this.running, t: this.tEval ?? this.t,
      state: this.partState(p.id), input: this.input(p.id),
      n: netOf, v,
      internal: (name: string) => `${p.id}#${name}`,   // private node inside a part model
      vd: (a: string, b: string) => v(a) - v(b),
      // Logic level of a pin: exact if an MCU output drives that net, otherwise from the last solved voltage.
      // Duty cycle (0..1) of a pin: PWM fraction if an MCU pin drives it, else its logic level.
      duty: (pin: any) => {
        const ps = this.driverOn(netOf(pin))?.pin;
        if (ps?.mode === 1) return ps.pwm !== null ? ps.pwm / 255 : ps.out;
        return v(pin) > 1.6 ? 1 : 0;
      },
      logic: (pin: any) => {
        const d = this.driverOn(netOf(pin));
        if (d?.pin.mode === 1) return d.sim.pinLevel(d.gpio);
        return v(pin) > 1.6 ? 1 : 0;
      },
      powered: (vcc: string, gnd: string, min = 2.5) => v(vcc) - v(gnd) >= min,
      // Current through one of this part's elements in the previous solution (behavioural models such as
      // opto-isolators react to their LED current).
      current: (role: string) => {
        if (!prev?.circ) return 0;
        const i = prev.circ.owners.findIndex((o: any) => o.part === p.id && o.role === role);
        return i < 0 ? 0 : prev.currents[i];
      },
      add: null as unknown as SimCtx['add'],   // set by buildCircuit
      // Energy-storing elements: their voltage / current carries over between time steps (part state).
      cap(this: SimCtx, a: string, b: string, farads: number, role = 'C') { this.add({ type: 'C', a: netOf(a), b: netOf(b), c: farads, v0: this.state[`C:${role}`] ?? 0 }, role); },
      ind(this: SimCtx, a: string, b: string, henries: number, role = 'L') { this.add({ type: 'L', a: netOf(a), b: netOf(b), l: henries, i0: this.state[`L:${role}`] ?? 0 }, role); },
    };
  }

  /** Build MNA elements. `prev` (an earlier pass) lets behavioural parts read voltages; `levels` overrides PWM pins. */
  buildCircuit(prev: Solved | null, levels: Map<PinState, number> | null = null): Circuit {
    const { parts } = this.store.state;
    const topo = this.topo();
    const els: RawElement[] = [], owners: Owner[] = [];
    const board = topo.board;
    let groundNet: number | null = null;
    if (board && partDef(board.type).power) groundNet = this.world.netlist.netOf.get(nodeKey(board.id, partDef(board.type).power.gnd)) ?? null;
    for (const p of Object.values(parts)) {
      const def = partDef(p.type);
      if (!groundNet && def.groundPin) groundNet = this.world.netlist.netOf.get(nodeKey(p.id, def.groundPin)) ?? null;
    }

    for (const p of Object.values(parts)) {
      const def = partDef(p.type);
      const ctx = this.ctxFor(p, prev);
      ctx.add = (el: any, role?: string) => { els.push(el); owners.push({ part: p.id, role: role ?? '' }); };
      if (def.mcu) {
        // A prebuilt robot's board is wired inside it (its sensors feed the pins through inject / pulse).
        if (!this.running || !def.power) continue;
        const gnd = ctx.n(def.power.gnd);
        for (const [pin, volts, r] of def.power.supplies as [string, number, number][]) ctx.add({ type: 'V', a: ctx.n(supplyPin(def, pin)), b: gnd, v: volts, r }, `supply:${pin}`);
        // The pins of every board that runs a program (the main board and the ones beside it).
        const owner = p.id === board?.id ? this : this.simForBoard(p.id);
        if (!owner) continue;
        const vcc = def.mcu!.vcc;
        for (const [gpio, net] of owner.topo().gpioNet) {
          const pin = owner.pins.get(gpio);
          if (!pin) continue;
          if (pin.mode === 1) {
            let level = pin.out;
            if (pin.tone || pin.servo !== null) level = levels?.has(pin) ? levels.get(pin)! : (pin.tone ? 0.5 : pin.servo!.duty);
            else if (pin.pwm !== null) level = levels?.has(pin) ? levels.get(pin)! : pin.pwm / 255;
            els.push({ type: 'V', a: net, b: gnd, v: level * vcc, r: PIN_ROUT }); owners.push({ part: p.id, role: `pin${gpio}` });
          } else if (pin.mode === 2) {
            const supplies = def.power.supplies as [string, number, number][];
            const supply = supplies.find(([, volts]) => volts === vcc)?.[0] || supplies[0][0];
            els.push({ type: 'R', a: net, b: ctx.n(supplyPin(def, supply)), r: PULLUP }); owners.push({ part: p.id, role: `pullup${gpio}` });
          } else if (pin.mode === 3) {
            els.push({ type: 'R', a: net, b: gnd, r: PULLUP }); owners.push({ part: p.id, role: `pullup${gpio}` });   // pull-down
          }
        }
        continue;
      }
      def.sim?.(ctx);
    }

    const index = new Map<number, number>();
    const node = (net: number | null | undefined): number | null => {
      if (net === undefined || net === null) return null;
      if (net === groundNet) return GROUND;
      if (!index.has(net)) index.set(net, index.size);
      return index.get(net)!;
    };
    const elements: Element[] = [], map: Owner[] = [];
    els.forEach((e, i) => {
      const a = node(e.a), b = node(e.b);
      if (a === null || b === null) return;
      if (e.type === 'Q' || e.type === 'M') {
        const c = node(e.c);
        if (c === null) return;
        elements.push({ ...e, a, b, c } as Element);
      } else if (e.type === 'G') {
        const c = node(e.c), d = node(e.d);
        if (c === null || d === null) return;
        elements.push({ ...e, a, b, c, d } as Element);
      } else {
        if (a === b) return;
        elements.push({ ...e, a, b } as Element);
      }
      map.push(owners[i]);
    });
    return { elements, owners: map, index, groundNet };
  }

  /** Solve with PWM averaging and up to 4 relaxation passes for behavioural parts. */
  solve(): Solved {
    if (this.parent) return this.parent.solve();
    if (!this.dirty && this.result) return this.result;
    let prev = this.result;
    let sig: string | null = null;
    for (let pass = 0; pass < 4; pass++) {
      const res = this.solveOnce(prev);
      const s = res.circ.elements.map((e) => `${e.type}${e.a},${e.b},${(('v' in e ? e.v : undefined) ?? ('r' in e ? e.r : undefined) ?? 0).toPrecision(4)}`).join('|');
      prev = res;
      if (s === sig) break;
      sig = s;
    }
    this.result = prev;
    this.dirty = false;
    return prev!;
  }

  solveOnce(prev: Solved | null): Solved {
    const pwm: [PinState, number][] = [];
    for (const s of [this, ...this.companions]) for (const p of s.pins.values()) {
      if (p.mode !== 1) continue;
      if (p.tone) pwm.push([p, 0.5]);
      else if (p.servo !== null) pwm.push([p, p.servo.duty]);
      else if (p.pwm !== null && p.pwm > 0 && p.pwm < 255) pwm.push([p, p.pwm / 255]);
    }
    const k = Math.min(pwm.length, 4);
    let acc: Solved | null = null;
    for (let c = 0; c < 1 << k; c++) {
      const levels = new Map(pwm.slice(0, k).map(([g], i) => [g, (c >> i) & 1]));
      const weight = pwm.slice(0, k).reduce((w, [, d], i) => w * ((c >> i) & 1 ? d : 1 - d), 1);
      if (weight === 0) continue;
      const circ = this.buildCircuit(prev, levels);
      if (!this.transient && circ.elements.some((e) => e.type === 'C' || e.type === 'L')) this.transient = true;
      const dt = this.transient && this.running ? Math.max(1e-7, ((this.tEval ?? this.t) - this.tCommit) / 1000) : undefined;
      const res = solveDC(circ.index.size, circ.elements, this.lastGuess?.length === circ.index.size ? this.lastGuess : undefined, { dt });
      this.lastGuess = res.v;
      if (!acc) acc = { circ, v: new Float64Array(res.v.length), currents: new Array(res.currents.length).fill(0), peak: new Array(res.currents.length).fill(0), voltOfNet: () => 0 };
      const sum = acc;
      if (acc.v.length !== res.v.length || acc.currents.length !== res.currents.length) continue;   // topology changed between combos
      res.v.forEach((x: number, i: number) => { sum.v[i] += x * weight; });
      res.currents.forEach((x: number, i: number) => { sum.currents[i] += x * weight; sum.peak[i] = Math.max(sum.peak[i], Math.abs(x)); });
    }
    const out = acc!;
    out.voltOfNet = (net) => {
      if (net === undefined || net === null || net === out.circ.groundNet) return 0;
      const i = out.circ.index.get(net);
      return i === undefined ? 0 : out.v[i];
    };
    return out;
  }

  netVoltage(net: number | null | undefined) { return this.running ? this.solve().voltOfNet(net) : 0; }

  // ---------- board API used by the interpreter ----------
  profile(n: any, line?: number, opts?: any) {
    const mcu = this.mcu;
    // wiringPiSetup() / wiringPiSetupPhys() renumber the pins; wiringPiSetupGpio() uses BCM numbers directly.
    if (this.pinNumbering && typeof (n?.v ?? n) === 'number') {
      const bcm = this.pinNumbering(n?.v ?? n);
      if (bcm == null || bcm < 0) throw new CodeError(`Pin ${n?.v ?? n} is not a GPIO in this wiringPi numbering`, line, 1, 'Error');
      n = bcm;
    }
    const prof = resolvePin(mcu, n, opts);
    if (!prof) throw new CodeError(`Pin ${n} does not exist on the ${mcu.name}`, line, 1, 'Error');
    return prof;
  }

  /** wiringPi functions and constants for C++ programs on a Raspberry Pi. */
  linuxHost() {
    const sim = this;
    const base = this.host();
    const soft = new Map();
    const fds = new Map<number, UartPort>();
    let nextFd = 3;
    // A C string argument: a literal, a char array or a pointer into one.
    const cstr = (x: any): string => {
      if (typeof x === 'string') return x;
      const arr = x?.data ?? x?.target?.data;
      if (Array.isArray(arr)) { const d = arr.slice(x?.i ?? 0); const z = d.indexOf(0); return String.fromCharCode(...(z < 0 ? d : d.slice(0, z))); }
      return String(x ?? '');
    };
    const numbering = (table: any) => (table ? (n: any) => table[n] : null);
    return {
      linux: true,
      constants: { ...base.constants, PUD_OFF: 0, PUD_DOWN: 1, PUD_UP: 2, PWM_OUTPUT: 1, GPIO_CLOCK: 1, SOFT_PWM_OUTPUT: 1, SOFT_TONE_OUTPUT: 1,
        INT_EDGE_SETUP: 1, INT_EDGE_FALLING: 2, INT_EDGE_RISING: 3, INT_EDGE_BOTH: 1, PWM_MODE_MS: 0, PWM_MODE_BAL: 1 },
      extraFns: {
        ...base.extraFns,
        wiringPiSetup: () => { sim.pinNumbering = numbering(WPI_TO_BCM); return 0; },
        wiringPiSetupGpio: () => { sim.pinNumbering = null; return 0; },
        wiringPiSetupSys: () => { sim.pinNumbering = null; return 0; },
        wiringPiSetupPhys: () => { sim.pinNumbering = numbering(PHYS_TO_BCM); return 0; },
        // wiringSerial.h: serialOpen("/dev/ttyACM0", 9600) → fd. Reads do not block (check serialDataAvail first).
        serialOpen: (dev: any, baud: any) => {
          const path = cstr(dev);
          try { const p = sim.openDevice(path, Number(baud)); p.timeout = 0; fds.set(nextFd, p); return nextFd++; } catch { return -1; }
        },
        serialClose: (fd: number) => { const p = fds.get(fd); if (p) p.open = false; fds.delete(fd); return 0; },
        serialFlush: (fd: number) => { fds.get(fd)?.clear(); return 0; },
        serialDataAvail: (fd: number) => { const p = fds.get(fd); return p ? p.available() : -1; },
        serialGetchar: (fd: number) => { const p = fds.get(fd); return p ? p.read() : -1; },
        serialPutchar: (fd: number, c: any) => { const p = fds.get(fd); if (p) sim.root.uartSend(p, [Number(c) & 0xff]); return 0; },
        serialPuts: (fd: number, s: any) => {
          const p = fds.get(fd);
          const text = cstr(s);
          if (p) sim.root.uartSend(p, bytesOf(text));
          return 0;
        },
        pullUpDnControl: (pin: any, pud: any, line: number) => { base.pinMode(pin, pud === 2 ? 2 : 0, line); return 0; },
        pwmWrite: (pin: any, v: any, line: number) => { base.analogWrite(pin, Math.round((Math.max(0, Math.min(1024, v)) / 1024) * 255), line); return 0; },
        pwmSetMode: () => 0, pwmSetRange: () => 0, pwmSetClock: () => 0,
        softPwmCreate: (pin: any, init: any, range: any, line: number) => { soft.set(pin, range || 100); base.pinMode(pin, 1, line); base.analogWrite(pin, Math.round((init / (range || 100)) * 255), line); return 0; },
        softPwmWrite: (pin: any, v: any, line: number) => { const r = soft.get(pin) || 100; base.analogWrite(pin, Math.round((Math.max(0, Math.min(r, v)) / r) * 255), line); return 0; },
        softPwmStop: (pin: any, line: number) => { base.digitalWrite(pin, 0, line); return 0; },
        softToneCreate: (pin: any, line: number) => { base.pinMode(pin, 1, line); return 0; },
        softToneWrite: (pin: any, freq: number, line: number) => { if (freq > 0) base.tone(pin, freq, undefined, line); else base.noTone(pin, line); return 0; },
        piBoardRev: () => 2,
        wpiPinToGpio: (n: any) => WPI_TO_BCM[n] ?? -1,
        physPinToGpio: (n: any) => PHYS_TO_BCM[n] ?? -1,
      },
    };
  }

  setPinOut(gpio: number, fn: (p: PinState) => void) {
    const before = this.pinLevel(gpio);
    const pb = this.pins.get(gpio);
    const pwmBefore = pb?.pwm ?? null, modeBefore = pb?.mode;
    fn(this.pin(gpio));
    this.dirty = true;
    const after = this.pinLevel(gpio);
    const pa = this.pin(gpio);
    if (this.running && (before !== after || pwmBefore !== (pa.pwm ?? null) || modeBefore !== pa.mode)) {
      const it = this.interp as any;
      const name = this.mcu?.byGpio?.get(gpio)?.net || String(gpio);
      this.trace.push({ t: this.t, board: this.board()?.id || '', boardLabel: this.label, kind: 'pin', pin: name, level: after, pwm: pa.pwm ?? null, mode: pa.mode, file: this.fileAtStart || 'main', line: it?.line || 0 });
      if (before !== after) this.root._debugger?.pinChanged(this, name, after ? 'went HIGH' : 'went LOW');
    }
    if (after) this.pin(gpio).lastHigh = this.t;
    if (before !== after) { this.pin(gpio).lastEdge = this.t; this.emitEdge(gpio, after); }
  }

  pinLevel(gpio: number) {
    const p = this.pins.get(gpio);
    return p && p.mode === 1 ? (p.pwm !== null ? (p.pwm > 127 ? 1 : 0) : p.out) : 0;
  }

  /** Deliver a digital edge to parts wired directly to this MCU pin. */
  emitEdge(gpio: number, level: number) {
    const topo = this.topo();
    const net = topo.gpioNet.get(gpio);
    for (const l of topo.listeners.get(net as number) || []) {
      const def = partDef(l.part.type);
      const ctx = this.ctxFor(l.part, (this.parent || this).result);
      def.onPin(ctx, l.pin, level, this.t);
    }
  }

  /** Arduino API for the interpreter (pinMode, digitalWrite, Serial …); arguments are interpreter values. */
  host(): Record<string, any> {
    const sim = this;
    const mcu = this.mcu;
    const serialOut = (s: any) => sim.consoleOut(String(s));
    sim.serialIn = [];
    const libs = makeLibraries(sim);
    return {
      constants: { ...mcu.constants, ...libs.constants },
      classes: libs.classes,
      extraFns: libs.extraFns,
      libFns: libs.libFns,
      pinMode(n: any, mode: any, line: number) {
        const prof = sim.profile(n, line);
        if (mode === 1 && !prof.out) throw new CodeError(`${prof.net} is input-only and cannot be an OUTPUT`, line, 1, 'Error');
        // Arduino core semantics: the output latch (PORT bit) is kept when a pin becomes an OUTPUT, so
        // digitalWrite(pin, HIGH) before pinMode(pin, OUTPUT) starts it HIGH; INPUT clears the latch,
        // INPUT_PULLUP sets it.
        sim.setPinOut(prof.gpio, (p: PinState) => {
          p.mode = mode;
          if (mode === 0) p.out = 0;
          else if (mode === 2) p.out = 1;
          if (mode !== 1) { p.pwm = null; p.tone = null; }
        });
      },
      digitalWrite(n: any, v: any, line: number) {
        const prof = sim.profile(n, line);
        sim.setPinOut(prof.gpio, (p: PinState) => {
          // Writing HIGH to an input pin enables its pull-up (AVR behaviour).
          if (p.mode !== 1) { p.mode = v ? 2 : 0; p.out = v ? 1 : 0; return; }
          p.out = v; p.pwm = null;
        });
      },
      digitalRead(n: any, line: number) {
        const prof = sim.profile(n, line);
        const p = sim.pin(prof.gpio);
        if (p.mode === 1) return p.out;
        const v = sim.inject.get(prof.gpio) ?? sim.netVoltage(sim.topo().gpioNet.get(prof.gpio));
        if (v >= mcu.vcc * 0.6) p.lastRead = 1;
        else if (v <= mcu.vcc * 0.3) p.lastRead = 0;
        return p.lastRead;
      },
      analogRead(n: any, line: number) {
        const prof = sim.profile(n, line, { analog: true });
        if (!prof.adc) throw new CodeError(`analogRead(${n}): ${prof.net} cannot read analog values`, line, 1, 'Error');
        const v = sim.inject.get(prof.gpio) ?? sim.netVoltage(sim.topo().gpioNet.get(prof.gpio));
        return Math.max(0, Math.min(mcu.adcMax, Math.round((v / mcu.adcRef) * mcu.adcMax)));
      },
      analogWrite(n: any, v: any, line: number) {
        const prof = sim.profile(n, line);
        sim.setPinOut(prof.gpio, (p: PinState) => {
          p.mode = 1;
          if (!prof.pwm) {
            p.out = v >= 128 ? 1 : 0; p.pwm = null;
            sim.warnOnce(`pwm${prof.gpio}`, `${prof.net} has no PWM, so analogWrite() only switches it fully on or off.`);
          } else if (v <= 0) { p.out = 0; p.pwm = null; } else if (v >= 255) { p.out = 1; p.pwm = null; } else p.pwm = v;
        });
      },
      tone(n: any, freq: number, dur: any) {
        const prof = sim.profile(n);
        if (/^atmega/.test(sim.mcu?.id || '')) {
          const busy = [...sim.pins].find(([g, q]) => g !== prof.gpio && q.tone && (q.tone.until == null || q.tone.until > sim.t));
          if (busy) {
            sim.warnOnce('tone1', `tone() on ${prof.net} is ignored: an AVR Arduino plays only one tone at a time (pin ${busy[0]} is still playing). Call noTone() on it first, or use active buzzers with digitalWrite().`);
            return;
          }
        }
        sim.setPinOut(prof.gpio, (p: PinState) => { p.mode = 1; p.tone = { freq, until: dur ? sim.t + dur : null }; });
      },
      noTone(n: any) {
        const prof = sim.profile(n);
        sim.setPinOut(prof.gpio, (p: PinState) => { p.tone = null; p.out = 0; });
      },
      pulseIn(n: any, level: number, timeout: any) {
        const prof = sim.profile(n);
        sim.pin(prof.gpio).lastPulse = sim.t;   // the echo line is "active" for the signal-flow view
        const hook = sim.pulse.get(prof.gpio);
        if (hook) { const us = hook(); if (us != null) return us; }
        const net = sim.topo().gpioNet.get(prof.gpio);
        for (const p of Object.values(sim.store.state.parts)) {
          const def = partDef(p.type);
          if (!def.pulseIn) continue;
          const r = def.pulseIn(sim.ctxFor(p, sim.solve()), net, level);
          if (r != null) return r;
        }
        return 0;
      },
      print: (s: any) => serialOut(s),
      // Board facts for the C++ engine: int width, interrupt pins and the macros the real core defines.
      intBits: /^(atmega|attiny|at90)/.test(mcu.id) ? 16 : 32,
      mcuId: mcu.id,
      defines: BOARD_DEFINES[mcu.id] || {},
      warn: (msg: string) => sim.warnOnce(`code:${msg}`, msg),
      millis: () => sim.t - sim.tBoot,
      micros: () => (sim.t - sim.tBoot) * 1000,
      objects: {
        Serial: sim.stream('Serial'),
        ...Object.fromEntries(extraSerials(mcu.id).map((n) => [n, sim.stream(n)])),
        ...libs.objects,
      },
    };
  }

  sendSerial(text: string) {
    if (!this.serialIn) return;
    for (const ch of text) this.serialIn.push(ch.charCodeAt(0));
  }

  // ---------- serial ports (uart.ts) ----------
  /** A serial port of this board (created on first use). 'Serial' is the USB serial / console. */
  port(name: string): UartPort {
    let p = this.ports.get(name);
    if (!p) {
      p = new UartPort(this, name, name === 'Serial');
      const pins = uartPins(this.mcu?.id || '', name);
      if (pins) { p.tx = pins.tx; p.rx = pins.rx; }
      this.ports.set(name, p);
    }
    return p;
  }

  /** begin(): the port listens and its TX pin idles HIGH, as a real UART does. rx / tx override the pins. */
  openPort(name: string, baud: number, rx?: number | null, tx?: number | null) {
    const p = this.port(name);
    p.baud = baud > 0 ? baud : 9600;
    if (rx !== undefined && rx !== null && rx >= 0) p.rx = rx;
    if (tx !== undefined && tx !== null && tx >= 0) p.tx = tx;
    if (p.tx !== null && !this.mcu?.byGpio.has(p.tx)) p.tx = null;
    if (p.rx !== null && !this.mcu?.byGpio.has(p.rx)) p.rx = null;
    p.open = true;
    if (p.tx !== null) this.setPinOut(p.tx, (q) => { q.mode = 1; q.out = 1; q.pwm = null; q.tone = null; q.servo = null; });
    if (p.rx !== null && this.pin(p.rx).mode === 1) this.setPinOut(p.rx, (q) => { q.mode = 0; q.out = 0; });
    (this.parent || this).linkGen++;
    return p;
  }

  /** The board this one's USB cable goes to (a Raspberry Pi), or null for the computer (Serial Monitor). */
  usbHostPart(): PartInstance | null {
    const id = this.board()?.props?.usbTo as string | undefined;
    if (!id || id === 'pc') return null;
    const h = this.store.state.parts[id];
    return h && partDef(h.type).mcu?.id === 'bcm2711' ? h : null;
  }

  /** Text from the program's console (Serial.print, MicroPython / Pi print). */
  consoleOut(s: string) {
    this.lastTx = this.t;
    if (this.running) this.trace.push({ t: this.t, board: this.board()?.id || '', boardLabel: this.label, kind: 'serial', text: s, file: this.fileAtStart || 'main', line: (this.interp as any)?.line || 0 });
    const host = this.usbHostPart();
    const root = this.parent || this;
    root.monitor(this, s, host ? `${this.label} → ${displayName(host)}` : undefined);
    const p = this.ports.get('Serial') || (this.mcu?.id !== 'bcm2711' ? this.port('Serial') : null);
    if (p?.open) root.uartSend(p, bytesOf(s));
  }

  /** Serial Monitor output. With several boards running, every line says which board sent it. */
  monitor(src: Simulator, text: string, tag?: string) {
    if (!this.multi && !tag) { this.onSerial?.(text); return; }
    const key = tag || src.label;
    let buf = (this.monitorBuf.get(key) || '') + text;
    let k: number;
    while ((k = buf.indexOf('\n')) >= 0) {
      this.onSerial?.(`[${key}] ${buf.slice(0, k).replace(/\r$/, '')}\n`);
      buf = buf.slice(k + 1);
    }
    if (buf.length > 200) { this.onSerial?.(`[${key}] ${buf}\n`); buf = ''; }
    this.monitorBuf.set(key, buf);
  }

  flushMonitor() {
    for (const [key, buf] of this.monitorBuf) if (buf) this.onSerial?.(`[${key}] ${buf}\n`);
    this.monitorBuf.clear();
  }

  /** Send bytes out of a port: over the USB cable and along the wires to every RX pin they reach. */
  uartSend(p: UartPort, bytes: number[]) {
    if (!bytes.length) return;
    const src = p.sim as Simulator;
    let at = Math.max(src.t, p.txFree);
    const step = p.native ? 0.01 : byteMs(p.baud);
    const times = bytes.map(() => (at += step));
    p.txFree = at;
    src.lastTx = src.t;
    for (const q of this.peersOf(p)) {
      const bad = p.baud !== q.baud && !p.native && !q.native;
      if (bad) q.sim.warnOnce(`baud:${q.name}`, `${q.sim.label} ${q.name.startsWith('usb:') ? 'USB serial' : q.name} listens at ${q.baud} baud but ${src.label} sends at ${p.baud} baud, so the bytes arrive garbled. Use the same baud rate on both sides.`);
      bytes.forEach((b, i) => {
        if (times[i] < q.sim.bootUntil) return;   // lost while the receiver's bootloader runs
        q.pend.push({ at: times[i], b: bad ? garble(b, p.baud, q.baud) : b });
      });
      if (q.pend.length > 8192) q.pend.splice(0, q.pend.length - 8192);
    }
  }

  /** Ports that receive what `p` sends. USB links are looked up every time; wired links are cached per circuit. */
  peersOf(p: UartPort): UartPort[] {
    const out: UartPort[] = [];
    const all: Simulator[] = [this, ...this.companions];
    const src = p.sim as Simulator;
    // USB cable: the board's console and the Raspberry Pi port opened for it.
    if (p.console) {
      const host = src.usbHostPart();
      const hs = host && this.simForBoard(host.id);
      const q = hs?.ports.get(`usb:${src.board()!.id}`);
      if (q?.open) out.push(q);
    }
    if (p.usbDev) {
      const dev = this.simForBoard(p.usbDev);
      const q = dev?.ports.get('Serial');
      if (q?.open) out.push(q);
    }
    if (p.tx === null) return out;
    if (this.linkAt !== this.linkGen) { this.linkCache.clear(); this.linkAt = this.linkGen; }
    let wired = this.linkCache.get(p);
    if (!wired) {
      const every = all.flatMap((s) => [...s.ports.values()]);
      wired = every.filter((q) => q.open && q.rx !== null && wiredLink(this, p, q));
      crossedCheck(p, every);
      this.linkCache.set(p, wired);
    }
    for (const q of wired) if (!out.includes(q)) out.push(q);
    return out;
  }

  /** Open a serial device by path on a Raspberry Pi (pyserial, wiringSerial). Throws if it does not exist. */
  openDevice(path: string, baud: number, line?: number): UartPort {
    const me = this.board()!;
    const devs = usbDevices(this.store.state, me.id);
    const dev = devs.find((d) => d.path === path);
    if (dev) {
      const p = this.port(`usb:${dev.id}`);
      p.usbDev = dev.id;
      const mcuId = partDef(this.store.state.parts[dev.id].type).mcu!.id;
      p.devNative = nativeUsb(mcuId);
      p.baud = baud > 0 ? baud : 9600;
      p.open = true;
      p.clear();
      // pyserial raises DTR on open: an Uno / Nano / Mega / ESP32 resets and runs its bootloader first.
      const ds = this.simForBoard(dev.id);
      if (ds && resetsOnOpen(mcuId)) ds.reboot();
      return p;
    }
    if (['/dev/serial0', '/dev/ttyS0', '/dev/ttyAMA0'].includes(path)) return this.openPort('uart0', baud);
    const list = devs.map((d) => d.path);
    const hint = list.length ? ` (plugged in: ${list.join(', ')})` : ". No board is plugged into this Raspberry Pi's USB: select the Arduino and set Properties › USB cable to the Pi";
    throw new CodeError(`could not open port ${path}: [Errno 2] No such file or directory${hint}`, line || this.interp?.line || 1, 1, 'SerialException');
  }

  /** Arduino Stream object (Serial, Serial1 …, SoftwareSerial) on a port; blocking reads honour setTimeout(). */
  stream(name: string, pins?: { rx: number; tx: number }) {
    const sim = this;
    const P = () => sim.port(name);
    const out = (s: string) => {
      if (name === 'Serial') { sim.consoleOut(s); return; }
      const p = P();
      if (p.open) (sim.parent || sim).uartSend(p, bytesOf(s));
    };
    const fmt = (x: any, opt: any) => {
      if (x === undefined) return '';
      if (typeof x.v === 'string') return x.v;
      if (x.v && typeof x.v === 'object' && typeof x.v.__print === 'function') return x.v.__print();
      if (x.t === 'f') return formatNumber(x.v, 'f', undefined, opt?.v);
      return formatNumber(x.v, x.t, opt?.v);
    };
    // Wait (in simulated time) until test() is true or the stream timeout passes.
    const waitFor = function* (test: () => boolean) {
      const end = sim.t + P().timeout;
      while (!test() && sim.t < end) yield { delay: 1 };
    };
    const num = (x: any) => Number(x?.v ?? x ?? 0);
    const parseNum = function* (float: boolean) {
      const p = P();
      const ok = (c: number) => (c >= 48 && c <= 57) || c === 45 || (float && c === 46);
      // Skip what is not part of a number (waiting for it), then read digits until a non-digit or the timeout.
      for (;;) {
        yield* waitFor(() => p.available() > 0);
        if (!p.available()) return 0;
        if (ok(p.peek())) break;
        p.read();
      }
      let s = '';
      for (;;) {
        yield* waitFor(() => p.available() > 0);
        if (!p.available() || !ok(p.peek())) break;
        s += String.fromCharCode(p.read());
      }
      return float ? parseFloat(s) || 0 : parseInt(s, 10) || 0;
    };
    return {
      begin(baud: any, config?: any, rx?: any, tx?: any) {
        const r = rx !== undefined ? num(rx) : pins?.rx, t = tx !== undefined ? num(tx) : pins?.tx;
        sim.openPort(name, num(baud) || 9600, r ?? null, t ?? null);
      },
      end() { P().open = false; },
      flush() {}, listen() { return 1; }, isListening() { return 1; },
      overflow() { const p = P(); const o = p.overflow; p.overflow = false; return o ? 1 : 0; },
      setTimeout(ms: any) { P().timeout = num(ms); },
      print: (x: any, opt: any) => { const s = fmt(x, opt); out(s); return s.length; },
      println: (x: any, opt: any) => { const s = `${fmt(x, opt)}\r\n`; out(s); return s.length; },
      write: (x: any, len: any) => {
        if (x?.t === 'a') { const d = (x.v.value as number[]).slice(0, len !== undefined ? num(len) : undefined); out(textOf(d.map((b) => Number(b) & 0xff))); return d.length; }
        const s = typeof x?.v === 'string' ? x.v : String.fromCharCode(num(x) & 0xff);
        out(s);
        return s.length;
      },
      available: () => P().available(),
      availableForWrite: () => 63,
      read: () => P().read(),
      peek: () => P().peek(),
      readString: function* () {
        const p = P();
        let s = '';
        for (;;) { yield* waitFor(() => p.available() > 0); if (!p.available()) break; s += String.fromCharCode(p.read()); }
        return s;
      },
      readStringUntil: function* (c: any) {
        const p = P(), stop = num(c);
        let s = '';
        for (;;) {
          yield* waitFor(() => p.available() > 0);
          if (!p.available()) break;
          const b = p.read();
          if (b === stop) break;
          s += String.fromCharCode(b);
        }
        return s;
      },
      readBytes: function* (buf: any, len: any) {
        const p = P(), n = num(len), data = buf?.v?.value as any[];
        let k = 0;
        while (k < n) { yield* waitFor(() => p.available() > 0); if (!p.available()) break; const b = p.read(); if (data) data[k] = b; k++; }
        return k;
      },
      readBytesUntil: function* (c: any, buf: any, len: any) {
        const p = P(), stop = num(c), n = num(len), data = buf?.v?.value as any[];
        let k = 0;
        while (k < n) { yield* waitFor(() => p.available() > 0); if (!p.available()) break; const b = p.read(); if (b === stop) break; if (data) data[k] = b; k++; }
        return k;
      },
      find: function* (target: any) {
        const p = P(), want = String(target?.v ?? '');
        let got = '';
        for (;;) { yield* waitFor(() => p.available() > 0); if (!p.available()) return 0; got += String.fromCharCode(p.read()); if (got.endsWith(want)) return 1; }
      },
      parseInt: () => parseNum(false),
      parseFloat: () => parseNum(true),
    };
  }

  // ---------- visuals & sound ----------
  updateVisuals() {
    const r = this.solve();
    const { parts } = this.store.state;
    const byPart = new Map();
    r.circ.owners.forEach((o, i) => {
      if (!byPart.has(o.part)) byPart.set(o.part, []);
      byPart.get(o.part).push(i);
      if (o.role.startsWith('pin') && r.peak[i] > PIN_ABS_MAX) {
        const prof = partDef(parts[o.part]?.type)?.mcu?.byGpio.get(Number(o.role.slice(3)));
        this.warnOnce(`over${o.role}`, `${prof?.net ?? o.role} is driving ${(r.peak[i] * 1000).toFixed(0)} mA. The limit is about 40 mA per pin; a real board could be damaged.`);
      }
    });
    const wantSound = new Map();
    const board = this.topo().board;
    for (const p of Object.values(parts)) {
      const g = this.view.partGroup(p.id);
      if (!g) continue;
      const def = partDef(p.type);
      if (def.mcu) { const s = p.id === board?.id ? this : this.simForBoard(p.id); (s || this).boardVisual(p, def, g, !!s); continue; }
      if (!def.visual) continue;
      const idx = byPart.get(p.id) || [];
      // Filled in below with the drawing / sound helpers.
      const ctx = this.ctxFor(p, r) as VisualCtx;
      ctx.current = (role) => { const i = idx.find((k: number) => r.circ.owners[k].role === role); return i === undefined ? 0 : r.currents[i]; };
      ctx.peak = (role: string) => { const i = idx.find((k: number) => r.circ.owners[k].role === role); return i === undefined ? 0 : r.peak[i]; };
      ctx.dt = this.lastDt || 16;
      ctx.warn = (key: string, msg: string) => this.warnOnce(`${p.id}:${key}`, msg);
      ctx.sound = (freq: number, opts: any) => { if (freq) wantSound.set(p.id, { freq, ...opts }); };
      ctx.toneOnNet = (net: number | undefined) => {
        const pin = this.driverOn(net)?.pin;
        if (pin?.tone) return pin.tone.freq;
        // A PWM signal at an audible frequency (Python PWM / RPi.GPIO.PWM) also sounds on a passive buzzer.
        const pf = pin?.pwmFreq ?? 0;
        if (pin?.pwm !== null && pin?.pwm !== undefined && pf >= 20 && pf <= 20000) return pf;
        return 0;
      };
      ctx.name = displayName(p);
      // A sounder plays only when current really flows through it (role above minA). A tone on its pin with no
      // return path (− leg not joined to the board's GND) stays silent, as on a real bench, and says why.
      ctx.sounder = (pos: any, role: string, minA: any, fallback: any, opts: any, neg = '-') => {
        // The tone straight from a pin, or traced through a series resistor / a switching transistor on
        // either side (high-side on +, low-side on −).
        const traced = (id: string) => { try { return netSignal(this, ctx.n(id))?.freq || 0; } catch { return 0; } };
        const f = ctx.toneOnNet(ctx.n(pos)) || traced(pos) || traced(neg);
        if (Math.abs(ctx.current(role)) > minA) { if (f || fallback) ctx.sound(f || fallback, opts); return; }
        // Driven by a pin (a tone, or digitalWrite HIGH) but no current: the − side is not connected to GND.
        const pin = this.driverOn(ctx.n(pos))?.pin;
        if (f || (pin?.mode === 1 && pin.out === 1)) ctx.warn('noreturn', `${ctx.name}: its pin drives it but no current flows through it, so it is silent. Connect its − side to the board's GND (a separate supply such as an MB102 needs its GND joined to the board's GND).`);
      };
      ctx.click = () => this.click();
      def.visual(ctx, g);
    }
    this.applySound(wantSound);
    // Current flow along the wires: re-split the currents ~8 times a second, animate every frame.
    if (this.running && this.view.updateFlow) {
      const now = performance.now();
      let currents = null;
      if (!this.flowAt || now - this.flowAt > 120 || this.flowDirty) { this.flowAt = now; this.flowDirty = false; try { currents = wireCurrents(this); } catch { currents = new Map(); } }
      this.view.updateFlow(currents, this.lastDt || 16);
    }
  }

  boardVisual(p: PartInstance, def: PartDef, g: any, active: boolean) {
    const L = def.boardLeds || {};
    const set = (name: string | undefined, b: number) => name && def.setLed?.(g, name, b);
    set(L.power, (this.parent || this).running ? 1 : 0);
    if (!active) return;
    const mcu = def.mcu!;
    const pin = this.pins.get(mcu.ledBuiltin);
    let b = 0;
    if (this.running && pin?.mode === 1) b = pin.pwm !== null ? pin.pwm / 255 : pin.out;
    if (mcu.ledActiveLow && this.running && pin?.mode === 1) b = 1 - b;
    set(L.builtin, b);
    set(L.tx, this.running && this.t - this.lastTx < 40 ? 1 : 0);
  }

  warnOnce(key: string, msg: string) {
    if (this.parent) { const b = this.fixedBoard!; this.parent.warnOnce(key.startsWith(`${b}:`) ? key : `${b}:${key}`, msg.includes(this.label) ? msg : `${this.label}: ${msg}`); return; }
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.toast?.(msg, 'warn');
    // Kept for the circuit assistant panel until the circuit changes or the next run.
    const partId = /^([^:]+):/.exec(key)?.[1];
    (this.messages ||= new Map()).set(key, { key, msg, partId: partId && this.store.state.parts[partId] ? partId : null });
    this.onMessage?.();
  }

  clearVisuals() {
    this.view.clearFlow?.();
    for (const p of Object.values(this.store.state.parts)) {
      const g = this.view.partGroup(p.id);
      if (!g) continue;
      const def = partDef(p.type);
      if (def.mcu) { for (const n of Object.values(def.boardLeds || {})) def.setLed?.(g, n, 0); continue; }
      def.reset?.(g, p.props);
    }
  }

  /** Live readings for tooltips while running. */
  partInfo(partId: string) {
    if (!this.running) return [];
    const r = this.solve();
    const p = this.store.state.parts[partId];
    const def = p && partDef(p.type);
    const mA = (i: number) => `${(Math.abs(i) * 1000).toFixed(Math.abs(i) < 0.01 ? 2 : 1)} mA`;
    const vOf = (node: any) => (node === GROUND ? 0 : r.v[node] ?? 0);
    const lines: string[] = [];
    r.circ.owners.forEach((o, i) => {
      if (o.part !== partId || o.role.startsWith('pin') || o.role.startsWith('pullup')) return;
      // Instruments and timers summarise themselves; their internal elements are not readings.
      if (def?.category === 'Instruments' || def?.afterStep) return;
      const el = r.circ.elements[i];
      const dv = Math.abs(vOf(el.a) - vOf(el.b));
      const label = def?.roleLabels?.[o.role] ?? (o.role.startsWith('supply:') ? `${o.role.slice(7)} supply` : o.role);
      if (el.type === 'D') lines.push(`${label}: ${mA(Math.max(0, r.currents[i]))} at ${dv.toFixed(2)} V`);
      else if (el.type === 'V') lines.push(`${label}: ${(vOf(el.a) - vOf(el.b)).toFixed(2)} V, ${mA(r.currents[i])}`);
      else if (el.type === 'R' && el.r < 1e8) lines.push(`${label}: ${dv.toFixed(2)} V, ${mA(r.currents[i])}`);
    });
    const ctx = this.ctxFor(p, r) as VisualCtx;   // info() only reads readings
    const idx = r.circ.owners.map((o, i) => (o.part === partId ? i : -1)).filter((i) => i >= 0);
    ctx.current = (role) => { const i = idx.find((k) => r.circ.owners[k].role === role); return i === undefined ? 0 : r.currents[i]; };
    const extra = def?.info?.(ctx);
    // The part's own summary (angle, temperature, count …) comes first; then the electrical readings.
    if (extra) lines.unshift(...([] as string[]).concat(extra));
    return lines.slice(0, 6);
  }

  applySound(want: Map<string, { freq: number; type?: OscillatorType; volume?: number }>) {
    for (const [id, s] of this.sounds) if (!want.has(id)) { this.stopSound(id, s); }
    if (!want.size) return;
    try {
      this.audioCtx ||= new (window.AudioContext || webkitAudio())();
      const ctx = this.audioCtx;
      if (ctx.state === 'suspended') ctx.resume();
      for (const [id, w] of want) {
        let s = this.sounds.get(id);
        if (!s) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = w.type || 'square';
          gain.gain.value = 0;
          osc.connect(gain).connect(ctx.destination);
          osc.start();
          s = { osc, gain };
          this.sounds.set(id, s);
        }
        s.osc.frequency.setTargetAtTime(w.freq, ctx.currentTime, 0.005);
        s.gain.gain.setTargetAtTime((w.volume ?? 1) * 0.1, ctx.currentTime, 0.005);
      }
    } catch { /* audio unavailable */ }
  }

  /** Short mechanical click (relay contacts). */
  click() {
    try {
      this.audioCtx ||= new (window.AudioContext || webkitAudio())();
      const ctx = this.audioCtx;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.012), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (d.length / 5)) * 0.5;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
    } catch { /* audio unavailable */ }
  }

  /**
   * Create / wake the audio output. Browsers only let a page start sound from a user gesture, so this runs
   * on the Run click (and on any later click or key while running); a context left "suspended" stays silent.
   */
  unlockAudio() {
    try {
      this.audioCtx ||= new (window.AudioContext || webkitAudio())();
      if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
    } catch { /* audio unavailable */ }
  }

  stopSound(id: string, s: any) {
    try { s.osc.stop(); s.osc.disconnect(); } catch { /* already stopped */ }
    this.sounds.delete(id);
  }

  stopAllSound() {
    for (const [id, s] of this.sounds) this.stopSound(id, s);
    for (const st of this.loops?.values() || []) { st.stop?.(); try { st.gain.disconnect(); } catch { /* gone */ } }
    this.loops?.clear();
    for (const st of this.state.values()) st.audio?.pause?.();
  }
}
