// Circuit assistant: plain-language errors, warnings and wiring suggestions from the wiring alone (before any
// simulation). Every message names the exact part leg, the breadboard hole and the board pin to use, and gives
// numbered steps to fix it. Pure: works on world.circuitDescription() output.
//
// Check: { key, level: 'error'|'warning'|'suggestion', title, detail, steps: string[], fix, partId?, pins? }
//   pins: things to highlight on the bench: { part, pin } or { part: boardId, net: 'D9' } (a board pin by name).

const GROUND = ['GND', 'BAT−'];
const SUPPLY = ['5V', '3V3', 'VIN', '+9V', '+6V', '+3V7', 'VBUS', 'VSYS', 'PWR+'];
// Two/three-terminal parts whose individual legs are checked for shorts and open connections.
const SIMPLE = new Set(['resistor', 'led', 'buzzer', 'buzzer-passive', 'ldr', 'pushbutton', 'potentiometer', 'diode-1n4007', 'diode-zener', 'diode',
  'cap-ceramic', 'cap-electrolytic', 'thermistor-ntc', 'switch-tilt', 'switch-reed', 'switch-slide', 'led-rgb', 'piezo-disc']);
const PIN_LABELS: Record<string, Record<string, string>> = {
  led: { A: 'anode (+, long leg)', K: 'cathode (−, short leg, flat side)' },
  buzzer: { '+': '+ leg (longer leg)', '-': '− leg' },
  'buzzer-passive': { '+': '+ leg', '-': '− leg' },
  'cap-electrolytic': { '+': '+ leg (long leg)', '-': '− leg (striped side)' },
  potentiometer: { 1: 'pin 1 (left)', W: 'wiper (middle pin)', 3: 'pin 3 (right)' },
  pushbutton: { '1a': 'left side', '2a': 'right side' },
};
// Pins that belong together (tied inside the part) and should be checked as one side.
const SIDES: Record<string, string[][]> = { pushbutton: [['1a', '1b'], ['2a', '2b']] };
// Loads that need far more current than a GPIO pin can give (≈ 20 mA, 40 mA absolute max).
import type { CircuitDescription, Check } from '../types.ts';

/** A part as the checks see it (wired parts, and modules not connected yet). */
type CPart = { id: string; type: string; name: string; props?: Record<string, any>; pins: Record<string, number>; holes?: Record<string, string>; supply?: string; category?: string; pinLabels?: Record<string, string> };
/** Something to ring on the bench: a part's pin, or a board pin by net name. */
type Hl = { part: string; pin: string } | { part: string; net: string } | null;
type Role = 'gnd' | 'vcc' | 'sda' | 'scl' | 'sck' | 'mosi' | 'miso' | 'ss' | 'tx' | 'rx' | 'skip' | 'adc' | 'pwm' | 'digital' | 'status' | 'speaker' | 'load' | 'mpower';
type PickKind = 'adc' | 'pwm' | 'input' | 'digital';
type NewCheck = Omit<Check, 'steps' | 'pins'> & { steps?: string[]; pins?: Hl[] };

const HEAVY = /^(dc-motor|tt-motor|motor-|gear-motor|solenoid|speaker-8ohm|speaker|vibration-motor-bare|coin-vibration|fan-|pump-|linear-actuator|lamp-|bulb)/;

export function runChecks(desc: CircuitDescription): Check[] {
  const out: Check[] = [];
  const B = desc.board || null;
  const boardName = B ? B.name.replace(/\s*\(.*\)$/, '') : 'the board';
  const supplyPin = B?.vcc === 3.3 ? '3V3' : '5V';
  const supplyV = B?.vcc ?? 5;
  const net = new Map(desc.nets.map((n) => [n.id, n]));
  const names = (id: number): string[] => net.get(id)?.named || [];
  const has = (id: number, list: string[]) => names(id).some((n) => list.includes(n));
  const isGpioName = (n: string) => (B?.io ? !!B.io[n] : /^(D\d+|A\d+|GPIO\d+|GP\d+)$/.test(n));
  const gpioOn = (id: number) => names(id).filter(isGpioName);
  const byId = new Map<string, CPart>(desc.parts.map((p) => [p.id, p]));

  // Part pins on each net (from the parts themselves, so it also works without net.members).
  const members = new Map<number, { part: string; pin: string }[]>();
  for (const p of desc.parts) for (const [pin, id] of Object.entries(p.pins)) {
    if (id === undefined || id === null) continue;
    if (!members.has(id)) members.set(id, []);
    members.get(id)!.push({ part: p.id, pin });
  }
  const others = (id: number, partId: string | null) => (members.get(id) || []).filter((m) => m.part !== partId);
  const live = (id: number) => names(id).length > 0 || others(id, null).length > 1 || (net.get(id)?.wires || 0) > 0;

  // ---- board pins: which are free, and a picker that never suggests the same pin twice
  const used = new Set<string>();
  for (const n of desc.nets) if (n.named.length && ((members.get(n.id) || []).length || (n.wires || 0) > 0 || n.devices > 1)) for (const x of n.named) used.add(x);
  const reserved = new Set(['D0', 'D1', 'RX', 'TX', 'GPIO0', 'GPIO1', 'GPIO3', 'GPIO6', 'GPIO7', 'GPIO8', 'GPIO9', 'GPIO10', 'GPIO11']);
  const pick = (kind: PickKind): string | null => {
    if (!B?.io) return kind === 'adc' ? 'A0' : kind === 'pwm' ? 'D9' : 'D2';
    const io = Object.entries(B.io);
    type IoEntry = [string, { pwm: boolean; adc: boolean; out: boolean; note?: string }];
    const ok = ([n, c]: IoEntry) => !used.has(n) && !reserved.has(n) && !/SDA|SCL|TX|RX/.test(c.note || '') && (B.i2c ? n !== B.i2c.sda && n !== B.i2c.scl : true);
    const order = ({
      adc: io.filter(([, c]) => c.adc),
      pwm: io.filter(([, c]) => c.pwm && c.out),
      input: [...io.filter(([n, c]) => !c.adc && c.out), ...io.filter(([, c]) => c.adc)],
      // Digital pins in plain order (D2, D3, D4 …) so a wiring list is easy to follow; analog pins last.
      digital: [...io.filter(([, c]) => !c.adc && c.out), ...io.filter(([, c]) => c.adc && c.out)],
    } as Record<PickKind, IoEntry[]>)[kind] || io;
    const hit = order.find(ok);
    if (!hit) return null;
    used.add(hit[0]);
    return hit[0];
  };
  const pinRef = (n: string | null | undefined) => (!n ? 'a free pin' : B ? `${boardName} pin ${n}` : `pin ${n}`);
  const boardPin = (n: string | null | undefined): Hl => (B && n ? { part: B.id, net: n } : null);

  // ---- wording helpers
  const legName = (p: CPart, pin: string): string => {
    if (PIN_LABELS[p.type]?.[pin]) return PIN_LABELS[p.type][pin];
    const label = (p.pinLabels?.[pin] || '').trim();
    if (!label || label.toUpperCase() === pin.toUpperCase()) return `${pin} pin`;
    if (label.toUpperCase().startsWith(pin.toUpperCase())) return `${label} pin`;
    return `${pin} pin (${label})`;
  };
  /** Short name for steps: the part number when the name has one ("HC-SR04", "nRF24L01+"), else the name. */
  const shortName = (p: CPart) => (/\b([A-Za-z]{1,6}-?[A-Za-z]*\d[\w+.-]*)/.exec(p.name.replace(/\(.*?\)/g, ''))?.[1] || p.name);
  const hole = (p: CPart, pin: string) => {
    const h = p.holes?.[pin];
    if (!h) return '';
    const m = /^(?:U\d+\.)?([a-j])(\d+)$/.exec(h);
    if (m) return ` (breadboard column ${m[2]}, hole ${m[1]}${m[2]})`;
    if (/^[tb][pn]\d+$/.test(h)) return ` (${h[1] === 'p' ? '+' : '−'} rail)`;
    return ` (hole ${h})`;
  };
  const where = (p: CPart, pin: string) => `the ${shortName(p)}'s ${legName(p, pin)}${hole(p, pin)}`;
  const nameOf = (p: { name: string }) => cap(p.name);
  const add = (c: NewCheck) => { const steps = c.steps || []; out.push({ ...c, steps, fix: c.fix || steps.join(' '), pins: c.pins?.filter((x): x is NonNullable<Hl> => !!x) }); };

  // ---- role of a module pin, from its id / label
  /** Motor drivers (L298N, L293D, TB6612, DRV8833, ULN2003 …): their outputs drive a motor, not the board. */
  const isDriver = (p: CPart) => /l298|l293|tb6612|drv88|uln2003|motor-driver|motor-shield|bts7960|mx1508/i.test(p.type) || /motor driver/i.test(p.name);
  const role = (p: CPart, pin: string): Role => {
    const id = pin.toUpperCase(), label = (p.pinLabels?.[pin] || '').toLowerCase();
    if (isDriver(p)) {
      if (/^(OUT\d|OUT[AB]\d?|[AB]O?\d|MOTOR[AB]?\d?|M[AB]?\d)$/.test(id) || /motor (a|b|output)|to the motor/.test(label)) return 'load';
      if (/^(12V|VMOT|VM|VS|VIN|\+12V|VCC_?M|V_?MOTOR)$/.test(id) || /motor supply|motor power/.test(label)) return 'mpower';
      // The L298N's 5V pin is an output of its own regulator while the 5V jumper is fitted.
      if (id === '5V' && p.props?.jumper5v) return 'skip';
      // ENA / ENB are tied high by their jumpers (full speed) unless the jumper is removed for PWM speed.
      if ((id === 'ENA' && p.props?.jumperA) || (id === 'ENB' && p.props?.jumperB)) return 'skip';
      if (/^EN[AB]?$/.test(id)) return 'pwm';
    }
    if (/^(GND\d*|VSS|AGND|DGND|-|BAT-|V-|K?GND|G)$/.test(id) || /^ground/.test(label)) return 'gnd';
    if (/^(VCC\d*|VDD|VIN|5V|3V3|3\.3V|\+|V\+|VS|PWR|VBUS|\+5V)$/.test(id) || /supply|power \(/.test(label)) return 'vcc';
    if (/^(SDA|SDI\/SDA)$/.test(id)) return 'sda';
    if (/^(SCL|SCK\/SCL)$/.test(id)) return 'scl';
    const spi = Object.keys(p.pinLabels || p.pins || {}).some((k) => /^(MOSI|MISO|SDO|SDI|DIN)$/i.test(k));
    if (spi && /^(SCK|SCLK|CLK)$/.test(id)) return 'sck';
    if (spi && /^(MOSI|SDI|DIN)$/.test(id)) return 'mosi';
    if (spi && /^(MISO|SDO|DOUT)$/.test(id)) return 'miso';
    if (spi && /^(CS|CSN|SS|NSS)$/.test(id)) return 'ss';
    if (spi && /^(IRQ|INT\d?)$/.test(id)) return 'skip';
    if (/^(SP\+|SP-|SP−|SPK\+?|SPK-|SPK−|SPEAKER[+-]?|SPEAKER\s?[12])$/.test(id) || /^speaker/.test(label)) return 'speaker';
    if (/^(BUSY|READY|RDY|INT|ALERT|ALRT|DONE|STAT|STATUS|ECHO|DO|D0|DOUT)$/.test(id)) return 'status';
    if (/^(TXD?|TX0)$/.test(id)) return 'tx';
    if (/^(RXD?|RX0)$/.test(id)) return 'rx';
    if (/^(NC|N\/C)$/.test(id) || /not connected|optional|leave/.test(label)) return 'skip';
    if (/analog|^ao$|aout/.test(id.toLowerCase() + ' ' + label) || (/^(OUT|SIG|S|W|VRX|VRY|VO)$/.test(id) && /sensor|potentiometer|joystick|ldr|light|sound|gas|moisture|flex|force/i.test(p.name + ' ' + p.type))) return 'adc';
    if (/servo|esc/.test(p.type) && /^(SIG|PWM|S|IN)$/.test(id)) return 'pwm';
    return 'digital';
  };
  /** One wiring step for a module pin, with the board pin it should go to (null if nothing sensible). */
  const wireStep = (p: CPart, pin: string, hl: Hl[]): string | null => {
    const r = role(p, pin);
    if (r === 'skip') return null;
    if (r === 'gnd') { hl.push(boardPin('GND')); return `Wire ${where(p, pin)} to a GND pin on the ${boardName}.`; }
    if (r === 'vcc') {
      const v = moduleVoltage(p);
      const to = v === 3.3 && B?.io && Object.keys(B.io).length ? '3V3' : v === 3.3 ? '3V3' : supplyPin;
      hl.push(boardPin(to));
      return `Wire ${where(p, pin)} to the ${boardName}'s ${to} pin.`;
    }
    if (['sck', 'mosi', 'miso', 'ss'].includes(r)) {
      const bus = SPI_PINS[B?.mcu ?? ''];
      let to: string | null | undefined = bus?.[r as 'sck' | 'mosi' | 'miso' | 'ss'];
      if (to && r === 'ss' && used.has(to)) to = null;
      to ||= pick('digital');
      if (!to) return null;
      used.add(to);
      hl.push(boardPin(to));
      return `Wire ${where(p, pin)} to ${pinRef(to)} (${r === 'ss' ? 'chip select' : `hardware SPI ${r.toUpperCase()}`}).`;
    }
    if (r === 'load') {
      const ch = /[34]$|B/.test(pin.toUpperCase()) && !/^OUT[12]$/i.test(pin) ? 'B' : 'A';
      const motor = desc.parts.find((q) => q.id !== p.id && /motor/.test(q.type) && !isDriver(q));
      if (motor) hl.push({ part: motor.id, pin: Object.keys(motor.pins || {})[/[24]$/.test(pin) ? 1 : 0] });
      return `Connect ${where(p, pin)} to a terminal of motor ${ch} (${motor ? `the ${motor.name}` : 'add a DC / TT gear motor from Motors'}), not to the ${boardName}.`;
    }
    if (r === 'mpower') {
      const bat = desc.parts.find((q) => q.category === 'Power' && q.id !== p.id);
      if (bat) hl.push({ part: bat.id, pin: Object.keys(bat.pins || {}).find((k) => /\+|pos|vout|v\+|out/i.test(k)) || Object.keys(bat.pins || {})[0] });
      return `Wire ${where(p, pin)} to the + of ${bat ? `the ${bat.name}` : 'a battery pack (6–12 V, from Power)'}; the battery − goes to the driver's GND, and that GND also goes to the ${boardName}'s GND.`;
    }
    if (r === 'speaker') {
      const neg = /-|−|2$/.test(pin);
      const spk = desc.parts.find((q) => /^speaker/.test(q.type) && q.id !== p.id);
      if (spk) hl.push({ part: spk.id, pin: neg ? '-' : '+' });
      return `Connect ${where(p, pin)} to the ${neg ? '−' : '+'} terminal of ${spk ? `the ${spk.name}` : 'an 8 Ω speaker (add "Speaker 8 Ω" from Audio & Voice)'}, not to the board.`;
    }
    if (r === 'status') {
      const to = pick('input');
      if (!to) return `Wire ${where(p, pin)} to a free digital pin (input).`;
      hl.push(boardPin(to));
      return `Wire ${where(p, pin)} to ${pinRef(to)} (input to the board — ${/^ECHO$/i.test(pin) ? 'measure it with pulseIn' : 'read it with digitalRead'}).`;
    }
    if ((r === 'sda' || r === 'scl') && B?.i2c) { const to = B.i2c[r]; used.add(to); hl.push(boardPin(to)); return `Wire ${where(p, pin)} to ${pinRef(to)} (the I²C ${r.toUpperCase()} pin).`; }
    if (r === 'tx' || r === 'rx') { const to = pick('digital'); if (!to) return null; hl.push(boardPin(to)); return `Wire ${where(p, pin)} to ${pinRef(to)} (use SoftwareSerial; keep D0/D1 free for USB).`; }
    const to = pick(r === 'adc' ? 'adc' : r === 'pwm' ? 'pwm' : 'digital');
    if (!to) return `Wire ${where(p, pin)} to a free ${r === 'adc' ? 'analog' : r === 'pwm' ? 'PWM (~)' : 'digital'} pin.`;
    hl.push(boardPin(to));
    return `Wire ${where(p, pin)} to ${pinRef(to)} (${r === 'adc' ? 'analog input' : r === 'pwm' ? 'PWM ~ pin' : 'free digital pin'}).`;
  };
  /**
   * Wiring for every pin of a module, grouped (power, buses, control, status, audio) and mapped to real,
   * still-free pins of the board on the bench. Says so when the board runs out of pins.
   */
  const fullWiring = (p: CPart, ids: string[], hl: Hl[]): string[] => {
    const GROUP: Record<Role, string> = { skip: '', gnd: 'Power', vcc: 'Power', sda: 'I²C', scl: 'I²C', sck: 'SPI', mosi: 'SPI', miso: 'SPI', ss: 'SPI', tx: 'Serial', rx: 'Serial', adc: 'Signal', pwm: 'Signal', digital: 'Control', status: 'Signal in', speaker: 'Audio', load: 'Motor', mpower: 'Motor power' };
    const rank: Role[] = ['gnd', 'vcc', 'sda', 'scl', 'sck', 'mosi', 'miso', 'ss', 'tx', 'rx', 'adc', 'pwm', 'digital', 'status', 'speaker'];
    const list = ids.map((k): [string, Role] => [k, role(p, k)]).filter(([, r]) => r !== 'skip').sort((a, b) => rank.indexOf(a[1]) - rank.indexOf(b[1]));
    const steps: string[] = [];
    let short = false;
    for (const [k, r] of list) {
      const st = wireStep(p, k, hl);
      if (!st) continue;
      if (/to a free .*pin/.test(st)) short = true;
      steps.push(`${GROUP[r] || 'Signal'}: ${st}`);
    }
    if (short) steps.push(`The ${boardName} has no free pins left for all of them: use a board with more pins (Arduino Mega) or an I/O expander (PCF8574 / MCP23017 on I²C).`);
    return steps;
  };
  const moduleVoltage = (p: CPart): number | null => {
    const s = p.supply || '';
    // A numeric range ("3.3–6 V", "2.7–5.5 V"): 3.3 V only when its top is below 4.5 V, 5 V only when its bottom is
    // above 3.6 V, otherwise it takes both.
    const rg = /(\d+(?:\.\d+)?)\s*(?:V\s*)?[–-]\s*(\d+(?:\.\d+)?)\s*V/i.exec(s);
    if (rg) { const lo = Number(rg[1]), hi = Number(rg[2]); if (hi < 4.5) return 3.3; if (lo > 3.6) return 5; return null; }
    const has5 = /(^|[^.\d])5\s?V|4\.5|5\.5|3\.3\s*[–-]\s*5|3\s*[–-]\s*5|5 V tolerant/i.test(s);
    const has3 = /3\.3|3V3|1\.8\s*[–-]\s*3\.6|2\.\d\s*[–-]\s*3\.6/i.test(s);
    if (has3 && !has5) return 3.3;
    if (has5 && !has3) return 5;
    return null;   // wide range or unknown
  };

  // ================================================================ 0. No board yet
  if (!B && desc.parts.length) {
    add({ key: 'noboard', level: 'suggestion', title: 'Add a microcontroller board', detail: 'The parts are not driven by anything yet: there is no Arduino, ESP32 or Raspberry Pi on the bench.', steps: ['Drag an Arduino Uno (or another board) from Microcontrollers onto the bench.', 'Wire its pins to your parts; the code is written for you as you connect them.'] });
  }

  // ================================================================ 1. Supplies shorted
  for (const n of desc.nets) {
    const gnd = n.named.filter((x) => GROUND.includes(x));
    const sup = n.named.filter((x) => SUPPLY.includes(x));
    if (gnd.length && sup.length) {
      add({ key: `short:${n.id}`, level: 'error', title: `Short circuit: ${sup[0]} is wired to ${gnd[0]}`, detail: `The ${sup[0]} supply goes straight to ground with nothing in between. On a real board this overheats the regulator or the USB port and can destroy the board.`, steps: [`Find the wire that joins ${sup[0]} and ${gnd[0]} (click the net to see it highlighted) and delete it.`, 'If you meant to power a part, put that part between the two: supply → part VCC, part GND → GND.'], pins: [boardPin(sup[0]), boardPin(gnd[0])].filter(Boolean) });
    } else if (new Set(sup).size > 1) {
      add({ key: `sup2:${n.id}`, level: 'error', title: `${sup[0]} and ${sup[1]} are connected together`, detail: 'Two different supply voltages are fighting each other; the higher one back-feeds the lower regulator.', steps: [`Remove the wire joining ${sup[0]} and ${sup[1]}.`, 'Keep each voltage on its own breadboard rail.'] });
    }
    // 2. A GPIO pin wired straight to GND or a supply.
    const io = n.named.filter(isGpioName);
    if (io.length && (gnd.length || sup.length)) {
      const to = gnd[0] || sup[0];
      add({ key: `gpioshort:${n.id}`, level: 'error', title: `${io[0]} is wired straight to ${to}`, detail: `If the sketch sets ${io[0]} ${gnd.length ? 'HIGH' : 'LOW'} as an output, the pin is shorted to ${to} and can be damaged (an AVR pin survives about 40 mA).`, steps: [`Remove the wire between ${io[0]} and ${to}.`, gnd.length ? `For a button, wire ${io[0]} to one side of the button and the other side to GND (the code uses INPUT_PULLUP).` : `To read a fixed HIGH, use a 10 kΩ resistor between ${io[0]} and ${to} instead of a wire.`], pins: [boardPin(io[0])].filter(Boolean) });
    }
    if (io.length > 1) {
      add({ key: `gpio2:${n.id}`, level: 'warning', title: `${io[0]} and ${io[1]} are connected together`, detail: 'Two board pins on the same row fight each other when one drives HIGH and the other LOW.', steps: [`Move one of the wires so ${io[0]} and ${io[1]} go to different rows.`], pins: io.slice(0, 2).map(boardPin).filter(Boolean) });
    }
  }

  // ================================================================ 3. Parts that are not plugged in
  for (const p of desc.unplugged || []) {
    // A module with header pins: show how to wire it (jumpers onto its pins work without a breadboard).
    if (p.type && !SIMPLE.has(p.type) && B && p.pinLabels && Object.keys(p.pinLabels).length && p.category !== 'Hardware') {
      const hl: Hl[] = [];
      const steps = fullWiring(p as unknown as CPart, Object.keys(p.pinLabels), hl);
      if (steps.length) {
        add({ key: `wire:${p.id}`, level: 'suggestion', title: `Suggested wiring for ${p.name}`, detail: `${cap(p.name)} is not connected yet. Plug it into the breadboard, or run female jumper wires from its pins to the ${boardName}:`, steps, partId: p.id, pins: hl.filter(Boolean) });
        continue;
      }
    }
    add({ key: `unplugged:${p.id}`, level: 'warning', title: `${cap(p.name)} is not plugged in`, detail: 'Its legs are not in breadboard holes and no wire goes to its pins, so it is not part of the circuit and the code ignores it.', steps: ['Drag it onto the breadboard until the green rings show and the legs snap into holes,', 'or wire its pins directly with jumper wires (female ends go onto header pins).'], partId: p.id });
  }

  // ================================================================ 4. Each part
  for (const p of desc.parts) {
    if (!SIMPLE.has(p.type)) { checkModule(p); continue; }
    const sides = SIDES[p.type] || Object.keys(p.pins).map((k) => [k]);
    const sideNets = sides.map((s) => p.pins[s[0]]);

    // Whole part shorted out (all sides in one strip).
    if (sideNets.length > 1 && new Set(sideNets).size === 1) {
      add({ key: `shorted:${p.id}`, level: 'warning', title: `${nameOf(p)} is shorted out`, detail: 'All of its legs are in the same connected column, so current goes around it, not through it.', steps: ['Rotate it (R) so each leg sits in a different breadboard column.', 'Or place it across the centre channel.'], partId: p.id });
      continue;
    }
    const liveSides = sideNets.map(live);
    if (!liveSides.some(Boolean)) {
      add({ key: `idle:${p.id}`, level: 'suggestion', title: `${nameOf(p)} isn't connected yet`, detail: 'None of its legs connect to a pin, wire or other part.', steps: recipe(p), partId: p.id, pins: recipePins });
      continue;
    }
    sides.forEach((s, i) => {
      if (liveSides[i]) return;
      const hl: Hl[] = [];
      add({ key: `open:${p.id}:${s[0]}`, level: 'warning', title: `${nameOf(p)}: ${legName(p, s[0])} is not connected`, detail: 'This leg sits in a column with nothing else in it, so the circuit is open and no current can flow.', steps: legSteps(p, s[0], hl), partId: p.id, pins: [{ part: p.id, pin: s[0] }, ...hl.filter(Boolean)] });
    });

    if (p.type === 'led') checkLed(p);
    if (p.type === 'cap-electrolytic' && has(p.pins['+'], GROUND) && has(p.pins['-'], SUPPLY)) {
      add({ key: `ecap:${p.id}`, level: 'error', title: `${nameOf(p)} is in backwards`, detail: 'Its − (striped) leg is on the positive supply. A reversed electrolytic heats up and can bulge or burst.', steps: ['Rotate it 180° (press R twice) so the striped − leg goes to GND.'], partId: p.id });
    }
    if (p.type === 'pushbutton') checkButton(p);
    if (/^buzzer/.test(p.type)) checkBuzzer(p);
  }

  // ================================================================ 5. Common ground with a second supply
  {
    const boardGnd = desc.nets.filter((n) => n.named.includes('GND')).map((n) => n.id);
    const srcNeg = new Set();
    for (const p of desc.parts) {
      if (!/^(mb102|battery|bat-|power-|adapter|psu|lipo|18650|aa-|9v|dc-jack|buck|boost|lm2596)/.test(p.type)) continue;
      for (const [pin, id] of Object.entries(p.pins)) if (/^(-|GND|OG|TN|BN|BAT-|V-|OUT-|IN-)$/i.test(pin) && !boardGnd.includes(id)) srcNeg.add(id);
    }
    if (B && boardGnd.length && srcNeg.size) {
      const users = desc.parts.filter((p) => Object.values(p.pins).some((id) => srcNeg.has(id)) && Object.values(p.pins).some((id) => gpioOn(id).length));
      if (users.length) {
        add({ key: 'commongnd', level: 'error', title: 'The external supply and the board do not share ground', detail: `${users.map(nameOf).slice(0, 3).join(', ')} ${users.length > 1 ? 'are' : 'is'} powered from a separate supply but signalled by the ${boardName}. Without a common ground the signals have no reference, so nothing works reliably (a buzzer stays silent, a sensor reads nonsense).`, steps: [`Run one wire from the external supply's − / GND rail to a GND pin on the ${boardName}.`, 'Keep only one ground rail per breadboard side, joined to both supplies.'], pins: [boardPin('GND')].filter(Boolean) });
      }
    }
  }

  // ================================================================ 6. Several servos on the board's 5 V
  {
    const servos = desc.parts.filter((p) => /^servo/.test(p.type) && has(p.pins.VCC, ['5V']));
    if (servos.length > 1) add({ key: 'servos5v', level: 'warning', title: `${servos.length} servos run from the ${boardName}'s 5V pin`, detail: 'Each servo can draw 500 mA+ when it moves; together they brown out USB power and reset the board.', steps: ['Power the servos from a separate 5–6 V supply (e.g. 4×AA or a 5 V 2 A adapter).', `Join that supply's GND to the ${boardName}'s GND; keep only the signal wires on the board pins.`] });
  }

  return out;

  // ---------------------------------------------------------------- helpers using closure state
  function legSteps(p: CPart, pin: string, hl: Hl[]): string[] {
    if (p.type === 'led' && pin === 'K') { hl.push(boardPin('GND')); return [`Place a 220 Ω resistor with one leg in the same column as the LED's cathode${hole(p, 'K')} and the other leg in the − (GND) rail.`, `Wire the − rail to a GND pin on the ${boardName}.`]; }
    if (p.type === 'led' && pin === 'A') { const to = pick('pwm'); hl.push(boardPin(to)); return [`Wire ${where(p, 'A')} to ${pinRef(to)} through a 220 Ω resistor (resistor from the anode's column to a free column, then a wire from there to ${to}).`]; }
    if (/^buzzer/.test(p.type) && pin === '-') { hl.push(boardPin('GND')); return [`Wire ${where(p, '-')} to a GND pin on the ${boardName} (or to the − rail, if that rail is wired to GND).`]; }
    if (/^buzzer/.test(p.type) && pin === '+') { const to = pick(p.type === 'buzzer' ? 'digital' : 'pwm'); hl.push(boardPin(to)); return [`Wire ${where(p, '+')} to ${pinRef(to)}.`, p.type === 'buzzer' ? 'An active buzzer sounds with digitalWrite(pin, HIGH).' : 'A passive buzzer needs tone(pin, frequency).']; }
    if (p.type === 'pushbutton') { const to = pick('input'); hl.push(boardPin(to), boardPin('GND')); return [`Wire one side of the button to ${pinRef(to)} and the other side to GND.`, 'Read it with pinMode(pin, INPUT_PULLUP): LOW means pressed.']; }
    if (p.type === 'potentiometer') { if (pin === 'W') { const to = pick('adc'); hl.push(boardPin(to)); return [`Wire the wiper (middle pin) to ${pinRef(to)} and read it with analogRead.`]; } const to = pin === '1' ? supplyPin : 'GND'; hl.push(boardPin(to)); return [`Wire ${where(p, pin)} to ${to}.`]; }
    if (p.type === 'resistor') return ['Connect the other end of the resistor to where the current should go (a board pin, GND or the next part).'];
    const st = wireStep(p, pin, hl);
    return st ? [st] : ['Add a wire from that column to where it should go.'];
  }

  function recipe(p: CPart): string[] {
    recipePins = [];
    const hl = recipePins;
    switch (p.type) {
      case 'led': { const to = pick('pwm'); hl.push(boardPin(to), boardPin('GND')); return [`Place a 220 Ω resistor from the LED's anode (long leg) column to a free column.`, `Wire that free column to ${pinRef(to)}.`, `Wire the LED's cathode (short leg) column to a GND pin on the ${boardName}.`]; }
      case 'buzzer': case 'buzzer-passive': { const to = pick(p.type === 'buzzer' ? 'digital' : 'pwm'); hl.push(boardPin(to), boardPin('GND')); return [`Wire the buzzer's + leg column to ${pinRef(to)}.`, `Wire the − leg column to a GND pin on the ${boardName}.`]; }
      case 'pushbutton': { const to = pick('input'); hl.push(boardPin(to), boardPin('GND')); return [`Place the button across the centre channel.`, `Wire one side to ${pinRef(to)} and the other side to GND (INPUT_PULLUP, no resistor needed).`]; }
      case 'potentiometer': { const to = pick('adc'); hl.push(boardPin(supplyPin), boardPin(to), boardPin('GND')); return [`Wire pin 1 (left) to ${supplyPin}, pin 3 (right) to GND.`, `Wire the wiper (middle) to ${pinRef(to)} and read it with analogRead.`]; }
      case 'ldr': case 'thermistor-ntc': { const to = pick('adc'); hl.push(boardPin(supplyPin), boardPin(to), boardPin('GND')); return [`Wire one leg to ${supplyPin}.`, `Wire the other leg to ${pinRef(to)} and also through a 10 kΩ resistor to GND (a voltage divider).`]; }
      default: return ['Wire its legs to the board or to other parts.'];
    }
  }

  function checkLed(p: CPart) {
    const aNet = p.pins.A, kNet = p.pins.K;
    const drive = (id: number) => has(id, SUPPLY) || gpioOn(id).length > 0;
    const src = (id: number) => gpioOn(id)[0] || names(id).find((n) => SUPPLY.includes(n));
    if (drive(aNet) && has(kNet, GROUND)) {
      const from = src(aNet);
      add({ key: `ledr:${p.id}`, level: 'error', title: `${nameOf(p)} has no current-limiting resistor`, detail: `It is wired straight from ${from} to GND. Without a resistor the LED draws 60–100 mA (rated 20 mA): it burns out and can damage the ${boardName}'s pin.`, steps: [
        `Delete the wire that goes from ${from} to the LED's anode${hole(p, 'A')}.`,
        `Place a 220 Ω resistor with one leg in the anode's column and the other leg in a free column.`,
        `Wire ${pinRef(from)} to the resistor's free column. (Or keep the anode wire and put the resistor between the cathode and GND.)`,
      ], partId: p.id, pins: [{ part: p.id, pin: 'A' }, boardPin(from)] });
      return;
    }
    if (has(aNet, GROUND) && drive(kNet)) {
      add({ key: `ledrev:${p.id}`, level: 'warning', title: `${nameOf(p)} is in backwards`, detail: 'The anode (long leg) goes to GND and the cathode to the positive side, so it never lights.', steps: ['Rotate it 180° (press R twice) so the long leg faces the pin / resistor and the short leg faces GND.'], partId: p.id });
      return;
    }
    // A series resistor: check its value.
    for (const [mine, end] of [[aNet, 'A'], [kNet, 'K']] as [number, string][]) {
      for (const m of others(mine, p.id)) {
        const r = byId.get(m.part);
        if (r?.type !== 'resistor') continue;
        const far = Object.entries(r.pins).find(([pin]) => pin !== m.pin)?.[1];
        if (far === undefined) continue;
        const ok = end === 'A' ? drive(far) && has(kNet, GROUND) : has(far, GROUND) && drive(aNet);
        if (!ok) continue;
        const ohms = Number(r.props?.ohms) || 0;
        const v = has(end === 'A' ? far : aNet, ['3V3']) || supplyV === 3.3 ? 3.3 : 5;
        const vf = ({ red: 2.0, yellow: 2.1, orange: 2.0, green: 2.2, blue: 3.0, white: 3.0 } as Record<string, number>)[p.props?.color] ?? 2.0;
        const ma = ohms ? ((v - vf) / ohms) * 1000 : Infinity;
        if (ma > 25) {
          const best = Math.ceil(((v - vf) / 0.015) / 10) * 10;
          add({ key: `ledlow:${p.id}`, level: 'warning', title: `${nameOf(p)}: ${ohms} Ω is too small`, detail: `About ${ma.toFixed(0)} mA flows (LEDs are rated 20 mA, a ${boardName} pin 20 mA continuous).`, steps: [`Select the resistor and change it to ${[220, 330, 470].find((x) => x >= best) || best} Ω in Properties.`], partId: r.id });
        } else if (ma < 1) {
          add({ key: `leddim:${p.id}`, level: 'suggestion', title: `${nameOf(p)} will be very dim`, detail: `With ${ohms >= 1000 ? `${ohms / 1000} kΩ` : `${ohms} Ω`} only about ${ma.toFixed(2)} mA flows.`, steps: ['Use 220–1 kΩ for normal brightness.'], partId: r.id });
        }
        return;
      }
    }
  }

  function checkButton(p: CPart) {
    const [s1, s2] = [p.pins['1a'], p.pins['2a']];
    const io = gpioOn(s1)[0] || gpioOn(s2)[0];
    const other = gpioOn(s1)[0] ? s2 : s1;
    if (io && has(other, SUPPLY) && !others(gpioOn(s1)[0] ? s1 : s2, p.id).some((m) => byId.get(m.part)?.type === 'resistor')) {
      add({ key: `btnfloat:${p.id}`, level: 'warning', title: `${nameOf(p)} on ${io} needs a pull-down resistor`, detail: `When the button is released, ${io} is connected to nothing and reads random HIGH/LOW values (a floating input).`, steps: [`Easiest: wire the button's other side to GND instead of ${names(other).find((n) => SUPPLY.includes(n))} and read it with INPUT_PULLUP (LOW = pressed).`, `Or keep it and add a 10 kΩ resistor from ${io}'s column to GND.`], partId: p.id, pins: [boardPin(io)].filter(Boolean) });
    }
  }

  function checkBuzzer(p: CPart) {
    const plus = p.pins['+'], minus = p.pins['-'];
    if (has(plus, GROUND) && (gpioOn(minus).length || has(minus, SUPPLY))) {
      add({ key: `bzrev:${p.id}`, level: 'warning', title: `${nameOf(p)} is in backwards`, detail: 'Its + leg is on GND. An active buzzer only sounds with + on the positive side.', steps: ['Rotate it 180° (press R twice) so + faces the pin and − faces GND.'], partId: p.id });
    }
  }

  function checkModule(p: CPart) {
    const pins = Object.keys(p.pins);
    const vcc = pins.find((k) => role(p, k) === 'vcc');
    const gnd = pins.find((k) => role(p, k) === 'gnd');
    const connected = pins.filter((k) => live(p.pins[k]));
    const hl: Hl[] = [];
    // Heavy loads straight on a GPIO pin.
    if (HEAVY.test(p.type)) {
      const io = pins.map((k) => gpioOn(p.pins[k])[0]).find(Boolean);
      if (io) add({ key: `heavy:${p.id}`, level: 'error', title: `${nameOf(p)} is driven straight from ${io}`, detail: `Each ${boardName} pin gives about 20 mA (40 mA absolute max). ${nameOf(p)} needs 100–500 mA, so it will not run and the pin can be destroyed; motors and coils also send voltage spikes back into the pin.`, steps: [`Use a driver: an L298N / TB6612 module, or an NPN transistor (TIP120, 2N2222 for small loads) or a logic-level MOSFET (IRLZ44N).`, `${io} → 1 kΩ → transistor base (or the driver's IN pin); the load goes between the supply and the transistor's collector.`, 'Put a 1N4007 diode across a motor or coil (band to +) to absorb the spike.'], partId: p.id, pins: [boardPin(io)].filter(Boolean) });
    }
    if (!pins.length || /^(breadboard|perfboard|male-header|female-header|jumper|wire)/.test(p.type) || p.category === 'Hardware' || p.category === 'Instruments') return;
    if (!connected.length) {
      if (!B) return;
      const steps = fullWiring(p, pins, hl);
      if (steps.length) add({ key: `wire:${p.id}`, level: 'suggestion', title: `Suggested wiring for ${p.name}`, detail: `${nameOf(p)} is not connected yet. Here is a standard way to wire it to the ${boardName}:`, steps, partId: p.id, pins: hl.filter(Boolean) });
      return;
    }
    // Power (not for two-terminal loads such as motors, whose + / − are not a supply input).
    if (vcc && gnd && !HEAVY.test(p.type) && pins.length > 2) {
      const hasV = has(p.pins[vcc], SUPPLY) || live(p.pins[vcc]) && !has(p.pins[vcc], GROUND) && others(p.pins[vcc], p.id).length > 0;
      const hasG = has(p.pins[gnd], GROUND) || others(p.pins[gnd], p.id).some((m) => /^(-|GND|OG|TN|BN)$/i.test(m.pin));
      if (!hasV || !hasG) {
        const steps: string[] = [];
        const push = (st: string | null) => { if (st) steps.push(st); };
        if (!hasV) push(wireStep(p, vcc, hl));
        if (!hasG) push(wireStep(p, gnd, hl));
        add({ key: `power:${p.id}`, level: 'warning', title: `${nameOf(p)} needs power`, detail: `${!hasV ? `${vcc} is not connected to a supply` : ''}${!hasV && !hasG ? ' and ' : ''}${!hasG ? `${gnd} is not connected to ground` : ''}, so the module stays off.`, steps: steps.filter(Boolean), partId: p.id, pins: hl.filter(Boolean) });
      }
      // Supply voltage.
      const mv = moduleVoltage(p);
      if (mv === 3.3 && has(p.pins[vcc], ['5V'])) {
        add({ key: `v33:${p.id}`, level: 'error', title: `${nameOf(p)} is a 3.3 V part on 5 V`, detail: `Its datasheet supply is ${p.supply}. 5 V on ${vcc} can permanently damage it.`, steps: [`Move the ${vcc} wire from 5V to the ${boardName}'s 3V3 pin.`, 'If its data pins go to a 5 V board, use a level shifter (or a 1 kΩ / 2 kΩ divider on each line going into the module).'], partId: p.id, pins: [boardPin('3V3')].filter(Boolean) });
      }
      if (mv === 5 && supplyV === 3.3) {
        const outs = pins.filter((k) => /^(ECHO|OUT|DO|D0|TX|TXD|SIG|DOUT|Q)$/i.test(k) && gpioOn(p.pins[k]).length);
        if (outs.length) add({ key: `v5in:${p.id}`, level: 'warning', title: `${nameOf(p)} sends 5 V into a 3.3 V pin`, detail: `${outs.join(', ')} outputs 5 V, but the ${boardName}'s pins are 3.3 V only and are not 5 V tolerant.`, steps: outs.map((k) => `Put a voltage divider on ${k}: ${k} → 1 kΩ → ${gpioOn(p.pins[k])[0]}, and 2 kΩ from ${gpioOn(p.pins[k])[0]} to GND (gives 3.3 V).`), partId: p.id, pins: outs.map((k) => boardPin(gpioOn(p.pins[k])[0])).filter(Boolean) });
      }
    }
    // Signal pins left open on a module the user has started to wire.
    if (B) {
      const open = pins.filter((k) => k !== vcc && k !== gnd && !live(p.pins[k]) && !['skip', 'vcc', 'gnd'].includes(role(p, k)));
      if (open.length && open.length < pins.length) {
        const steps = fullWiring(p, open, hl);
        if (steps.length) add({ key: `sig:${p.id}`, level: 'suggestion', title: `${nameOf(p)}: connect ${open.slice(0, 4).join(', ')}${open.length > 4 ? '…' : ''}`, detail: `${open.length === 1 ? 'This pin is' : 'These pins are'} not connected yet, so the ${shortName(p)} cannot ${/sensor/i.test(p.name + p.category) ? 'report readings' : 'work'}.`, steps, partId: p.id, pins: hl.filter(Boolean) });
      }
    }
  }
}
let recipePins: Hl[] = [];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// Hardware SPI pins per microcontroller (standard Arduino-core assignments).
const SPI_PINS: Record<string, Record<'sck' | 'mosi' | 'miso' | 'ss', string>> = {
  atmega328p: { sck: 'D13', mosi: 'D11', miso: 'D12', ss: 'D10' }, atmega328p_nano: { sck: 'D13', mosi: 'D11', miso: 'D12', ss: 'D10' },
  atmega2560: { sck: 'D52', mosi: 'D51', miso: 'D50', ss: 'D53' }, esp32: { sck: 'GPIO18', mosi: 'GPIO23', miso: 'GPIO19', ss: 'GPIO5' },
  esp8266: { sck: 'D5', mosi: 'D7', miso: 'D6', ss: 'D8' }, rp2040: { sck: 'GP18', mosi: 'GP19', miso: 'GP16', ss: 'GP17' },
  atmega4809: { sck: 'D13', mosi: 'D11', miso: 'D12', ss: 'D10' }, ra4m1: { sck: 'D13', mosi: 'D11', miso: 'D12', ss: 'D10' },
};
