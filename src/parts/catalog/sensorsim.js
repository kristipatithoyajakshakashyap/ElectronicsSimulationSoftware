// Live behaviour for the bus / pulse / analog sensors of the catalog: every reading is a property you can
// change in Properties (also in Live controls while the sketch runs), the part draws its supply current, and
// libraries (sim/libs.js) read the values when the part is powered and wired to the board's bus pins.
// Pulse sensors answer pulseIn(), analog front-ends drive their output pin with a live waveform.

const range = (key, label, min, max, step, def) => ({ key, label, type: 'range', min, max, step, def });
/** Readings per part type: [vcc pin, gnd pin, fields, info(props)]. */
const SPEC = {
  bme280: ['VIN', 'GND', [range('celsius', 'Temperature (°C)', -40, 85, 0.1, 24), range('humidity', 'Humidity (%RH)', 0, 100, 0.5, 50), range('hpa', 'Pressure (hPa)', 300, 1100, 0.5, 1013.25)], (p) => `${p.celsius} °C · ${p.humidity} %RH · ${p.hpa} hPa`],
  bme680: ['VCC', 'GND', [range('celsius', 'Temperature (°C)', -40, 85, 0.1, 24), range('humidity', 'Humidity (%RH)', 0, 100, 0.5, 50), range('hpa', 'Pressure (hPa)', 300, 1100, 0.5, 1013.25), range('gas', 'Gas resistance (kΩ)', 1, 500, 1, 50)], (p) => `${p.celsius} °C · ${p.humidity} %RH · ${p.gas} kΩ`],
  sht31: ['VCC', 'GND', [range('celsius', 'Temperature (°C)', -40, 125, 0.1, 24), range('humidity', 'Humidity (%RH)', 0, 100, 0.5, 50)], (p) => `${p.celsius} °C · ${p.humidity} %RH`],
  aht20: ['VIN', 'GND', [range('celsius', 'Temperature (°C)', -40, 85, 0.1, 24), range('humidity', 'Humidity (%RH)', 0, 100, 0.5, 50)], (p) => `${p.celsius} °C · ${p.humidity} %RH`],
  htu21d: ['VIN', 'GND', [range('celsius', 'Temperature (°C)', -40, 125, 0.1, 24), range('humidity', 'Humidity (%RH)', 0, 100, 0.5, 50)], (p) => `${p.celsius} °C · ${p.humidity} %RH`],
  bmp180: ['VIN', 'GND', [range('celsius', 'Temperature (°C)', -40, 85, 0.1, 24), range('hpa', 'Pressure (hPa)', 300, 1100, 0.5, 1013.25)], (p) => `${p.celsius} °C · ${p.hpa} hPa`],
  ms5611: ['VCC', 'GND', [range('celsius', 'Temperature (°C)', -40, 85, 0.1, 24), range('hpa', 'Pressure (hPa)', 10, 1200, 0.1, 1013.25)], (p) => `${p.celsius} °C · ${p.hpa} hPa`],
  lm75: ['VCC', 'GND', [range('celsius', 'Temperature (°C)', -55, 125, 0.5, 24)], (p) => `${p.celsius} °C`],
  tmp102: ['VCC', 'GND', [range('celsius', 'Temperature (°C)', -40, 125, 0.0625, 24)], (p) => `${p.celsius} °C`],
  mlx90614: ['VIN', 'GND', [range('object', 'Object temperature (°C)', -70, 380, 0.1, 36.6), range('celsius', 'Ambient temperature (°C)', -40, 125, 0.1, 24)], (p) => `object ${p.object} °C · ambient ${p.celsius} °C`],
  max31855: ['VIN', 'GND', [range('celsius', 'Thermocouple (°C)', -200, 1350, 0.25, 200), range('internal', 'Cold junction (°C)', -40, 125, 0.0625, 24)], (p) => `${p.celsius} °C (K-type)`],
  'ds18b20-probe': ['VCC', 'GND', [range('celsius', 'Temperature (°C)', -55, 125, 0.0625, 24)], (p) => `${p.celsius} °C`],
  ccs811: ['VCC', 'GND', [range('eco2', 'eCO₂ (ppm)', 400, 8192, 1, 600), range('tvoc', 'TVOC (ppb)', 0, 1187, 1, 30)], (p) => `eCO₂ ${p.eco2} ppm · TVOC ${p.tvoc} ppb`],
  sgp30: ['VIN', 'GND', [range('eco2', 'eCO₂ (ppm)', 400, 60000, 1, 600), range('tvoc', 'TVOC (ppb)', 0, 60000, 1, 30)], (p) => `eCO₂ ${p.eco2} ppm · TVOC ${p.tvoc} ppb`],
  'mh-z19': ['VIN', 'GND', [range('co2', 'CO₂ (ppm)', 400, 5000, 1, 650), range('celsius', 'Temperature (°C)', 0, 50, 1, 24)], (p) => `CO₂ ${p.co2} ppm`],
  pms5003: ['VCC', 'GND', [range('pm1', 'PM1.0 (µg/m³)', 0, 500, 1, 8), range('pm25', 'PM2.5 (µg/m³)', 0, 500, 1, 12), range('pm10', 'PM10 (µg/m³)', 0, 500, 1, 20)], (p) => `PM2.5 ${p.pm25} µg/m³`],
  tsl2561: ['VCC', 'GND', [range('lux', 'Light (lux)', 0, 40000, 1, 300)], (p) => `${p.lux} lx`],
  tsl2591: ['VIN', 'GND', [range('lux', 'Light (lux)', 0, 88000, 1, 300)], (p) => `${p.lux} lx`],
  veml7700: ['VIN', 'GND', [range('lux', 'Light (lux)', 0, 120000, 1, 300)], (p) => `${p.lux} lx`],
  max44009: ['VIN', 'GND', [range('lux', 'Light (lux)', 0, 188000, 1, 300)], (p) => `${p.lux} lx`],
  apds9960: ['VIN', 'GND', [range('proximity', 'Proximity (0 far – 255 near)', 0, 255, 1, 10), range('lux', 'Ambient light (raw)', 0, 4000, 1, 400),
    { key: 'gesture', label: 'Next gesture', type: 'select', options: [{ value: 0, label: 'None' }, { value: 1, label: 'Up' }, { value: 2, label: 'Down' }, { value: 3, label: 'Left' }, { value: 4, label: 'Right' }], def: 0 },
    range('r', 'Red (raw)', 0, 4000, 1, 300), range('g', 'Green (raw)', 0, 4000, 1, 300), range('b', 'Blue (raw)', 0, 4000, 1, 300)], (p) => `proximity ${p.proximity}`],
  tcs34725: ['VIN', 'GND', [range('r', 'Red', 0, 255, 1, 200), range('g', 'Green', 0, 255, 1, 60), range('b', 'Blue', 0, 255, 1, 40), range('lux', 'Brightness (lux)', 0, 10000, 1, 400)], (p) => `RGB ${p.r}, ${p.g}, ${p.b}`],
  tcs3200: ['VCC', 'GND', [range('r', 'Red', 0, 255, 1, 200), range('g', 'Green', 0, 255, 1, 60), range('b', 'Blue', 0, 255, 1, 40)], (p) => `RGB ${p.r}, ${p.g}, ${p.b}`],
  vl53l0x: ['VIN', 'GND', [range('mm', 'Distance (mm)', 30, 2000, 1, 250)], (p) => `${p.mm} mm`],
  vl53l1x: ['VIN', 'GND', [range('mm', 'Distance (mm)', 40, 4000, 1, 250)], (p) => `${p.mm} mm`],
  'tf-luna': ['5V', 'GND', [range('cm', 'Distance (cm)', 20, 800, 1, 120)], (p) => `${p.cm} cm`],
  'jsn-sr04t': ['5V', 'GND', [range('cm', 'Distance to object (cm)', 25, 450, 1, 100)], (p) => `${p.cm} cm`],
  'us-100': ['VCC', 'GND', [range('cm', 'Distance to object (cm)', 2, 450, 1, 50)], (p) => `${p.cm} cm`],
  mpu9250: ['VCC', 'GND', [range('roll', 'Roll (°)', -180, 180, 1, 0), range('pitch', 'Pitch (°)', -90, 90, 1, 0), range('heading', 'Heading (°)', 0, 359, 1, 0), range('celsius', 'Temperature (°C)', -40, 85, 0.1, 24)], (p) => `roll ${p.roll}° pitch ${p.pitch}° heading ${p.heading}°`],
  bno055: ['VIN', 'GND', [range('heading', 'Heading (°)', 0, 359, 1, 0), range('roll', 'Roll (°)', -180, 180, 1, 0), range('pitch', 'Pitch (°)', -90, 90, 1, 0)], (p) => `heading ${p.heading}°`],
  adxl345: ['VCC', 'GND', [range('roll', 'Roll (°)', -180, 180, 1, 0), range('pitch', 'Pitch (°)', -90, 90, 1, 0)], (p) => `roll ${p.roll}° pitch ${p.pitch}°`],
  hmc5883l: ['VCC', 'GND', [range('heading', 'Heading (° from north)', 0, 359, 1, 0)], (p) => `heading ${p.heading}°`],
  lsm6ds3: ['VIN', 'GND', [range('roll', 'Roll (°)', -180, 180, 1, 0), range('pitch', 'Pitch (°)', -90, 90, 1, 0), range('gz', 'Turn rate (°/s)', -500, 500, 1, 0)], (p) => `roll ${p.roll}° pitch ${p.pitch}°`],
  ina219: ['VCC', 'GND', [], null],
  ina226: ['VCC', 'GND', [], null],
  zmpt101b: ['VCC', 'GND', [range('vac', 'Mains voltage (V RMS)', 0, 250, 1, 230), range('hz', 'Frequency (Hz)', 45, 65, 1, 50)], (p) => `${p.vac} V AC`],
  'yf-s201': ['VCC', 'GND', [range('lpm', 'Flow (L/min)', 0, 30, 0.1, 4)], (p) => `${p.lpm} L/min → ${(p.lpm * 7.5).toFixed(1)} Hz`],
  max30102: ['VIN', 'GND', [range('bpm', 'Heart rate (BPM)', 0, 200, 1, 72), range('spo2', 'SpO₂ (%)', 70, 100, 1, 98), { key: 'finger', label: 'Finger on sensor', type: 'select', options: [{ value: 1, label: 'Yes' }, { value: 0, label: 'No' }], def: 1 }], (p) => (p.finger ? `${p.bpm} BPM · SpO₂ ${p.spo2} %` : 'No finger')],
  ad8232: ['3V3', 'GND', [range('bpm', 'Heart rate (BPM)', 0, 200, 1, 72), { key: 'leads', label: 'Electrodes', type: 'select', options: [{ value: 1, label: 'Attached' }, { value: 0, label: 'Off (LO+ / LO− HIGH)' }], def: 1 }], (p) => (p.leads ? `${p.bpm} BPM ECG` : 'Leads off')],
  'gps-neo6m': ['VCC', 'GND', [range('lat', 'Latitude (°)', -90, 90, 0.0001, 12.9716), range('lng', 'Longitude (°)', -180, 180, 0.0001, 77.5946), range('alt', 'Altitude (m)', -100, 9000, 1, 920), range('kmph', 'Speed (km/h)', 0, 200, 0.5, 0), range('sats', 'Satellites', 0, 20, 1, 9)], (p) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} · ${p.sats} sats`],
  'gps-neo-m8n': ['VCC', 'GND', [range('lat', 'Latitude (°)', -90, 90, 0.0001, 12.9716), range('lng', 'Longitude (°)', -180, 180, 0.0001, 77.5946), range('alt', 'Altitude (m)', -100, 9000, 1, 920), range('kmph', 'Speed (km/h)', 0, 200, 0.5, 0), range('sats', 'Satellites', 0, 30, 1, 14)], (p) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} · ${p.sats} sats`],
  'rfid-rc522': ['3V3', 'GND', [{ key: 'card', label: 'Card on the reader', type: 'select', options: [{ value: '', label: 'None' }, { value: 'DE AD BE EF', label: 'White card DE AD BE EF' }, { value: 'A3 4F 12 9C', label: 'Blue key tag A3 4F 12 9C' }, { value: '04 7A 2B 61', label: 'NTAG215 sticker 04 7A 2B 61' }, { value: '5C 13 E2 07', label: 'Visitor card 5C 13 E2 07' }], def: '' }], (p) => (p.card ? `Card ${p.card}` : 'No card')],
  pn532: ['VCC', 'GND', [{ key: 'card', label: 'Card on the reader', type: 'select', options: [{ value: '', label: 'None' }, { value: 'DE AD BE EF', label: 'Card DE AD BE EF' }, { value: '04 7A 2B 61', label: 'NTAG215 04 7A 2B 61' }], def: '' }], (p) => (p.card ? `Card ${p.card}` : 'No card')],
  rdm6300: ['5V', 'GND', [{ key: 'card', label: '125 kHz tag', type: 'select', options: [{ value: '', label: 'None' }, { value: '0013530444', label: 'Tag 0013530444' }, { value: '0007894561', label: 'Tag 0007894561' }], def: '' }], (p) => (p.card ? `Tag ${p.card}` : 'No tag')],
  'fingerprint-r307': ['5V', 'GND', [{ key: 'finger', label: 'Finger on the sensor', type: 'select', options: [{ value: 0, label: 'None' }, { value: 1, label: 'Enrolled finger #1' }, { value: 2, label: 'Enrolled finger #2' }, { value: -1, label: 'Unknown finger' }], def: 0 }], (p) => (p.finger ? (p.finger > 0 ? `Finger #${p.finger}` : 'Unknown finger') : 'No finger')],
};

/** Synthetic ECG beat (P, QRS, T) as a 0..1 shape over one beat phase 0..1. */
function ecg(ph) {
  const g = (x, m, w, a) => a * Math.exp(-((x - m) ** 2) / (2 * w * w));
  return 0.42 + g(ph, 0.2, 0.025, 0.08) - g(ph, 0.36, 0.008, 0.08) + g(ph, 0.38, 0.012, 0.5) - g(ph, 0.4, 0.008, 0.12) + g(ph, 0.62, 0.04, 0.15);
}

export function attachSensors(PARTS) {
  for (const [type, [vcc, gnd, fields, info]] of Object.entries(SPEC)) {
    const def = PARTS[type];
    if (!def) continue;
    def.simulated = true;
    def.defaults = { ...(def.defaults || {}) };
    for (const f of fields) if (def.defaults[f.key] === undefined) def.defaults[f.key] = f.def;
    def.inspector = [...(def.inspector || []).filter((f) => !fields.some((x) => x.key === f.key)), ...fields.map(({ def: _d, ...f }) => f)];
    const prevSim = def.sim;
    def.sim = (ctx) => {
      prevSim?.(ctx);
      if (ctx.vd(vcc, gnd) < 2.4) return;
      ctx.add({ type: 'R', a: ctx.n(vcc), b: ctx.n(gnd), r: 2500 }, 'supply');
      def.extraSim?.(ctx);
    };
    if (info) def.info = (ctx) => (ctx.vd(vcc, gnd) < 2.4 ? `Not powered (${vcc} / ${gnd})` : info(ctx.props));
    def.description = `${(def.description || '').replace(' Shown in 3D with its real pinout (its bus protocol is not simulated).', '')} Its readings are live: change them in Properties, even while the sketch runs.`;
  }
  const P = (t) => PARTS[t];
  // Ultrasonic sensors with TRIG / ECHO: the same echo timing as the HC-SR04 (58 µs per cm).
  for (const [t, vcc] of [['jsn-sr04t', '5V'], ['us-100', 'VCC']]) {
    if (!P(t)) continue;
    P(t).pulseIn = (ctx, net) => {
      if (ctx.n('ECHO') !== net || !ctx.powered(vcc, 'GND', 3)) return null;
      const g = ctx.sim.topo().netGpio.get(ctx.n('TRIG'));
      const pin = g !== undefined ? ctx.sim.pins.get(g) : null;
      if (!pin || ctx.sim.t - pin.lastHigh > 60) return 0;
      return Math.round(ctx.props.cm * 58.3);
    };
  }
  // MH-Z19 PWM output: 1004 ms cycle, high for 2 ms + ppm/5 ms (0–5000 ppm range).
  if (P('mh-z19')) P('mh-z19').pulseIn = (ctx, net, level) => (ctx.n('PWM') === net && ctx.powered('VIN', 'GND', 3) ? Math.round((level ? 2 + ctx.props.co2 / 5 : 1002 - ctx.props.co2 / 5) * 1000) : null);
  // TCS3200 colour-to-frequency: pulseIn(OUT, LOW) for the filter selected on S2 / S3.
  if (P('tcs3200')) P('tcs3200').pulseIn = (ctx, net) => {
    if (ctx.n('OUT') !== net || !ctx.powered('VCC', 'GND', 3)) return null;
    const s2 = ctx.logic('S2'), s3 = ctx.logic('S3');
    const c = !s2 && !s3 ? ctx.props.r : !s2 && s3 ? ctx.props.b : s2 && s3 ? ctx.props.g : (ctx.props.r + ctx.props.g + ctx.props.b) / 3;
    return Math.round(1e6 / (2 * (500 + c * 40)));
  };
  // Analog front-ends: their output pin follows a live waveform.
  const analog = (t, out, gnd, vcc, fn) => {
    if (!P(t)) return;
    P(t).dynamic = true;
    P(t).extraSim = (ctx) => { const v = ctx.vd(vcc, gnd); ctx.add({ type: 'V', a: ctx.n(out), b: ctx.n(gnd), v: Math.max(0, Math.min(v, fn(ctx, v))), r: 200 }, 'out'); };
  };
  analog('zmpt101b', 'OUT', 'GND', 'VCC', (ctx, v) => v / 2 + (ctx.props.vac / 250) * (v / 2.4) * Math.sin(2 * Math.PI * ctx.props.hz * (ctx.t / 1000)));
  analog('ad8232', 'OUTPUT', 'GND', '3V3', (ctx, v) => (ctx.props.leads && ctx.props.bpm ? v * ecg(((ctx.t / 1000) * ctx.props.bpm / 60) % 1) : v / 2));
  if (P('ad8232')) {
    const prev = P('ad8232').extraSim;
    P('ad8232').extraSim = (ctx) => {
      prev(ctx);
      const off = ctx.props.leads ? 0 : ctx.vd('3V3', 'GND');
      ctx.add({ type: 'V', a: ctx.n('LOP'), b: ctx.n('GND'), v: off, r: 1000 }, 'lop');
      ctx.add({ type: 'V', a: ctx.n('LOM'), b: ctx.n('GND'), v: off, r: 1000 }, 'lom');
    };
  }
  // YF-S201 water flow: open-collector pulses at 7.5 Hz per L/min (count them with attachInterrupt).
  if (P('yf-s201')) {
    const d = P('yf-s201');
    d.dynamic = true;
    d.transient = true;
    d.maxStep = (props) => Math.max(0.5, Math.min(25, 1000 / (Math.max(0.1, props.lpm) * 7.5 * 8)));
    d.extraSim = (ctx) => {
      const f = ctx.props.lpm * 7.5;
      const high = f > 0 ? ((ctx.t / 1000) * f) % 1 < 0.5 : true;
      ctx.add({ type: 'V', a: ctx.n('OUT'), b: ctx.n('GND'), v: high ? ctx.vd('VCC', 'GND') : 0, r: 1000 }, 'out');
    };
  }
  // INA219 / INA226: a 0.1 Ω shunt between VIN+ and VIN− that the library measures.
  for (const [t, a, b] of [['ina219', 'VINP', 'VINM'], ['ina226', 'INP', 'INM']]) {
    if (!P(t)) continue;
    P(t).extraSim = () => {};
    const prev = P(t).sim;
    P(t).sim = (ctx) => { prev(ctx); ctx.add({ type: 'R', a: ctx.n(a), b: ctx.n(b), r: 0.1 }, 'shunt'); };
    P(t).info = (ctx) => `${(ctx.current('shunt') * 1000).toFixed(1)} mA · bus ${ctx.vd(b, 'GND').toFixed(2)} V`;
    P(t).description = `${P(t).description} Put it in series with the load: current flows in at ${a === 'VINP' ? 'VIN+' : 'IN+'} and out at ${a === 'VINP' ? 'VIN−' : 'IN−'}.`;
  }
}

export { ecg };
