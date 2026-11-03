// Datasheet-style specifications shown in the Properties panel for each part type.
// Parts can also carry their own `specs` object (boards do); this table covers the rest of the catalog.

export const SPECS = {
  'arduino-uno': { MCU: 'ATmega328P @ 16 MHz', 'Operating voltage': '5 V', 'Input voltage (VIN)': '7–12 V', 'Digital I/O': '14 (6 PWM: 3, 5, 6, 9, 10, 11)', 'Analog inputs': '6 (A0–A5), 10-bit', 'Pin current': '20 mA (40 mA max)', Flash: '32 KB', SRAM: '2 KB', I2C: 'A4 = SDA, A5 = SCL', Languages: 'Arduino C++' },
  'arduino-nano': { MCU: 'ATmega328P @ 16 MHz', 'Operating voltage': '5 V', 'Digital I/O': '14 (6 PWM)', 'Analog inputs': '8 (A6/A7 analog only)', 'Pin current': '20 mA (40 mA max)', Size: '43 × 18 mm', Languages: 'Arduino C++' },
  'arduino-mega': { MCU: 'ATmega2560 @ 16 MHz', 'Operating voltage': '5 V', 'Digital I/O': '54 (15 PWM)', 'Analog inputs': '16', UARTs: '4', Flash: '256 KB', I2C: '20 = SDA, 21 = SCL', Languages: 'Arduino C++' },
  'esp32-devkit': { MCU: 'ESP32 dual-core @ 240 MHz', 'Logic level': '3.3 V (not 5 V tolerant)', GPIO: '25 usable (34–39 input only)', ADC: '12-bit (0–4095)', Wireless: 'Wi-Fi 802.11 b/g/n + Bluetooth 4.2', I2C: 'GPIO21 = SDA, GPIO22 = SCL', Languages: 'Arduino C++, MicroPython' },
  'nodemcu-esp8266': { MCU: 'ESP8266 @ 80 MHz', 'Logic level': '3.3 V', GPIO: '11 (D0–D8, RX, TX)', ADC: '1 × 10-bit (A0, 0–3.3 V)', Wireless: 'Wi-Fi 802.11 b/g/n', 'Built-in LED': 'D4 (GPIO2), active LOW', Languages: 'Arduino C++, MicroPython' },

  breadboard: { 'Tie points': '830 (630 + 200 rails)', Pitch: '2.54 mm', Rails: '2 pairs (+ / −), split in the middle on some boards', 'Wire gauge': '20–29 AWG', 'Contact rating': '1 A' },
  'breadboard-half': { 'Tie points': '400', Pitch: '2.54 mm', Rails: '2 pairs', 'Wire gauge': '20–29 AWG' },
  'breadboard-mini': { 'Tie points': '170', Pitch: '2.54 mm', Rails: 'none', 'Wire gauge': '20–29 AWG' },
  'breadboard-solder-half': { 'Tie points': '400 plated holes', Pitch: '2.54 mm', Board: '1.6 mm FR4, gold-plated pads', Layout: 'Same strips and rails as a half breadboard' },
  'breadboard-solder-full': { 'Tie points': '830 plated holes', Pitch: '2.54 mm', Board: '1.6 mm FR4, gold-plated pads', Layout: 'Same strips and rails as an 830 breadboard' },
  'breadboard-270': { 'Tie points': '270 (230 + 40 rails)', Pitch: '2.54 mm', Rails: '2 pairs, 10 holes each', 'Wire gauge': '20–29 AWG' },
  'breadboard-830-split': { 'Tie points': '830 (630 + 200 rails)', Pitch: '2.54 mm', Rails: '2 pairs, each split into two halves at the middle', 'Wire gauge': '20–29 AWG' },
  'breadboard-1660': { 'Tie points': '1660 (2 × 830)', Pitch: '2.54 mm', Base: 'Aluminium backplate', 'Wire gauge': '20–29 AWG' },
  'breadboard-3320': { 'Tie points': '3320 (4 × 830)', Pitch: '2.54 mm', Base: 'Aluminium backplate', 'Wire gauge': '20–29 AWG' },
  perfboard: { Size: '70 × 50 mm', Pitch: '2.54 mm', Holes: '24 × 18, plated', Use: 'Soldered permanent circuits' },

  resistor: { Type: 'Carbon film, axial', Power: '¼ W (0.25 W)', 'Colour code': '4 bands (±5 %, ±10 %) or 5 bands (±1 %, ±2 %)', 'Lead spacing': '10.16 mm (4 holes)', 'Max voltage': '250 V' },
  potentiometer: { Type: 'Rotary, linear taper', Rating: '0.1 W', Rotation: '300°', Pins: '1 = end, W = wiper, 3 = end', Use: 'Voltage divider: wiper voltage follows the knob' },
  'cap-ceramic': { Type: 'Multilayer ceramic (MLCC)', 'Voltage rating': '50 V', Tolerance: '±10 %', Polarity: 'None', Marking: '104 = 10 × 10⁴ pF = 100 nF' },
  'cap-electrolytic': { Type: 'Aluminium electrolytic', 'Voltage rating': '16–25 V', Tolerance: '±20 %', Polarity: 'Polarised: longer leg +, stripe = −', Warning: 'Reverse voltage can make it burst' },
  'crystal-16mhz': { Frequency: '16.000 MHz', Package: 'HC-49/S', 'Load capacitance': '20 pF (use 2 × 22 pF to GND)', Tolerance: '±30 ppm' },
  'thermistor-ntc': { Type: 'NTC 10 kΩ @ 25 °C', 'B value': '3950 K', Range: '−40 … 125 °C', Use: 'Voltage divider with a 10 kΩ resistor' },
  ldr: { Type: 'CdS photoresistor (GL5528)', 'Light resistance': '8–20 kΩ at 10 lux', 'Dark resistance': '1 MΩ', Response: '20–30 ms', Use: 'Voltage divider with a 10 kΩ resistor' },

  led: { Package: '5 mm through-hole', 'Forward current': '20 mA max (10–15 mA typical)', 'Forward voltage': 'Red 2.0 V · Yellow 2.1 V · Green 2.2 V · Blue / White 3.0 V', Polarity: 'Long leg = anode (+), flat side = cathode (−)', 'Series resistor': '220 Ω at 5 V, 100 Ω at 3.3 V' },
  'led-rgb': { Package: '5 mm, 4 leads, common cathode', 'Forward voltage': 'R 2.0 V · G 3.0 V · B 3.0 V', Current: '20 mA per colour', Pins: 'R, − (longest), G, B' },
  'seven-segment': { Type: '0.56" common cathode', Segments: 'a–g + decimal point', 'Forward voltage': '2.0 V per segment', Current: '10–20 mA per segment' },
  'led-bargraph': { Segments: '10 LEDs', 'Forward voltage': '2.0 V', Current: '20 mA per segment', Package: 'DIP-20' },
  'diode-1n4007': { Type: 'Rectifier', 'Max current': '1 A', 'Reverse voltage': '1000 V', 'Forward drop': '≈ 0.7 V', Marking: 'Stripe = cathode' },
  'diode-zener': { Type: 'Zener 5.1 V (1N4733A)', Power: '1 W', Use: 'Reverse-biased voltage reference / clamp', Marking: 'Stripe = cathode' },
  'reg-7805': { Output: '5 V, 1.5 A max', Input: '7–35 V', Dropout: '≈ 2 V', Pins: 'IN, GND, OUT (front view)', Note: 'Add 0.33 µF in and 0.1 µF out' },

  pushbutton: { Type: '6 × 6 mm tactile switch', Rating: '50 mA at 12 V', Pins: '1a–1b and 2a–2b are always joined; pressing joins 1 to 2', Bounce: '≈ 5 ms' },
  'switch-slide': { Type: 'SPDT slide switch', Rating: '0.5 A at 50 V', Pins: 'A, C (common), B' },
  'switch-tilt': { Type: 'Ball tilt switch SW-520D', Closed: 'Upright', Open: 'Tilted > 45°' },
  'switch-reed': { Type: 'Glass reed switch (normally open)', Rating: '0.5 A', Actuation: 'Magnet within ≈ 10 mm' },
  buzzer: { Type: 'Active piezo buzzer', 'Rated voltage': '5 V (3–7 V)', Current: '< 30 mA', Tone: '≈ 2.3 kHz (built-in oscillator)', Polarity: 'Long leg / + mark = positive' },
  'buzzer-passive': { Type: 'Passive piezo transducer', Drive: 'Square wave, tone() 100 Hz–10 kHz', Resonance: '≈ 2.7 kHz', Current: '< 20 mA' },
  'speaker-8ohm': { Impedance: '8 Ω', Power: '0.5 W', Diameter: '28 mm', Drive: 'Use a transistor or amplifier, not a pin directly' },
  battery: { Voltage: '9 V (alkaline)', Capacity: '≈ 550 mAh', 'Internal resistance': '≈ 1.5 Ω', Connector: 'Snap clip, red +, black −' },

  'ic-74hc595': { Function: '8-bit serial-in, parallel-out shift register', Supply: '2–6 V', 'Output current': '±6 mA (35 mA abs. max)', Pins: 'DS data, SHCP clock, STCP latch, OE active LOW, MR reset LOW', Package: 'DIP-16' },
  'ic-l293d': { Function: 'Dual H-bridge motor driver', 'Motor supply': '4.5–36 V (VS, pin 8)', Current: '600 mA per channel', Logic: '5 V (VSS, pin 16)', Package: 'DIP-16' },
  'ic-uln2003': { Function: '7 × Darlington sinks with flyback diodes', Current: '500 mA per channel', Input: '5 V TTL', Package: 'DIP-16' },
  'ic-lm358': { Function: 'Dual op-amp', Supply: '3–32 V single', 'Output swing': '0 V … VCC − 1.5 V', 'GBW': '1 MHz', Package: 'DIP-8' },
  'ic-74hc00': { Function: 'Quad 2-input NAND', Supply: '2–6 V', 'Propagation delay': '8 ns', Package: 'DIP-14' },
  'ic-pc817': { Function: 'Optocoupler (LED + phototransistor)', Isolation: '5 kV', 'LED current': '5–20 mA', CTR: '50–600 %', Package: 'DIP-4' },
  'ic-ne555': { Function: 'Timer / oscillator', Supply: '4.5–16 V', Output: '200 mA', Frequency: 'f = 1.44 / ((R1 + 2·R2)·C)', Package: 'DIP-8' },
  'ic-attiny85': { MCU: 'ATtiny85 @ 8 MHz internal', Supply: '2.7–5.5 V', I_O: '6 (PB0–PB5)', Flash: '8 KB', Package: 'DIP-8' },

  'hc-sr04': { Range: '2–400 cm', Accuracy: '±3 mm', Supply: '5 V, 15 mA', Trigger: '10 µs HIGH pulse on Trig', Echo: 'Pulse width = distance × 58 µs/cm (5 V level)', Angle: '15°' },
  dht11: { Temperature: '0–50 °C, ±2 °C', Humidity: '20–90 %, ±5 %', Supply: '3.3–5.5 V', 'Sample rate': '1 Hz', Interface: 'Single-wire (DATA with 10 kΩ pull-up)' },
  dht22: { Temperature: '−40–80 °C, ±0.5 °C', Humidity: '0–100 %, ±2 %', Supply: '3.3–6 V', 'Sample rate': '0.5 Hz', Interface: 'Single-wire' },
  'pir-hc-sr501': { Range: '3–7 m (adjustable)', Angle: '110°', Supply: '5–20 V', Output: '3.3 V HIGH on motion', 'Hold time': '0.3 s – 5 min (pot)' },
  'ir-obstacle': { Range: '2–30 cm (pot)', Supply: '3.3–5 V', Output: 'LOW when an obstacle is seen', Indicator: 'Green LED on detect' },
  'soil-moisture': { Type: 'Capacitive v1.2', Supply: '3.3–5.5 V', Output: 'Analog 1.2 V (wet) … 2.5 V (dry)', Note: 'No exposed metal: does not corrode' },
  'mq2-gas': { Detects: 'LPG, propane, methane, smoke', Supply: '5 V, heater 150 mA', Output: 'AO analog + DO threshold', 'Warm-up': '20 s (24 h for accuracy)' },
  'sound-ky038': { Microphone: 'Electret', Supply: '3.3–5 V', Output: 'AO analog + DO threshold (pot)' },
  'flame-ky026': { Wavelength: '760–1100 nm (IR)', Range: '≈ 1 m', Output: 'AO analog + DO threshold' },
  'hall-ky003': { Sensor: 'A3144 Hall switch', Supply: '5 V', Output: 'LOW near a magnet (S pole)' },
  'touch-ttp223': { Type: 'Capacitive touch pad', Supply: '2–5.5 V', Output: 'HIGH while touched', Response: '60 ms' },
  'joystick-ky023': { Axes: '2 × 10 kΩ pots (VRx, VRy)', Button: 'SW, active LOW (use INPUT_PULLUP)', Supply: '5 V', Rest: '≈ mid-scale (512)' },
  'encoder-ky040': { Type: 'Incremental quadrature', Detents: '20 per turn', Pins: 'CLK, DT, SW (push)', Supply: '5 V' },
  mpu6050: { Accelerometer: '±2/4/8/16 g', Gyroscope: '±250–2000 °/s', Interface: 'I2C (0x68)', Supply: '3.3–5 V (on-board regulator)' },
  'rfid-rc522': { Frequency: '13.56 MHz', Cards: 'MIFARE Classic 1K', Interface: 'SPI', Supply: '3.3 V only' },
  lm35: { Range: '−55–150 °C', Output: '10 mV/°C (0 V at 0 °C)', Accuracy: '±0.5 °C', Supply: '4–30 V' },
  tmp36: { Range: '−40–125 °C', Output: '10 mV/°C, 500 mV offset', Accuracy: '±2 °C', Supply: '2.7–5.5 V' },

  'lcd1602-i2c': { Display: '16 × 2 characters, blue backlight', Controller: 'HD44780 + PCF8574 backpack', Interface: 'I2C (0x27)', Supply: '5 V', Contrast: 'Blue pot on the back' },
  'oled-ssd1306': { Resolution: '128 × 64, monochrome', Size: '0.96"', Controller: 'SSD1306', Interface: 'I2C (0x3C)', Supply: '3.3–5 V' },
  'tm1637-display': { Digits: '4 × 7-segment + colon', Interface: '2-wire (CLK, DIO)', Supply: '3.3–5 V', Brightness: '8 levels' },
  'max7219-matrix': { LEDs: '8 × 8 red matrix', Driver: 'MAX7219', Interface: 'SPI-like (DIN, CS, CLK)', Supply: '5 V', Cascade: 'DOUT → next DIN' },

  'relay-module': { Coil: '5 V, ≈ 70 mA (driven by a transistor on the board)', Contacts: '10 A 250 VAC / 10 A 30 VDC', Terminals: 'COM, NO (normally open), NC (normally closed)', Trigger: 'IN, active HIGH or LOW (jumper)' },
  'laser-ky008': { Wavelength: '650 nm red', Power: '5 mW', Supply: '5 V', Warning: 'Never look into the beam' },
  'vibration-motor': { Type: 'Coin / ERM motor module', Supply: '5 V', Current: '≈ 60 mA', Input: 'IN HIGH = vibrate' },
  'neopixel-stick': { LEDs: '8 × WS2812B (RGB, 24-bit)', Supply: '5 V, up to 60 mA per LED', Data: 'DIN, 800 kHz', Note: 'Add 330 Ω on DIN and 1000 µF across power' },
  'neopixel-ring': { LEDs: '12 × WS2812B', Supply: '5 V, up to 60 mA per LED', Data: 'DIN, 800 kHz', Diameter: '37 mm' },

  'dc-motor': { Type: 'Brushed DC motor + 1:48 plastic gearbox (BO / TT)', Voltage: '3–6 V', Current: '≈ 150 mA running, 1 A stall', Speed: '≈ 200 rpm at 6 V', Shaft: 'Double-D, both sides', Drive: 'Transistor, L293D or L298N' },
  'dc-motor-130': { Type: '130-size brushed DC', Voltage: '3–6 V', 'No-load current': '≈ 70 mA (stall 0.8 A)', Speed: '≈ 9000 rpm at 3 V', Drive: 'Use a transistor or motor driver' },
  'tt-motor': { Type: 'Gear motor 1:48 (yellow)', Voltage: '3–6 V', Speed: '≈ 200 rpm at 6 V', Current: '≈ 150 mA, stall 1 A' },
  'servo-sg90': { Torque: '1.8 kg·cm', Speed: '0.1 s / 60°', Range: '0–180°', Supply: '4.8–6 V (brown GND, red +, orange signal)', Signal: '50 Hz, 0.5–2.4 ms pulse' },
  'stepper-28byj48': { Type: 'Unipolar, 5-wire, 5 V', 'Steps / rev': '2048 (full step, with 1:64 gearbox)', Driver: 'ULN2003 board, IN1–IN4', Current: '≈ 240 mA' },
  'l298n-driver': { Type: 'Dual H-bridge', 'Motor supply': '5–35 V', Current: '2 A per channel', Logic: '5 V (on-board regulator with jumper)', Inputs: 'IN1–IN4, ENA/ENB (PWM speed)' },

  'battery-4aa': { Voltage: '6 V (4 × 1.5 V)', Capacity: '≈ 2000 mAh', Leads: 'Red +, black −' },
  'battery-18650': { Voltage: '3.7 V nominal (4.2 V full, 3.0 V empty)', Capacity: '2000–3500 mAh', Warning: 'Li-ion: never short-circuit' },
  'mb102-power': { Input: '6.5–12 V DC jack or USB', Outputs: '5 V and 3.3 V per rail (jumpers)', Current: '700 mA max', Mounting: 'Plugs into the breadboard rails' },
  'lm2596-buck': { Input: '4.5–40 V', Output: '1.25–37 V adjustable (pot)', Current: '3 A peak (2 A continuous)', Efficiency: '≈ 92 %' },
  'dc-jack-9v': { Voltage: '9 V DC adapter', Plug: '5.5 × 2.1 mm, centre positive', Current: '1 A' },

  'apr33a3-voice': { Messages: '8 (mode M8) or 1 × 680 s', 'Record time': '≈ 11 min total', Playback: 'Pull M0–M7 LOW', Output: 'SP+/SP− 8 Ω speaker', Supply: '3–6.5 V' },
  'isd1820-voice': { 'Record time': '8–20 s', Controls: 'REC, PLAYE (edge), PLAYL (level)', Output: '8 Ω speaker', Supply: '3–5 V' },
  'dfplayer-mini': { Format: 'MP3 / WAV from micro-SD', Control: 'UART 9600 baud or buttons (IO1/IO2)', Output: 'SPK1/SPK2 3 W, DAC_L/R', Supply: '3.2–5 V' },
  'mic-max4466': { Gain: '25–125 × (pot)', Output: 'Analog, centred at VCC/2', Supply: '2.4–5.5 V' },

  'screw-terminal-2': { Pitch: '5.08 mm', Rating: '8 A, 300 V', Wire: '26–14 AWG' },
  'jumper-link-4': { Length: '4 holes (10.16 mm)', Use: 'Short link between breadboard rows' },
};

/** Specs for a part definition: its own `specs`, then the table, then a few generic facts. */
export function specsFor(def, props = def.defaults) {
  if (typeof def.specs === 'function') return def.specs(props || {});
  return def.specs || SPECS[def.type] || genericSpecs(def);
}

function genericSpecs(def) {
  if (/^male-header|^female-header/.test(def.type)) return { Pitch: '2.54 mm', Rating: '3 A', Mating: def.type.startsWith('male') ? 'Female jumper / socket' : 'Male jumper / header pin' };
  if (/transistor/i.test(def.name)) {
    const pnp = /PNP/.test(def.summary?.({}) || '') || /3906/.test(def.name);
    return { Type: `Bipolar ${pnp ? 'PNP' : 'NPN'}`, 'Collector current': def.name.includes('2N2222') ? '800 mA' : '100–200 mA', 'Gain (hFE)': '100–300', Pins: 'E, B, C (flat side facing you)', Package: 'TO-92' };
  }
  if (/MOSFET/i.test(def.name) || /^mosfet-/.test(def.type)) return { Type: 'N-channel enhancement', 'Drain current': def.name.includes('540') ? '33 A' : '47 A', 'Gate threshold': def.name.includes('IRLZ') ? '1–2 V (logic level)' : '2–4 V', Pins: 'G, D, S', Package: 'TO-220' };
  if (/dht/.test(def.type)) return SPECS.dht11;
  return null;
}
