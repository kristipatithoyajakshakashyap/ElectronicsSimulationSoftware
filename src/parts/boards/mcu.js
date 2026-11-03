// Microcontroller profiles (pure): GPIO numbering, PWM/ADC capability, logic voltage, Arduino constants.
// Board header pins reference these through their `net` names (e.g. "D13", "A0", "GPIO2", "GP15").

function pins(list) {
  // list items: [net, gpio, code, { pwm, adc, adcCh, out: false (input-only) }]
  return list.map(([net, gpio, code, f = {}]) => ({ net, gpio, code: String(code), pwm: !!f.pwm, adc: !!f.adc, out: f.out !== false, note: f.note }));
}

const avrDigital = (n, pwm) => Array.from({ length: n }, (_, i) => [`D${i}`, i, i, { pwm: pwm.includes(i) }]);
const avrAnalog = (n, base) => Array.from({ length: n }, (_, i) => [`A${i}`, base + i, `A${i}`, { adc: true }]);
const analogConsts = (n, base) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`A${i}`, base + i]));

export const MCU = {
  atmega328p: {
    id: 'atmega328p', name: 'ATmega328P', vcc: 5, adcMax: 1023, adcRef: 5, ledBuiltin: 13, ledActiveLow: false,
    pins: pins([...avrDigital(14, [3, 5, 6, 9, 10, 11]), ...avrAnalog(6, 14)]),
    constants: { LED_BUILTIN: 13, ...analogConsts(6, 14), SDA: 18, SCL: 19 },
    i2c: { sda: 'A4', scl: 'A5' },
  },
  atmega328p_nano: {
    id: 'atmega328p_nano', name: 'ATmega328P', vcc: 5, adcMax: 1023, adcRef: 5, ledBuiltin: 13, ledActiveLow: false,
    pins: pins([...avrDigital(14, [3, 5, 6, 9, 10, 11]), ...avrAnalog(8, 14)]),
    constants: { LED_BUILTIN: 13, ...analogConsts(8, 14), SDA: 18, SCL: 19 },
    i2c: { sda: 'A4', scl: 'A5' },
  },
  atmega2560: {
    id: 'atmega2560', name: 'ATmega2560', vcc: 5, adcMax: 1023, adcRef: 5, ledBuiltin: 13, ledActiveLow: false,
    pins: pins([...avrDigital(54, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 44, 45, 46]), ...avrAnalog(16, 54)]),
    constants: { LED_BUILTIN: 13, ...analogConsts(16, 54), SDA: 20, SCL: 21 },
    i2c: { sda: 'D20', scl: 'D21' },
  },
  esp32: {
    id: 'esp32', name: 'ESP32-WROOM-32', vcc: 3.3, adcMax: 4095, adcRef: 3.3, ledBuiltin: 2, ledActiveLow: false,
    pins: pins([
      ['GPIO0', 0, 0, { pwm: true }], ['GPIO1', 1, 1, { note: 'TX0' }], ['GPIO2', 2, 2, { pwm: true }], ['GPIO3', 3, 3, { note: 'RX0' }],
      ['GPIO4', 4, 4, { pwm: true, adc: true }], ['GPIO5', 5, 5, { pwm: true }], ['GPIO12', 12, 12, { pwm: true, adc: true }],
      ['GPIO13', 13, 13, { pwm: true, adc: true }], ['GPIO14', 14, 14, { pwm: true, adc: true }], ['GPIO15', 15, 15, { pwm: true, adc: true }],
      ['GPIO16', 16, 16, { pwm: true }], ['GPIO17', 17, 17, { pwm: true }], ['GPIO18', 18, 18, { pwm: true }], ['GPIO19', 19, 19, { pwm: true }],
      ['GPIO21', 21, 21, { pwm: true, note: 'SDA' }], ['GPIO22', 22, 22, { pwm: true, note: 'SCL' }], ['GPIO23', 23, 23, { pwm: true }],
      ['GPIO25', 25, 25, { pwm: true, adc: true }], ['GPIO26', 26, 26, { pwm: true, adc: true }], ['GPIO27', 27, 27, { pwm: true, adc: true }],
      ['GPIO32', 32, 32, { pwm: true, adc: true }], ['GPIO33', 33, 33, { pwm: true, adc: true }],
      ['GPIO34', 34, 34, { adc: true, out: false }], ['GPIO35', 35, 35, { adc: true, out: false }],
      ['GPIO36', 36, 36, { adc: true, out: false, note: 'VP' }], ['GPIO39', 39, 39, { adc: true, out: false, note: 'VN' }],
    ]),
    constants: { LED_BUILTIN: 2, A0: 36, A3: 39, A4: 32, A5: 33, A6: 34, A7: 35, A10: 4, A11: 0, A12: 2, A13: 15, A14: 13, A15: 12, A16: 14, A17: 27, A18: 25, A19: 26, SDA: 21, SCL: 22 },
    i2c: { sda: 'GPIO21', scl: 'GPIO22' },
    langs: ['cpp', 'python'],
  },
  esp8266: {
    id: 'esp8266', name: 'ESP8266 (ESP-12E)', vcc: 3.3, adcMax: 1023, adcRef: 3.3, ledBuiltin: 2, ledActiveLow: true,
    pins: pins([
      ['D0', 16, 'D0'], ['D1', 5, 'D1', { pwm: true, note: 'SCL' }], ['D2', 4, 'D2', { pwm: true, note: 'SDA' }], ['D3', 0, 'D3', { pwm: true }],
      ['D4', 2, 'D4', { pwm: true, note: 'LED' }], ['D5', 14, 'D5', { pwm: true }], ['D6', 12, 'D6', { pwm: true }], ['D7', 13, 'D7', { pwm: true }],
      ['D8', 15, 'D8', { pwm: true }], ['RX', 3, 'RX'], ['TX', 1, 'TX'], ['A0', 17, 'A0', { adc: true, out: false }],
    ]),
    constants: { LED_BUILTIN: 2, A0: 17, D0: 16, D1: 5, D2: 4, D3: 0, D4: 2, D5: 14, D6: 12, D7: 13, D8: 15, RX: 3, TX: 1, SDA: 4, SCL: 5 },
    i2c: { sda: 'D2', scl: 'D1' },
    langs: ['cpp', 'python'],
  },
  rp2040: {
    id: 'rp2040', name: 'RP2040', vcc: 3.3, adcMax: 1023, adcRef: 3.3, ledBuiltin: 25, ledActiveLow: false,
    pins: pins([
      ...Array.from({ length: 23 }, (_, i) => [`GP${i}`, i, i, { pwm: true }]),
      ['GP25', 25, 25, { pwm: true, note: 'on-board LED' }],
      ['GP26', 26, 26, { pwm: true, adc: true }], ['GP27', 27, 27, { pwm: true, adc: true }], ['GP28', 28, 28, { pwm: true, adc: true }], ['GP29', 29, 29, { pwm: true, adc: true }],
    ]),
    constants: { LED_BUILTIN: 25, A0: 26, A1: 27, A2: 28, SDA: 4, SCL: 5 },
    i2c: { sda: 'GP4', scl: 'GP5' },
    langs: ['cpp', 'python'],
  },
  bcm2711: {
    id: 'bcm2711', name: 'BCM2711 (Raspberry Pi OS)', vcc: 3.3, adcMax: 1023, adcRef: 3.3, ledBuiltin: null, ledActiveLow: false,
    // GPIO 0-27 on the 40-pin header. No analog inputs: use an MCP3008 ADC chip on SPI0. Software PWM on every pin.
    pins: pins(Array.from({ length: 28 }, (_, i) => [`GPIO${i}`, i, i, { pwm: true, note: { 2: 'SDA', 3: 'SCL', 12: 'PWM0', 13: 'PWM1', 18: 'PWM0', 19: 'PWM1', 14: 'TXD', 15: 'RXD', 10: 'MOSI', 9: 'MISO', 11: 'SCLK', 8: 'CE0', 7: 'CE1' }[i] }])),
    constants: {},
    i2c: { sda: 'GPIO2', scl: 'GPIO3' },
    langs: ['python', 'cpp'],
  },
};

// ---- more MCUs (added with the extra boards) ----
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
Object.assign(MCU, {
  atmega32u4: {
    id: 'atmega32u4', name: 'ATmega32U4', vcc: 5, adcMax: 1023, adcRef: 5, ledBuiltin: 13, ledActiveLow: false,
    // Leonardo / Micro: native USB, I2C on D2/D3, A0–A5 = 18–23, PWM on 3, 5, 6, 9, 10, 11, 13.
    pins: pins([...range(14, (i) => [`D${i}`, i, i, { pwm: [3, 5, 6, 9, 10, 11, 13].includes(i), note: { 2: 'SDA', 3: 'SCL' }[i] }]), ...range(6, (i) => [`A${i}`, 18 + i, `A${i}`, { adc: true }])]),
    constants: { LED_BUILTIN: 13, A0: 18, A1: 19, A2: 20, A3: 21, A4: 22, A5: 23, SDA: 2, SCL: 3 },
    i2c: { sda: 'D2', scl: 'D3' },
  },
  atmega4809: {
    id: 'atmega4809', name: 'ATmega4809', vcc: 5, adcMax: 1023, adcRef: 5, ledBuiltin: 13, ledActiveLow: false,
    pins: pins([...range(14, (i) => [`D${i}`, i, i, { pwm: [3, 5, 6, 9, 10].includes(i) }]), ...range(8, (i) => [`A${i}`, 14 + i, `A${i}`, { adc: true }])]),
    constants: { LED_BUILTIN: 13, ...Object.fromEntries(range(8, (i) => [`A${i}`, 14 + i])), SDA: 18, SCL: 19 },
    i2c: { sda: 'A4', scl: 'A5' },
  },
  ra4m1: {
    id: 'ra4m1', name: 'Renesas RA4M1 (Arm Cortex-M4)', vcc: 5, adcMax: 1023, adcRef: 5, ledBuiltin: 13, ledActiveLow: false,
    // UNO R4: same header as the UNO R3, but a 48 MHz 32-bit core (int is 32-bit), 12/14-bit capable ADC, DAC on A0.
    pins: pins([...range(14, (i) => [`D${i}`, i, i, { pwm: [3, 5, 6, 9, 10, 11].includes(i) }]), ...range(6, (i) => [`A${i}`, 14 + i, `A${i}`, { adc: true }])]),
    constants: { LED_BUILTIN: 13, ...Object.fromEntries(range(6, (i) => [`A${i}`, 14 + i])), SDA: 18, SCL: 19, DAC: 14 },
    i2c: { sda: 'A4', scl: 'A5' },
  },
  esp32s3: {
    id: 'esp32s3', name: 'ESP32-S3', vcc: 3.3, adcMax: 4095, adcRef: 3.3, ledBuiltin: 48, ledActiveLow: false,
    pins: pins([...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48].map((g) => [`GPIO${g}`, g, g, { pwm: true, adc: g >= 1 && g <= 20 }])]),
    constants: { LED_BUILTIN: 48, SDA: 8, SCL: 9, A0: 1, A1: 2, A2: 3, A3: 4, A4: 5, A5: 6 },
    i2c: { sda: 'GPIO8', scl: 'GPIO9' },
    langs: ['cpp', 'python'],
  },
  esp32c3: {
    id: 'esp32c3', name: 'ESP32-C3 (RISC-V)', vcc: 3.3, adcMax: 4095, adcRef: 3.3, ledBuiltin: 8, ledActiveLow: true,
    pins: pins(range(22, (g) => [`GPIO${g}`, g, g, { pwm: true, adc: g <= 4 }]).filter(([, g]) => g <= 10 || g >= 20)),
    constants: { LED_BUILTIN: 8, SDA: 8, SCL: 9, A0: 0, A1: 1, A2: 2, A3: 3, A4: 4 },
    i2c: { sda: 'GPIO8', scl: 'GPIO9' },
    langs: ['cpp', 'python'],
  },
  stm32f103: {
    id: 'stm32f103', name: 'STM32F103C8 (Arm Cortex-M3)', vcc: 3.3, adcMax: 4095, adcRef: 3.3, ledBuiltin: 45, ledActiveLow: true,
    // Blue Pill, STM32duino numbering: PA0–PA15 = 0–15, PB0–PB15 = 16–31, PC13–PC15 = 45–47.
    pins: pins([
      ...range(16, (i) => [`PA${i}`, i, `PA${i}`, { pwm: [0, 1, 2, 3, 6, 7, 8, 9, 10].includes(i), adc: i <= 7 }]),
      ...range(16, (i) => [`PB${i}`, 16 + i, `PB${i}`, { pwm: [0, 1, 6, 7, 8, 9].includes(i), adc: i <= 1 }]),
      ['PC13', 45, 'PC13', { note: 'LED' }], ['PC14', 46, 'PC14'], ['PC15', 47, 'PC15'],
    ]),
    constants: { LED_BUILTIN: 45, ...Object.fromEntries(range(16, (i) => [`PA${i}`, i])), ...Object.fromEntries(range(16, (i) => [`PB${i}`, 16 + i])), PC13: 45, PC14: 46, PC15: 47, SDA: 23, SCL: 22 },
    i2c: { sda: 'PB7', scl: 'PB6' },
  },
});
/**
 * Arduino-style numbering (D0–Dn = 0–n, A0… after them) for boards whose core uses Arduino pin names.
 * extra: more [net, gpio, code, flags] rows (e.g. SDA/SCL/SPI pads with their own numbers).
 */
function arduinoStyle(id, name, { vcc = 3.3, adcMax = 1023, digital = 14, analog = 6, pwm = [], led = 13, ledActiveLow = false, i2c = { sda: 'A4', scl: 'A5' }, langs, extra = [], aBase = digital, consts = {} }) {
  return {
    id, name, vcc, adcMax, adcRef: vcc, ledBuiltin: led, ledActiveLow,
    pins: pins([...range(digital, (i) => [`D${i}`, i, i, { pwm: pwm.includes(i) }]), ...range(analog, (i) => [`A${i}`, aBase + i, `A${i}`, { adc: true, pwm: pwm.includes(aBase + i) }]), ...extra]),
    constants: { LED_BUILTIN: led, ...Object.fromEntries(range(analog, (i) => [`A${i}`, aBase + i])), ...Object.fromEntries(extra.filter(([n]) => /^[A-Z]/.test(n)).map(([n, g]) => [n, g])), ...consts },
    i2c, ...(langs ? { langs } : {}),
  };
}
const UNO_PWM = [3, 5, 6, 9, 10, 11];
const ALL = (n) => range(n, (i) => i);
/** Feather / ItsyBitsy numbering (Adafruit M0 convention): A0–A5 = 14–19, SDA 20, SCL 21, MISO 22, MOSI 23, SCK 24. */
const featherStyle = (id, name, o = {}) => arduinoStyle(id, name, {
  pwm: ALL(25), ...o, i2c: { sda: 'SDA', scl: 'SCL' },
  extra: [['SDA', 20, 'SDA', { pwm: true }], ['SCL', 21, 'SCL', { pwm: true }], ['MISO', 22, 'MISO'], ['MOSI', 23, 'MOSI'], ['SCK', 24, 'SCK'], ...(o.extra || [])],
});
/** XIAO / QT Py numbering: D0–D10, A0–A3 on D0–D3, I2C on D4/D5. */
const xiaoStyle = (id, name, { vcc = 3.3, adcMax = 4095, led = null, ledActiveLow = false, langs, n = 11 } = {}) => ({
  id, name, vcc, adcMax, adcRef: vcc, ledBuiltin: led, ledActiveLow,
  pins: pins([...range(n, (i) => [`D${i}`, i, i, { pwm: true, adc: i <= 3 }]), ...(led !== null && led >= n ? [['LED', led, led, { pwm: true, note: 'on-board LED' }]] : [])]),
  constants: { ...(led !== null ? { LED_BUILTIN: led } : {}), A0: 0, A1: 1, A2: 2, A3: 3, SDA: 4, SCL: 5, TX: 6, RX: 7, SCK: 8, MISO: 9, MOSI: 10 },
  i2c: n > 5 ? { sda: 'D4', scl: 'D5' } : { sda: 'D0', scl: 'D2' }, ...(langs ? { langs } : {}),
});
/** Real GPIO numbering (ESP32 family): nets GPIOn. */
const gpioStyle = (id, name, list, { adc = [], vcc = 3.3, adcMax = 4095, led = null, ledActiveLow = false, i2c, inputOnly = [], consts = {}, langs = ['cpp', 'python'] }) => ({
  id, name, vcc, adcMax, adcRef: vcc, ledBuiltin: led, ledActiveLow,
  pins: pins(list.map((g) => [`GPIO${g}`, g, g, { pwm: !inputOnly.includes(g), adc: adc.includes(g), out: !inputOnly.includes(g) }])),
  constants: { ...(led !== null ? { LED_BUILTIN: led } : {}), SDA: +i2c[0], SCL: +i2c[1], ...consts },
  i2c: { sda: `GPIO${i2c[0]}`, scl: `GPIO${i2c[1]}` }, langs,
});
/** STM32duino port-pin profile (PA0–PA15 = 0–15, PB0–PB15 = 16–31, PC0–PC15 = 32–47). */
const stm32Ports = (id, name, { led = 45, ledActiveLow = true, ports = 'ABC', i2c = ['PB7', 'PB6'], langs } = {}) => {
  const list = [];
  [...ports].forEach((p, k) => { for (let i = 0; i < 16; i++) list.push([`P${p}${i}`, k * 16 + i, `P${p}${i}`, { pwm: true, adc: (p === 'A' && i <= 7) || (p === 'B' && i <= 1) || (p === 'C' && i <= 5) }]); });
  return {
    id, name, vcc: 3.3, adcMax: 4095, adcRef: 3.3, ledBuiltin: led, ledActiveLow,
    pins: pins(list), constants: { LED_BUILTIN: led, ...Object.fromEntries(list.map(([n, g]) => [n, g])), SDA: list.find(([n]) => n === i2c[0])[1], SCL: list.find(([n]) => n === i2c[1])[1] },
    i2c: { sda: i2c[0], scl: i2c[1] }, ...(langs ? { langs } : {}),
  };
};
const teensyStyle = (id, name, { top, analog, aBase = 14, vcc = 3.3, pwm, sda = 18, scl = 19, led = 13, adcMax = 1023 }) => {
  // Teensy: pins 0..top are all digital; analog A0.. are aliases of pins starting at aBase (A0 = 14 …).
  const aOf = (g) => (g >= aBase && g < aBase + analog ? g - aBase : -1);
  return {
    id, name, vcc, adcMax, adcRef: vcc, ledBuiltin: led, ledActiveLow: false,
    pins: pins(range(top + 1, (g) => (aOf(g) >= 0 ? [`A${aOf(g)}`, g, `A${aOf(g)}`, { adc: true, pwm: pwm.includes(g) }] : [`D${g}`, g, g, { pwm: pwm.includes(g) }]))),
    constants: { LED_BUILTIN: led, ...Object.fromEntries(range(analog, (i) => [`A${i}`, aBase + i])), SDA: sda, SCL: scl },
    i2c: { sda: aOf(sda) >= 0 ? `A${aOf(sda)}` : `D${sda}`, scl: aOf(scl) >= 0 ? `A${aOf(scl)}` : `D${scl}` },
  };
};
Object.assign(MCU, {
  // ---- AVR
  atmega168: { ...MCU.atmega328p, name: 'ATmega168' },
  atmega168_nano: { ...MCU.atmega328p_nano, name: 'ATmega168' },
  lgt8f328p: { ...MCU.atmega328p_nano, name: 'LGT8F328P (32 MHz AVR clone)' },
  atmega8: { ...MCU.atmega328p, name: 'ATmega8' },
  // Pro Micro numbering (ATmega32U4): D0–D10, D14–D16 (SPI), A0–A3 = 18–21.
  atmega32u4_promicro: {
    ...MCU.atmega32u4, id: 'atmega32u4', name: 'ATmega32U4 (Pro Micro)', ledBuiltin: 17, ledActiveLow: true,
    pins: pins([...range(11, (i) => [`D${i}`, i, i, { pwm: [3, 5, 6, 9, 10].includes(i), note: { 2: 'SDA', 3: 'SCL' }[i] }]), ['D14', 14, 14, { note: 'MISO' }], ['D15', 15, 15, { note: 'SCK' }], ['D16', 16, 16, { note: 'MOSI' }], ['RXLED', 17, 17, { note: 'on-board RX LED' }], ...range(4, (i) => [`A${i}`, 18 + i, `A${i}`, { adc: true }])]),
    constants: { LED_BUILTIN: 17, A0: 18, A1: 19, A2: 20, A3: 21, SDA: 2, SCL: 3 },
  },
  teensy2: teensyStyle('atmega32u4_teensy', 'ATmega32U4 (Teensy 2.0)', { top: 24, analog: 12, aBase: 11, vcc: 5, pwm: [4, 5, 9, 10, 12, 14, 15], sda: 6, scl: 5, led: 11 }),
  teensypp2: teensyStyle('at90usb1286', 'AT90USB1286 (Teensy++ 2.0)', { top: 45, analog: 8, aBase: 38, vcc: 5, pwm: [0, 1, 14, 15, 16, 24, 25, 26, 27], sda: 1, scl: 0, led: 6 }),
  attiny85: {
    id: 'attiny85', name: 'ATtiny85', vcc: 5, adcMax: 1023, adcRef: 5, ledBuiltin: 1, ledActiveLow: false,
    pins: pins([['P0', 0, 0, { pwm: true, note: 'SDA' }], ['P1', 1, 1, { pwm: true, note: 'LED' }], ['P2', 2, 2, { adc: true, note: 'SCL / A1' }], ['P3', 3, 3, { adc: true, note: 'A3' }], ['P4', 4, 4, { adc: true, pwm: true, note: 'A2' }], ['P5', 5, 5, { adc: true, note: 'A0 / RESET' }]]),
    constants: { LED_BUILTIN: 1, A0: 5, A1: 2, A2: 4, A3: 3 },
    i2c: { sda: 'P0', scl: 'P2' },
  },
  attiny84: {
    id: 'attiny84', name: 'ATtiny84', vcc: 5, adcMax: 1023, adcRef: 5, ledBuiltin: null, ledActiveLow: false,
    pins: pins(range(11, (i) => [`P${i}`, i, i, { pwm: [5, 6, 7, 8].includes(i), adc: i <= 7 }])),
    constants: Object.fromEntries(range(8, (i) => [`A${i}`, i])),
    i2c: { sda: 'P6', scl: 'P4' },
  },
  // ---- Arm, Arduino-numbered
  sam3x: arduinoStyle('sam3x', 'Atmel SAM3X8E (Cortex-M3 @ 84 MHz)', { digital: 54, analog: 12, aBase: 54, pwm: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], i2c: { sda: 'D20', scl: 'D21' }, extra: [['DAC0', 66, 'DAC0'], ['DAC1', 67, 'DAC1']], consts: { SDA: 20, SCL: 21 } }),
  samd21: arduinoStyle('samd21', 'SAMD21G18 (Cortex-M0+ @ 48 MHz)', { analog: 8, pwm: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], consts: { SDA: 18, SCL: 19 } }),
  samd51: arduinoStyle('samd51', 'SAMD51J19 (Cortex-M4F @ 120 MHz)', { analog: 6, pwm: ALL(14), consts: { SDA: 18, SCL: 19 } }),
  samd51_mega: arduinoStyle('samd51', 'SAMD51P20 (Cortex-M4F @ 120 MHz)', { digital: 54, analog: 16, aBase: 67, pwm: ALL(54), i2c: { sda: 'D20', scl: 'D21' }, consts: { SDA: 20, SCL: 21 } }),
  nrf52840: arduinoStyle('nrf52840', 'nRF52840 (Cortex-M4F, BLE 5)', { analog: 8, pwm: ALL(22), consts: { SDA: 18, SCL: 19 } }),
  rp2040_ard: arduinoStyle('rp2040', 'RP2040 (Arduino pin names)', { analog: 8, pwm: ALL(22), langs: ['cpp', 'python'], consts: { SDA: 18, SCL: 19 } }),
  esp32s3_ard: arduinoStyle('esp32s3', 'ESP32-S3 (Arduino pin names)', { analog: 8, adcMax: 4095, pwm: ALL(22), langs: ['cpp', 'python'], consts: { SDA: 18, SCL: 19 } }),
  esp32s2_ard: arduinoStyle('esp32s2', 'ESP32-S2 (Arduino pin names)', { analog: 6, adcMax: 8191, pwm: ALL(20), langs: ['cpp', 'python'], consts: { SDA: 18, SCL: 19 } }),
  ra4m1_nano: arduinoStyle('ra4m1', 'Renesas RA4M1 (Cortex-M4 @ 48 MHz)', { vcc: 5, analog: 8, pwm: UNO_PWM, consts: { SDA: 18, SCL: 19, DAC: 14 } }),
  mgm240: arduinoStyle('mgm240', 'Silicon Labs MGM240S (Matter / Thread)', { analog: 8, pwm: ALL(22), consts: { SDA: 18, SCL: 19 } }),
  stm32u585: arduinoStyle('stm32u585', 'STM32U585 (Cortex-M33 @ 160 MHz)', { pwm: UNO_PWM, consts: { SDA: 18, SCL: 19 } }),
  stm32h747_mega: arduinoStyle('stm32h747', 'STM32H747XI (Cortex-M7 480 MHz + M4)', { digital: 54, analog: 12, aBase: 54, pwm: range(12, (i) => i + 2), i2c: { sda: 'D20', scl: 'D21' }, consts: { SDA: 20, SCL: 21 } }),
  apollo3: arduinoStyle('apollo3', 'Ambiq Apollo3 Blue (Cortex-M4F @ 48 MHz)', { pwm: ALL(14), consts: { SDA: 18, SCL: 19 } }),
  intel_curie: arduinoStyle('curie', 'Intel Curie (Quark SE)', { pwm: UNO_PWM, consts: { SDA: 18, SCL: 19 } }),
  pic32mx320: arduinoStyle('pic32', 'PIC32MX320F128 (MIPS @ 80 MHz)', { pwm: [3, 5, 6, 9, 10], consts: { SDA: 18, SCL: 19 } }),
  pic32mx795_mega: arduinoStyle('pic32', 'PIC32MX795F512 (MIPS @ 80 MHz)', { digital: 54, analog: 16, aBase: 54, pwm: [3, 5, 6, 9, 10], i2c: { sda: 'D20', scl: 'D21' }, consts: { SDA: 20, SCL: 21 } }),
  // Nucleo-64 / -144 Arduino headers: D0–D15 (D14 SDA, D15 SCL), A0–A5 = 16–21, LD2 on D13.
  stm32_nucleo: arduinoStyle('stm32nucleo', 'STM32 (Nucleo-64, Arduino headers)', { digital: 14, analog: 6, aBase: 16, adcMax: 4095, pwm: [3, 5, 6, 9, 10, 11], i2c: { sda: 'SDA', scl: 'SCL' }, extra: [['SDA', 14, 14, { pwm: true }], ['SCL', 15, 15, { pwm: true }]], consts: { D14: 14, D15: 15 } }),
  // Nucleo-32: Arduino Nano pinout (D0–D13, A0–A7 = 14–21), I2C on A4/A5.
  stm32_nucleo32: arduinoStyle('stm32nucleo', 'STM32 (Nucleo-32, Nano pinout)', { analog: 8, adcMax: 4095, pwm: [3, 5, 6, 9, 10, 11], consts: { SDA: 18, SCL: 19 } }),
  // MKR / Portenta: D0–D14, A0–A6 = 15–21, LED on D6, I2C on D11/D12.
  samd21_mkr: arduinoStyle('samd21', 'SAMD21 (MKR)', { digital: 15, analog: 7, aBase: 15, pwm: [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 18, 19], led: 6, i2c: { sda: 'D11', scl: 'D12' }, consts: { SDA: 11, SCL: 12 } }),
  stm32h747_mkr: arduinoStyle('stm32h747', 'STM32H747XI (Cortex-M7 480 MHz + M4)', { digital: 15, analog: 7, aBase: 15, pwm: ALL(15), led: 6, i2c: { sda: 'D11', scl: 'D12' }, langs: ['cpp', 'python'], consts: { SDA: 11, SCL: 12 } }),
  ra6m5_mkr: arduinoStyle('ra6m5', 'Renesas RA6M5 (Cortex-M33 @ 200 MHz)', { digital: 15, analog: 7, aBase: 15, pwm: ALL(15), led: 6, i2c: { sda: 'D11', scl: 'D12' }, consts: { SDA: 11, SCL: 12 } }),
  // Feather / ItsyBitsy
  feather_samd21: featherStyle('samd21', 'SAMD21G18 (Cortex-M0+ @ 48 MHz)'),
  feather_samd51: featherStyle('samd51', 'SAMD51J19 (Cortex-M4F @ 120 MHz)'),
  feather_nrf52840: featherStyle('nrf52840', 'nRF52840 (Cortex-M4F, BLE 5)'),
  feather_rp2040: featherStyle('rp2040', 'RP2040 (dual Cortex-M0+ @ 133 MHz)', { langs: ['cpp', 'python'] }),
  feather_esp32: featherStyle('esp32', 'ESP32 (dual Xtensa LX6 @ 240 MHz)', { adcMax: 4095, langs: ['cpp', 'python'] }),
  feather_esp32s2: featherStyle('esp32s2', 'ESP32-S2 (Xtensa LX7 @ 240 MHz)', { adcMax: 8191, langs: ['cpp', 'python'] }),
  feather_esp32s3: featherStyle('esp32s3', 'ESP32-S3 (dual Xtensa LX7 @ 240 MHz)', { adcMax: 4095, langs: ['cpp', 'python'] }),
  feather_esp32c6: featherStyle('esp32c6', 'ESP32-C6 (RISC-V, Wi-Fi 6)', { adcMax: 4095, langs: ['cpp', 'python'] }),
  feather_esp8266: featherStyle('esp8266', 'ESP8266 (Xtensa L106 @ 80 MHz)', { led: 0, ledActiveLow: true, langs: ['cpp', 'python'] }),
  feather_32u4: { ...featherStyle('atmega32u4', 'ATmega32U4 @ 8 MHz', { vcc: 3.3 }) },
  feather_stm32f405: featherStyle('stm32f405', 'STM32F405 (Cortex-M4F @ 168 MHz)', { adcMax: 4095, langs: ['cpp', 'python'] }),
  feather_samd51_sparkfun: featherStyle('samd51', 'SAMD51J20 (Cortex-M4F @ 120 MHz)'),
  // XIAO / QT Py (2 × 7)
  xiao_samd21: xiaoStyle('samd21', 'SAMD21G18 (XIAO)', { adcMax: 1023, led: 13, langs: ['cpp'] }),
  xiao_rp2040: xiaoStyle('rp2040', 'RP2040 (XIAO / QT Py)', { adcMax: 1023, led: 17, ledActiveLow: true, langs: ['cpp', 'python'] }),
  xiao_rp2350: xiaoStyle('rp2350', 'RP2350 (XIAO)', { adcMax: 4095, led: 25, langs: ['cpp', 'python'] }),
  xiao_esp32s3: xiaoStyle('esp32s3', 'ESP32-S3 (XIAO)', { led: 21, ledActiveLow: true, langs: ['cpp', 'python'] }),
  xiao_esp32c6: xiaoStyle('esp32c6', 'ESP32-C6 (XIAO)', { led: 15, ledActiveLow: true, langs: ['cpp', 'python'] }),
  xiao_nrf52840: xiaoStyle('nrf52840', 'nRF52840 (XIAO)', { led: 11, ledActiveLow: true, langs: ['cpp'] }),
  xiao_ra4m1: xiaoStyle('ra4m1', 'Renesas RA4M1 (XIAO)', { adcMax: 1023, led: 11, langs: ['cpp'] }),
  xiao_mg24: xiaoStyle('mgm240', 'EFR32MG24 (XIAO)', { led: 11, ledActiveLow: true, langs: ['cpp'] }),
  qtpy_samd21: xiaoStyle('samd21', 'SAMD21E18 (QT Py)', { adcMax: 1023, langs: ['cpp'] }),
  qtpy_esp32s2: xiaoStyle('esp32s2', 'ESP32-S2 (QT Py)', { adcMax: 8191, langs: ['cpp', 'python'] }),
  qtpy_esp32s3: xiaoStyle('esp32s3', 'ESP32-S3 (QT Py)', { langs: ['cpp', 'python'] }),
  qtpy_esp32c3: xiaoStyle('esp32c3', 'ESP32-C3 (QT Py)', { langs: ['cpp', 'python'] }),
  qtpy_esp32: xiaoStyle('esp32', 'ESP32-PICO-V3 (QT Py)', { langs: ['cpp', 'python'] }),
  trinket_m0: xiaoStyle('samd21', 'SAMD21E18 (Trinket M0)', { adcMax: 1023, led: 13, langs: ['cpp'], n: 5 }),
  // ---- ESP32 family, real GPIO numbers
  esp32s2: gpioStyle('esp32s2', 'ESP32-S2 (Xtensa LX7 @ 240 MHz)', [...ALL(22), 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46], { adc: range(20, (i) => i + 1), led: 15, i2c: [8, 9], inputOnly: [46] }),
  esp32c6: gpioStyle('esp32c6', 'ESP32-C6 (RISC-V, Wi-Fi 6 + Thread)', ALL(24), { adc: ALL(7), led: 8, i2c: [6, 7] }),
  esp32h2: gpioStyle('esp32h2', 'ESP32-H2 (RISC-V, Thread / Zigbee + BLE)', [...ALL(15), 22, 23, 24, 25, 26, 27], { adc: [1, 2, 3, 4, 5], led: 8, i2c: [12, 22] }),
  esp32pico: gpioStyle('esp32', 'ESP32-PICO-D4', [0, 1, 2, 3, 4, 5, 9, 10, 12, 13, 14, 15, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 37, 38, 39], { adc: [0, 2, 4, 12, 13, 14, 15, 25, 26, 27, 32, 33, 34, 35, 36, 37, 38, 39], i2c: [21, 22], inputOnly: [34, 35, 36, 37, 38, 39] }),
  // WeMos D1 R32: ESP32 on an UNO-shaped board (D-names map to real GPIOs).
  esp32_uno: {
    id: 'esp32', name: 'ESP32-WROOM-32 (UNO layout)', vcc: 3.3, adcMax: 4095, adcRef: 3.3, ledBuiltin: 2, ledActiveLow: false,
    pins: pins([['D0', 3, 3], ['D1', 1, 1], ['D2', 26, 26, { pwm: true, adc: true }], ['D3', 25, 25, { pwm: true, adc: true }], ['D4', 17, 17, { pwm: true }], ['D5', 16, 16, { pwm: true }], ['D6', 27, 27, { pwm: true, adc: true }],
      ['D7', 14, 14, { pwm: true, adc: true }], ['D8', 12, 12, { pwm: true, adc: true }], ['D9', 13, 13, { pwm: true, adc: true }], ['D10', 5, 5, { pwm: true }], ['D11', 23, 23, { pwm: true }], ['D12', 19, 19, { pwm: true }], ['D13', 18, 18, { pwm: true }],
      ['A0', 2, 2, { adc: true, pwm: true, note: 'LED' }], ['A1', 4, 4, { adc: true, pwm: true }], ['A2', 35, 35, { adc: true, out: false }], ['A3', 34, 34, { adc: true, out: false }], ['A4', 36, 36, { adc: true, out: false }], ['A5', 39, 39, { adc: true, out: false }],
      ['SDA', 21, 21, { pwm: true }], ['SCL', 22, 22, { pwm: true }]]),
    constants: { LED_BUILTIN: 2, A0: 2, A1: 4, A2: 35, A3: 34, A4: 36, A5: 39, SDA: 21, SCL: 22 },
    i2c: { sda: 'SDA', scl: 'SCL' }, langs: ['cpp', 'python'],
  },
  // WeMos D1 R2: ESP8266 on an UNO-shaped board.
  esp8266_uno: {
    id: 'esp8266', name: 'ESP8266 (UNO layout)', vcc: 3.3, adcMax: 1023, adcRef: 3.3, ledBuiltin: 2, ledActiveLow: true,
    pins: pins([['D0', 3, 'RX'], ['D1', 1, 'TX'], ['D2', 16, 'D0'], ['D3', 5, 'D1', { pwm: true, note: 'SCL' }], ['D4', 4, 'D2', { pwm: true, note: 'SDA' }], ['D5', 14, 'D5', { pwm: true }], ['D6', 12, 'D6', { pwm: true }],
      ['D7', 13, 'D7', { pwm: true }], ['D8', 0, 'D3', { pwm: true }], ['D9', 2, 'D4', { pwm: true, note: 'LED' }], ['D10', 15, 'D8', { pwm: true }], ['A0', 17, 'A0', { adc: true, out: false }]]),
    constants: { LED_BUILTIN: 2, A0: 17, D0: 16, D1: 5, D2: 4, D3: 0, D4: 2, D5: 14, D6: 12, D7: 13, D8: 15, SDA: 4, SCL: 5 },
    i2c: { sda: 'D4', scl: 'D3' }, langs: ['cpp', 'python'],
  },
  // ---- STM32 port-pin boards
  stm32f411: stm32Ports('stm32f411', 'STM32F411CE (Cortex-M4F @ 100 MHz)', { langs: ['cpp', 'python'] }),
  stm32f401: stm32Ports('stm32f401', 'STM32F401CC (Cortex-M4F @ 84 MHz)', { langs: ['cpp', 'python'] }),
  stm32f103_maple: stm32Ports('stm32f103', 'STM32F103CB (Cortex-M3 @ 72 MHz)', { led: 17, ledActiveLow: false }),
  stm32g431: stm32Ports('stm32g431', 'STM32G431CB (Cortex-M4F @ 170 MHz)', { led: 38, ledActiveLow: false }),
  // Pyboard v1.1: X1–X12 / Y1–Y12 pin names (MicroPython's reference board).
  pyboard: {
    id: 'stm32f405', name: 'STM32F405RG (pyboard)', vcc: 3.3, adcMax: 4095, adcRef: 3.3, ledBuiltin: 100, ledActiveLow: false,
    pins: pins([...range(12, (i) => [`X${i + 1}`, i, `X${i + 1}`, { pwm: true, adc: i <= 7 || i === 10 || i === 11 }]), ...range(12, (i) => [`Y${i + 1}`, 20 + i, `Y${i + 1}`, { pwm: true, adc: i >= 10 }]), ['LED1', 100, 'LED1', { note: 'red LED' }]]),
    constants: { LED_BUILTIN: 100, ...Object.fromEntries(range(12, (i) => [`X${i + 1}`, i])), ...Object.fromEntries(range(12, (i) => [`Y${i + 1}`, 20 + i])) },
    i2c: { sda: 'X10', scl: 'X9' }, langs: ['python', 'cpp'],
  },
  // ---- Teensy
  imxrt1062: teensyStyle('imxrt1062', 'NXP i.MX RT1062 (Cortex-M7 @ 600 MHz)', { top: 41, analog: 14, pwm: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 18, 19, 22, 23, 24, 25, 28, 29, 33, 36, 37] }),
  imxrt1062_t40: teensyStyle('imxrt1062', 'NXP i.MX RT1062 (Cortex-M7 @ 600 MHz)', { top: 23, analog: 10, pwm: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 18, 19, 22, 23] }),
  mk20dx256: teensyStyle('mk20dx256', 'NXP MK20DX256 (Cortex-M4 @ 72 MHz)', { top: 23, analog: 10, pwm: [3, 4, 5, 6, 9, 10, 20, 21, 22, 23] }),
  mkl26z64: teensyStyle('mkl26z64', 'NXP MKL26Z64 (Cortex-M0+ @ 48 MHz)', { top: 23, analog: 10, pwm: [3, 4, 6, 9, 10, 16, 17, 20, 22, 23] }),
  mk66fx1m0: teensyStyle('mk66fx1m0', 'NXP MK66FX1M0 (Cortex-M4F @ 180 MHz)', { top: 39, analog: 10, pwm: [2, 3, 4, 5, 6, 7, 8, 9, 10, 14, 16, 17, 20, 21, 22, 23, 29, 30, 35, 36, 37, 38] }),
  // ---- micro:bit / Calliope (edge-connector pins P0–P20)
  nrf52833: {
    id: 'nrf52833', name: 'nRF52833 (micro:bit V2)', vcc: 3.3, adcMax: 1023, adcRef: 3.3, ledBuiltin: null, ledActiveLow: false,
    pins: pins([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 19, 20].map((n) => [`P${n}`, n, n, { pwm: true, adc: [0, 1, 2, 3, 4, 10].includes(n) }])),
    constants: {},
    i2c: { sda: 'P20', scl: 'P19' },
    langs: ['python', 'cpp'],
  },
});
MCU.nrf51822 = { ...MCU.nrf52833, id: 'nrf51822', name: 'nRF51822 (micro:bit V1)' };
MCU.rp2350 = { ...MCU.rp2040, id: 'rp2350', name: 'RP2350 (dual Cortex-M33 @ 150 MHz)', pins: pins([...range(23, (i) => [`GP${i}`, i, i, { pwm: true }]), ['GP25', 25, 25, { pwm: true, note: 'on-board LED' }], ...[26, 27, 28].map((g) => [`GP${g}`, g, g, { pwm: true, adc: true }])]) };
MCU.esp32c6_supermini = { ...MCU.esp32c6, ledBuiltin: 15, constants: { ...MCU.esp32c6.constants, LED_BUILTIN: 15 } };
MCU.bcm2710 = { ...MCU.bcm2711, id: 'bcm2711', name: 'BCM2710A1 (Raspberry Pi OS)' };
MCU.bcm2712 = { ...MCU.bcm2711, id: 'bcm2711', name: 'BCM2712 (Raspberry Pi OS)' };

// Lookup helpers.
/** Index a profile's pins by net name and GPIO number. */
export function finalizeMcu(m) {
  m.byNet = new Map(m.pins.map((p) => [p.net, p]));
  m.byGpio = new Map(m.pins.map((p) => [p.gpio, p]));
  return m;
}
for (const m of Object.values(MCU)) finalizeMcu(m);
export { pins as mcuPins, arduinoStyle, xiaoStyle, featherStyle, gpioStyle };

/** Resolve a number used in code (e.g. 13, A0 = 14, 36) to a pin profile. analog=true maps 0..5 to A0..A5 on AVR. */
export function resolvePin(mcu, n, { analog = false } = {}) {
  let g = Math.trunc(n);
  if (analog && mcu.id.startsWith('atmega') && g >= 0 && g < 16 && !mcu.byGpio.get(g)?.adc) g += mcu.constants.A0;
  return mcu.byGpio.get(g) || null;
}
