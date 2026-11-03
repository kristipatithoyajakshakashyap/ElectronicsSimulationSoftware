// Microcontroller boards built with the PartKit: Nano, Mega 2560, ESP32 DevKit V1, NodeMCU (ESP8266), Raspberry Pi Pico.
// Pinouts follow the real boards; plug-in boards straddle the breadboard like the real thing.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PartKit, KM, setStatusLed } from '../kit/kit.js';
import { specPins, PITCH } from '../kit/geom.js';
import { text } from '../../render/textures.ts';
import { MCU } from './mcu.js';

const IN = 25.4;

/** Header pin tuple: [id, label, net]. Nets that are MCU pins or supplies get names. */
const P = (id, label, net = id) => [id, label, net];
const unique = (rows) => {
  // Duplicate ids (several GND pins) get suffixes; their net name stays the same.
  const seen = {};
  return rows.map(([id, label, net]) => {
    seen[id] = (seen[id] || 0) + 1;
    return [seen[id] > 1 ? `${id}_${seen[id]}` : id, label, net];
  });
};

/** Pins with the same net name are tied together on the board. */
function sameNetGroups(pins) {
  const by = {};
  for (const p of pins) if (p.net && !/^(NC|RSV)$/.test(p.net)) (by[p.net] ||= []).push(p.id);
  return Object.values(by).filter((g) => g.length > 1);
}

function micro(k, bx, by, { ry = 0 } = {}) {
  k.feature('usb', 'USB port', bx, by, 3, 'Programs the board and powers it from your computer.');
  // Micro-USB receptacle (steel) overhanging the board edge.
  k.box(7.5, 2.7, 5.8, KM.steel, bx, by, { ry, round: 0.6 });
  k.box(0.3, 1.6, 5.0, KM.black, bx - 3.9, by, { y0: k.T + 0.55 });
}

function tactile(k, bx, by, cap = KM.dark) {
  k.feature('button', 'Button', bx, by, 2.4, 'Reset / BOOT push button.');
  k.box(3.6, 1.4, 3.0, KM.lightGray, bx, by, { round: 0.3 });
  k.box(1.6, 0.8, 1.2, cap, bx, by, { y0: k.T + 1.4, round: 0.2 });
}

function boardDef({ type, name, description, mcu, spec, power, boardLeds, build, leaded = true, groups }) {
  const pins = specPins(spec);
  return {
    type, name, category: 'Microcontrollers', description, leaded, insertDepth: leaded ? 2.5 : undefined,
    simulated: true, mcu, power, boardLeds, defaults: {},
    pins: () => pins,
    groups: () => [...sameNetGroups(pins), ...(groups || [])],
    summary: () => `${name} · ${mcu.name}`,
    build(props) {
      const k = new PartKit(props?.headers ? { ...spec, headerMode: props.headers } : spec).pcb();
      build(k);
      return k.build({ name: type });
    },
    setLed(g, n, b) { setStatusLed(g, n, b); },
  };
}

// ---------------------------------------------------------------- Arduino Nano
const NANO_FAR = unique([P('D12', 'D12'), P('D11', 'D11 ~'), P('D10', 'D10 ~'), P('D9', 'D9 ~'), P('D8', 'D8'), P('D7', 'D7'), P('D6', 'D6 ~'), P('D5', 'D5 ~'),
  P('D4', 'D4'), P('D3', 'D3 ~'), P('D2', 'D2'), P('GND', 'GND'), P('RST', 'RESET', 'RESET'), P('D0', 'D0 / RX'), P('D1', 'D1 / TX')]);
const NANO_NEAR = unique([P('D13', 'D13 / LED'), P('3V3', '3.3V'), P('AREF', 'AREF'), P('A0', 'A0'), P('A1', 'A1'), P('A2', 'A2'), P('A3', 'A3'), P('A4', 'A4 / SDA'),
  P('A5', 'A5 / SCL'), P('A6', 'A6 (analog only)'), P('A7', 'A7 (analog only)'), P('5V', '5V'), P('RST', 'RESET', 'RESET'), P('GND', 'GND'), P('VIN', 'VIN')]);
NANO_NEAR.forEach((p) => { if (p[0] === 'RST' || p[0] === 'GND') p[0] += '_b'; });
const nanoSpec = {
  w: 43.18, d: 18.54, color: '#4f86cf', lift: 2.5, corner: 0.8,
  headers: [
    { kind: 'lead', bx: 3.81, by: 18.54 / 2 + 7.62, dir: 'x', pins: NANO_FAR },
    { kind: 'lead', bx: 3.81, by: 18.54 / 2 - 7.62, dir: 'x', pins: NANO_NEAR },
  ],
  draw(P2) {
    for (let i = 0; i < 15; i++) {
      for (const [row, by] of [[NANO_FAR, 18.54 / 2 + 7.62], [NANO_NEAR, 18.54 / 2 - 7.62]]) {
        P2.circle(3.81 + i * PITCH, by, 0.95, { fill: '#e7c86e' });
        P2.circle(3.81 + i * PITCH, by, 0.5, { fill: '#2a2c2f' });
        const lab = row[i][1].split(' ')[0];
        P2.text(lab, 3.81 + i * PITCH, by + (by > 9 ? -2.0 : 2.0), 0.85, { rotate: -Math.PI / 2, align: by > 9 ? 'right' : 'left' });
      }
    }
    P2.text('NANO V3', 35.5, 14.6, 1.3, { weight: 900 });
    P2.text('TX RX L PWR', 15.5, 12.8, 0.7);
  },
};
const nano = boardDef({
  type: 'arduino-nano', name: 'Arduino Nano', mcu: MCU.atmega328p_nano,
  description: 'Breadboard-friendly ATmega328P board (5 V, 14 digital, 8 analog). Straddles the center channel.',
  spec: nanoSpec, power: { gnd: 'GND', supplies: [['5V', 5, 0.1], ['3V3', 3.3, 0.6]] }, boardLeds: { power: 'PWR', builtin: 'L', tx: 'TX' },
  build(k) {
    micro(k, 2.5, 9.27);
    k.quad(7, 21.5, 9.27, ['MEGA328P', 'AU 2041'], { ry: Math.PI / 4, legs: 8 });
    tactile(k, 29, 9.27);
    k.smd('X', 14, 9.27, 1);
    k.header(3, 39.4, 12.8, { dir: 'y', rows: 2, pins: 'up', height: 6 });
    for (const [n, c, bx] of [['TX', 0xffd040, 13], ['RX', 0xffd040, 14.6], ['L', 0xffa020, 16.2], ['PWR', 0x3dff6a, 17.8]]) k.statusLed(n, c, bx, 11.4, 1);
    [[10, 6], [11.5, 6], [25, 4.5], [25, 14], [33.5, 5], [33.5, 13.5], [18, 4.5], [18, 14]].forEach(([x, y], i) => k.smd(i % 2 ? 'C' : 'R', x, y, i % 3 === 0 ? 1 : 0));
    k.soic(8, 8.5, 9.27, ['AMS1117'], { ry: Math.PI / 2 });
  },
});

// ---------------------------------------------------------------- Arduino Pro Mini (5 V / 16 MHz)
const MINI_FAR = unique([P('D1', 'TXO (D1)', 'D1'), P('D0', 'RXI (D0)', 'D0'), P('RST', 'RST', 'RESET'), P('GND', 'GND'), P('D2', 'D2'), P('D3', 'D3 ~'),
  P('D4', 'D4'), P('D5', 'D5 ~'), P('D6', 'D6 ~'), P('D7', 'D7'), P('D8', 'D8'), P('D9', 'D9 ~')]);
const MINI_NEAR = unique([P('RAW', 'RAW (6–12 V in)', 'VIN'), P('GND_b', 'GND', 'GND'), P('RST_b', 'RST', 'RESET'), P('VCC', 'VCC (5 V)', '5V'), P('A3', 'A3'), P('A2', 'A2'),
  P('A1', 'A1'), P('A0', 'A0'), P('D13', 'D13 / LED'), P('D12', 'D12'), P('D11', 'D11 ~'), P('D10', 'D10 ~')]);
const miniSpec = {
  w: 33, d: 18, color: '#2f6fb8', lift: 2.5, corner: 0.6, key: 'promini',
  headers: [
    { kind: 'lead', bx: 2.5, by: 9 + 7.62, dir: 'x', pins: MINI_FAR },
    { kind: 'lead', bx: 2.5, by: 9 - 7.62, dir: 'x', pins: MINI_NEAR },
  ],
  draw(P2) {
    for (let i = 0; i < 12; i++) {
      for (const [row, by] of [[MINI_FAR, 9 + 7.62], [MINI_NEAR, 9 - 7.62]]) {
        P2.circle(2.5 + i * PITCH, by, 0.9, { fill: '#e7c86e' });
        P2.circle(2.5 + i * PITCH, by, 0.45, { fill: '#2a2c2f' });
        const lab = row[i][1].split(' ')[0];
        P2.text(lab, 2.5 + i * PITCH, by + (by > 9 ? -1.8 : 1.8), 0.7, { rotate: -Math.PI / 2, align: by > 9 ? 'right' : 'left' });
      }
    }
    P2.text('PRO MINI', 16, 9, 1.1, { weight: 900 });
    P2.text('5V 16M', 16, 7.3, 0.7);
  },
};
const proMini = boardDef({
  type: 'arduino-pro-mini', name: 'Arduino Pro Mini (5 V)', mcu: MCU.atmega328p_nano,
  description: 'Tiny ATmega328P board without USB (program it through an FTDI adapter). 5 V / 16 MHz, same pins as the Nano. Straddles the breadboard channel.',
  spec: miniSpec, power: { gnd: 'GND', supplies: [['5V', 5, 0.15]] }, boardLeds: { power: 'PWR', builtin: 'L', tx: null },
  build(k) {
    k.quad(7, 18, 11.5, ['MEGA328P', 'AU'], { ry: Math.PI / 4, legs: 8 });
    k.smd('X', 26, 9, 1);
    tactile(k, 9, 9);
    k.soic(4, 26, 3.5, ['MIC5205'], {});
    k.statusLed('PWR', 0xff4040, 5, 12, 1);
    k.statusLed('L', 0x3dff6a, 5, 6, 1);
    // FTDI programming header on the short edge.
    k.header(6, 32, 15.35, { dir: 'y', pins: 'up', height: 6 });
    [[12, 5], [14, 5], [22, 14], [30, 5]].forEach(([x, y], i) => k.smd(i % 2 ? 'C' : 'R', x, y, 0));
  },
});
proMini.specs = { MCU: 'ATmega328P @ 16 MHz', 'Operating voltage': '5 V', 'RAW input': '6–12 V', 'Digital I/O': '14 (6 PWM)', 'Analog inputs': '8 (A4–A7 on inner pads)', Size: '33 × 18 mm', Programming: 'FTDI USB-serial adapter' };

// ---------------------------------------------------------------- ESP32 DevKit V1 (30 pin)
const ESP_FAR = unique([P('VIN', 'VIN (5 V)', 'VIN'), P('GND', 'GND'), P('D13', 'GPIO13', 'GPIO13'), P('D12', 'GPIO12', 'GPIO12'), P('D14', 'GPIO14', 'GPIO14'),
  P('D27', 'GPIO27', 'GPIO27'), P('D26', 'GPIO26', 'GPIO26'), P('D25', 'GPIO25', 'GPIO25'), P('D33', 'GPIO33', 'GPIO33'), P('D32', 'GPIO32', 'GPIO32'),
  P('D35', 'GPIO35 (input only)', 'GPIO35'), P('D34', 'GPIO34 (input only)', 'GPIO34'), P('VN', 'VN / GPIO39 (input only)', 'GPIO39'), P('VP', 'VP / GPIO36 (input only)', 'GPIO36'), P('EN', 'EN (reset)', 'EN')]);
const ESP_NEAR = unique([P('3V3', '3.3V'), P('GND', 'GND'), P('D15', 'GPIO15', 'GPIO15'), P('D2', 'GPIO2 / LED', 'GPIO2'), P('D4', 'GPIO4', 'GPIO4'),
  P('RX2', 'RX2 / GPIO16', 'GPIO16'), P('TX2', 'TX2 / GPIO17', 'GPIO17'), P('D5', 'GPIO5', 'GPIO5'), P('D18', 'GPIO18', 'GPIO18'), P('D19', 'GPIO19', 'GPIO19'),
  P('D21', 'GPIO21 / SDA', 'GPIO21'), P('RX0', 'RX0 / GPIO3', 'GPIO3'), P('TX0', 'TX0 / GPIO1', 'GPIO1'), P('D22', 'GPIO22 / SCL', 'GPIO22'), P('D23', 'GPIO23', 'GPIO23')]);
ESP_NEAR.forEach((p) => { if (p[0] === 'GND') p[0] = 'GND_b'; });
const espSpec = {
  w: 51.5, d: 28.4, color: '#3d4148', silk: '#f2f4f6', lift: 2.5, corner: 1,
  headers: [
    { kind: 'lead', bx: 7.97, by: 28.4 / 2 + 12.7, dir: 'x', pins: ESP_FAR },
    { kind: 'lead', bx: 7.97, by: 28.4 / 2 - 12.7, dir: 'x', pins: ESP_NEAR },
  ],
  draw(P2) {
    for (let i = 0; i < 15; i++) {
      for (const [row, by] of [[ESP_FAR, 28.4 / 2 + 12.7], [ESP_NEAR, 28.4 / 2 - 12.7]]) {
        P2.circle(7.97 + i * PITCH, by, 0.95, { fill: '#e7c86e' });
        P2.circle(7.97 + i * PITCH, by, 0.5, { fill: '#2a2c2f' });
        P2.text(row[i][0], 7.97 + i * PITCH, by + (by > 14 ? -1.9 : 1.9), 0.8, { rotate: -Math.PI / 2, align: by > 14 ? 'right' : 'left' });
      }
    }
    P2.text('ESP32 DEVKIT V1', 20, 8.6, 1.1);
    P2.text('EN', 4.5, 21.5, 0.9); P2.text('BOOT', 4.8, 6.2, 0.9);
  },
};
const esp32 = boardDef({
  type: 'esp32-devkit', name: 'ESP32 DevKit V1', mcu: MCU.esp32,
  description: 'Dual-core 240 MHz Wi-Fi + Bluetooth board. 3.3 V logic, 12-bit ADC (0–4095), PWM on most pins.',
  spec: espSpec, power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['VIN', 5, 0.3]] }, boardLeds: { power: 'PWR', builtin: 'LED', tx: 'TX' },
  build(k) {
    micro(k, 2.2, 14.2);
    // ESP-WROOM-32 module: blue-gray PCB carrier, steel RF shield with marking, PCB antenna overhang.
    k.box(18, 0.8, 25.5, KM.dark, 39.5, 14.2, { round: 0.2 });
    k.box(15.6, 2.6, 17.6, KM.steel, 37.4, 14.2, { y0: k.T + 0.8, round: 0.4 });
    k.decal(14, 15.5, (ctx, w, h) => {
      text(ctx, 'ESP32-WROOM-32', w / 2, h * 0.22, h * 0.075, { color: '#6d7278', weight: 700, rotate: 0 });
      text(ctx, 'Wi-Fi + BT', w / 2, h * 0.36, h * 0.06, { color: '#7d8288', weight: 600 });
      ctx.strokeStyle = '#8d9298'; ctx.lineWidth = 3; ctx.strokeRect(w * 0.1, h * 0.5, w * 0.8, h * 0.38);
    }, 37.4, 14.2, k.T + 3.4, { ry: Math.PI / 2 });
    k.decal(6, 17, (ctx, w, h) => {
      ctx.strokeStyle = '#d6b35c'; ctx.lineWidth = w * 0.06;
      ctx.beginPath(); for (let i = 0; i < 6; i++) { const y = h * (0.1 + i * 0.15); ctx.lineTo(w * 0.15, y); ctx.lineTo(w * 0.85, y); ctx.lineTo(w * 0.85, y + h * 0.075); ctx.lineTo(w * 0.15, y + h * 0.075); } ctx.stroke();
    }, 47.6, 14.2, k.T + 0.82);
    tactile(k, 5, 22); tactile(k, 5, 6.5);
    k.soic(8, 13, 14.2, ['CP2102'], { ry: 0 });
    k.soic(4, 21, 20.5, ['AMS1117'], {});
    k.statusLed('PWR', 0xff4040, 21, 8, 0);
    k.statusLed('LED', 0x3d7dff, 24, 8, 0);
    k.statusLed('TX', 0x3d7dff, 18, 8, 0);
    [[17, 22], [25.5, 22], [25.5, 17], [17, 10.5], [29, 10.5], [29, 22]].forEach(([x, y], i) => k.smd(i % 2 ? 'C' : 'R', x, y, i % 3 ? 0 : 1));
  },
});

// ---------------------------------------------------------------- NodeMCU v2 (ESP8266)
const MCU_FAR = unique([P('VIN', 'Vin (5 V)', 'VIN'), P('GND', 'GND'), P('RST', 'RST', 'RESET'), P('EN', 'EN', 'EN'), P('3V3', '3.3V'), P('GND', 'GND'),
  P('CLK', 'CLK (flash)', 'NC'), P('SD0', 'SD0 (flash)', 'NC'), P('CMD', 'CMD (flash)', 'NC'), P('SD1', 'SD1 (flash)', 'NC'), P('SD2', 'SD2', 'NC'),
  P('SD3', 'SD3', 'NC'), P('RSV', 'Reserved', 'NC'), P('RSV', 'Reserved', 'NC'), P('A0', 'A0 (0–3.3 V)')]);
const MCU_NEAR = unique([P('3V3', '3.3V'), P('GND', 'GND'), P('TX', 'TX / GPIO1'), P('RX', 'RX / GPIO3'), P('D8', 'D8 / GPIO15'), P('D7', 'D7 / GPIO13'),
  P('D6', 'D6 / GPIO12'), P('D5', 'D5 / GPIO14'), P('GND', 'GND'), P('3V3', '3.3V'), P('D4', 'D4 / GPIO2 / LED'), P('D3', 'D3 / GPIO0'),
  P('D2', 'D2 / GPIO4 / SDA'), P('D1', 'D1 / GPIO5 / SCL'), P('D0', 'D0 / GPIO16')]);
MCU_NEAR.forEach((p) => { if (/^(GND|3V3)/.test(p[0])) p[0] += 'b'; });
const nodemcuSpec = {
  w: 48.3, d: 25.9, color: '#3d4148', silk: '#f2f4f6', lift: 2.5, corner: 1,
  headers: [
    { kind: 'lead', bx: 6.38, by: 25.9 / 2 + 11.43, dir: 'x', pins: MCU_FAR },
    { kind: 'lead', bx: 6.38, by: 25.9 / 2 - 11.43, dir: 'x', pins: MCU_NEAR },
  ],
  draw(P2) {
    for (let i = 0; i < 15; i++) {
      for (const [row, by] of [[MCU_FAR, 25.9 / 2 + 11.43], [MCU_NEAR, 25.9 / 2 - 11.43]]) {
        P2.circle(6.38 + i * PITCH, by, 0.95, { fill: '#e7c86e' });
        P2.circle(6.38 + i * PITCH, by, 0.5, { fill: '#2a2c2f' });
        P2.text(row[i][0].replace(/_\d|b$/, ''), 6.38 + i * PITCH, by + (by > 13 ? -1.9 : 1.9), 0.8, { rotate: -Math.PI / 2, align: by > 13 ? 'right' : 'left' });
      }
    }
    P2.text('NodeMCU', 18, 7.6, 1.3, { weight: 800 });
    P2.text('ESP8266', 18, 5.6, 0.9);
  },
};
const nodemcu = boardDef({
  type: 'nodemcu-esp8266', name: 'NodeMCU ESP8266', mcu: MCU.esp8266,
  description: 'ESP-12E Wi-Fi board (80 MHz). 3.3 V logic, one analog input A0. On-board LED on D4 is active-low.',
  spec: nodemcuSpec, power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['VIN', 5, 0.3]] }, boardLeds: { power: 'PWR', builtin: 'LED', tx: 'TX' },
  build(k) {
    micro(k, 2.2, 12.95);
    k.box(16, 0.8, 24, KM.dark, 37, 12.95);
    k.box(12, 2.4, 15, KM.steel, 35, 12.95, { y0: k.T + 0.8, round: 0.4 });
    k.decal(11, 13.5, (ctx, w, h) => {
      text(ctx, 'ESP8266MOD', w / 2, h * 0.3, h * 0.11, { color: '#6d7278', weight: 700 });
      text(ctx, 'AI-THINKER', w / 2, h * 0.5, h * 0.08, { color: '#7d8288', weight: 600 });
    }, 35, 12.95, k.T + 3.2, { ry: Math.PI / 2 });
    k.decal(5, 15, (ctx, w, h) => {
      ctx.strokeStyle = '#d6b35c'; ctx.lineWidth = w * 0.07;
      ctx.beginPath(); for (let i = 0; i < 5; i++) { const y = h * (0.1 + i * 0.18); ctx.lineTo(w * 0.15, y); ctx.lineTo(w * 0.85, y); ctx.lineTo(w * 0.85, y + h * 0.09); ctx.lineTo(w * 0.15, y + h * 0.09); } ctx.stroke();
    }, 43.5, 12.95, k.T + 0.82);
    tactile(k, 6, 19); tactile(k, 6, 6.5);
    k.soic(16, 15, 12.95, ['CH340G'], { ry: Math.PI / 2 });
    k.soic(4, 23, 19, ['AMS1117'], {});
    k.statusLed('PWR', 0x3dff6a, 23, 7, 0);
    k.statusLed('LED', 0x3d7dff, 41, 5, 0);
    k.statusLed('TX', 0x3d7dff, 26, 7, 0);
  },
});

// ---------------------------------------------------------------- Raspberry Pi Pico
const PICO_NEAR = unique([P('GP0', 'GP0'), P('GP1', 'GP1'), P('GND', 'GND'), P('GP2', 'GP2'), P('GP3', 'GP3'), P('GP4', 'GP4 / SDA'), P('GP5', 'GP5 / SCL'), P('GND', 'GND'),
  P('GP6', 'GP6'), P('GP7', 'GP7'), P('GP8', 'GP8'), P('GP9', 'GP9'), P('GND', 'GND'), P('GP10', 'GP10'), P('GP11', 'GP11'), P('GP12', 'GP12'), P('GP13', 'GP13'),
  P('GND', 'GND'), P('GP14', 'GP14'), P('GP15', 'GP15')]);
const PICO_FAR = unique([P('VBUS', 'VBUS (5 V)'), P('VSYS', 'VSYS'), P('GND', 'GND'), P('3V3_EN', '3V3_EN', 'NC'), P('3V3', '3V3 (out)'), P('ADC_VREF', 'ADC_VREF', 'NC'),
  P('GP28', 'GP28 / A2'), P('AGND', 'AGND', 'GND'), P('GP27', 'GP27 / A1'), P('GP26', 'GP26 / A0'), P('RUN', 'RUN', 'RESET'), P('GP22', 'GP22'), P('GND', 'GND'),
  P('GP21', 'GP21'), P('GP20', 'GP20'), P('GP19', 'GP19'), P('GP18', 'GP18'), P('GND', 'GND'), P('GP17', 'GP17'), P('GP16', 'GP16')]);
PICO_FAR.forEach((p) => { if (p[0].startsWith('GND')) p[0] = `F${p[0]}`; });
const picoSpec = {
  w: 51, d: 21, color: '#5fae7a', lift: 2.5, corner: 1,
  headers: [
    { kind: 'lead', bx: 1.37, by: 21 / 2 - 8.89, dir: 'x', pins: PICO_NEAR },
    { kind: 'lead', bx: 1.37, by: 21 / 2 + 8.89, dir: 'x', pins: PICO_FAR },
  ],
  holes: [[2, 4.8, 1.05], [2, 16.2, 1.05], [49, 4.8, 1.05], [49, 16.2, 1.05]],
  draw(P2) {
    for (let i = 0; i < 20; i++) {
      for (const [rowPins, by, num] of [[PICO_NEAR, 21 / 2 - 8.89, i + 1], [PICO_FAR, 21 / 2 + 8.89, 40 - i]]) {
        const x = 1.37 + i * PITCH;
        // Castellated pads, with the pin number outside and the GPIO name toward the middle of the board.
        P2.circle(x, by, 0.85, { fill: '#e7c86e' });
        P2.circle(x, by, 0.45, { fill: '#2a2c2f' });
        const lab = rowPins[i][1].split(' ')[0].replace('ADC_VREF', 'VREF').replace('3V3_EN', '3V3E');
        const near = by < 10;
        const gnd = /GND/.test(lab);
        if (gnd) P2.rect(x - 0.95, by + (near ? 1.1 : -4.3), 1.9, 3.2, { fill: 'rgba(30,40,34,0.55)' });
        P2.text(lab, x, by + (near ? 1.35 : -1.35), 0.72, { rotate: -Math.PI / 2, align: near ? 'left' : 'right', weight: 800 });
      }
    }
    P2.text(arguments[1] || 'Raspberry Pi Pico', 26, 6.2, 0.95);
    P2.text('©2020', 44, 14.8, 0.65);
    P2.text('BOOTSEL', 10, 15.7, 0.6);
  },
};
const PICO_POWER = { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['VBUS', 5, 0.3], ['VSYS', 4.8, 0.3]] };
function picoBuild(k, wireless, chip = ['RP2-B2', '20/21']) {
  // Soldered 2.54 mm header strips, pins down (Pico H style): it plugs into a breadboard straddling the
  // centre channel; jumper wires can also clip onto the pads from the top.
  k.header(20, 1.37, 21 / 2 - 8.89, { pins: 'down' });
  k.header(20, 1.37, 21 / 2 + 8.89, { pins: 'down' });
  micro(k, 2.6, 10.5);
  k.quad(7, 25, 10.5, chip, { legs: 0 });
  k.soic(8, 34, 10.5, ['W25Q16'], {});
  k.box(4, 1.2, 3, KM.lightGray, 10, 13.5, { round: 0.3 });
  k.box(2.6, 0.6, 2.0, KM.white, 10, 13.5, { y0: k.T + 1.2 });
  k.smd('X', 17, 7, 0);
  k.statusLed('LED', 0x3dff6a, 6.5, 6.4, 0);
  if (wireless) {
    // CYW43439 radio under a steel shield, with the chip antenna at the far end.
    k.box(10.5, 1.3, 10, KM.steel, 43, 10.5, { round: 0.3 });
    k.decal(9, 8.4, (ctx, w, h) => { text(ctx, 'CYW43439', w / 2, h * 0.45, h * 0.12, { color: '#7d8288', weight: 700 }); text(ctx, 'Wi-Fi · BT', w / 2, h * 0.62, h * 0.09, { color: '#8a9096', weight: 600 }); }, 43, 10.5, k.T + 1.32, { key: 'cyw43' });
    k.box(3, 0.9, 1.4, KM.white, 49.3, 10.5, { round: 0.2 });
  } else k.smd('L', 45, 10.5, 0);
  [[14, 15], [19, 15], [30, 15.5], [30, 5.5], [39, 15], [39, 6]].forEach(([x, y], i) => k.smd(i % 2 ? 'C' : 'R', x, y, i % 2));
}
const PICO_SPECS = { MCU: 'RP2040 dual Cortex-M0+ @ 133 MHz', Flash: '2 MB', GPIO: '26 pins, 3.3 V', ADC: '3 × 12-bit (GP26–GP28)', PWM: 'every GPIO', Languages: 'MicroPython, Arduino C++' };
/** Pico-footprint boards (Pico, Pico W, Pico 2, Pico 2 W). */
export function picoBoard({ type, name, description, mcu, label, chip, wireless, specs, color }) {
  const spec = { ...picoSpec, key: type, color: color || picoSpec.color, draw(P2) { picoSpec.draw(P2, label); } };
  const d = boardDef({ type, name, mcu, description, spec, power: PICO_POWER, boardLeds: { power: null, builtin: 'LED', tx: null }, build: (k) => picoBuild(k, wireless, chip) });
  d.specs = specs;
  return d;
}
const pico = boardDef({
  type: 'rpi-pico', name: 'Raspberry Pi Pico', mcu: MCU.rp2040,
  description: 'RP2040 dual-core board. 3.3 V logic, PWM on every GPIO, 3 analog inputs (GP26–GP28). Program it in MicroPython or Arduino C++.',
  spec: picoSpec, power: PICO_POWER, boardLeds: { power: null, builtin: 'LED', tx: null },
  build: (k) => picoBuild(k, false),
});
pico.specs = PICO_SPECS;
const picoW = boardDef({
  type: 'rpi-pico-w', name: 'Raspberry Pi Pico W', mcu: MCU.rp2040,
  description: 'RP2040 board with 2.4 GHz Wi-Fi + Bluetooth (CYW43439). Same pinout as the Pico; the on-board LED is Pin("LED"). MicroPython or Arduino C++.',
  spec: { ...picoSpec, key: 'picow' }, power: PICO_POWER, boardLeds: { power: null, builtin: 'LED', tx: null },
  build: (k) => picoBuild(k, true),
});
picoW.specs = { ...PICO_SPECS, Wireless: '802.11n Wi-Fi, Bluetooth 5.2' };

// ---------------------------------------------------------------- Arduino Mega 2560
const megaTopLow = Array.from({ length: 8 }, (_, i) => [`D${i}`, 2.6 - i * 0.1]);          // D0..D7 (PWM)
const megaTopHigh = [['D8', 1.74], ['D9', 1.64], ['D10', 1.54], ['D11', 1.44], ['D12', 1.34], ['D13', 1.24], ['GND', 1.14], ['AREF', 1.04], ['SDA', 0.94], ['SCL', 0.84]];
const megaComm = Array.from({ length: 8 }, (_, i) => [`D${14 + i}`, 2.74 + i * 0.1]);       // TX3..SCL(21)
const megaPower = [['NC', 1.1], ['IOREF', 1.2], ['RESET', 1.3], ['3V3', 1.4], ['5V', 1.5], ['GND', 1.6], ['GND', 1.7], ['VIN', 1.8]];
const megaA1 = Array.from({ length: 8 }, (_, i) => [`A${i}`, 2.0 + i * 0.1]);
const megaA2 = Array.from({ length: 8 }, (_, i) => [`A${8 + i}`, 2.9 + i * 0.1]);
const megaRows = (list, y) => list.map(([net, x]) => ({ net, x: x * IN, y: y * IN }));
const megaDouble = [];
megaDouble.push({ net: '5V', x: 3.9 * IN, y: 2.0 * IN }, { net: '5V', x: 3.8 * IN, y: 2.0 * IN });
for (let i = 0; i < 16; i++) {
  megaDouble.push({ net: `D${22 + i * 2}`, x: 3.9 * IN, y: (1.9 - i * 0.1) * IN }, { net: `D${23 + i * 2}`, x: 3.8 * IN, y: (1.9 - i * 0.1) * IN });
}
megaDouble.push({ net: 'GND', x: 3.9 * IN, y: 0.3 * IN }, { net: 'GND', x: 3.8 * IN, y: 0.3 * IN });
const megaAll = [...megaRows(megaTopHigh, 2.0), ...megaRows(megaTopLow, 2.0), ...megaRows(megaComm, 2.0), ...megaRows(megaPower, 0.1), ...megaRows(megaA1, 0.1), ...megaRows(megaA2, 0.1), ...megaDouble];
const MEGA = { w: 101.6, d: 53.34 };
const megaPinList = (() => {
  const seen = {};
  return megaAll.map(({ net, x, y }) => {
    seen[net] = (seen[net] || 0) + 1;
    const id = seen[net] > 1 ? `${net}_${seen[net]}` : net;
    const label = { D0: 'D0 / RX0', D1: 'D1 / TX1', D14: 'D14 / TX3', D15: 'D15 / RX3', D16: 'D16 / TX2', D17: 'D17 / RX2', D18: 'D18 / TX1', D19: 'D19 / RX1', D20: 'D20 / SDA', D21: 'D21 / SCL', '3V3': '3.3V' }[net] || net;
    return { id, label, net, x: x - MEGA.w / 2, y: 1.6 + 8.5, z: -(y - MEGA.d / 2), kind: 'socket' };
  });
})();
/** Mega-footprint boards (Mega 2560, Due). */
export function megaBoard({ type, name, description, mcu, label, chip, color, specs, power }) { return {
  type, name, category: 'Microcontrollers', leaded: false, simulated: true, description, mcu, specs,
  power: power || { gnd: 'GND', supplies: [['5V', 5, 0.05], ['3V3', 3.3, 0.5]] }, boardLeds: { power: 'ON', builtin: 'L', tx: 'TX' },
  defaults: {},
  pins: () => megaPinList,
  groups: () => [...sameNetGroups(megaPinList), ['SDA', 'D20'], ['SCL', 'D21']],
  summary: () => `${name} · ${mcu.name}`,
  build() {
    const outline = [[0, 0], [99.06, 0], [101.6, 2.54], [101.6, 50.8], [99.06, 53.34], [0, 53.34]];
    const k = new PartKit({
      w: MEGA.w, d: MEGA.d, color, outline, key: type,
      holes: [[13.97, 2.54, 1.6, 'gold'], [15.24, 50.8, 1.6, 'gold'], [66.04, 7.62, 1.6, 'gold'], [66.04, 35.56, 1.6, 'gold'], [90.17, 50.8, 1.6, 'gold'], [96.52, 2.54, 1.6, 'gold']],
      draw(P2) {
        for (let i = 0; i < 14; i++) P2.trace([[40 + i * 2.3, 46], [40 + i * 2.3, 34 - i * 0.4], [52 + i, 26]]);
        P2.text(label, 56, 40.5, 5.2, { weight: 900 });
        P2.text('DIGITAL', 92, 26, 1.6, { rotate: -Math.PI / 2 });
        P2.text('COMMUNICATION', 79, 45.5, 1.4); P2.text('PWM', 54, 45.5, 1.4); P2.text('ANALOG IN', 72, 7.5, 1.4); P2.text('POWER', 37, 7.5, 1.4);
        for (const [net, x] of [...megaTopHigh, ...megaTopLow, ...megaComm]) P2.text(net.replace(/^D/, ''), x * IN, 48.2, 0.95, { rotate: -Math.PI / 2, align: 'right' });
        for (const [net, x] of [...megaPower, ...megaA1, ...megaA2]) P2.text(net === '3V3' ? '3.3V' : net, x * IN, 5.2, 0.95, { rotate: -Math.PI / 2, align: 'left' });
      },
    }).pcb();
    // Female headers.
    const strip = (list, y, n) => k.header(n, Math.min(...list.map((l) => l[1])) * IN, y * IN, { type: 'female' });
    strip(megaTopHigh, 2.0, 10); strip(megaTopLow.slice().reverse(), 2.0, 8); strip(megaComm, 2.0, 8);
    strip(megaPower, 0.1, 8); strip(megaA1, 0.1, 8); strip(megaA2, 0.1, 8);
    k.header(18, 3.8 * IN, 2.0 * IN, { type: 'female', dir: 'y', rows: 2 });
    // USB-B, barrel jack, chips, reset, crystal, caps.
    k.box(16.3, 10.9, 12, KM.lightGray, 2.3, 38.1, { round: 0.9 });
    k.box(7.4, 11, 12.1, KM.midGray, 6.9, 38.1, { round: 0.9 });
    k.box(14.2, 10.9, 8.9, KM.dark, 4.8, 8.9, { round: 0.7 });
    k.quad(14, 50, 22, chip, { ry: Math.PI / 4, legs: 25 });
    k.quad(5, 21, 33, ['16U2', 'MU'], { ry: Math.PI / 4 });
    k.box(6, 3.1, 6, KM.lightGray, 6.6, 49.2, { round: 0.5 }); k.cyl(1.9, 1.6, KM.red, 6.6, 49.2, { y0: k.T + 3.1 });
    k.ecap(19, 19); k.ecap(26.5, 19);
    k.box(11.2, 3.6, 4.7, KM.lightGray, 34, 30, { round: 1.7 });
    k.header(3, 74, 26.7 + 2.54, { dir: 'y', rows: 2, pins: 'up' });
    for (const [n, c, x, y] of [['L', 0xffa020, 31.6, 43.6], ['TX', 0xffd040, 31.6, 41], ['RX', 0xffd040, 31.6, 38.4], ['ON', 0x3dff6a, 84, 30]]) k.statusLed(n, c, x, y);
    [[26, 46.5], [26, 36], [14.5, 30.4], [36, 37], [44, 39.5], [62, 38], [70, 33], [82, 20], [60, 12], [40, 14]].forEach(([x, y], i) => k.smd(i % 3 ? 'C' : 'R', x, y, i % 2));
    return k.build({ name: type });
  },
  setLed(g, n, b) { setStatusLed(g, n, b); },
}; }
const mega = megaBoard({
  type: 'arduino-mega', name: 'Arduino Mega 2560', mcu: MCU.atmega2560, label: 'MEGA 2560', chip: ['ATMEGA2560', '16AU 2041'], color: '#a9d8db',
  description: 'ATmega2560 board: 54 digital I/O (15 PWM), 16 analog inputs, 4 serial ports. Same shield layout as the Uno.',
});

export const BOARDS = [nano, proMini, mega, esp32, nodemcu, pico, picoW];
