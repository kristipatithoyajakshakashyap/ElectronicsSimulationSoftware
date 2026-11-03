// The wider microcontroller catalog: UNO / Mega / Nano / MKR / Pico / Feather / XIAO / Pro Micro / Teensy footprints,
// ESP32 / ESP8266 / STM32 / nRF dev boards, Raspberry-Pi-header computers, micro:bit, ATtiny boards and bare DIP MCUs.
// Every board is a real product with its real header layout; pin rows are written as compact token strings
// (see `tokens()`), and each board reuses the footprint factory of its family.
import { KM } from '../kit/kit.js';
import { PITCH } from '../kit/geom.js';
import { MCU } from './mcu.js';
import { megaBoard, picoBoard } from './boards.js';
import { unoShaped, devBoard } from './boards2.js';
import { piHeaderBoard } from './raspberrypi.js';
import { unoInternalNets } from '../uno-layout.js';
import { dipPins, dipBuild } from '../catalog/ics.js';

const POWER_NETS = { GND: 'GND', G: 'GND', AGND: 'GND', '3V3': '3V3', '3V': '3V3', '3.3V': '3V3', '3.3': '3V3', VDD: '3V3', '5V': '5V', VBUS: '5V', USB: '5V', VUSB: '5V', VIN: 'VIN', RAW: 'VIN', VSYS: 'VIN', 'V+': 'VIN',
  RST: 'RESET', RESET: 'RESET', EN: 'RESET', RUN: 'RESET', CHIP_PU: 'RESET' };
const DEAD = /^(NC|AREF|IOREF|VREF|BAT|VBAT|VB|CMD|CLK|SD[0-3]|SWDIO|SWCLK|SWD|SWC|ADC_VREF|3V3_EN|BOOT|PROG|VDDIO|AUX|VBACKUP|VLIPO|LIPO|CHG|ON|OFF)$/;

/**
 * Pin row from a token string. Tokens: `GND`, `3V3`, `5V`, `RST`… (power/control), `D13`, `A0`, `PA5` (net names),
 * bare numbers (passed through `num`, e.g. 21 -> GPIO21), and `LABEL:NET` to print a different label.
 */
function tokens(spec, num = (n) => `D${n}`) {
  const seen = {};
  return spec.trim().split(/\s+/).map((tok) => {
    let [label, net] = tok.includes(':') ? tok.split(':') : [tok, null];
    if (net === null) net = /^\d+$/.test(label) ? num(+label) : (POWER_NETS[label] ?? (DEAD.test(label) ? 'NC' : label));
    else if (/^\d+$/.test(net)) net = num(+net);
    let id = net === 'NC' ? label : (POWER_NETS[label] && net === POWER_NETS[label] ? POWER_NETS[label] : net);
    seen[id] = (seen[id] || 0) + 1;
    if (seen[id] > 1) id = `${id}_${seen[id]}`;
    return [id, label.replace(/_/g, ' '), net];
  });
}
const gpio = (n) => `GPIO${n}`;
const gp = (n) => `GP${n}`;

const supplies = (vcc, ids) => {
  const list = vcc >= 5 ? [['5V', 5, 0.1], ['3V3', 3.3, 0.6], ['VIN', 7, 0.5]] : [['3V3', 3.3, 0.3], ['5V', 5, 0.3], ['VIN', 5, 0.3]];
  return list.filter(([id]) => ids.has(id));
};

/**
 * Two-row (or one-row) breadboard board. Rows are listed left → right with the USB end on the left.
 * span: distance between the rows (mm). top/bottom: token strings. shift: x offset of a shorter row (pins).
 */
function strip({ type, name, mcu, w, d, span = 15.24, top, bottom, num, color = '#1f5fa8', usb = 'micro', usbAt, chip, module, leds, label, description, specs, buttons, pinsUp, extra, shiftTop = 0, shiftBottom = 0, silk }) {
  const rowT = top ? tokens(top, num) : null, rowB = bottom ? tokens(bottom, num) : null;
  const n = Math.max(rowT?.length || 0, rowB?.length || 0);
  const x0 = (w - (n - 1) * PITCH) / 2;
  const rows = [];
  if (rowT) rows.push({ by: d / 2 + (rowB ? span / 2 : 0), x0: x0 + shiftTop * PITCH, pins: rowT });
  if (rowB) rows.push({ by: rowT ? d / 2 - span / 2 : 3.5, x0: x0 + shiftBottom * PITCH, pins: rowB });
  const ids = new Set([...(rowT || []), ...(rowB || [])].map((p) => p[0]));
  const chips = [];
  if (module) chips.push({ kind: 'shield', w: module[1] || Math.min(18, w * 0.38), d: module[2] || Math.min(16, d * 0.62), x: module[3] ?? w * 0.68, y: d / 2, text: module[0] });
  if (chip) chips.push({ size: chip[1] || Math.min(7, d * 0.36), x: chip[2] ?? w * 0.52, y: d / 2, lines: [].concat(chip[0]), legs: chip[3] ?? 8, ry: chip[4] || 0 });
  return devBoard({
    type, name, mcu, description, w, d, color, silk, x0, rows, usbKind: usb, usbAt: usbAt || [usb === 'usbc' ? 2.2 : 2.6, d / 2],
    chips, leds: leds || [['PWR', 0xff4040, w * 0.3, d / 2 - span / 4], ['LED', 0x3dff6a, w * 0.3, d / 2 + span / 4]],
    buttons: buttons || [], label, pinsUp, extra,
    power: { gnd: 'GND', supplies: supplies(mcu.vcc, ids) },
    boardLeds: { power: 'PWR', builtin: mcu.ledBuiltin !== null ? 'LED' : null, tx: null },
    specs,
  });
}
const langs = (m) => ((m.langs || ['cpp']).includes('python') ? ((m.langs || []).includes('cpp') ? 'Arduino C++, MicroPython' : 'MicroPython') : 'Arduino C++');
const spec = (m, more) => ({ MCU: m.name, 'Logic level': `${m.vcc} V`, ...more, Languages: langs(m) });
const as = (m, name) => ({ ...m, name });
/** Same chip, different default I2C pins (boards that wire Wire to other GPIOs). */
const i2cOn = (m, sda, scl) => ({ ...m, i2c: { sda: `GPIO${sda}`, scl: `GPIO${scl}` }, constants: { ...m.constants, SDA: sda, SCL: scl } });

// =============================================================== UNO footprint
const UNO_LEDS = [['ON', 0x3dff6a, 55, 32], ['L', 0xffa020, 26, 41], ['TX', 0xffd040, 28, 37], ['RX', 0xffd040, 31, 37]];
const uno = (type, name, mcu, color, chipLines, description, more = {}, o = {}) => unoShaped({
  type, name, mcu, color, usbKind: o.usb || 'usbb', description,
  chip: o.chip || [7, 30, 26, chipLines, 12], chip2: o.chip2, leds: UNO_LEDS,
  groups: o.groups || ((pins) => unoInternalNets(pins)), extra: o.extra,
  power: mcu.vcc < 5 ? { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['5V', 5, 0.1]] } : undefined,
  specs: spec(mcu, more),
});
const dip28 = (k) => { k.box(35, 4, 7.6, KM.chip, 42, 13, { round: 0.4 }); };
const nucleoGroups = (pins) => unoInternalNets(pins).filter((g) => !(g.includes('SDA') || g.includes('SCL')));   // SDA/SCL are D14/D15, not A4/A5
const leoGroups = (pins) => [...unoInternalNets(pins).filter((g) => !(g.includes('A4') && g.includes('SDA')) && !(g.includes('A5') && g.includes('SCL'))), ['SDA', 'D2'], ['SCL', 'D3']];
const d1r32Groups = (pins) => unoInternalNets(pins).filter((g) => !(g.includes('A4') && g.includes('SDA')) && !(g.includes('A5') && g.includes('SCL')));
const nucleo = (part, core, mhz, flash) => uno(`nucleo-${part.toLowerCase()}`, `STM32 Nucleo-${part}`, as(MCU.stm32_nucleo, `STM32${part.replace(/^([A-Z]\d+)/, '$1')} (${core} @ ${mhz} MHz)`), '#f4f4f2',
  [`STM32${part}`, 'ST'], `ST Nucleo-64 board with the STM32${part} (${core}, ${mhz} MHz, ${flash} flash). Arduino UNO headers: D0–D15 (D14/D15 = I2C) and A0–A5, user LED LD2 on D13. 3.3 V logic.`,
  { Core: `${core} @ ${mhz} MHz`, Flash: flash, Debugger: 'ST-LINK/V2-1 on board' }, { usb: 'micro', groups: nucleoGroups, chip: [9, 36, 26, [`STM32${part}`, 'ST e3'], 16] });

const UNO_BOARDS = [
  uno('arduino-uno-smd', 'Arduino UNO R3 SMD', MCU.atmega328p, '#2a7fbf', ['ATMEGA328P', 'AU'], 'UNO R3 with the surface-mount ATmega328P-AU instead of the socketed DIP chip. Same pinout and behaviour.', { Clock: '16 MHz', Flash: '32 KB' }),
  uno('arduino-uno-wifi-rev2', 'Arduino UNO WiFi Rev2', MCU.atmega4809, '#2fa0a8', ['ATMEGA4809', 'MCHP'], 'ATmega4809 UNO with a u-blox NINA-W102 Wi-Fi/BLE module and an LSM6DS3 IMU on board.', { Wireless: 'Wi-Fi + BLE (NINA-W102)', IMU: 'LSM6DS3TR' }, { extra: (k) => k.box(14, 1.4, 11, KM.steel, 52, 36, { round: 0.3 }) }),
  uno('arduino-zero', 'Arduino Zero', MCU.samd21, '#2c8dc6', ['ATSAMD21G18', 'A AU'], '32-bit SAMD21 (Cortex-M0+, 48 MHz) in the UNO layout, with the EDBG debugger on board. 3.3 V logic — not 5 V tolerant.', { Flash: '256 KB', SRAM: '32 KB', DAC: '10-bit on A0' }, { usb: 'micro' }),
  uno('arduino-m0', 'Arduino M0', MCU.samd21, '#1d6fa6', ['ATSAMD21G18', 'A AU'], 'SAMD21 Cortex-M0+ board in the UNO layout (arduino.org). 3.3 V I/O.', { Flash: '256 KB' }, { usb: 'micro' }),
  uno('arduino-m0-pro', 'Arduino M0 Pro', MCU.samd21, '#1d6fa6', ['ATSAMD21G18', 'A AU'], 'Arduino M0 with an on-board Atmel EDBG debugger. 3.3 V I/O.', { Flash: '256 KB', Debugger: 'EDBG' }, { usb: 'micro' }),
  uno('arduino-yun', 'Arduino Yún', MCU.atmega32u4, '#2a7fbf', ['ATMEGA32U4', 'AU'], 'ATmega32U4 plus an Atheros AR9331 Linux chip (Wi-Fi, Ethernet, USB host). I2C on D2/D3.', { Linux: 'AR9331 (OpenWrt)', Wireless: 'Wi-Fi + Ethernet' }, { usb: 'micro', groups: leoGroups, extra: (k) => k.box(12, 1.4, 12, KM.steel, 52, 36, { round: 0.3 }) }),
  uno('arduino-leonardo-eth', 'Arduino Leonardo ETH', MCU.atmega32u4, '#2a7fbf', ['ATMEGA32U4', 'AU'], 'Leonardo with a W5500 Ethernet controller and RJ45 jack.', { Ethernet: 'W5500' }, { usb: 'micro', groups: leoGroups, extra: (k) => k.box(16, 13, 21, KM.steel, 8, 37, { round: 0.5 }) }),
  uno('arduino-ethernet', 'Arduino Ethernet', MCU.atmega328p, '#2a7fbf', ['ATMEGA328P', 'PU'], 'ATmega328P with a W5100 Ethernet chip and micro-SD slot in the UNO layout (programmed through an FTDI adapter).', { Ethernet: 'W5100' }, { extra: (k) => k.box(16, 13, 21, KM.steel, 8, 37, { round: 0.5 }) }),
  uno('arduino-duemilanove', 'Arduino Duemilanove', MCU.atmega328p, '#2a6fb5', ['ATMEGA328P', 'PU'], 'The 2009 Arduino (FTDI USB chip, ATmega328P in a socket). Same pinout as the UNO.', { Clock: '16 MHz', USB: 'FT232RL' }, { extra: dip28 }),
  uno('arduino-diecimila', 'Arduino Diecimila', MCU.atmega168, '#2a6fb5', ['ATMEGA168', '20PU'], 'The 2007 Arduino with an ATmega168 (16 KB flash, 1 KB RAM). Same pinout as the UNO.', { Clock: '16 MHz', Flash: '16 KB', SRAM: '1 KB' }, { extra: dip28 }),
  uno('arduino-uno-ch340', 'UNO R3 compatible (CH340)', MCU.atmega328p, '#1f6fb0', ['ATMEGA328P', 'AU'], 'Common UNO R3 clone: SMD ATmega328P with a CH340G USB-serial chip. Behaves exactly like an UNO.', { USB: 'CH340G' }),
  uno('seeeduino-v4-2', 'Seeeduino V4.2', MCU.atmega328p, '#2b2f36', ['ATMEGA328P', 'AU'], 'Seeed UNO-compatible board with a 3.3 V / 5 V logic switch and three Grove connectors.', { Extras: '3 Grove ports, 3.3/5 V switch' }, { usb: 'micro' }),
  uno('seeeduino-lotus', 'Seeeduino Lotus', MCU.atmega328p, '#2b2f36', ['ATMEGA328P', 'AU'], 'UNO-compatible board with 12 Grove connectors built in.', { Extras: '12 Grove ports' }, { usb: 'micro' }),
  uno('sparkfun-redboard', 'SparkFun RedBoard', MCU.atmega328p, '#c8312e', ['ATMEGA328P', 'AU'], 'SparkFun\'s UNO-compatible board (FTDI / CH340 USB, mini-B).', { USB: 'CH340' }, { usb: 'micro' }),
  uno('sparkfun-redboard-qwiic', 'SparkFun RedBoard Qwiic', MCU.atmega328p, '#c8312e', ['ATMEGA328P', 'AU'], 'RedBoard with a Qwiic (I2C) connector and USB-C.', { Extras: 'Qwiic connector' }, { usb: 'usbc' }),
  uno('sparkfun-redboard-turbo', 'SparkFun RedBoard Turbo', MCU.samd21, '#c8312e', ['ATSAMD21G18', 'A AU'], 'SAMD21 RedBoard (48 MHz Cortex-M0+), 4 MB flash and a Qwiic port. 3.3 V logic.', { Flash: '256 KB + 4 MB SPI' }, { usb: 'micro' }),
  uno('sparkfun-redboard-artemis', 'SparkFun RedBoard Artemis', MCU.apollo3, '#c8312e', ['ARTEMIS', 'SparkFun'], 'Ambiq Apollo3 Blue (Cortex-M4F, BLE) in the UNO layout. 3.3 V logic, very low power.', { Wireless: 'BLE 5', Flash: '1 MB' }, { usb: 'usbc' }),
  uno('adafruit-metro-328', 'Adafruit Metro 328', MCU.atmega328p, '#2b2f36', ['ATMEGA328P', 'AU'], 'Adafruit\'s UNO-compatible ATmega328P board (micro-USB, FTDI).', { USB: 'FT231X' }, { usb: 'micro' }),
  uno('adafruit-metro-m0', 'Adafruit Metro M0 Express', MCU.samd21, '#2b2f36', ['ATSAMD21G18', 'A AU'], 'SAMD21 Metro with 2 MB SPI flash and a NeoPixel. 3.3 V logic.', { Flash: '256 KB + 2 MB SPI' }, { usb: 'micro' }),
  uno('adafruit-metro-m4', 'Adafruit Metro M4 Express', MCU.samd51, '#2b2f36', ['ATSAMD51J19', 'A AU'], 'SAMD51 Cortex-M4F at 120 MHz in the UNO layout, two 12-bit DACs. 3.3 V logic.', { Flash: '512 KB + 2 MB SPI', DAC: '2 × 12-bit' }, { usb: 'micro' }),
  uno('adafruit-metro-esp32s2', 'Adafruit Metro ESP32-S2', MCU.esp32s2_ard, '#2b2f36', ['ESP32-S2', 'WROVER'], 'ESP32-S2 Wi-Fi board in the UNO layout (native USB). 3.3 V logic.', { Wireless: 'Wi-Fi 4' }, { usb: 'usbc', extra: (k) => k.box(18, 1.4, 25, KM.steel, 50, 30, { round: 0.3 }) }),
  uno('adafruit-metro-rp2040', 'Adafruit Metro RP2040', MCU.rp2040_ard, '#2b2f36', ['RP2040', 'RPi'], 'RP2040 in the UNO layout with 16 MB flash. 3.3 V logic.', { Flash: '16 MB' }, { usb: 'usbc' }),
  uno('dfrobot-dfrduino-uno', 'DFRobot DFRduino UNO R3', MCU.atmega328p, '#2b2f36', ['ATMEGA328P', 'AU'], 'DFRobot\'s UNO R3 compatible board with colour-coded headers.', { USB: 'ATmega16U2' }),
  uno('elegoo-uno-r3', 'Elegoo UNO R3', MCU.atmega328p, '#2a7fbf', ['ATMEGA328P', 'PU'], 'The UNO R3 clone found in most starter kits (DIP ATmega328P, ATmega16U2 USB).', { USB: 'ATmega16U2' }, { extra: dip28 }),
  uno('keyestudio-uno', 'Keyestudio PLUS (UNO)', MCU.atmega328p, '#2a7fbf', ['ATMEGA328P', 'AU'], 'Keyestudio UNO-compatible board with extra 3.3 V / 5 V pin rows.', { USB: 'CP2102' }, { usb: 'usbc' }),
  uno('cytron-maker-uno', 'Cytron Maker UNO', MCU.atmega328p, '#2b74c0', ['ATMEGA328P', 'AU'], 'Education UNO with an LED on every digital pin, a piezo buzzer on D8 and a button on D2.', { Extras: 'LED per pin, buzzer, button' }, { usb: 'micro' }),
  uno('lgt8f328p-uno', 'LGT8F328P UNO', MCU.lgt8f328p, '#2a7fbf', ['LGT8F328P', 'LQFP32'], 'UNO-style board with the LogicGreen LGT8F328P (AVR-compatible, 32 MHz, 12-bit ADC).', { Clock: '32 MHz', ADC: '12-bit' }),
  uno('ruggeduino-se', 'Ruggeduino-SE', MCU.atmega328p, '#2f3338', ['ATMEGA328P', 'PU'], 'Protected UNO: every I/O pin survives over-voltage and shorts (current-limited, TVS clamped).', { Protection: 'over-voltage / short on all pins' }, { extra: dip28 }),
  uno('osepp-uno', 'OSEPP UNO R4 Plus', MCU.atmega328p, '#2a7fbf', ['ATMEGA328P', 'AU'], 'OSEPP UNO-compatible ATmega328P board.', {}, { usb: 'micro' }),
  uno('freenove-control-board', 'Freenove Control Board', MCU.atmega328p, '#2a7fbf', ['ATMEGA328P', 'AU'], 'UNO-compatible ATmega328P board from the Freenove kits (CH340 USB).', { USB: 'CH340' }, { usb: 'usbc' }),
  uno('wemos-d1-r32', 'WeMos D1 R32 (ESP32 UNO)', MCU.esp32_uno, '#2b2f36', ['ESP32', 'WROOM'], 'ESP32 in the UNO layout: D2–D13 and A0–A5 map to ESP32 GPIOs (e.g. D2 = GPIO26). 3.3 V logic — 5 V shields need care.', { Wireless: 'Wi-Fi + BLE' }, { usb: 'micro', groups: d1r32Groups, extra: (k) => k.box(18, 1.4, 25, KM.steel, 50, 30, { round: 0.3 }) }),
  uno('wemos-d1-r2', 'WeMos D1 R2 (ESP8266 UNO)', MCU.esp8266_uno, '#2b2f36', ['ESP8266', 'ESP-12'], 'ESP8266 in the UNO layout. D0–D10 map to ESP8266 GPIOs; only one analog input (A0, 0–3.3 V).', { Wireless: 'Wi-Fi 4' }, { usb: 'micro', groups: (pins) => unoInternalNets(pins).filter((g) => !(g.includes('A4') && g.includes('SDA')) && !(g.includes('A5') && g.includes('SCL'))).concat([['SDA', 'D4'], ['SCL', 'D3']]), extra: (k) => k.box(16, 1.4, 24, KM.steel, 52, 30, { round: 0.3 }) }),
  nucleo('F401RE', 'Cortex-M4F', 84, '512 KB'),
  nucleo('F411RE', 'Cortex-M4F', 100, '512 KB'),
  nucleo('F446RE', 'Cortex-M4F', 180, '512 KB'),
  nucleo('L476RG', 'Cortex-M4F low-power', 80, '1 MB'),
  nucleo('G431RB', 'Cortex-M4F', 170, '128 KB'),
  nucleo('G071RB', 'Cortex-M0+', 64, '128 KB'),
  nucleo('F103RB', 'Cortex-M3', 72, '128 KB'),
  nucleo('F072RB', 'Cortex-M0', 48, '128 KB'),
  nucleo('L053R8', 'Cortex-M0+ low-power', 32, '64 KB'),
  nucleo('C031C6', 'Cortex-M0+', 48, '32 KB'),
  nucleo('H533RE', 'Cortex-M33', 250, '512 KB'),
  uno('nrf52840-dk', 'Nordic nRF52840 DK', MCU.nrf52840, '#2a3c66', ['N52840', 'QIAA'], 'Nordic\'s nRF52840 development kit (BLE 5, Thread, Zigbee) with Arduino UNO headers. 3.3 V logic.', { Wireless: 'BLE 5 / Thread / Zigbee', Flash: '1 MB' }, { usb: 'micro' }),
  uno('chipkit-uno32', 'chipKIT Uno32', MCU.pic32mx320, '#c8312e', ['PIC32MX320', 'F128H'], 'Microchip PIC32 (MIPS32, 80 MHz) in the UNO layout. 3.3 V logic, most pins 5 V tolerant.', { Flash: '128 KB', SRAM: '16 KB' }, { usb: 'micro' }),
  uno('arduino-101', 'Arduino 101', MCU.intel_curie, '#2a7fbf', ['INTEL', 'CURIE'], 'Intel Curie module (Quark SE) with BLE and a 6-axis IMU, in the UNO layout. 3.3 V logic, 5 V tolerant.', { Wireless: 'BLE', IMU: 'BMI160 6-axis' }),
  uno('arduino-uno-q', 'Arduino UNO Q', MCU.stm32u585, '#2fa0a8', ['STM32U585', 'ST'], 'Dual-brain UNO: a Qualcomm QRB2210 Linux processor plus an STM32U585 microcontroller that runs your sketch on the UNO headers. 3.3 V logic.', { Linux: 'Qualcomm QRB2210 (Debian)', LEDs: '8 × 13 LED matrix' }, { usb: 'usbc', extra: (k) => k.box(14, 1.4, 14, KM.chip, 50, 30, { round: 0.3 }) }),
];

// =============================================================== Mega footprint
const MEGA_BOARDS = [
  megaBoard({ type: 'arduino-due', name: 'Arduino Due', mcu: MCU.sam3x, label: 'DUE', chip: ['AT91SAM3X8E', 'A-AU'], color: '#2a7fbf', power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['5V', 5, 0.05]] },
    description: 'First 32-bit Arduino: SAM3X8E Cortex-M3 at 84 MHz, 54 digital I/O, 12 analog inputs, 2 DACs. 3.3 V logic — 5 V on a pin damages it.',
    specs: spec(MCU.sam3x, { Flash: '512 KB', SRAM: '96 KB', DAC: 'DAC0 / DAC1 (12-bit)' }) }),
  megaBoard({ type: 'arduino-mega-adk', name: 'Arduino Mega ADK', mcu: MCU.atmega2560, label: 'MEGA ADK', chip: ['ATMEGA2560', '16AU'], color: '#2a7fbf',
    description: 'Mega 2560 with a MAX3421E USB host port (for Android accessories).', specs: spec(MCU.atmega2560, { 'USB host': 'MAX3421E' }) }),
  megaBoard({ type: 'arduino-giga-r1', name: 'Arduino GIGA R1 WiFi', mcu: MCU.stm32h747_mega, label: 'GIGA R1', chip: ['STM32H747XI', 'ST'], color: '#2fa0a8', power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['5V', 5, 0.05]] },
    description: 'Dual-core STM32H747 (Cortex-M7 480 MHz + M4) in the Mega layout with Wi-Fi/BLE, 76 GPIOs and audio. 3.3 V logic.', specs: spec(MCU.stm32h747_mega, { RAM: '1 MB + 8 MB SDRAM', Wireless: 'Wi-Fi + BLE (Murata 1DX)' }) }),
  megaBoard({ type: 'adafruit-grand-central-m4', name: 'Adafruit Grand Central M4', mcu: MCU.samd51_mega, label: 'GRAND CENTRAL', chip: ['ATSAMD51P20', 'A AU'], color: '#2b2f36', power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['5V', 5, 0.05]] },
    description: 'SAMD51 Cortex-M4F (120 MHz) in the Mega layout: 70 GPIOs, 16 analog inputs, 8 MB flash. 3.3 V logic.', specs: spec(MCU.samd51_mega, { Flash: '1 MB + 8 MB QSPI' }) }),
  megaBoard({ type: 'seeeduino-mega', name: 'Seeeduino Mega', mcu: MCU.atmega2560, label: 'SEEEDUINO MEGA', chip: ['ATMEGA2560', '16AU'], color: '#2b2f36',
    description: 'Seeed\'s compact ATmega2560 board with the Mega pinout and a 3.3 V / 5 V switch.', specs: spec(MCU.atmega2560, {}) }),
  megaBoard({ type: 'elegoo-mega-2560', name: 'Elegoo MEGA 2560 R3', mcu: MCU.atmega2560, label: 'MEGA 2560', chip: ['ATMEGA2560', '16AU'], color: '#2a7fbf',
    description: 'The Mega 2560 R3 clone from Elegoo kits. Identical pinout and behaviour.', specs: spec(MCU.atmega2560, { USB: 'ATmega16U2' }) }),
  megaBoard({ type: 'arduino-mega-ch340', name: 'Mega 2560 compatible (CH340)', mcu: MCU.atmega2560, label: 'MEGA 2560', chip: ['ATMEGA2560', '16AU'], color: '#1f6fb0',
    description: 'Common Mega 2560 clone with a CH340G USB chip.', specs: spec(MCU.atmega2560, { USB: 'CH340G' }) }),
  megaBoard({ type: 'robodyn-mega-wifi', name: 'RobotDyn Mega + WiFi', mcu: MCU.atmega2560, label: 'MEGA+WiFi', chip: ['ATMEGA2560', '16AU'], color: '#2b2f36',
    description: 'Mega 2560 with an ESP8266 on the same board (DIP switches select which chip talks to USB).', specs: spec(MCU.atmega2560, { Wireless: 'ESP8266 (on Serial3)' }) }),
  megaBoard({ type: 'chipkit-max32', name: 'chipKIT Max32', mcu: MCU.pic32mx795_mega, label: 'chipKIT Max32', chip: ['PIC32MX795', 'F512L'], color: '#c8312e', power: { gnd: 'GND', supplies: [['3V3', 3.3, 0.3], ['5V', 5, 0.05]] },
    description: 'PIC32MX795 (MIPS32, 80 MHz) in the Mega layout with USB OTG, Ethernet MAC and CAN. 3.3 V logic.', specs: spec(MCU.pic32mx795_mega, { Flash: '512 KB', SRAM: '128 KB' }) }),
  megaBoard({ type: 'dfrobot-mega-2560', name: 'DFRobot DFRduino Mega 2560', mcu: MCU.atmega2560, label: 'MEGA 2560', chip: ['ATMEGA2560', '16AU'], color: '#2b2f36',
    description: 'DFRobot\'s Mega 2560 R3 compatible board.', specs: spec(MCU.atmega2560, {}) }),
];

// =============================================================== Nano footprint (2 × 15, 0.6")
const NANO_TOP = 'D12 D11 D10 D9 D8 D7 D6 D5 D4 D3 D2 GND RST RX0:D0 TX1:D1';
const NANO_BOT = 'D13 3V3 AREF A0 A1 A2 A3 A4 A5 A6 A7 5V RST GND VIN';
const nano = (type, name, mcu, color, chipLines, description, more, o = {}) => strip({
  type, name, mcu, w: 45, d: 18, top: o.top || NANO_TOP, bottom: o.bottom || NANO_BOT, color, usb: o.usb || 'micro',
  chip: o.module ? null : [chipLines, 7, 26, 12, Math.PI / 4], module: o.module, label: o.label, description, specs: spec(mcu, more), buttons: [[36, 9]],
});
const NANO_BOARDS = [
  nano('arduino-nano-33-iot', 'Arduino Nano 33 IoT', MCU.samd21, '#2fa0a8', ['SAMD21G18'], 'SAMD21 with a u-blox NINA-W102 (Wi-Fi + BLE) and an IMU, in the Nano footprint. 3.3 V logic — not 5 V tolerant.', { Wireless: 'Wi-Fi + BLE', IMU: 'LSM6DS3' }, { module: ['NINA-W102', 14, 12, 32] }),
  nano('arduino-nano-33-ble', 'Arduino Nano 33 BLE', MCU.nrf52840, '#2fa0a8', ['nRF52840'], 'nRF52840 (Cortex-M4F 64 MHz, BLE 5) with a 9-axis IMU. 3.3 V logic.', { Wireless: 'BLE 5', IMU: 'BMI270 + BMM150' }, { module: ['NINA-B306', 12, 11, 30] }),
  nano('arduino-nano-33-ble-sense', 'Arduino Nano 33 BLE Sense', MCU.nrf52840, '#2fa0a8', ['nRF52840'], 'Nano 33 BLE plus microphone, gesture/colour/proximity, pressure, humidity and temperature sensors.', { Sensors: 'IMU, mic, APDS9960, LPS22HB, HTS221' }, { module: ['NINA-B306', 12, 11, 30] }),
  nano('arduino-nano-33-ble-sense-rev2', 'Arduino Nano 33 BLE Sense Rev2', MCU.nrf52840, '#2fa0a8', ['nRF52840'], 'Rev2 of the BLE Sense: BMI270/BMM150 IMU and HS3003 humidity sensor.', { Sensors: 'BMI270, BMM150, HS3003, APDS9960, mic' }, { module: ['NINA-B306', 12, 11, 30] }),
  nano('arduino-nano-rp2040-connect', 'Arduino Nano RP2040 Connect', MCU.rp2040_ard, '#2fa0a8', ['RP2040'], 'RP2040 with Wi-Fi/BLE (NINA-W102), IMU and microphone in the Nano footprint. MicroPython or Arduino C++.', { Wireless: 'Wi-Fi + BLE', Flash: '16 MB' }, { module: ['NINA-W102', 14, 12, 32] }),
  nano('arduino-nano-esp32', 'Arduino Nano ESP32', MCU.esp32s3_ard, '#2fa0a8', ['ESP32-S3'], 'ESP32-S3 (u-blox NORA-W106) in the Nano footprint with USB-C and an RGB LED. 3.3 V logic.', { Wireless: 'Wi-Fi + BLE 5' }, { usb: 'usbc', module: ['NORA-W106', 13, 11, 31] }),
  nano('arduino-nano-matter', 'Arduino Nano Matter', MCU.mgm240, '#2fa0a8', ['MGM240S'], 'Silicon Labs MGM240S (Matter over Thread, BLE) in the Nano footprint. 3.3 V logic.', { Wireless: 'Thread / Matter / BLE' }, { usb: 'usbc', module: ['MGM240SD', 12, 11, 30] }),
  nano('arduino-nano-r4', 'Arduino Nano R4', MCU.ra4m1_nano, '#2fa0a8', ['R7FA4M1AB'], 'Renesas RA4M1 (the UNO R4 chip) in the Nano footprint, 5 V logic and USB-C.', { Flash: '256 KB', DAC: '12-bit on A0' }, { usb: 'usbc' }),
  nano('arduino-nano-ch340', 'Nano V3 compatible (CH340)', MCU.atmega328p_nano, '#2a6fb5', ['ATMEGA328P'], 'The common Nano clone: ATmega328P with a CH340G USB chip. Identical to the Nano in code.', { USB: 'CH340G' }),
  nano('arduino-nano-usbc', 'Nano V3 compatible (USB-C)', MCU.atmega328p_nano, '#2b2f36', ['ATMEGA328P'], 'Nano clone with a USB-C connector (CH340).', { USB: 'CH340 (USB-C)' }, { usb: 'usbc' }),
  nano('arduino-nano-168', 'Arduino Nano (ATmega168)', MCU.atmega168_nano, '#2a6fb5', ['ATMEGA168'], 'Early Nano with an ATmega168 (16 KB flash).', { Flash: '16 KB', SRAM: '1 KB' }),
  nano('lgt8f328p-nano', 'LGT8F328P Nano', MCU.lgt8f328p, '#2b2f36', ['LGT8F328P'], 'Nano-style LGT8F328P (AVR-compatible, 32 MHz, 12-bit ADC, DAC).', { Clock: '32 MHz', ADC: '12-bit' }),
  nano('nucleo-l432kc', 'STM32 Nucleo-L432KC', as(MCU.stm32_nucleo32, 'STM32L432KC (Cortex-M4F @ 80 MHz)'), '#f4f4f2', ['STM32L432'], 'ST Nucleo-32: Arduino Nano pinout with an STM32L432 and ST-LINK. 3.3 V logic.', { Flash: '256 KB', Debugger: 'ST-LINK/V2-1' }),
  nano('nucleo-f303k8', 'STM32 Nucleo-F303K8', as(MCU.stm32_nucleo32, 'STM32F303K8 (Cortex-M4F @ 72 MHz)'), '#f4f4f2', ['STM32F303'], 'ST Nucleo-32 with an STM32F303K8 (Nano pinout). 3.3 V logic.', { Flash: '64 KB' }),
  nano('nucleo-g431kb', 'STM32 Nucleo-G431KB', as(MCU.stm32_nucleo32, 'STM32G431KB (Cortex-M4F @ 170 MHz)'), '#f4f4f2', ['STM32G431'], 'ST Nucleo-32 with an STM32G431KB (Nano pinout). 3.3 V logic.', { Flash: '128 KB' }),
  nano('nucleo-f042k6', 'STM32 Nucleo-F042K6', as(MCU.stm32_nucleo32, 'STM32F042K6 (Cortex-M0 @ 48 MHz)'), '#f4f4f2', ['STM32F042'], 'ST Nucleo-32 with an STM32F042K6 (Nano pinout). 3.3 V logic.', { Flash: '32 KB' }),
];

// =============================================================== MKR footprint (2 × 14, 0.9")
const MKR_TOP = 'AREF A0 A1 A2 A3 A4 A5 A6 D0 D1 D2 D3 D4 D5';
const MKR_BOT = '5V VIN 3V3 GND RST TX:D14 RX:D13 SCL:D12 SDA:D11 MISO:D10 SCK:D9 MOSI:D8 D7 D6';
const mkr = (type, name, mcu, module, description, more, color = '#2fa0a8') => strip({
  type, name, mcu, w: 61.5, d: 25, span: 22.86, top: MKR_TOP, bottom: MKR_BOT, color, module: [module, 18, 15, 44],
  chip: [mcu.name.split(' ')[0], 7, 24, 12, Math.PI / 4], description, specs: spec(mcu, more),
});
const MKR_BOARDS = [
  mkr('arduino-mkr-zero', 'Arduino MKR Zero', MCU.samd21_mkr, 'microSD + I2S', 'SAMD21 MKR board with a micro-SD slot and I2S audio. 3.3 V logic.', { Extras: 'micro-SD, I2S' }),
  mkr('arduino-mkr-wifi-1010', 'Arduino MKR WiFi 1010', MCU.samd21_mkr, 'NINA-W102', 'SAMD21 + NINA-W102 Wi-Fi/BLE with a LiPo charger. 3.3 V logic.', { Wireless: 'Wi-Fi + BLE' }),
  mkr('arduino-mkr-1000', 'Arduino MKR1000 WiFi', MCU.samd21_mkr, 'ATWINC1500', 'SAMD21 + ATWINC1500 Wi-Fi and an ECC508 crypto chip. 3.3 V logic.', { Wireless: 'Wi-Fi (WINC1500)' }),
  mkr('arduino-mkr-wan-1310', 'Arduino MKR WAN 1310', MCU.samd21_mkr, 'CMWX1ZZABZ', 'SAMD21 with a Murata LoRa / LoRaWAN radio. 3.3 V logic.', { Wireless: 'LoRa 868/915 MHz' }),
  mkr('arduino-mkr-wan-1300', 'Arduino MKR WAN 1300', MCU.samd21_mkr, 'CMWX1ZZABZ', 'First MKR LoRa board (Murata module). 3.3 V logic.', { Wireless: 'LoRa' }),
  mkr('arduino-mkr-gsm-1400', 'Arduino MKR GSM 1400', MCU.samd21_mkr, 'SARA-U201', 'SAMD21 with a u-blox SARA-U201 3G/GSM modem. 3.3 V logic.', { Wireless: '2G / 3G' }),
  mkr('arduino-mkr-nb-1500', 'Arduino MKR NB 1500', MCU.samd21_mkr, 'SARA-R410M', 'SAMD21 with a u-blox SARA-R410M LTE-M / NB-IoT modem. 3.3 V logic.', { Wireless: 'LTE-M / NB-IoT' }),
  mkr('arduino-mkr-vidor-4000', 'Arduino MKR Vidor 4000', MCU.samd21_mkr, 'Cyclone 10 FPGA', 'SAMD21 + Intel Cyclone 10 FPGA + NINA Wi-Fi. 3.3 V logic.', { FPGA: 'Cyclone 10LP (16K LE)' }),
  mkr('arduino-mkr-fox-1200', 'Arduino MKR FOX 1200', MCU.samd21_mkr, 'ATA8520', 'SAMD21 with a Sigfox radio. 3.3 V logic.', { Wireless: 'Sigfox' }),
  mkr('arduino-portenta-h7', 'Arduino Portenta H7', MCU.stm32h747_mkr, 'STM32H747 + 1DX', 'Pro board: dual-core STM32H747 (M7 480 MHz + M4), Wi-Fi/BLE, MKR-style pins on the edges. MicroPython or C++.', { RAM: '8 MB SDRAM', Flash: '16 MB QSPI' }, '#2b2f36'),
  mkr('arduino-portenta-c33', 'Arduino Portenta C33', MCU.ra6m5_mkr, 'RA6M5 + ESP32-C3', 'Renesas RA6M5 (Cortex-M33 200 MHz) Portenta with Wi-Fi/BLE and Ethernet. 3.3 V logic.', { Flash: '2 MB + 16 MB QSPI' }, '#2b2f36'),
];

// =============================================================== Pico footprint
const PICO_BOARDS = [
  picoBoard({ type: 'rpi-pico-h', name: 'Raspberry Pi Pico H', mcu: MCU.rp2040, label: 'Raspberry Pi Pico H', description: 'Pico with pre-soldered headers and a 3-pin debug connector. Same RP2040 and pinout as the Pico.', specs: spec(MCU.rp2040, { Flash: '2 MB' }) }),
  picoBoard({ type: 'rpi-pico-wh', name: 'Raspberry Pi Pico WH', mcu: MCU.rp2040, label: 'Raspberry Pi Pico WH', wireless: true, description: 'Pico W with pre-soldered headers (Wi-Fi + BLE).', specs: spec(MCU.rp2040, { Wireless: 'CYW43439 Wi-Fi + BLE' }) }),
  picoBoard({ type: 'rpi-pico-2', name: 'Raspberry Pi Pico 2', mcu: MCU.rp2350, label: 'Raspberry Pi Pico 2', chip: ['RP2350', 'A2'], description: 'RP2350 (dual Cortex-M33 or RISC-V at 150 MHz), 4 MB flash, same pinout as the Pico.', specs: spec(MCU.rp2350, { Flash: '4 MB', SRAM: '520 KB' }) }),
  picoBoard({ type: 'rpi-pico-2-w', name: 'Raspberry Pi Pico 2 W', mcu: MCU.rp2350, label: 'Raspberry Pi Pico 2 W', chip: ['RP2350', 'A2'], wireless: true, description: 'Pico 2 with Wi-Fi + Bluetooth 5.2 (CYW43439).', specs: spec(MCU.rp2350, { Wireless: 'Wi-Fi + BLE 5.2' }) }),
  picoBoard({ type: 'pimoroni-pico-plus-2', name: 'Pimoroni Pico Plus 2', mcu: MCU.rp2350, label: 'PICO PLUS 2', chip: ['RP2350B', 'A2'], color: '#2b2f36', description: 'RP2350B board with 16 MB flash, 8 MB PSRAM and USB-C, in the Pico footprint.', specs: spec(MCU.rp2350, { Flash: '16 MB', PSRAM: '8 MB' }) }),
  picoBoard({ type: 'pimoroni-pico-lipo', name: 'Pimoroni Pico LiPo', mcu: MCU.rp2040, label: 'PICO LiPo', color: '#2b2f36', description: 'Pico-compatible RP2040 with a LiPo charger, USB-C and 16 MB flash.', specs: spec(MCU.rp2040, { Flash: '16 MB', Battery: 'LiPo charger' }) }),
  picoBoard({ type: 'weact-rp2040', name: 'WeAct RP2040', mcu: MCU.rp2040, label: 'WeAct RP2040', color: '#2b2f36', description: 'Pico-pinout RP2040 board with USB-C and up to 16 MB flash.', specs: spec(MCU.rp2040, { Flash: '4–16 MB' }) }),
  picoBoard({ type: 'waveshare-rp2040-plus', name: 'Waveshare RP2040-Plus', mcu: MCU.rp2040, label: 'RP2040-Plus', color: '#2b2f36', description: 'Pico-compatible RP2040 with USB-C, a LiPo header and 4/16 MB flash.', specs: spec(MCU.rp2040, { Flash: '4 / 16 MB' }) }),
  picoBoard({ type: 'vcc-gnd-yd-rp2040', name: 'VCC-GND YD-RP2040', mcu: MCU.rp2040, label: 'YD-RP2040', color: '#1f1f22', description: 'Pico-pinout RP2040 clone with USB-C, a user button and an RGB LED.', specs: spec(MCU.rp2040, { Flash: '4 / 16 MB' }) }),
];

// =============================================================== Feather footprint (16 + 12 pins, 0.8")
const FEATHER_LONG = 'RST 3V AREF GND A0 A1 A2 A3 A4 A5 SCK MOSI MISO RX:D0 TX:D1 D4';
const FEATHER_SHORT = 'SDA SCL D5 D6 D9 D10 D11 D12 D13 USB EN BAT';
const feather = (type, name, mcu, module, description, more, color = '#2b2f36', usb = 'usbc') => strip({
  type, name, mcu, w: 50.8, d: 22.86, span: 20.32, top: FEATHER_SHORT, bottom: FEATHER_LONG, shiftTop: 2, color, usb,
  module: module ? [module, 17, 14, 34] : null, chip: module ? null : [mcu.name.split(' ')[0], 7, 30, 10, Math.PI / 4],
  label: [name.replace(/^Adafruit /, ''), 25, 18.2, 0.85], description, specs: spec(mcu, more),
});
const FEATHER_BOARDS = [
  feather('feather-m0-basic', 'Adafruit Feather M0 Basic', MCU.feather_samd21, null, 'SAMD21 Feather (48 MHz Cortex-M0+) with a LiPo charger. 3.3 V logic.', { Flash: '256 KB' }, '#2b2f36', 'micro'),
  feather('feather-m0-express', 'Adafruit Feather M0 Express', MCU.feather_samd21, null, 'SAMD21 Feather with 2 MB flash and a NeoPixel (CircuitPython-ready). 3.3 V logic.', { Flash: '256 KB + 2 MB' }, '#2b2f36', 'micro'),
  feather('feather-m0-lora', 'Adafruit Feather M0 RFM95 LoRa', MCU.feather_samd21, 'RFM95W', 'SAMD21 Feather with an RFM95 LoRa radio (868/915 MHz).', { Wireless: 'LoRa' }, '#2b2f36', 'micro'),
  feather('feather-m4-express', 'Adafruit Feather M4 Express', MCU.feather_samd51, null, 'SAMD51 Feather (120 MHz Cortex-M4F) with 2 MB flash and two DACs. 3.3 V logic.', { Flash: '512 KB + 2 MB' }),
  feather('feather-rp2040', 'Adafruit Feather RP2040', MCU.feather_rp2040, null, 'RP2040 Feather with 8 MB flash, a NeoPixel and a STEMMA QT port.', { Flash: '8 MB' }),
  feather('feather-nrf52840-express', 'Adafruit Feather nRF52840 Express', MCU.feather_nrf52840, 'nRF52840', 'nRF52840 Feather (BLE 5, Cortex-M4F 64 MHz). 3.3 V logic.', { Wireless: 'BLE 5' }, '#2b2f36', 'micro'),
  feather('feather-nrf52840-sense', 'Adafruit Feather Bluefruit Sense', MCU.feather_nrf52840, 'nRF52840', 'nRF52840 Feather with IMU, magnetometer, microphone, light/colour, pressure and humidity sensors.', { Sensors: 'LSM6DS33, LIS3MDL, APDS9960, BMP280, SHT30, mic' }, '#2b2f36', 'micro'),
  feather('feather-esp32-v2', 'Adafruit Feather ESP32 V2', MCU.feather_esp32, 'ESP32-PICO-MINI', 'ESP32 Feather with 8 MB flash, 2 MB PSRAM and USB-C. 3.3 V logic.', { Wireless: 'Wi-Fi + BLE' }),
  feather('feather-huzzah32', 'Adafruit HUZZAH32 ESP32 Feather', MCU.feather_esp32, 'ESP32-WROOM-32', 'Original ESP32 Feather (WROOM-32 module). 3.3 V logic.', { Wireless: 'Wi-Fi + BLE' }, '#2b2f36', 'micro'),
  feather('feather-esp32-s2', 'Adafruit Feather ESP32-S2', MCU.feather_esp32s2, 'ESP32-S2', 'ESP32-S2 Feather with native USB and a STEMMA QT port.', { Wireless: 'Wi-Fi 4' }),
  feather('feather-esp32-s3', 'Adafruit Feather ESP32-S3', MCU.feather_esp32s3, 'ESP32-S3', 'ESP32-S3 Feather (dual-core 240 MHz, Wi-Fi + BLE 5).', { Wireless: 'Wi-Fi + BLE 5' }),
  feather('feather-esp32-c6', 'Adafruit Feather ESP32-C6', MCU.feather_esp32c6, 'ESP32-C6', 'ESP32-C6 Feather (RISC-V, Wi-Fi 6, Thread/Zigbee).', { Wireless: 'Wi-Fi 6 + BLE 5 + 802.15.4' }),
  feather('feather-huzzah-esp8266', 'Adafruit Feather HUZZAH ESP8266', MCU.feather_esp8266, 'ESP-12S', 'ESP8266 Feather with a LiPo charger. One analog input (0–1 V). 3.3 V logic.', { Wireless: 'Wi-Fi 4' }, '#2b2f36', 'micro'),
  feather('feather-32u4-basic', 'Adafruit Feather 32u4 Basic', MCU.feather_32u4, null, 'ATmega32U4 Feather at 8 MHz, 3.3 V, with native USB.', { Clock: '8 MHz' }, '#2b2f36', 'micro'),
  feather('feather-32u4-lora', 'Adafruit Feather 32u4 RFM95 LoRa', MCU.feather_32u4, 'RFM95W', 'ATmega32U4 Feather with an RFM95 LoRa radio.', { Wireless: 'LoRa' }, '#2b2f36', 'micro'),
  feather('feather-stm32f405', 'Adafruit Feather STM32F405 Express', MCU.feather_stm32f405, null, 'STM32F405 Feather (168 MHz Cortex-M4F) — runs MicroPython natively. 3.3 V logic.', { Flash: '1 MB + 2 MB' }),
  feather('sparkfun-thing-plus-esp32', 'SparkFun Thing Plus ESP32-WROOM', MCU.feather_esp32, 'ESP32-WROOM-32E', 'SparkFun\'s Feather-format ESP32 with a Qwiic connector.', { Wireless: 'Wi-Fi + BLE' }, '#c8312e'),
  feather('sparkfun-thing-plus-rp2040', 'SparkFun Thing Plus RP2040', MCU.feather_rp2040, null, 'Feather-format RP2040 with 16 MB flash, micro-SD and Qwiic.', { Flash: '16 MB' }, '#c8312e'),
  feather('sparkfun-thing-plus-samd51', 'SparkFun Thing Plus SAMD51', MCU.feather_samd51_sparkfun, null, 'Feather-format SAMD51 (120 MHz) with Qwiic.', { Flash: '1 MB' }, '#c8312e'),
  feather('particle-argon', 'Particle Argon', MCU.feather_nrf52840, 'ESP32 + nRF52840', 'Feather-format nRF52840 with an ESP32 Wi-Fi co-processor (Particle cloud).', { Wireless: 'Wi-Fi + BLE + Mesh' }, '#2b2f36', 'micro'),
  feather('particle-boron', 'Particle Boron', MCU.feather_nrf52840, 'SARA-R410M', 'Feather-format nRF52840 with an LTE-M cellular modem.', { Wireless: 'LTE-M + BLE' }, '#2b2f36', 'micro'),
  feather('um-feathers3', 'Unexpected Maker FeatherS3', MCU.feather_esp32s3, 'ESP32-S3', 'ESP32-S3 Feather with 16 MB flash and 8 MB PSRAM.', { Flash: '16 MB', PSRAM: '8 MB' }),
];

// =============================================================== XIAO / QT Py footprint (2 × 7)
const XIAO_TOP = '5V GND 3V3 D10 D9 D8 D7';
const XIAO_BOT = 'D0 D1 D2 D3 D4 D5 D6';
const xiao = (type, name, mcu, shield, description, more, o = {}) => strip({
  type, name, mcu, w: 21, d: 17.8, top: XIAO_TOP, bottom: XIAO_BOT, color: o.color || '#2b2f36', usb: 'usbc', usbAt: [-0.5, 8.9],
  module: [shield, 11, 11, 12.5], leds: [['LED', 0x3dff6a, 4.5, 4], ['PWR', 0xff4040, 4.5, 13.5]], description, specs: spec(mcu, more),
});
const QTPY_TOP = '5V GND 3V3 MOSI:D10 MISO:D9 SCK:D8 RX:D7';
const QTPY_BOT = 'A0:D0 A1:D1 A2:D2 A3:D3 SDA:D4 SCL:D5 TX:D6';
const qtpy = (type, name, mcu, shield, description, more) => strip({
  type, name, mcu, w: 21.6, d: 17.8, top: QTPY_TOP, bottom: QTPY_BOT, color: '#2b2f36', usb: 'usbc', usbAt: [-0.5, 8.9],
  chip: [shield, 5.5, 13, 8], leds: [['LED', 0xff60ff, 5, 4], ['PWR', 0x3dff6a, 5, 13.5]], description, specs: spec(mcu, more),
});
const XIAO_BOARDS = [
  xiao('xiao-samd21', 'Seeed XIAO SAMD21', MCU.xiao_samd21, 'XIAO SAMD21', 'Thumb-sized SAMD21 (48 MHz Cortex-M0+) with USB-C. 3.3 V logic.', { Size: '21 × 17.5 mm' }),
  xiao('xiao-esp32s3', 'Seeed XIAO ESP32S3', MCU.xiao_esp32s3, 'XIAO ESP32S3', 'ESP32-S3 XIAO with 8 MB PSRAM and 8 MB flash (Wi-Fi + BLE 5).', { Wireless: 'Wi-Fi + BLE 5' }),
  xiao('xiao-esp32s3-sense', 'Seeed XIAO ESP32S3 Sense', MCU.xiao_esp32s3, 'XIAO S3 Sense', 'XIAO ESP32S3 with a detachable OV2640 camera, microphone and micro-SD.', { Extras: 'OV2640 camera, mic, micro-SD' }),
  xiao('xiao-esp32c6', 'Seeed XIAO ESP32C6', MCU.xiao_esp32c6, 'XIAO ESP32C6', 'ESP32-C6 XIAO (Wi-Fi 6, BLE 5, Zigbee/Thread).', { Wireless: 'Wi-Fi 6 + BLE + 802.15.4' }),
  xiao('xiao-nrf52840', 'Seeed XIAO nRF52840', MCU.xiao_nrf52840, 'XIAO nRF52840', 'nRF52840 XIAO (BLE 5, NFC) with a LiPo charger.', { Wireless: 'BLE 5 + NFC' }),
  xiao('xiao-nrf52840-sense', 'Seeed XIAO nRF52840 Sense', MCU.xiao_nrf52840, 'XIAO BLE Sense', 'XIAO nRF52840 with a 6-axis IMU and PDM microphone.', { Sensors: 'LSM6DS3TR-C, PDM mic' }),
  xiao('xiao-rp2350', 'Seeed XIAO RP2350', MCU.xiao_rp2350, 'XIAO RP2350', 'RP2350 (dual Cortex-M33 150 MHz) XIAO.', { Flash: '2 MB' }),
  xiao('xiao-ra4m1', 'Seeed XIAO RA4M1', MCU.xiao_ra4m1, 'XIAO RA4M1', 'Renesas RA4M1 (the UNO R4 chip) in the XIAO footprint.', { Flash: '256 KB' }),
  xiao('xiao-mg24', 'Seeed XIAO MG24', MCU.xiao_mg24, 'XIAO MG24', 'Silicon Labs EFR32MG24 XIAO (Matter / Thread / BLE).', { Wireless: 'Thread / Matter / BLE' }),
  qtpy('qtpy-samd21', 'Adafruit QT Py SAMD21', MCU.qtpy_samd21, 'SAMD21E18', 'Tiny SAMD21 board with a STEMMA QT port and NeoPixel. 3.3 V logic.', { Size: '21.8 × 17.8 mm' }),
  qtpy('qtpy-rp2040', 'Adafruit QT Py RP2040', as(MCU.xiao_rp2040, 'RP2040 (QT Py)'), 'RP2040', 'Tiny RP2040 board with 8 MB flash, a STEMMA QT port and USB-C.', { Flash: '8 MB' }),
  qtpy('qtpy-esp32-s2', 'Adafruit QT Py ESP32-S2', MCU.qtpy_esp32s2, 'ESP32-S2', 'Tiny ESP32-S2 Wi-Fi board with STEMMA QT.', { Wireless: 'Wi-Fi 4' }),
  qtpy('qtpy-esp32-s3', 'Adafruit QT Py ESP32-S3', MCU.qtpy_esp32s3, 'ESP32-S3', 'Tiny ESP32-S3 board (Wi-Fi + BLE 5) with STEMMA QT.', { Wireless: 'Wi-Fi + BLE 5' }),
  qtpy('qtpy-esp32-c3', 'Adafruit QT Py ESP32-C3', MCU.qtpy_esp32c3, 'ESP32-C3', 'Tiny RISC-V ESP32-C3 board with STEMMA QT.', { Wireless: 'Wi-Fi + BLE 5' }),
  qtpy('qtpy-esp32-pico', 'Adafruit QT Py ESP32 Pico', MCU.qtpy_esp32, 'ESP32-PICO', 'Tiny classic-ESP32 board (PICO-V3-02, 8 MB flash, 2 MB PSRAM).', { Wireless: 'Wi-Fi + BLE' }),
];

// =============================================================== Pro Micro / ItsyBitsy / Teensy
const PROMICRO_TOP = 'RAW GND RST VCC:5V A3 A2 A1 A0 15:D15 14:D14 16:D16 10:D10';
const PROMICRO_BOT = 'TX:D1 RX:D0 GND GND 2:D2 3:D3 4:D4 5:D5 6:D6 7:D7 8:D8 9:D9';
const RP_PROMICRO_TOP = 'RAW GND RST 3V3 29 28 27 26 22 20 23 21';
const RP_PROMICRO_BOT = 'TX:0 RX:1 GND GND 2 3 4 5 6 7 8 9';
const ITSY_TOP = 'VBAT GND USB D13 D12 D11 D10 D9 D7 SDA SCL D5 TX:D1 RX:D0';
const ITSY_BOT = 'RST 3V AREF A0 A1 A2 A3 A4 A5 SCK MOSI MISO D2 EN';
const itsy = (type, name, mcu, description, more) => strip({ type, name, mcu, w: 36, d: 18, top: ITSY_TOP, bottom: ITSY_BOT, color: '#2b2f36', chip: [mcu.name.split(' ')[0], 6, 20, 8, Math.PI / 4], description, specs: spec(mcu, more) });
const T40_TOP = 'VIN GND 3V3 A9 A8 A7 A6 A5 A4 A3 A2 A1 A0 D13';
const T40_BOT = 'GND D0 D1 D2 D3 D4 D5 D6 D7 D8 D9 D10 D11 D12';
const T41_TOP = 'VIN GND 3V3 A9 A8 A7 A6 A5 A4 A3 A2 A1 A0 D13 GND D41 D40 D39 D38 D37 D36 D35 D34 D33';
const T41_BOT = 'GND D0 D1 D2 D3 D4 D5 D6 D7 D8 D9 D10 D11 D12 3V3 A10 A11 A12 A13 D28 D29 D30 D31 D32';
const T36_TOP = 'VIN GND 3V3 A9 A8 A7 A6 A5 A4 A3 A2 A1 A0 D13 GND D39 D38 D37 D36 D35 D34 D33 D32 D31';
const T36_BOT = 'GND D0 D1 D2 D3 D4 D5 D6 D7 D8 D9 D10 D11 D12 3V3 D24 D25 D26 D27 D28 D29 D30';
const T2_TOP = 'VCC:5V D21:A0 D20:A1 D19:A2 D18:A3 D17:A4 D16:A5 D15:A6 D14:A7 D13:A8 D12:A9 D11:A10';
const T2_BOT = 'GND D0 D1 D2 D3 D4 D5 D6 D7 D8 D9 D10';
const TPP_TOP = 'VCC:5V D27 D0 D1 D2 D3 D4 D5 D6 D7 D8 D9 D10 D11 D12 D13 D14 D15 D16 D17';
const TPP_BOT = 'GND D26 D25 D24 D23 D22 D21 D20 D19 D18 A0 A1 A2 A3 A4 A5 A6 A7 AREF D44';
const teensy = (type, name, mcu, rows, w, chipName, description, more, usb = 'micro') => strip({
  type, name, mcu, w, d: 17.8, top: rows[0], bottom: rows[1], color: '#1d6b3b', usb, chip: [chipName, 7, w * 0.55, 12, Math.PI / 4],
  leds: [['LED', 0xffa020, w * 0.3, 11]], description, specs: spec(mcu, more),
});
const SMALL_BOARDS = [
  strip({ type: 'sparkfun-pro-micro-5v', name: 'SparkFun Pro Micro 5V/16MHz', mcu: MCU.atmega32u4_promicro, w: 33, d: 18, top: PROMICRO_TOP, bottom: PROMICRO_BOT, color: '#c8312e', chip: ['ATMEGA32U4', 7, 18, 11, Math.PI / 4],
    description: 'Tiny ATmega32U4 board with native USB (keyboard / mouse). I2C on 2/3, RX/TX LEDs on 17/30.', specs: spec(MCU.atmega32u4_promicro, { Clock: '16 MHz' }) }),
  strip({ type: 'sparkfun-pro-micro-3v3', name: 'SparkFun Pro Micro 3.3V/8MHz', mcu: { ...MCU.atmega32u4_promicro, vcc: 3.3, adcRef: 3.3, name: 'ATmega32U4 @ 8 MHz (3.3 V)' }, w: 33, d: 18, top: PROMICRO_TOP.replace('VCC:5V', 'VCC:3V3'), bottom: PROMICRO_BOT, color: '#c8312e', chip: ['ATMEGA32U4', 7, 18, 11, Math.PI / 4],
    description: '3.3 V / 8 MHz Pro Micro for 3.3 V sensors.', specs: spec({ ...MCU.atmega32u4_promicro, vcc: 3.3 }, { Clock: '8 MHz' }) }),
  strip({ type: 'sparkfun-pro-micro-rp2040', name: 'SparkFun Pro Micro RP2040', mcu: MCU.rp2040, num: gp, w: 33, d: 18, top: RP_PROMICRO_TOP, bottom: RP_PROMICRO_BOT, color: '#c8312e', usb: 'usbc', chip: ['RP2040', 7, 18, 10],
    description: 'RP2040 in the Pro Micro footprint with 16 MB flash, a Qwiic port and a WS2812 LED.', specs: spec(MCU.rp2040, { Flash: '16 MB' }) }),
  strip({ type: 'adafruit-kb2040', name: 'Adafruit KB2040 (Kee Boar)', mcu: MCU.rp2040, num: gp, w: 33, d: 18, top: RP_PROMICRO_TOP, bottom: RP_PROMICRO_BOT, color: '#2b2f36', usb: 'usbc', chip: ['RP2040', 7, 18, 10],
    description: 'RP2040 Pro Micro replacement for keyboards (8 MB flash, STEMMA QT, NeoPixel).', specs: spec(MCU.rp2040, { Flash: '8 MB' }) }),
  strip({ type: 'nice-nano-v2', name: 'nice!nano v2', mcu: { ...MCU.atmega32u4_promicro, id: 'nrf52840', vcc: 3.3, adcRef: 3.3, adcMax: 4095, name: 'nRF52840 (Pro Micro pinout)', ledBuiltin: 15, ledActiveLow: false, constants: { ...MCU.atmega32u4_promicro.constants, LED_BUILTIN: 15 } },
    w: 33, d: 18, top: PROMICRO_TOP.replace('VCC:5V', 'VCC:3V3'), bottom: PROMICRO_BOT, color: '#2b2f36', usb: 'usbc', chip: ['nRF52840', 7, 18, 10],
    description: 'Wireless (BLE) keyboard controller: nRF52840 in the Pro Micro footprint.', specs: { MCU: 'nRF52840 (Cortex-M4F, BLE 5)', 'Logic level': '3.3 V', Languages: 'Arduino C++' } }),
  itsy('itsybitsy-m0', 'Adafruit ItsyBitsy M0 Express', MCU.feather_samd21, 'Tiny SAMD21 board (48 MHz) with 2 MB flash and a 5 V level-shifted output on pin 5. 3.3 V logic.', { Flash: '256 KB + 2 MB' }),
  itsy('itsybitsy-m4', 'Adafruit ItsyBitsy M4 Express', MCU.feather_samd51, 'Tiny SAMD51 board (120 MHz Cortex-M4F) with two DACs. 3.3 V logic.', { Flash: '512 KB + 2 MB' }),
  itsy('itsybitsy-rp2040', 'Adafruit ItsyBitsy RP2040', MCU.feather_rp2040, 'Tiny RP2040 board with 8 MB flash and a NeoPixel. 3.3 V logic.', { Flash: '8 MB' }),
  itsy('itsybitsy-nrf52840', 'Adafruit ItsyBitsy nRF52840 Express', MCU.feather_nrf52840, 'Tiny nRF52840 BLE board. 3.3 V logic.', { Wireless: 'BLE 5' }),
  itsy('itsybitsy-32u4-5v', 'Adafruit ItsyBitsy 32u4 5V', { ...MCU.feather_32u4, vcc: 5, adcRef: 5, name: 'ATmega32U4 @ 16 MHz' }, 'Tiny 5 V ATmega32U4 board with native USB.', { Clock: '16 MHz' }),
  itsy('itsybitsy-esp32', 'Adafruit ItsyBitsy ESP32', MCU.feather_esp32, 'Tiny ESP32 (PICO-V3) Wi-Fi + BLE board. 3.3 V logic.', { Wireless: 'Wi-Fi + BLE' }),
  teensy('teensy-40', 'Teensy 4.0', MCU.imxrt1062_t40, [T40_TOP, T40_BOT], 35.6, 'IMXRT1062', '600 MHz Cortex-M7 in a 35 × 18 mm board — one of the fastest microcontrollers. 3.3 V logic, not 5 V tolerant.', { Flash: '2 MB', RAM: '1 MB' }),
  teensy('teensy-41', 'Teensy 4.1', MCU.imxrt1062, [T41_TOP, T41_BOT], 61, 'IMXRT1062', 'Teensy 4.0 in a longer board: 55 I/O, Ethernet PHY, micro-SD and PSRAM pads. 3.3 V logic.', { Flash: '8 MB', RAM: '1 MB', Ethernet: '10/100 PHY' }),
  teensy('teensy-36', 'Teensy 3.6', MCU.mk66fx1m0, [T36_TOP, T36_BOT], 61, 'MK66FX1M0', '180 MHz Cortex-M4F with micro-SD and USB host. 3.3 V logic.', { Flash: '1 MB', RAM: '256 KB' }),
  teensy('teensy-32', 'Teensy 3.2', MCU.mk20dx256, [T40_TOP, T40_BOT], 35.6, 'MK20DX256', '72 MHz Cortex-M4 with 5 V tolerant pins. 3.3 V logic.', { Flash: '256 KB', '5 V tolerant': 'yes' }),
  teensy('teensy-lc', 'Teensy LC', MCU.mkl26z64, [T40_TOP, T40_BOT], 35.6, 'MKL26Z64', 'Low-cost 48 MHz Cortex-M0+ Teensy. 3.3 V logic.', { Flash: '62 KB' }),
  teensy('teensy-20', 'Teensy 2.0', MCU.teensy2, [T2_TOP, T2_BOT], 30.5, 'ATMEGA32U4', 'ATmega32U4 Teensy (16 MHz, 5 V) with native USB.', { Clock: '16 MHz' }, 'micro'),
  teensy('teensy-pp-20', 'Teensy++ 2.0', MCU.teensypp2, [TPP_TOP, TPP_BOT], 50.8, 'AT90USB1286', 'AT90USB1286 Teensy (128 KB flash, 46 I/O, 5 V).', { Flash: '128 KB', SRAM: '8 KB' }, 'micro'),
];

// =============================================================== ESP32 / ESP8266 dev boards (real GPIO numbers)
const esp = (type, name, mcu, rows, w, d, span, module, description, more, o = {}) => strip({
  type, name, mcu, num: gpio, w, d, span, top: rows[0], bottom: rows[1], color: o.color || '#2b2f36', usb: o.usb || 'micro',
  module: module ? [module, o.mw || Math.min(18, w * 0.33), o.md || Math.min(16, d * 0.62), o.mx ?? w * 0.72] : null, chip: o.chip,
  buttons: o.buttons ?? [[6, 4], [6, d - 4]], label: o.label, description, specs: spec(mcu, more), extra: o.extra, pinsUp: o.pinsUp,
});
const DEVKITC_TOP = 'GND 23 22 TX:1 RX:3 21 GND 19 18 5 17 16 4 0 2 15 SD1 SD0 CLK';
const DEVKITC_BOT = '3V3 EN VP:36 VN:39 34 35 32 33 25 26 27 14 12 GND 13 SD2 SD3 CMD 5V';
const S2_TOP = 'GND 46 45 44 43 42 41 40 39 38 37 36 35 34 33 26 21 20 19 18 GND';
const S2_BOT = '3V3 3V3 RST 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 5V';
const C3M_TOP = 'GND TX:21 RX:20 GND 9 8 GND 7 6 GND 5 4 GND 3 GND';
const C3M_BOT = 'GND 3V3 3V3 2 3 GND RST GND 0 1 10 GND 5V 5V GND';
const C6_TOP = 'GND TX:16 RX:17 15 23 22 21 20 19 18 9 GND 13 12 GND NC';
const C6_BOT = '3V3 RST 4 5 6 7 0 1 8 10 11 2 3 5V GND NC';
const H2_TOP = 'GND TX:24 RX:23 GND 14 13 12 11 10 GND 9 8 22 27 GND';
const H2_BOT = 'GND 3V3 3V3 RST 0 1 2 3 4 5 GND 25 26 5V GND';
const LITE_TOP = 'GND 23 22 21 19 18 5 17 16 4 0 2 15 BAT';
const LITE_BOT = '3V3 EN VP:36 VN:39 32 33 34 35 25 26 27 14 12 13';
const D32_TOP = '3V3 GND 23 22 1 3 21 19 18 5 17 16 4 0 2 15';
const D32_BOT = 'EN VP:36 VN:39 34 35 32 33 25 26 27 14 12 13 GND 5V BAT';
const TDISPLAY_TOP = 'GND GND 21 22 17 2 15 13 12 GND GND 3V3';
const TDISPLAY_BOT = '3V3 SVP:36 37 38 SVN:39 32 33 25 26 27 GND 5V';
const CAM_TOP = '5V GND 12 13 15 14 2 4';
const CAM_BOT = '3V3 16 0 GND VCC:3V3 U0R:3 U0T:1 GND';
const PICOKIT_TOP = 'GND SD1 SD0 CLK 21 22 19 23 18 5 10 9 RX:3 TX:1 35 34 38';
const PICOKIT_BOT = '3V3 EN VP:36 VN:39 25 26 32 33 27 14 12 13 15 2 4 0 5V';
const THING_TOP = 'GND 3V3 VBAT RST VP:36 VN:39 32 33 34 35 25 26 27 14 12 13 0 GND GND 5V';
const THING_BOT = 'GND 3V3 5V TX:1 RX:3 21 22 17 16 23 19 18 5 15 2 4 GND GND 3V3 VBAT';
const HELTEC_TOP = 'GND 5V VE VE RX:44 TX:43 RST 0 36 35 34 33 47 48 26 21 20 19';
const HELTEC_BOT = 'GND 3V3 3V3 37 46 45 42 41 40 39 38 1 2 3 4 5 6 7';
const FB_TOP = '3V3 GND 13 12 14 15 0 4 16 17 5 18 23 19 22 21';
const FB_BOT = 'VB 5V GND RST 36 39 34 35 32 33 25 26 27 2 TX:1 RX:3';
const LIPO_TOP = 'GND 5V 3V3 EN 36 39 34 35 32 33 25 26 27 14 12 13 15 2 4 GND';
const LIPO_BOT = 'GND 3V3 23 22 TX:1 RX:3 21 19 18 5 17 16 0 GND NC NC NC NC 5V GND';
const TINY_TOP = 'BAT GND 5V 3V3 4 15 14 32 33 27';
const TINY_BOT = 'RST 25 26 18 19 5 23 22 21 GND';
const TINYS3_TOP = 'BAT GND 5V 3V3 4 5 6 7 8 9';
const TINYS3_BOT = 'RST 1 2 3 34 36 35 37 43 44';
const ZERO_TOP = '5V GND 3V3 29 28 27 26 15 14';
const ZERO_BOT = '0 1 2 3 4 5 6 7 8';
const S3ZERO_TOP = '5V GND 3V3 13 12 11 10 9 8';
const S3ZERO_BOT = 'TX:43 RX:44 1 2 3 4 5 6 7';
const SM_TOP = '5 6 7 8 9 10 RX:20 TX:21';
const SM_BOT = '5V GND 3V3 4 3 2 1 0';
const C6SM_TOP = '5V GND 3V3 7 6 18 15 14';
const C6SM_BOT = 'TX:16 RX:17 0 1 2 3 4 5';
const H2SM_TOP = '5V GND 3V3 14 13 12 22 10';
const H2SM_BOT = 'TX:24 RX:23 0 1 2 3 4 5';
const S2MINI_TOP = 'EN 3 5 7 9 11 12 13 14 15 16 17 18 21 33 35';
const S2MINI_BOT = '3V3 1 2 4 6 8 10 GND 34 36 37 38 39 40 VBUS GND';
const S3MINI_TOP = 'TX:43 RX:44 SCL:9 SDA:8 7 6 GND 5V';
const S3MINI_BOT = 'RST 1 12 11 10 13 4 3V3';
const C3MINI_TOP = 'TX:21 RX:20 SCL:9 SDA:8 7 6 GND 5V';
const C3MINI_BOT = 'RST 3 2 1 0 10 4 3V3';
const NODEMCU32S_TOP = 'GND 23 22 TX:1 RX:3 21 GND 19 18 5 17 16 4 0 2 15 SD1 SD0 CLK';
const NODEMCU32S_BOT = '3V3 EN VP:36 VN:39 34 35 32 33 25 26 27 14 12 GND 13 SD2 SD3 CMD 5V';
const D1MINI32_TOP = 'TX:1 RX:3 22 21 17 16 GND 5V';
const D1MINI32_BOT = 'RST 36 26 18 19 23 5 3V3';

const ESP_BOARDS = [
  esp('esp32-devkitc-v4', 'ESP32-DevKitC V4 (38-pin)', MCU.esp32, [DEVKITC_TOP, DEVKITC_BOT], 54.4, 27.9, 25.4, 'ESP32-WROOM-32E', 'Espressif\'s reference ESP32 board, 38 pins. GPIO34–39 are input-only; GPIO6–11 are wired to the flash (do not use).', { Wireless: 'Wi-Fi + BLE 4.2', ADC: '12-bit (ADC1: 32–39)' }),
  esp('esp32-devkitc-wrover', 'ESP32-DevKitC WROVER-E', MCU.esp32, [DEVKITC_TOP, DEVKITC_BOT], 54.4, 27.9, 25.4, 'ESP32-WROVER-E', 'DevKitC with the WROVER module (8 MB PSRAM). GPIO16/17 are used by the PSRAM.', { PSRAM: '8 MB' }, { mw: 18, md: 22 }),
  esp('nodemcu-32s', 'NodeMCU-32S', MCU.esp32, [NODEMCU32S_TOP, NODEMCU32S_BOT], 51.4, 25.4, 22.86, 'ESP-32S', 'Ai-Thinker NodeMCU-style ESP32 board (38 pins, 0.9" row spacing).', { Wireless: 'Wi-Fi + BLE' }),
  esp('esp32-s2-saola-1', 'ESP32-S2-Saola-1', MCU.esp32s2, [S2_TOP, S2_BOT], 63, 25.4, 22.86, 'ESP32-S2-WROVER', 'Espressif ESP32-S2 dev board (single-core LX7, native USB OTG, no Bluetooth). RGB LED on GPIO18.', { Wireless: 'Wi-Fi 4', ADC: '13-bit' }),
  esp('esp32-c3-devkitm-1', 'ESP32-C3-DevKitM-1', MCU.esp32c3, [C3M_TOP, C3M_BOT], 54, 25.4, 22.86, 'ESP32-C3-MINI-1', 'Espressif RISC-V ESP32-C3 board. RGB LED on GPIO8.', { Wireless: 'Wi-Fi + BLE 5' }),
  esp('esp32-c6-devkitc-1', 'ESP32-C6-DevKitC-1', MCU.esp32c6, [C6_TOP, C6_BOT], 58, 25.4, 22.86, 'ESP32-C6-WROOM-1', 'Espressif ESP32-C6: Wi-Fi 6, BLE 5, Thread/Zigbee (802.15.4). RGB LED on GPIO8.', { Wireless: 'Wi-Fi 6 + BLE 5 + 802.15.4' }, { usb: 'usbc' }),
  esp('esp32-h2-devkitm-1', 'ESP32-H2-DevKitM-1', MCU.esp32h2, [H2_TOP, H2_BOT], 54, 25.4, 22.86, 'ESP32-H2-MINI-1', 'Espressif ESP32-H2: Thread / Zigbee / BLE 5 — no Wi-Fi. RGB LED on GPIO8.', { Wireless: '802.15.4 + BLE 5' }, { usb: 'usbc' }),
  esp('esp32-s3-devkitm-1', 'ESP32-S3-DevKitM-1', MCU.esp32s3, ['GND TX:43 RX:44 1 2 42 41 40 39 38 37 36 35 0 45 48 47 21 20 19 GND', '3V3 3V3 RST 4 5 6 7 15 16 17 18 8 3 46 9 10 11 12 13 14 5V'], 62.7, 25.4, 22.86, 'ESP32-S3-MINI-1', 'Compact ESP32-S3 dev board with the MINI module. RGB LED on GPIO48.', { Wireless: 'Wi-Fi + BLE 5' }, { usb: 'usbc' }),
  esp('lolin32-lite', 'WEMOS LOLIN32 Lite', MCU.esp32, [LITE_TOP, LITE_BOT], 50, 25.4, 22.86, null, 'Low-cost ESP32 board with a LiPo charger. LED on GPIO22.', { Battery: 'LiPo charger' }, { chip: ['ESP32-D0WDQ6', 7, 32, 12] }),
  esp('lolin-d32', 'WEMOS LOLIN D32', MCU.esp32, [D32_TOP, D32_BOT], 57, 25.4, 22.86, 'ESP32-WROOM-32', 'ESP32 WROOM board with a LiPo charger. LED on GPIO5.', { Battery: 'LiPo charger' }),
  esp('lolin-d32-pro', 'WEMOS LOLIN D32 Pro', MCU.esp32, [D32_TOP, D32_BOT], 60, 25.4, 22.86, 'ESP32-WROVER-B', 'ESP32 WROVER board (4 MB PSRAM) with micro-SD, LiPo charger and TFT connector.', { PSRAM: '4 MB', Extras: 'micro-SD, TFT connector' }, { mw: 18, md: 22 }),
  esp('lolin-s2-mini', 'WEMOS LOLIN S2 Mini', MCU.esp32s2, [S2MINI_TOP, S2MINI_BOT], 42, 25.6, 22.86, null, 'ESP32-S2 in the D1 mini size with native USB-C. LED on GPIO15.', { Wireless: 'Wi-Fi 4' }, { usb: 'usbc', chip: ['ESP32-S2FN4R2', 7, 21, 12] }),
  esp('lolin-s3-mini', 'WEMOS LOLIN S3 Mini', MCU.esp32s3, [S3MINI_TOP, S3MINI_BOT], 34.3, 25.4, 22.86, null, 'ESP32-S3 in the D1 mini footprint (USB-C, RGB LED on GPIO47).', { Wireless: 'Wi-Fi + BLE 5' }, { usb: 'usbc', chip: ['ESP32-S3FH4R2', 7, 20, 12] }),
  esp('lolin-c3-mini', 'WEMOS LOLIN C3 Mini', MCU.esp32c3, [C3MINI_TOP, C3MINI_BOT], 34.3, 25.4, 22.86, null, 'ESP32-C3 in the D1 mini footprint. RGB LED on GPIO7.', { Wireless: 'Wi-Fi + BLE 5' }, { usb: 'usbc', chip: ['ESP32-C3FH4', 6, 20, 10] }),
  esp('wemos-d1-mini-esp32', 'WEMOS D1 Mini ESP32', MCU.esp32, [D1MINI32_TOP, D1MINI32_BOT], 39, 31, 22.86, 'ESP32-WROOM-32', 'ESP32 in a D1-mini-compatible layout (outer pin rows).', { Wireless: 'Wi-Fi + BLE' }),
  esp('ttgo-t-display', 'LilyGO TTGO T-Display', MCU.esp32, [TDISPLAY_TOP, TDISPLAY_BOT], 51.5, 25, 22.86, null, 'ESP32 with a 1.14" 135 × 240 ST7789 colour TFT and two buttons (GPIO0, GPIO35).', { Display: '1.14" ST7789 TFT' }, { usb: 'usbc', chip: ['ESP32-D0WDQ6', 6, 8, 12], extra: (k) => { k.box(30, 1.6, 17, KM.black, 30, 12.5, { round: 0.5 }); k.box(25, 0.2, 13.5, KM.dark, 30, 12.5, { y0: k.T + 1.6 }); } }),
  esp('lilygo-t-display-s3', 'LilyGO T-Display-S3', i2cOn(MCU.esp32s3, 43, 44), ['GND GND 43 44 18 17 21 16 GND 3V3 3V3 5V', 'GND 1 2 3 10 11 12 13 GND 5V NC NC'], 62, 25, 22.86, null, 'ESP32-S3 with a 1.9" 170 × 320 colour TFT (parallel bus) and two buttons.', { Display: '1.9" ST7789 TFT' }, { usb: 'usbc', chip: ['ESP32-S3R8', 6, 8, 12], extra: (k) => { k.box(42, 1.6, 20, KM.black, 36, 12.5, { round: 0.5 }); k.box(37, 0.2, 15.5, KM.dark, 36, 12.5, { y0: k.T + 1.6 }); } }),
  esp('esp32-cam', 'ESP32-CAM (AI-Thinker)', i2cOn(MCU.esp32, 14, 15), [CAM_TOP, CAM_BOT], 40.5, 27, 22.86, 'ESP32-S', 'ESP32 with an OV2640 camera, micro-SD and a bright flash LED on GPIO4. No USB: program it through an FTDI / ESP32-CAM-MB adapter.', { Camera: 'OV2640 2 MP', Extras: 'micro-SD, flash LED (GPIO4)' }, { buttons: [[10, 13.5]], extra: (k) => { k.box(8.5, 3, 8.5, KM.black, 28, 13.5, { round: 0.6 }); k.cyl(2.8, 2.4, KM.dark, 28, 13.5, { y0: k.T + 3 }); } }),
  esp('esp32-pico-kit', 'ESP32-PICO-KIT', MCU.esp32pico, [PICOKIT_TOP, PICOKIT_BOT], 52, 20.3, 17.78, null, 'Espressif\'s tiny board around the ESP32-PICO-D4 system-in-package.', { Wireless: 'Wi-Fi + BLE' }, { chip: ['ESP32-PICO-D4', 7, 36, 12] }),
  esp('sparkfun-esp32-thing', 'SparkFun ESP32 Thing', MCU.esp32, [THING_TOP, THING_BOT], 58.4, 25.4, 22.86, null, 'SparkFun\'s ESP32 board with a LiPo charger. LED on GPIO5, button on GPIO0.', { Battery: 'LiPo charger' }, { color: '#c8312e', chip: ['ESP32', 7, 38, 12] }),
  esp('heltec-wifi-lora-32-v3', 'Heltec WiFi LoRa 32 V3', i2cOn(MCU.esp32s3, 41, 42), [HELTEC_TOP, HELTEC_BOT], 50.2, 25.5, 22.86, null, 'ESP32-S3 + SX1262 LoRa radio with a 0.96" OLED. LED on GPIO35.', { Wireless: 'Wi-Fi + BLE + LoRa', Display: '0.96" OLED' }, { usb: 'usbc', chip: ['ESP32-S3FN8', 6, 9, 12], extra: (k) => { k.box(26, 1.4, 14, KM.black, 32, 12.7, { round: 0.4 }); k.box(22, 0.2, 11, KM.dark, 32, 12.7, { y0: k.T + 1.4 }); } }),
  esp('firebeetle-esp32-e', 'DFRobot FireBeetle 2 ESP32-E', MCU.esp32, [FB_TOP, FB_BOT], 60, 25.4, 22.86, 'ESP32-WROOM-32E', 'Low-power ESP32 board with a LiPo charger and RGB LED.', { Battery: 'LiPo charger' }, { usb: 'usbc' }),
  esp('olimex-esp32-devkit-lipo', 'Olimex ESP32-DevKit-LiPo', MCU.esp32, [LIPO_TOP, LIPO_BOT], 55, 28, 25.4, 'ESP32-WROOM-32', 'Open-hardware ESP32 board with a LiPo charger.', { Battery: 'LiPo charger' }, { color: '#2a7a3a' }),
  esp('tinypico', 'TinyPICO', MCU.esp32pico, [TINY_TOP, TINY_BOT], 32, 18, 15.24, null, 'World\'s smallest full ESP32 board (ESP32-PICO-D4, 4 MB PSRAM) with a DotStar LED.', { PSRAM: '4 MB' }, { usb: 'usbc', chip: ['ESP32-PICO-D4', 7, 20, 12], buttons: [] }),
  esp('um-tinys3', 'Unexpected Maker TinyS3', MCU.esp32s3, [TINYS3_TOP, TINYS3_BOT], 35, 18, 15.24, null, 'Tiny ESP32-S3 board with 8 MB PSRAM and an RGB LED.', { PSRAM: '8 MB' }, { usb: 'usbc', chip: ['ESP32-S3', 7, 20, 12], buttons: [] }),
  esp('waveshare-esp32-s3-zero', 'Waveshare ESP32-S3-Zero', MCU.esp32s3, [S3ZERO_TOP, S3ZERO_BOT], 23.5, 18, 15.24, null, 'Stamp-sized ESP32-S3 board with castellated pads and a WS2812 LED on GPIO21.', { Wireless: 'Wi-Fi + BLE 5' }, { usb: 'usbc', chip: ['ESP32-S3FH4R2', 6, 14, 10], buttons: [] }),
  esp('esp32-c6-supermini', 'ESP32-C6 SuperMini', MCU.esp32c6_supermini, [C6SM_TOP, C6SM_BOT], 22.5, 18, 15.24, null, 'Thumb-sized ESP32-C6 board (Wi-Fi 6, Thread/Zigbee). LED on GPIO15.', { Wireless: 'Wi-Fi 6 + BLE 5 + 802.15.4' }, { usb: 'usbc', chip: ['ESP32-C6', 5, 12, 8], buttons: [[5, 4.5], [5, 13.5]] }),
  esp('esp32-h2-supermini', 'ESP32-H2 SuperMini', MCU.esp32h2, [H2SM_TOP, H2SM_BOT], 22.5, 18, 15.24, null, 'Thumb-sized ESP32-H2 board (Thread / Zigbee / BLE, no Wi-Fi).', { Wireless: '802.15.4 + BLE 5' }, { usb: 'usbc', chip: ['ESP32-H2', 5, 12, 8], buttons: [[5, 4.5], [5, 13.5]] }),
  // ESP8266 boards (NodeMCU D-names)
  strip({ type: 'nodemcu-v3-lolin', name: 'NodeMCU V3 (LoLin, ESP8266)', mcu: MCU.esp8266, w: 58, d: 31, span: 27.94, top: 'D0 D1 D2 D3 D4 3V3 GND D5 D6 D7 D8 RX TX GND 3V3', bottom: 'A0 RSV RSV SD3 SD2 SD1 CMD SD0 CLK GND 3V3 EN RST GND VIN', module: ['ESP-12E', 16, 24, 46], usb: 'micro', chip: ['CH340G', 6, 14, 8, Math.PI / 2],
    description: 'Wide ESP8266 NodeMCU (LoLin V3, CH340). Rows are 1.1" apart, so it covers the whole breadboard — use two boards side by side or jumpers.', specs: spec(MCU.esp8266, { USB: 'CH340G' }) }),
  strip({ type: 'esp-01', name: 'ESP-01 / ESP-01S (ESP8266)', mcu: { ...MCU.esp8266, name: 'ESP8266 (ESP-01)', i2c: { sda: 'D3', scl: 'D4' }, constants: { ...MCU.esp8266.constants, SDA: 0, SCL: 2 } }, w: 24.7, d: 14.3, span: 2.54, top: 'RX GPIO0:D3 GPIO2:D4 GND', bottom: '3V3 RST EN TX', pinsUp: true, usb: 'none', usbAt: [-50, 0], chip: ['ESP8266EX', 5, 12, 8], buttons: [],
    description: 'Tiny ESP8266 module with only GPIO0 and GPIO2 (plus RX/TX). 3.3 V only — never connect 5 V. Usually used as a Wi-Fi add-on via AT commands.', specs: spec(MCU.esp8266, { 'Usable GPIO': 'GPIO0, GPIO2, RX (3), TX (1)' }) }),
  strip({ type: 'feather-huzzah-breakout', name: 'Adafruit HUZZAH ESP8266 Breakout', mcu: MCU.esp8266, w: 38, d: 25.4, span: 22.86, top: 'GND TX RX VIN:5V 3V3 RST EN D0 D5 D6 D7 D8', bottom: 'A0 D3 D4 D2 D1 GND NC NC NC NC NC NC', module: ['ESP-12S', 16, 15, 26],
    description: 'ESP8266 breakout with a 3.3 V regulator and level-shifted RX. GPIO0 button for programming.', specs: spec(MCU.esp8266, {}) }),
  strip({ type: 'witty-cloud', name: 'Witty Cloud (ESP8266)', mcu: MCU.esp8266, w: 31, d: 31, span: 22.86, top: 'GND D0 D1 D2 D3 D4 D5 D6', bottom: 'A0 RST EN 3V3 GND TX RX VIN', module: ['ESP-12F', 15, 16, 16],
    description: 'Compact ESP8266 board with an RGB LED (D6/D7/D8), an LDR on A0 and a button on D2.', specs: spec(MCU.esp8266, { Extras: 'RGB LED, LDR, button' }) }),
  strip({ type: 'wemos-d1-mini-pro', name: 'WEMOS D1 mini Pro', mcu: MCU.esp8266, w: 34.2, d: 25.6, span: 22.86, top: 'TX RX D1 D2 D3 D4 GND 5V', bottom: 'RST A0 D0 D5 D6 D7 D8 3V3', module: ['ESP8266EX 16MB', 12, 15, 26],
    description: 'D1 mini with 16 MB flash and an external-antenna connector.', specs: spec(MCU.esp8266, { Flash: '16 MB' }) }),
  strip({ type: 'sparkfun-esp8266-thing', name: 'SparkFun ESP8266 Thing Dev', mcu: MCU.esp8266, w: 51, d: 25.4, span: 22.86, top: 'GND VIN 3V3 RST EN D7 D6 D5 D0 A0', bottom: 'GND TX RX 3V3 D2 D1 D3 D4 D8 GND', chip: ['ESP8266EX', 6, 30, 12], color: '#c8312e',
    description: 'SparkFun ESP8266 board with an on-board antenna and FTDI USB.', specs: spec(MCU.esp8266, {}) }),
];

// =============================================================== STM32 / pyboard / micro:bit / ATtiny boards
const BLACKPILL_TOP = 'B12 B13 B14 B15 A8 A9 A10 A11 A12 A15 B3 B4 B5 B6 B7 B8 B9 5V GND 3V3';
const BLACKPILL_BOT = 'VB C13 C14 C15 RST A0 A1 A2 A3 A4 A5 A6 A7 B0 B1 B2 B10 3V3 GND 5V';
const stmNum = (row) => row.replace(/\b([ABC])(\d+)\b/g, '$1$2:P$1$2');
const OTHER_BOARDS = [
  strip({ type: 'weact-blackpill-f411', name: 'WeAct Black Pill (STM32F411)', mcu: MCU.stm32f411, w: 53, d: 21, top: stmNum(BLACKPILL_TOP), bottom: stmNum(BLACKPILL_BOT), color: '#1f1f22', usb: 'usbc', chip: ['STM32F411', 7, 30, 12, Math.PI / 4], buttons: [[42, 6], [42, 15]],
    description: 'STM32F411CE (100 MHz Cortex-M4F, 512 KB flash) board with USB-C. LED on PC13 (active LOW), KEY button on PA0. Runs MicroPython too.', specs: spec(MCU.stm32f411, { Flash: '512 KB', SRAM: '128 KB' }) }),
  strip({ type: 'weact-blackpill-f401', name: 'WeAct Black Pill (STM32F401)', mcu: MCU.stm32f401, w: 53, d: 21, top: stmNum(BLACKPILL_TOP), bottom: stmNum(BLACKPILL_BOT), color: '#1f1f22', usb: 'usbc', chip: ['STM32F401', 7, 30, 12, Math.PI / 4], buttons: [[42, 6], [42, 15]],
    description: 'STM32F401CC (84 MHz Cortex-M4F) Black Pill. LED on PC13 (active LOW).', specs: spec(MCU.stm32f401, { Flash: '256 KB', SRAM: '64 KB' }) }),
  strip({ type: 'maple-mini', name: 'Maple Mini (STM32F103)', mcu: MCU.stm32f103_maple, w: 51, d: 18, top: stmNum('VIN GND RST 3V3 B8 B9 B7 B6 B5 B4 B3 A15 A14 A13 A12 A11 A10 A9 A8 B15'), bottom: stmNum('VB GND B14 B13 B12 C13 C14 C15 B11 B10 B2 B1 B0 A7 A6 A5 A4 A3 A2 A1'), color: '#2b2f36', chip: ['STM32F103', 7, 27, 12, Math.PI / 4],
    description: 'LeafLabs Maple Mini: STM32F103CB (72 MHz Cortex-M3) in a 2 × 20 breadboard board. LED on PB1.', specs: spec(MCU.stm32f103_maple, { Flash: '128 KB' }) }),
  strip({ type: 'weact-stm32g431-core', name: 'WeAct STM32G431 Core', mcu: MCU.stm32g431, w: 53, d: 21, top: stmNum(BLACKPILL_TOP), bottom: stmNum(BLACKPILL_BOT), color: '#1f1f22', usb: 'usbc', chip: ['STM32G431', 7, 30, 12, Math.PI / 4],
    description: 'STM32G431CB (170 MHz Cortex-M4F with math accelerators) core board. LED on PC6.', specs: spec(MCU.stm32g431, { Flash: '128 KB' }) }),
  strip({ type: 'pyboard-v11', name: 'MicroPython pyboard v1.1', mcu: MCU.pyboard, w: 43, d: 40, span: 35.56, top: 'VIN GND 3V3 RST X1 X2 X3 X4 X5 X6 X7 X8 X9 X10 X11 X12', bottom: 'BAT GND 3V3 Y1 Y2 Y3 Y4 Y5 Y6 Y7 Y8 Y9 Y10 Y11 Y12 NC', color: '#2b2f36', chip: ['STM32F405RG', 9, 22, 16],
    leds: [['LED', 0xff3030, 36, 20], ['PWR', 0x3dff6a, 36, 24]], buttons: [[8, 20], [8, 26]],
    description: 'The original MicroPython board (STM32F405, 168 MHz). Use Pin(\'X1\'), pyb.LED(1)… X/Y pins are 3.3 V, most 5 V tolerant.', specs: spec(MCU.pyboard, { Flash: '1 MB', SRAM: '192 KB' }) }),
  strip({ type: 'microbit-v2', name: 'BBC micro:bit V2', mcu: MCU.nrf52833, num: (n) => `P${n}`, w: 51.6, d: 42, top: null, bottom: '3 0 4 5 6 7 1 8 9 10 11 12 2 13 14 15 16 3V 19 20 GND', pinsUp: true, color: '#2b2f36', usb: 'micro', usbAt: [25.8, 40, Math.PI / 2],
    chip: ['nRF52833', 6, 36, 10], leds: [['LED', 0xff3020, 25.8, 22]], buttons: [[8, 22], [44, 22]],
    extra: (k) => { for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) k.box(1, 0.6, 1.8, KM.red, 19.8 + c * 3, 16 + r * 3, {}); },
    description: 'Education board (nRF52833): 5×5 LED matrix, buttons A/B, speaker, mic, accelerometer. Edge pins P0–P20. Program in MicroPython (machine.Pin, or the microbit pins).', specs: spec(MCU.nrf52833, { Extras: '5×5 LEDs, 2 buttons, speaker, mic, IMU' }) }),
  strip({ type: 'microbit-v1', name: 'BBC micro:bit V1.5', mcu: MCU.nrf51822, num: (n) => `P${n}`, w: 51.6, d: 42, top: null, bottom: '3 0 4 5 6 7 1 8 9 10 11 12 2 13 14 15 16 3V 19 20 GND', pinsUp: true, color: '#2b2f36', usb: 'micro', usbAt: [25.8, 40, Math.PI / 2],
    chip: ['nRF51822', 6, 36, 10], leds: [['LED', 0xff3020, 25.8, 22]], buttons: [[8, 22], [44, 22]],
    extra: (k) => { for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) k.box(1, 0.6, 1.8, KM.red, 19.8 + c * 3, 16 + r * 3, {}); },
    description: 'First micro:bit (nRF51822, 16 MHz Cortex-M0): 5×5 LED matrix, two buttons, accelerometer, compass.', specs: spec(MCU.nrf51822, { Extras: '5×5 LEDs, 2 buttons, IMU' }) }),
  strip({ type: 'calliope-mini-3', name: 'Calliope mini 3', mcu: as(MCU.nrf52833, 'nRF52833 (Calliope mini)'), num: (n) => `P${n}`, w: 52, d: 52, top: null, bottom: '0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 19 20 3V GND', pinsUp: true, color: '#e8792c', usb: 'micro', usbAt: [26, 50, Math.PI / 2],
    chip: ['nRF52833', 6, 38, 10], buttons: [[8, 26], [44, 26]], leds: [['LED', 0xff3020, 26, 30]],
    extra: (k) => { for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) k.box(1, 0.6, 1.8, KM.red, 20 + c * 3, 20 + r * 3, {}); },
    description: 'German education board (nRF52833) with LED matrix, RGB LEDs, motor driver and Grove ports. MicroPython.', specs: spec(MCU.nrf52833, { Extras: 'LED matrix, 3 RGB LEDs, motor driver' }) }),
  strip({ type: 'digispark-attiny85', name: 'Digispark ATtiny85', mcu: MCU.attiny85, num: (n) => `P${n}`, w: 18, d: 26, span: 15.24, top: '5 4 3 2 1 0', bottom: '5V GND VIN', shiftBottom: 1.5, color: '#2b2f36', usb: 'none', usbAt: [-50, 0], chip: ['ATTINY85', 4.5, 10, 6],
    leds: [['LED', 0xff3020, 13, 8], ['PWR', 0x3dff6a, 13, 18]], buttons: [],
    extra: (k) => { k.box(12, 0.6, 18, KM.pin, 9, -5, { round: 0.2 }); },   // USB-A plug traces on the PCB edge
    description: 'ATtiny85 (16.5 MHz, 6 KB usable flash) plugged straight into USB. P1 has the LED. P3/P4 are used by USB. int is 16-bit like the UNO.', specs: spec(MCU.attiny85, { Flash: '8 KB (6 KB free)', SRAM: '512 B' }) }),
  strip({ type: 'adafruit-trinket-5v', name: 'Adafruit Trinket 5V', mcu: MCU.attiny85, num: (n) => `P${n}`, w: 15.3, d: 27, span: 12.7, top: 'BAT GND 4 3 RST', bottom: '5V 0 1 2 3V3', color: '#2b2f36', usb: 'micro', usbAt: [7.6, -1, Math.PI / 2], chip: ['ATTINY85', 4, 7.6, 6],
    leds: [['LED', 0xff3020, 4, 22], ['PWR', 0x3dff6a, 11, 22]], buttons: [[7.6, 22]],
    description: 'Tiny ATtiny85 board (8 MHz, 5 V). Pins #0–#4; red LED on #1.', specs: spec(MCU.attiny85, { Clock: '8 MHz' }) }),
  strip({ type: 'adafruit-trinket-m0', name: 'Adafruit Trinket M0', mcu: MCU.trinket_m0, w: 15.3, d: 27, span: 12.7, top: 'BAT GND D4 D3 RST', bottom: 'USB D0 D1 D2 3V', color: '#2b2f36', usb: 'micro', usbAt: [7.6, -1, Math.PI / 2], chip: ['SAMD21E18', 4, 7.6, 8],
    leds: [['LED', 0xff3020, 4, 22], ['PWR', 0x3dff6a, 11, 22]], buttons: [[7.6, 22]],
    description: 'Trinket with a SAMD21 (48 MHz Cortex-M0+) and a DotStar LED. 3.3 V logic. Pins D0–D4 (all analog-capable).', specs: spec(MCU.trinket_m0, { Flash: '256 KB' }) }),
];

// =============================================================== Raspberry-Pi-header computers (Python)
const PI_BOARDS = [
  piHeaderBoard({ type: 'rpi3b', name: 'Raspberry Pi 3 Model B', title: 'Raspberry Pi 3 Model B V1.2', sub: '© Raspberry Pi 2015', soc: ['BROADCOM', 'BCM2837', '© 2015'], ram: ['ELPIDA', '1GB LPDDR2'], mcuName: 'BCM2837 (Raspberry Pi OS)',
    description: 'Quad-core 1.2 GHz Pi with Wi-Fi and Bluetooth. Same 40-pin header: Python with RPi.GPIO or gpiozero.', specs: { CPU: '4× Cortex-A53 @ 1.2 GHz', RAM: '1 GB', GPIO: '26 pins, 3.3 V', Languages: 'Python 3 (RPi.GPIO, gpiozero)' } }),
  piHeaderBoard({ type: 'rpi3b-plus', name: 'Raspberry Pi 3 Model B+', title: 'Raspberry Pi 3 Model B+', sub: '© Raspberry Pi 2017', soc: ['BROADCOM', 'BCM2837B0', '© 2017'], ram: ['ELPIDA', '1GB LPDDR2'], mcuName: 'BCM2837B0 (Raspberry Pi OS)',
    description: '1.4 GHz Pi 3 with dual-band Wi-Fi and Gigabit-over-USB Ethernet. 40-pin header, Python.', specs: { CPU: '4× Cortex-A53 @ 1.4 GHz', RAM: '1 GB', GPIO: '26 pins, 3.3 V', Languages: 'Python 3 (RPi.GPIO, gpiozero)' } }),
  piHeaderBoard({ type: 'rpi3a-plus', name: 'Raspberry Pi 3 Model A+', title: 'Raspberry Pi 3 Model A+', sub: '© Raspberry Pi 2018', soc: ['BROADCOM', 'BCM2837B0', '© 2018'], ram: ['ELPIDA', '512MB'], mcuName: 'BCM2837B0 (Raspberry Pi OS)',
    description: 'Smaller, cheaper Pi 3 (512 MB, one USB port) with the full 40-pin header.', specs: { CPU: '4× Cortex-A53 @ 1.4 GHz', RAM: '512 MB', GPIO: '26 pins, 3.3 V', Languages: 'Python 3 (RPi.GPIO, gpiozero)' } }),
  piHeaderBoard({ type: 'rpi2b', name: 'Raspberry Pi 2 Model B', title: 'Raspberry Pi 2 Model B V1.1', sub: '© Raspberry Pi 2014', soc: ['BROADCOM', 'BCM2836', '© 2014'], ram: ['ELPIDA', '1GB LPDDR2'], mcuName: 'BCM2836 (Raspberry Pi OS)', wireless: false,
    description: 'Quad-core 900 MHz Pi (no Wi-Fi). 40-pin header, Python.', specs: { CPU: '4× Cortex-A7 @ 900 MHz', RAM: '1 GB', GPIO: '26 pins, 3.3 V', Languages: 'Python 3 (RPi.GPIO, gpiozero)' } }),
  piHeaderBoard({ type: 'rpi1b-plus', name: 'Raspberry Pi 1 Model B+', title: 'Raspberry Pi Model B+ V1.2', sub: '© Raspberry Pi 2014', soc: ['BROADCOM', 'BCM2835', '© 2014'], ram: ['SAMSUNG', '512MB'], mcuName: 'BCM2835 (Raspberry Pi OS)', wireless: false,
    description: 'The first Pi with the 40-pin header (single-core 700 MHz). Python.', specs: { CPU: 'ARM1176 @ 700 MHz', RAM: '512 MB', GPIO: '26 pins, 3.3 V', Languages: 'Python 3 (RPi.GPIO, gpiozero)' } }),
  piHeaderBoard({ type: 'rpi400', name: 'Raspberry Pi 400 (GPIO header)', title: 'Raspberry Pi 400', sub: '© Raspberry Pi 2020', soc: ['BROADCOM', 'BCM2711C0T', '© 2020'], ram: ['MICRON', '4GB LPDDR4'], mcuName: 'BCM2711C0 (Raspberry Pi OS)',
    description: 'The Pi built into a keyboard (1.8 GHz BCM2711). Shown as its main board; the 40-pin header is at the back.', specs: { CPU: '4× Cortex-A72 @ 1.8 GHz', RAM: '4 GB', GPIO: '26 pins, 3.3 V', Languages: 'Python 3 (RPi.GPIO, gpiozero)' } }),
  piHeaderBoard({ type: 'rpi-zero', name: 'Raspberry Pi Zero', form: 'zero', title: 'Raspberry Pi Zero V1.3', sub: '© Raspberry Pi 2015', soc: ['BCM2835', 'Broadcom'], wireless: false, mcuName: 'BCM2835 (Raspberry Pi OS)',
    description: 'The original $5 Pi Zero (single-core 1 GHz, no wireless). Full 40-pin GPIO header, Python.', specs: { CPU: 'ARM1176 @ 1 GHz', RAM: '512 MB', GPIO: '26 pins, 3.3 V', Languages: 'Python 3 (RPi.GPIO, gpiozero)' } }),
  piHeaderBoard({ type: 'rpi-zero-w', name: 'Raspberry Pi Zero W', form: 'zero', title: 'Raspberry Pi Zero W V1.1', sub: '© Raspberry Pi 2017', soc: ['BCM2835', 'Broadcom'], mcuName: 'BCM2835 (Raspberry Pi OS)',
    description: 'Pi Zero with Wi-Fi and Bluetooth. Python on the 40-pin header.', specs: { CPU: 'ARM1176 @ 1 GHz', RAM: '512 MB', Wireless: 'Wi-Fi + BT 4.1', Languages: 'Python 3 (RPi.GPIO, gpiozero)' } }),
  piHeaderBoard({ type: 'rpi-zero-wh', name: 'Raspberry Pi Zero WH', form: 'zero', title: 'Raspberry Pi Zero WH', sub: '© Raspberry Pi 2018', soc: ['BCM2835', 'Broadcom'], mcuName: 'BCM2835 (Raspberry Pi OS)',
    description: 'Pi Zero W with the 40-pin header already soldered.', specs: { CPU: 'ARM1176 @ 1 GHz', RAM: '512 MB', Wireless: 'Wi-Fi + BT 4.1', Languages: 'Python 3 (RPi.GPIO, gpiozero)' } }),
  piHeaderBoard({ type: 'jetson-nano', name: 'NVIDIA Jetson Nano Developer Kit', title: 'NVIDIA Jetson Nano', sub: 'P3450 carrier board', color: '#1c4f2f', soc: ['NVIDIA', 'TEGRA X1', 'P3448 module'], ram: ['SAMSUNG', '4GB LPDDR4'], mcuName: 'Tegra X1 (Jetson.GPIO)',
    extra: (k) => { k.box(40, 12, 34, KM.dark, 34, 24, { round: 1.2 }); for (let i = 0; i < 12; i++) k.box(0.9, 10, 32, KM.steel, 17 + i * 3.1, 24, { y0: k.T + 12 }); },
    description: 'AI computer (128-core Maxwell GPU) with a Raspberry-Pi-compatible 40-pin header. Program the GPIO in Python with Jetson.GPIO (same API as RPi.GPIO).', specs: { CPU: '4× Cortex-A57 @ 1.43 GHz', GPU: '128-core Maxwell', RAM: '4 GB', GPIO: '40-pin, 3.3 V', Languages: 'Python 3 (Jetson.GPIO / RPi.GPIO API)' } }),
  piHeaderBoard({ type: 'jetson-orin-nano', name: 'NVIDIA Jetson Orin Nano Super', title: 'NVIDIA Jetson Orin Nano', sub: 'P3768 carrier board', color: '#1c1f22', soc: ['NVIDIA', 'ORIN', 'P3767 module'], ram: ['MICRON', '8GB LPDDR5'], mcuName: 'Jetson Orin (Jetson.GPIO)',
    extra: (k) => { k.box(42, 16, 36, KM.dark, 34, 25, { round: 1.2 }); k.cyl(14, 4, KM.black, 34, 25, { y0: k.T + 16 }); },
    description: 'Ampere-GPU AI computer with the 40-pin Pi-compatible header (Jetson.GPIO in Python).', specs: { CPU: '6× Cortex-A78AE', GPU: '1024-core Ampere', RAM: '8 GB', Languages: 'Python 3 (Jetson.GPIO / RPi.GPIO API)' } }),
  piHeaderBoard({ type: 'orange-pi-zero-2w', name: 'Orange Pi Zero 2W', form: 'zero', title: 'Orange Pi Zero 2W', sub: 'Allwinner H618', color: '#1c1f22', soc: ['H618', 'Allwinner'], mcuName: 'Allwinner H618 (Linux, wiringOP)',
    description: 'Pi-Zero-sized Allwinner H618 board with the 40-pin header (BCM-style numbering in Python).', specs: { CPU: '4× Cortex-A53 @ 1.5 GHz', RAM: '1–4 GB', Languages: 'Python 3 (GPIO API)' } }),
  piHeaderBoard({ type: 'banana-pi-m2-zero', name: 'Banana Pi BPI-M2 Zero', form: 'zero', title: 'Banana Pi M2 Zero', sub: 'Allwinner H3', color: '#1c1f22', soc: ['H3', 'Allwinner'], mcuName: 'Allwinner H3 (Linux)',
    description: 'Pi Zero-shaped Allwinner H3 board with Wi-Fi and the 40-pin header.', specs: { CPU: '4× Cortex-A7 @ 1.2 GHz', RAM: '512 MB', Languages: 'Python 3 (GPIO API)' } }),
  piHeaderBoard({ type: 'radxa-zero-3w', name: 'Radxa ZERO 3W', form: 'zero', title: 'Radxa ZERO 3W', sub: 'Rockchip RK3566', color: '#1c1f22', soc: ['RK3566', 'Rockchip'], mcuName: 'Rockchip RK3566 (Linux)',
    description: 'Pi-Zero-sized RK3566 board with Wi-Fi 6 and the 40-pin header.', specs: { CPU: '4× Cortex-A55 @ 1.6 GHz', RAM: '1–8 GB', Languages: 'Python 3 (GPIO API)' } }),
  piHeaderBoard({ type: 'libre-le-potato', name: 'Libre Computer Le Potato', title: 'Libre Computer AML-S905X-CC', sub: '"Le Potato"', color: '#2b2f36', soc: ['AMLOGIC', 'S905X', 'Quad A53'], ram: ['SAMSUNG', '2GB DDR3'], mcuName: 'Amlogic S905X (Linux)', wireless: false,
    description: 'Pi 3 form-factor Amlogic S905X board with a Pi-compatible 40-pin header.', specs: { CPU: '4× Cortex-A53 @ 1.5 GHz', RAM: '2 GB', Languages: 'Python 3 (GPIO API)' } }),
  piHeaderBoard({ type: 'orange-pi-3b', name: 'Orange Pi 3B', title: 'Orange Pi 3B', sub: 'Rockchip RK3566', color: '#1c4f2f', soc: ['ROCKCHIP', 'RK3566', 'Quad A55'], ram: ['SAMSUNG', '4GB LPDDR4'], mcuName: 'Rockchip RK3566 (Linux)',
    description: 'Pi 4-sized RK3566 board with M.2 and the 40-pin header.', specs: { CPU: '4× Cortex-A55 @ 1.8 GHz', RAM: '2–8 GB', Languages: 'Python 3 (GPIO API)' } }),
  piHeaderBoard({ type: 'rock-4se', name: 'Radxa ROCK 4SE', title: 'ROCK 4SE', sub: 'Rockchip RK3399-T', color: '#1c1f22', soc: ['ROCKCHIP', 'RK3399-T', 'Hexa core'], ram: ['SAMSUNG', '4GB LPDDR4'], mcuName: 'Rockchip RK3399-T (Linux)',
    description: 'Six-core RK3399 board in the Pi form factor with the 40-pin header.', specs: { CPU: '2× A72 + 4× A53', RAM: '4 GB', Languages: 'Python 3 (GPIO API)' } }),
  piHeaderBoard({ type: 'odroid-c4', name: 'ODROID-C4', title: 'ODROID-C4', sub: 'Hardkernel', color: '#1c3f6f', soc: ['AMLOGIC', 'S905X3', 'Quad A55'], ram: ['SAMSUNG', '4GB DDR4'], mcuName: 'Amlogic S905X3 (Linux)', wireless: false,
    extra: (k) => { k.box(30, 12, 30, KM.dark, 28, 30, { round: 1 }); for (let i = 0; i < 10; i++) k.box(0.9, 8, 28, KM.dark, 15 + i * 3, 30, { y0: k.T + 12 }); },
    description: 'Hardkernel\'s Amlogic S905X3 board with a big heatsink and the Pi-style 40-pin header.', specs: { CPU: '4× Cortex-A55 @ 2 GHz', RAM: '4 GB', Languages: 'Python 3 (GPIO API)' } }),
];

// =============================================================== bare DIP microcontrollers (breadboard Arduino)
/** names: one entry per DIP pin (pin 1 first): [net, label]. Power pins: 'VCC', 'GND'. */
function dipMcu({ type, name, mcu, names, lines, description, specs }) {
  const list = dipPins(names.map(([net, label], i) => [/^(VCC|GND|AVCC|XTAL|NC|AREF)/.test(net) ? `${net}_${i + 1}` : net, label])).map((p) => ({ ...p, net: /_\d+$/.test(p.id) ? p.id.replace(/_\d+$/, '').replace(/^AVCC$/, 'VCC') : p.id }));
  // Power: the chip is shown as powered (it supplies its own VCC rail at the logic voltage).
  const vccId = list.find((p) => p.net === 'VCC').id, gndId = list.find((p) => p.net === 'GND').id;
  let shared;
  return {
    type, name, category: 'Microcontrollers', description, leaded: true, insertDepth: 2.5, simulated: true, mcu, defaults: {},
    power: { gnd: gndId, supplies: [[vccId, mcu.vcc, 0.5]] }, boardLeds: { power: null, builtin: null, tx: null },
    pins: () => list,
    groups: () => {
      const by = {};
      for (const p of list) (by[p.net] ||= []).push(p.id);
      return Object.values(by).filter((g) => g.length > 1);
    },
    summary: () => `${name} · ${mcu.name}`,
    specs,
    build() { shared ||= dipBuild(names.length, lines, { wide: names.length > 28 }); return shared.clone(); },
    setLed() {},
  };
}
const M328 = [['RESET', 'RESET'], ['D0', 'PD0 / D0 RX'], ['D1', 'PD1 / D1 TX'], ['D2', 'PD2 / D2'], ['D3', 'PD3 / D3 ~'], ['D4', 'PD4 / D4'], ['VCC', 'VCC'], ['GND', 'GND'], ['XTAL1', 'XTAL1'], ['XTAL2', 'XTAL2'],
  ['D5', 'PD5 / D5 ~'], ['D6', 'PD6 / D6 ~'], ['D7', 'PD7 / D7'], ['D8', 'PB0 / D8'], ['D9', 'PB1 / D9 ~'], ['D10', 'PB2 / D10 ~'], ['D11', 'PB3 / D11 ~ MOSI'], ['D12', 'PB4 / D12 MISO'], ['D13', 'PB5 / D13 SCK'],
  ['AVCC', 'AVCC'], ['AREF', 'AREF'], ['GND', 'GND'], ['A0', 'PC0 / A0'], ['A1', 'PC1 / A1'], ['A2', 'PC2 / A2'], ['A3', 'PC3 / A3'], ['A4', 'PC4 / A4 SDA'], ['A5', 'PC5 / A5 SCL']];
const T85 = [['P5', 'PB5 / RESET / A0'], ['P3', 'PB3 / A3'], ['P4', 'PB4 / A2 ~'], ['GND', 'GND'], ['P0', 'PB0 ~ SDA'], ['P1', 'PB1 ~'], ['P2', 'PB2 / A1 SCL'], ['VCC', 'VCC']];
const T84 = [['VCC', 'VCC'], ['NC', 'PB0 XTAL1'], ['NC', 'PB1 XTAL2'], ['RESET', 'PB3 RESET'], ['P10', 'PB2 / 8'], ['P7', 'PA7 / 7 ~'], ['P6', 'PA6 / 6 ~ SDA'], ['P5', 'PA5 / 5 ~'], ['P4', 'PA4 / 4 SCL'], ['P3', 'PA3 / 3'], ['P2', 'PA2 / 2'], ['P1', 'PA1 / 1'], ['P0', 'PA0 / 0'], ['GND', 'GND']];
const DIP_BOARDS = [
  dipMcu({ type: 'mcu-atmega328p-pu', name: 'ATmega328P-PU (DIP-28)', mcu: { ...MCU.atmega328p, ledBuiltin: null }, names: M328, lines: ['ATMEGA328P-PU', 'Microchip'],
    description: 'The UNO\'s chip on its own ("Arduino on a breadboard"). Pins are labelled with their Arduino numbers. Shown running at 16 MHz with the Arduino bootloader; it powers itself in the simulation.', specs: spec(MCU.atmega328p, { Package: 'DIP-28', Flash: '32 KB', SRAM: '2 KB' }) }),
  dipMcu({ type: 'mcu-atmega168-pu', name: 'ATmega168PA-PU (DIP-28)', mcu: { ...MCU.atmega168, ledBuiltin: null }, names: M328, lines: ['ATMEGA168PA', 'Microchip'],
    description: 'Half-size ATmega328 (16 KB flash, 1 KB RAM), same pinout.', specs: spec(MCU.atmega168, { Package: 'DIP-28', Flash: '16 KB' }) }),
  dipMcu({ type: 'mcu-atmega8a-pu', name: 'ATmega8A-PU (DIP-28)', mcu: { ...MCU.atmega8, ledBuiltin: null }, names: M328, lines: ['ATMEGA8A-PU', 'Microchip'],
    description: 'Classic 8 KB AVR with the same pinout as the ATmega328P (only 3 PWM pins: 9, 10, 11).', specs: spec(MCU.atmega8, { Package: 'DIP-28', Flash: '8 KB' }) }),
  dipMcu({ type: 'mcu-attiny85-20pu', name: 'ATtiny85-20PU (DIP-8)', mcu: { ...MCU.attiny85, ledBuiltin: null }, names: T85, lines: ['ATTINY85', '20PU'],
    description: '8-pin AVR (8 KB flash) programmed with the ATTinyCore: pins 0–4 (PB0–PB4), A1–A3 analog, PWM on 0, 1, 4. int is 16-bit.', specs: spec(MCU.attiny85, { Package: 'DIP-8', Flash: '8 KB', SRAM: '512 B' }) }),
  dipMcu({ type: 'mcu-attiny84a-pu', name: 'ATtiny84A-PU (DIP-14)', mcu: MCU.attiny84, names: T84, lines: ['ATTINY84A', 'PU'],
    description: '14-pin AVR (8 KB flash) with 11 I/O pins (0–10), 8 analog inputs and 4 PWM pins.', specs: spec(MCU.attiny84, { Package: 'DIP-14', Flash: '8 KB' }) }),
];

export const BOARDS3 = [...UNO_BOARDS, ...MEGA_BOARDS, ...NANO_BOARDS, ...MKR_BOARDS, ...PICO_BOARDS, ...FEATHER_BOARDS, ...XIAO_BOARDS, ...SMALL_BOARDS, ...ESP_BOARDS, ...OTHER_BOARDS, ...PI_BOARDS, ...DIP_BOARDS];
