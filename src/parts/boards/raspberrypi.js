// Raspberry Pi single-board computer (Pi 4 Model B) and the Pico W, built with the PartKit.
// The Pi 4 runs Python (RPi.GPIO / gpiozero); its 40-pin male header takes female jumper ends.
import { PartKit, KM, setStatusLed } from '../kit/kit.js';
import { specPins, PITCH } from '../kit/geom.js';
import { text } from '../../render/textures.ts';
import { MCU } from './mcu.js';

/** Physical pin -> [id, label, net] on the 40-pin J8 header. */
const J8 = {
  1: ['3V3', '3V3 (pin 1)', '3V3'], 2: ['5V', '5V (pin 2)', '5V'], 3: ['GPIO2', 'GPIO2 / SDA (pin 3)'], 4: ['5V_b', '5V (pin 4)', '5V'],
  5: ['GPIO3', 'GPIO3 / SCL (pin 5)'], 6: ['GND', 'GND (pin 6)', 'GND'], 7: ['GPIO4', 'GPIO4 (pin 7)'], 8: ['GPIO14', 'GPIO14 / TXD (pin 8)'],
  9: ['GND_9', 'GND (pin 9)', 'GND'], 10: ['GPIO15', 'GPIO15 / RXD (pin 10)'], 11: ['GPIO17', 'GPIO17 (pin 11)'], 12: ['GPIO18', 'GPIO18 / PWM0 (pin 12)'],
  13: ['GPIO27', 'GPIO27 (pin 13)'], 14: ['GND_14', 'GND (pin 14)', 'GND'], 15: ['GPIO22', 'GPIO22 (pin 15)'], 16: ['GPIO23', 'GPIO23 (pin 16)'],
  17: ['3V3_b', '3V3 (pin 17)', '3V3'], 18: ['GPIO24', 'GPIO24 (pin 18)'], 19: ['GPIO10', 'GPIO10 / SPI MOSI (pin 19)'], 20: ['GND_20', 'GND (pin 20)', 'GND'],
  21: ['GPIO9', 'GPIO9 / SPI MISO (pin 21)'], 22: ['GPIO25', 'GPIO25 (pin 22)'], 23: ['GPIO11', 'GPIO11 / SPI SCLK (pin 23)'], 24: ['GPIO8', 'GPIO8 / SPI CE0 (pin 24)'],
  25: ['GND_25', 'GND (pin 25)', 'GND'], 26: ['GPIO7', 'GPIO7 / SPI CE1 (pin 26)'], 27: ['GPIO0', 'GPIO0 / ID_SD (pin 27)'], 28: ['GPIO1', 'GPIO1 / ID_SC (pin 28)'],
  29: ['GPIO5', 'GPIO5 (pin 29)'], 30: ['GND_30', 'GND (pin 30)', 'GND'], 31: ['GPIO6', 'GPIO6 (pin 31)'], 32: ['GPIO12', 'GPIO12 / PWM0 (pin 32)'],
  33: ['GPIO13', 'GPIO13 / PWM1 (pin 33)'], 34: ['GND_34', 'GND (pin 34)', 'GND'], 35: ['GPIO19', 'GPIO19 / PWM1 (pin 35)'], 36: ['GPIO16', 'GPIO16 (pin 36)'],
  37: ['GPIO26', 'GPIO26 (pin 37)'], 38: ['GPIO20', 'GPIO20 (pin 38)'], 39: ['GND_39', 'GND (pin 39)', 'GND'], 40: ['GPIO21', 'GPIO21 (pin 40)'],
};
const row = (odd) => Array.from({ length: 20 }, (_, i) => { const n = i * 2 + (odd ? 1 : 2); const [id, label, net] = J8[n]; return [id, label, net || id]; });
const PI_X0 = 32.5 - 9.5 * PITCH;   // pin 1 column (header centred 29 mm from the mounting holes)
const ODD_Y = 52.5 - PITCH / 2, EVEN_Y = 52.5 + PITCH / 2;
const short = (label) => label.split(' ')[0].replace('power', '').replace('Ground', 'GND');

const makePi4Spec = (title = 'Raspberry Pi 4 Model B', sub = '© Raspberry Pi 2018', color = '#3f9b5e', key = 'rpi4') => ({
  w: 85, d: 56, color, silk: '#f3f5f2', lift: 2.2, corner: 3, key,
  headers: [
    { kind: 'terminal', bx: PI_X0, by: ODD_Y, dir: 'x', pins: row(true) },
    { kind: 'terminal', bx: PI_X0, by: EVEN_Y, dir: 'x', pins: row(false) },
  ],
  holes: [[3.5, 3.5, 1.35, 'gold'], [61.5, 3.5, 1.35, 'gold'], [3.5, 52.5, 1.35, 'gold'], [61.5, 52.5, 1.35, 'gold']],
  draw(P) {
    // Pin-name strip under the header so the GPIO numbers are readable on the board itself.
    for (let i = 0; i < 20; i++) {
      const x = PI_X0 + i * PITCH;
      P.text(short(J8[i * 2 + 1][1]), x, ODD_Y - 2.0, 0.62, { rotate: -Math.PI / 2, align: 'right', weight: 800 });
    }
    P.rect(PI_X0 - 1.3, ODD_Y - 1.3, 2.6, 2.6, { width: 0.22 });   // pin-1 square
    P.text('1', PI_X0 - 2.3, ODD_Y, 0.9);
    P.text('2', PI_X0 - 2.3, EVEN_Y, 0.9);
    P.text('39', PI_X0 + 19 * PITCH + 2.6, ODD_Y, 0.8);
    P.text('40', PI_X0 + 19 * PITCH + 2.6, EVEN_Y, 0.8);
    P.text('J8', PI_X0 + 20 * PITCH + 4, EVEN_Y, 1.0);
    P.text(title, 36, 21.5, 1.7, { weight: 800 });
    P.text(sub, 36, 19.2, 0.9, { weight: 600 });
    P.text('PWR  ACT', 4.6, 14.8, 0.8, { rotate: -Math.PI / 2 });
    for (const [x, y, w, h] of [[20, 26, 13, 13], [36, 27, 10, 13]]) P.rect(x - 0.6, y - 0.6, w + 1.2, h + 1.2, { width: 0.18 });
    P.trace([[23, 24], [23, 20], [40, 20]]);
    P.trace([[47, 33], [60, 33], [60, 40]]);
  },
});
const pi4Spec = makePi4Spec();

function pi4Build(k, soc = ['BROADCOM', 'BCM2711B0T', '© 2018'], ram = ['SAMSUNG', 'K4F8E3S4HD 4GB']) {
  const T = k.T;
  // SoC with metal heat spreader, LPDDR4 RAM, USB controller, PMIC.
  k.box(15, 1.3, 15, KM.chip, 26.5, 32.5, { round: 0.3 });
  k.box(13.2, 0.5, 13.2, KM.steel, 26.5, 32.5, { y0: T + 1.3, round: 0.3 });
  k.decal(12, 12, (ctx, w, h) => {
    text(ctx, soc[0], w / 2, h * 0.36, h * 0.11, { color: '#5d6166', weight: 800 });
    text(ctx, soc[1], w / 2, h * 0.52, h * 0.09, { color: '#6d7176', weight: 700 });
    text(ctx, soc[2], w / 2, h * 0.66, h * 0.07, { color: '#7d8186', weight: 600 });
  }, 26.5, 32.5, T + 1.82, { key: `soc:${soc.join('|')}` });
  k.quad(10, 41, 33.5, ram, { h: 1.0 });
  k.quad(5, 56, 22, ['VL805'], { h: 0.8 });
  k.quad(4.5, 13.5, 13, ['MXL7704'], { h: 0.7 });
  // Wi-Fi / Bluetooth module (shield can with the RPi logo outline).
  k.box(10, 1.4, 12, KM.steel, 7.5, 40.5, { round: 0.3 });
  k.decal(8.4, 10.4, (ctx, w, h) => {
    ctx.strokeStyle = '#9aa0a6'; ctx.lineWidth = w * 0.035;
    ctx.beginPath(); ctx.arc(w / 2, h * 0.55, w * 0.26, 0, Math.PI * 2); ctx.stroke();
    text(ctx, 'Wi-Fi BT', w / 2, h * 0.15, h * 0.08, { color: '#8a9096', weight: 700 });
  }, 7.5, 40.5, T + 1.42, { key: 'rpi-wifi' });
  // Ethernet + USB jacks hanging over the right edge.
  k.box(21.3, 13.5, 16, KM.steel, 77.8, 45.8, { round: 0.6 });
  k.box(0.4, 9, 10, KM.dark, 88.4, 45.8, { y0: T + 2 });
  k.decal(10, 7, (ctx, w, h) => { ctx.fillStyle = '#e9c45d'; ctx.fillRect(w * 0.08, h * 0.15, w * 0.18, h * 0.3); ctx.fillStyle = '#4ad66d'; ctx.fillRect(w * 0.74, h * 0.15, w * 0.18, h * 0.3); }, 77.8, 45.8, T + 13.52, { key: 'rj45top' });
  for (const [by, blue] of [[27, true], [9, false]]) {
    k.box(17.4, 15.6, 13.2, KM.steel, 79.3, by, { round: 0.6 });
    for (const dy of [-3.5, 3.5]) {
      k.box(0.4, 5.6, 12, KM.dark, 88.2, by, { y0: T + 4 + dy + 3.5 });
      k.box(0.6, 1.6, 10.5, blue ? KM.blue : KM.black, 88.4, by, { y0: T + 5.6 + dy + 3.5 });
    }
  }
  // USB-C power, two micro-HDMI, 3.5 mm AV jack along the bottom edge; camera + display FPC connectors.
  k.box(9, 3.2, 7.5, KM.steel, 11.2, 2.6, { round: 1.2 });
  for (const x of [26, 39.5]) k.box(6.6, 3.0, 7.2, KM.steel, x, 2.4, { round: 0.6 });
  k.box(7, 6, 13.5, KM.black, 54, 5.5, { round: 0.6 });
  k.box(22, 2.8, 4.2, KM.cream, 45, 11.2);
  k.box(21.6, 0.8, 1.6, KM.dark, 45, 12.5, { y0: T + 2.8 });
  k.box(4.2, 2.8, 22, KM.cream, 2.3, 28);
  // 40-pin J8 header and PoE header.
  k.header(20, PI_X0, EVEN_Y, { rows: 2, pins: 'up' });
  k.header(2, 76.5, 49, { rows: 2, pins: 'up' });
  k.statusLed('PWR', 0xff3030, 1.6, 15.5, 1);
  k.statusLed('ACT', 0x3dff6a, 1.6, 12.2, 1);
  [[16, 44], [19, 44], [47, 41], [50, 41], [33, 23], [36, 23], [62, 30], [62, 34], [12, 22], [16, 22], [66, 15], [70, 15]].forEach(([x, y], i) => k.smd(i % 2 ? 'C' : 'R', x, y, i % 3 ? 0 : 1));
  k.smd('L', 8, 22, 0);
  k.smd('L', 8, 17, 0);
}

const pi4Pins = specPins(pi4Spec);
export const raspberryPi4 = {
  type: 'rpi4', name: 'Raspberry Pi 4 Model B', category: 'Microcontrollers', leaded: false, simulated: true,
  description: 'Quad-core 1.5 GHz Linux computer. Program its 40-pin GPIO header in Python (RPi.GPIO or gpiozero). 3.3 V logic, no analog inputs (use an MCP3008).',
  mcu: MCU.bcm2711, defaults: {},
  power: { gnd: 'GND', supplies: [['5V', 5.1, 0.05], ['3V3', 3.3, 0.2]] },
  boardLeds: { power: 'PWR', builtin: null, tx: 'ACT' },
  pins: () => pi4Pins,
  groups: () => {
    const by = {};
    for (const p of pi4Pins) (by[p.net] ||= []).push(p.id);
    return Object.values(by).filter((g) => g.length > 1);
  },
  summary: () => 'Raspberry Pi 4 · Python',
  specs: { CPU: '4× Cortex-A72 @ 1.5 GHz', RAM: '4 GB LPDDR4', GPIO: '26 pins, 3.3 V (not 5 V tolerant)', 'Pin current': '16 mA per pin, 50 mA total', Power: '5 V / 3 A USB-C', Languages: 'Python 3 (RPi.GPIO, gpiozero)' },
  build() { const k = new PartKit(pi4Spec).pcb(); pi4Build(k); return k.build({ name: 'rpi4' }); },
  setLed(g, n, b) { setStatusLed(g, n, b); },
};

// ---------------------------------------------------------------- Raspberry Pi Zero 2 W (65 × 30 mm, same J8 header)
const Z_X0 = 32.5 - 9.5 * PITCH, Z_ODD = 26.5 - PITCH / 2, Z_EVEN = 26.5 + PITCH / 2;
const makeZeroSpec = (title = 'Raspberry Pi Zero 2 W', sub = '© Raspberry Pi 2021', color = '#3f9b5e', key = 'pizero2') => ({
  w: 65, d: 30, color, silk: '#f3f5f2', lift: 1.5, corner: 3, key,
  headers: [
    { kind: 'terminal', bx: Z_X0, by: Z_ODD, dir: 'x', pins: row(true) },
    { kind: 'terminal', bx: Z_X0, by: Z_EVEN, dir: 'x', pins: row(false) },
  ],
  holes: [[3.5, 3.5, 1.35, 'gold'], [61.5, 3.5, 1.35, 'gold'], [3.5, 26.5, 1.35, 'gold'], [61.5, 26.5, 1.35, 'gold']],
  draw(P) {
    for (let i = 0; i < 20; i++) P.text(short(J8[i * 2 + 1][1]), Z_X0 + i * PITCH, Z_ODD - 1.9, 0.55, { rotate: -Math.PI / 2, align: 'right', weight: 800 });
    P.text(title, 32, 9.5, 1.3, { weight: 800 });
    P.text(sub, 32, 7.6, 0.75);
  },
});
const zeroSpec = makeZeroSpec();
const zeroPins = specPins(zeroSpec);
export const raspberryPiZero2 = {
  ...raspberryPi4,
  type: 'rpi-zero-2w', name: 'Raspberry Pi Zero 2 W', mcu: { ...MCU.bcm2711, name: 'RP3A0 (Raspberry Pi OS)' },
  description: 'Tiny quad-core Linux board (65 × 30 mm) with Wi-Fi and the full 40-pin GPIO header. Program it in Python (gpiozero / RPi.GPIO).',
  boardLeds: { power: null, builtin: null, tx: 'ACT' },
  pins: () => zeroPins,
  groups: () => {
    const by = {};
    for (const p of zeroPins) (by[p.net] ||= []).push(p.id);
    return Object.values(by).filter((g) => g.length > 1);
  },
  summary: () => 'Raspberry Pi Zero 2 W · Python',
  specs: { CPU: 'RP3A0 SiP, 4× Cortex-A53 @ 1 GHz', RAM: '512 MB', GPIO: '26 pins, 3.3 V', Wireless: 'Wi-Fi + Bluetooth 4.2', Power: '5 V micro-USB', Languages: 'Python 3 (gpiozero, RPi.GPIO)' },
  build() {
    const k = new PartKit(zeroSpec).pcb();
    zeroBuild(k);
    return k.build({ name: 'pizero2' });
  },
};
function zeroBuild(k, soc = ['RP3A0-AU', 'Raspberry Pi'], wireless = true) {
  k.box(14, 1.4, 14, KM.chip, 26, 13, { round: 0.3 });
  k.decal(12, 12, (ctx, w, h) => { text(ctx, soc[0], w / 2, h * 0.45, h * 0.12, { color: '#9aa0a6', weight: 700 }); text(ctx, soc[1], w / 2, h * 0.62, h * 0.09, { color: '#8a9096' }); }, 26, 13, k.T + 1.42, { key: `zsoc:${soc.join('|')}` });
  if (wireless) k.box(12, 1.3, 10, KM.steel, 43, 13, { round: 0.3 });
  k.box(11.2, 3.5, 7.6, KM.steel, 12.4, 2.6, { round: 0.6 });   // mini HDMI
  for (const x of [41.4, 54]) k.box(7.5, 2.7, 5.8, KM.steel, x, 1.8, { round: 0.6 });   // micro-USB OTG + power
  k.box(12, 1.4, 11, KM.steel, 6, 15, { round: 0.3 });   // micro-SD
  k.box(3, 1.2, 17, KM.cream, 64, 15);                    // camera connector
  k.header(20, Z_X0, Z_EVEN, { rows: 2, pins: 'up' });
  k.statusLed('ACT', 0x3dff6a, 58, 7.5, 0);
}
export { row as piHeaderRow, short as piShortLabel };

/**
 * Other boards with the Raspberry Pi 40-pin header (older Pis, Zero family, Pi-compatible SBCs).
 * form: 'pi4' (85 × 56 mm credit-card layout) or 'zero' (65 × 30 mm).
 */
export function piHeaderBoard({ type, name, form = 'pi4', title = name, sub = '', color, soc, ram, wireless = true, mcu = MCU.bcm2711, mcuName, description, specs, extra, power }) {
  const zero = form === 'zero';
  const spec = zero ? makeZeroSpec(title, sub, color || '#3f9b5e', type) : makePi4Spec(title, sub, color || '#3f9b5e', type);
  const pins = specPins(spec);
  const base = zero ? raspberryPiZero2 : raspberryPi4;
  return {
    ...base, type, name, description, specs,
    mcu: mcuName ? { ...mcu, name: mcuName } : mcu,
    power: power || base.power,
    pins: () => pins,
    groups: () => {
      const by = {};
      for (const p of pins) (by[p.net] ||= []).push(p.id);
      return Object.values(by).filter((g) => g.length > 1);
    },
    summary: () => `${name} · Python`,
    build() {
      const k = new PartKit(spec).pcb();
      if (zero) zeroBuild(k, soc, wireless);
      else pi4Build(k, soc, ram);
      extra?.(k);
      return k.build({ name: type });
    },
  };
}
