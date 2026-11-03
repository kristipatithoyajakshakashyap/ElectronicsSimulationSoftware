// Serial ports (UARTs) of the boards and the links between boards.
//
// Every board that runs a program has ports: its USB serial (the "console": Serial on Arduino, the REPL /
// print() on MicroPython), hardware UARTs on pins (Serial1, UART(1), /dev/serial0 …), SoftwareSerial, and on a
// Raspberry Pi the USB serial devices of the boards plugged into it (/dev/ttyACM0, /dev/ttyUSB0).
//
// Bytes travel like on real hardware:
//   - USB cable: a board whose "USB cable" goes to a Raspberry Pi shows up there as /dev/ttyACM0 (boards with a
//     16U2 / native USB) or /dev/ttyUSB0 (CH340 / CP2102 USB-serial chips). Opening the port resets an Uno /
//     Nano / Mega / ESP32 (DTR), exactly why Pi code waits ~2 s after serial.Serial(...).
//   - Wires: a TX pin reaches an RX pin only when the circuit really carries the signal there. The link is found
//     by driving TX high and low and solving the circuit, so series resistors, voltage dividers and level
//     shifters work, while a missing common GND, TX wired to TX or an unpowered board do not.
//   - Each byte takes 10 bit times (8N1) at the sender's baud rate; a receiver at another baud rate gets
//     garbage; receive buffers overflow (64 bytes on an AVR Arduino) when the program reads too slowly.
import { partDef } from '../parts/registry.ts';
import { nodeKey } from '../circuit/netlist.ts';

export interface UartPins { tx: number | null; rx: number | null }

/** Default pins (GPIO numbers of the MCU profile) of a hardware serial port, or null if the board has no such port. */
export function uartPins(mcuId: string, name: string): UartPins | null {
  const avr328 = /^atmega(328p|168|8)/.test(mcuId);
  const T: Record<string, UartPins> = {};
  if (avr328) T.Serial = { tx: 1, rx: 0 };
  else if (mcuId === 'atmega2560') Object.assign(T, { Serial: { tx: 1, rx: 0 }, Serial1: { tx: 18, rx: 19 }, Serial2: { tx: 16, rx: 17 }, Serial3: { tx: 14, rx: 15 } });
  else if (/^(atmega32u4|atmega4809|ra4m1|samd21|samd51|nrf528)/.test(mcuId)) T.Serial1 = { tx: 1, rx: 0 };
  else if (mcuId === 'esp32') Object.assign(T, { Serial: { tx: 1, rx: 3 }, Serial1: { tx: 10, rx: 9 }, Serial2: { tx: 17, rx: 16 }, UART0: { tx: 1, rx: 3 }, UART1: { tx: 10, rx: 9 }, UART2: { tx: 17, rx: 16 } });
  else if (/^esp32/.test(mcuId)) Object.assign(T, { Serial1: { tx: 17, rx: 18 }, UART1: { tx: 17, rx: 18 } });
  else if (mcuId === 'esp8266') Object.assign(T, { Serial: { tx: 1, rx: 3 }, UART0: { tx: 1, rx: 3 } });
  else if (/^rp2/.test(mcuId)) Object.assign(T, { Serial1: { tx: 0, rx: 1 }, Serial2: { tx: 4, rx: 5 }, UART0: { tx: 0, rx: 1 }, UART1: { tx: 4, rx: 5 } });
  else if (mcuId === 'bcm2711') T.uart0 = { tx: 14, rx: 15 };
  else if (/^stm32/.test(mcuId)) Object.assign(T, { Serial1: { tx: 9, rx: 10 }, UART1: { tx: 9, rx: 10 } });
  return T[name] || null;
}

/** Hardware serial objects a C++ program on this MCU can use besides Serial. */
export function extraSerials(mcuId: string) {
  return ['Serial1', 'Serial2', 'Serial3'].filter((n) => uartPins(mcuId, n));
}

/** The USB serial of these boards is the MCU's own USB: no baud rate, no reset when a host opens the port. */
export const nativeUsb = (mcuId: string) => /^(atmega32u4|rp2|samd|ra4m1|nrf52|esp32s3|esp32c3|esp32s2|imxrt|mk|stm32h7)/.test(mcuId);
/** Boards an open from the USB host restarts (DTR → reset, like the Arduino IDE upload / pyserial open). */
export const resetsOnOpen = (mcuId: string) => /^(atmega328p|atmega168|atmega2560|esp32$|esp8266)/.test(mcuId);
/** USB-serial chips that enumerate as /dev/ttyUSB* (CH340 / CP2102); the rest are /dev/ttyACM*. */
const usbSerialChip = (mcuId: string, type: string) => /nano|nodemcu|esp32|wemos|d1/.test(type) || /^(esp32$|esp8266|atmega328p_nano)/.test(mcuId);

/** Time on the wire of one byte (start + 8 data + stop bits), ms. */
export const byteMs = (baud: number) => 10000 / Math.max(300, baud || 9600);

/** What a receiver at the wrong baud rate makes of a byte: framing errors, mostly high / odd characters. */
export function garble(b: number, sent: number, heard: number) {
  const r = heard / sent;
  return (Math.round(((b ^ 0x55) * r * 7 + 0x80) ) & 0xff) | (r > 1 ? 0x80 : 0);
}

export class UartPort {
  sim: any;
  name: string;
  baud = 9600;
  tx: number | null = null;
  rx: number | null = null;
  /** The board's USB serial (Serial Monitor or USB cable): its receive buffer is sim.serialIn. */
  console: boolean;
  /** A Raspberry Pi port that is the USB device of this board id. */
  usbDev: string | null = null;
  open = false;
  /** Read timeout, ms (Arduino Stream.setTimeout, pyserial timeout). */
  timeout = 1000;
  cap: number;
  /** Bytes still on the wire: delivered into the buffer when their stop bit arrives. */
  pend: { at: number; b: number }[] = [];
  own: number[] = [];
  txFree = 0;
  overflow = false;
  constructor(sim: any, name: string, console = false) {
    this.sim = sim;
    this.name = name;
    this.console = console;
    const id = sim.mcu?.id || '';
    this.cap = /^(atmega|attiny|at90)/.test(id) ? 64 : id === 'bcm2711' ? 4096 : 256;
  }
  get buf(): number[] { return this.console ? this.sim.serialIn : this.own; }
  get native() { return this.usbDev ? this.devNative : this.console && (nativeUsb(this.sim.mcu?.id || '') || this.sim.langAtStart === 'python'); }
  devNative = false;
  pump() {
    const t = this.sim.t, buf = this.buf;
    while (this.pend.length && this.pend[0].at <= t + 1e-9) {
      const { b } = this.pend.shift()!;
      if (buf.length >= this.cap) { this.overflow = true; continue; }
      buf.push(b);
    }
  }
  available() { this.pump(); return this.buf.length; }
  read() { this.pump(); return this.buf.length ? this.buf.shift()! : -1; }
  peek() { this.pump(); return this.buf.length ? this.buf[0] : -1; }
  clear() { this.pend.length = 0; this.buf.length = 0; }
}

export const bytesOf = (s: string) => Array.from(s, (c) => c.charCodeAt(0) & 0xff);
export const textOf = (b: number[]) => String.fromCharCode(...b);

/** Ground net of a board (its power.gnd pin). */
function gndNet(sim: any): number | null {
  const b = sim.board();
  const def = b && partDef(b.type);
  if (!def?.power) return null;
  return sim.world.netlist.netOf.get(nodeKey(b.id, def.power.gnd)) ?? null;
}

/** Boards joined by a USB cable share GND through the cable. */
export function usbLinked(a: any, b: any) {
  const pa = a.board(), pb = b.board();
  return !!pa && !!pb && (pa.props?.usbTo === pb.id || pb.props?.usbTo === pa.id);
}

/** Raspberry Pi device paths of the boards plugged into its USB ports (in the order they were placed). */
export function usbDevices(state: any, hostId: string) {
  const out: { id: string; path: string }[] = [];
  let acm = 0, usb = 0;
  const ids = Object.keys(state.parts).filter((id) => state.parts[id].props?.usbTo === hostId && partDef(state.parts[id].type).mcu);
  ids.sort((a, b) => (parseInt(a.replace(/\D/g, ''), 10) || 0) - (parseInt(b.replace(/\D/g, ''), 10) || 0));
  for (const id of ids) {
    const p = state.parts[id];
    const chip = usbSerialChip(partDef(p.type).mcu!.id, p.type);
    out.push({ id, path: chip ? `/dev/ttyUSB${usb++}` : `/dev/ttyACM${acm++}` });
  }
  return out;
}

/**
 * Does `p`'s TX reach `q`'s RX through the circuit? Drives TX high, then low, solves, and checks the voltage at
 * the RX pin against the receiver's logic thresholds. Warns about 5 V into a 3.3 V pin and a missing GND.
 */
export function wiredLink(root: any, p: UartPort, q: UartPort): boolean {
  const a = p.sim, b = q.sim;
  if (p.tx === null || q.rx === null) return false;
  const txNet = a.topo().gpioNet.get(p.tx), rxNet = b.topo().gpioNet.get(q.rx);
  if (txNet === undefined || rxNet === undefined) return false;
  const ga = gndNet(a), gb = gndNet(b);
  const common = a === b || (ga !== null && ga === gb) || usbLinked(a, b);
  if (!common) {
    if (txNet === rxNet) b.warnOnce(`uartgnd${q.rx}`, `${a.label} TX is wired to ${b.label} RX, but the two boards have no common GND, so no data gets through. Join a GND pin of one board to a GND pin of the other.`);
    return false;
  }
  const pin = a.pins.get(p.tx);
  if (!pin || pin.mode !== 1) return false;
  const saved = { out: pin.out, pwm: pin.pwm, tone: pin.tone, servo: pin.servo };
  const measure = (lvl: number) => {
    pin.out = lvl; pin.pwm = null; pin.tone = null; pin.servo = null;
    let r = root.solveOnce(root.result);
    r = root.solveOnce(r);
    return r.voltOfNet(rxNet) - r.voltOfNet(gb);
  };
  let hi = 0, lo = 0;
  try { hi = measure(1); lo = measure(0); } finally { Object.assign(pin, saved); root.dirty = true; }
  const vcc = b.mcu.vcc;
  const linked = hi >= 0.6 * vcc && lo <= 0.3 * vcc;
  if (linked && hi > vcc + 0.6) {
    b.warnOnce(`uart5v${q.rx}`, `${b.label} ${b.mcu.byGpio.get(q.rx)?.net ?? 'RX'} gets ${hi.toFixed(1)} V from ${a.label} TX, but its pins are ${vcc} V only — this can damage a real ${b.mcu.name}. Put a level shifter or a voltage divider (1 kΩ from TX, 2 kΩ to GND) in between.`);
  }
  return linked;
}

/** TX joined straight to another board's TX: the most common serial wiring mistake. */
export function crossedCheck(p: UartPort, others: UartPort[]) {
  if (p.tx === null) return;
  const net = p.sim.topo().gpioNet.get(p.tx);
  if (net === undefined) return;
  for (const q of others) {
    if (q === p || q.tx === null || !q.open) continue;
    if (q.sim.topo().gpioNet.get(q.tx) === net) {
      p.sim.warnOnce(`uarttx${p.tx}`, `${p.sim.label} TX is wired to ${q.sim.label} TX. Serial lines cross over: TX → RX and RX → TX (plus a common GND).`);
    }
  }
}
