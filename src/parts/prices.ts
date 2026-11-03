// Typical single-unit retail prices (USD, 2026) for the parts on the bench: what a maker pays at a common
// electronics shop or marketplace for one genuine / good-quality part. These are estimates for planning a
// build, not quotes: real prices vary by seller, country and quantity (packs of 10–100 are much cheaper).
import { partDef } from './registry.ts';

// [type pattern, USD, note?] — first match wins.
const TABLE: [RegExp, number, string?][] = [
  // Boards
  [/^arduino-uno$/, 27.6, 'genuine; clones about $8'], [/^arduino-uno-r4-wifi|uno-r4-wifi/, 27.5], [/^arduino-uno-r4|uno-r4-minima/, 20],
  [/^arduino-nano-every|nano-every/, 14.5], [/^arduino-nano-33|nano-33/, 27], [/^arduino-nano/, 24.9, 'genuine; clones about $5'],
  [/^arduino-mega/, 48.4, 'genuine; clones about $15'], [/^arduino-leonardo/, 25], [/^arduino-micro/, 24], [/pro-mini/, 10],
  [/^esp32-s3/, 15], [/^esp32-c3/, 8], [/^esp32/, 10], [/nodemcu|esp8266/, 7], [/wemos|d1-mini/, 5],
  [/^rpi-pico-w|pico-w/, 6], [/^rpi-pico|^pico/, 4], [/^rpi5|raspberry-pi-5/, 60], [/^rpi4|raspberry-pi-4/, 55], [/^rpi-zero-2|zero-2/, 15], [/^rpi-zero/, 10], [/^rpi/, 45],
  [/teensy/, 30], [/stm32|blue-pill|black-pill/, 6], [/attiny/, 2],
  // Breadboards and prototyping
  [/^breadboard-3320/, 30], [/^breadboard-1660/, 15], [/^breadboard-solder/, 4], [/^breadboard-mini/, 2], [/^breadboard-270/, 3],
  [/^breadboard-half/, 4], [/^breadboard/, 6], [/^perfboard/, 2], [/^mb102/, 3],
  // Passives
  [/^resistor/, 0.1], [/^cap-ceramic|^cap-film|^cap-mlcc/, 0.1], [/^cap-electrolytic/, 0.25], [/^cap-tantalum/, 0.5], [/^cap/, 0.3],
  [/^potentiometer|^trimpot|^pot-/, 1], [/^inductor/, 0.4], [/^crystal|^resonator/, 0.35], [/^ldr/, 0.3], [/^thermistor|^ntc/, 0.3], [/^ferrite/, 0.1], [/^fuse/, 0.5],
  // Semiconductors
  [/^led-rgb/, 0.5], [/^led-strip|ws2812|neopixel/, 8], [/^led-matrix|max7219/, 4], [/^led/, 0.15],
  [/^diode|^zener|^tvs|^schottky/, 0.12], [/^bjt|^transistor|2n2222|2n3904|bc547/, 0.2], [/^mosfet/, 1], [/^opto|^optocoupler|pc817/, 0.3],
  [/^reg-|^ldo|7805|ams1117|lm317/, 0.6], [/^ic-555|^ic-556|timer555/, 0.5], [/^ic-74|^ic-40|74hc|cd40/, 0.6], [/^ic-/, 1.5],
  // Inputs
  [/^pushbutton|^button|^tactile/, 0.2], [/^switch|^toggle|^dip-switch/, 0.6], [/^rotary|^encoder|ec11/, 1.5], [/^joystick/, 2], [/^keypad/, 2.5], [/^ir-receiver|vs1838/, 0.6],
  // Outputs / audio
  [/^buzzer/, 1], [/^piezo/, 0.8], [/^speaker/, 2.5], [/^apr33a3/, 6], [/^isd1820/, 3], [/^dfplayer/, 3], [/^max4466|^mic/, 3], [/^amp|pam8403|lm386-module/, 2],
  [/^relay-module|^relay/, 2.5], [/^ssr|solid-state/, 8], [/^lamp|^bulb/, 1.5], [/^laser/, 1.5],
  // Displays
  [/^lcd2004/, 9], [/^lcd1602-i2c/, 6], [/^lcd1602|^lcd/, 4], [/^oled/, 6], [/^tm1637/, 2], [/^seg7|seven-seg|^7seg/, 0.8], [/^tft|ili9|st7735|st7789|gc9a01/, 10], [/^nextion/, 25], [/^epaper|e-ink/, 15],
  // Sensors
  [/^hc-sr04|^jsn-sr04|^us-100/, 2.5], [/^dht22|am2302/, 6], [/^dht11/, 3], [/^ds18b20/, 3], [/^lm35|^tmp36/, 1.5], [/^bme680/, 15], [/^bme280/, 8], [/^bmp/, 3],
  [/^mpu6050/, 4], [/^mpu9250|^bno055|^lsm/, 12], [/^pir|hc-sr501/, 3], [/^soil|moisture/, 2], [/^mq-|gas/, 3], [/^max30102|max30105/, 6], [/^ina219|^ina226/, 4],
  [/^rc522|mfrc522|rfid/, 4], [/^gps|neo-6m/, 12], [/^hx711|load-cell/, 6], [/^tcs3200|tcs34725|color/, 6], [/^vl53/, 8], [/^ir-|tcrt5000|line/, 1.5],
  // Communication
  [/^nrf24/, 2.5], [/^hc-05|^hc-06|bluetooth/, 6], [/^esp-01/, 3], [/^lora|sx127/, 10], [/^rs485|max485/, 2], [/^can|mcp2515/, 4], [/^sd-card|micro-sd/, 2],
  // Motors and drivers
  [/^servo-sg90|^servo-micro/, 3], [/^servo-mg996r|^servo-standard/, 8], [/^servo/, 5], [/^stepper-28byj|28byj/, 4], [/^stepper|nema/, 14],
  [/^l298n/, 4], [/^tb6612/, 5], [/^drv8825|a4988/, 3], [/^uln2003/, 1.5], [/^esc/, 12], [/^tt-motor|^dc-motor|gear-motor/, 2.5], [/^chassis-4wd/, 25], [/^chassis/, 15],
  // Power
  [/^battery-9v|9v-battery|bat-9v/, 3], [/^battery|^bat-|18650|lipo/, 5], [/^buck|lm2596|^boost|mt3608/, 2], [/^dc-jack|barrel/, 0.5], [/^adapter|^psu/, 8],
  // Instruments (bench tools: listed, not counted in the build total)
  [/^multimeter/, 25, 'tool'], [/^oscilloscope/, 400, 'tool'], [/^function-generator|^func-gen/, 150, 'tool'], [/^logic-analyzer/, 15, 'tool'],
];
const BY_CATEGORY: Record<string, number> = { Microcontrollers: 15, Sensors: 4, Communication: 5, Displays: 8, Modules: 4, Motors: 5, ICs: 1.2, Passives: 0.2, Passive: 0.2,
  Semiconductors: 0.3, Power: 3, Inputs: 1, Outputs: 1.5, Output: 1.5, 'Audio & Voice': 4, Connectors: 0.5, Hardware: 3, Instruments: 30 };

/** Price estimate for one part on the bench: { usd, note, tool }. */
export interface Price { usd: number; note: string; tool: boolean }
export function priceOf(type: string): Price {
  for (const [re, usd, note] of TABLE) if (re.test(type)) return { usd, note: note === 'tool' ? '' : note || '', tool: note === 'tool' };
  const def = partDef(type);
  if (def?.mcu) return { usd: 15, note: '', tool: false };
  return { usd: BY_CATEGORY[def?.category] ?? 2, note: 'estimate', tool: def?.category === 'Instruments' };
}

/** Jumper wire price (per wire, from a 40–120 pack). */
export const WIRE_USD = 0.06;

// Display currencies (approximate exchange rates, for planning only).
export const CURRENCIES: Record<string, { symbol: string; rate: number; label: string }> = {
  USD: { symbol: '$', rate: 1, label: 'US dollar' },
  INR: { symbol: '₹', rate: 88, label: 'Indian rupee' },
  EUR: { symbol: '€', rate: 0.92, label: 'Euro' },
  GBP: { symbol: '£', rate: 0.78, label: 'British pound' },
};
export function money(usd: number, cur = 'USD'): string {
  const c = CURRENCIES[cur] || CURRENCIES.USD;
  const v = usd * c.rate;
  const dec = cur === 'INR' ? (v < 10 ? 1 : 0) : 2;
  return `${c.symbol}${v.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}
