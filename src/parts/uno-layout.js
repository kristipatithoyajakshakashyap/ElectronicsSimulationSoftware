// Arduino Uno R3 pin map and board geometry (pure, no three.js). Units: mm.
// Board coordinates follow the official drawing: origin at the lower-left corner, +x right, +y "up" (away
// from the USB side's viewer when the board lies flat). Local 3D frame: X = bx - W/2, Z = -(by - H/2).

const IN = 25.4;
export const UNO = { width: 68.58, depth: 53.34, pcb: 1.6, header: 8.5 };

export const toLocal = (bx, by) => ({ x: bx - UNO.width / 2, z: -(by - UNO.depth / 2) });

export const MOUNT_HOLES = [[0.55, 0.1], [0.6, 2.0], [2.6, 0.3], [2.6, 1.4]].map(([x, y]) => [x * IN, y * IN]);

// Header pin rows: [netName, label, x in inches] at a fixed y (inches).
const TOP_Y = 2.0;
const BOTTOM_Y = 0.1;
const DIGITAL_LOW = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [`D${n}`, 2.6 - n * 0.1]);
const DIGITAL_HIGH = [
  ['D8', 1.74], ['D9', 1.64], ['D10', 1.54], ['D11', 1.44], ['D12', 1.34], ['D13', 1.24],
  ['GND', 1.14], ['AREF', 1.04], ['SDA', 0.94], ['SCL', 0.84],
];
const POWER = [['NC', 1.1], ['IOREF', 1.2], ['RESET', 1.3], ['3V3', 1.4], ['5V', 1.5], ['GND', 1.6], ['GND', 1.7], ['VIN', 1.8]];
const ANALOG = [0, 1, 2, 3, 4, 5].map((n) => [`A${n}`, 2.0 + n * 0.1]);

const PIN_INFO = {
  D0: 'D0 / RX', D1: 'D1 / TX', D2: 'D2 / INT0', D3: 'D3 ~PWM / INT1', D5: 'D5 ~PWM', D6: 'D6 ~PWM',
  D9: 'D9 ~PWM', D10: 'D10 ~PWM / SS', D11: 'D11 ~PWM / MOSI', D12: 'D12 / MISO', D13: 'D13 / SCK / LED',
  A4: 'A4 / SDA', A5: 'A5 / SCL', '3V3': '3.3V', NC: 'Not connected',
};

export const HEADERS = [
  { name: 'digitalHigh', y: TOP_Y, pins: DIGITAL_HIGH },
  { name: 'digitalLow', y: TOP_Y, pins: DIGITAL_LOW },
  { name: 'power', y: BOTTOM_Y, pins: POWER },
  { name: 'analog', y: BOTTOM_Y, pins: ANALOG },
];

// ICSP (ATmega328P side), 2x3 male header near the right edge.
export const ICSP = { x: 2.55 * IN, y: 1.05 * IN };
const ICSP_PINS = [
  ['MISO', 'D12', -0.05, 0.1], ['5V', '5V', 0.05, 0.1],
  ['SCK', 'D13', -0.05, 0], ['MOSI', 'D11', 0.05, 0],
  ['RESET', 'RESET', -0.05, -0.1], ['GND', 'GND', 0.05, -0.1],
];

/** Uno pins: female-header sockets plus ICSP male pins (terminals). */
export function unoPins() {
  const pins = [];
  const seen = {};
  for (const h of HEADERS) {
    for (const [net, xIn] of h.pins) {
      seen[net] = (seen[net] || 0) + 1;
      const id = seen[net] > 1 ? `${net}_${seen[net]}` : net;
      const { x, z } = toLocal(xIn * IN, h.y * IN);
      pins.push({ id, net, label: PIN_INFO[net] || net, x, y: UNO.pcb + UNO.header, z, kind: 'socket' });
    }
  }
  for (const [name, net, dx, dy] of ICSP_PINS) {
    const { x, z } = toLocal(ICSP.x + dx * IN, ICSP.y + dy * IN);
    pins.push({ id: `ICSP_${name}`, net, label: `ICSP ${name}`, x, y: UNO.pcb + 8.6, z, kind: 'terminal' });
  }
  return pins;
}

/** Pins that are tied together on the PCB (same net name). */
export function unoInternalNets(pins = unoPins()) {
  const byNet = {};
  for (const p of pins) {
    if (p.net === 'NC') continue;
    (byNet[p.net] ||= []).push(p.id);
  }
  const groups = Object.values(byNet).filter((g) => g.length > 1);
  // On the R3 the SDA/SCL header pins are the same signals as A4/A5.
  groups.push(['SDA', 'A4'], ['SCL', 'A5']);
  return groups;
}
