// More development boards: UNO-shaped (Leonardo, UNO R4 Minima / WiFi), compact Arduino and ESP boards,
// XIAO, STM32 Blue Pill and Raspberry Pi Zero 2 W / Pi 5. Real dimensions and pinouts.
import * as THREE from 'three';
import { PartKit, KM, setStatusLed } from '../kit/kit.js';
import { specPins, PITCH } from '../kit/geom.js';
import { text } from '../../render/textures.ts';
import { MCU } from './mcu.js';
import { unoPins, unoInternalNets, UNO, HEADERS, MOUNT_HOLES } from '../uno-layout.js';
import { raspberryPi4, raspberryPiZero2 } from './raspberrypi.js';

const IN = 25.4;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const P = (id, label, net = id) => [id, label, net];
const unique = (rows) => {
  const seen = {};
  return rows.map(([id, label, net]) => { seen[id] = (seen[id] || 0) + 1; return [seen[id] > 1 ? `${id}_${seen[id]}` : id, label, net]; });
};
const sameNetGroups = (pins) => {
  const by = {};
  for (const p of pins) if (p.net && !/^(NC|RSV)$/.test(p.net)) (by[p.net] ||= []).push(p.id);
  return Object.values(by).filter((g) => g.length > 1);
};

function usb(k, kind, bx, by, { ry = 0 } = {}) {
  if (kind === 'none') return;
  if (kind === 'usbc') k.box(7.4, 3.2, 9, KM.steel, bx, by, { ry, round: 1.4 });
  else if (kind === 'usbb') k.box(16, 11, 12, KM.steel, bx, by, { ry, round: 0.6 });
  else k.box(7.5, 2.7, 5.8, KM.steel, bx, by, { ry, round: 0.6 });
}
function button(k, bx, by, size = 3.6) {
  k.box(size, 1.4, size * 0.85, KM.lightGray, bx, by, { round: 0.3 });
  k.box(size * 0.45, 0.8, size * 0.35, KM.dark, bx, by, { y0: k.T + 1.4, round: 0.2 });
}

// =================================================================== UNO-shaped boards
export function unoShaped({ type, name, mcu, description, color, chip, chip2, usbKind, groups, leds, extra, specs, power }) {
  const spec = {
    w: UNO.width, d: UNO.depth, color, key: type,
    outline: [[0, 0], [UNO.width, 0], [UNO.width, 2], [UNO.width - 1.6, 3.6], [UNO.width - 1.6, UNO.depth - 3.6], [UNO.width, UNO.depth - 2], [UNO.width, UNO.depth], [0, UNO.depth]],
    holes: MOUNT_HOLES.map(([x, y]) => [x, y, 1.6]),
    draw(P2) {
      for (const h of HEADERS) for (const [net, xIn] of h.pins) {
        const above = h.y > 1;
        P2.text(net.replace('3V3', '3.3V'), xIn * IN, h.y * IN + (above ? -2.6 : 2.6), 0.85, { rotate: -Math.PI / 2, align: above ? 'right' : 'left' });
      }
      P2.text(name.replace('Arduino ', '').toUpperCase(), 40, 28, 2.6, { weight: 900 });
      P2.text('ARDUINO', 40, 24.4, 1.4, { weight: 700 });
      P2.text('DIGITAL (PWM ~)', 45, 47, 1);
      P2.text('POWER', 33, 6.5, 1); P2.text('ANALOG IN', 55, 6.5, 1);
    },
  };
  const pins = unoPins();
  return {
    type, name, category: 'Microcontrollers', description, leaded: false, simulated: true, mcu,
    power: power || { gnd: 'GND', supplies: [['5V', 5, 0.05], ['3V3', 3.3, 0.5]] },
    boardLeds: { power: 'ON', builtin: 'L', tx: 'TX' }, defaults: {},
    pins: () => pins,
    groups: () => groups(pins),
    summary: () => `${name} · ${mcu.name}`,
    specs,
    build(props) {
      const k = new PartKit(props?.headers ? { ...spec, headerMode: props.headers } : spec).pcb();
      // Female headers (same positions as the UNO R3).
      for (const h of HEADERS) {
        const xs = h.pins.map(([, x]) => x * IN);
        const x0 = Math.min(...xs);
        k.header(h.pins.length, x0, h.y * IN, { type: 'female' });
      }
      usb(k, usbKind, usbKind === 'usbb' ? 6 : 3, 38);
      k.box(14, 11, 9, KM.black, 6.5, 7.5, { round: 0.8 });   // DC barrel jack
      k.quad(chip[0], chip[1], chip[2], chip[3], { legs: chip[4] ?? 10 });
      if (chip2) k.quad(chip2[0], chip2[1], chip2[2], chip2[3], { legs: 6 });
      button(k, 6.5, 50, 6);
      k.smd('X', 30, 32, 0);
      for (const [n, c, bx, by] of leds) k.statusLed(n, c, bx, by, 0);
      [[22, 14], [26, 14], [36, 14], [44, 18], [50, 30], [58, 26]].forEach(([x, y], i) => k.smd(i % 2 ? 'C' : 'R', x, y, i % 3 ? 0 : 1));
      extra?.(k);
      return k.build({ name: type });
    },
    setLed(g, n, b) { setStatusLed(g, n, b); },
  };
}
const leonardoGroups = (pins) => [...unoInternalNets(pins).filter((g) => !(g.includes('A4') && g.includes('SDA')) && !(g.includes('A5') && g.includes('SCL'))), ['SDA', 'D2'], ['SCL', 'D3']];
const leonardo = unoShaped({
  type: 'arduino-leonardo', name: 'Arduino Leonardo', mcu: MCU.atmega32u4, color: '#4f86cf', usbKind: 'micro',
  description: 'ATmega32U4 board with native USB (it can act as a keyboard or mouse). UNO-compatible headers; I2C is on D2/D3, PWM on 3, 5, 6, 9, 10, 11, 13.',
  chip: [7, 30, 30, ['ATMEGA32U4', 'AU 2045'], 11], leds: [['ON', 0x3dff6a, 55, 32], ['L', 0xffa020, 26, 41], ['TX', 0xffd040, 28, 37], ['RX', 0xffd040, 31, 37]],
  groups: leonardoGroups,
  specs: { MCU: 'ATmega32U4 @ 16 MHz', 'Operating voltage': '5 V', 'Digital I/O': '20 (7 PWM)', 'Analog inputs': '12 (A0–A5 + 6 on digital pins)', USB: 'Native (HID keyboard / mouse)', I2C: 'D2 = SDA, D3 = SCL', Languages: 'Arduino C++' },
});
const r4Groups = (pins) => unoInternalNets(pins);
const unoR4Minima = unoShaped({
  type: 'arduino-uno-r4-minima', name: 'Arduino UNO R4 Minima', mcu: MCU.ra4m1, color: '#4f86cf', usbKind: 'usbc',
  description: 'The 32-bit UNO: Renesas RA4M1 Arm Cortex-M4 at 48 MHz, 5 V logic, UNO R3 pinout. int is 32-bit here, so code behaves differently from an R3 when numbers get big.',
  chip: [8, 30, 26, ['R7FA4M1AB', 'RENESAS'], 12], leds: [['ON', 0x3dff6a, 55, 32], ['L', 0xffa020, 26, 41], ['TX', 0xffd040, 28, 37], ['RX', 0xffd040, 31, 37]],
  groups: r4Groups,
  specs: { MCU: 'Renesas RA4M1 (Cortex-M4) @ 48 MHz', 'Operating voltage': '5 V', Flash: '256 KB', SRAM: '32 KB', DAC: '12-bit on A0', 'Input voltage': '6–24 V', Languages: 'Arduino C++' },
});
const unoR4Wifi = unoShaped({
  type: 'arduino-uno-r4-wifi', name: 'Arduino UNO R4 WiFi', mcu: MCU.ra4m1, color: '#3aa0a6', usbKind: 'usbc',
  description: 'UNO R4 with an ESP32-S3 co-processor for Wi-Fi / Bluetooth and a 12×8 red LED matrix on the board.',
  chip: [8, 30, 26, ['R7FA4M1AB', 'RENESAS'], 12], leds: [['ON', 0x3dff6a, 62, 46], ['L', 0xffa020, 26, 41], ['TX', 0xffd040, 28, 37], ['RX', 0xffd040, 31, 37]],
  groups: r4Groups,
  extra(k) {
    k.box(18, 1.4, 12, KM.steel, 16, 26, { round: 0.3 });
    for (let r = 0; r < 8; r++) for (let c = 0; c < 12; c++) k.box(0.9, 0.5, 0.5, std(0xe85a4a, 0.4), 40 + c * 1.6, 22 + r * 1.3, {});
  },
  specs: { MCU: 'RA4M1 @ 48 MHz + ESP32-S3 (Wi-Fi / BLE)', 'Operating voltage': '5 V', Extras: '12×8 LED matrix, Qwiic connector', Languages: 'Arduino C++' },
});

// =================================================================== compact dual-row boards
/**
 * rows: [{ by, pins: [[id, label, net]...] }] — pins run left→right from x0 (board mm).
 * pinsUp: male pins on top (wire with female jumpers) instead of legs into the breadboard.
 */
export function devBoard({ type, name, mcu, description, w, d, color, silk = '#f2f4f6', x0, rows, usbKind = 'micro', usbAt, chips = [], leds = [], power, boardLeds, specs, label, pinsUp = false, extra, buttons = [] }) {
  // Pin ids must be unique across rows (both rows usually have a GND): the second one becomes GND_2.
  const taken = new Set();
  rows = rows.map((r) => ({ ...r, pins: r.pins.map(([id, lab, net]) => { let v = id, k = 2; while (taken.has(v)) v = `${id}_${k++}`; taken.add(v); return [v, lab, net]; }) }));
  const spec = {
    w, d, color, silk, lift: pinsUp ? 1.5 : 2.5, corner: 1, key: type,
    headers: rows.map((r) => ({ kind: pinsUp ? 'terminal' : 'lead', bx: r.x0 ?? x0, by: r.by, dir: 'x', pins: r.pins })),
    draw(P2) {
      for (const r of rows) r.pins.forEach(([, lab], i) => {
        const x = (r.x0 ?? x0) + i * PITCH;
        P2.circle(x, r.by, 0.85, { fill: '#e7c86e' });
        P2.circle(x, r.by, 0.45, { fill: '#2a2c2f' });
        const above = r.by > d / 2;
        P2.text(lab.split(' ')[0], x, r.by + (above ? -1.7 : 1.7), 0.62, { rotate: -Math.PI / 2, align: above ? 'right' : 'left', weight: 800 });
      });
      if (label) P2.text(label[0], label[1], label[2], label[3] || 1, { weight: 900 });
    },
  };
  const pins = specPins(spec);
  return {
    type, name, category: 'Microcontrollers', description, leaded: !pinsUp, insertDepth: pinsUp ? undefined : 2.5, simulated: true, mcu,
    power, boardLeds: boardLeds || { power: 'PWR', builtin: 'LED', tx: null }, defaults: {},
    pins: () => pins,
    groups: () => sameNetGroups(pins),
    summary: () => `${name} · ${mcu.name}`,
    specs,
    build(props) {
      const k = new PartKit(props?.headers ? { ...spec, headerMode: props.headers } : spec).pcb();
      if (pinsUp) for (const r of rows) k.header(r.pins.length, r.x0 ?? x0, r.by, { pins: 'up' });
      usb(k, usbKind, usbAt[0], usbAt[1], { ry: usbAt[2] || 0 });
      for (const c of chips) {
        if (c.kind === 'shield') { k.box(c.w, 1.3, c.d, KM.steel, c.x, c.y, { round: 0.3 }); if (c.text) k.decal(c.w - 1.5, c.d - 1.5, (ctx, ww, hh) => { text(ctx, c.text, ww / 2, hh * 0.45, hh * 0.12, { color: '#6d7278', weight: 700 }); }, c.x, c.y, k.T + 1.32, { key: `shield:${c.text}` }); }
        else if (c.kind === 'soic') k.soic(c.n || 8, c.x, c.y, c.lines, { ry: c.ry || 0 });
        else k.quad(c.size, c.x, c.y, c.lines, { legs: c.legs ?? 8, ry: c.ry || 0 });
      }
      for (const [bx, by] of buttons) button(k, bx, by);
      for (const [n, col, bx, by] of leds) k.statusLed(n, col, bx, by, 0);
      extra?.(k);
      return k.build({ name: type });
    },
    setLed(g, n, b) { setStatusLed(g, n, b); },
  };
}

// Arduino Nano Every (Nano form factor)
const NANO_FAR = unique([P('D12', 'D12'), P('D11', 'D11'), P('D10', 'D10'), P('D9', 'D9'), P('D8', 'D8'), P('D7', 'D7'), P('D6', 'D6'), P('D5', 'D5'), P('D4', 'D4'), P('D3', 'D3'), P('D2', 'D2'), P('GND', 'GND'), P('RST', 'RST', 'RESET'), P('D0', 'RX0', 'D0'), P('D1', 'TX1', 'D1')]);
const NANO_NEAR = unique([P('D13', 'D13'), P('3V3', '3V3'), P('AREF', 'AREF', 'NC'), P('A0', 'A0'), P('A1', 'A1'), P('A2', 'A2'), P('A3', 'A3'), P('A4', 'A4'), P('A5', 'A5'), P('A6', 'A6'), P('A7', 'A7'), P('5V', '5V'), P('RST_b', 'RST', 'RESET'), P('GND_b', 'GND', 'GND'), P('VIN', 'VIN')]);
const nanoEvery = devBoard({
  type: 'arduino-nano-every', name: 'Arduino Nano Every', mcu: MCU.atmega4809, color: '#3aa0a6',
  description: 'Nano-sized ATmega4809 board (48 KB flash, 6 KB RAM), pin-compatible with the classic Nano. Straddles the breadboard channel.',
  w: 45, d: 18, x0: 4.7, rows: [{ by: 9 + 7.62, pins: NANO_FAR }, { by: 9 - 7.62, pins: NANO_NEAR }], usbAt: [2.6, 9],
  chips: [{ size: 7, x: 24, y: 9, lines: ['ATMEGA4809'], legs: 12 }, { kind: 'soic', x: 13, y: 9, lines: ['SAMD11'], n: 8 }],
  leds: [['PWR', 0x3dff6a, 17, 4.5], ['LED', 0xffa020, 17, 13.5]], buttons: [[34, 9]], label: ['NANO EVERY', 38, 9, 1],
  power: { gnd: 'GND', supplies: [['5V', 5, 0.1], ['3V3', 3.3, 0.6]] }, boardLeds: { power: 'PWR', builtin: 'LED', tx: null },
  specs: { MCU: 'ATmega4809 @ 20 MHz', 'Operating voltage': '5 V', Flash: '48 KB', SRAM: '6 KB', 'Digital I/O': '14 (5 PWM)', 'Analog inputs': '8', Languages: 'Arduino C++' },
});

// Arduino Micro (ATmega32U4)
const MICRO_FAR = unique([P('D12', 'D12'), P('D11', 'D11'), P('D10', 'D10'), P('D9', 'D9'), P('D8', 'D8'), P('D7', 'D7'), P('D6', 'D6'), P('D5', 'D5'), P('D4', 'D4'), P('D3', 'D3 SCL', 'D3'), P('D2', 'D2 SDA', 'D2'), P('GND', 'GND'), P('RST', 'RST', 'RESET'), P('D0', 'RX', 'D0'), P('D1', 'TX', 'D1'), P('SS', 'SS', 'NC'), P('MOSI', 'MOSI', 'NC')]);
const MICRO_NEAR = unique([P('D13', 'D13'), P('3V3', '3V3'), P('AREF', 'AREF', 'NC'), P('A0', 'A0'), P('A1', 'A1'), P('A2', 'A2'), P('A3', 'A3'), P('A4', 'A4'), P('A5', 'A5'), P('NC', 'NC', 'NC'), P('NC', 'NC', 'NC'), P('5V', '5V'), P('RST_b', 'RST', 'RESET'), P('GND_b', 'GND', 'GND'), P('VIN', 'VIN'), P('MISO', 'MISO', 'NC'), P('SCK', 'SCK', 'NC')]);
const micro = devBoard({
  type: 'arduino-micro', name: 'Arduino Micro', mcu: MCU.atmega32u4, color: '#4f86cf',
  description: 'Breadboard-sized ATmega32U4 board with native USB (Leonardo in a 48 × 18 mm package). Straddles the channel.',
  w: 48, d: 18, x0: 3.6, rows: [{ by: 9 + 7.62, pins: MICRO_FAR }, { by: 9 - 7.62, pins: MICRO_NEAR }], usbAt: [2, 9],
  chips: [{ size: 7, x: 26, y: 9, lines: ['ATMEGA32U4'], legs: 11, ry: Math.PI / 4 }], leds: [['PWR', 0x3dff6a, 14, 5], ['LED', 0xffa020, 14, 13]], buttons: [[38, 9]],
  power: { gnd: 'GND', supplies: [['5V', 5, 0.1], ['3V3', 3.3, 0.6]] },
  specs: { MCU: 'ATmega32U4 @ 16 MHz', 'Operating voltage': '5 V', USB: 'Native (HID)', I2C: 'D2 = SDA, D3 = SCL', Languages: 'Arduino C++' },
});

// Wemos D1 mini (ESP8266)
const D1_LEFT = unique([P('RST', 'RST', 'RESET'), P('A0', 'A0'), P('D0', 'D0'), P('D5', 'D5'), P('D6', 'D6'), P('D7', 'D7'), P('D8', 'D8'), P('3V3', '3V3')]);
const D1_RIGHT = unique([P('TX', 'TX'), P('RX', 'RX'), P('D1', 'D1 SCL', 'D1'), P('D2', 'D2 SDA', 'D2'), P('D3', 'D3'), P('D4', 'D4 LED', 'D4'), P('GND', 'GND'), P('5V', '5V', 'VIN')]);
const d1mini = devBoard({
  type: 'wemos-d1-mini', name: 'Wemos D1 mini (ESP8266)', mcu: MCU.esp8266, color: '#3d4148',
  description: 'Tiny ESP8266 Wi-Fi board (34 × 26 mm), same D-pin names as the NodeMCU. Sits across the breadboard channel (rows b and i).',
  w: 34.2, d: 25.6, x0: 8, rows: [{ by: 25.6 / 2 + 11.43, pins: D1_RIGHT.slice().reverse() }, { by: 25.6 / 2 - 11.43, pins: D1_LEFT }], usbAt: [2.2, 12.8],
  chips: [{ kind: 'shield', w: 12, d: 15, x: 26, y: 12.8, text: 'ESP-12F' }, { kind: 'soic', x: 11, y: 12.8, lines: ['CH340C'], n: 16, ry: Math.PI / 2 }],
  leds: [['LED', 0x3d7dff, 30, 4]], buttons: [[4.5, 4]], label: ['WEMOS D1 mini', 17, 22, 0.9],
  power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['VIN', 5, 0.3]] }, boardLeds: { power: null, builtin: 'LED', tx: null },
  specs: { MCU: 'ESP8266EX @ 80/160 MHz', 'Logic level': '3.3 V', GPIO: '11 + A0', Wireless: 'Wi-Fi 802.11 b/g/n', Languages: 'Arduino C++, MicroPython' },
});

// ESP32-S3 DevKitC-1 (2 × 22)
const S3_LEFT = unique([P('3V3', '3V3'), P('3V3', '3V3'), P('RST', 'RST', 'EN'), ...[4, 5, 6, 7, 15, 16, 17, 18, 8, 3, 46, 9, 10, 11, 12, 13, 14].map((g) => P(`GPIO${g}`, `${g}`)), P('5V', '5V', 'VIN'), P('GND', 'GND')]);
const S3_RIGHT = unique([P('GND', 'GND'), P('TX', 'TX', 'GPIO43'), P('RX', 'RX', 'GPIO44'), ...[1, 2, 42, 41, 40, 39, 38, 37, 36, 35, 0, 45, 48, 47, 21, 20, 19].map((g) => P(`GPIO${g}`, `${g}`)), P('GND', 'GND'), P('GND', 'GND')]);
const esp32s3 = devBoard({
  type: 'esp32-s3-devkitc', name: 'ESP32-S3 DevKitC-1', mcu: MCU.esp32s3, color: '#3d4148',
  description: 'Dual-core ESP32-S3 (Wi-Fi + BLE 5, USB OTG) with an RGB LED on GPIO48. 3.3 V logic. Fits across a breadboard (rows b and i).',
  w: 62.7, d: 25.4, x0: 4.4, rows: [{ by: 25.4 / 2 + 11.43, pins: S3_RIGHT.slice().reverse() }, { by: 25.4 / 2 - 11.43, pins: S3_LEFT }], usbAt: [2.2, 12.7], usbKind: 'usbc',
  chips: [{ kind: 'shield', w: 18, d: 15.5, x: 47, y: 12.7, text: 'ESP32-S3-WROOM-1' }, { kind: 'soic', x: 12, y: 18, lines: ['CP2102N'], n: 16 }],
  leds: [['LED', 0xffffff, 30, 8], ['PWR', 0xff4040, 22, 8]], buttons: [[8, 6], [8, 19]],
  power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['VIN', 5, 0.3]] }, boardLeds: { power: 'PWR', builtin: 'LED', tx: null },
  specs: { MCU: 'ESP32-S3 dual Xtensa LX7 @ 240 MHz', 'Logic level': '3.3 V', Wireless: 'Wi-Fi 4 + Bluetooth 5 LE', ADC: '12-bit (GPIO1–20)', USB: 'Native USB OTG', Languages: 'Arduino C++, MicroPython' },
});

// ESP32-C3 SuperMini (2 × 8)
const C3_LEFT = unique([P('5V', '5V', 'VIN'), P('GND', 'GND'), P('3V3', '3V3'), P('GPIO4', '4'), P('GPIO3', '3'), P('GPIO2', '2'), P('GPIO1', '1'), P('GPIO0', '0')]);
const C3_RIGHT = unique([P('GPIO5', '5'), P('GPIO6', '6'), P('GPIO7', '7'), P('GPIO8', '8 SDA', 'GPIO8'), P('GPIO9', '9 SCL', 'GPIO9'), P('GPIO10', '10'), P('GPIO20', 'RX', 'GPIO20'), P('GPIO21', 'TX', 'GPIO21')]);
const esp32c3 = devBoard({
  type: 'esp32-c3-supermini', name: 'ESP32-C3 SuperMini', mcu: MCU.esp32c3, color: '#3d4148',
  description: 'Thumb-sized RISC-V ESP32-C3 board (22.5 × 18 mm) with Wi-Fi + BLE and USB-C. Blue LED on GPIO8 (active LOW).',
  w: 22.5, d: 18, x0: 2.36, rows: [{ by: 9 + 7.62, pins: C3_RIGHT.slice().reverse() }, { by: 9 - 7.62, pins: C3_LEFT }], usbAt: [-1, 9, 0], usbKind: 'usbc',
  chips: [{ size: 5, x: 11, y: 9, lines: ['ESP32-C3'], legs: 8 }], leds: [['LED', 0x3d7dff, 17, 13], ['PWR', 0xff4040, 17, 5]], buttons: [[5, 4.5], [5, 13.5]],
  power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['VIN', 5, 0.3]] }, boardLeds: { power: 'PWR', builtin: 'LED', tx: null },
  specs: { MCU: 'ESP32-C3 RISC-V @ 160 MHz', 'Logic level': '3.3 V', Wireless: 'Wi-Fi 4 + BLE 5', Size: '22.5 × 18 mm', Languages: 'Arduino C++, MicroPython' },
});

// Seeed XIAO RP2040 / XIAO ESP32C3 (2 × 7)
const XIAO_L = (net) => unique([P('D0', 'D0 A0', net(26)), P('D1', 'D1 A1', net(27)), P('D2', 'D2 A2', net(28)), P('D3', 'D3', net(29)), P('D4', 'D4 SDA', net(6)), P('D5', 'D5 SCL', net(7)), P('D6', 'D6 TX', net(0))]);
const XIAO_R = (net) => unique([P('5V', '5V', 'VBUS'), P('GND', 'GND'), P('3V3', '3V3'), P('D10', 'D10 MOSI', net(3)), P('D9', 'D9 MISO', net(4)), P('D8', 'D8 SCK', net(2)), P('D7', 'D7 RX', net(1))]);
const xiaoRp = devBoard({
  type: 'xiao-rp2040', name: 'Seeed XIAO RP2040', mcu: { ...MCU.rp2040, i2c: { sda: 'GP6', scl: 'GP7' }, constants: { ...MCU.rp2040.constants, SDA: 6, SCL: 7 } }, color: '#3d4148',
  description: 'Thumbnail-sized RP2040 board (21 × 17.5 mm) with a USB-C port. Pins D0–D10 map to RP2040 GPIOs. MicroPython or Arduino C++.',
  w: 21, d: 17.8, x0: 2.88, rows: [{ by: 8.9 + 7.62, pins: XIAO_R((g) => `GP${g}`).slice().reverse() }, { by: 8.9 - 7.62, pins: XIAO_L((g) => `GP${g}`) }], usbAt: [-0.5, 8.9], usbKind: 'usbc',
  chips: [{ kind: 'shield', w: 11, d: 11, x: 12.5, y: 8.9, text: 'XIAO RP2040' }], leds: [['LED', 0x3dff6a, 4.5, 4], ['PWR', 0xff4040, 4.5, 13.5]],
  power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['VBUS', 5, 0.3]] }, boardLeds: { power: 'PWR', builtin: 'LED', tx: null },
  specs: { MCU: 'RP2040 @ 133 MHz', 'Logic level': '3.3 V', GPIO: '11 (4 analog)', Size: '21 × 17.5 mm', Languages: 'MicroPython, Arduino C++' },
});
const xiaoC3 = devBoard({
  type: 'xiao-esp32c3', name: 'Seeed XIAO ESP32C3', mcu: MCU.esp32c3, color: '#3d4148',
  description: 'XIAO-sized ESP32-C3 with Wi-Fi + BLE and a battery charger. Pins D0–D10 map to ESP32-C3 GPIOs.',
  w: 21, d: 17.8, x0: 2.88, rows: [{ by: 8.9 + 7.62, pins: XIAO_R((g) => `GPIO${{ 1: 20, 2: 8, 3: 10, 4: 9 }[g] ?? g}`).slice().reverse() }, { by: 8.9 - 7.62, pins: XIAO_L((g) => `GPIO${{ 26: 2, 27: 3, 28: 4, 29: 5, 6: 6, 7: 7, 0: 21 }[g] ?? g}`) }], usbAt: [-0.5, 8.9], usbKind: 'usbc',
  chips: [{ kind: 'shield', w: 11, d: 11, x: 12.5, y: 8.9, text: 'XIAO ESP32C3' }], leds: [['LED', 0x3d7dff, 4.5, 4], ['PWR', 0xff4040, 4.5, 13.5]],
  power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['VBUS', 5, 0.3]] }, boardLeds: { power: 'PWR', builtin: 'LED', tx: null },
  specs: { MCU: 'ESP32-C3 @ 160 MHz', 'Logic level': '3.3 V', Wireless: 'Wi-Fi + BLE 5', Languages: 'Arduino C++, MicroPython' },
});

// STM32 Blue Pill (2 × 20)
const BP_TOP = unique([P('PB12', 'B12'), P('PB13', 'B13'), P('PB14', 'B14'), P('PB15', 'B15'), P('PA8', 'A8'), P('PA9', 'A9'), P('PA10', 'A10'), P('PA11', 'A11'), P('PA12', 'A12'), P('PA15', 'A15'),
  P('PB3', 'B3'), P('PB4', 'B4'), P('PB5', 'B5'), P('PB6', 'B6 SCL', 'PB6'), P('PB7', 'B7 SDA', 'PB7'), P('PB8', 'B8'), P('PB9', 'B9'), P('5V', '5V'), P('GND', 'G', 'GND'), P('3V3', '3.3', '3V3')]);
const BP_BOT = unique([P('VBAT', 'VB', 'NC'), P('PC13', 'C13'), P('PC14', 'C14'), P('PC15', 'C15'), P('PA0', 'A0'), P('PA1', 'A1'), P('PA2', 'A2'), P('PA3', 'A3'), P('PA4', 'A4'), P('PA5', 'A5'),
  P('PA6', 'A6'), P('PA7', 'A7'), P('PB0', 'B0'), P('PB1', 'B1'), P('PB10', 'B10'), P('PB11', 'B11'), P('RST', 'R', 'RESET'), P('3V3', '3.3', '3V3'), P('GND', 'G', 'GND'), P('GND', 'G', 'GND')]);
const bluePill = devBoard({
  type: 'stm32-bluepill', name: 'STM32 Blue Pill (STM32F103)', mcu: MCU.stm32f103, color: '#2f6fb8',
  description: 'STM32F103C8 Arm Cortex-M3 at 72 MHz (STM32duino core): 3.3 V logic, 12-bit ADC, many 5 V-tolerant pins. LED on PC13 (active LOW).',
  w: 53, d: 22.6, x0: 2.4, rows: [{ by: 11.3 + 7.62, pins: BP_TOP }, { by: 11.3 - 7.62, pins: BP_BOT }], usbAt: [53, 11.3, Math.PI],
  chips: [{ size: 7, x: 30, y: 11.3, lines: ['STM32F103', 'C8T6'], legs: 12, ry: Math.PI / 4 }], leds: [['PWR', 0xff4040, 16, 8], ['LED', 0x3dff6a, 16, 14]], buttons: [[42, 11.3]],
  extra(k) { k.header(4, 4, 11.3 + 1.5 * PITCH, { dir: 'y', pins: 'up' }); for (let i = 0; i < 2; i++) k.header(3, 8 + i * 4, 9, { dir: 'y', pins: 'up', height: 6 }); },
  power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['5V', 5, 0.3]] }, boardLeds: { power: 'PWR', builtin: 'LED', tx: null },
  specs: { MCU: 'STM32F103C8T6 Cortex-M3 @ 72 MHz', 'Logic level': '3.3 V (many pins 5 V tolerant)', Flash: '64 KB', ADC: '12-bit, 10 channels', Languages: 'Arduino C++ (STM32duino)' },
});

// Raspberry Pi Zero 2 W and Pi 5 (same 40-pin header as the Pi 4)
const piVariant = (base, { type, name, description, mcu, w, d, build, specs }) => ({
  ...base, type, name, description, mcu, specs,
  summary: () => `${name} · Python`,
  build() { const g = base.build(); build?.(g, w, d); return g; },
});
const pi5 = piVariant(raspberryPi4, {
  type: 'rpi5', name: 'Raspberry Pi 5', mcu: MCU.bcm2712,
  description: 'Quad-core 2.4 GHz Raspberry Pi 5 (BCM2712) with the same 40-pin GPIO header: program it in Python (gpiozero / RPi.GPIO via lgpio).',
  specs: { CPU: '4× Cortex-A76 @ 2.4 GHz', RAM: '4 / 8 GB LPDDR4X', GPIO: '26 pins, 3.3 V', Power: '5 V / 5 A USB-C', Languages: 'Python 3 (gpiozero, RPi.GPIO)' },
});


export const BOARDS2 = [leonardo, unoR4Minima, unoR4Wifi, nanoEvery, micro, d1mini, esp32s3, esp32c3, xiaoRp, xiaoC3, bluePill, pi5, raspberryPiZero2];
